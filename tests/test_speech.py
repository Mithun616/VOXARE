"""Tests for Milestone 2 offline speech recognition service and FastAPI endpoints."""

import io
import struct
import wave
from pathlib import Path

from fastapi.testclient import TestClient

from backend.main import app, get_speech_service
from backend.models.speech import (
    SpeechEngineStatus,
    SpeechHealthResponse,
    TranscriptionStatus,
)
from backend.speech.base import (
    EmptyAudioError,
    InvalidAudioError,
    SpeechModelNotFoundError,
    SpeechRecognizer,
    decode_and_validate_wav,
)
from backend.speech.service import SpeechTranscriptionService
from backend.speech.vosk_recognizer import VoskSpeechRecognizer


def _make_wav_bytes(
    duration_seconds: float = 0.5,
    sample_rate: int = 16000,
    channels: int = 1,
) -> bytes:
    """Create valid 16-bit PCM WAV bytes in memory for testing."""
    frame_count = int(sample_rate * duration_seconds)
    samples = [0] * (frame_count * channels)
    buf = io.BytesIO()
    with wave.open(buf, "wb") as wav_file:
        wav_file.setnchannels(channels)
        wav_file.setsampwidth(2)
        wav_file.setframerate(sample_rate)
        wav_file.writeframes(struct.pack(f"<{len(samples)}h", *samples))
    return buf.getvalue()


class _FakeSpeechRecognizer(SpeechRecognizer):
    """Controlled test recognizer to verify pipeline behavior without a 40 MB model."""

    engine_name = "vosk-mock"

    def __init__(self, transcript: str = "", error: Exception | None = None) -> None:
        self._transcript = transcript
        self._error = error
        self.received_sample_rates: list[int] = []
        self.received_byte_lengths: list[int] = []

    def is_ready(self) -> bool:
        return self._error is None

    def get_status(self) -> SpeechHealthResponse:
        return SpeechHealthResponse(
            engine=self.engine_name,
            status=SpeechEngineStatus.READY,
            model_configured=True,
            model_path="models/vosk",
            message="Mock recognizer ready.",
        )

    def transcribe_pcm16(self, pcm_bytes: bytes, sample_rate: int = 16000) -> str:
        self.received_sample_rates.append(sample_rate)
        self.received_byte_lengths.append(len(pcm_bytes))
        if self._error is not None:
            raise self._error
        return self._transcript


def test_decode_and_validate_wav_resamples_stereo_44100() -> None:
    """Stereo 44.1 kHz PCM WAV should normalize to 16 kHz mono 16-bit PCM."""
    wav_bytes = _make_wav_bytes(duration_seconds=0.5, sample_rate=44100, channels=2)
    pcm_bytes, sample_rate, duration = decode_and_validate_wav(wav_bytes)

    assert sample_rate == 16000
    assert duration == 0.5
    # 0.5s * 16000 samples/s * 2 bytes/sample = 16000 bytes
    assert len(pcm_bytes) == 16000


def test_decode_and_validate_wav_rejects_empty_and_invalid() -> None:
    """Empty bytes, ultra-short clips, and non-WAV payloads should fail cleanly."""
    try:
        decode_and_validate_wav(b"")
        raise AssertionError("Expected EmptyAudioError for empty bytes")
    except EmptyAudioError:
        pass

    try:
        decode_and_validate_wav(_make_wav_bytes(duration_seconds=0.02))
        raise AssertionError("Expected EmptyAudioError for ultra-short recording")
    except EmptyAudioError:
        pass

    try:
        decode_and_validate_wav(b"not-a-wav-file")
        raise AssertionError("Expected InvalidAudioError for corrupted bytes")
    except InvalidAudioError:
        pass


def test_vosk_recognizer_handles_missing_model_gracefully(tmp_path: Path) -> None:
    """Missing model directory should report MODEL_MISSING without crashing."""
    recognizer = VoskSpeechRecognizer(model_dir=tmp_path / "missing_vosk")
    assert recognizer.is_ready() is False

    status = recognizer.get_status()
    assert status.status == SpeechEngineStatus.MODEL_MISSING
    assert status.model_configured is False

    service = SpeechTranscriptionService(recognizer=recognizer)
    result = service.transcribe_audio(_make_wav_bytes(duration_seconds=0.4))
    assert result.status == TranscriptionStatus.MODEL_MISSING
    assert result.text == ""


