"""Automatic battlefield region analysis (Milestone 2B, Stage 2).

Separates:
- Genuinely estimated regions from OpenCV/NumPy image processing (HUD border,
  river water strip, arena stone-pillar/fence boundaries, red overlay hint).
- Hybrid regions evaluated against Stage 1 manual references (bridges and lanes).
- Manual reference-only regions (tower locations and unverified tower states).

Deployment legality rules, card recognition, and elixir detection are NOT
implemented in this module.
"""

from pathlib import Path
from typing import Dict, List, Optional, Tuple, Union

import cv2
import numpy as np

from backend.models.battlefield import (
    BattlefieldAnalysisResult,
    BattlefieldRegion,
    DeploymentRestrictions,
    DeploymentRestrictionStatus,
    NormalizedBox,
    RegionSource,
    TowerCondition,
    TowerState,
)
from backend.models.vision import ImageDimensions
from backend.vision.battlefield_preview import get_proposed_regions_for_screenshot
from backend.vision.screenshot_loader import (
    get_image_dimensions,
    load_image,
    save_or_display_preview,
)

MIN_ANALYSIS_WIDTH = 120
MIN_ANALYSIS_HEIGHT = 200

# Generic tower reference definitions (from Stage 1 720x1600 inspection).
# These are explicitly tagged as MANUAL_REFERENCE and NEVER claimed as automatic.
_TOWER_REFERENCE_SPECS: List[Tuple[str, str, str, str]] = [
    ("opponent_king", "opponent", "king", "Opponent King Tower"),
    ("opponent_left_princess", "opponent", "princess", "Opp. Left Princess Tower"),
    ("opponent_right_princess", "opponent", "princess", "Opp. Right Princess Tower"),
    ("player_left_princess", "player", "princess", "Player Left Princess Tower"),
    ("player_right_princess", "player", "princess", "Player Right Princess Tower"),
    ("player_king", "player", "king", "Player King Tower"),
]


def validate_battlefield_image(image: np.ndarray) -> Tuple[np.ndarray, ImageDimensions]:
    """Validate original image dimensions and return a 3-channel BGR view + dimensions.

    Always reads dimensions from the original image, never from resized previews.
    """
    dimensions = get_image_dimensions(image)

    if dimensions.width < MIN_ANALYSIS_WIDTH or dimensions.height < MIN_ANALYSIS_HEIGHT:
        raise ValueError(
            f"Image dimensions {dimensions.width}x{dimensions.height} are too small for "
            f"battlefield analysis (minimum {MIN_ANALYSIS_WIDTH}x{MIN_ANALYSIS_HEIGHT})."
        )

    if dimensions.channels < 3:
        raise ValueError(
            f"Battlefield color analysis requires at least 3 channels (BGR/BGRA), "
            f"got {dimensions.channels}."
        )

    bgr = image[:, :, :3] if dimensions.channels > 3 else image
    return bgr, dimensions


def _find_longest_true_run(mask: np.ndarray) -> Optional[Tuple[int, int]]:
    """Return (start_idx, end_idx) of the longest contiguous True sequence in a 1D mask."""
    best_len = 0
    best_span: Optional[Tuple[int, int]] = None
    run_start: Optional[int] = None

    for idx, flag in enumerate(mask):
        if flag and run_start is None:
            run_start = idx
        elif not flag and run_start is not None:
            run_len = idx - run_start
            if run_len > best_len:
                best_len = run_len
                best_span = (run_start, idx - 1)
            run_start = None

    if run_start is not None:
        run_len = len(mask) - run_start
        if run_len > best_len:
            best_span = (run_start, len(mask) - 1)

    return best_span


def _find_first_true_run(mask: np.ndarray, min_length: int) -> Optional[Tuple[int, int]]:
    """Return (start_idx, end_idx) of the first contiguous True run of length >= min_length."""
    run_start: Optional[int] = None
    for idx, flag in enumerate(mask):
        if flag and run_start is None:
            run_start = idx
        elif not flag and run_start is not None:
            if idx - run_start >= min_length:
                return (run_start, idx - 1)
            run_start = None
    if run_start is not None and len(mask) - run_start >= min_length:
        return (run_start, len(mask) - 1)
    return None


