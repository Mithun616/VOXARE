"""Tests for Milestone 2B Stage 2 automatic battlefield region analysis."""

from pathlib import Path

import numpy as np
import pytest

from backend.models.battlefield import (
    DeploymentRestrictionStatus,
    NormalizedBox,
    RegionSource,
    TowerCondition,
)
from backend.vision.battlefield_analyzer import (
    analyze_battlefield_image,
    analyze_battlefield_screenshot,
    generate_stage2_analysis_previews,
    render_battlefield_analysis,
)
from backend.vision.screenshot_loader import (
    get_image_dimensions,
    load_image,
    resize_image_aspect_ratio,
)


SAMPLE_SCREENSHOTS = [
    "game_screen_01.png",
    "game_screen_02.png",
    "game_screen_03.png",
]


def test_normalized_coordinate_conversion_and_iou() -> None:
    """NormalizedBox should convert accurately between pixel and normalized coordinates."""
    box = NormalizedBox.from_pixel_box((72, 160, 648, 1280), width=720, height=1600)
    assert box.x1 == pytest.approx(0.1, abs=1e-4)
    assert box.y1 == pytest.approx(0.1, abs=1e-4)
    assert box.x2 == pytest.approx(0.9, abs=1e-4)
    assert box.y2 == pytest.approx(0.8, abs=1e-4)

    # Scaling to a different resolution preserves proportional pixel placement.
    scaled_px = box.to_pixel_box(width=360, height=800)
    assert scaled_px == (36, 80, 324, 640)

    identical = NormalizedBox(x1=0.1, y1=0.1, x2=0.9, y2=0.8)
    assert box.iou(identical) == pytest.approx(1.0, abs=1e-4)

    disjoint = NormalizedBox(x1=0.0, y1=0.0, x2=0.05, y2=0.05)
    assert box.iou(disjoint) == 0.0

    with pytest.raises(ValueError):
        NormalizedBox(x1=0.6, y1=0.1, x2=0.4, y2=0.5)


def test_original_vs_resized_image_dimensions() -> None:
    """Analysis must record dimensions from the image passed in, not assume 720x1600."""
    path = Path("assets/screenshots/game_screen_01.png")
    if not path.exists():
        pytest.skip("Sample screenshot game_screen_01.png not present")

    original = load_image(path)
    orig_result = analyze_battlefield_image(original, source_image_path=path)
    assert orig_result.original_dimensions.width == 720
    assert orig_result.original_dimensions.height == 1600

    # Resize to 540x1200 (different resolution) and verify dimensions + normalized consistency.
    resized = resize_image_aspect_ratio(original, target_width=540)
    resized_dims = get_image_dimensions(resized)
    assert (resized_dims.width, resized_dims.height) == (540, 1200)

    resized_result = analyze_battlefield_image(resized)
    assert resized_result.original_dimensions == resized_dims
    assert resized_result.hud_top_y is not None
    assert resized_result.hud_top_norm_y == pytest.approx(orig_result.hud_top_norm_y, abs=0.01)
    assert resized_result.river_region is not None and orig_result.river_region is not None
    assert resized_result.river_region.normalized_box.y1 == pytest.approx(
        orig_result.river_region.normalized_box.y1, abs=0.02
    )


def test_dimension_validation_rejects_tiny_and_grayscale_images() -> None:
    """Analyzer should reject images that are too small or lack color channels."""
    tiny = np.zeros((50, 50, 3), dtype=np.uint8)
    with pytest.raises(ValueError, match="too small"):
        analyze_battlefield_image(tiny)

    grayscale = np.zeros((800, 360), dtype=np.uint8)
    with pytest.raises(ValueError, match="3 channels"):
        analyze_battlefield_image(grayscale)


