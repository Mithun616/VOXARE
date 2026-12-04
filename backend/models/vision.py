"""Pydantic models for screenshot metadata, image dimensions, and loading status."""

from enum import Enum
from typing import List, Optional, Tuple

from pydantic import BaseModel, Field


class ImageProcessingStatus(str, Enum):
    """Status codes describing the outcome of loading or checking an image."""

    SUCCESS = "success"
    FILE_NOT_FOUND = "file_not_found"
    INVALID_PATH = "invalid_path"
    UNREADABLE_IMAGE = "unreadable_image"
    UNSUPPORTED_IMAGE = "unsupported_image"


class ImageDimensions(BaseModel):
    """Pixel dimensions and color channel count for a loaded image."""

    width: int = Field(..., ge=1, description="Image width in pixels.")
    height: int = Field(..., ge=1, description="Image height in pixels.")
    channels: int = Field(..., ge=1, description="Number of color channels (e.g., 1, 3, or 4).")


class ScreenshotMetadata(BaseModel):
    """Basic file and image metadata for a loaded Clash Royale screenshot."""

    file_path: str = Field(..., description="Resolved path to the screenshot file.")
    filename: str = Field(..., description="File name including extension.")
    file_size_bytes: int = Field(..., ge=0, description="File size on disk in bytes.")
    image_format: Optional[str] = Field(
        default=None,
        description="Actual image format detected from file contents (e.g., PNG, JPEG).",
    )
    dimensions: ImageDimensions = Field(..., description="Width, height, and channel count.")


class ScreenshotLoadResult(BaseModel):
    """Result wrapper combining loading status, message, and optional metadata."""

    status: ImageProcessingStatus = Field(..., description="Outcome of the screenshot load check.")
    message: str = Field(..., description="Human-readable status or error explanation.")
    metadata: Optional[ScreenshotMetadata] = Field(
        default=None,
        description="Populated only when the image was loaded and verified successfully.",
    )


class CardSlotDetection(BaseModel):
    """Calibrated bounding box and visual confidence for one of the 4 hand card slots."""

    slot_index: int = Field(..., ge=1, le=4)
    pixel_box: Tuple[int, int, int, int]
    normalized_box: Tuple[float, float, float, float]
    slot_present_confidence: float = Field(..., ge=0.0, le=1.0)
    recognized_card: Optional[str] = None
    notes: str = ""


class HudAnalysisResult(BaseModel):
    """Calibrated Clash Royale bottom HUD analysis (card slots + elixir estimation)."""

    original_dimensions: ImageDimensions
    hud_detected: bool
    hud_top_y: Optional[int] = None
    elixir_estimate: Optional[int] = Field(default=None, ge=0, le=10)
    elixir_raw_fill: Optional[float] = Field(default=None, ge=0.0, le=10.0)
    elixir_confidence: float = Field(default=0.0, ge=0.0, le=1.0)
    card_slots: List[CardSlotDetection] = Field(default_factory=list)
    card_identification_supported: bool = False
    limitations: List[str] = Field(default_factory=list)


class BoundingBox(BaseModel):
    """Pixel-space axis-aligned detection box in original screenshot coordinates."""

    x1: int = Field(..., ge=0)
    y1: int = Field(..., ge=0)
    x2: int = Field(..., ge=0)
    y2: int = Field(..., ge=0)


class CardDetection(BaseModel):
    """Single YOLO11s object/card detection output."""

    class_name: str
    class_id: int = Field(..., ge=0)
    confidence: float = Field(..., ge=0.0, le=1.0)
    bbox: BoundingBox


class YoloModelStatusResponse(BaseModel):
    """Availability and metadata summary for the local YOLO11s ONNX model."""

    available: bool
    model: str = "YOLO11s"
    model_path: str
    provider: str
    num_classes: Optional[int] = None
    input_size: Tuple[int, int] = (640, 640)
    message: str


class CardDetectionResponse(BaseModel):
    """Structured response returned by POST /api/vision/detect-cards."""

    success: bool
    model: str = "YOLO11s"
    model_status: str
    image_width: int = Field(..., ge=0)
    image_height: int = Field(..., ge=0)
    preprocess_ms: float = Field(default=0.0, ge=0.0)
    inference_ms: float = Field(default=0.0, ge=0.0)
    postprocess_ms: float = Field(default=0.0, ge=0.0)
    total_ms: float = Field(default=0.0, ge=0.0)
    conf_threshold: float = Field(..., ge=0.0, le=1.0)
    iou_threshold: float = Field(..., ge=0.0, le=1.0)
    detections: List[CardDetection] = Field(default_factory=list)
    message: str = ""