def _detect_hud_top_y(bgr: np.ndarray, height: int) -> Optional[int]:
    """Automatically estimate the top Y-coordinate of the bottom blue card/elixir HUD."""
    b = bgr[:, :, 0].astype(np.int16)
    r = bgr[:, :, 2].astype(np.int16)

    blue_hud_mask = (b - r > 45) & (b > 110)
    row_blue_frac = blue_hud_mask.mean(axis=1)

    search_start = int(height * 0.65)
    hud_rows = row_blue_frac[search_start:] > 0.55
    # The top border bar above the card portraits is ~1.5-2% of screen height.
    min_bar_rows = max(8, int(height * 0.01))
    span = _find_first_true_run(hud_rows, min_length=min_bar_rows)
    if span is None:
        return None

    return search_start + span[0]


def _detect_river_region(
    bgr: np.ndarray,
    width: int,
    height: int,
    hud_top_y: Optional[int],
) -> Optional[BattlefieldRegion]:
    """Automatically detect the horizontal blue river band across the middle arena."""
    b = bgr[:, :, 0].astype(np.int16)
    g = bgr[:, :, 1].astype(np.int16)
    r = bgr[:, :, 2].astype(np.int16)

    river_mask = (b - r > 35) & (b - g > 5) & (b > 120)
    row_blue_frac = river_mask.mean(axis=1)

    y_start = int(height * 0.25)
    y_end = min(int(height * 0.65), hud_top_y if hud_top_y is not None else height)
    if y_end <= y_start:
        return None

    span = _find_longest_true_run(row_blue_frac[y_start:y_end] > 0.30)
    if span is None:
        return None

    ry1 = y_start + span[0]
    ry2 = y_start + span[1]
    if ry2 - ry1 < 2:
        return None

    col_blue_frac = river_mask[ry1 : ry2 + 1, :].mean(axis=0)
    blue_cols = np.where(col_blue_frac > 0.30)[0]
    if len(blue_cols) == 0:
        return None

    rx1 = int(blue_cols.min())
    rx2 = int(blue_cols.max()) + 1
    if rx2 <= rx1:
        return None

    peak_coverage = float(row_blue_frac[ry1 : ry2 + 1].max())
    confidence = round(min(0.95, max(0.30, peak_coverage)), 3)

    return BattlefieldRegion(
        name="River / Side Boundary",
        category="river",
        source=RegionSource.AUTOMATIC,
        normalized_box=NormalizedBox.from_pixel_box((rx1, ry1, rx2, ry2), width, height),
        pixel_box=(rx1, ry1, rx2, ry2),
        confidence=confidence,
        uncertain=confidence < 0.55,
        notes=f"Detected blue water strip via BGR color segmentation (peak row coverage={peak_coverage:.2f}).",
    )


