"""Pydantic models for Phase 7 Voice + Vision Context Fusion."""

from enum import Enum
from typing import List, Optional

from pydantic import BaseModel, Field

from backend.models.commands import CommandParseResponse
from backend.models.engine import ExecutionMode
from backend.models.vision import BoundingBox, CardDetectionResponse


class ContextMatchStatus(str, Enum):
    """How well the finalized voice request aligns with YOLO visual detections."""

    MATCHED = "matched"
    IDENTIFIED = "identified"
    LOW_CONFIDENCE_VISUAL = "low_confidence_visual"
    NOT_DETECTED = "not_detected"
    NO_VISUAL_DETECTIONS = "no_visual_detections"
    CONTEXT_CONFLICT = "context_conflict"
    AMBIGUOUS_REFERENCE = "ambiguous_reference"
    UNFINALIZED_OR_EMPTY_TRANSCRIPT = "unfinalized_or_empty_transcript"


class AmbiguityStatus(str, Enum):
    """Whether speech, visual evidence, or their alignment is ambiguous."""

    CLEAR = "clear"
    AMBIGUOUS = "ambiguous"
    UNCERTAIN_DETECTION = "uncertain_detection"
    CONFLICT = "conflict"
    UNRECOGNIZED = "unrecognized"


class FusionIntentKind(str, Enum):
    """High-level user intent resolved by context fusion."""

    IDENTIFY_DETECTED = "identify_detected"
    LOCATE_OBJECT = "locate_object"
    DEPLOY_COMMAND = "deploy_command"
    SAVE_ELIXIR = "save_elixir"
    AMBIGUOUS = "ambiguous"
    UNRECOGNIZED = "unrecognized"
    UNFINALIZED = "unfinalized"


class MatchedVisualObject(BaseModel):
    """A visual detection relevant to the spoken request."""

    class_name: str
    class_id: int = Field(..., ge=0)
    detection_confidence: float = Field(..., ge=0.0, le=1.0)
    bbox: BoundingBox
    spatial_region: str
    horizontal_side: str
    match_kind: str  # "exact" | "low_confidence" | "variant_mismatch" | "conflict" | "summary"


class FusionLatencyMetrics(BaseModel):
    """Separate per-stage latencies for fused voice + vision evaluation."""

    vision_ms: float = Field(default=0.0, ge=0.0)
    parse_ms: float = Field(default=0.0, ge=0.0)
    fusion_ms: float = Field(default=0.0, ge=0.0)
    total_ms: float = Field(default=0.0, ge=0.0)


class FusionAnalysisResponse(BaseModel):
    """Structured multimodal context-fusion output (never fabricates scores or objects)."""

    success: bool = True
    original_transcript: str
    is_final_transcript: bool = True
    speech_confidence: Optional[float] = Field(default=None, ge=0.0, le=1.0)
    detection_confidence: Optional[float] = Field(default=None, ge=0.0, le=1.0)
    intent_kind: FusionIntentKind
    parsed_command: Optional[CommandParseResponse] = None
    vision_summary: CardDetectionResponse
    relevant_detections: List[MatchedVisualObject] = Field(default_factory=list)
    context_match_status: ContextMatchStatus
    ambiguity_status: AmbiguityStatus
    command_validation_status: str
    validation_explanation: str
    confirmation_required: bool = True
    executable_in_mock_arena: bool = False
    execution_mode: ExecutionMode = ExecutionMode.ADVISORY_ONLY
    stage_latency_ms: FusionLatencyMetrics = Field(default_factory=FusionLatencyMetrics)
