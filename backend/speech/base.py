"""Base speech recognition interface and WAV audio validation helpers.

Keeping recognition behind the SpeechRecognizer interface allows VOXARE to
evaluate alternative offline engines (such as faster-whisper) later without
changing API routes or frontend code.
"""

import io
import math
import wave
from abc import ABC, abstractmethod
from typing import Dict, Tuple

import numpy as np

from backend.models.speech import SpeechHealthResponse

TARGET_SAMPLE_RATE = 16000
MAX_AUDIO_BYTES = 10 * 1024 * 1024  # 10 MB safety limit
MIN_AUDIO_SECONDS = 0.1
MAX_AUDIO_SECONDS = 30.0


class SpeechError(Exception):
    """Base exception for local speech recognition failures."""


class EmptyAudioError(SpeechError, ValueError):
    """Raised when uploaded audio is empty or too short to contain speech."""


class InvalidAudioError(SpeechError, ValueError):
    """Raised when uploaded audio is corrupted, oversized, or not PCM WAV."""


class SpeechModelNotFoundError(SpeechError, FileNotFoundError):
    """Raised when the required local speech recognition model is not installed."""


class SpeechEngineUnavailableError(SpeechError, RuntimeError):
    """Raised when the speech engine library itself cannot be initialized."""


def decode_and_validate_wav(
    audio_bytes: bytes,
    target_sample_rate: int = TARGET_SAMPLE_RATE,
) -> Tuple[bytes, int, float]:
    """Validate WAV bytes and convert to 16-bit mono PCM at target_sample_rate.

    Args:
        audio_bytes: Raw bytes of an uploaded WAV recording.
        target_sample_rate: Desired output sample rate in Hz (default 16000 for Vosk).

    Returns:
        Tuple of (pcm16_mono_bytes, sample_rate_hz, duration_seconds).

    Raises:
        EmptyAudioError: If audio_bytes is empty or shorter than MIN_AUDIO_SECONDS.
        InvalidAudioError: If audio_bytes exceeds MAX_AUDIO_BYTES or is not valid PCM WAV.
    """
    if not audio_bytes:
        raise EmptyAudioError("Audio recording is empty.")

    if len(audio_bytes) > MAX_AUDIO_BYTES:
        raise InvalidAudioError(
            f"Audio file exceeds the {MAX_AUDIO_BYTES // (1024 * 1024)} MB upload limit."
        )

    try:
        with wave.open(io.BytesIO(audio_bytes), "rb") as wav_file:
            channels = wav_file.getnchannels()
            sample_width = wav_file.getsampwidth()
            sample_rate = wav_file.getframerate()
            frame_count = wav_file.getnframes()
            compression_type = wav_file.getcomptype()
            raw_frames = wav_file.readframes(frame_count)
    except (wave.Error, EOFError) as exc:
        raise InvalidAudioError(
            "Invalid audio format. Please record and upload an uncompressed PCM WAV file."
        ) from exc

    if compression_type != "NONE":
        raise InvalidAudioError("Compressed WAV formats are not supported; use PCM WAV.")

    if channels not in (1, 2):
        raise InvalidAudioError(f"Unsupported audio channel count: {channels} (expected 1 or 2).")

    if sample_width != 2:
        raise InvalidAudioError(
            f"Unsupported WAV sample width: {sample_width * 8}-bit (expected 16-bit PCM)."
        )

    if sample_rate <= 0:
        raise InvalidAudioError("WAV sample rate must be positive.")

    if frame_count == 0 or not raw_frames:
        raise EmptyAudioError("Audio recording contains zero frames.")

    duration_seconds = frame_count / float(sample_rate)
    if duration_seconds < MIN_AUDIO_SECONDS:
        raise EmptyAudioError(
            f"Audio recording is too short ({duration_seconds:.2f}s). Speak for at least 0.1s."
        )

    if duration_seconds > MAX_AUDIO_SECONDS:
        raise InvalidAudioError(
            f"Audio recording is too long ({duration_seconds:.1f}s; max {MAX_AUDIO_SECONDS:.0f}s)."
        )

    samples = np.frombuffer(raw_frames, dtype=np.int16)
    if channels == 2:
        # Average stereo channels into mono while preserving int16 range.
        samples = samples.reshape(-1, 2).mean(axis=1).astype(np.int16)

    if sample_rate != target_sample_rate:
        old_length = len(samples)
        new_length = max(1, int(round(old_length * (target_sample_rate / float(sample_rate)))))
        old_positions = np.linspace(0.0, 1.0, num=old_length, endpoint=False)
        new_positions = np.linspace(0.0, 1.0, num=new_length, endpoint=False)
        resampled = np.interp(new_positions, old_positions, samples.astype(np.float32))
        samples = np.clip(np.round(resampled), -32768, 32767).astype(np.int16)

    return samples.tobytes(), target_sample_rate, round(duration_seconds, 3)


