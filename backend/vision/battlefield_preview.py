"""Manual battlefield visual inspection and preview annotation helpers (Milestone 2B, Stage 1).

IMPORTANT:
- All coordinates in this module are MANUALLY PROPOSED reference regions based on
  visual inspection of 720x1600 screenshots (not automatic computer-vision detections).
- Region bounds marked ``uncertain=True`` indicate visual occlusion, destroyed towers,
  or HUD/tile boundary ambiguity requiring manual confirmation.
"""

from dataclasses import dataclass
from pathlib import Path
from typing import Dict, List, Optional, Tuple

import cv2
import numpy as np

from backend.vision.screenshot_loader import (
    get_image_dimensions,
    load_image,
    save_or_display_preview,
)


ColorBGR = Tuple[int, int, int]


@dataclass(frozen=True)
class ProposedRegion:
    """A manually proposed rectangular region in normalized [0, 1] image coordinates."""

    name: str
    category: str
    # Normalized coordinates: (x1, y1, x2, y2) relative to image width & height.
    norm_box: Tuple[float, float, float, float]
    color_bgr: ColorBGR
    uncertain: bool = False
    note: str = ""

    def to_pixel_box(self, width: int, height: int) -> Tuple[int, int, int, int]:
        """Convert normalized bounds into integer pixel coordinates (x1, y1, x2, y2)."""
        nx1, ny1, nx2, ny2 = self.norm_box
        return (
            int(round(nx1 * width)),
            int(round(ny1 * height)),
            int(round(nx2 * width)),
            int(round(ny2 * height)),
        )


# Coordinate convention used across all 720x1600 (9:20) screenshots:
# - Origin (0, 0) is the top-left corner of the image.
# - Normalized x = pixel_x / 720.0, Normalized y = pixel_y / 1600.0.
REFERENCE_WIDTH = 720
REFERENCE_HEIGHT = 1600


def _norm(x1: int, y1: int, x2: int, y2: int) -> Tuple[float, float, float, float]:
    """Convert 720x1600 reference pixels into normalized (x1, y1, x2, y2) bounds."""
    return (
        round(x1 / REFERENCE_WIDTH, 4),
        round(y1 / REFERENCE_HEIGHT, 4),
        round(x2 / REFERENCE_WIDTH, 4),
        round(y2 / REFERENCE_HEIGHT, 4),
    )


