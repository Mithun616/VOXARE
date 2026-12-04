"""Tests for faster-whisper recognizer, WER scoring, and benchmark orchestration."""

import io
import json
import struct
import sys
import types
import wave
from pathlib import Path

from fastapi.testclient import TestClient

from backend.main import app, get_benchmark_service
from backend.models.speech import (
    SpeechEngineStatus,
    SpeechHealthResponse,
    TranscriptionStatus,
)
from backend.speech.base import SpeechModelNotFoundError, SpeechRecognizer
from backend.speech.benchmark import SpeechBenchmarkService, compute_wer
from backend.speech.faster_whisper_recognizer import FasterWhisperRecognizer


def _make_wav_bytes(duration_seconds: float = 0.5, sample_rate: int = 16000) -> bytes:
    frame_count = int(sample_rate * duration_seconds)
    buf = io.BytesIO()
    with wave.open(buf, "wb") as wav_file:
        wav_file.setnchannels(1)
        wav_file.setsampwidth(2)
        wav_file.setframerate(sample_rate)
        wav_file.writeframes(struct.pack(f"<{frame_count}h", *([0] * frame_count)))
    return buf.getvalue()


class _StubRecognizer(SpeechRecognizer):
    def __init__(
        self,
        engine_name: str,
        transcript: str = "",
        error: Exception | None = None,
        status: SpeechEngineStatus = SpeechEngineStatus.READY,
    ) -> None:
        self.engine_name = engine_name
        self._transcript = transcript
        self._error = error
        self._status = status
        self.active_device = "cpu"
        self.active_compute_type = "int8"
        self.last_model_load_ms = 12.5

    def is_ready(self) -> bool:
        return self._status == SpeechEngineStatus.READY

    def get_status(self) -> SpeechHealthResponse:
        return SpeechHealthResponse(
            engine=self.engine_name,
            status=self._status,
            model_configured=self.is_ready(),
            model_path=f"models/{self.engine_name}",
            message=f"{self.engine_name} stub status={self._status.value}",
        )

    def transcribe_pcm16(self, pcm_bytes: bytes, sample_rate: int = 16000) -> str:
        if self._error is not None:
            raise self._error
        return self._transcript


def test_compute_wer_scoring() -> None:
    """compute_wer should score exact matches, substitutions, and empty cases accurately."""
    assert (
        compute_wer("Play Fireball near the left bridge.", "play fireball near the left bridge")
        == 0.0
    )
    # 2 word substitutions out of 6 -> 2/6 = 0.3333
    wer_sub = compute_wer(
        "Play Fireball near the left bridge",
        "Play Fireball near the lift blood",
    )
    assert wer_sub == 0.3333
    assert compute_wer("", "") == 0.0
    assert compute_wer("", "extra") == 1.0


def test_faster_whisper_handles_missing_package_and_model(tmp_path: Path, monkeypatch) -> None:
    """FasterWhisperRecognizer should report ENGINE_UNAVAILABLE or MODEL_MISSING cleanly."""
    # 1. Missing faster_whisper package
    monkeypatch.setitem(sys.modules, "faster_whisper", None)
    recognizer = FasterWhisperRecognizer(model_size="base.en", model_dir=tmp_path)
    status = recognizer.get_status()
    assert status.status == SpeechEngineStatus.ENGINE_UNAVAILABLE
    assert recognizer.is_ready() is False

    # 2. Installed package stub, missing local model & downloads disabled
    fake_fw = types.ModuleType("faster_whisper")
    fake_fw.WhisperModel = object  # type: ignore[attr-defined]
    monkeypatch.setitem(sys.modules, "faster_whisper", fake_fw)

    recognizer_missing = FasterWhisperRecognizer(
        model_size="base.en",
        model_dir=tmp_path / "empty_models",
        allow_download=False,
    )
    status_missing = recognizer_missing.get_status()
    assert status_missing.status == SpeechEngineStatus.MODEL_MISSING
    assert recognizer_missing.is_ready() is False


def test_faster_whisper_mocked_transcription_and_cpu_fallback(tmp_path: Path, monkeypatch) -> None:
    """Mocked WhisperModel should transcribe PCM16 bytes and fall back to CPU if CUDA fails."""
    model_dir = tmp_path / "base.en"
    model_dir.mkdir()
    (model_dir / "model.bin").write_bytes(b"stub")
    (model_dir / "config.json").write_text("{}", encoding="utf-8")

    init_calls: list[tuple[str, str]] = []

    class _FakeSegment:
        def __init__(self, text: str) -> None:
            self.text = text

    class _FakeWhisperModel:
        def __init__(
            self, model_size_or_path: str, device: str, compute_type: str, **kwargs
        ) -> None:
            init_calls.append((device, compute_type))
            if device == "cuda":
                raise RuntimeError("CUDA runtime unavailable")

        def transcribe(
            self,
            audio,
            language: str = "en",
            beam_size: int = 1,
            vad_filter: bool = True,
            **kwargs,
        ):
            return [_FakeSegment("Play Fireball near the left bridge.")], None

    fake_fw = types.ModuleType("faster_whisper")
    fake_fw.WhisperModel = _FakeWhisperModel  # type: ignore[attr-defined]
    monkeypatch.setitem(sys.modules, "faster_whisper", fake_fw)
    monkeypatch.setattr(
        "backend.speech.faster_whisper_recognizer.detect_cuda_support",
        lambda: (True, 1),
    )

    recognizer = FasterWhisperRecognizer(
        model_size="base.en",
        model_dir=tmp_path,
        device="cuda",
        compute_type="float16",
        allow_download=False,
    )
    assert recognizer.is_ready() is True

    text = recognizer.transcribe_pcm16(b"\x00\x00" * 1600, sample_rate=16000)
    assert text == "Play Fireball near the left bridge."
    assert init_calls == [("cuda", "float16"), ("cpu", "int8")]
    assert recognizer.active_device == "cpu"
    assert recognizer.active_compute_type == "int8"
    assert recognizer.last_model_load_ms is not None


