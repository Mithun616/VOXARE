"""FastAPI entry point for the VOXARE backend."""

import asyncio
import logging
import threading
import time
from collections import defaultdict, deque
from functools import lru_cache
from typing import Deque, Dict, Optional

import cv2
import numpy as np
from fastapi import (
    Depends,
    FastAPI,
    File,
    Form,
    Query,
    Request,
    Response,
    UploadFile,
    WebSocket,
    WebSocketDisconnect,
)
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from pydantic import BaseModel, Field
from starlette.concurrency import run_in_threadpool

from backend.commands import parse_gaming_command
from backend.config import settings
from backend.fusion import fuse_voice_and_vision_context
from backend.game import WebRoyaleController
from backend.models.commands import CommandParseRequest, CommandParseResponse
from backend.models.engine import (
    ExecutionMode,
    ExecutionOutcome,
    MockArenaState,
    PipelineExecuteRequest,
)
from backend.models.fusion import FusionAnalysisResponse
from backend.models.game import (
    GameCommandRequest,
    GameCommandResponse,
    GameControlRequest,
    GameStateResponse,
)
from backend.models.speech import (
    BenchmarkResponse,
    SpeechEnginesResponse,
    SpeechHealthResponse,
    TranscriptionResponse,
    TranscriptionStatus,
)
from backend.models.vision import (
    CardDetectionResponse,
    HudAnalysisResult,
    YoloModelStatusResponse,
)
from backend.simulation import MockArena, SafeExecutionRouter
from backend.speech import (
    EmptyAudioError,
    FasterWhisperRecognizer,
    InvalidAudioError,
    SpeechBenchmarkService,
    SpeechTranscriptionService,
    VoskSpeechRecognizer,
)
from backend.speech.base import MAX_AUDIO_BYTES
from backend.vision import (
    InvalidVisionImageError,
    YoloCardDetector,
    YoloModelInvalidError,
    YoloModelUnavailableError,
    analyze_hud_image,
)

logger = logging.getLogger(__name__)


class HealthResponse(BaseModel):
    """Schema returned by the service health check endpoint."""

    status: str
    service: str
    version: str
    environment: str


class ArenaResetRequest(BaseModel):
    """Optional custom starting state when resetting Mock Arena."""

    hand: Optional[list[str]] = Field(default=None, min_length=1, max_length=4)
    next_card: Optional[str] = None
    deck_cycle: Optional[list[str]] = None
    elixir: float = Field(default=8.0, ge=0.0, le=10.0)


class SlidingWindowRateLimiter:
    """Thread-safe per-client sliding-window rate limiter for expensive endpoints."""

    def __init__(self, max_requests: int = 30, window_seconds: float = 60.0) -> None:
        self._max_requests = max_requests
        self._window_seconds = window_seconds
        self._hits: Dict[str, Deque[float]] = defaultdict(deque)
        self._lock = threading.Lock()

    def allow(self, client_key: str) -> bool:
        if self._max_requests <= 0:
            return True
        now = time.monotonic()
        cutoff = now - self._window_seconds
        with self._lock:
            bucket = self._hits[client_key]
            while bucket and bucket[0] < cutoff:
                bucket.popleft()
            if len(bucket) >= self._max_requests:
                return False
            bucket.append(now)
            return True

    def reset(self) -> None:
        with self._lock:
            self._hits.clear()


speech_rate_limiter = SlidingWindowRateLimiter(
    max_requests=settings.rate_limit_per_min,
    window_seconds=60.0,
)


app = FastAPI(
    title=settings.app_name,
    description=settings.app_description,
    version=settings.app_version,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=list(settings.cors_origins),
    allow_credentials=False,
    allow_methods=["GET", "POST"],
    allow_headers=["Content-Type"],
)


@app.middleware("http")
async def add_security_headers(request: Request, call_next):
    """Attach defensive HTTP security headers to all API responses."""
    response = await call_next(request)
    response.headers.setdefault("X-Content-Type-Options", "nosniff")
    response.headers.setdefault("X-Frame-Options", "DENY")
    response.headers.setdefault("Referrer-Policy", "strict-origin-when-cross-origin")
    response.headers.setdefault("Permissions-Policy", "microphone=(self)")
    response.headers.setdefault(
        "Content-Security-Policy",
        "default-src 'self'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; script-src 'self'; connect-src 'self' ws: wss:",
    )
    return response


@lru_cache(maxsize=1)
def get_vosk_recognizer() -> VoskSpeechRecognizer:
    """Share a single lazy-loaded Vosk recognizer across endpoints."""
    return VoskSpeechRecognizer()


