"""Tests for repeatable human-voice evaluation across en-IN, en-US, faster-whisper, and vosk."""

import json
import wave
from pathlib import Path

import pytest

from backend.models.speech import SpeechEngineStatus, SpeechHealthResponse
from backend.speech.base import SpeechRecognizer
from backend.speech.human_eval import (
    HUMAN_EVAL_PROMPTS,
    aggregate_evaluations,
    evaluate_human_manifest,
    score_utterance,
)


class _MockHumanRecognizer(SpeechRecognizer):
    def __init__(self, engine_name: str, outputs: list[str]) -> None:
        self.engine_name = engine_name
        self._outputs = outputs
        self._idx = 0
        self.active_device = "cpu"
        self.active_compute_type = "int8"

    def is_ready(self) -> bool:
        return True

    def get_status(self) -> SpeechHealthResponse:
        return SpeechHealthResponse(
            engine=self.engine_name,
            status=SpeechEngineStatus.READY,
            model_configured=True,
            model_path="test",
            message="ready",
        )

    def transcribe_pcm16(self, pcm_bytes: bytes, sample_rate: int = 16000) -> str:
        text = self._outputs[self._idx]
        self._idx += 1
        return text


def _write_silence_wav(path: Path) -> None:
    with wave.open(str(path), "wb") as wav_file:
        wav_file.setnchannels(1)
        wav_file.setsampwidth(2)
        wav_file.setframerate(16000)
        wav_file.writeframes(b"\x00" * 3200)


def test_human_eval_prompts_and_utterance_scoring() -> None:
    """All 6 target commands should score card, action, location, exact match, and failures."""
    assert len(HUMAN_EVAL_PROMPTS) == 6
    hit = score_utterance(
        engine_or_locale="en-IN",
        expected_transcript="Play Fireball on the left lane.",
        raw_transcript="Play Fireball on the left lane.",
        latency_ms=340.0,
    )
    assert hit.failed is False
    assert hit.exact_match is True
    assert hit.card_match is True
    assert hit.action_match is True
    assert hit.location_match is True
    assert hit.wer == 0.0

    miss = score_utterance(
        engine_or_locale="en-US",
        expected_transcript="Deploy Hog Rider at the right bridge.",
        raw_transcript="",
        latency_ms=410.0,
        error="no-speech",
    )
    assert miss.failed is True
    assert miss.exact_match is False

    agg = aggregate_evaluations("en-IN", [hit, miss])
    assert agg.sample_count == 2
    assert agg.failed_count == 1
    assert agg.failed_recognition_rate == 0.5
    assert agg.exact_match_rate == 0.5


def test_evaluate_human_manifest_compares_locales_and_engines_and_blocks_synthetic(
    tmp_path: Path,
) -> None:
    """evaluate_human_manifest computes separate en-IN/en-US/whisper/vosk reports and rejects TTS."""
    wav_path = tmp_path / "sample_01.wav"
    _write_silence_wav(wav_path)

    manifest_path = tmp_path / "manifest.json"
    manifest_path.write_text(
        json.dumps(
            [
                {
                    "filename": "sample_01.wav",
                    "confirmed_transcript": "Deploy Giant at the right bridge.",
                    "web_speech_en_in": {
                        "transcript": "Deploy Giant at the right bridge",
                        "latency_ms": 280,
                    },
                    "web_speech_en_us": {
                        "transcript": "Deploy giant at right bridge",
                        "latency_ms": 310,
                    },
                }
            ]
        ),
        encoding="utf-8",
    )

    result = evaluate_human_manifest(
        manifest_path,
        audio_dir=tmp_path,
        vosk_recognizer=_MockHumanRecognizer("vosk", ["deploy night at the right bridge"]),
        whisper_recognizer=_MockHumanRecognizer(
            "faster-whisper", ["Deploy Giant at the right bridge."]
        ),
    )
    assert result["reports"]["en-IN"]["card_accuracy"] == 1.0
    assert result["reports"]["en-US"]["card_accuracy"] == 1.0
    assert result["reports"]["faster-whisper"]["exact_match_rate"] == 1.0
    assert result["reports"]["vosk"]["card_accuracy"] == 0.0

    # Must strictly refuse synthetic_tts entries inside human evaluation manifests
    bad_manifest = tmp_path / "bad_manifest.json"
    bad_manifest.write_text(
        json.dumps([{"source_type": "synthetic_tts", "expected_transcript": "Play Fireball."}]),
        encoding="utf-8",
    )
    with pytest.raises(ValueError, match="Synthetic TTS"):
        evaluate_human_manifest(bad_manifest, audio_dir=tmp_path)