def test_benchmark_service_scores_and_preserves_raw_transcripts(tmp_path: Path) -> None:
    """Sequential benchmark should preserve raw outputs, score WER, and optionally save WAV."""
    vosk_stub = _StubRecognizer("vosk", transcript="Play Fireball near the lift the blood")
    whisper_stub = _StubRecognizer(
        "faster-whisper", transcript="Play Fireball near the left bridge."
    )

    service = SpeechBenchmarkService(
        vosk_recognizer=vosk_stub,
        whisper_recognizer=whisper_stub,
        dataset_dir=tmp_path,
    )
    wav_bytes = _make_wav_bytes(duration_seconds=0.5)
    result = service.benchmark_audio(
        audio_bytes=wav_bytes,
        expected_transcript="Play Fireball near the left bridge.",
        save_sample=True,
    )

    assert len(result.results) == 2
    vosk_res, whisper_res = result.results

    # Raw transcripts are NEVER silently rewritten
    assert vosk_res.raw_transcript == "Play Fireball near the lift the blood"
    assert vosk_res.exact_match is False
    assert vosk_res.wer is not None and vosk_res.wer > 0.0
    assert vosk_res.card_match is True
    assert vosk_res.location_match is False

    assert whisper_res.raw_transcript == "Play Fireball near the left bridge."
    assert whisper_res.exact_match is True
    assert whisper_res.wer == 0.0
    assert whisper_res.card_match is True
    assert whisper_res.location_match is True

    # Saved dataset manifest verification
    manifest = json.loads((tmp_path / "manifest.json").read_text(encoding="utf-8"))
    assert len(manifest) == 1
    assert manifest[0]["confirmed_transcript"] == "Play Fireball near the left bridge."
    assert (tmp_path / manifest[0]["filename"]).is_file()


def test_benchmark_handles_unavailable_engine_gracefully(tmp_path: Path) -> None:
    """If one engine has a missing model, the other engine still runs and reports cleanly."""
    vosk_stub = _StubRecognizer("vosk", transcript="Drop Valkyrie in the middle")
    whisper_missing = _StubRecognizer(
        "faster-whisper",
        error=SpeechModelNotFoundError("Model not cached"),
        status=SpeechEngineStatus.MODEL_MISSING,
    )

    service = SpeechBenchmarkService(
        vosk_recognizer=vosk_stub,
        whisper_recognizer=whisper_missing,
        dataset_dir=tmp_path,
    )
    result = service.benchmark_audio(
        audio_bytes=_make_wav_bytes(0.4),
        expected_transcript="Drop Valkyrie in the middle.",
    )
    assert result.results[0].status == TranscriptionStatus.SUCCESS
    assert result.results[1].status == TranscriptionStatus.MODEL_MISSING
    assert "Comparison incomplete" in result.summary_note


def test_speech_engines_and_benchmark_endpoints(tmp_path: Path) -> None:
    """GET /api/speech/engines and POST /api/speech/benchmark should work via FastAPI."""
    vosk_stub = _StubRecognizer("vosk", transcript="Save some elixir")
    whisper_stub = _StubRecognizer("faster-whisper", transcript="Save some elixir.")
    stub_service = SpeechBenchmarkService(
        vosk_recognizer=vosk_stub,
        whisper_recognizer=whisper_stub,
        dataset_dir=tmp_path,
    )
    app.dependency_overrides[get_benchmark_service] = lambda: stub_service
    try:
        client = TestClient(app)
        engines_resp = client.get("/api/speech/engines")
        assert engines_resp.status_code == 200
        engines_data = engines_resp.json()
        assert len(engines_data["engines"]) == 2

        bench_resp = client.post(
            "/api/speech/benchmark",
            files={"file": ("sample.wav", _make_wav_bytes(0.4), "audio/wav")},
            data={"expected_transcript": "Save some elixir.", "save_sample": "false"},
        )
        assert bench_resp.status_code == 200
        assert bench_resp.json()["results"][1]["wer"] == 0.0

        invalid_resp = client.post(
            "/api/speech/benchmark",
            files={"file": ("bad.wav", b"not-wav", "audio/wav")},
        )
        assert invalid_resp.status_code == 400
    finally:
        app.dependency_overrides.clear()