def _detect_battlefield_region(
    bgr: np.ndarray,
    hsv: np.ndarray,
    width: int,
    height: int,
    hud_top_y: Optional[int],
    river_region: Optional[BattlefieldRegion],
    reference_battlefield: NormalizedBox,
) -> Tuple[BattlefieldRegion, List[str]]:
    """Estimate active battlefield bounds using stone-pillar X edges and fence Y edges."""
    warnings: List[str] = []
    ref_px = reference_battlefield.to_pixel_box(width, height)

    # 1. Horizontal bounds from low-saturation gray stone pillars flanking the river.
    if river_region is not None:
        band_y1 = max(0, river_region.pixel_box[1] - int(height * 0.05))
        band_y2 = min(height, river_region.pixel_box[3] + int(height * 0.03))
    else:
        band_y1 = int(height * 0.39)
        band_y2 = int(height * 0.48)

    stone_mask = (hsv[band_y1:band_y2, :, 1] < 55) & (hsv[band_y1:band_y2, :, 2] > 65)
    col_stone = stone_mask.mean(axis=0)
    left_pillars = np.where(col_stone[: int(width * 0.14)] > 0.35)[0]
    right_pillars = np.where(col_stone[int(width * 0.86) :] > 0.35)[0] + int(width * 0.86)

    x_detected = len(left_pillars) > 0 and len(right_pillars) > 0
    if x_detected:
        ax1 = int(left_pillars.max()) + 1
        ax2 = int(right_pillars.min())
    else:
        ax1, ax2 = ref_px[0], ref_px[2]
        warnings.append(
            "Left/right arena stone pillars were not clearly detected; fell back to reference X bounds."
        )

    # 2. Vertical bounds from brown/wood fence bands above HUD.
    b = bgr[:, :, 0].astype(np.int16)
    g = bgr[:, :, 1].astype(np.int16)
    r = bgr[:, :, 2].astype(np.int16)
    wood_mask = (r > g + 10) & (g > b + 15) & (r > 60) & (r < 175)

    inner_x1 = max(0, ax1 + int(width * 0.02))
    inner_x2 = min(width, ax2 - int(width * 0.02))
    wood_row_frac = wood_mask[:, inner_x1:inner_x2].mean(axis=1)

    top_rows = np.where(
        (np.arange(height) >= int(height * 0.098))
        & (np.arange(height) <= int(height * 0.14))
        & (wood_row_frac > 0.12)
    )[0]

    bot_limit = hud_top_y if hud_top_y is not None else int(height * 0.85)
    bot_search_start = max(int(height * 0.68), river_region.pixel_box[3] if river_region else 0)
    bot_rows = np.where(
        (np.arange(height) >= bot_search_start)
        & (np.arange(height) <= min(int(height * 0.78), bot_limit))
        & (wood_row_frac > 0.12)
    )[0]

    y_detected = len(top_rows) > 0 and len(bot_rows) > 0
    if y_detected:
        ay1 = int(top_rows.min())
        ay2 = int(bot_rows.max()) + 1
    else:
        ay1, ay2 = ref_px[1], ref_px[3]
        warnings.append(
            "Top/bottom arena fences were not clearly detected; fell back to reference Y bounds."
        )

    if ax1 >= ax2 or ay1 >= ay2:
        ax1, ay1, ax2, ay2 = ref_px
        x_detected = False
        y_detected = False
        warnings.append(
            "Invalid automatic battlefield box collapsed; reverted to reference bounds."
        )

    if x_detected and y_detected:
        source = RegionSource.AUTOMATIC
        confidence = 0.78
        uncertain = False
        note = "Estimated from river-bank stone pillars (X) and wooden fence bands (Y)."
    elif x_detected or y_detected:
        source = RegionSource.HYBRID
        confidence = 0.50
        uncertain = True
        note = (
            "Partially detected via image processing; missing axes used manual reference fallback."
        )
    else:
        source = RegionSource.MANUAL_REFERENCE
        confidence = 0.0
        uncertain = True
        note = "Automatic edge cues unavailable; using manual reference battlefield bounds."

    region = BattlefieldRegion(
        name="Battlefield (Active Area)",
        category="battlefield",
        source=source,
        normalized_box=NormalizedBox.from_pixel_box((ax1, ay1, ax2, ay2), width, height),
        pixel_box=(ax1, ay1, ax2, ay2),
        confidence=confidence,
        uncertain=uncertain,
        notes=note,
    )
    return region, warnings


