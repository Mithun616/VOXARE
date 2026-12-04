"""Accuracy, confidence-gating, filler-word, accent, and vocabulary evaluation tests."""

import io
import json
import struct
import wave
from pathlib import Path

from backend.commands.intent_parser import parse_gaming_command
from backend.models.commands import (
    CommandActionType,
    ParsingStatus,
    TargetSide,
    TargetType,
)
from backend.speech.base import SpeechRecognizer
from backend.speech.benchmark import SpeechBenchmarkService


def _make_wav_bytes(duration_seconds: float = 0.5, sample_rate: int = 16000) -> bytes:
    frame_count = int(sample_rate * duration_seconds)
    buf = io.BytesIO()
    with wave.open(buf, "wb") as wav_file:
        wav_file.setnchannels(1)
        wav_file.setsampwidth(2)
        wav_file.setframerate(sample_rate)
        wav_file.writeframes(struct.pack(f"<{frame_count}h", *([0] * frame_count)))
    return buf.getvalue()


class _StubAccuracyRecognizer(SpeechRecognizer):
    def __init__(self, engine_name: str, transcript: str, confidence: float = 0.9) -> None:
        self.engine_name = engine_name
        self._transcript = transcript
        self.last_confidence = confidence
        self.active_device = "cpu"
        self.active_compute_type = "int8"

    def is_ready(self) -> bool:
        return True

    def get_status(self):
        raise NotImplementedError

    def transcribe_pcm16(self, pcm_bytes: bytes, sample_rate: int = 16000) -> str:
        return self._transcript


def test_incorrect_card_names_require_confirmation_and_never_auto_execute() -> None:
    """Uncertain or misheard card names must never become executable silently."""
    # Phonetic card variant ("wall carry" -> Valkyrie) proposes correction with confirmation_required
    res_phonetic = parse_gaming_command("Drop wall carry in the middle.")
    assert res_phonetic.original_transcript == "Drop wall carry in the middle."
    assert res_phonetic.proposed_transcript == "drop valkyrie in the middle."
    assert res_phonetic.status == ParsingStatus.NEEDS_CONFIRMATION
    assert res_phonetic.confirmation_required is True
    assert res_phonetic.executable is False

    # Homophone ("night" -> Knight) requires confirmation
    res_night = parse_gaming_command("Deploy night in the left lane.")
    assert res_night.proposed_transcript == "deploy knight in the left lane."
    assert res_night.confirmation_required is True
    assert res_night.executable is False

    # Ambiguous card fragment ("goblin") must NOT silently pick a goblin card
    res_goblin = parse_gaming_command("Play goblin on the left bridge.")
    assert res_goblin.status == ParsingStatus.AMBIGUOUS
    assert res_goblin.confirmation_required is True
    assert res_goblin.executable is False
    assert res_goblin.proposed_transcript is None


def test_incorrect_lane_and_accent_variants_handled_conservatively() -> None:
    """Accent/ASR lane confusions ('lift lane', 'write lane') preserve raw text and gate action."""
    res_lift_lane = parse_gaming_command("Deploy Knight in the lift lane.")
    assert res_lift_lane.original_transcript == "Deploy Knight in the lift lane."
    assert res_lift_lane.proposed_transcript == "deploy knight in the left lane."
    assert res_lift_lane.status == ParsingStatus.NEEDS_CONFIRMATION
    assert res_lift_lane.confirmation_required is True
    assert res_lift_lane.executable is False
    assert res_lift_lane.actions[0].target_type == TargetType.LANE
    assert res_lift_lane.actions[0].target_side == TargetSide.LEFT

    # Unclear lane side remains ambiguous and non-executable
    res_unclear_lane = parse_gaming_command("Deploy Knight in the lane.")
    assert res_unclear_lane.status == ParsingStatus.AMBIGUOUS
    assert res_unclear_lane.confirmation_required is True
    assert res_unclear_lane.executable is False


