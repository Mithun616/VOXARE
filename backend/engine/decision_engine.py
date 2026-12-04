"""Deterministic Clash Royale strategic decision engine and queue revalidator."""

import time
from dataclasses import dataclass
from typing import Dict, List, Optional

from backend.config import settings
from backend.models.commands import (
    CommandActionType,
    CommandParseResponse,
    ParsedAction,
    ParsingStatus,
    TargetSide,
    TargetType,
)
from backend.models.engine import (
    ActionValidationDetail,
    DecisionResult,
    ExecutionMode,
    GameStateSnapshot,
)


@dataclass(frozen=True)
class CardSpec:
    """Static metadata for a Clash Royale card."""

    name: str
    elixir_cost: int
    category: str  # "troop" | "spell" | "building"


CARD_CATALOG: Dict[str, CardSpec] = {
    "Arrows": CardSpec("Arrows", 3, "spell"),
    "Fireball": CardSpec("Fireball", 4, "spell"),
    "Zap": CardSpec("Zap", 2, "spell"),
    "Goblin Barrel": CardSpec("Goblin Barrel", 3, "spell"),
    "Giant": CardSpec("Giant", 5, "troop"),
    "Minions": CardSpec("Minions", 3, "troop"),
    "Musketeer": CardSpec("Musketeer", 4, "troop"),
    "Knight": CardSpec("Knight", 3, "troop"),
    "Archers": CardSpec("Archers", 3, "troop"),
    "Valkyrie": CardSpec("Valkyrie", 4, "troop"),
    "Mini P.E.K.K.A": CardSpec("Mini P.E.K.K.A", 4, "troop"),
    "Hog Rider": CardSpec("Hog Rider", 4, "troop"),
    "Baby Dragon": CardSpec("Baby Dragon", 4, "troop"),
    "Skeleton Army": CardSpec("Skeleton Army", 3, "troop"),
    "Wizard": CardSpec("Wizard", 5, "troop"),
    "Prince": CardSpec("Prince", 5, "troop"),
    "Witch": CardSpec("Witch", 5, "troop"),
    "P.E.K.K.A": CardSpec("P.E.K.K.A", 7, "troop"),
    "Balloon": CardSpec("Balloon", 5, "troop"),
    "Bomber": CardSpec("Bomber", 2, "troop"),
    "Goblins": CardSpec("Goblins", 2, "troop"),
    "Spear Goblins": CardSpec("Spear Goblins", 2, "troop"),
    "Cannon": CardSpec("Cannon", 3, "building"),
    "Tombstone": CardSpec("Tombstone", 3, "building"),
    "Goblin Hut": CardSpec("Goblin Hut", 5, "building"),
}


def get_card_spec(card_name: str) -> Optional[CardSpec]:
    """Lookup card metadata case-insensitively."""
    lowered = card_name.strip().lower()
    for key, spec in CARD_CATALOG.items():
        if key.lower() == lowered:
            return spec
    return None


def is_placement_legal(
    action: ParsedAction, spec: CardSpec, state: GameStateSnapshot
) -> tuple[bool, str]:
    """Check whether deploying a card at the parsed battlefield region is legal."""
    if action.target_type == TargetType.UNKNOWN or action.target_side == TargetSide.UNKNOWN:
        return False, "Target region is incomplete or ambiguous."

    if spec.category == "spell":
        return (
            True,
            f"Spell '{spec.name}' may target {action.target_side.value} {action.target_type.value}.",
        )

    # Troops and buildings cannot be dropped directly on an intact enemy princess tower.
    if action.target_type == TargetType.TOWER:
        if action.target_side == TargetSide.LEFT and not state.enemy_left_princess_down:
            return (
                False,
                f"{spec.name} ({spec.category}) cannot be deployed directly onto an intact enemy left tower; "
                "target left lane or left bridge instead.",
            )
        if action.target_side == TargetSide.RIGHT and not state.enemy_right_princess_down:
            return (
                False,
                f"{spec.name} ({spec.category}) cannot be deployed directly onto an intact enemy right tower; "
                "target right lane or right bridge instead.",
            )

    return True, f"Placement at {action.target_side.value} {action.target_type.value} is legal."