def _evaluate_bridge(
    name: str,
    side: str,
    ref_norm_box: NormalizedBox,
    river_mask: Optional[np.ndarray],
    river_region: Optional[BattlefieldRegion],
    arena_px: Tuple[int, int, int, int],
    width: int,
    height: int,
) -> BattlefieldRegion:
    """Evaluate left or right bridge by finding non-blue gaps in the river near reference."""
    ref_px = ref_norm_box.to_pixel_box(width, height)
    ax1, _, ax2, _ = arena_px
    arena_w = max(1, ax2 - ax1)

    if river_mask is None or river_region is None:
        return BattlefieldRegion(
            name=name,
            category="bridge",
            source=RegionSource.MANUAL_REFERENCE,
            normalized_box=ref_norm_box,
            pixel_box=ref_px,
            confidence=0.0,
            uncertain=True,
            occluded=True,
            notes="River strip was not detected; using manual reference bridge region.",
        )

    ry1 = river_region.pixel_box[1]
    ry2 = river_region.pixel_box[3]
    margin_x = max(5, int(arena_w * 0.02))
    search_x1 = min(ax2 - 1, ax1 + margin_x)
    search_x2 = max(search_x1 + 1, ax2 - margin_x)

    col_blue = river_mask[ry1:ry2, search_x1:search_x2].mean(axis=0)
    non_blue = col_blue < 0.35

    # Extract all contiguous non-blue gaps wide enough to be a bridge (>= 3% of arena width).
    min_gap_w = max(10, int(arena_w * 0.03))
    gaps: List[Tuple[int, int]] = []
    start: Optional[int] = None
    for idx, flag in enumerate(non_blue):
        if flag and start is None:
            start = idx
        elif not flag and start is not None:
            if idx - start >= min_gap_w:
                gaps.append((search_x1 + start, search_x1 + idx))
            start = None
    if start is not None and len(non_blue) - start >= min_gap_w:
        gaps.append((search_x1 + start, search_x1 + len(non_blue)))

    arena_mid_x = (ax1 + ax2) / 2.0
    side_gaps = [
        g
        for g in gaps
        if (
            (g[0] + g[1]) / 2.0 < arena_mid_x
            if side == "left"
            else (g[0] + g[1]) / 2.0 >= arena_mid_x
        )
    ]

    if not side_gaps:
        return BattlefieldRegion(
            name=name,
            category="bridge",
            source=RegionSource.MANUAL_REFERENCE,
            normalized_box=ref_norm_box,
            pixel_box=ref_px,
            confidence=0.0,
            uncertain=True,
            occluded=True,
            notes="No clear non-blue bridge gap found in river; using manual reference.",
        )

    # Pick the candidate gap closest to the manual reference bridge X-center.
    ref_cx = (ref_px[0] + ref_px[2]) / 2.0
    best_gap = min(side_gaps, key=lambda g: abs(((g[0] + g[1]) / 2.0) - ref_cx))

    # Combine detected bridge X-span with reference vertical bridge height around river.
    by1 = min(ref_px[1], ry1)
    by2 = max(ref_px[3], ry2)
    detected_box = NormalizedBox.from_pixel_box((best_gap[0], by1, best_gap[1], by2), width, height)
    iou_with_ref = detected_box.iou(ref_norm_box)

    if iou_with_ref < 0.25:
        return BattlefieldRegion(
            name=name,
            category="bridge",
            source=RegionSource.MANUAL_REFERENCE,
            normalized_box=ref_norm_box,
            pixel_box=ref_px,
            confidence=iou_with_ref,
            uncertain=True,
            occluded=True,
            notes=(
                f"Detected river gap {best_gap} had low overlap (IoU={iou_with_ref:.2f}) "
                "with manual bridge reference; kept reference bounds."
            ),
        )

    return BattlefieldRegion(
        name=name,
        category="bridge",
        source=RegionSource.HYBRID,
        normalized_box=detected_box,
        pixel_box=(best_gap[0], by1, best_gap[1], by2),
        confidence=round(min(0.95, max(0.45, iou_with_ref)), 3),
        uncertain=iou_with_ref < 0.60,
        occluded=False,
        notes=(
            f"Bridge X-span {best_gap} detected as river gap and verified against "
            f"manual reference (IoU={iou_with_ref:.2f})."
        ),
    )


