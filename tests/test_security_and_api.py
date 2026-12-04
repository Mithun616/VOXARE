"""Security, validation, efficiency, and edge-case API tests for VOXARE."""

import io
import wave

from fastapi.testclient import TestClient

from backend.commands.intent_parser import parse_gaming_command
from backend.main import app, get_benchmark_service, get_speech_service
from backend.models.commands import CommandActionType, ParsingStatus, TargetSide, TargetType
from backend.speech.base import MAX_AUDIO_BYTES, InvalidAudioError, decode_and_validate_wav


def _make_custom_wav(sample_width: int = 2, channels: int = 1, sample_rate: int = 16000) -> bytes:
    buf = io.BytesIO()
    with wave.open(buf, "wb") as wav_file:
        wav_file.setnchannels(channels)
        wav_file.setsampwidth(sample_width)
        wav_file.setframerate(sample_rate)
        wav_file.writeframes(b"\x00" * (1600 * channels * sample_width))
    return buf.getvalue()


def test_decode_rejects_unsupported_sample_width_and_channels() -> None:
    """8-bit WAVs and >2-channel WAVs must be rejected with clear InvalidAudioError."""
    wav_8bit = _make_custom_wav(sample_width=1, channels=1)
    try:
        decode_and_validate_wav(wav_8bit)
        raise AssertionError("Expected InvalidAudioError for 8-bit WAV")
    except InvalidAudioError as exc:
        assert "16-bit" in str(exc)

    wav_4ch = _make_custom_wav(sample_width=2, channels=4)
    try:
        decode_and_validate_wav(wav_4ch)
        raise AssertionError("Expected InvalidAudioError for 4-channel WAV")
    except InvalidAudioError as exc:
        assert "channel" in str(exc).lower()


def test_oversized_audio_upload_returns_413() -> None:
    """Uploads exceeding MAX_AUDIO_BYTES must be rejected cleanly with HTTP 413."""
    oversized = b"\x00" * (MAX_AUDIO_BYTES + 128)
    client = TestClient(app)

    res_transcribe = client.post(
        "/api/speech/transcribe",
        files={"file": ("huge.wav", oversized, "audio/wav")},
    )
    assert res_transcribe.status_code == 413
    assert res_transcribe.json()["status"] == "invalid_audio"

    res_bench = client.post(
        "/api/speech/benchmark",
        files={"file": ("huge.wav", oversized, "audio/wav")},
    )
    assert res_bench.status_code == 413


def test_command_parser_rejects_overlength_and_handles_edge_cases() -> None:
    """Over-length transcripts should fail Pydantic validation; multi-word cards should parse."""
    client = TestClient(app)
    resp = client.post("/api/commands/parse", json={"transcript": "a" * 501})
    assert resp.status_code == 422

    # Multi-word card + 'and deploy' split
    parsed = parse_gaming_command(
        "Drop Mini P.E.K.K.A at the left bridge and deploy Hog Rider in the right lane."
    )
    assert parsed.status == ParsingStatus.PARSED
    assert len(parsed.actions) == 2
    assert parsed.actions[0].card == "Mini P.E.K.K.A"
    assert parsed.actions[0].target_type == TargetType.BRIDGE
    assert parsed.actions[0].target_side == TargetSide.LEFT
    assert parsed.actions[1].action == CommandActionType.DEPLOY
    assert parsed.actions[1].card == "Hog Rider"
    assert parsed.actions[1].target_type == TargetType.LANE
    assert parsed.actions[1].target_side == TargetSide.RIGHT

    # Ambiguous lane without side
    ambiguous = parse_gaming_command("Deploy Knight in the lane.")
    assert ambiguous.status == ParsingStatus.AMBIGUOUS
    assert ambiguous.confirmation_required is True

    # Conservative correction on right blood
    corrected = parse_gaming_command("Play Arrows at the right blood.")
    assert corrected.status == ParsingStatus.NEEDS_CONFIRMATION
    assert corrected.confirmation_required is True
    assert corrected.proposed_transcript == "play arrows at the right bridge."


def test_shared_vosk_recognizer_instance_avoids_duplicate_model_loads() -> None:
    """Speech service and benchmark service must reuse the exact same Vosk recognizer instance."""
    speech_svc = get_speech_service()
    bench_svc = get_benchmark_service()
    assert speech_svc._recognizer is bench_svc._vosk


def test_cors_allows_local_dashboard_and_avoids_wildcard() -> None:
    """CORS headers should allow localhost:5173 explicitly and never emit '*'."""
    client = TestClient(app)
    resp = client.get("/health", headers={"Origin": "http://localhost:5173"})
    assert resp.status_code == 200
    assert resp.headers.get("access-control-allow-origin") == "http://localhost:5173"

    resp_untrusted = client.get("/health", headers={"Origin": "https://evil.example.com"})
    assert resp_untrusted.headers.get("access-control-allow-origin") is None


def test_command_parser_unexpected_error_returns_structured_json(monkeypatch) -> None:
    """Unexpected parser failures must log server-side and return safe structured JSON."""

    def _boom(*_args, **_kwargs):
        raise RuntimeError("secret-internal-trace")

    monkeypatch.setattr("backend.main.parse_gaming_command", _boom)
    client = TestClient(app)
    resp = client.post("/api/commands/parse", json={"transcript": "knight left bridge"})
    assert resp.status_code == 500
    body = resp.json()
    assert body["error_code"] == "command_parser_failed"
    assert "secret-internal-trace" not in body["detail"]


def test_pipeline_execute_reports_stage_latency_metrics() -> None:
    """POST /api/pipeline/execute reports parse, validate, execute, and total stage latencies."""
    client = TestClient(app)
    client.post("/api/arena/reset", json={})

    resp = client.post(
        "/api/pipeline/execute",
        json={
            "transcript": "Deploy Giant at the left bridge",
            "asr_confidence": 0.9,
            "execution_mode": "mock_arena",
            "confirm_proposed": True,
        },
    )
    assert resp.status_code == 200
    body = resp.json()
    assert body["executed"] is True
    latency = body["stage_latency_ms"]
    assert latency is not None
    assert latency["parse_ms"] >= 0.0
    assert latency["validate_ms"] >= 0.0
    assert latency["execute_ms"] >= 0.0
    assert latency["total_ms"] >= latency["parse_ms"]

    # Advisory mode must never execute
    resp_adv = client.post(
        "/api/pipeline/execute",
        json={
            "transcript": "Deploy Giant at the left bridge",
            "asr_confidence": 0.9,
            "execution_mode": "advisory_only",
            "confirm_proposed": False,
        },
    )
    assert resp_adv.status_code == 200
    adv_body = resp_adv.json()
    assert adv_body["executed"] is False
    assert adv_body["stage_latency_ms"]["execute_ms"] == 0.0
