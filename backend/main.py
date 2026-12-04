"""FastAPI entry point for the VOXARE backend."""

from functools import lru_cache

from fastapi import Depends, FastAPI, File, Form, UploadFile
from fastapi.responses import JSONResponse
from pydantic import BaseModel

from backend.commands import parse_gaming_command
from backend.config import settings
from backend.models.commands import CommandParseRequest, CommandParseResponse
from backend.models.speech import (
    BenchmarkResponse,
    SpeechEnginesResponse,
    SpeechHealthResponse,
    TranscriptionResponse,
    TranscriptionStatus,
)
from backend.speech import (
    EmptyAudioError,
    FasterWhisperRecognizer,
    InvalidAudioError,
    SpeechBenchmarkService,
    SpeechTranscriptionService,
    VoskSpeechRecognizer,
)


class HealthResponse(BaseModel):
    """Schema returned by the service health check endpoint."""

    status: str
    service: str
    version: str
    environment: str


app = FastAPI(
    title=settings.app_name,
    description=settings.app_description,
    version=settings.app_version,
)


@lru_cache(maxsize=1)
def get_speech_service() -> SpeechTranscriptionService:
    """Provide a cached SpeechTranscriptionService backed by local Vosk."""
    return SpeechTranscriptionService(recognizer=VoskSpeechRecognizer())


@lru_cache(maxsize=1)
def get_benchmark_service() -> SpeechBenchmarkService:
    """Provide a cached SpeechBenchmarkService for Vosk vs faster-whisper."""
    return SpeechBenchmarkService(
        vosk_recognizer=VoskSpeechRecognizer(),
        whisper_recognizer=FasterWhisperRecognizer(),
    )


@app.get("/health", response_model=HealthResponse, tags=["system"])
def health_check() -> HealthResponse:
    """Return basic service status to confirm the backend is running."""
    return HealthResponse(
        status="ok",
        service=settings.app_name,
        version=settings.app_version,
        environment=settings.environment,
    )


@app.get("/api/speech/status", response_model=SpeechHealthResponse, tags=["speech"])
def speech_status(
    speech_service: SpeechTranscriptionService = Depends(get_speech_service),
) -> SpeechHealthResponse:
    """Report whether the offline speech recognition engine and model are ready."""
    return speech_service.get_status()


@app.post("/api/speech/transcribe", response_model=TranscriptionResponse, tags=["speech"])
async def transcribe_speech(
    file: UploadFile = File(...),
    speech_service: SpeechTranscriptionService = Depends(get_speech_service),
):
    """Transcribe an uploaded PCM WAV voice recording using the offline speech engine."""
    audio_bytes = await file.read()
    result = speech_service.transcribe_audio(audio_bytes)

    status_code_map = {
        TranscriptionStatus.SUCCESS: 200,
        TranscriptionStatus.NO_SPEECH_DETECTED: 200,
        TranscriptionStatus.EMPTY_AUDIO: 400,
        TranscriptionStatus.INVALID_AUDIO: 400,
        TranscriptionStatus.MODEL_MISSING: 503,
        TranscriptionStatus.TRANSCRIPTION_FAILED: 500,
    }
    status_code = status_code_map.get(result.status, 500)
    if status_code == 200:
        return result
    return JSONResponse(status_code=status_code, content=result.model_dump())


@app.get("/api/speech/engines", response_model=SpeechEnginesResponse, tags=["speech"])
def list_speech_engines(
    benchmark_service: SpeechBenchmarkService = Depends(get_benchmark_service),
) -> SpeechEnginesResponse:
    """Report hardware capabilities and readiness of Vosk and faster-whisper."""
    return benchmark_service.get_engine_summaries()


@app.post("/api/speech/benchmark", response_model=BenchmarkResponse, tags=["speech"])
async def benchmark_speech_engines(
    file: UploadFile = File(...),
    expected_transcript: str = Form(default=""),
    save_sample: bool = Form(default=False),
    benchmark_service: SpeechBenchmarkService = Depends(get_benchmark_service),
):
    """Run identical WAV audio sequentially through Vosk and faster-whisper."""
    audio_bytes = await file.read()
    try:
        return benchmark_service.benchmark_audio(
            audio_bytes=audio_bytes,
            expected_transcript=expected_transcript,
            save_sample=save_sample,
        )
    except (EmptyAudioError, InvalidAudioError) as exc:
        return JSONResponse(
            status_code=400,
            content={"detail": str(exc)},
        )


@app.post("/api/commands/parse", response_model=CommandParseResponse, tags=["commands"])
def parse_command(payload: CommandParseRequest) -> CommandParseResponse:
    """Parse a recognized voice transcript into structured Clash Royale commands."""
    return parse_gaming_command(payload.transcript)
