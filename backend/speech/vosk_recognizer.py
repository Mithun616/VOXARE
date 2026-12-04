"""Offline Vosk speech recognizer implementation."""

import json
import logging
import math
import os
import threading
import time
from pathlib import Path
from typing import List, Optional

from backend.config import settings
from backend.models.speech import SpeechEngineStatus, SpeechHealthResponse
from backend.speech.base import (
    TARGET_SAMPLE_RATE,
    SpeechEngineUnavailableError,
    SpeechModelNotFoundError,
    SpeechRecognizer,
    preprocess_pcm16_for_asr,
)

logger = logging.getLogger(__name__)

# Optional Clash Royale phrase grammar used only when VOXARE_VOSK_GRAMMAR=true.
CLASH_ROYALE_GRAMMAR_PHRASES: tuple[str, ...] = (
    "play",
    "deploy",
    "drop",
    "place",
    "use",
    "put",
    "send",
    "cast",
    "save",
    "some",
    "elixir",
    "hold",
    "wait",
    "then",
    "and",
    "near",
    "at",
    "in",
    "on",
    "behind",
    "the",
    "fireball",
    "valkyrie",
    "knight",
    "archers",
    "giant",
    "minions",
    "musketeer",
    "arrows",
    "mini",
    "pekka",
    "hog",
    "rider",
    "baby",
    "dragon",
    "skeleton",
    "army",
    "zap",
    "goblin",
    "barrel",
    "wizard",
    "prince",
    "witch",
    "balloon",
    "bomber",
    "cannon",
    "tombstone",
    "goblins",
    "spear",
    "left",
    "right",
    "middle",
    "center",
    "bridge",
    "lane",
    "tower",
    "king",
    "princess",
    "um",
    "uh",
    "please",
    "[unk]",
)


def _looks_like_vosk_model(directory: Path) -> bool:
    """Check whether a directory contains standard Vosk acoustic/config subdirectories."""
    if not directory.is_dir():
        return False
    expected_markers = ("conf", "am", "graph", "ivector")
    return any((directory / marker).exists() for marker in expected_markers)


def resolve_vosk_model_dir(configured_dir: Path) -> Optional[Path]:
    """Locate an installed Vosk model directory from configured_dir or models/vosk-model*."""
    if _looks_like_vosk_model(configured_dir):
        return configured_dir

    # Also check one level inside configured_dir (e.g. models/vosk/vosk-model-small-en-us-0.15)
    if configured_dir.is_dir():
        for child in sorted(configured_dir.iterdir()):
            if _looks_like_vosk_model(child):
                return child

    # Also check sibling directories under models/ (e.g. models/vosk-model-small-en-us-0.15)
    models_root = configured_dir.parent
    if models_root.is_dir():
        for child in sorted(models_root.iterdir()):
            if child.name.startswith("vosk-model") and _looks_like_vosk_model(child):
                return child

    return None


