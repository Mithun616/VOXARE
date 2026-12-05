"""Tests for Milestone 2B deterministic gaming command parser and safe corrections."""

from fastapi.testclient import TestClient

from backend.commands.intent_parser import parse_gaming_command
from backend.main import app
from backend.models.commands import (
    CommandActionType,
    ParsingStatus,
    TargetSide,
    TargetType,
)


def test_parse_complete_deploy_commands() -> None:
    """Standard single-step Clash Royale commands should parse cleanly without confirmation."""
    cases = [
        (
            "Play Fireball near the left bridge.",
            "Fireball",
            TargetType.BRIDGE,
            TargetSide.LEFT,
        ),
        (
            "Deploy Knight in the left lane.",
            "Knight",
            TargetType.LANE,
            TargetSide.LEFT,
        ),
        (
            "Drop Valkyrie in the middle.",
            "Valkyrie",
            TargetType.MIDDLE,
            TargetSide.CENTER,
        ),
        (
            "Place Archers behind the king tower.",
            "Archers",
            TargetType.TOWER,
            TargetSide.CENTER,
        ),
    ]

    for transcript, exp_card, exp_type, exp_side in cases:
        res = parse_gaming_command(transcript)
        assert res.original_transcript == transcript
        assert res.status == ParsingStatus.PARSED
        assert res.confirmation_required is False
        assert res.proposed_transcript is None
        assert len(res.actions) == 1
        action = res.actions[0]
        assert action.action == CommandActionType.DEPLOY
        assert action.card == exp_card
        assert action.target_type == exp_type
        assert action.target_side == exp_side


def test_parse_save_elixir_command() -> None:
    """Save-elixir instruction should parse as SAVE_ELIXIR."""
    res = parse_gaming_command("Save some elixir.")
    assert res.status == ParsingStatus.PARSED
    assert res.confirmation_required is False
    assert len(res.actions) == 1
    assert res.actions[0].action == CommandActionType.SAVE_ELIXIR


def test_parse_multiple_sequential_commands() -> None:
    """Utterances chained with 'then' or 'and <verb>' should yield multiple actions."""
    res = parse_gaming_command(
        "Drop Valkyrie in the middle then play Fireball at the right bridge."
    )
    assert res.status == ParsingStatus.PARSED
    assert res.confirmation_required is False
    assert len(res.actions) == 2
    assert res.actions[0].card == "Valkyrie"
    assert res.actions[0].target_type == TargetType.MIDDLE
    assert res.actions[1].card == "Fireball"
    assert res.actions[1].target_type == TargetType.BRIDGE
    assert res.actions[1].target_side == TargetSide.RIGHT


def test_safe_correction_preserves_original_and_requires_confirmation() -> None:
    """Known STT confusion 'lift the blood' should propose 'left bridge' and require confirmation."""
    raw = "Play Fireball near the lift the blood."
    res = parse_gaming_command(raw)

    assert res.original_transcript == raw
    assert res.proposed_transcript is not None
    assert "left bridge" in res.proposed_transcript
    assert res.confirmation_required is True
    assert res.status == ParsingStatus.NEEDS_CONFIRMATION
    assert len(res.corrections) == 1
    assert res.corrections[0].original_phrase == "lift the blood"
    assert res.corrections[0].proposed_phrase == "left bridge"
    assert res.actions[0].card == "Fireball"
    assert res.actions[0].target_type == TargetType.BRIDGE
    assert res.actions[0].target_side == TargetSide.LEFT


def test_ambiguous_and_unrecognized_commands_require_confirmation() -> None:
    """Ambiguous targets, missing cards, and standalone confusions must require confirmation."""
    # Missing side on bridge
    res_bridge = parse_gaming_command("Play Fireball at the bridge.")
    assert res_bridge.status == ParsingStatus.AMBIGUOUS
    assert res_bridge.confirmation_required is True

    # Missing card
    res_no_card = parse_gaming_command("Drop it in the left lane.")
    assert res_no_card.status == ParsingStatus.AMBIGUOUS
    assert res_no_card.confirmation_required is True

    # Standalone 'blood' without directional context must NOT be blindly rewritten
    res_blood = parse_gaming_command("Play Fireball near the blood.")
    assert res_blood.status == ParsingStatus.AMBIGUOUS
    assert res_blood.confirmation_required is True
    assert res_blood.proposed_transcript is None
    assert res_blood.corrections[0].ambiguous is True

    # Completely unrecognized / empty
    res_empty = parse_gaming_command("   ")
    assert res_empty.status == ParsingStatus.UNRECOGNIZED
    assert res_empty.confirmation_required is True


def test_parse_command_api_endpoint() -> None:
    """POST /api/commands/parse should return structured CommandParseResponse."""
    client = TestClient(app)
    resp = client.post(
        "/api/commands/parse",
        json={"transcript": "Play Fireball near the right bridge."},
    )
    assert resp.status_code == 200
    data = resp.json()
    assert data["status"] == "parsed"
    assert data["confirmation_required"] is False
    assert data["actions"][0]["card"] == "Fireball"
    assert data["actions"][0]["target_type"] == "bridge"
    assert data["actions"][0]["target_side"] == "right"


def test_raw_transcript_and_suggested_interpretation_stay_separate() -> None:
    """Noisy utterance with clear card surfaces suggested_interpretation without mutating raw or auto-executing."""
    res = parse_gaming_command("Modi Fireball")
    assert res.original_transcript == "Modi Fireball"
    assert res.suggested_interpretation == "Play Fireball"
    assert res.status == ParsingStatus.AMBIGUOUS
    assert res.confirmation_required is True
    assert res.executable is False

    # Missing card must NOT fabricate a suggested interpretation
    res_no_card = parse_gaming_command("Something on the left lane")
    assert res_no_card.original_transcript == "Something on the left lane"
    assert res_no_card.suggested_interpretation is None
    assert res_no_card.confirmation_required is True
    assert res_no_card.executable is False


def test_card_name_suggestion_layer_suggests_without_mutating_verb_or_location() -> None:
    """Fuzzy/phonetic card matches propose confirmation only and keep verb/location intact."""
    cases = [
        ("Play mortor at left bridge", "Mortar", "play mortar at left bridge", "left bridge"),
        ("Drop more tar in the middle", "Mortar", "drop mortar in the middle", "middle"),
        ("Deploy gaint in the right lane", "Giant", "deploy giant in the right lane", "right lane"),
        ("Play firebal at left bridge", "Fireball", "play fireball at left bridge", "left bridge"),
    ]
    for raw, exp_card, exp_proposed, exp_target in cases:
        res = parse_gaming_command(raw)
        assert res.original_transcript == raw
        assert res.proposed_transcript == exp_proposed
        assert res.confirmation_required is True
        assert res.executable is False
        assert res.status == ParsingStatus.NEEDS_CONFIRMATION
        assert len(res.corrections) == 1
        assert f"Did you mean {exp_card}?" in res.corrections[0].reason
        assert res.actions[0].card == exp_card
        assert res.actions[0].target_phrase == exp_target

    # Valid exact card command ("Play Giant at left bridge") remains directly parsed
    exact = parse_gaming_command("Play Giant at left bridge")
    assert exact.status == ParsingStatus.PARSED
    assert exact.actions[0].card == "Giant"
    assert exact.actions[0].target_phrase == "left bridge"