def test_filler_words_stripped_without_mutating_original_transcript() -> None:
    """Filler words ('um', 'uh', 'please') should not block valid command parsing."""
    raw = "Um, please uh play Fireball near the right bridge, please."
    res = parse_gaming_command(raw, asr_confidence=0.91)

    assert res.original_transcript == raw
    assert res.status == ParsingStatus.PARSED
    assert res.confirmation_required is False
    assert res.executable is True
    assert res.actions[0].action == CommandActionType.DEPLOY
    assert res.actions[0].card == "Fireball"
    assert res.actions[0].target_type == TargetType.BRIDGE
    assert res.actions[0].target_side == TargetSide.RIGHT


def test_low_asr_confidence_gates_executable_flag() -> None:
    """Even a clean transcript must require clarification if ASR confidence is below threshold."""
    res_low = parse_gaming_command(
        "Play Fireball near the left bridge.",
        asr_confidence=0.42,
        min_confidence=0.65,
    )
    assert res_low.status == ParsingStatus.NEEDS_CONFIRMATION
    assert res_low.confirmation_required is True
    assert res_low.executable is False
    assert "confidence" in res_low.message.lower()

    res_high = parse_gaming_command(
        "Play Fireball near the left bridge.",
        asr_confidence=0.88,
        min_confidence=0.65,
    )
    assert res_high.status == ParsingStatus.PARSED
    assert res_high.confirmation_required is False
    assert res_high.executable is True


def test_multi_action_and_ambiguous_transcripts() -> None:
    """Multi-action commands parse cleanly unless any clause is ambiguous."""
    res_multi = parse_gaming_command(
        "Um drop Valkyrie in the middle then place Archers behind the king tower.",
        asr_confidence=0.90,
    )
    assert res_multi.status == ParsingStatus.PARSED
    assert res_multi.executable is True
    assert len(res_multi.actions) == 2
    assert res_multi.actions[0].card == "Valkyrie"
    assert res_multi.actions[1].card == "Archers"
    assert res_multi.actions[1].target_type == TargetType.TOWER
    assert res_multi.actions[1].target_side == TargetSide.CENTER

    res_mixed = parse_gaming_command(
        "Drop Valkyrie in the middle then play Fireball on the bridge."
    )
    assert res_mixed.status == ParsingStatus.AMBIGUOUS
    assert res_mixed.confirmation_required is True
    assert res_mixed.executable is False


def test_benchmark_separates_card_lane_and_action_from_wer(tmp_path: Path) -> None:
    """Benchmark should track card_match, lane_match, and action_match independently of WER."""
    # Vosk gets card & action right, misses lane ("lift lane" vs "left lane")
    vosk_stub = _StubAccuracyRecognizer("vosk", "deploy knight in the lift lane", confidence=0.62)
    whisper_stub = _StubAccuracyRecognizer(
        "faster-whisper", "Deploy Knight in the left lane.", confidence=0.94
    )

    service = SpeechBenchmarkService(
        vosk_recognizer=vosk_stub,
        whisper_recognizer=whisper_stub,
        dataset_dir=tmp_path,
    )
    res = service.benchmark_audio(
        audio_bytes=_make_wav_bytes(),
        expected_transcript="Deploy Knight in the left lane.",
    )
    v_res, w_res = res.results

    assert v_res.card_match is True
    assert v_res.lane_match is False
    assert v_res.action_match is True
    assert v_res.confidence == 0.62

    assert w_res.card_match is True
    assert w_res.lane_match is True
    assert w_res.action_match is True
    assert w_res.confidence == 0.94


def test_evaluation_prompts_dataset_covers_gaming_vocabulary() -> None:
    """Evaluation prompt set should exist and cover cards, lanes, bridges, towers, and actions."""
    prompts_path = Path("assets/audio/benchmark/evaluation_prompts.json")
    assert prompts_path.is_file()
    items = json.loads(prompts_path.read_text(encoding="utf-8"))
    assert len(items) >= 10

    joined = " ".join(item["prompt"].lower() for item in items)
    for token in (
        "fireball",
        "valkyrie",
        "knight",
        "left lane",
        "right lane",
        "bridge",
        "tower",
        "save",
    ):
        assert token in joined
