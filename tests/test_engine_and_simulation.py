"""Tests for deterministic decision engine, MockArena, SafeExecutionRouter, and API security."""

import io
import time
import wave

from fastapi.testclient import TestClient

from backend.commands.intent_parser import parse_gaming_command
from backend.engine import (
    CARD_CATALOG,
    get_card_spec,
    is_placement_legal,
    validate_command_sequence,
)
from backend.main import app, get_execution_router, speech_rate_limiter
from backend.models.commands import CommandActionType, ParsedAction, TargetSide, TargetType
from backend.models.engine import ExecutionMode, GameStateSnapshot
from backend.simulation import MockArena, SafeExecutionRouter


def _fresh_snapshot(elixir: float = 8.0, hand: list[str] | None = None) -> GameStateSnapshot:
    return GameStateSnapshot(
        hand=hand or ["Arrows", "Fireball", "Giant", "Minions"],
        next_card="Musketeer",
        elixir=elixir,
        captured_at_ms=int(time.time() * 1000),
        max_age_ms=5000,
    )


def _tiny_wav() -> bytes:
    buf = io.BytesIO()
    with wave.open(buf, "wb") as wav_file:
        wav_file.setnchannels(1)
        wav_file.setsampwidth(2)
        wav_file.setframerate(16000)
        wav_file.writeframes(b"\x00\x00" * 3200)
    return buf.getvalue()


def test_card_catalog_and_placement_legality() -> None:
    """Catalog lookup and pocket/tower placement rules behave deterministically."""
    assert "Mini P.E.K.K.A" in CARD_CATALOG
    arrows_spec = get_card_spec("arrows")
    giant_spec = get_card_spec("giant")
    knight_spec = get_card_spec("knight")
    fireball_spec = get_card_spec("fireball")
    assert arrows_spec is not None and arrows_spec.elixir_cost == 3
    assert giant_spec is not None and knight_spec is not None and fireball_spec is not None
    assert get_card_spec("unknown_card") is None

    state_intact = _fresh_snapshot()
    bridge_act = ParsedAction(
        action=CommandActionType.DEPLOY,
        card="Giant",
        target_type=TargetType.BRIDGE,
        target_side=TargetSide.LEFT,
        confidence=0.95,
    )
    ok_bridge, _ = is_placement_legal(bridge_act, giant_spec, state_intact)
    assert ok_bridge is True

    # Troop placement on intact enemy tower is rejected; spell is allowed
    tower_left_act = ParsedAction(
        action=CommandActionType.DEPLOY,
        card="Knight",
        target_type=TargetType.TOWER,
        target_side=TargetSide.LEFT,
        confidence=0.95,
    )
    ok_troop_tower, reason = is_placement_legal(tower_left_act, knight_spec, state_intact)
    assert ok_troop_tower is False
    assert "intact enemy left tower" in reason.lower()

    ok_spell_tower, _ = is_placement_legal(tower_left_act, fireball_spec, state_intact)
    assert ok_spell_tower is True

    # Unspecified side rejects placement
    unknown_side_act = ParsedAction(
        action=CommandActionType.DEPLOY,
        card="Knight",
        target_type=TargetType.LANE,
        target_side=TargetSide.UNKNOWN,
        confidence=0.95,
    )
    ok_unknown, _ = is_placement_legal(unknown_side_act, knight_spec, state_intact)
    assert ok_unknown is False


def test_decision_engine_rejects_stale_and_unconfirmed_states() -> None:
    """Decision engine refuses stale snapshots, missing cards, low elixir, and unconfirmed parses."""
    parsed_valid = parse_gaming_command("Deploy Giant at the left bridge", asr_confidence=0.9)
    now_ms = int(time.time() * 1000)
    stale_state = GameStateSnapshot(
        hand=["Arrows", "Fireball", "Giant", "Minions"],
        next_card="Musketeer",
        elixir=8.0,
        captured_at_ms=now_ms - 10_000,
        max_age_ms=5000,
    )
    stale_decision = validate_command_sequence(parsed_valid, stale_state, now_ms=now_ms)
    assert stale_decision.valid is False
    assert stale_decision.stale_state is True

    # Low elixir check (Giant costs 5)
    low_elixir_decision = validate_command_sequence(parsed_valid, _fresh_snapshot(elixir=4.0))
    assert low_elixir_decision.valid is False
    assert "insufficient elixir" in low_elixir_decision.overall_reason.lower()

    # Unconfirmed low-confidence command must not pass unless confirmed
    low_conf = parse_gaming_command("Deploy Giant at the left bridge", asr_confidence=0.35)
    gated = validate_command_sequence(low_conf, _fresh_snapshot(elixir=8.0), allow_confirmed=False)
    assert gated.valid is False
    assert gated.confirmation_required is True

    confirmed = validate_command_sequence(
        low_conf, _fresh_snapshot(elixir=8.0), allow_confirmed=True
    )
    assert confirmed.valid is True