def _divide_battlefield_lanes(
    battlefield: BattlefieldRegion,
    left_bridge: BattlefieldRegion,
    right_bridge: BattlefieldRegion,
    width: int,
    height: int,
) -> List[BattlefieldRegion]:
    """Divide the estimated battlefield into left_lane, middle, and right_lane."""
    ax1, ay1, ax2, ay2 = battlefield.pixel_box
    arena_w = max(3, ax2 - ax1)

    lb_cx = (left_bridge.pixel_box[0] + left_bridge.pixel_box[2]) / 2.0
    rb_cx = (right_bridge.pixel_box[0] + right_bridge.pixel_box[2]) / 2.0

    # Derive split lines symmetrically around the bridge corridors, falling back to thirds.
    split_left = int(round(lb_cx + 0.14 * arena_w))
    split_right = int(round(rb_cx - 0.14 * arena_w))

    if not (ax1 + 10 < split_left < split_right - 10 < ax2 - 10):
        split_left = ax1 + arena_w // 3
        split_right = ax1 + (2 * arena_w) // 3
        lane_source = RegionSource.MANUAL_REFERENCE
        lane_uncertain = True
        lane_note = "Fell back to proportional arena thirds."
    else:
        lane_source = (
            RegionSource.HYBRID
            if battlefield.source != RegionSource.MANUAL_REFERENCE
            else RegionSource.MANUAL_REFERENCE
        )
        lane_uncertain = battlefield.uncertain or left_bridge.uncertain or right_bridge.uncertain
        lane_note = "Derived from estimated battlefield bounds and evaluated bridge centers."

    specs = [
        ("Left Lane", "left_lane", (ax1, ay1, split_left, ay2)),
        ("Middle", "middle", (split_left, ay1, split_right, ay2)),
        ("Right Lane", "right_lane", (split_right, ay1, ax2, ay2)),
    ]

    lanes: List[BattlefieldRegion] = []
    for name, category, box in specs:
        lanes.append(
            BattlefieldRegion(
                name=name,
                category=category,
                source=lane_source,
                normalized_box=NormalizedBox.from_pixel_box(box, width, height),
                pixel_box=box,
                confidence=battlefield.confidence,
                uncertain=lane_uncertain,
                notes=lane_note,
            )
        )
    return lanes


def _build_tower_references(
    ref_map: Dict[str, NormalizedBox],
    width: int,
    height: int,
) -> List[TowerState]:
    """Create TowerState entries strictly from Stage 1 manual reference annotations."""
    towers: List[TowerState] = []
    for tower_id, side, role, ref_name in _TOWER_REFERENCE_SPECS:
        norm_box = ref_map[ref_name]
        pixel_box = norm_box.to_pixel_box(width, height)
        region = BattlefieldRegion(
            name=ref_name,
            category="tower",
            source=RegionSource.MANUAL_REFERENCE,
            normalized_box=norm_box,
            pixel_box=pixel_box,
            confidence=None,
            uncertain=True,
            notes="Manual reference tower location; automatic tower state detection not implemented.",
        )
        towers.append(
            TowerState(
                tower_id=tower_id,
                side=side,
                role=role,
                condition=TowerCondition.UNCERTAIN,
                region=region,
            )
        )
    return towers


def _detect_deployment_overlay(
    bgr: np.ndarray,
    battlefield: BattlefieldRegion,
    river_region: Optional[BattlefieldRegion],
    width: int,
    height: int,
) -> DeploymentRestrictions:
    """Check whether a strong red deployment restriction tint appears in the upper arena.

    Note: This only checks for a visual red overlay cue; actual deployment legality
    rules are NOT implemented and ``legality_evaluated`` is always False.
    """
    ax1, ay1, ax2, _ = battlefield.pixel_box
    upper_y2 = river_region.pixel_box[1] if river_region is not None else int(height * 0.44)

    if upper_y2 <= ay1 + 20 or ax2 <= ax1 + 20:
        return DeploymentRestrictions(status=DeploymentRestrictionStatus.UNKNOWN)

    b = bgr[ay1:upper_y2, ax1:ax2, 0].astype(np.int16)
    g = bgr[ay1:upper_y2, ax1:ax2, 1].astype(np.int16)
    r = bgr[ay1:upper_y2, ax1:ax2, 2].astype(np.int16)

    red_tint = (r - b > 40) & (r > g + 20)
    row_red_frac = red_tint.mean(axis=1)
    span = _find_longest_true_run(row_red_frac > 0.55)

    if span is None or (span[1] - span[0] + 1) < max(20, int(height * 0.10)):
        return DeploymentRestrictions(
            status=DeploymentRestrictionStatus.UNKNOWN,
            restricted_zone=None,
            legality_evaluated=False,
            notes="No large red restriction overlay detected; deployment legality not evaluated.",
        )

    zy1 = ay1 + span[0]
    zy2 = ay1 + span[1] + 1
    zone_box = (ax1, zy1, ax2, zy2)
    peak_red = float(row_red_frac[span[0] : span[1] + 1].max())
    restricted_region = BattlefieldRegion(
        name="Red Restricted Overlay (Observed)",
        category="deployment_overlay",
        source=RegionSource.AUTOMATIC,
        normalized_box=NormalizedBox.from_pixel_box(zone_box, width, height),
        pixel_box=zone_box,
        confidence=round(min(0.90, peak_red), 3),
        uncertain=True,
        notes="Visual red tint detected on opponent side; exact legality rules not yet implemented.",
    )
    return DeploymentRestrictions(
        status=DeploymentRestrictionStatus.KNOWN,
        restricted_zone=restricted_region,
        legality_evaluated=False,
        notes="Visible red restriction overlay detected; full deployment legality rules not implemented.",
    )


