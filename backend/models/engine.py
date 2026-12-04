"""Pydantic models for deterministic strategy validation, Mock Arena, and safe execution."""

from enum import Enum
from typing import List, Optional

from pydantic import BaseModel, Field

from backend.models.commands import CommandActionType, TargetSide, TargetType


class ExecutionMode(str, Enum):
    """Execution policy mode separating Mock Arena from read-only real-game advisory."""

    MOCK_ARENA = "mock_arena"
    ADVISORY_ONLY = "advisory_only"


class GameStateSnapshot(BaseModel):
    """Snapshot of hand, elixir, and match state used for fresh deterministic validation."""

    hand: List[str] = Field(..., min_length=1, max_length=4)
    next_card: Optional[str] = None
    elixir: float = Field(..., ge=0.0, le=10.0)
    captured_at_ms: Optional[int] = Field(
        default=None,
        description="Epoch timestamp in milliseconds when state was captured.",
    )
    max_age_ms: int = Field(default=5000, ge=100)
    enemy_left_princess_down: bool = False
    enemy_right_princess_down: bool = False
    source: str = Field(default="mock_arena")


class ActionValidationDetail(BaseModel):
    """Per-step validation result for an ordered command queue."""

    step_index: int = Field(..., ge=0)
    action: CommandActionType
    card: Optional[str] = None
    card_cost: Optional[int] = Field(default=None, ge=0)
    target_type: TargetType = TargetType.UNKNOWN
    target_side: TargetSide = TargetSide.UNKNOWN
    valid: bool
    reason: str
    projected_elixir_after: Optional[float] = Field(default=None, ge=0.0, le=10.0)


class DecisionResult(BaseModel):
    """Result of deterministic validation over a parsed command sequence."""

    valid: bool
    execution_mode: ExecutionMode
    stale_state: bool = False
    confirmation_required: bool = False
    overall_reason: str
    action_details: List[ActionValidationDetail] = Field(default_factory=list)
    projected_elixir: float = Field(..., ge=0.0, le=10.0)


class ArenaActionRecord(BaseModel):
    """Audit trail entry for Mock Arena execution or Advisory recommendation."""

    action_id: int = Field(..., ge=1)
    timestamp_utc: str
    mode: ExecutionMode
    card: Optional[str] = None
    card_cost: int = Field(default=0, ge=0)
    target_type: TargetType = TargetType.UNKNOWN
    target_side: TargetSide = TargetSide.UNKNOWN
    status: str
    message: str


class MockArenaState(BaseModel):
    """Current state of the deterministic in-memory VOXARE Mock Arena."""

    hand: List[str]
    next_card: str
    deck_cycle: List[str]
    elixir: float = Field(..., ge=0.0, le=10.0)
    max_elixir: float = 10.0
    enemy_left_princess_down: bool = False
    enemy_right_princess_down: bool = False
    updated_at_ms: int
    action_history: List[ArenaActionRecord] = Field(default_factory=list)


class StageLatencyMetrics(BaseModel):
    """Per-stage processing latency in milliseconds across parse, validate, and Mock Arena."""

    parse_ms: float = Field(default=0.0, ge=0.0)
    validate_ms: float = Field(default=0.0, ge=0.0)
    execute_ms: float = Field(default=0.0, ge=0.0)
    total_ms: float = Field(default=0.0, ge=0.0)


class ExecutionOutcome(BaseModel):
    """Outcome of routing a parsed command through Mock Arena or Advisory mode."""

    execution_mode: ExecutionMode
    executed: bool
    blocked_by_safety_policy: bool = False
    decision: DecisionResult
    records: List[ArenaActionRecord] = Field(default_factory=list)
    arena_state: Optional[MockArenaState] = None
    stage_latency_ms: Optional[StageLatencyMetrics] = None
    message: str


class PipelineExecuteRequest(BaseModel):
    """Request payload for validating and safely routing a voice transcript."""

    transcript: str = Field(..., max_length=500)
    asr_confidence: Optional[float] = Field(default=None, ge=0.0, le=1.0)
    min_confidence: float = Field(default=0.65, ge=0.0, le=1.0)
    execution_mode: ExecutionMode = ExecutionMode.MOCK_ARENA
    confirm_proposed: bool = False
    external_state: Optional[GameStateSnapshot] = None
