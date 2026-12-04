"""Offline faster-whisper speech recognizer implementation with CUDA/CPU fallback."""

import ctypes
import logging
import math
import os
import re
import shutil
import subprocess
import threading
import time
from functools import lru_cache
from pathlib import Path
from typing import Optional, Tuple

import numpy as np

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

# Neutral Clash Royale vocabulary hint passed as Whisper initial_prompt to reduce
# card/location misspellings without modifying raw outputs.
CLASH_ROYALE_INITIAL_PROMPT = (
    "Clash Royale voice commands: Play Fireball near the left bridge. "
    "Play Fireball at the right bridge. Drop Valkyrie in the middle. "
    "Deploy Knight in the left lane. Place Archers behind the king tower. "
    "Mini P.E.K.K.A, Hog Rider, Giant, Minions, Musketeer, Arrows, Zap, "
    "Skeleton Army, Goblin Barrel, Baby Dragon, Save some elixir."
)


_MIN_FLOAT16_VRAM_MB = 1024


def query_free_gpu_vram_mb() -> Optional[int]:
    """Query free NVIDIA GPU VRAM in MiB via nvidia-smi without failing on CPU hosts."""
    nvidia_smi = shutil.which("nvidia-smi")
    if not nvidia_smi:
        return None
    try:
        out = subprocess.check_output(  # noqa: S603
            [
                nvidia_smi,
                "--query-gpu=memory.free",
                "--format=csv,noheader,nounits",
            ],
            text=True,
            timeout=2.0,
            stderr=subprocess.DEVNULL,
        )
        first_line = out.strip().splitlines()[0].strip()
        return int(first_line)
    except Exception:
        return None


@lru_cache(maxsize=1)
def probe_cuda_runtime() -> Tuple[bool, int, Optional[int], str]:
    """Verify CTranslate2 CUDA device count AND that runtime cuBLAS libraries actually load."""
    try:
        import ctranslate2

        count = int(ctranslate2.get_cuda_device_count())
    except Exception as exc:
        return (False, 0, None, f"CTranslate2 CUDA probe failed ({type(exc).__name__}).")

    if count <= 0:
        return (False, 0, None, "No CUDA devices detected by CTranslate2.")

    # Verify the actual cuBLAS runtime library expected by CTranslate2 can load.
    cublas_lib = "cublas64_12.dll" if os.name == "nt" else "libcublas.so.12"
    try:
        if os.name == "nt":
            ctypes.WinDLL(cublas_lib)
        else:
            ctypes.CDLL(cublas_lib)
    except OSError as exc:
        logger.warning(
            "CUDA device detected (%d), but %s could not be loaded (%s); falling back to CPU.",
            count,
            cublas_lib,
            exc,
        )
        return (
            False,
            0,
            None,
            f"CUDA device detected, but required runtime '{cublas_lib}' is unavailable.",
        )

    free_vram_mb = query_free_gpu_vram_mb()
    return (True, count, free_vram_mb, "CUDA runtime verified.")


def detect_cuda_support() -> Tuple[bool, int]:
    """Safely check whether CTranslate2 CUDA devices AND runtime libraries are usable."""
    usable, count, _, _ = probe_cuda_runtime()
    return (usable, count)


def _looks_like_ct2_whisper_dir(directory: Path) -> bool:
    """Verify a local directory contains CTranslate2 Whisper model files."""
    if not directory.is_dir():
        return False
    return (directory / "model.bin").is_file() and (
        (directory / "config.json").is_file() or (directory / "vocabulary.txt").is_file()
    )


def resolve_local_whisper_model(model_size: str, model_dir: Path) -> Optional[Path]:
    """Locate a pre-downloaded CTranslate2 Whisper model inside model_dir."""
    if _looks_like_ct2_whisper_dir(model_dir):
        return model_dir

    candidate = model_dir / model_size
    if _looks_like_ct2_whisper_dir(candidate):
        return candidate

    prefixed = model_dir / f"faster-whisper-{model_size}"
    if _looks_like_ct2_whisper_dir(prefixed):
        return prefixed

    # Check HuggingFace cache snapshots under model_dir if download_root was used.
    hf_cache = model_dir / f"models--Systran--faster-whisper-{model_size}" / "snapshots"
    if hf_cache.is_dir():
        for snap in sorted(hf_cache.iterdir()):
            if _looks_like_ct2_whisper_dir(snap):
                return snap

    return None