def _get_reference_box_map() -> Dict[str, NormalizedBox]:
    """Load generic Stage 1 normalized reference boxes keyed by region name."""
    # Use game_screen_01.png's standard intact layout as the generic reference set
    # so analysis never branches on a screenshot's filename.
    regions = get_proposed_regions_for_screenshot("game_screen_01.png")
    ref_map: Dict[str, NormalizedBox] = {}
    for reg in regions:
        name = "Opp. Right Princess Tower" if "Opp. Right Princess" in reg.name else reg.name
        x1, y1, x2, y2 = reg.norm_box
        ref_map[name] = NormalizedBox(x1=x1, y1=y1, x2=x2, y2=y2)
    return ref_map


def analyze_battlefield_image(
    image: np.ndarray,
    source_image_path: Optional[Union[str, Path]] = None,
) -> BattlefieldAnalysisResult:
    """Analyze an already-loaded original screenshot image for battlefield regions."""
    bgr, dimensions = validate_battlefield_image(image)
    hsv = cv2.cvtColor(bgr, cv2.COLOR_BGR2HSV)
    width, height = dimensions.width, dimensions.height

    ref_map = _get_reference_box_map()

    # 1. Automatic HUD and river detection
    hud_top_y = _detect_hud_top_y(bgr, height)
    hud_top_norm_y = round(hud_top_y / height, 4) if hud_top_y is not None else None

    river_region = _detect_river_region(bgr, width, height, hud_top_y)

    # 2. Automatic / hybrid battlefield boundary estimation
    battlefield_region, warnings = _detect_battlefield_region(
        bgr=bgr,
        hsv=hsv,
        width=width,
        height=height,
        hud_top_y=hud_top_y,
        river_region=river_region,
        reference_battlefield=ref_map["Battlefield (Active Tile Area)"],
    )
    if river_region is None:
        warnings.append("River strip was not detected automatically.")

    # 3. Hybrid bridge evaluation using river gaps + Stage 1 manual references
    b_arr = bgr[:, :, 0].astype(np.int16)
    g_arr = bgr[:, :, 1].astype(np.int16)
    r_arr = bgr[:, :, 2].astype(np.int16)
    river_mask = (b_arr - r_arr > 35) & (b_arr - g_arr > 5) & (b_arr > 120)

    left_bridge = _evaluate_bridge(
        name="Left Bridge",
        side="left",
        ref_norm_box=ref_map["Left Bridge"],
        river_mask=river_mask if river_region is not None else None,
        river_region=river_region,
        arena_px=battlefield_region.pixel_box,
        width=width,
        height=height,
    )
    right_bridge = _evaluate_bridge(
        name="Right Bridge",
        side="right",
        ref_norm_box=ref_map["Right Bridge"],
        river_mask=river_mask if river_region is not None else None,
        river_region=river_region,
        arena_px=battlefield_region.pixel_box,
        width=width,
        height=height,
    )

    # 4. Lane division (left lane, middle, right lane)
    lanes = _divide_battlefield_lanes(
        battlefield=battlefield_region,
        left_bridge=left_bridge,
        right_bridge=right_bridge,
        width=width,
        height=height,
    )

    # 5. Tower reference regions (manual reference only)
    towers = _build_tower_references(ref_map, width, height)

    # 6. Dynamic deployment restriction overlay check
    deployment_restrictions = _detect_deployment_overlay(
        bgr=bgr,
        battlefield=battlefield_region,
        river_region=river_region,
        width=width,
        height=height,
    )

    return BattlefieldAnalysisResult(
        source_image_path=str(source_image_path) if source_image_path is not None else None,
        original_dimensions=dimensions,
        hud_top_y=hud_top_y,
        hud_top_norm_y=hud_top_norm_y,
        battlefield_region=battlefield_region,
        river_region=river_region,
        left_bridge=left_bridge,
        right_bridge=right_bridge,
        lanes=lanes,
        towers=towers,
        deployment_restrictions=deployment_restrictions,
        warnings=warnings,
    )


