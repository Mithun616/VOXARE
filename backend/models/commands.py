"""Pydantic models for deterministic gaming command parsing and safe correction."""

from enum import Enum
from typing import List, Optional

from pydantic import BaseModel, Field


class CommandActionType(str, Enum):
    """Supported high-level gaming action categories."""

    DEPLOY = "deploy"
    SAVE_ELIXIR = "save_elixir"
    UNKNOWN = "unknown"


class TargetType(str, Enum):
    """Battlefield target object or region type."""

    BRIDGE = "bridge"
    LANE = "lane"
    TOWER = "tower"
    MIDDLE = "middle"
    UNKNOWN = "unknown"


class TargetSide(str, Enum):
    """Horizontal side of the battlefield."""

    LEFT = "left"
    RIGHT = "right"
    CENTER = "center"
    UNKNOWN = "unknown"


class ParsingStatus(str, Enum):
    """Outcome status of deterministic command parsing."""

    PARSED = "parsed"
    NEEDS_CONFIRMATION = "needs_confirmation"
    AMBIGUOUS = "ambiguous"
    UNRECOGNIZED = "unrecognized"


class ParsedAction(BaseModel):
    """Structured representation of a single gaming instruction."""

    action: CommandActionType
    card: Optional[str] = None
    target_type: TargetType = TargetType.UNKNOWN
    target_side: TargetSide = TargetSide.UNKNOWN
    target_phrase: Optional[str] = None
    confidence: float = Field(..., ge=0.0, le=1.0)
    notes: str = ""


class TranscriptCorrection(BaseModel):
    """Proposed conservative correction for a potential speech-recognition confusion."""

    original_phrase: str
    proposed_phrase: str
    reason: str
    ambiguous: bool = False


class CommandParseRequest(BaseModel):
    """Request payload for POST /api/commands/parse."""

    transcript: str = Field(
        default="",
        max_length=500,
        description="Recognized speech text to interpret (max 500 characters).",
    )
    asr_confidence: Optional[float] = Field(
        default=None,
        ge=0.0,
        le=1.0,
        description="Optional recognizer acoustic confidence in [0.0, 1.0].",
    )
    min_confidence: float = Field(
        default=0.65,
        ge=0.0,
        le=1.0,
        description="Minimum confidence required before a command is marked executable.",
    )


class CommandParseResponse(BaseModel):
    """Structured output preserving original text, suggested interpretation, and parsed actions."""

    original_transcript: str
    proposed_transcript: Optional[str] = None
    suggested_interpretation: Optional[str] = None
    actions: List[ParsedAction] = Field(default_factory=list)
    corrections: List[TranscriptCorrection] = Field(default_factory=list)
    asr_confidence: Optional[float] = Field(default=None, ge=0.0, le=1.0)
    confirmation_required: bool = False
    executable: bool = False
    status: ParsingStatus
    message: str
