"""Speech transcription service coordinating validation, timing, and error handling."""

import logging
import time

from backend.models.speech import (
    SpeechHealthResponse,
    TranscriptionResponse,
    TranscriptionStatus,
)
from backend.speech.base import (
    EmptyAudioError,
    InvalidAudioError,
    SpeechEngineUnavailableError,
    SpeechModelNotFoundError,
    SpeechRecognizer,
    decode_and_validate_wav,
)

logger = logging.getLogger(__name__)


class SpeechTranscriptionService:
    """High-level service used by FastAPI endpoints to transcribe uploaded audio."""

    def __init__(self, recognizer: SpeechRecognizer) -> None:
        self._recognizer = recognizer

    def get_status(self) -> SpeechHealthResponse:
        """Return readiness details for the active speech recognizer."""
        return self._recognizer.get_status()

    def transcribe_audio(self, audio_bytes: bytes) -> TranscriptionResponse:
        """Validate uploaded WAV audio, run local transcription, and time execution."""
        started = time.perf_counter()
        engine = self._recognizer.engine_name

        try:
            pcm_bytes, sample_rate, audio_duration = decode_and_validate_wav(audio_bytes)
        except EmptyAudioError as exc:
            elapsed_ms = round((time.perf_counter() - started) * 1000.0, 2)
            return TranscriptionResponse(
                status=TranscriptionStatus.EMPTY_AUDIO,
                text="",
                engine=engine,
                duration_ms=elapsed_ms,
                audio_duration_seconds=0.0,
                message=str(exc),
            )
        except InvalidAudioError as exc:
            elapsed_ms = round((time.perf_counter() - started) * 1000.0, 2)
            return TranscriptionResponse(
                status=TranscriptionStatus.INVALID_AUDIO,
                text="",
                engine=engine,
                duration_ms=elapsed_ms,
                audio_duration_seconds=0.0,
                message=str(exc),
            )

        try:
            transcript = self._recognizer.transcribe_pcm16(
                pcm_bytes, sample_rate=sample_rate
            ).strip()
        except SpeechModelNotFoundError as exc:
            elapsed_ms = round((time.perf_counter() - started) * 1000.0, 2)
            return TranscriptionResponse(
                status=TranscriptionStatus.MODEL_MISSING,
                text="",
                engine=engine,
                duration_ms=elapsed_ms,
                audio_duration_seconds=audio_duration,
                error_code="model_missing",
                message=str(exc),
            )
        except SpeechEngineUnavailableError as exc:
            logger.warning("Speech engine '%s' unavailable during transcription: %s", engine, exc)
            elapsed_ms = round((time.perf_counter() - started) * 1000.0, 2)
            return TranscriptionResponse(
                status=TranscriptionStatus.ENGINE_UNAVAILABLE,
                text="",
                engine=engine,
                duration_ms=elapsed_ms,
                audio_duration_seconds=audio_duration,
                error_code="engine_unavailable",
                message=str(exc) or "Local speech recognition engine is unavailable.",
            )
        except Exception as exc:
            logger.exception("Unexpected failure during offline transcription on '%s'", engine)
            elapsed_ms = round((time.perf_counter() - started) * 1000.0, 2)
            return TranscriptionResponse(
                status=TranscriptionStatus.TRANSCRIPTION_FAILED,
                text="",
                engine=engine,
                duration_ms=elapsed_ms,
                audio_duration_seconds=audio_duration,
                error_code=f"{type(exc).__name__}",
                message=f"Offline transcription failed ({type(exc).__name__}).",
            )

        elapsed_ms = round((time.perf_counter() - started) * 1000.0, 2)
        confidence = getattr(self._recognizer, "last_confidence", None)
        if not transcript:
            return TranscriptionResponse(
                status=TranscriptionStatus.NO_SPEECH_DETECTED,
                text="",
                engine=engine,
                confidence=confidence,
                duration_ms=elapsed_ms,
                audio_duration_seconds=audio_duration,
                message="No recognizable speech was detected in the recording.",
            )

        return TranscriptionResponse(
            status=TranscriptionStatus.SUCCESS,
            text=transcript,
            engine=engine,
            confidence=confidence,
            duration_ms=elapsed_ms,
            audio_duration_seconds=audio_duration,
            message="Transcription completed locally.",
        )
