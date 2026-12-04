"""Pydantic models for offline speech recognition and transcription responses."""

from enum import Enum

from pydantic import BaseModel, Field


class SpeechEngineStatus(str, Enum):
    """Availability status of the local speech recognition engine and model."""

    READY = "ready"
    MODEL_MISSING = "model_missing"
    ENGINE_UNAVAILABLE = "engine_unavailable"


class TranscriptionStatus(str, Enum):
    """Outcome codes returned by the speech transcription service."""

    SUCCESS = "success"
    EMPTY_AUDIO = "empty_audio"
    INVALID_AUDIO = "invalid_audio"
    MODEL_MISSING = "model_missing"
    NO_SPEECH_DETECTED = "no_speech_detected"
    TRANSCRIPTION_FAILED = "transcription_failed"


class SpeechHealthResponse(BaseModel):
    """Status payload describing whether the local speech model is ready."""

    engine: str = Field(..., description="Active speech engine identifier (e.g., vosk).")
    status: SpeechEngineStatus = Field(..., description="Engine and model readiness state.")
    model_configured: bool = Field(..., description="True when a valid local model directory was found.")
    model_path: str = Field(..., description="Configured relative or target model location.")
    message: str = Field(..., description="Human-readable setup or readiness guidance.")


class TranscriptionResponse(BaseModel):
    """Structured response returned by POST /api/speech/transcribe."""

    status: TranscriptionStatus = Field(..., description="Result status of transcription.")
    text: str = Field(default="", description="Recognized speech transcript.")
    engine: str = Field(..., description="Speech engine used for transcription.")
    duration_ms: float = Field(..., ge=0.0, description="Backend transcription duration in milliseconds.")
    audio_duration_seconds: float = Field(
        default=0.0,
        ge=0.0,
        description="Duration of the validated audio clip in seconds.",
    )
    message: str = Field(..., description="Safe human-readable status message.")
