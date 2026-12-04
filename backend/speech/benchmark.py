"""Sequential Vosk vs faster-whisper benchmarking and WER scoring."""

import json
import logging
import os
import platform
import re
import time
from datetime import datetime, timezone
from pathlib import Path
from typing import List, Optional, Tuple

from backend.commands.intent_parser import (
    _parse_single_clause,
    _split_clauses,
    _strip_filler_words,
    extract_card_from_text,
    extract_location_from_text,
)
from backend.config import settings
from backend.models.speech import (
    BenchmarkResponse,
    EngineBenchmarkResult,
    EngineSummary,
    HardwareInfo,
    SpeechEnginesResponse,
    TranscriptionStatus,
)
from backend.speech.base import (
    SpeechEngineUnavailableError,
    SpeechModelNotFoundError,
    SpeechRecognizer,
    decode_and_validate_wav,
    preprocess_pcm16_for_asr,
)
from backend.speech.faster_whisper_recognizer import (
    FasterWhisperRecognizer,
    detect_cuda_support,
)
from backend.speech.vosk_recognizer import VoskSpeechRecognizer

logger = logging.getLogger(__name__)


def normalize_for_scoring(text: str) -> str:
    """Normalize text for WER and exact-match scoring without modifying raw outputs."""
    cleaned = re.sub(r"[^\w\s]", " ", text.lower())
    return re.sub(r"\s+", " ", cleaned).strip()


def compute_wer(reference: str, hypothesis: str) -> float:
    """Compute Word Error Rate (Levenshtein word distance / reference word count)."""
    ref_words = normalize_for_scoring(reference).split()
    hyp_words = normalize_for_scoring(hypothesis).split()

    if not ref_words:
        return 0.0 if not hyp_words else 1.0

    rows = len(ref_words) + 1
    cols = len(hyp_words) + 1
    dp = [[0] * cols for _ in range(rows)]

    for i in range(rows):
        dp[i][0] = i
    for j in range(cols):
        dp[0][j] = j

    for i in range(1, rows):
        for j in range(1, cols):
            cost = 0 if ref_words[i - 1] == hyp_words[j - 1] else 1
            dp[i][j] = min(
                dp[i - 1][j] + 1,  # deletion
                dp[i][j - 1] + 1,  # insertion
                dp[i - 1][j - 1] + cost,  # substitution
            )

    return round(dp[len(ref_words)][len(hyp_words)] / float(len(ref_words)), 4)


def get_hardware_info() -> HardwareInfo:
    """Collect host CPU and CUDA availability for benchmark reporting."""
    cuda_available, cuda_count = detect_cuda_support()
    cpu_name = platform.processor() or platform.machine() or "Unknown CPU"
    return HardwareInfo(
        cpu=cpu_name,
        cpu_cores=os.cpu_count() or 1,
        cuda_available=cuda_available,
        cuda_device_count=cuda_count,
    )


def _evaluate_gaming_accuracy(
    expected_transcript: str,
    raw_transcript: str,
) -> Tuple[Optional[bool], Optional[bool], Optional[bool], Optional[bool]]:
    """Compare raw uncorrected card, lane, location, and action against expected_transcript."""
    if not expected_transcript.strip():
        return None, None, None, None

    exp_clauses = _split_clauses(_strip_filler_words(expected_transcript))
    hyp_clauses = _split_clauses(_strip_filler_words(raw_transcript))
    exp_primary = exp_clauses[0] if exp_clauses else expected_transcript
    hyp_primary = hyp_clauses[0] if hyp_clauses else raw_transcript

    exp_card = extract_card_from_text(exp_primary)
    hyp_card = extract_card_from_text(hyp_primary)
    card_match: Optional[bool] = (exp_card == hyp_card) if exp_card is not None else None

    exp_type, exp_side, _, _ = extract_location_from_text(exp_primary)
    hyp_type, hyp_side, _, _ = extract_location_from_text(hyp_primary)
    if exp_type.value == "unknown" and exp_side.value == "unknown":
        location_match: Optional[bool] = None
        lane_match: Optional[bool] = None
    else:
        location_match = (exp_type == hyp_type) and (exp_side == hyp_side)
        lane_match = (
            (exp_type == hyp_type and exp_side == hyp_side) if exp_type.value == "lane" else None
        )

    exp_action = _parse_single_clause(exp_primary).action if exp_primary.strip() else None
    hyp_action = _parse_single_clause(hyp_primary).action if hyp_primary.strip() else None
    action_match: Optional[bool] = (exp_action == hyp_action) if exp_action is not None else None

    return card_match, lane_match, location_match, action_match