def analyze_battlefield_screenshot(image_path: Union[str, Path]) -> BattlefieldAnalysisResult:
    """Load an original screenshot from disk and run battlefield region analysis."""
    image = load_image(image_path)
    return analyze_battlefield_image(image, source_image_path=Path(image_path).resolve())


def _draw_dashed_box(
    canvas: np.ndarray,
    box: Tuple[int, int, int, int],
    color: Tuple[int, int, int],
    thickness: int = 2,
    dash_length: int = 10,
) -> None:
    x1, y1, x2, y2 = box
    edges = [((x1, y1), (x2, y1)), ((x2, y1), (x2, y2)), ((x2, y2), (x1, y2)), ((x1, y2), (x1, y1))]
    for start, end in edges:
        dx = end[0] - start[0]
        dy = end[1] - start[1]
        length = int(np.hypot(dx, dy))
        if length == 0:
            continue
        for pos in range(0, length, dash_length * 2):
            t1 = pos / length
            t2 = min(1.0, (pos + dash_length) / length)
            p1 = (int(round(start[0] + dx * t1)), int(round(start[1] + dy * t1)))
            p2 = (int(round(start[0] + dx * t2)), int(round(start[1] + dy * t2)))
            cv2.line(canvas, p1, p2, color, thickness)


def _draw_tag(
    canvas: np.ndarray,
    text: str,
    anchor: Tuple[int, int],
    color: Tuple[int, int, int],
) -> None:
    font = cv2.FONT_HERSHEY_SIMPLEX
    scale = 0.42
    thickness = 1
    (tw, th), baseline = cv2.getTextSize(text, font, scale, thickness)
    x = max(2, min(anchor[0], canvas.shape[1] - tw - 8))
    y = max(th + 6, min(anchor[1], canvas.shape[0] - baseline - 4))
    cv2.rectangle(canvas, (x - 2, y - th - 4), (x + tw + 4, y + baseline + 2), (18, 18, 18), -1)
    cv2.putText(canvas, text, (x + 1, y - 1), font, scale, color, thickness, cv2.LINE_AA)