@lru_cache(maxsize=1)
def get_faster_whisper_recognizer() -> FasterWhisperRecognizer:
    """Share a single lazy-loaded faster-whisper recognizer across endpoints."""
    return FasterWhisperRecognizer()


@lru_cache(maxsize=1)
def get_speech_service() -> SpeechTranscriptionService:
    """Provide a cached SpeechTranscriptionService backed by the shared Vosk recognizer."""
    return SpeechTranscriptionService(recognizer=get_vosk_recognizer())


@lru_cache(maxsize=1)
def get_faster_whisper_speech_service() -> SpeechTranscriptionService:
    """Provide a cached SpeechTranscriptionService backed by shared Faster-Whisper recognizer."""
    return SpeechTranscriptionService(recognizer=get_faster_whisper_recognizer())


@lru_cache(maxsize=1)
def get_benchmark_service() -> SpeechBenchmarkService:
    """Provide a cached SpeechBenchmarkService reusing shared recognizer instances."""
    return SpeechBenchmarkService(
        vosk_recognizer=get_vosk_recognizer(),
        whisper_recognizer=get_faster_whisper_recognizer(),
    )


@lru_cache(maxsize=1)
def get_execution_router() -> SafeExecutionRouter:
    """Provide a cached SafeExecutionRouter backed by an isolated MockArena."""
    return SafeExecutionRouter(arena=MockArena())


@lru_cache(maxsize=1)
def get_yolo_detector() -> YoloCardDetector:
    """Share a single lazy-loaded YOLO11s ONNX detector across API requests."""
    return YoloCardDetector()


@lru_cache(maxsize=1)
def get_webroyale_controller() -> WebRoyaleController:
    """Share a single Playwright live game controller (control OFF by default)."""
    return WebRoyaleController(yolo_detector=get_yolo_detector())


async def _read_bounded_upload(file: UploadFile) -> bytes:
    """Read an uploaded file with a strict 10 MB byte limit before decoding."""
    data = await file.read(MAX_AUDIO_BYTES + 1)
    if len(data) > MAX_AUDIO_BYTES:
        raise InvalidAudioError(
            f"Uploaded file exceeds the {MAX_AUDIO_BYTES // (1024 * 1024)} MB limit."
        )
    return data


def _check_rate_limit(request: Request) -> Optional[JSONResponse]:
    client_ip = request.client.host if request.client else "unknown"
    if not speech_rate_limiter.allow(client_ip):
        return JSONResponse(
            status_code=429,
            content={"detail": "Rate limit exceeded for speech processing. Please wait a moment."},
        )
    return None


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


def _resolve_transcribe_service(
    engine: str,
    vosk_service: SpeechTranscriptionService,
) -> tuple[SpeechTranscriptionService, bool]:
    """Resolve requested transcription service; returns (service, allow_vosk_fallback)."""
    normalized = engine.strip().lower()
    if normalized == "vosk" or (
        normalized == "auto" and get_speech_service in app.dependency_overrides
    ):
        return vosk_service, False
    whisper_svc = get_faster_whisper_speech_service()
    if normalized == "faster-whisper":
        return whisper_svc, False
    if normalized == "auto":
        if get_faster_whisper_recognizer().is_ready():
            return whisper_svc, True
        return vosk_service, False
    raise ValueError("Unsupported speech engine. Choose 'auto', 'faster-whisper', or 'vosk'.")