def save_benchmark_sample(
    audio_bytes: bytes,
    expected_transcript: str,
    audio_duration_seconds: float,
    dataset_dir: Path,
) -> Path:
    """Save a recorded WAV file and append its entry to the local dataset manifest."""
    dataset_dir.mkdir(parents=True, exist_ok=True)
    stamp = datetime.now(timezone.utc).strftime("%Y%m%d_%H%M%S_%f")
    wav_path = dataset_dir / f"sample_{stamp}.wav"
    wav_path.write_bytes(audio_bytes)

    manifest_path = dataset_dir / "manifest.json"
    entries: list[dict] = []
    if manifest_path.is_file():
        try:
            loaded = json.loads(manifest_path.read_text(encoding="utf-8"))
            if isinstance(loaded, list):
                entries = loaded
        except (json.JSONDecodeError, OSError):
            entries = []

    entries.append(
        {
            "filename": wav_path.name,
            "confirmed_transcript": expected_transcript.strip(),
            "audio_duration_seconds": audio_duration_seconds,
            "recorded_at_utc": datetime.now(timezone.utc).isoformat(),
        }
    )
    manifest_path.write_text(json.dumps(entries, indent=2), encoding="utf-8")
    return wav_path


class SpeechBenchmarkService:
    """Runs identical WAV audio sequentially across Vosk and faster-whisper."""

    def __init__(
        self,
        vosk_recognizer: Optional[SpeechRecognizer] = None,
        whisper_recognizer: Optional[SpeechRecognizer] = None,
        dataset_dir: Optional[Path] = None,
    ) -> None:
        self._vosk = vosk_recognizer or VoskSpeechRecognizer()
        self._whisper = whisper_recognizer or FasterWhisperRecognizer()
        self._dataset_dir = dataset_dir or settings.benchmark_audio_dir

    def get_engine_summaries(self) -> SpeechEnginesResponse:
        """Return hardware details and readiness summaries for both engines."""
        hardware = get_hardware_info()
        summaries: List[EngineSummary] = []

        for recognizer in (self._vosk, self._whisper):
            health = recognizer.get_status()
            model_name = getattr(recognizer, "model_name", None) or getattr(
                recognizer, "model_size", "unknown"
            )
            device = getattr(recognizer, "active_device", "cpu")
            compute_type = getattr(recognizer, "active_compute_type", "default")
            load_ms = getattr(recognizer, "last_model_load_ms", None)

            summaries.append(
                EngineSummary(
                    engine=health.engine,
                    status=health.status,
                    model_name=str(model_name),
                    device=str(device),
                    compute_type=str(compute_type),
                    ready=health.status.value == "ready",
                    model_load_ms=load_ms,
                    message=health.message,
                )
            )

        return SpeechEnginesResponse(hardware=hardware, engines=summaries)

    def _run_single_engine(
        self,
        recognizer: SpeechRecognizer,
        pcm_bytes: bytes,
        sample_rate: int,
        expected_transcript: str,
    ) -> EngineBenchmarkResult:
        started = time.perf_counter()
        device = str(getattr(recognizer, "active_device", "cpu"))
        compute_type = str(getattr(recognizer, "active_compute_type", "default"))

        try:
            raw_transcript = recognizer.transcribe_pcm16(pcm_bytes, sample_rate=sample_rate).strip()
        except SpeechModelNotFoundError as exc:
            elapsed_ms = round((time.perf_counter() - started) * 1000.0, 2)
            device = str(getattr(recognizer, "active_device", device))
            compute_type = str(getattr(recognizer, "active_compute_type", compute_type))
            return EngineBenchmarkResult(
                engine=recognizer.engine_name,
                status=TranscriptionStatus.MODEL_MISSING,
                latency_ms=elapsed_ms,
                device=device,
                compute_type=compute_type,
                error_code="model_missing",
                error_message=str(exc),
            )
        except SpeechEngineUnavailableError as exc:
            elapsed_ms = round((time.perf_counter() - started) * 1000.0, 2)
            device = str(getattr(recognizer, "active_device", device))
            compute_type = str(getattr(recognizer, "active_compute_type", compute_type))
            return EngineBenchmarkResult(
                engine=recognizer.engine_name,
                status=TranscriptionStatus.ENGINE_UNAVAILABLE,
                latency_ms=elapsed_ms,
                device=device,
                compute_type=compute_type,
                error_code="engine_unavailable",
                error_message=str(exc),
            )
        except Exception as exc:
            logger.exception("Benchmark failed for speech engine '%s'", recognizer.engine_name)
            elapsed_ms = round((time.perf_counter() - started) * 1000.0, 2)
            device = str(getattr(recognizer, "active_device", device))
            compute_type = str(getattr(recognizer, "active_compute_type", compute_type))
            raw_err = str(exc).strip()
            safe_detail = (
                raw_err
                if raw_err and ("\\" not in raw_err and "/" not in raw_err)
                else type(exc).__name__
            )
            return EngineBenchmarkResult(
                engine=recognizer.engine_name,
                status=TranscriptionStatus.TRANSCRIPTION_FAILED,
                latency_ms=elapsed_ms,
                device=device,
                compute_type=compute_type,
                error_code=type(exc).__name__,
                error_message=f"{recognizer.engine_name} recognition failed ({type(exc).__name__}): {safe_detail}",
            )

        elapsed_ms = round((time.perf_counter() - started) * 1000.0, 2)
        device = str(getattr(recognizer, "active_device", device))
        compute_type = str(getattr(recognizer, "active_compute_type", compute_type))
        load_ms = getattr(recognizer, "last_model_load_ms", None)

        normalized = normalize_for_scoring(raw_transcript)
        status = (
            TranscriptionStatus.SUCCESS
            if raw_transcript
            else TranscriptionStatus.NO_SPEECH_DETECTED
        )

        expected_norm = normalize_for_scoring(expected_transcript)
        wer = compute_wer(expected_transcript, raw_transcript) if expected_norm else None
        exact_match = (normalized == expected_norm) if expected_norm else None
        card_match, lane_match, location_match, action_match = _evaluate_gaming_accuracy(
            expected_transcript, raw_transcript
        )
        confidence = getattr(recognizer, "last_confidence", None)

        return EngineBenchmarkResult(
            engine=recognizer.engine_name,
            status=status,
            raw_transcript=raw_transcript,
            normalized_transcript=normalized,
            wer=wer,
            exact_match=exact_match,
            card_match=card_match,
            lane_match=lane_match,
            location_match=location_match,
            action_match=action_match,
            confidence=confidence,
            latency_ms=elapsed_ms,
            model_load_ms=load_ms,
            device=device,
            compute_type=compute_type,
        )

    def benchmark_audio(
        self,
        audio_bytes: bytes,
        expected_transcript: str = "",
        save_sample: bool = False,
    ) -> BenchmarkResponse:
        """Validate WAV audio once and run Vosk and faster-whisper sequentially."""
        pcm_bytes, sample_rate, audio_duration = decode_and_validate_wav(audio_bytes)
        _, audio_diag = preprocess_pcm16_for_asr(pcm_bytes)
        audio_diag["sample_rate"] = float(sample_rate)
        hardware = get_hardware_info()

        saved_rel: Optional[str] = None
        if save_sample:
            saved_path = save_benchmark_sample(
                audio_bytes=audio_bytes,
                expected_transcript=expected_transcript,
                audio_duration_seconds=audio_duration,
                dataset_dir=self._dataset_dir,
            )
            try:
                saved_rel = str(saved_path.relative_to(settings.project_root)).replace("\\", "/")
            except ValueError:
                saved_rel = saved_path.name

        # Run sequentially so GPU/CPU resources are never oversubscribed concurrently.
        results = [
            self._run_single_engine(self._vosk, pcm_bytes, sample_rate, expected_transcript),
            self._run_single_engine(self._whisper, pcm_bytes, sample_rate, expected_transcript),
        ]

        successful = [
            r
            for r in results
            if r.status in {TranscriptionStatus.SUCCESS, TranscriptionStatus.NO_SPEECH_DETECTED}
        ]
        failed = [
            r
            for r in results
            if r.status
            in {
                TranscriptionStatus.MODEL_MISSING,
                TranscriptionStatus.ENGINE_UNAVAILABLE,
                TranscriptionStatus.TRANSCRIPTION_FAILED,
            }
        ]
        if failed:
            fail_parts = [
                f"{r.engine} [{r.status.value}]"
                + (f": {r.error_message}" if r.error_message else "")
                for r in failed
            ]
            ok_names = ", ".join(r.engine for r in successful) or "none"
            summary_note = (
                f"Comparison incomplete — failed: {'; '.join(fail_parts)}. Completed: {ok_names}."
            )
        elif expected_transcript.strip():
            ranked = sorted(
                successful,
                key=lambda r: (r.wer if r.wer is not None else 999.0, r.latency_ms),
            )
            summary_note = (
                f"Lowest WER on this sample: {ranked[0].engine} "
                f"(WER={ranked[0].wer}, latency={ranked[0].latency_ms} ms)."
            )
        else:
            summary_note = (
                "Both engines completed. Ground truth missing: "
                "enter Expected Transcript to calculate WER."
            )

        return BenchmarkResponse(
            expected_transcript=expected_transcript.strip(),
            audio_duration_seconds=audio_duration,
            audio_diagnostics=audio_diag,
            saved_sample_path=saved_rel,
            hardware=hardware,
            results=results,
            summary_note=summary_note,
        )
