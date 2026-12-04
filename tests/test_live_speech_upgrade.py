"""Tests for live speech DSP conditioning, VAD fallback, and engine selection routing."""

import io
import math
import struct
import wave

import numpy as np
from fastapi.testclient import TestClient

import backend.main as main_mod
from backend.models.speech import SpeechEngineStatus, SpeechHealthResponse, TranscriptionStatus
from backend.speech.base import SpeechModelNotFoundError, SpeechRecognizer, preprocess_pcm16_for_asr
from backend.speech.faster_whisper_recognizer import FasterWhisperRecognizer
from backend.speech.service import SpeechTranscriptionService


def _sine_wav_bytes(
    amplitude: float = 0.02,
    dc_bias: float = 0.0,
    duration_seconds: float = 0.4,
    sample_rate: int = 16000,
) -> bytes:
    frames = int(sample_rate * duration_seconds)
    buf = io.BytesIO()
    samples = []
    for i in range(frames):
        val = dc_bias + amplitude * math.sin(2.0 * math.pi * 440.0 * i / sample_rate)
        samples.append(max(-32768, min(32767, int(round(val * 32767.0)))))
    with wave.open(buf, "wb") as wav_file:
        wav_file.setnchannels(1)
        wav_file.setsampwidth(2)
        wav_file.setframerate(sample_rate)
        wav_file.writeframes(struct.pack(f"<{len(samples)}h", *samples))
    return buf.getvalue()


def test_preprocess_pcm16_for_asr_removes_dc_and_normalizes_quiet_speech() -> None:
    """Quiet mic audio gets peak-safe normalization; silence stays near zero."""
    silent = b"\x00\x00" * 1600
    out_silent, stats_silent = preprocess_pcm16_for_asr(silent)
    assert len(out_silent) == len(silent)
    assert stats_silent["gain_applied"] == 1.0

    wav = _sine_wav_bytes(amplitude=0.02, dc_bias=0.1)
    with wave.open(io.BytesIO(wav), "rb") as w:
        raw_pcm = w.readframes(w.getnframes())

    out_pcm, stats = preprocess_pcm16_for_asr(raw_pcm)
    assert stats["gain_applied"] > 1.0
    arr = np.frombuffer(out_pcm, dtype=np.int16).astype(np.float32) / 32768.0
    assert abs(float(np.mean(arr))) < 0.01
    assert float(np.max(np.abs(arr))) <= 0.86


def test_faster_whisper_vad_fallback_recovers_stripped_utterance() -> None:
    """When vad_filter=True returns punctuation-only/empty text, retry with vad_filter=False."""
    rec = FasterWhisperRecognizer()
    calls: list[bool] = []

    class _FakeSegment:
        def __init__(self, text: str, avg_logprob: float) -> None:
            self.text = text
            self.avg_logprob = avg_logprob

    class _FakeModel:
        def transcribe(self, audio_float, *, vad_filter: bool = True, **kwargs):
            calls.append(vad_filter)
            if vad_filter:
                return [_FakeSegment("//", -0.8)], None
            return [_FakeSegment("Save some elixir.", -0.25)], None

    rec._model = _FakeModel()
    pcm = b"\x10\x00" * 3200
    text = rec.transcribe_pcm16(pcm, sample_rate=16000)
    assert calls == [True, False]
    assert text == "Save some elixir."


class _StubEngine(SpeechRecognizer):
    def __init__(self, name: str, text: str = "", error: Exception | None = None) -> None:
        self.engine_name = name
        self._text = text
        self._error = error

    def is_ready(self) -> bool:
        return self._error is None

    def get_status(self) -> SpeechHealthResponse:
        return SpeechHealthResponse(
            engine=self.engine_name,
            status=SpeechEngineStatus.READY
            if self._error is None
            else SpeechEngineStatus.MODEL_MISSING,
            model_configured=self._error is None,
            model_path="models/stub",
            message="stub",
        )

    def transcribe_pcm16(self, pcm_bytes: bytes, sample_rate: int = 16000) -> str:
        if self._error is not None:
            raise self._error
        return self._text


def test_transcribe_endpoint_engine_selection_and_auto_fallback(monkeypatch) -> None:
    """POST /api/speech/transcribe supports engine='auto'|'faster-whisper'|'vosk' cleanly."""
    vosk_stub = _StubEngine("vosk", text="drop knight left lane")
    whisper_stub = _StubEngine("faster-whisper", text="Deploy Knight in the left lane.")

    monkeypatch.setattr(main_mod, "get_faster_whisper_recognizer", lambda: whisper_stub)
    monkeypatch.setattr(
        main_mod,
        "get_faster_whisper_speech_service",
        lambda: SpeechTranscriptionService(whisper_stub),
    )

    main_mod.app.dependency_overrides[main_mod.get_speech_service] = lambda: (
        SpeechTranscriptionService(vosk_stub)
    )
    try:
        client = TestClient(main_mod.app)
        wav = _sine_wav_bytes()

        # Explicit faster-whisper succeeds
        res_fw = client.post(
            "/api/speech/transcribe",
            data={"engine": "faster-whisper"},
            files={"file": ("cmd.wav", wav, "audio/wav")},
        )
        assert res_fw.status_code == 200
        assert res_fw.json()["engine"] == "faster-whisper"
        assert res_fw.json()["text"] == "Deploy Knight in the left lane."

        # Explicit vosk succeeds
        res_vosk = client.post(
            "/api/speech/transcribe",
            data={"engine": "vosk"},
            files={"file": ("cmd.wav", wav, "audio/wav")},
        )
        assert res_vosk.status_code == 200
        assert res_vosk.json()["engine"] == "vosk"
        assert res_vosk.json()["text"] == "drop knight left lane"

        # Invalid engine rejects with 400
        res_bad = client.post(
            "/api/speech/transcribe",
            data={"engine": "unknown-engine"},
            files={"file": ("cmd.wav", wav, "audio/wav")},
        )
        assert res_bad.status_code == 400
    finally:
        main_mod.app.dependency_overrides.clear()

    # Auto mode falls back gracefully from broken faster-whisper to vosk when un-overridden
    failing_whisper = _StubEngine("faster-whisper", error=SpeechModelNotFoundError("missing"))
    failing_whisper_ready = _StubEngine("faster-whisper", error=SpeechModelNotFoundError("missing"))
    failing_whisper_ready.is_ready = lambda: True  # force auto to try whisper then fall back

    monkeypatch.setattr(main_mod, "get_faster_whisper_recognizer", lambda: failing_whisper_ready)
    monkeypatch.setattr(
        main_mod,
        "get_faster_whisper_speech_service",
        lambda: SpeechTranscriptionService(failing_whisper),
    )
    monkeypatch.setattr(
        main_mod,
        "get_vosk_recognizer",
        lambda: vosk_stub,
    )
    main_mod.get_speech_service.cache_clear()
    try:
        client = TestClient(main_mod.app)
        res_fb = client.post(
            "/api/speech/transcribe",
            data={"engine": "auto"},
            files={"file": ("cmd.wav", _sine_wav_bytes(), "audio/wav")},
        )
        assert res_fb.status_code == 200
        assert res_fb.json()["status"] == TranscriptionStatus.SUCCESS.value
        assert res_fb.json()["engine"] == "vosk"
    finally:
        main_mod.get_speech_service.cache_clear()
