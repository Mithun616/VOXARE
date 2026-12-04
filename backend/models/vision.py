"""Pydantic models for screenshot metadata, image dimensions, and loading status."""

from enum import Enum
from typing import Optional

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
