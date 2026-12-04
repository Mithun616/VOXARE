"""Deterministic in-memory Mock Arena for safe VOXARE action execution."""

import threading
import time
from datetime import datetime, timezone
from typing import List, Optional

from backend.models.commands import CommandActionType, CommandParseResponse
from backend.models.engine import (
    ArenaActionRecord,
    DecisionResult,
    ExecutionMode,
    GameStateSnapshot,
    MockArenaState,
)

DEFAULT_HAND = ["Arrows", "Fireball", "Giant", "Minions"]
DEFAULT_NEXT_CARD = "Musketeer"
DEFAULT_CYCLE = ["Knight", "Valkyrie", "Archers"]
DEFAULT_ELIXIR = 8.0


class MockArena:
    """Thread-safe simulated Clash Royale hand, elixir, and action-history environment."""

    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._hand: List[str] = list(DEFAULT_HAND)
        self._next_card: str = DEFAULT_NEXT_CARD
        self._deck_cycle: List[str] = list(DEFAULT_CYCLE)
        self._elixir: float = DEFAULT_ELIXIR
        self._enemy_left_princess_down: bool = False
        self._enemy_right_princess_down: bool = True
        self._updated_at_ms: int = int(time.time() * 1000)
        self._action_counter: int = 0
        self._history: List[ArenaActionRecord] = []

    def get_state(self) -> MockArenaState:
        """Return a consistent snapshot of the Mock Arena state."""
        with self._lock:
            return MockArenaState(
                hand=list(self._hand),
                next_card=self._next_card,
                deck_cycle=list(self._deck_cycle),
                elixir=self._elixir,
                enemy_left_princess_down=self._enemy_left_princess_down,
                enemy_right_princess_down=self._enemy_right_princess_down,
                updated_at_ms=self._updated_at_ms,
                action_history=list(self._history),
            )

    def snapshot(self, max_age_ms: int = 5000) -> GameStateSnapshot:
        """Build a fresh GameStateSnapshot from Mock Arena for engine validation."""
        with self._lock:
            self._updated_at_ms = int(time.time() * 1000)
            return GameStateSnapshot(
                hand=list(self._hand),
                next_card=self._next_card,
                elixir=self._elixir,
                captured_at_ms=self._updated_at_ms,
                max_age_ms=max_age_ms,
                enemy_left_princess_down=self._enemy_left_princess_down,
                enemy_right_princess_down=self._enemy_right_princess_down,
                source="mock_arena",
            )

    def reset(
        self,
        hand: Optional[List[str]] = None,
        next_card: Optional[str] = None,
        deck_cycle: Optional[List[str]] = None,
        elixir: float = DEFAULT_ELIXIR,
    ) -> MockArenaState:
        """Reset Mock Arena to default or custom deterministic state."""
        with self._lock:
            self._hand = list(hand) if hand is not None else list(DEFAULT_HAND)
            self._next_card = next_card if next_card is not None else DEFAULT_NEXT_CARD
            self._deck_cycle = list(deck_cycle) if deck_cycle is not None else list(DEFAULT_CYCLE)
            self._elixir = max(0.0, min(10.0, float(elixir)))
            self._updated_at_ms = int(time.time() * 1000)
            self._history.clear()
            self._action_counter = 0
        return self.get_state()

    def execute_validated_sequence(
        self,
        decision: DecisionResult,
        parsed: CommandParseResponse,
    ) -> List[ArenaActionRecord]:
        """Apply validated actions inside Mock Arena ONLY (never touches external apps)."""
        if not decision.valid:
            raise ValueError("Refusing to execute an invalid DecisionResult in Mock Arena.")
        if decision.execution_mode != ExecutionMode.MOCK_ARENA:
            raise PermissionError("MockArena only executes commands in MOCK_ARENA mode.")

        created_records: List[ArenaActionRecord] = []
        with self._lock:
            for idx, detail in enumerate(decision.action_details):
                self._action_counter += 1
                now_utc = datetime.now(timezone.utc).isoformat()
                action = parsed.actions[idx]

                if detail.action == CommandActionType.SAVE_ELIXIR:
                    self._elixir = min(10.0, round(self._elixir + 1.0, 2))
                    rec = ArenaActionRecord(
                        action_id=self._action_counter,
                        timestamp_utc=now_utc,
                        mode=ExecutionMode.MOCK_ARENA,
                        card=None,
                        card_cost=0,
                        target_type=action.target_type,
                        target_side=action.target_side,
                        status="executed_mock",
                        message=f"Mock Arena held elixir (+1.0 → {self._elixir:.1f}).",
                    )
                    self._history.insert(0, rec)
                    created_records.append(rec)
                    continue

                card_name = detail.card or ""
                cost = detail.card_cost or 0
                slot_idx = next(
                    (i for i, c in enumerate(self._hand) if c.lower() == card_name.lower()),
                    None,
                )
                if slot_idx is None or self._elixir < cost:
                    raise ValueError(f"Mock Arena state changed before executing '{card_name}'.")

                self._elixir = round(self._elixir - cost, 2)
                played_card = self._hand[slot_idx]
                self._hand[slot_idx] = self._next_card
                self._deck_cycle.append(played_card)
                self._next_card = self._deck_cycle.pop(0)
                self._updated_at_ms = int(time.time() * 1000)

                rec = ArenaActionRecord(
                    action_id=self._action_counter,
                    timestamp_utc=now_utc,
                    mode=ExecutionMode.MOCK_ARENA,
                    card=played_card,
                    card_cost=cost,
                    target_type=detail.target_type,
                    target_side=detail.target_side,
                    status="executed_mock",
                    message=(
                        f"Mock Arena deployed {played_card} ({cost} elixir) at "
                        f"{detail.target_side.value} {detail.target_type.value}. "
                        f"Remaining elixir: {self._elixir:.1f}."
                    ),
                )
                self._history.insert(0, rec)
                created_records.append(rec)

            self._history = self._history[:30]

        return created_records