@app.post("/api/speech/transcribe", response_model=TranscriptionResponse, tags=["speech"])
async def transcribe_speech(
    request: Request,
    file: UploadFile = File(...),
    engine: str = Form(default="auto"),
    speech_service: SpeechTranscriptionService = Depends(get_speech_service),
):
    """Transcribe an uploaded PCM WAV recording with selectable engine and safe fallback."""
    limited = _check_rate_limit(request)
    if limited is not None:
        return limited

    try:
        active_service, allow_fallback = _resolve_transcribe_service(engine, speech_service)
    except ValueError as exc:
        return JSONResponse(
            status_code=400,
            content=TranscriptionResponse(
                status=TranscriptionStatus.INVALID_AUDIO,
                text="",
                engine=engine,
                duration_ms=0.0,
                audio_duration_seconds=0.0,
                message=str(exc),
            ).model_dump(),
        )

    try:
        audio_bytes = await _read_bounded_upload(file)
    except InvalidAudioError as exc:
        return JSONResponse(
            status_code=413,
            content=TranscriptionResponse(
                status=TranscriptionStatus.INVALID_AUDIO,
                text="",
                engine=active_service.get_status().engine,
                duration_ms=0.0,
                audio_duration_seconds=0.0,
                message=str(exc),
            ).model_dump(),
        )

    try:
        result = await asyncio.wait_for(
            run_in_threadpool(active_service.transcribe_audio, audio_bytes),
            timeout=settings.speech_timeout_seconds,
        )
        if allow_fallback and result.status in {
            TranscriptionStatus.MODEL_MISSING,
            TranscriptionStatus.ENGINE_UNAVAILABLE,
            TranscriptionStatus.TRANSCRIPTION_FAILED,
        }:
            result = await asyncio.wait_for(
                run_in_threadpool(speech_service.transcribe_audio, audio_bytes),
                timeout=settings.speech_timeout_seconds,
            )
    except asyncio.TimeoutError:
        return JSONResponse(
            status_code=504,
            content=TranscriptionResponse(
                status=TranscriptionStatus.TRANSCRIPTION_FAILED,
                text="",
                engine=active_service.get_status().engine,
                duration_ms=round(settings.speech_timeout_seconds * 1000.0, 2),
                audio_duration_seconds=0.0,
                error_code="timeout",
                message="Speech transcription timed out.",
            ).model_dump(),
        )

    status_code_map = {
        TranscriptionStatus.SUCCESS: 200,
        TranscriptionStatus.NO_SPEECH_DETECTED: 200,
        TranscriptionStatus.EMPTY_AUDIO: 400,
        TranscriptionStatus.INVALID_AUDIO: 400,
        TranscriptionStatus.MODEL_MISSING: 503,
        TranscriptionStatus.ENGINE_UNAVAILABLE: 503,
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
    request: Request,
    file: UploadFile = File(...),
    expected_transcript: str = Form(default="", max_length=500),
    save_sample: bool = Form(default=False),
    benchmark_service: SpeechBenchmarkService = Depends(get_benchmark_service),
):
    """Run identical WAV audio sequentially through Vosk and faster-whisper."""
    limited = _check_rate_limit(request)
    if limited is not None:
        return limited

    try:
        audio_bytes = await _read_bounded_upload(file)
    except InvalidAudioError as exc:
        return JSONResponse(status_code=413, content={"detail": str(exc)})

    try:
        return await asyncio.wait_for(
            run_in_threadpool(
                benchmark_service.benchmark_audio,
                audio_bytes,
                expected_transcript,
                save_sample,
            ),
            timeout=settings.speech_timeout_seconds * 2.0,
        )
    except asyncio.TimeoutError:
        return JSONResponse(
            status_code=504,
            content={"detail": "Offline speech benchmark timed out."},
        )
    except (EmptyAudioError, InvalidAudioError) as exc:
        return JSONResponse(status_code=400, content={"detail": str(exc)})
    except Exception:
        logger.exception("Unexpected error during speech benchmark")
        return JSONResponse(
            status_code=500,
            content={"detail": "Offline speech benchmark failed while processing audio."},
        )


@app.post("/api/commands/parse", response_model=CommandParseResponse, tags=["commands"])
def parse_command(payload: CommandParseRequest):
    """Parse a recognized voice transcript into structured Clash Royale commands."""
    try:
        return parse_gaming_command(
            payload.transcript,
            asr_confidence=payload.asr_confidence,
            min_confidence=payload.min_confidence,
        )
    except Exception:
        logger.exception("Command parser raised an unexpected exception")
        return JSONResponse(
            status_code=500,
            content={
                "error_code": "command_parser_failed",
                "detail": "Command parser encountered an unexpected internal error.",
            },
        )


@app.get("/api/arena/state", response_model=MockArenaState, tags=["simulation"])
def get_arena_state(
    router: SafeExecutionRouter = Depends(get_execution_router),
) -> MockArenaState:
    """Return the current Mock Arena hand, elixir, and action history."""
    return router.arena.get_state()


@app.post("/api/arena/reset", response_model=MockArenaState, tags=["simulation"])
def reset_arena_state(
    payload: Optional[ArenaResetRequest] = None,
    router: SafeExecutionRouter = Depends(get_execution_router),
) -> MockArenaState:
    """Reset the Mock Arena to default or caller-specified deterministic state."""
    if payload is None:
        return router.arena.reset()
    return router.arena.reset(
        hand=payload.hand,
        next_card=payload.next_card,
        deck_cycle=payload.deck_cycle,
        elixir=payload.elixir,
    )


