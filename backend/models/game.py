"""Pydantic schemas for VOXARE Live Game integration (https://webroyale.dev/)."""

from typing import Dict, List, Optional

from pydantic import BaseModel, Field

from backend.models.vision import CardDetection


class CoordRegion(BaseModel):
    """Calibrated rectangular region inside the live browser viewport."""

    x: int = Field(..., ge=0)
    y: int = Field(..., ge=0)
    width: int = Field(..., ge=1)
    height: int = Field(..., ge=1)

    @property
    def center(self) -> tuple[int, int]:
        return (self.x + self.width // 2, self.y + self.height // 2)


class HandSlotSuggestion(BaseModel):
    """Hand slot state combining config/deck.json with optional YOLO >= 0.45 suggestion."""

    slot: str
    configured_card: str
    suggested_card: Optional[str] = None
    suggestion_confidence: Optional[float] = Field(default=None, ge=0.0, le=1.0)
    active_card: str


class ClickLogEntry(BaseModel):
    """Audit record of every single Playwright mouse click performed."""

    timestamp_utc: str
    region: str
    x: int
    y: int
    card: Optional[str] = None
    command_transcript: str


class GameControlRequest(BaseModel):
    """Explicit user toggle for real browser click control."""

    enabled: bool


class GameCommandRequest(BaseModel):
    """Finalized voice/text command payload routed to the Live Game controller."""

    transcript: str = Field(..., max_length=500)
    is_final: bool = True
    confirmed: bool = False
    accept_yolo_suggestions: bool = False
    target_override_region: Optional[str] = None


class GameStateResponse(BaseModel):
    """Live Game snapshot including optional frame, YOLO detections, and safety status."""

    running: bool
    target_url: str
    control_enabled: bool
    calibrated: bool
    browser_available: bool = True
    image_width: Optional[int] = None
    image_height: Optional[int] = None
    frame_b64: Optional[str] = None
    detections: List[CardDetection] = Field(default_factory=list)
    elixir_approximate: Optional[float] = Field(default=None, ge=0.0, le=10.0)
    elixir_is_approximate: bool = True
    hand_slots: List[HandSlotSuggestion] = Field(default_factory=list)
    region_boxes: Dict[str, CoordRegion] = Field(default_factory=dict)
    whitelisted_regions: List[str] = Field(default_factory=list)
    capture_ms: Optional[float] = None
    vision_ms: Optional[float] = None
    total_ms: Optional[float] = None
    click_log: List[ClickLogEntry] = Field(default_factory=list)
    message: str = ""


class GameCommandResponse(BaseModel):
    """Result of evaluating or executing a single voice command against the Live Game."""

    status: str
    executed: bool
    control_enabled: bool
    confirmation_required: bool
    original_transcript: str
    parsed_action: Optional[str] = None
    card: Optional[str] = None
    slot_used: Optional[str] = None
    target_region: Optional[str] = None
    elixir_approximate: Optional[float] = None
    elixir_cost: Optional[int] = None
    parse_ms: float = 0.0
    total_ms: float = 0.0
    clicks_sent: List[ClickLogEntry] = Field(default_factory=list)
    suggested_slot_mapping: Dict[str, str] = Field(default_factory=dict)
    message: str