def validate_command_sequence(
    parsed: CommandParseResponse,
    state: GameStateSnapshot,
    execution_mode: ExecutionMode = ExecutionMode.MOCK_ARENA,
    now_ms: Optional[int] = None,
    allow_confirmed: bool = False,
) -> DecisionResult:
    """Validate an ordered command sequence against fresh hand, elixir, and placement rules."""
    current_ms = now_ms if now_ms is not None else int(time.time() * 1000)

    # 1. Fresh game-state check
    if state.captured_at_ms is not None:
        max_age = state.max_age_ms or settings.max_state_age_ms
        age_ms = current_ms - state.captured_at_ms
        if age_ms < 0 or age_ms > max_age:
            return DecisionResult(
                valid=False,
                execution_mode=execution_mode,
                stale_state=True,
                confirmation_required=False,
                overall_reason=(
                    f"Game state is stale (age={age_ms} ms > max {max_age} ms); "
                    "refresh state before validating."
                ),
                action_details=[],
                projected_elixir=state.elixir,
            )

    # 2. Confidence and confirmation gating
    confirmed_fix_ok = (
        allow_confirmed
        and parsed.status == ParsingStatus.NEEDS_CONFIRMATION
        and bool(parsed.actions)
    )
    if (
        (parsed.confirmation_required and not confirmed_fix_ok)
        or (parsed.status not in {ParsingStatus.PARSED, ParsingStatus.NEEDS_CONFIRMATION})
        or (not parsed.executable and not confirmed_fix_ok)
    ):
        return DecisionResult(
            valid=False,
            execution_mode=execution_mode,
            stale_state=False,
            confirmation_required=True,
            overall_reason=parsed.message or "Command requires clarification or confirmation.",
            action_details=[],
            projected_elixir=state.elixir,
        )

    if not parsed.actions:
        return DecisionResult(
            valid=False,
            execution_mode=execution_mode,
            confirmation_required=True,
            overall_reason="No parsed actions available to validate.",
            action_details=[],
            projected_elixir=state.elixir,
        )

    # 3. Sequential queue revalidation against evolving hand and elixir
    sim_hand = list(state.hand)
    sim_next = state.next_card
    sim_elixir = float(state.elixir)
    details: List[ActionValidationDetail] = []

    for idx, action in enumerate(parsed.actions):
        if action.action == CommandActionType.SAVE_ELIXIR:
            details.append(
                ActionValidationDetail(
                    step_index=idx,
                    action=action.action,
                    card=None,
                    card_cost=0,
                    target_type=action.target_type,
                    target_side=action.target_side,
                    valid=True,
                    reason="Hold deployment and accumulate elixir.",
                    projected_elixir_after=round(sim_elixir, 2),
                )
            )
            continue

        if action.action != CommandActionType.DEPLOY or not action.card:
            details.append(
                ActionValidationDetail(
                    step_index=idx,
                    action=action.action,
                    card=action.card,
                    target_type=action.target_type,
                    target_side=action.target_side,
                    valid=False,
                    reason="Action is missing a valid deployable card.",
                    projected_elixir_after=round(sim_elixir, 2),
                )
            )
            return DecisionResult(
                valid=False,
                execution_mode=execution_mode,
                overall_reason=f"Step {idx + 1} failed: missing card.",
                action_details=details,
                projected_elixir=round(sim_elixir, 2),
            )

        spec = get_card_spec(action.card)
        if spec is None:
            details.append(
                ActionValidationDetail(
                    step_index=idx,
                    action=action.action,
                    card=action.card,
                    target_type=action.target_type,
                    target_side=action.target_side,
                    valid=False,
                    reason=f"Card '{action.card}' is not in the supported Clash Royale catalog.",
                    projected_elixir_after=round(sim_elixir, 2),
                )
            )
            return DecisionResult(
                valid=False,
                execution_mode=execution_mode,
                overall_reason=f"Step {idx + 1} failed: unknown card '{action.card}'.",
                action_details=details,
                projected_elixir=round(sim_elixir, 2),
            )

        # Check card availability in current simulated hand
        hand_match_idx = next(
            (i for i, c in enumerate(sim_hand) if c.lower() == spec.name.lower()),
            None,
        )
        if hand_match_idx is None:
            details.append(
                ActionValidationDetail(
                    step_index=idx,
                    action=action.action,
                    card=spec.name,
                    card_cost=spec.elixir_cost,
                    target_type=action.target_type,
                    target_side=action.target_side,
                    valid=False,
                    reason=f"'{spec.name}' is not available in current hand ({', '.join(sim_hand)}).",
                    projected_elixir_after=round(sim_elixir, 2),
                )
            )
            return DecisionResult(
                valid=False,
                execution_mode=execution_mode,
                overall_reason=f"Step {idx + 1} rejected: '{spec.name}' not in hand.",
                action_details=details,
                projected_elixir=round(sim_elixir, 2),
            )

        # Check elixir sufficiency
        if sim_elixir < spec.elixir_cost:
            details.append(
                ActionValidationDetail(
                    step_index=idx,
                    action=action.action,
                    card=spec.name,
                    card_cost=spec.elixir_cost,
                    target_type=action.target_type,
                    target_side=action.target_side,
                    valid=False,
                    reason=(
                        f"Insufficient elixir for {spec.name} "
                        f"(need {spec.elixir_cost}, available {sim_elixir:.1f})."
                    ),
                    projected_elixir_after=round(sim_elixir, 2),
                )
            )
            return DecisionResult(
                valid=False,
                execution_mode=execution_mode,
                overall_reason=(f"Step {idx + 1} rejected: insufficient elixir for {spec.name}."),
                action_details=details,
                projected_elixir=round(sim_elixir, 2),
            )

        # Check placement legality
        legal, placement_msg = is_placement_legal(action, spec, state)
        if not legal:
            details.append(
                ActionValidationDetail(
                    step_index=idx,
                    action=action.action,
                    card=spec.name,
                    card_cost=spec.elixir_cost,
                    target_type=action.target_type,
                    target_side=action.target_side,
                    valid=False,
                    reason=placement_msg,
                    projected_elixir_after=round(sim_elixir, 2),
                )
            )
            return DecisionResult(
                valid=False,
                execution_mode=execution_mode,
                overall_reason=f"Step {idx + 1} rejected: {placement_msg}",
                action_details=details,
                projected_elixir=round(sim_elixir, 2),
            )

        # Apply simulated state transition for revalidating subsequent queue steps
        sim_elixir = round(sim_elixir - spec.elixir_cost, 2)
        sim_hand.pop(hand_match_idx)
        if sim_next:
            sim_hand.insert(hand_match_idx, sim_next)
            sim_next = None

        details.append(
            ActionValidationDetail(
                step_index=idx,
                action=action.action,
                card=spec.name,
                card_cost=spec.elixir_cost,
                target_type=action.target_type,
                target_side=action.target_side,
                valid=True,
                reason=f"Valid: {spec.name} ({spec.elixir_cost} elixir). {placement_msg}",
                projected_elixir_after=sim_elixir,
            )
        )

    return DecisionResult(
        valid=True,
        execution_mode=execution_mode,
        stale_state=False,
        confirmation_required=False,
        overall_reason=f"Validated {len(details)} action(s); projected elixir={sim_elixir:.1f}.",
        action_details=details,
        projected_elixir=sim_elixir,
    )