def test_ordered_multi_action_queue_revalidates_hand_and_elixir() -> None:
    """Sequential queue must revalidate projected hand and elixir after each step."""
    # Giant (5) + Arrows (3) = 8 total -> fits 8.0 elixir
    parsed_fit = parse_gaming_command(
        "Deploy Giant at the left bridge and play Arrows at the right tower",
        asr_confidence=0.92,
    )
    res_fit = validate_command_sequence(parsed_fit, _fresh_snapshot(elixir=8.0))
    assert res_fit.valid is True
    assert len(res_fit.action_details) == 2
    assert res_fit.projected_elixir == 0.0

    # Giant (5) + Fireball (4) = 9 > 8.0 elixir -> step 2 fails
    parsed_over = parse_gaming_command(
        "Deploy Giant at the left bridge and drop Fireball at the right tower",
        asr_confidence=0.92,
    )
    res_over = validate_command_sequence(parsed_over, _fresh_snapshot(elixir=8.0))
    assert res_over.valid is False
    assert res_over.action_details[0].valid is True
    assert res_over.action_details[1].valid is False
    assert "insufficient elixir" in res_over.action_details[1].reason.lower()


def test_mock_arena_and_safe_execution_router_isolation() -> None:
    """ADVISORY_ONLY never mutates MockArena; MOCK_ARENA executes and cycles deck safely."""
    arena = MockArena()
    router = SafeExecutionRouter(arena=arena)
    parsed = parse_gaming_command("Play Arrows at the left bridge", asr_confidence=0.95)

    # Advisory mode: strictly read-only even for a completely valid command
    adv_outcome = router.route_and_execute(
        parsed=parsed,
        execution_mode=ExecutionMode.ADVISORY_ONLY,
    )
    assert adv_outcome.executed is False
    assert adv_outcome.blocked_by_safety_policy is True
    assert adv_outcome.decision.valid is True
    assert len(adv_outcome.records) == 1
    assert arena.get_state().elixir == 8.0
    assert arena.get_state().action_history == []

    # Mock Arena mode: executes, deducts 3 elixir (8 -> 5), cycles Arrows out & Musketeer in
    mock_outcome = router.route_and_execute(
        parsed=parsed,
        execution_mode=ExecutionMode.MOCK_ARENA,
    )
    assert mock_outcome.executed is True
    assert mock_outcome.blocked_by_safety_policy is False
    assert mock_outcome.arena_state is not None
    assert mock_outcome.arena_state.elixir == 5.0
    assert "Arrows" not in mock_outcome.arena_state.hand
    assert "Musketeer" in mock_outcome.arena_state.hand
    assert len(mock_outcome.arena_state.action_history) == 1

    # Reset restores initial state
    reset_state = arena.reset()
    assert reset_state.elixir == 8.0
    assert reset_state.action_history == []


def test_arena_and_pipeline_endpoints_and_security_headers() -> None:
    """HTTP endpoints expose safe headers, Mock Arena state, reset, and execution policy."""
    client = TestClient(app)
    get_execution_router().arena.reset()

    state_res = client.get("/api/arena/state")
    assert state_res.status_code == 200
    assert state_res.headers["x-content-type-options"] == "nosniff"
    assert state_res.headers["x-frame-options"] == "DENY"
    assert "content-security-policy" in state_res.headers
    assert state_res.json()["elixir"] == 8.0

    # Advisory pipeline call does not modify Mock Arena
    adv_res = client.post(
        "/api/pipeline/execute",
        json={
            "transcript": "Deploy Giant at the left bridge",
            "asr_confidence": 0.9,
            "execution_mode": "advisory_only",
        },
    )
    assert adv_res.status_code == 200
    assert adv_res.json()["executed"] is False
    assert adv_res.json()["blocked_by_safety_policy"] is True
    assert client.get("/api/arena/state").json()["elixir"] == 8.0

    # Mock Arena call executes inside Mock Arena (8 - 5 = 3)
    exec_res = client.post(
        "/api/pipeline/execute",
        json={
            "transcript": "Deploy Giant at the left bridge",
            "asr_confidence": 0.9,
            "execution_mode": "mock_arena",
        },
    )
    assert exec_res.status_code == 200
    assert exec_res.json()["executed"] is True
    assert exec_res.json()["arena_state"]["elixir"] == 3.0

    reset_res = client.post("/api/arena/reset", json={"elixir": 9.0})
    assert reset_res.status_code == 200
    assert reset_res.json()["elixir"] == 9.0
    get_execution_router().arena.reset()


def test_speech_rate_limiter_enforces_429_and_recovers() -> None:
    """SlidingWindowRateLimiter enforces limit cleanly and HTTP returns 429 on excess burst."""
    client = TestClient(app)
    speech_rate_limiter.reset()
    original_max = speech_rate_limiter._max_requests
    try:
        speech_rate_limiter._max_requests = 2
        wav_bytes = _tiny_wav()
        r1 = client.post(
            "/api/speech/transcribe",
            files={"file": ("sample.wav", wav_bytes, "audio/wav")},
        )
        r2 = client.post(
            "/api/speech/transcribe",
            files={"file": ("sample.wav", wav_bytes, "audio/wav")},
        )
        r3 = client.post(
            "/api/speech/transcribe",
            files={"file": ("sample.wav", wav_bytes, "audio/wav")},
        )
        assert r1.status_code != 429
        assert r2.status_code != 429
        assert r3.status_code == 429
        assert "rate limit" in r3.json()["detail"].lower()
    finally:
        speech_rate_limiter._max_requests = original_max
        speech_rate_limiter.reset()