@app.post("/api/pipeline/execute", response_model=ExecutionOutcome, tags=["pipeline"])
def execute_pipeline(
    payload: PipelineExecuteRequest,
    router: SafeExecutionRouter = Depends(get_execution_router),
):
    """Parse, validate, and safely route a command to Mock Arena or read-only Advisory."""
    try:
        t0 = time.perf_counter()
        parsed = parse_gaming_command(
            payload.transcript,
            asr_confidence=payload.asr_confidence,
            min_confidence=payload.min_confidence,
        )
        parse_ms = round((time.perf_counter() - t0) * 1000.0, 3)
        outcome = router.route_and_execute(
            parsed=parsed,
            execution_mode=payload.execution_mode,
            external_state=payload.external_state,
            allow_confirmed=payload.confirm_proposed,
        )
        if outcome.stage_latency_ms is not None:
            outcome.stage_latency_ms.parse_ms = parse_ms
            outcome.stage_latency_ms.total_ms = round(
                parse_ms
                + outcome.stage_latency_ms.validate_ms
                + outcome.stage_latency_ms.execute_ms,
                3,
            )
        return outcome
    except Exception:
        logger.exception("Execution pipeline raised an unexpected exception")
        return JSONResponse(
            status_code=500,
            content={
                "error_code": "pipeline_execution_failed",
                "detail": "Execution pipeline encountered an unexpected internal error.",
            },
        )


@app.post("/api/vision/analyze-hud", response_model=HudAnalysisResult, tags=["vision"])
async def analyze_screenshot_hud(file: UploadFile = File(...)):
    """Inspect an uploaded Clash Royale screenshot for calibrated HUD and elixir bounds."""
    try:
        image_bytes = await _read_bounded_upload(file)
    except InvalidAudioError as exc:
        return JSONResponse(status_code=413, content={"detail": str(exc)})

    if not image_bytes:
        return JSONResponse(status_code=400, content={"detail": "Uploaded image is empty."})

    arr = np.frombuffer(image_bytes, dtype=np.uint8)
    image = await run_in_threadpool(cv2.imdecode, arr, cv2.IMREAD_UNCHANGED)
    if image is None or image.size == 0:
        return JSONResponse(
            status_code=400,
            content={"detail": "Could not decode uploaded image file."},
        )

    try:
        return await run_in_threadpool(analyze_hud_image, image)
    except ValueError as exc:
        return JSONResponse(status_code=400, content={"detail": str(exc)})


@app.get("/api/vision/status", response_model=YoloModelStatusResponse, tags=["vision"])
def vision_model_status(
    detector: YoloCardDetector = Depends(get_yolo_detector),
) -> YoloModelStatusResponse:
    """Report availability and metadata for the local YOLO11s ONNX model."""
    return detector.get_status()


@app.post("/api/vision/detect-cards", response_model=CardDetectionResponse, tags=["vision"])
async def detect_cards_in_screenshot(
    request: Request,
    file: UploadFile = File(...),
    conf_threshold: float = Query(default=settings.yolo_default_conf_threshold, ge=0.05, le=0.99),
    iou_threshold: float = Query(default=settings.yolo_default_iou_threshold, ge=0.05, le=0.95),
    detector: YoloCardDetector = Depends(get_yolo_detector),
):
    """Run read-only YOLO11s ONNX object detection on an uploaded screenshot."""
    limited = _check_rate_limit(request)
    if limited is not None:
        return limited

    try:
        image_bytes = await _read_bounded_upload(file)
    except InvalidAudioError as exc:
        return JSONResponse(status_code=413, content={"detail": str(exc)})

    if not image_bytes:
        return JSONResponse(status_code=400, content={"detail": "Uploaded image is empty."})

    arr = np.frombuffer(image_bytes, dtype=np.uint8)
    image = await run_in_threadpool(cv2.imdecode, arr, cv2.IMREAD_UNCHANGED)
    if image is None or image.size == 0:
        return JSONResponse(
            status_code=400,
            content={"detail": "Could not decode uploaded image file."},
        )

    height, width = int(image.shape[0]), int(image.shape[1])

    try:
        return await asyncio.wait_for(
            run_in_threadpool(detector.detect_bgr, image, conf_threshold, iou_threshold),
            timeout=settings.speech_timeout_seconds,
        )
    except asyncio.TimeoutError:
        return JSONResponse(
            status_code=504,
            content=CardDetectionResponse(
                success=False,
                model="YOLO11s",
                model_status="timeout",
                image_width=width,
                image_height=height,
                conf_threshold=conf_threshold,
                iou_threshold=iou_threshold,
                detections=[],
                message="Vision inference timed out before completing.",
            ).model_dump(),
        )
    except InvalidVisionImageError as exc:
        return JSONResponse(status_code=400, content={"detail": str(exc)})
    except YoloModelUnavailableError as exc:
        return JSONResponse(
            status_code=503,
            content=CardDetectionResponse(
                success=False,
                model="YOLO11s",
                model_status="model_missing",
                image_width=width,
                image_height=height,
                conf_threshold=conf_threshold,
                iou_threshold=iou_threshold,
                detections=[],
                message=str(exc),
            ).model_dump(),
        )
    except YoloModelInvalidError as exc:
        return JSONResponse(
            status_code=503,
            content=CardDetectionResponse(
                success=False,
                model="YOLO11s",
                model_status="invalid_model",
                image_width=width,
                image_height=height,
                conf_threshold=conf_threshold,
                iou_threshold=iou_threshold,
                detections=[],
                message=str(exc),
            ).model_dump(),
        )
    except Exception:
        logger.exception("YOLO11s vision detection failed unexpectedly")
        return JSONResponse(
            status_code=500,
            content={
                "error_code": "vision_detection_failed",
                "detail": "YOLO11s vision inference encountered an unexpected internal error.",
            },
        )


