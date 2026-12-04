"""Safe execution router enforcing Mock-Arena-only execution vs read-only Advisory mode."""

import time
from datetime import datetime, timezone
from typing import List, Optional

from backend.engine.decision_engine import validate_command_sequence
from backend.models.commands import CommandParseResponse
from backend.models.engine import (
    ArenaActionRecord,
    ExecutionMode,
    ExecutionOutcome,
    GameStateSnapshot,
    StageLatencyMetrics,
)
from backend.simulation.mock_arena import MockArena


class SafeExecutionRouter:
    """Routes validated commands to MockArena OR read-only Advisory recommendations.

    NEVER automates, clicks, taps, or injects inputs into the live Clash Royale game.
    """

    def __init__(self, arena: Optional[MockArena] = None) -> None:
        self._arena = arena or MockArena()

    @property
    def arena(self) -> MockArena:
        return self._arena

    def route_and_execute(
        self,
        parsed: CommandParseResponse,
        execution_mode: ExecutionMode = ExecutionMode.MOCK_ARENA,
        external_state: Optional[GameStateSnapshot] = None,
        allow_confirmed: bool = False,
        now_ms: Optional[int] = None,
    ) -> ExecutionOutcome:
        """Validate a parsed command and execute ONLY when mode is MOCK_ARENA."""
        t_val_start = time.perf_counter()
        state = external_state if external_state is not None else self._arena.snapshot()
        decision = validate_command_sequence(
            parsed=parsed,
            state=state,
            execution_mode=execution_mode,
            now_ms=now_ms,
            allow_confirmed=allow_confirmed,
        )
        validate_ms = round((time.perf_counter() - t_val_start) * 1000.0, 3)

        # Read-only Advisory policy: NEVER execute actions when in ADVISORY_ONLY mode.
        if execution_mode == ExecutionMode.ADVISORY_ONLY:
            records: List[ArenaActionRecord] = []
            if decision.valid:
                for idx, detail in enumerate(decision.action_details, start=1):
                    records.append(
                        ArenaActionRecord(
                            action_id=idx,
                            timestamp_utc=datetime.now(timezone.utc).isoformat(),
                            mode=ExecutionMode.ADVISORY_ONLY,
                            card=detail.card,
                            card_cost=detail.card_cost or 0,
                            target_type=detail.target_type,
                            target_side=detail.target_side,
                            status="advisory_only",
                            message=f"Advisory recommendation: {detail.reason}",
                        )
                    )
                msg = (
                    "Advisory mode is read-only for real gameplay: live game execution is "
                    "prohibited by policy. Recommendation generated without execution."
                )
            else:
                msg = f"Advisory check rejected command: {decision.overall_reason}"

            return ExecutionOutcome(
                execution_mode=ExecutionMode.ADVISORY_ONLY,
                executed=False,
                blocked_by_safety_policy=decision.valid,
                decision=decision,
                records=records,
                arena_state=None,
                stage_latency_ms=StageLatencyMetrics(
                    parse_ms=0.0,
                    validate_ms=validate_ms,
                    execute_ms=0.0,
                    total_ms=validate_ms,
                ),
                message=msg,
            )

        # MOCK_ARENA mode: execute inside isolated MockArena only if validation succeeded.
        if not decision.valid:
            return ExecutionOutcome(
                execution_mode=ExecutionMode.MOCK_ARENA,
                executed=False,
                blocked_by_safety_policy=False,
                decision=decision,
                records=[],
                arena_state=self._arena.get_state(),
                stage_latency_ms=StageLatencyMetrics(
                    parse_ms=0.0,
                    validate_ms=validate_ms,
                    execute_ms=0.0,
                    total_ms=validate_ms,
                ),
                message=f"Mock Arena did not execute: {decision.overall_reason}",
            )

        t_exec_start = time.perf_counter()
        records = self._arena.execute_validated_sequence(decision, parsed)
        updated_state = self._arena.get_state()
        execute_ms = round((time.perf_counter() - t_exec_start) * 1000.0, 3)
        return ExecutionOutcome(
            execution_mode=ExecutionMode.MOCK_ARENA,
            executed=True,
            blocked_by_safety_policy=False,
            decision=decision,
            records=records,
            arena_state=updated_state,
            stage_latency_ms=StageLatencyMetrics(
                parse_ms=0.0,
                validate_ms=validate_ms,
                execute_ms=execute_ms,
                total_ms=round(validate_ms + execute_ms, 3),
            ),
            message=f"Executed {len(records)} action(s) inside VOXARE Mock Arena.",
        )
