"""Pydantic models for automatic battlefield region analysis and dynamic arena state."""

from enum import Enum
from typing import List, Optional, Tuple

from pydantic import BaseModel, Field, model_validator

from backend.models.vision import ImageDimensions


class RegionSource(str, Enum):
    """Indicates how a region's coordinates were obtained."""

    AUTOMATIC = "automatic"
    MANUAL_REFERENCE = "manual_reference"
    HYBRID = "hybrid"


class TowerCondition(str, Enum):
    """Dynamic condition state for an arena tower."""

    INTACT = "intact"
    DAMAGED = "damaged"
    DESTROYED = "destroyed"
    UNCERTAIN = "uncertain"


class DeploymentRestrictionStatus(str, Enum):
    """Whether deployment restriction boundaries are known from the frame."""

    UNKNOWN = "unknown"
    KNOWN = "known"


class NormalizedBox(BaseModel):
    """Axis-aligned bounding box in normalized [0.0, 1.0] image coordinates."""

    x1: float = Field(..., ge=0.0, le=1.0)
    y1: float = Field(..., ge=0.0, le=1.0)
    x2: float = Field(..., ge=0.0, le=1.0)
    y2: float = Field(..., ge=0.0, le=1.0)

    @model_validator(mode="after")
    def _validate_order(self) -> "NormalizedBox":
        if self.x1 >= self.x2:
            raise ValueError(f"NormalizedBox requires x1 < x2, got {self.x1} >= {self.x2}")
        if self.y1 >= self.y2:
            raise ValueError(f"NormalizedBox requires y1 < y2, got {self.y1} >= {self.y2}")
        return self

    @classmethod
    def from_pixel_box(
        cls,
        pixel_box: Tuple[int, int, int, int],
        width: int,
        height: int,
    ) -> "NormalizedBox":
        """Convert integer pixel bounds (x1, y1, x2, y2) into normalized [0, 1] bounds."""
        if width <= 0 or height <= 0:
            raise ValueError(f"Image dimensions must be positive, got {width}x{height}.")
        px1, py1, px2, py2 = pixel_box
        return cls(
            x1=round(max(0.0, min(1.0, px1 / width)), 4),
            y1=round(max(0.0, min(1.0, py1 / height)), 4),
            x2=round(max(0.0, min(1.0, px2 / width)), 4),
            y2=round(max(0.0, min(1.0, py2 / height)), 4),
        )

    def to_pixel_box(self, width: int, height: int) -> Tuple[int, int, int, int]:
        """Convert normalized bounds into integer pixel coordinates for target dimensions."""
        if width <= 0 or height <= 0:
            raise ValueError(f"Image dimensions must be positive, got {width}x{height}.")
        return (
            int(round(self.x1 * width)),
            int(round(self.y1 * height)),
            int(round(self.x2 * width)),
            int(round(self.y2 * height)),
        )

    def iou(self, other: "NormalizedBox") -> float:
        """Compute Intersection over Union with another NormalizedBox."""
        ix1 = max(self.x1, other.x1)
        iy1 = max(self.y1, other.y1)
        ix2 = min(self.x2, other.x2)
        iy2 = min(self.y2, other.y2)
        if ix2 <= ix1 or iy2 <= iy1:
            return 0.0
        intersection = (ix2 - ix1) * (iy2 - iy1)
        area_a = (self.x2 - self.x1) * (self.y2 - self.y1)
        area_b = (other.x2 - other.x1) * (other.y2 - other.y1)
        union = area_a + area_b - intersection
        return round(intersection / union, 4) if union > 0 else 0.0


class BattlefieldRegion(BaseModel):
    """A single battlefield region with provenance, confidence, and uncertainty flags."""

    name: str
    category: str
    source: RegionSource
    normalized_box: NormalizedBox
    pixel_box: Tuple[int, int, int, int]
    confidence: Optional[float] = Field(default=None, ge=0.0, le=1.0)
    uncertain: bool = False
    occluded: bool = False
    notes: str = ""


class TowerState(BaseModel):
    """Represents a tower reference region alongside its dynamic match condition."""

    tower_id: str
    side: str = Field(..., pattern="^(opponent|player)$")
    role: str = Field(..., pattern="^(king|princess)$")
    condition: TowerCondition = TowerCondition.UNCERTAIN
    region: BattlefieldRegion


class DeploymentRestrictions(BaseModel):
    """Tracks whether deployment restriction overlays are observed (without legality rules)."""

    status: DeploymentRestrictionStatus = DeploymentRestrictionStatus.UNKNOWN
    restricted_zone: Optional[BattlefieldRegion] = None
    legality_evaluated: bool = False
    notes: str = "Deployment legality rules are not implemented in this stage."


class BattlefieldAnalysisResult(BaseModel):
    """Complete output of Milestone 2B Stage 2 battlefield region analysis."""

    source_image_path: Optional[str] = None
    original_dimensions: ImageDimensions
    hud_top_y: Optional[int] = None
    hud_top_norm_y: Optional[float] = Field(default=None, ge=0.0, le=1.0)
    battlefield_region: BattlefieldRegion
    river_region: Optional[BattlefieldRegion] = None
    left_bridge: BattlefieldRegion
    right_bridge: BattlefieldRegion
    lanes: List[BattlefieldRegion]
    towers: List[TowerState]
    deployment_restrictions: DeploymentRestrictions
    warnings: List[str] = Field(default_factory=list)
