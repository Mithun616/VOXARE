"""Screenshot loading, validation, and diagnostic preview utilities.

Milestone 2A scope:
- Load screenshot images safely with OpenCV.
- Validate file paths, extensions, and readability.
- Extract width, height, and channel metadata.
- Resize images while preserving aspect ratio.
- Save or display diagnostic preview images.
"""

from pathlib import Path
from typing import Optional, Union

import cv2
import numpy as np
from PIL import Image, UnidentifiedImageError

from backend.models.vision import (
    ImageDimensions,
    ImageProcessingStatus,
    ScreenshotLoadResult,
    ScreenshotMetadata,
)


SUPPORTED_IMAGE_EXTENSIONS: frozenset[str] = frozenset(
    {".png", ".jpg", ".jpeg", ".bmp", ".webp"}
)


class ScreenshotLoadError(Exception):
    """Base exception raised when a screenshot cannot be loaded or validated."""


class ScreenshotPathError(ScreenshotLoadError, ValueError):
    """Raised when the provided screenshot path is empty or not a regular file."""


class UnsupportedImageError(ScreenshotLoadError, ValueError):
    """Raised when the file extension or format is not supported."""


class UnreadableImageError(ScreenshotLoadError, ValueError):
    """Raised when OpenCV returns None or an empty image buffer."""


def validate_image_path(image_path: Union[str, Path]) -> Path:
    """Validate that a screenshot path exists, points to a file, and is supported.

    Args:
        image_path: Path to a screenshot file.

    Returns:
        Resolved Path object pointing to the verified file.

    Raises:
        ScreenshotPathError: If the path string is blank or points to a directory.
        FileNotFoundError: If no file exists at the given path.
        UnsupportedImageError: If the file extension is not in SUPPORTED_IMAGE_EXTENSIONS.
    """
    if isinstance(image_path, str) and not image_path.strip():
        raise ScreenshotPathError("Screenshot path cannot be empty.")

    path = Path(image_path)

    if not path.exists():
        raise FileNotFoundError(f"Screenshot file not found: {path}")

    if not path.is_file():
        raise ScreenshotPathError(f"Screenshot path is not a file: {path}")

    extension = path.suffix.lower()
    if extension not in SUPPORTED_IMAGE_EXTENSIONS:
        supported_list = ", ".join(sorted(SUPPORTED_IMAGE_EXTENSIONS))
        raise UnsupportedImageError(
            f"Unsupported image file extension '{extension or '<none>'}' for '{path.name}'. "
            f"Supported extensions: {supported_list}."
        )

    return path.resolve()


def _detect_image_format(path: Path) -> Optional[str]:
    """Inspect the actual binary image format using Pillow (e.g., PNG, JPEG)."""
    try:
        with Image.open(path) as pil_image:
            return pil_image.format
    except (UnidentifiedImageError, OSError):
        return None


def load_image(
    image_path: Union[str, Path],
    flags: int = cv2.IMREAD_UNCHANGED,
) -> np.ndarray:
    """Load an image from disk with OpenCV and verify it was decoded properly.

    Args:
        image_path: Path to the screenshot image.
        flags: OpenCV imread flag (defaults to cv2.IMREAD_UNCHANGED to preserve channels).

    Returns:
        Loaded OpenCV image as a NumPy ndarray.

    Raises:
        ScreenshotPathError: If the path is invalid or not a file.
        FileNotFoundError: If the file does not exist.
        UnsupportedImageError: If the extension is not supported.
        UnreadableImageError: If OpenCV fails to decode the image.
    """
    resolved_path = validate_image_path(image_path)
    image = cv2.imread(str(resolved_path), flags)

    if image is None or image.size == 0:
        raise UnreadableImageError(
            f"Unable to decode image file '{resolved_path}'. "
            "The file may be corrupted, empty, or not a valid image."
        )

    return image


def get_image_dimensions(image: np.ndarray) -> ImageDimensions:
    """Return width, height, and channel count for a loaded OpenCV image.

    Args:
        image: Non-empty NumPy image array returned by OpenCV.

    Returns:
        ImageDimensions containing width, height, and channels.

    Raises:
        UnreadableImageError: If image is None, empty, or has unexpected array dimensions.
    """
    if image is None or not isinstance(image, np.ndarray) or image.size == 0:
        raise UnreadableImageError("Cannot read dimensions from an empty or invalid image.")

    if image.ndim == 2:
        height, width = image.shape
        channels = 1
    elif image.ndim == 3:
        height, width, channels = image.shape
    else:
        raise UnreadableImageError(
            f"Unexpected image array rank {image.ndim}; expected 2D or 3D image."
        )

    return ImageDimensions(width=int(width), height=int(height), channels=int(channels))