def preprocess_pcm16_for_asr(pcm_bytes: bytes) -> Tuple[bytes, Dict[str, float]]:
    """Remove DC offset and apply conservative peak-safe normalization for quiet mics.

    Preserves near-silent clips without amplifying background noise to full scale,
    and leaves normal-level studio/TTS audio effectively unchanged.
    """
    if not pcm_bytes:
        return pcm_bytes, {
            "rms_dbfs": -96.0,
            "peak_dbfs": -96.0,
            "clipped_samples": 0.0,
            "silence_ratio": 1.0,
            "gain_applied": 1.0,
        }

    raw_int16 = np.frombuffer(pcm_bytes, dtype=np.int16)
    samples = raw_int16.astype(np.float32) / 32768.0
    if len(samples) == 0:
        return pcm_bytes, {
            "rms_dbfs": -96.0,
            "peak_dbfs": -96.0,
            "clipped_samples": 0.0,
            "silence_ratio": 1.0,
            "gain_applied": 1.0,
        }

    clipped_samples = int(np.sum((raw_int16 <= -32767) | (raw_int16 >= 32767)))

    # Subtract DC bias caused by cheap laptop/USB codec front-ends
    samples = samples - float(np.mean(samples))

    rms = float(np.sqrt(np.mean(samples * samples)))
    peak = float(np.max(np.abs(samples)))
    silence_ratio = round(float(np.mean(np.abs(samples) < 0.005)), 3)
    rms_dbfs = round(20.0 * math.log10(max(rms, 1e-5)), 2)
    peak_dbfs = round(20.0 * math.log10(max(peak, 1e-5)), 2)

    gain = 1.0
    # Boost only genuinely quiet speech (RMS between -48 dBFS and -20 dBFS -> target ~0.12 RMS)
    if 0.004 < rms < 0.08 and peak > 1e-4:
        desired_gain = 0.12 / rms
        max_safe_gain = 0.85 / peak
        gain = min(6.0, desired_gain, max_safe_gain)
        gain = max(1.0, gain)

    if gain > 1.01:
        samples = samples * gain

    conditioned = np.clip(np.round(samples * 32767.0), -32768, 32767).astype(np.int16)
    return conditioned.tobytes(), {
        "rms_dbfs": rms_dbfs,
        "peak_dbfs": peak_dbfs,
        "clipped_samples": float(clipped_samples),
        "silence_ratio": silence_ratio,
        "gain_applied": round(gain, 2),
    }


class SpeechRecognizer(ABC):
    """Abstract interface for replaceable offline speech recognition engines."""

    engine_name: str = "unknown"

    @abstractmethod
    def is_ready(self) -> bool:
        """Return True if the engine and local model are available for transcription."""

    @abstractmethod
    def get_status(self) -> SpeechHealthResponse:
        """Return structured readiness details without exposing internal secrets."""

    @abstractmethod
    def transcribe_pcm16(self, pcm_bytes: bytes, sample_rate: int = TARGET_SAMPLE_RATE) -> str:
        """Transcribe 16-bit mono PCM audio bytes into text."""