def test_region_bounds_and_river_bridge_mapping_on_samples() -> None:
    """Automatic river/HUD/battlefield bounds and hybrid bridges/lanes stay valid."""
    for name in SAMPLE_SCREENSHOTS:
        path = Path("assets/screenshots") / name
        if not path.exists():
            pytest.skip(f"Sample screenshot {name} not present")

        result = analyze_battlefield_screenshot(path)
        w = result.original_dimensions.width
        h = result.original_dimensions.height

        # Battlefield and river detected automatically
        assert result.battlefield_region.source in {RegionSource.AUTOMATIC, RegionSource.HYBRID}
        assert result.river_region is not None
        assert result.river_region.source == RegionSource.AUTOMATIC
        assert result.hud_top_y is not None and int(0.75 * h) < result.hud_top_y < h

        # Bridges evaluated against references
        assert result.left_bridge.source == RegionSource.HYBRID
        assert result.right_bridge.source == RegionSource.HYBRID
        assert result.left_bridge.pixel_box[2] < result.right_bridge.pixel_box[0]

        # Lanes partition the battlefield horizontally without gaps
        assert [lane.category for lane in result.lanes] == ["left_lane", "middle", "right_lane"]
        ax1, ay1, ax2, ay2 = result.battlefield_region.pixel_box
        assert 0 <= ax1 < ax2 <= w
        assert 0 <= ay1 < ay2 <= h
        assert result.lanes[0].pixel_box[0] == ax1
        assert result.lanes[0].pixel_box[2] == result.lanes[1].pixel_box[0]
        assert result.lanes[1].pixel_box[2] == result.lanes[2].pixel_box[0]
        assert result.lanes[2].pixel_box[2] == ax2

        # Towers are strictly manual references with uncertain condition, and legality is False
        assert len(result.towers) == 6
        for tower in result.towers:
            assert tower.region.source == RegionSource.MANUAL_REFERENCE
            assert tower.condition == TowerCondition.UNCERTAIN
        assert result.deployment_restrictions.legality_evaluated is False


def test_missing_or_uncertain_regions_handled_gracefully() -> None:
    """A synthetic blank image without river/fences must fall back cleanly and mark uncertain."""
    blank_green = np.full((800, 360, 3), (60, 160, 60), dtype=np.uint8)

    result = analyze_battlefield_image(blank_green)

    assert result.original_dimensions.width == 360
    assert result.original_dimensions.height == 800
    assert result.hud_top_y is None
    assert result.river_region is None
    assert result.battlefield_region.source == RegionSource.MANUAL_REFERENCE
    assert result.battlefield_region.uncertain is True
    assert result.left_bridge.source == RegionSource.MANUAL_REFERENCE
    assert result.left_bridge.uncertain is True
    assert result.left_bridge.occluded is True
    assert result.right_bridge.uncertain is True
    assert result.deployment_restrictions.status == DeploymentRestrictionStatus.UNKNOWN
    assert result.deployment_restrictions.legality_evaluated is False
    assert len(result.warnings) >= 2


def test_annotated_image_generation(tmp_path: Path) -> None:
    """render_battlefield_analysis and generate_stage2_analysis_previews produce valid outputs."""
    path = Path("assets/screenshots/game_screen_02.png")
    if not path.exists():
        pytest.skip("Sample screenshot game_screen_02.png not present")

    original = load_image(path)
    snapshot = original.copy()
    analysis = analyze_battlefield_image(original, source_image_path=path)
    assert analysis.deployment_restrictions.status == DeploymentRestrictionStatus.KNOWN
    assert analysis.deployment_restrictions.legality_evaluated is False

    annotated = render_battlefield_analysis(original, analysis, title="game_screen_02.png")
    assert (original == snapshot).all()
    assert annotated.shape == original.shape
    assert not (annotated == original).all()

    outputs = generate_stage2_analysis_previews(
        screenshots_dir=Path("assets/screenshots"),
        previews_dir=tmp_path,
        filenames=["game_screen_02.png"],
    )
    _, out_path = outputs["game_screen_02.png"]
    assert out_path.exists()
    assert get_image_dimensions(load_image(out_path)) == analysis.original_dimensions