def resize_image_aspect_ratio(
    image: np.ndarray,
    target_width: Optional[int] = None,
    target_height: Optional[int] = None,
) -> np.ndarray:
    """Resize an image while preserving its original aspect ratio.

    If only target_width or target_height is provided, the other dimension is scaled
    proportionally. If both are provided, the image is scaled to fit within those bounds.

    Args:
        image: Source OpenCV image array.
        target_width: Desired width in pixels (or max width if target_height is also set).
        target_height: Desired height in pixels (or max height if target_width is also set).

    Returns:
        Resized OpenCV image array.

    Raises:
        UnreadableImageError: If the source image is empty or invalid.
        ValueError: If target dimensions are missing or non-positive.
    """
    dimensions = get_image_dimensions(image)

    if target_width is None and target_height is None:
        raise ValueError("Specify at least one of target_width or target_height.")

    if target_width is not None and target_width <= 0:
        raise ValueError(f"target_width must be positive, got {target_width}.")

    if target_height is not None and target_height <= 0:
        raise ValueError(f"target_height must be positive, got {target_height}.")

    if target_width is not None and target_height is not None:
        scale = min(target_width / dimensions.width, target_height / dimensions.height)
    elif target_width is not None:
        scale = target_width / dimensions.width
    else:
        # target_height is guaranteed not None here
        scale = target_height / dimensions.height  # type: ignore[operator]

    new_width = max(1, int(round(dimensions.width * scale)))
    new_height = max(1, int(round(dimensions.height * scale)))

    interpolation = cv2.INTER_AREA if scale < 1.0 else cv2.INTER_LINEAR
    return cv2.resize(image, (new_width, new_height), interpolation=interpolation)


def save_or_display_preview(
    image: np.ndarray,
    output_path: Optional[Union[str, Path]] = None,
    max_width: Optional[int] = 480,
    show_window: bool = False,
    window_name: str = "VOXARE Screenshot Preview",
    wait_ms: int = 0,
) -> Optional[Path]:
    """Save and/or display a diagnostic preview of a loaded screenshot.

    Args:
        image: Loaded OpenCV image array.
        output_path: Optional file path where the preview image will be saved.
        max_width: Optional max preview width (preserves aspect ratio). Set None to keep size.
        show_window: When True, opens an OpenCV GUI window to display the preview.
        window_name: Title for the OpenCV preview window.
        wait_ms: Milliseconds to wait in cv2.waitKey when show_window is True (0 waits for key).

    Returns:
        Resolved output Path if saved to disk, otherwise None.

    Raises:
        ValueError: If neither output_path nor show_window is enabled, or image write fails.
    """
    dimensions = get_image_dimensions(image)

    if output_path is None and not show_window:
        raise ValueError("Provide output_path and/or set show_window=True to create a preview.")

    preview = image
    if max_width is not None and dimensions.width > max_width:
        preview = resize_image_aspect_ratio(image, target_width=max_width)

    saved_path: Optional[Path] = None
    if output_path is not None:
        target = Path(output_path)
        target.parent.mkdir(parents=True, exist_ok=True)
        wrote_ok = cv2.imwrite(str(target), preview)
        if not wrote_ok:
            raise ValueError(f"Failed to write diagnostic preview image to: {target}")
        saved_path = target.resolve()

    if show_window:
        cv2.imshow(window_name, preview)
        cv2.waitKey(wait_ms)
        cv2.destroyWindow(window_name)

    return saved_path


def inspect_screenshot(image_path: Union[str, Path]) -> ScreenshotLoadResult:
    """Safely inspect a screenshot path and return structured status and metadata.

    This helper never raises on missing or corrupted images; instead it returns a
    ScreenshotLoadResult describing the exact status and reason.
    """
    try:
        resolved_path = validate_image_path(image_path)
        image = load_image(resolved_path)
        dimensions = get_image_dimensions(image)
        actual_format = _detect_image_format(resolved_path)
    except FileNotFoundError as exc:
        return ScreenshotLoadResult(
            status=ImageProcessingStatus.FILE_NOT_FOUND,
            message=str(exc),
        )
    except UnsupportedImageError as exc:
        return ScreenshotLoadResult(
            status=ImageProcessingStatus.UNSUPPORTED_IMAGE,
            message=str(exc),
        )
    except ScreenshotPathError as exc:
        return ScreenshotLoadResult(
            status=ImageProcessingStatus.INVALID_PATH,
            message=str(exc),
        )
    except UnreadableImageError as exc:
        return ScreenshotLoadResult(
            status=ImageProcessingStatus.UNREADABLE_IMAGE,
            message=str(exc),
        )

    metadata = ScreenshotMetadata(
        file_path=str(resolved_path),
        filename=resolved_path.name,
        file_size_bytes=resolved_path.stat().st_size,
        image_format=actual_format,
        dimensions=dimensions,
    )
    return ScreenshotLoadResult(
        status=ImageProcessingStatus.SUCCESS,
        message=f"Loaded '{resolved_path.name}' successfully.",
        metadata=metadata,
    )