class VoskSpeechRecognizer(SpeechRecognizer):
    """Local offline speech-to-text using Vosk."""

    engine_name = "vosk"

    def __init__(
        self,
        model_dir: Optional[Path] = None,
        use_gaming_grammar: Optional[bool] = None,
    ) -> None:
        self._configured_dir = model_dir or settings.vosk_model_dir
        if use_gaming_grammar is None:
            self._use_gaming_grammar = os.getenv("VOXARE_VOSK_GRAMMAR", "false").lower() in {
                "1",
                "true",
                "yes",
            }
        else:
            self._use_gaming_grammar = use_gaming_grammar
        self._model = None
        self._loaded_model_path: Optional[Path] = None
        self._last_model_load_ms: Optional[float] = None
        self._last_confidence: Optional[float] = None
        self._lock = threading.Lock()

    @property
    def last_model_load_ms(self) -> Optional[float]:
        return self._last_model_load_ms

    @property
    def last_confidence(self) -> Optional[float]:
        return self._last_confidence

    @property
    def model_name(self) -> str:
        resolved = resolve_vosk_model_dir(self._configured_dir)
        return resolved.name if resolved is not None else "vosk-model-small-en-us-0.15"

    def _display_model_path(self) -> str:
        try:
            return str(self._configured_dir.relative_to(settings.project_root)).replace("\\", "/")
        except ValueError:
            return self._configured_dir.name

    def is_ready(self) -> bool:
        try:
            import vosk  # noqa: F401
        except ImportError:
            return False
        return resolve_vosk_model_dir(self._configured_dir) is not None

    def get_status(self) -> SpeechHealthResponse:
        display_path = self._display_model_path()
        try:
            import vosk  # noqa: F401
        except ImportError:
            return SpeechHealthResponse(
                engine=self.engine_name,
                status=SpeechEngineStatus.ENGINE_UNAVAILABLE,
                model_configured=False,
                model_path=display_path,
                message="The 'vosk' Python package is not installed in the active environment.",
            )

        resolved = resolve_vosk_model_dir(self._configured_dir)
        if resolved is None:
            return SpeechHealthResponse(
                engine=self.engine_name,
                status=SpeechEngineStatus.MODEL_MISSING,
                model_configured=False,
                model_path=display_path,
                message=(
                    f"Offline Vosk model not found under '{display_path}'. "
                    "Download a small English model (e.g., vosk-model-small-en-us-0.15) "
                    "and extract it there."
                ),
            )

        return SpeechHealthResponse(
            engine=self.engine_name,
            status=SpeechEngineStatus.READY,
            model_configured=True,
            model_path=display_path,
            message=f"Offline Vosk speech model '{resolved.name}' is ready.",
        )

    def _ensure_model_loaded(self):
        try:
            import vosk
        except ImportError as exc:
            raise SpeechEngineUnavailableError(
                "Vosk speech engine is unavailable in this Python environment."
            ) from exc

        resolved = resolve_vosk_model_dir(self._configured_dir)
        if resolved is None:
            raise SpeechModelNotFoundError(
                f"Offline Vosk speech model not found under '{self._display_model_path()}'. "
                "See README.md for offline model setup instructions."
            )

        with self._lock:
            if self._model is None or self._loaded_model_path != resolved:
                started = time.perf_counter()
                vosk.SetLogLevel(-1)
                self._model = vosk.Model(str(resolved))
                self._loaded_model_path = resolved
                self._last_model_load_ms = round((time.perf_counter() - started) * 1000.0, 2)
                logger.info(
                    "Loaded Vosk model '%s' in %.2f ms", resolved.name, self._last_model_load_ms
                )

        return vosk, self._model

    def transcribe_pcm16(self, pcm_bytes: bytes, sample_rate: int = TARGET_SAMPLE_RATE) -> str:
        """Transcribe 16-bit mono PCM audio bytes using KaldiRecognizer with word confidence."""
        vosk, model = self._ensure_model_loaded()
        conditioned_pcm, _ = preprocess_pcm16_for_asr(pcm_bytes)
        # Pad 250 ms trailing silence so Kaldi finalizes word-ending phonemes cleanly.
        trailing_silence = b"\x00" * (max(1, int(sample_rate * 0.25)) * 2)
        stream_bytes = conditioned_pcm + trailing_silence

        if self._use_gaming_grammar:
            recognizer = vosk.KaldiRecognizer(
                model, sample_rate, json.dumps(list(CLASH_ROYALE_GRAMMAR_PHRASES))
            )
        else:
            recognizer = vosk.KaldiRecognizer(model, sample_rate)

        if hasattr(recognizer, "SetWords"):
            recognizer.SetWords(True)

        chunk_size = 4000
        segments: List[str] = []
        word_confs: List[float] = []

        def _collect(payload_json: str) -> None:
            parsed = json.loads(payload_json)
            chunk_text = str(parsed.get("text", "")).strip()
            if chunk_text:
                segments.append(chunk_text)
            for item in parsed.get("result", []) or []:
                if isinstance(item, dict) and "conf" in item:
                    try:
                        conf_val = float(item["conf"])
                        if math.isfinite(conf_val):
                            word_confs.append(max(0.0, min(1.0, conf_val)))
                    except (TypeError, ValueError):
                        pass

        for offset in range(0, len(stream_bytes), chunk_size):
            chunk = stream_bytes[offset : offset + chunk_size]
            if recognizer.AcceptWaveform(chunk):
                _collect(recognizer.Result())

        _collect(recognizer.FinalResult())
        self._last_confidence = round(sum(word_confs) / len(word_confs), 3) if word_confs else None
        return " ".join(segments).strip()