class FasterWhisperRecognizer(SpeechRecognizer):
    """Replaceable offline Whisper recognizer using faster-whisper (CTranslate2)."""

    engine_name = "faster-whisper"

    def __init__(
        self,
        model_size: Optional[str] = None,
        model_dir: Optional[Path] = None,
        device: Optional[str] = None,
        compute_type: Optional[str] = None,
        allow_download: Optional[bool] = None,
    ) -> None:
        self._model_size = model_size or settings.faster_whisper_model_size
        self._model_dir = model_dir or settings.faster_whisper_model_dir
        self._requested_device = (device or settings.faster_whisper_device).lower()
        self._requested_compute_type = (
            compute_type or settings.faster_whisper_compute_type
        ).lower()
        if allow_download is None:
            env_flag = os.getenv("VOXARE_WHISPER_ALLOW_DOWNLOAD", "false").lower()
            self._allow_download = env_flag in {"1", "true", "yes"}
        else:
            self._allow_download = allow_download

        self._model = None
        self._active_device: str = "cpu"
        self._active_compute_type: str = "int8"
        self._last_model_load_ms: Optional[float] = None
        self._last_confidence: Optional[float] = None
        self._cuda_runtime_failed: bool = False
        self._lock = threading.Lock()

    @property
    def model_size(self) -> str:
        return self._model_size

    @property
    def last_confidence(self) -> Optional[float]:
        return self._last_confidence

    @property
    def active_device(self) -> str:
        if self._model is not None:
            return self._active_device
        device, _ = self._resolve_device_and_compute()
        return device

    @property
    def active_compute_type(self) -> str:
        if self._model is not None:
            return self._active_compute_type
        _, compute = self._resolve_device_and_compute()
        return compute

    @property
    def last_model_load_ms(self) -> Optional[float]:
        return self._last_model_load_ms

    def _display_model_path(self) -> str:
        try:
            return str(self._model_dir.relative_to(settings.project_root)).replace("\\", "/")
        except ValueError:
            return self._model_dir.name

    def _resolve_device_and_compute(self) -> Tuple[str, str]:
        if self._cuda_runtime_failed:
            return ("cpu", "int8")

        cuda_ok, _ = detect_cuda_support()
        if self._requested_device == "auto":
            device = "cuda" if cuda_ok else "cpu"
        elif self._requested_device == "cuda" and not cuda_ok:
            device = "cpu"
        else:
            device = self._requested_device

        if self._requested_compute_type == "auto":
            if device == "cuda":
                free_vram_mb = query_free_gpu_vram_mb()
                if free_vram_mb is not None and free_vram_mb < _MIN_FLOAT16_VRAM_MB:
                    logger.info(
                        "Free GPU VRAM (%d MiB < %d MiB) below float16 threshold; selecting int8_float16.",
                        free_vram_mb,
                        _MIN_FLOAT16_VRAM_MB,
                    )
                    compute_type = "int8_float16"
                else:
                    compute_type = "float16"
            else:
                compute_type = "int8"
        elif device == "cpu" and self._requested_compute_type == "float16":
            compute_type = "int8"
        else:
            compute_type = self._requested_compute_type
        return device, compute_type

    def is_ready(self) -> bool:
        try:
            import faster_whisper  # noqa: F401
        except ImportError:
            return False
        if self._model is not None:
            return True
        return resolve_local_whisper_model(self._model_size, self._model_dir) is not None

    def get_status(self) -> SpeechHealthResponse:
        display_path = self._display_model_path()
        try:
            import faster_whisper  # noqa: F401
        except ImportError:
            return SpeechHealthResponse(
                engine=self.engine_name,
                status=SpeechEngineStatus.ENGINE_UNAVAILABLE,
                model_configured=False,
                model_path=display_path,
                message="The 'faster-whisper' Python package is not installed in the active environment.",
            )

        local_path = resolve_local_whisper_model(self._model_size, self._model_dir)
        device, compute_type = self._resolve_device_and_compute()
        if local_path is None and not self._allow_download:
            return SpeechHealthResponse(
                engine=self.engine_name,
                status=SpeechEngineStatus.MODEL_MISSING,
                model_configured=False,
                model_path=display_path,
                message=(
                    f"Faster-Whisper model '{self._model_size}' is not cached under '{display_path}'. "
                    "See README.md for local download instructions."
                ),
            )

        return SpeechHealthResponse(
            engine=self.engine_name,
            status=SpeechEngineStatus.READY,
            model_configured=True,
            model_path=display_path,
            message=(
                f"Faster-Whisper '{self._model_size}' configured "
                f"(device={device}, compute={compute_type})."
            ),
        )

    def _ensure_model_loaded(self):
        if self._model is not None:
            return self._model

        try:
            from faster_whisper import WhisperModel
        except ImportError as exc:
            raise SpeechEngineUnavailableError(
                "faster-whisper package is not installed in this Python environment."
            ) from exc

        local_path = resolve_local_whisper_model(self._model_size, self._model_dir)
        if local_path is None and not self._allow_download:
            raise SpeechModelNotFoundError(
                f"Faster-Whisper model '{self._model_size}' not found under "
                f"'{self._display_model_path()}'. Download it locally or enable VOXARE_WHISPER_ALLOW_DOWNLOAD=true."
            )

        model_target = str(local_path) if local_path is not None else self._model_size
        device, compute_type = self._resolve_device_and_compute()

        started = time.perf_counter()
        try:
            self._model = WhisperModel(
                model_target,
                device=device,
                compute_type=compute_type,
                download_root=str(self._model_dir),
                local_files_only=local_path is not None and not self._allow_download,
            )
            self._active_device = device
            self._active_compute_type = compute_type
        except Exception as exc:
            # If CUDA initialization fails (e.g., missing cuBLAS/cuDNN DLLs), cache failure and fall back to CPU int8.
            if device == "cuda":
                self._cuda_runtime_failed = True
                logger.warning(
                    "Faster-Whisper CUDA initialization (%s/%s) failed (%s); falling back to CPU int8.",
                    device,
                    compute_type,
                    exc,
                )
                try:
                    self._model = WhisperModel(
                        model_target,
                        device="cpu",
                        compute_type="int8",
                        download_root=str(self._model_dir),
                        local_files_only=local_path is not None and not self._allow_download,
                    )
                    self._active_device = "cpu"
                    self._active_compute_type = "int8"
                except Exception as cpu_exc:
                    logger.exception("Faster-Whisper CPU int8 fallback load also failed.")
                    raise SpeechEngineUnavailableError(
                        f"Failed to load faster-whisper on CUDA ({type(exc).__name__}) and CPU ({type(cpu_exc).__name__})."
                    ) from cpu_exc
            else:
                logger.exception("Faster-Whisper CPU initialization failed.")
                raise SpeechEngineUnavailableError(
                    f"Failed to initialize faster-whisper on CPU ({type(exc).__name__})."
                ) from exc

        self._last_model_load_ms = round((time.perf_counter() - started) * 1000.0, 2)
        return self._model

    def _run_whisper_decode(
        self, model, audio_float: np.ndarray, *, vad_filter: bool = True
    ) -> str:
        segments, _info = model.transcribe(
            audio_float,
            language="en",
            beam_size=2,
            vad_filter=vad_filter,
            initial_prompt=CLASH_ROYALE_INITIAL_PROMPT,
        )
        texts: list[str] = []
        probs: list[float] = []
        for segment in segments:
            seg_text = str(segment.text).strip()
            if seg_text:
                texts.append(seg_text)
            avg_logprob = getattr(segment, "avg_logprob", None)
            if isinstance(avg_logprob, (int, float)) and math.isfinite(float(avg_logprob)):
                prob = math.exp(float(avg_logprob))
                if math.isfinite(prob):
                    probs.append(max(0.0, min(1.0, prob)))
        self._last_confidence = round(sum(probs) / len(probs), 3) if probs else None
        return " ".join(texts).strip()

    def _decode_with_vad_fallback(self, model, audio_float: np.ndarray) -> str:
        """Decode with Silero VAD first; retry without VAD if short/soft speech was stripped."""
        text = self._run_whisper_decode(model, audio_float, vad_filter=True)
        if re.search(r"[A-Za-z0-9]", text):
            return text
        saved_conf = self._last_confidence
        retry_text = self._run_whisper_decode(model, audio_float, vad_filter=False)
        if re.search(r"[A-Za-z0-9]", retry_text):
            return retry_text
        self._last_confidence = saved_conf
        return text

    def transcribe_pcm16(self, pcm_bytes: bytes, sample_rate: int = TARGET_SAMPLE_RATE) -> str:
        """Transcribe 16-bit mono PCM audio bytes using faster-whisper with CUDA->CPU fallback."""
        if sample_rate != TARGET_SAMPLE_RATE:
            raise ValueError(
                f"FasterWhisperRecognizer expects {TARGET_SAMPLE_RATE} Hz audio, got {sample_rate} Hz."
            )

        conditioned_pcm, _ = preprocess_pcm16_for_asr(pcm_bytes)
        audio_float = np.frombuffer(conditioned_pcm, dtype=np.int16).astype(np.float32) / 32768.0
        with self._lock:
            model = self._ensure_model_loaded()
            try:
                return self._decode_with_vad_fallback(model, audio_float)
            except Exception as exc:
                if self._active_device == "cuda":
                    logger.warning(
                        "CUDA transcription failed (%s); falling back to CPU int8 for faster-whisper.",
                        exc,
                    )
                    self._cuda_runtime_failed = True
                    self._model = None
                    cpu_model = self._ensure_model_loaded()
                    return self._decode_with_vad_fallback(cpu_model, audio_float)
                raise
