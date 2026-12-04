"""Property-based tests for VOXARE parser safety invariants and WER metric."""

from hypothesis import given
from hypothesis import strategies as st

from backend.commands.intent_parser import parse_gaming_command
from backend.speech.benchmark import compute_wer


@given(transcript=st.text(min_size=0, max_size=200))
def test_parser_always_preserves_original_transcript_and_safety_gate(transcript: str) -> None:
    """Original stripped transcript is preserved, and low ASR confidence never marks executable=True."""
    res = parse_gaming_command(transcript, asr_confidence=0.20, min_confidence=0.65)
    assert res.original_transcript == transcript.strip()
    assert res.executable is False


@given(
    ref=st.text(
        alphabet=st.characters(whitelist_categories=("L", "N", "Zs")), min_size=1, max_size=80
    ),
    hyp=st.text(
        alphabet=st.characters(whitelist_categories=("L", "N", "Zs")), min_size=0, max_size=80
    ),
)
def test_compute_wer_is_bounded_non_negative_and_zero_on_identity(ref: str, hyp: str) -> None:
    """WER is >= 0.0 for all inputs and 0.0 when hypothesis equals reference."""
    wer_diff = compute_wer(ref, hyp)
    if wer_diff is not None:
        assert wer_diff >= 0.0

    wer_same = compute_wer(ref, ref)
    if wer_same is not None:
        assert wer_same == 0.0