def test_speech_status_endpoint_available() -> None:
    """GET /api/speech/status should return structured readiness JSON."""
    client = TestClient(app)
    response = client.get("/api/speech/status")
    assert response.status_code == 200
    payload = response.json()
    assert payload["engine"] == "vosk"
    assert payload["status"] in {"ready", "model_missing", "engine_unavailable"}


def test_transcribe_endpoint_success_with_mocked_recognizer() -> None:
    """POST /api/speech/transcribe should return transcript and timing on valid WAV."""
    fake = _FakeSpeechRecognizer(transcript="play fireball near the right bridge")
    app.dependency_overrides[get_speech_service] = lambda: SpeechTranscriptionService(fake)
    try:
        client = TestClient(app)
        wav_bytes = _make_wav_bytes(duration_seconds=0.6, sample_rate=16000, channels=1)
        response = client.post(
            "/api/speech/transcribe",
            files={"file": ("command.wav", wav_bytes, "audio/wav")},
        )
    finally:
        app.dependency_overrides.clear()

    assert response.status_code == 200
    payload = response.json()
    assert payload["status"] == "success"
    assert payload["text"] == "play fireball near the right bridge"
    assert payload["engine"] == "vosk-mock"
    assert payload["duration_ms"] >= 0.0
    assert payload["audio_duration_seconds"] == 0.6
    assert fake.received_sample_rates == [16000]


def test_transcribe_endpoint_handles_no_speech_empty_invalid_and_errors() -> None:
    """Endpoint should return structured responses for no speech, invalid input, and errors."""
    # 1. No speech detected
    app.dependency_overrides[get_speech_service] = lambda: SpeechTranscriptionService(
        _FakeSpeechRecognizer(transcript="   ")
    )
    try:
        client = TestClient(app)
        res_empty_speech = client.post(
            "/api/speech/transcribe",
            files={"file": ("silence.wav", _make_wav_bytes(0.4), "audio/wav")},
        )
        assert res_empty_speech.status_code == 200
        assert res_empty_speech.json()["status"] == "no_speech_detected"

        # 2. Empty file upload
        res_empty_file = client.post(
            "/api/speech/transcribe",
            files={"file": ("empty.wav", b"", "audio/wav")},
        )
        assert res_empty_file.status_code == 400
        assert res_empty_file.json()["status"] == "empty_audio"

        # 3. Invalid non-WAV upload
        res_invalid = client.post(
            "/api/speech/transcribe",
            files={"file": ("bad.wav", b"corrupt-data", "audio/wav")},
        )
        assert res_invalid.status_code == 400
        assert res_invalid.json()["status"] == "invalid_audio"
    finally:
        app.dependency_overrides.clear()

    # 4. Missing model -> 503
    app.dependency_overrides[get_speech_service] = lambda: SpeechTranscriptionService(
        _FakeSpeechRecognizer(error=SpeechModelNotFoundError("Model missing"))
    )
    try:
        client = TestClient(app)
        res_missing = client.post(
            "/api/speech/transcribe",
            files={"file": ("cmd.wav", _make_wav_bytes(0.4), "audio/wav")},
        )
        assert res_missing.status_code == 503
        assert res_missing.json()["status"] == "model_missing"
    finally:
        app.dependency_overrides.clear()

    # 5. Unexpected internal error -> 500 without leaking raw exception details
    app.dependency_overrides[get_speech_service] = lambda: SpeechTranscriptionService(
        _FakeSpeechRecognizer(error=RuntimeError("internal secret C:\\path\\leak"))
    )
    try:
        client = TestClient(app)
        res_fail = client.post(
            "/api/speech/transcribe",
            files={"file": ("cmd.wav", _make_wav_bytes(0.4), "audio/wav")},
        )
        assert res_fail.status_code == 500
        data = res_fail.json()
        assert data["status"] == "transcription_failed"
        assert "secret" not in data["message"]
        assert "C:\\" not in data["message"]
    finally:
        app.dependency_overrides.clear()
