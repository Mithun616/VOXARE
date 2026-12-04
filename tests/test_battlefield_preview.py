"""Tests for Milestone 2B Stage 1 manual battlefield preview generation."""

from pathlib import Path

import pytest

from backend.vision.battlefield_preview import (
    REFERENCE_HEIGHT,
    REFERENCE_WIDTH,
    generate_battlefield_previews,
    get_proposed_regions_for_screenshot,
    render_annotated_battlefield,
)
from backend.vision.screenshot_loader import get_image_dimensions, load_image


TARGET_SCREENSHOTS = [
    "game_screen_01.png",
    "game_screen_02.png",
    "game_screen_03.png",
]


def test_proposed_regions_have_valid_normalized_bounds() -> None:
    """All manually proposed regions should stay within [0, 1] normalized coordinates."""
    for filename in TARGET_SCREENSHOTS:
        regions = get_proposed_regions_for_screenshot(filename)
        assert len(regions) >= 12
        for region in regions:
            x1, y1, x2, y2 = region.norm_box
            assert 0.0 <= x1 < x2 <= 1.0, f"Invalid X bounds for {region.name}"
            assert 0.0 <= y1 < y2 <= 1.0, f"Invalid Y bounds for {region.name}"

            px1, py1, px2, py2 = region.to_pixel_box(REFERENCE_WIDTH, REFERENCE_HEIGHT)
            assert 0 <= px1 < px2 <= REFERENCE_WIDTH
            assert 0 <= py1 < py2 <= REFERENCE_HEIGHT


def test_per_screenshot_differences_recorded() -> None:
    """Screenshot 01, 02, and 03 should reflect their observed tower/overlay differences."""
    names_01 = {r.name for r in get_proposed_regions_for_screenshot("game_screen_01.png")}
    names_02 = {r.name for r in get_proposed_regions_for_screenshot("game_screen_02.png")}
    names_03 = {r.name for r in get_proposed_regions_for_screenshot("game_screen_03.png")}

    assert "Opp. Left Princess Tower" in names_01
    assert "Red Restricted Deploy Zone" in names_02
    assert "Opp. Left Princess (Destroyed)" in names_03


def test_generate_battlefield_previews_outputs_files(tmp_path: Path) -> None:
    """generate_battlefield_previews should produce diagnostic and annotated previews."""
    screenshots_dir = Path("assets/screenshots")
    if not (screenshots_dir / "game_screen_01.png").exists():
        pytest.skip("Sample screenshots not present in assets/screenshots")

    outputs = generate_battlefield_previews(
        screenshots_dir=screenshots_dir,
        previews_dir=tmp_path,
        filenames=TARGET_SCREENSHOTS,
    )

    assert set(outputs.keys()) == set(TARGET_SCREENSHOTS)
    for name, paths in outputs.items():
        assert paths["diagnostic"].exists(), f"Missing diagnostic preview for {name}"
        assert paths["annotated"].exists(), f"Missing annotated preview for {name}"

        diag_dims = get_image_dimensions(load_image(paths["diagnostic"]))
        ann_dims = get_image_dimensions(load_image(paths["annotated"]))
        assert diag_dims.width == 480
        assert ann_dims.width == REFERENCE_WIDTH
        assert ann_dims.height == REFERENCE_HEIGHT


def test_render_annotated_battlefield_does_not_mutate_input() -> None:
    """render_annotated_battlefield should return a new image without mutating the source."""
    source_path = Path("assets/screenshots/game_screen_01.png")
    if not source_path.exists():
        pytest.skip("Sample screenshot game_screen_01.png not present")

    original = load_image(source_path)
    snapshot = original.copy()
    regions = get_proposed_regions_for_screenshot("game_screen_01.png")

    annotated = render_annotated_battlefield(original, regions, title="game_screen_01.png")

    assert (original == snapshot).all()
    assert annotated.shape == original.shape
    assert not (annotated == original).all()
