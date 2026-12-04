"""Screenshot analysis and coordinate mapping module (Milestone 2)."""

from backend.vision.battlefield_analyzer import (
    analyze_battlefield_image,
    analyze_battlefield_screenshot,
    generate_stage2_analysis_previews,
    render_battlefield_analysis,
    validate_battlefield_image,
)
from backend.vision.hud_analyzer import analyze_hud_image, analyze_hud_screenshot
from backend.vision.screenshot_loader import (
    SUPPORTED_IMAGE_EXTENSIONS,
    ScreenshotLoadError,
    ScreenshotPathError,
    UnreadableImageError,
    UnsupportedImageError,
    get_image_dimensions,
    inspect_screenshot,
    load_image,
    resize_image_aspect_ratio,
    save_or_display_preview,
    validate_image_path,
)

__all__ = [
    "SUPPORTED_IMAGE_EXTENSIONS",
    "ScreenshotLoadError",
    "ScreenshotPathError",
    "UnreadableImageError",
    "UnsupportedImageError",
    "analyze_battlefield_image",
    "analyze_battlefield_screenshot",
    "analyze_hud_image",
    "analyze_hud_screenshot",
    "generate_stage2_analysis_previews",
    "get_image_dimensions",
    "inspect_screenshot",
    "load_image",
    "render_battlefield_analysis",
    "resize_image_aspect_ratio",
    "save_or_display_preview",
    "validate_battlefield_image",
    "validate_image_path",
]