@app.post("/api/fusion/analyze", response_model=FusionAnalysisResponse, tags=["fusion"])
async def analyze_voice_and_vision_context(
    request: Request,
    file: UploadFile = File(...),
    transcript: str = Form(default="", max_length=500),
    is_final: bool = Form(default=True),
    asr_confidence: Optional[float] = Form(default=None, ge=0.0, le=1.0),
    execution_mode: ExecutionMode = Form(default=ExecutionMode.ADVISORY_ONLY),
    conf_threshold: float = Form(default=settings.yolo_default_conf_threshold, ge=0.05, le=0.99),
    iou_threshold: float = Form(default=settings.yolo_default_iou_threshold, ge=0.05, le=0.95),
    detector: YoloCardDetector = Depends(get_yolo_detector),
    router: SafeExecutionRouter = Depends(get_execution_router),
):
    """Fuse a finalized voice transcript with YOLO11s detections (strictly read-only)."""
    limited = _check_rate_limit(request)
    if limited is not None:
        return limited

    try:
        image_bytes = await _read_bounded_upload(file)
    except InvalidAudioError as exc:
        return JSONResponse(status_code=413, content={"detail": str(exc)})

    if not image_bytes:
        return JSONResponse(status_code=400, content={"detail": "Uploaded image is empty."})

    arr = np.frombuffer(image_bytes, dtype=np.uint8)
    image = await run_in_threadpool(cv2.imdecode, arr, cv2.IMREAD_UNCHANGED)
    if image is None or image.size == 0:
        return JSONResponse(
            status_code=400,
            content={"detail": "Could not decode uploaded image file."},
        )

    height, width = int(image.shape[0]), int(image.shape[1])

    try:
        vision_result = await asyncio.wait_for(
            run_in_threadpool(detector.detect_bgr, image, conf_threshold, iou_threshold),
            timeout=settings.speech_timeout_seconds,
        )
    except asyncio.TimeoutError:
        return JSONResponse(
            status_code=504,
            content={"detail": "YOLO11s vision inference timed out during context fusion."},
        )
    except YoloModelUnavailableError as exc:
        return JSONResponse(
            status_code=503,
            content=CardDetectionResponse(
                success=False,
                model="YOLO11s",
                model_status="model_missing",
                image_width=width,
                image_height=height,
                conf_threshold=conf_threshold,
                iou_threshold=iou_threshold,
                detections=[],
                message=str(exc),
            ).model_dump(),
        )
    except YoloModelInvalidError as exc:
        return JSONResponse(
            status_code=503,
            content=CardDetectionResponse(
                success=False,
                model="YOLO11s",
                model_status="invalid_model",
                image_width=width,
                image_height=height,
                conf_threshold=conf_threshold,
                iou_threshold=iou_threshold,
                detections=[],
                message=str(exc),
            ).model_dump(),
        )
    except Exception:
        logger.exception("Voice + vision context fusion failed unexpectedly")
        return JSONResponse(
            status_code=500,
            content={
                "error_code": "context_fusion_failed",
                "detail": "Context fusion encountered an unexpected internal error.",
            },
        )

    snapshot = router.arena.snapshot() if execution_mode == ExecutionMode.MOCK_ARENA else None
    return fuse_voice_and_vision_context(
        transcript=transcript,
        vision_result=vision_result,
        is_final_transcript=is_final,
        asr_confidence=asr_confidence,
        execution_mode=execution_mode,
        arena_snapshot=snapshot,
        confirm_proposed=False,
    )