def get_proposed_regions_for_screenshot(filename: str) -> List[ProposedRegion]:
    """Return manually proposed battlefield regions for a specific inspected screenshot.

    Regions are NOT assumed to be identical across screenshots; tower states and
    overlay/uncertainty flags are recorded per screenshot.
    """
    common_regions: List[ProposedRegion] = [
        ProposedRegion(
            name="Battlefield (Active Tile Area)",
            category="battlefield",
            norm_box=_norm(48, 160, 672, 1180),
            color_bgr=(0, 255, 255),  # Yellow
            uncertain=True,
            note="Top/bottom fence tile margin needs confirmation",
        ),
        ProposedRegion(
            name="Left Lane (Approx.)",
            category="lane",
            norm_box=_norm(70, 190, 260, 1150),
            color_bgr=(60, 220, 60),  # Green
            uncertain=True,
            note="Width of flank tiles included in lane needs confirmation",
        ),
        ProposedRegion(
            name="Right Lane (Approx.)",
            category="lane",
            norm_box=_norm(460, 190, 650, 1150),
            color_bgr=(255, 190, 40),  # Light Blue
            uncertain=True,
            note="Width of flank tiles included in lane needs confirmation",
        ),
        ProposedRegion(
            name="River / Side Boundary",
            category="boundary",
            norm_box=_norm(48, 700, 672, 730),
            color_bgr=(255, 255, 0),  # Cyan
            uncertain=False,
            note="Blue river water band measured at y=706..725",
        ),
        ProposedRegion(
            name="Left Bridge",
            category="bridge",
            norm_box=_norm(115, 662, 182, 742),
            color_bgr=(0, 165, 255),  # Orange
            uncertain=False,
        ),
        ProposedRegion(
            name="Right Bridge",
            category="bridge",
            norm_box=_norm(538, 662, 605, 742),
            color_bgr=(0, 165, 255),  # Orange
            uncertain=False,
        ),
        ProposedRegion(
            name="Opponent King Tower",
            category="opponent_tower",
            norm_box=_norm(300, 175, 420, 345),
            color_bgr=(60, 60, 255),  # Red
            uncertain=False,
        ),
        ProposedRegion(
            name="Player Left Princess Tower",
            category="player_tower",
            norm_box=_norm(105, 895, 200, 1025),
            color_bgr=(255, 110, 40),  # Blue
            uncertain=False,
        ),
        ProposedRegion(
            name="Player Right Princess Tower",
            category="player_tower",
            norm_box=_norm(520, 895, 615, 1025),
            color_bgr=(255, 110, 40),  # Blue
            uncertain=False,
        ),
        ProposedRegion(
            name="Player King Tower",
            category="player_tower",
            norm_box=_norm(300, 990, 420, 1150),
            color_bgr=(255, 110, 40),  # Blue
            uncertain=False,
        ),
        ProposedRegion(
            name="Bottom Card/Elixir HUD",
            category="hud",
            norm_box=_norm(0, 1353, 720, 1600),
            color_bgr=(200, 200, 200),  # Light gray
            uncertain=False,
            note="HUD top border measured at y=1353",
        ),
    ]

    # Per-screenshot differences in opponent princess towers and overlays:
    if filename == "game_screen_01.png":
        per_image = [
            ProposedRegion(
                name="Opp. Left Princess Tower",
                category="opponent_tower",
                norm_box=_norm(105, 320, 200, 440),
                color_bgr=(60, 60, 255),
                uncertain=False,
            ),
            ProposedRegion(
                name="Opp. Right Princess (Rubble?)",
                category="opponent_tower",
                norm_box=_norm(520, 330, 615, 425),
                color_bgr=(0, 80, 220),
                uncertain=True,
                note="Destroyed tower rubble partially occluded by spell/troop effect",
            ),
        ]
    elif filename == "game_screen_02.png":
        per_image = [
            ProposedRegion(
                name="Opp. Left Princess (Destroyed?)",
                category="opponent_tower",
                norm_box=_norm(105, 330, 200, 425),
                color_bgr=(0, 80, 220),
                uncertain=True,
                note="Tower destroyed and occluded by friendly Giant + Minions",
            ),
            ProposedRegion(
                name="Opp. Right Princess (Destroyed)",
                category="opponent_tower",
                norm_box=_norm(520, 330, 615, 425),
                color_bgr=(0, 80, 220),
                uncertain=True,
                note="Destroyed tower rubble inside red deploy boundary",
            ),
            ProposedRegion(
                name="Red Restricted Deploy Zone",
                category="overlay",
                norm_box=_norm(48, 180, 672, 520),
                color_bgr=(180, 50, 255),  # Magenta
                uncertain=True,
                note="Opponent deployment limit shifts after princess towers fall",
            ),
        ]
    elif filename == "game_screen_03.png":
        per_image = [
            ProposedRegion(
                name="Opp. Left Princess (Destroyed)",
                category="opponent_tower",
                norm_box=_norm(105, 330, 200, 425),
                color_bgr=(0, 80, 220),
                uncertain=True,
                note="Destroyed tower rubble pad",
            ),
            ProposedRegion(
                name="Opp. Right Princess (Destroyed)",
                category="opponent_tower",
                norm_box=_norm(520, 330, 615, 425),
                color_bgr=(0, 80, 220),
                uncertain=True,
                note="Destroyed tower rubble pad",
            ),
        ]
    else:
        per_image = [
            ProposedRegion(
                name="Opp. Left Princess Tower",
                category="opponent_tower",
                norm_box=_norm(105, 320, 200, 440),
                color_bgr=(60, 60, 255),
                uncertain=True,
                note="Unverified screenshot layout",
            ),
            ProposedRegion(
                name="Opp. Right Princess Tower",
                category="opponent_tower",
                norm_box=_norm(520, 320, 615, 440),
                color_bgr=(60, 60, 255),
                uncertain=True,
                note="Unverified screenshot layout",
            ),
        ]

    return common_regions + per_image


def _draw_dashed_rectangle(
    canvas: np.ndarray,
    pt1: Tuple[int, int],
    pt2: Tuple[int, int],
    color: ColorBGR,
    thickness: int = 2,
    dash_length: int = 12,
) -> None:
    """Draw a dashed rectangle to visually mark uncertain or approximate regions."""
    x1, y1 = pt1
    x2, y2 = pt2
    edges = [
        ((x1, y1), (x2, y1)),
        ((x2, y1), (x2, y2)),
        ((x2, y2), (x1, y2)),
        ((x1, y2), (x1, y1)),
    ]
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


def _draw_label(
    canvas: np.ndarray,
    text: str,
    anchor: Tuple[int, int],
    color: ColorBGR,
) -> None:
    """Draw readable text with a dark background badge."""
    font = cv2.FONT_HERSHEY_SIMPLEX
    scale = 0.44
    thickness = 1
    (tw, th), baseline = cv2.getTextSize(text, font, scale, thickness)
    x = max(2, min(anchor[0], canvas.shape[1] - tw - 8))
    y = max(th + 6, min(anchor[1], canvas.shape[0] - baseline - 4))
    cv2.rectangle(canvas, (x - 2, y - th - 4), (x + tw + 4, y + baseline + 2), (20, 20, 20), -1)
    cv2.putText(canvas, text, (x + 1, y - 1), font, scale, color, thickness, cv2.LINE_AA)