def render_battlefield_analysis(
    image: np.ndarray,
    analysis: BattlefieldAnalysisResult,
    title: Optional[str] = None,
) -> np.ndarray:
    """Render automatic, hybrid, and reference regions onto a copy of the original image."""
    bgr, dims = validate_battlefield_image(image)
    canvas = bgr.copy()

    # Subtle lane fills (left lane = green, middle = purple, right lane = light blue)
    lane_colors = {
        "left_lane": (60, 220, 60),
        "middle": (220, 140, 220),
        "right_lane": (255, 190, 40),
    }
    overlay = canvas.copy()
    for lane in analysis.lanes:
        x1, y1, x2, y2 = lane.pixel_box
        cv2.rectangle(
            overlay, (x1, y1), (x2, y2), lane_colors.get(lane.category, (200, 200, 200)), -1
        )
    canvas = cv2.addWeighted(overlay, 0.12, canvas, 0.88, 0.0)

    # Draw lane dividers and labels
    for lane in analysis.lanes:
        color = lane_colors.get(lane.category, (200, 200, 200))
        x1, y1, x2, y2 = lane.pixel_box
        if lane.uncertain:
            _draw_dashed_box(canvas, (x1, y1, x2, y2), color, thickness=1)
        else:
            cv2.rectangle(canvas, (x1, y1), (x2, y2), color, 1)
        _draw_tag(canvas, f"{lane.name} [{lane.source.value.upper()}]", (x1 + 6, y1 + 22), color)

    # Battlefield outer frame
    bf = analysis.battlefield_region
    bf_color = (0, 255, 255)
    if bf.uncertain:
        _draw_dashed_box(canvas, bf.pixel_box, bf_color, thickness=2)
    else:
        cv2.rectangle(canvas, bf.pixel_box[:2], bf.pixel_box[2:], bf_color, 2)
    _draw_tag(
        canvas,
        f"Battlefield [{bf.source.value.upper()} conf={bf.confidence}]",
        (bf.pixel_box[0], bf.pixel_box[1] - 6),
        bf_color,
    )

    # River region
    if analysis.river_region is not None:
        rv = analysis.river_region
        rv_color = (255, 255, 0)
        cv2.rectangle(canvas, rv.pixel_box[:2], rv.pixel_box[2:], rv_color, 2)
        _draw_tag(
            canvas,
            f"River [AUTO conf={rv.confidence}]",
            (dims.width // 2 - 80, rv.pixel_box[1] - 6),
            rv_color,
        )

    # Bridges
    for bridge in (analysis.left_bridge, analysis.right_bridge):
        br_color = (0, 165, 255)
        if bridge.uncertain:
            _draw_dashed_box(canvas, bridge.pixel_box, br_color, thickness=2)
        else:
            cv2.rectangle(canvas, bridge.pixel_box[:2], bridge.pixel_box[2:], br_color, 2)
        _draw_tag(
            canvas,
            f"{bridge.name} [{bridge.source.value.upper()}]",
            (bridge.pixel_box[0] - 20, bridge.pixel_box[1] - 6),
            br_color,
        )

    # Towers (always dashed/marked as MANUAL_REFERENCE)
    for tower in analysis.towers:
        reg = tower.region
        t_color = (60, 60, 255) if tower.side == "opponent" else (255, 110, 40)
        _draw_dashed_box(canvas, reg.pixel_box, t_color, thickness=2)
        _draw_tag(
            canvas,
            f"{reg.name} [REF]",
            (reg.pixel_box[0] - 12, reg.pixel_box[1] - 4),
            t_color,
        )

    # Optional red restriction overlay
    if analysis.deployment_restrictions.restricted_zone is not None:
        rz = analysis.deployment_restrictions.restricted_zone
        _draw_dashed_box(canvas, rz.pixel_box, (180, 50, 255), thickness=2)
        _draw_tag(
            canvas,
            "Red Overlay [AUTO - legality N/A]",
            (dims.width // 2 - 110, rz.pixel_box[3] - 6),
            (180, 50, 255),
        )

    # HUD top border line
    if analysis.hud_top_y is not None:
        cv2.line(
            canvas, (0, analysis.hud_top_y), (dims.width, analysis.hud_top_y), (220, 220, 220), 2
        )
        _draw_tag(
            canvas,
            f"HUD Top y={analysis.hud_top_y} [AUTO]",
            (14, analysis.hud_top_y - 6),
            (220, 220, 220),
        )

    header = title or (
        Path(analysis.source_image_path).name
        if analysis.source_image_path
        else "Battlefield Analysis"
    )
    cv2.rectangle(canvas, (0, 0), (dims.width, 32), (15, 15, 15), -1)
    cv2.putText(
        canvas,
        f"{header} | Stage 2: AUTO/HYBRID + REF (dashed=uncertain/ref)",
        (10, 21),
        cv2.FONT_HERSHEY_SIMPLEX,
        0.46,
        (255, 255, 255),
        1,
        cv2.LINE_AA,
    )
    return canvas


def generate_stage2_analysis_previews(
    screenshots_dir: Path = Path("assets/screenshots"),
    previews_dir: Path = Path("assets/previews"),
    filenames: Optional[List[str]] = None,
) -> Dict[str, Tuple[BattlefieldAnalysisResult, Path]]:
    """Run Stage 2 battlefield analysis and save annotated previews for target screenshots."""
    target_files = filenames or [
        "game_screen_01.png",
        "game_screen_02.png",
        "game_screen_03.png",
    ]
    previews_dir.mkdir(parents=True, exist_ok=True)
    outputs: Dict[str, Tuple[BattlefieldAnalysisResult, Path]] = {}

    for name in target_files:
        source_path = screenshots_dir / name
        image = load_image(source_path)
        analysis = analyze_battlefield_image(image, source_image_path=source_path.resolve())
        annotated = render_battlefield_analysis(image, analysis, title=name)
        preview_path = save_or_display_preview(
            annotated,
            output_path=previews_dir / f"stage2_analyzed_{name}",
            max_width=None,
        )
        assert preview_path is not None
        outputs[name] = (analysis, preview_path)

    return outputs