# ---------------------------------------------------------------------------
# Live Browser Game Integration (https://webroyale.dev/, Training Camp only)
# ---------------------------------------------------------------------------


@app.get("/api/game/status", response_model=GameStateResponse, tags=["game"])
async def game_status(
    controller: WebRoyaleController = Depends(get_webroyale_controller),
) -> GameStateResponse:
    """Return live browser status, safety control flag, deck mapping, and click log."""
    return controller.get_status_snapshot()


@app.post("/api/game/start", response_model=GameStateResponse, tags=["game"])
async def game_start(
    controller: WebRoyaleController = Depends(get_webroyale_controller),
):
    """Open the Playwright live browser window targeting https://webroyale.dev/."""
    try:
        return await controller.start()
    except RuntimeError as exc:
        return JSONResponse(status_code=503, content={"detail": str(exc)})
    except Exception:
        logger.exception("Failed to start Playwright live browser session")
        return JSONResponse(
            status_code=500,
            content={"detail": "Unexpected failure starting live browser session."},
        )


@app.post("/api/game/stop", response_model=GameStateResponse, tags=["game"])
async def game_stop(
    controller: WebRoyaleController = Depends(get_webroyale_controller),
) -> GameStateResponse:
    """Close the Playwright live browser window and disable real control."""
    return await controller.stop()


@app.get("/api/game/frame", tags=["game"])
async def game_frame(
    controller: WebRoyaleController = Depends(get_webroyale_controller),
):
    """Capture and return the latest live browser screenshot as image/png."""
    try:
        png = await controller.get_latest_frame_png()
    except Exception as exc:
        return JSONResponse(status_code=503, content={"detail": str(exc)})
    if png is None:
        return JSONResponse(
            status_code=503,
            content={"detail": "Live game browser is stopped. Start it via POST /api/game/start."},
        )
    return Response(content=png, media_type="image/png")


@app.get("/api/game/state", response_model=GameStateResponse, tags=["game"])
async def game_state(
    controller: WebRoyaleController = Depends(get_webroyale_controller),
):
    """Capture and analyze the latest frame (YOLO boxes, approximate elixir, hand slots)."""
    try:
        return await controller.capture_and_analyze()
    except Exception as exc:
        return JSONResponse(status_code=503, content={"detail": str(exc)})


@app.post("/api/game/control", response_model=GameStateResponse, tags=["game"])
async def game_control(
    payload: GameControlRequest,
    controller: WebRoyaleController = Depends(get_webroyale_controller),
) -> GameStateResponse:
    """Explicitly turn Playwright real click control ON or OFF."""
    return controller.set_control_enabled(payload.enabled)


@app.post("/api/game/kill", response_model=GameStateResponse, tags=["game"])
async def game_kill(
    controller: WebRoyaleController = Depends(get_webroyale_controller),
) -> GameStateResponse:
    """Instant kill switch: forces REAL_CONTROL_ENABLED to OFF immediately."""
    return controller.kill()


@app.post("/api/game/command", response_model=GameCommandResponse, tags=["game"])
async def game_command(
    payload: GameCommandRequest,
    controller: WebRoyaleController = Depends(get_webroyale_controller),
):
    """Parse a finalized voice command and execute one guarded click sequence when confirmed."""
    result = await controller.process_command(
        transcript=payload.transcript,
        is_final=payload.is_final,
        confirmed=payload.confirmed,
        accept_yolo_suggestions=payload.accept_yolo_suggestions,
        target_override_region=payload.target_override_region,
    )
    if result.status == "blocked_interim":
        return JSONResponse(status_code=400, content=result.model_dump())
    return result


@app.websocket("/ws/game")
async def game_stream_ws(websocket: WebSocket) -> None:
    """Stream live frames, YOLO detections, and approximate elixir at ~2.5 fps."""
    await websocket.accept()
    controller = get_webroyale_controller()
    try:
        while True:
            state = await controller.capture_and_analyze()
            await websocket.send_json(state.model_dump())
            await asyncio.sleep(0.4)
    except WebSocketDisconnect:
        return
    except Exception:
        return
