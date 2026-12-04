"""Calibrated Clash Royale HUD analysis for elixir bar and 4-card slot bounds.

Uses the automatically detected bottom HUD boundary (hud_top_y) and dark elixir
track border calibration rather than arbitrary hardcoded screen coordinates.
Never fabricates card names when visual card classification is unavailable.
"""

from pathlib import Path
from typing import List, Optional, Tuple, Union

import cv2
import numpy as np

from backend.models.vision import CardSlotDetection, HudAnalysisResult
from backend.vision.battlefield_analyzer import (
    _detect_hud_top_y,
    validate_battlefield_image,
)
from backend.vision.screenshot_loader import load_image

# Relative card-slot grid geometry within the detected bottom HUD (calibrated on 720x1600):
# Leftmost "Next:" card sits at x_rel < 0.18; the 4 active hand cards span ~0.22..0.985.
_HAND_X_START_REL = 0.22
_HAND_X_END_REL = 0.985
_HAND_Y_START_REL = 0.06
_HAND_Y_END_REL = 0.72


def _estimate_calibrated_elixir(
    hud_hsv: np.ndarray,
    width: int,
    hud_height: int,
) -> Tuple[Optional[int], Optional[float], float, Optional[str]]:
    """Estimate elixir (0..10) from the calibrated dark bar track and magenta fill."""
    border_y1 = int(hud_height * 0.75)
    border_y2 = max(border_y1 + 1, int(hud_height * 0.80))
    border_band = hud_hsv[border_y1:border_y2, :]

    dark_rows = (border_band[:, :, 2] < 75).mean(axis=1)
    if len(dark_rows) == 0 or float(dark_rows.max()) < 0.35:
        return None, None, 0.0, "Elixir bar border could not be calibrated reliably."

    best_row = int(np.argmax(dark_rows))
    min_x = int(width * 0.26)
    bar_cols = np.where((np.arange(width) > min_x) & (border_band[best_row, :, 2] < 75))[0]
    if len(bar_cols) < max(20, int(width * 0.30)):
        return None, None, 0.0, "Elixir track horizontal bounds were too narrow or obscured."

    tx1 = int(bar_cols.min())
    tx2 = int(bar_cols.max()) + 1
    track_width = tx2 - tx1

    fill_y1 = int(hud_height * 0.79)
    fill_y2 = max(fill_y1 + 1, int(hud_height * 0.87))
    fill_band = hud_hsv[fill_y1:fill_y2, tx1:tx2]

    pink_mask = (
        (fill_band[:, :, 0] >= 135)
        & (fill_band[:, :, 0] <= 170)
        & (fill_band[:, :, 1] >= 100)
        & (fill_band[:, :, 2] >= 120)
    )
    pink_cols = np.where(pink_mask.mean(axis=0) > 0.35)[0]
    right_pink = tx1 + int(pink_cols.max()) + 1 if len(pink_cols) else tx1

    raw_elixir = round(max(0.0, min(10.0, ((right_pink - tx1) / float(track_width)) * 10.0)), 2)
    estimated = int(max(0, min(10, round(raw_elixir))))

    border_strength = float(dark_rows[best_row])
    confidence = round(min(0.92, max(0.40, border_strength)), 3)
    return estimated, raw_elixir, confidence, None


def _detect_card_slots(
    hud_bgr: np.ndarray,
    hud_top_y: int,
    width: int,
    height: int,
    hud_height: int,
) -> List[CardSlotDetection]:
    """Locate the 4 active card slots relative to the detected HUD dimensions."""
    x_start = int(round(width * _HAND_X_START_REL))
    x_end = int(round(width * _HAND_X_END_REL))
    slot_span = max(4, (x_end - x_start) // 4)

    sy1 = hud_top_y + int(round(hud_height * _HAND_Y_START_REL))
    sy2 = hud_top_y + int(round(hud_height * _HAND_Y_END_REL))
    local_y1 = max(0, sy1 - hud_top_y)
    local_y2 = min(hud_height, sy2 - hud_top_y)

    slots: List[CardSlotDetection] = []
    for idx in range(4):
        sx1 = x_start + idx * slot_span
        sx2 = x_end if idx == 3 else (x_start + (idx + 1) * slot_span)
        patch = hud_bgr[local_y1:local_y2, sx1:sx2]

        # Rich card artwork has noticeably higher grayscale std-dev than flat blue HUD.
        if patch.size == 0:
            conf = 0.0
        else:
            gray = cv2.cvtColor(patch, cv2.COLOR_BGR2GRAY)
            std_dev = float(np.std(gray))
            conf = round(min(0.92, max(0.15, std_dev / 65.0)), 3)

        slots.append(
            CardSlotDetection(
                slot_index=idx + 1,
                pixel_box=(sx1, sy1, sx2, sy2),
                normalized_box=(
                    round(sx1 / width, 4),
                    round(sy1 / height, 4),
                    round(sx2 / width, 4),
                    round(sy2 / height, 4),
                ),
                slot_present_confidence=conf,
                recognized_card=None,
                notes="Calibrated card slot region; card identity requires manual selection or template library.",
            )
        )
    return slots


def analyze_hud_image(image: np.ndarray) -> HudAnalysisResult:
    """Detect bottom HUD bounds, calibrate elixir level, and locate 4 card slots."""
    bgr, dims = validate_battlefield_image(image)
    hud_top_y = _detect_hud_top_y(bgr, dims.height)

    if hud_top_y is None or (dims.height - hud_top_y) < 40:
        return HudAnalysisResult(
            original_dimensions=dims,
            hud_detected=False,
            hud_top_y=None,
            elixir_estimate=None,
            elixir_raw_fill=None,
            elixir_confidence=0.0,
            card_slots=[],
            card_identification_supported=False,
            limitations=[
                "Bottom card/elixir HUD was not detected; screenshot may be cropped or a replay view."
            ],
        )

    hud_bgr = bgr[hud_top_y : dims.height, :]
    hud_hsv = cv2.cvtColor(hud_bgr, cv2.COLOR_BGR2HSV)
    hud_height = dims.height - hud_top_y

    elixir_est, raw_fill, elixir_conf, elixir_note = _estimate_calibrated_elixir(
        hud_hsv, dims.width, hud_height
    )
    slots = _detect_card_slots(hud_bgr, hud_top_y, dims.width, dims.height, hud_height)

    limitations = [
        "Card identity classification is not enabled (no verified card template dataset bundled); slots return calibrated bounds only."
    ]
    if elixir_note:
        limitations.append(elixir_note)

    return HudAnalysisResult(
        original_dimensions=dims,
        hud_detected=True,
        hud_top_y=hud_top_y,
        elixir_estimate=elixir_est,
        elixir_raw_fill=raw_fill,
        elixir_confidence=elixir_conf,
        card_slots=slots,
        card_identification_supported=False,
        limitations=limitations,
    )


def analyze_hud_screenshot(image_path: Union[str, Path]) -> HudAnalysisResult:
    """Load an original screenshot from disk and run calibrated HUD/elixir analysis."""
    image = load_image(image_path)
    return analyze_hud_image(image)
