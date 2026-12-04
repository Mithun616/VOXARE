"""Tests for Milestone 2A screenshot loading, metadata, and validation."""

from pathlib import Path

import pytest
from PIL import Image

from backend.models.vision import ImageDimensions, ImageProcessingStatus
from backend.vision.screenshot_loader import (
    ScreenshotPathError,
    UnreadableImageError,
    UnsupportedImageError,
    get_image_dimensions,
    inspect_screenshot,
    load_image,
    resize_image_aspect_ratio,
    save_or_display_preview,
)


def _create_temp_image(path: Path, width: int = 120, height: int = 240, fmt: str = "PNG") -> Path:
    """Create a valid temporary RGB image on disk for testing."""
    image = Image.new("RGB", (width, height), color=(30, 144, 255))
    image.save(path, format=fmt)
    return path


def test_load_valid_image(tmp_path: Path) -> None:
    """Loading a valid temporary image should return a populated ndarray."""
    image_path = _create_temp_image(tmp_path / "valid_sample.png", width=160, height=320)

    loaded = load_image(image_path)

    assert loaded is not None
    assert loaded.shape == (320, 160, 3)


def test_nonexistent_image_path(tmp_path: Path) -> None:
    """Missing paths should raise FileNotFoundError and return FILE_NOT_FOUND status."""
    missing_path = tmp_path / "does_not_exist.png"

    with pytest.raises(FileNotFoundError):
        load_image(missing_path)

    result = inspect_screenshot(missing_path)
    assert result.status == ImageProcessingStatus.FILE_NOT_FOUND
    assert result.metadata is None


def test_return_correct_dimensions(tmp_path: Path) -> None:
    """get_image_dimensions and inspect_screenshot should report exact width, height, channels."""
    image_path = _create_temp_image(tmp_path / "dimensions_sample.png", width=180, height=400)

    loaded = load_image(image_path)
    dimensions = get_image_dimensions(loaded)

    assert dimensions == ImageDimensions(width=180, height=400, channels=3)

    result = inspect_screenshot(image_path)
    assert result.status == ImageProcessingStatus.SUCCESS
    assert result.metadata is not None
    assert result.metadata.filename == "dimensions_sample.png"
    assert result.metadata.image_format == "PNG"
    assert result.metadata.dimensions == ImageDimensions(width=180, height=400, channels=3)


def test_unreadable_or_corrupted_image(tmp_path: Path) -> None:
    """Corrupted bytes with a valid image extension should raise UnreadableImageError."""
    bad_image_path = tmp_path / "corrupted.png"
    bad_image_path.write_bytes(b"not-actually-an-image-file")

    with pytest.raises(UnreadableImageError):
        load_image(bad_image_path)

    result = inspect_screenshot(bad_image_path)
    assert result.status == ImageProcessingStatus.UNREADABLE_IMAGE
    assert result.metadata is None


def test_invalid_path_and_unsupported_extension(tmp_path: Path) -> None:
    """Blank paths, directories, and unsupported extensions should fail with clear errors."""
    with pytest.raises(ScreenshotPathError):
        load_image("   ")

    with pytest.raises(ScreenshotPathError):
        load_image(tmp_path)

    text_file = tmp_path / "notes.txt"
    text_file.write_text("hello", encoding="utf-8")

    with pytest.raises(UnsupportedImageError):
        load_image(text_file)

    result = inspect_screenshot(text_file)
    assert result.status == ImageProcessingStatus.UNSUPPORTED_IMAGE


def test_resize_preserves_aspect_ratio(tmp_path: Path) -> None:
    """Resizing by target_width should preserve the original aspect ratio."""
    image_path = _create_temp_image(tmp_path / "resize_sample.png", width=200, height=400)
    loaded = load_image(image_path)

    resized = resize_image_aspect_ratio(loaded, target_width=100)
    dims = get_image_dimensions(resized)

    assert dims.width == 100
    assert dims.height == 200
    assert dims.channels == 3


def test_save_diagnostic_preview(tmp_path: Path) -> None:
    """save_or_display_preview should write a scaled diagnostic image to disk."""
    image_path = _create_temp_image(tmp_path / "source.png", width=720, height=1600)
    preview_path = tmp_path / "previews" / "diag.png"
    loaded = load_image(image_path)

    saved = save_or_display_preview(loaded, output_path=preview_path, max_width=360)

    assert saved is not None
    assert saved.exists()
    preview_dims = get_image_dimensions(load_image(saved))
    assert preview_dims.width == 360
    assert preview_dims.height == 800
