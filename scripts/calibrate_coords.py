"""Interactive coordinate calibration utility for https://webroyale.dev/.

Opens webroyale.dev in a Playwright browser window, listens for real user mouse clicks
in sequence for whitelisted slots/targets/elixir bar, prints each coordinate, and writes
config/webroyale_coords.json cleanly without guessing coordinates.
"""

from __future__ import annotations

import argparse
import asyncio
import json
import sys
from pathlib import Path
from typing import Dict, Tuple

PROJECT_ROOT = Path(__file__).resolve().parents[1]
if str(PROJECT_ROOT) not in sys.path:
    sys.path.insert(0, str(PROJECT_ROOT))

from backend.config import settings  # noqa: E402

CALIBRATION_STEPS: Tuple[Tuple[str, str], ...] = (
    ("slot_1", "Click center of Hand Card Slot 1"),
    ("slot_2", "Click center of Hand Card Slot 2"),
    ("slot_3", "Click center of Hand Card Slot 3"),
    ("slot_4", "Click center of Hand Card Slot 4"),
    ("left_bridge", "Click center of Left Bridge deployment point"),
    ("right_bridge", "Click center of Right Bridge deployment point"),
    ("middle", "Click center of Middle deployment point"),
    ("left_lane", "Click center of Left Lane deployment point"),
    ("right_lane", "Click center of Right Lane deployment point"),
    ("elixir_left", "Click LEFT edge of purple Elixir Bar (0/10)"),
    ("elixir_right", "Click RIGHT edge of purple Elixir Bar (10/10)"),
)


def build_coords_payload(
    recorded: Dict[str, Tuple[int, int]],
    target_url: str,
    viewport_w: int,
    viewport_h: int,
) -> Dict[str, object]:
    """Convert recorded click points into bounded Config regions."""
    regions: Dict[str, Dict[str, int]] = {}
    for key in (
        "slot_1",
        "slot_2",
        "slot_3",
        "slot_4",
        "left_bridge",
        "right_bridge",
        "middle",
        "left_lane",
        "right_lane",
    ):
        cx, cy = recorded[key]
        half_w, half_h = (36, 48) if key.startswith("slot_") else (28, 28)
        x = max(0, cx - half_w)
        y = max(0, cy - half_h)
        w = min(viewport_w - x, half_w * 2)
        h = min(viewport_h - y, half_h * 2)
        regions[key] = {"x": x, "y": y, "width": max(1, w), "height": max(1, h)}

    lx, ly = recorded["elixir_left"]
    rx, ry = recorded["elixir_right"]
    ex1 = max(0, min(lx, rx))
    ex2 = min(viewport_w, max(lx, rx))
    ey = max(0, min(ly, ry) - 10)
    elixir_bar = {
        "x": ex1,
        "y": ey,
        "width": max(10, ex2 - ex1),
        "height": min(viewport_h - ey, 20),
    }

    return {
        "target_url": target_url,
        "calibrated": True,
        "viewport": {"width": viewport_w, "height": viewport_h},
        "regions": regions,
        "elixir_bar": elixir_bar,
    }


async def run_interactive_calibration(
    target_url: str,
    output_path: Path,
    viewport_w: int,
    viewport_h: int,
) -> int:
    from playwright.async_api import async_playwright

    recorded: Dict[str, Tuple[int, int]] = {}
    step_idx = 0
    done_event = asyncio.Event()

    async with async_playwright() as pw:
        browser = None
        for kwargs in (
            {"headless": False},
            {"headless": False, "channel": "chrome"},
            {"headless": False, "channel": "msedge"},
        ):
            try:
                browser = await pw.chromium.launch(**kwargs)
                break
            except Exception as exc:
                print(f"Launch attempt failed ({kwargs}): {exc}", file=sys.stderr)

        if browser is None:
            print("ERROR: Unable to launch Playwright browser.", file=sys.stderr)
            return 1

        context = await browser.new_context(viewport={"width": viewport_w, "height": viewport_h})
        page = await context.new_page()

        async def record_click(x: float, y: float) -> str:
            nonlocal step_idx
            if step_idx >= len(CALIBRATION_STEPS):
                return "Calibration complete."
            key, _prompt = CALIBRATION_STEPS[step_idx]
            ix, iy = int(round(x)), int(round(y))
            recorded[key] = (ix, iy)
            print(f"[CALIBRATE] {key} = ({ix}, {iy})")
            step_idx += 1
            if step_idx >= len(CALIBRATION_STEPS):
                done_event.set()
                return "Calibration complete! You may close this window."
            return (
                f"Next ({step_idx + 1}/{len(CALIBRATION_STEPS)}): {CALIBRATION_STEPS[step_idx][1]}"
            )

        await page.expose_function("voxareRecordClick", record_click)
        await page.goto(target_url, wait_until="domcontentloaded", timeout=30000)

        await page.evaluate(
            """(firstPrompt) => {
                const banner = document.createElement('div');
                banner.id = 'voxare-cal-banner';
                banner.style.cssText = 'position:fixed;top:8px;left:50%;transform:translateX(-50%);z-index:2147483647;background:#0f172a;color:#f8fafc;border:2px solid #3b82f6;padding:8px 14px;border-radius:8px;font:600 14px sans-serif;';
                banner.textContent = firstPrompt;
                document.body.appendChild(banner);
                window.addEventListener('mousedown', async (e) => {
                    if (e.button !== 0) return;
                    const msg = await window.voxareRecordClick(e.clientX, e.clientY);
                    banner.textContent = msg;
                }, true);
            }""",
            f"Step 1/{len(CALIBRATION_STEPS)}: {CALIBRATION_STEPS[0][1]}",
        )

        print(f"Opened {target_url}. Follow banner prompts inside the browser window...")
        await done_event.wait()
        await asyncio.sleep(0.5)
        await browser.close()

    payload = build_coords_payload(recorded, target_url, viewport_w, viewport_h)
    output_path.parent.mkdir(parents=True, exist_ok=True)
    output_path.write_text(json.dumps(payload, indent=2) + "\n", encoding="utf-8")
    print(f"Wrote calibrated config to {output_path}")
    return 0


def main() -> int:
    parser = argparse.ArgumentParser(description="Calibrate webroyale.dev click coordinates.")
    parser.add_argument("--url", default=settings.webroyale_url)
    parser.add_argument("--output", type=Path, default=settings.webroyale_coords_path)
    parser.add_argument("--width", type=int, default=1280)
    parser.add_argument("--height", type=int, default=800)
    args = parser.parse_args()
    return asyncio.run(run_interactive_calibration(args.url, args.output, args.width, args.height))


if __name__ == "__main__":
    raise SystemExit(main())
