"""Pydantic models for offline speech recognition, engine status, and benchmarking."""

from enum import Enum
from typing import Dict, List, Optional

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
    ENGINE_UNAVAILABLE = "engine_unavailable"
    NO_SPEECH_DETECTED = "no_speech_detected"
    TRANSCRIPTION_FAILED = "transcription_failed"


class SpeechHealthResponse(BaseModel):
    """Status payload describing whether the local speech model is ready."""

    engine: str = Field(..., description="Active speech engine identifier (e.g., vosk).")
    status: SpeechEngineStatus = Field(..., description="Engine and model readiness state.")
    model_configured: bool = Field(
        ..., description="True when a valid local model directory was found."
    )
    model_path: str = Field(..., description="Configured relative or target model location.")
    message: str = Field(..., description="Human-readable setup or readiness guidance.")


class TranscriptionResponse(BaseModel):
    """Structured response returned by POST /api/speech/transcribe."""

    status: TranscriptionStatus = Field(..., description="Result status of transcription.")
    text: str = Field(default="", description="Recognized speech transcript.")
    engine: str = Field(..., description="Speech engine used for transcription.")
    confidence: Optional[float] = Field(
        default=None,
        ge=0.0,
        le=1.0,
        description="Mean acoustic confidence reported by the recognizer when available.",
    )
    duration_ms: float = Field(
        ..., ge=0.0, description="Backend transcription duration in milliseconds."
    )
    audio_duration_seconds: float = Field(
        default=0.0,
        ge=0.0,
        description="Duration of the validated audio clip in seconds.",
    )
    error_code: Optional[str] = Field(
        default=None,
        description="Safe machine-readable diagnostic error code when transcription fails.",
    )
    message: str = Field(..., description="Safe human-readable status message.")


class HardwareInfo(BaseModel):
    """Host CPU and CUDA capability summary recorded alongside benchmarks."""

    cpu: str
    cpu_cores: int = Field(..., ge=1)
    cuda_available: bool
    cuda_device_count: int = Field(..., ge=0)


class EngineSummary(BaseModel):
    """Readiness and configuration details for a speech recognition engine."""

    engine: str
    status: SpeechEngineStatus
    model_name: str
    device: str
    compute_type: str
    ready: bool
    model_load_ms: Optional[float] = Field(default=None, ge=0.0)
    message: str


class SpeechEnginesResponse(BaseModel):
    """Response returned by GET /api/speech/engines."""

    hardware: HardwareInfo
    engines: List[EngineSummary]


class EngineBenchmarkResult(BaseModel):
    """Per-engine outcome from running identical WAV audio through the benchmark."""

    engine: str
    status: TranscriptionStatus
    raw_transcript: str = ""
    normalized_transcript: str = ""
    wer: Optional[float] = Field(default=None, ge=0.0)
    exact_match: Optional[bool] = None
    card_match: Optional[bool] = None
    lane_match: Optional[bool] = None
    location_match: Optional[bool] = None
    action_match: Optional[bool] = None
    confidence: Optional[float] = Field(default=None, ge=0.0, le=1.0)
    latency_ms: float = Field(..., ge=0.0)
    model_load_ms: Optional[float] = Field(default=None, ge=0.0)
    device: str = "cpu"
    compute_type: str = "default"
    error_code: Optional[str] = None
    error_message: Optional[str] = None


class BenchmarkResponse(BaseModel):
    """Response returned by POST /api/speech/benchmark."""

    expected_transcript: str = ""
    audio_duration_seconds: float = Field(..., ge=0.0)
    audio_diagnostics: Optional[Dict[str, float]] = None
    saved_sample_path: Optional[str] = None
    hardware: HardwareInfo
    results: List[EngineBenchmarkResult]
    summary_note: str