def render_annotated_battlefield(
    image: np.ndarray,
    regions: List[ProposedRegion],
    title: str,
) -> np.ndarray:
    """Render manually proposed battlefield outlines and labels onto a copy of image."""
    dimensions = get_image_dimensions(image)
    canvas = image.copy()

    # Subtle translucent fill for lanes and overlays so underlying gameplay stays clear.
    overlay = canvas.copy()
    for region in regions:
        if region.category in {"lane", "overlay"}:
            x1, y1, x2, y2 = region.to_pixel_box(dimensions.width, dimensions.height)
            cv2.rectangle(overlay, (x1, y1), (x2, y2), region.color_bgr, -1)
    canvas = cv2.addWeighted(overlay, 0.12, canvas, 0.88, 0.0)

    # Draw outlines (dashed for uncertain/approximate regions, solid for clear landmarks).
    label_offsets: Dict[str, Tuple[int, int]] = {
        "Battlefield (Active Tile Area)": (52, 154),
        "Left Lane (Approx.)": (74, 212),
        "Right Lane (Approx.)": (450, 212),
        "River / Side Boundary": (235, 695),
        "Left Bridge": (96, 655),
        "Right Bridge": (520, 655),
        "Opponent King Tower": (292, 168),
        "Opp. Left Princess Tower": (72, 314),
        "Opp. Left Princess (Destroyed?)": (46, 314),
        "Opp. Left Princess (Destroyed)": (46, 314),
        "Opp. Right Princess (Rubble?)": (428, 314),
        "Opp. Right Princess (Destroyed)": (428, 314),
        "Red Restricted Deploy Zone": (210, 514),
        "Player Left Princess Tower": (68, 888),
        "Player Right Princess Tower": (472, 888),
        "Player King Tower": (285, 984),
        "Bottom Card/Elixir HUD": (18, 1347),
    }

    for region in regions:
        x1, y1, x2, y2 = region.to_pixel_box(dimensions.width, dimensions.height)
        if region.uncertain:
            _draw_dashed_rectangle(canvas, (x1, y1), (x2, y2), region.color_bgr, thickness=2)
            label_text = f"{region.name} [UNCERTAIN]"
        else:
            cv2.rectangle(canvas, (x1, y1), (x2, y2), region.color_bgr, thickness=2)
            label_text = region.name

        lx, ly = label_offsets.get(region.name, (x1 + 4, y1 - 6))
        _draw_label(canvas, label_text, (lx, ly), region.color_bgr)

    # Banner clarifying these are manual inspection proposals, not automatic CV detections.
    cv2.rectangle(canvas, (0, 0), (dimensions.width, 34), (15, 15, 15), -1)
    cv2.putText(
        canvas,
        f"{title} | MANUAL PROPOSAL (dashed = uncertain)",
        (10, 23),
        cv2.FONT_HERSHEY_SIMPLEX,
        0.52,
        (255, 255, 255),
        1,
        cv2.LINE_AA,
    )
    return canvas


def generate_battlefield_previews(
    screenshots_dir: Path = Path("assets/screenshots"),
    previews_dir: Path = Path("assets/previews"),
    filenames: Optional[List[str]] = None,
) -> Dict[str, Dict[str, Path]]:
    """Load target screenshots, save diagnostic previews, and save annotated previews."""
    target_files = filenames or [
        "game_screen_01.png",
        "game_screen_02.png",
        "game_screen_03.png",
    ]
    previews_dir.mkdir(parents=True, exist_ok=True)
    outputs: Dict[str, Dict[str, Path]] = {}

    for name in target_files:
        source_path = screenshots_dir / name
        image = load_image(source_path)

        diagnostic_path = save_or_display_preview(
            image,
            output_path=previews_dir / f"diagnostic_{name}",
            max_width=480,
        )

        regions = get_proposed_regions_for_screenshot(name)
        annotated_image = render_annotated_battlefield(image, regions, title=name)
        annotated_path = save_or_display_preview(
            annotated_image,
            output_path=previews_dir / f"annotated_{name}",
            max_width=None,  # Keep full 720x1600 resolution so labels remain crisp
        )

        assert diagnostic_path is not None and annotated_path is not None
        outputs[name] = {
            "diagnostic": diagnostic_path,
            "annotated": annotated_path,
        }

    return outputs
