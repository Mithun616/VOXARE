"""Safe Playwright controller for https://webroyale.dev/ (Training Camp only).

Safety controls enforced here:
- REAL_CONTROL_ENABLED defaults to False (must be explicitly enabled).
- kill() / POST /api/game/kill instantly sets control_enabled = False.
- Clicks are strictly restricted to calibrated, whitelisted regions from config/webroyale_coords.json.
- Rate-limited single-sequence execution: one finalized voice command -> one slot click + one target click.
- Interim transcripts (is_final=False) never reach the command parser.
- Explicit user confirmation (confirmed=True) is required before any Playwright click.
- Plays costing more than the approximate measured elixir bar value are blocked.
"""

from __future__ import annotations

import asyncio
import base64
import json
import logging
import time
from collections import deque
from dataclasses import dataclass
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Callable, Deque, Dict, List, Optional, Tuple

import cv2
import numpy as np

from backend.commands import parse_gaming_command
from backend.config import settings
from backend.engine.decision_engine import get_card_spec
from backend.models.commands import CommandActionType, ParsingStatus, TargetSide, TargetType
from backend.models.game import (
    ClickLogEntry,
    CoordRegion,
    GameCommandResponse,
    GameStateResponse,
    HandSlotSuggestion,
)
from backend.vision.yolo_detector import YoloCardDetector

logger = logging.getLogger(__name__)

HAND_SLOTS: Tuple[str, ...] = ("slot_1", "slot_2", "slot_3", "slot_4")
TARGET_REGIONS: Tuple[str, ...] = (
    "left_bridge",
    "right_bridge",
    "middle",
    "left_lane",
    "right_lane",
)
WHITELISTED_GAME_REGIONS: frozenset[str] = frozenset((*HAND_SLOTS, *TARGET_REGIONS))
HAND_SUGGESTION_CONF_THRESHOLD = 0.45


@dataclass(frozen=True)
class WebRoyaleCoordsConfig:
    """Validated coordinate whitelist loaded from config/webroyale_coords.json."""

    target_url: str
    calibrated: bool
    viewport_width: int
    viewport_height: int
    regions: Dict[str, Optional[CoordRegion]]
    elixir_bar: Optional[CoordRegion]


def _parse_region(raw: Any, viewport_w: int, viewport_h: int) -> Optional[CoordRegion]:
    if not isinstance(raw, dict):
        return None
    region = CoordRegion(**raw)
    cx, cy = region.center
    if cx < 0 or cx >= viewport_w or cy < 0 or cy >= viewport_h:
        raise ValueError(
            f"Calibrated region center ({cx}, {cy}) outside viewport ({viewport_w}x{viewport_h})."
        )
    return region


def load_webroyale_coords(path: Optional[Path] = None) -> WebRoyaleCoordsConfig:
    """Load and validate whitelisted viewport coordinates from JSON config."""
    target_path = path if path is not None else settings.webroyale_coords_path
    if not target_path.is_file():
        return WebRoyaleCoordsConfig(
            target_url=settings.webroyale_url,
            calibrated=False,
            viewport_width=1280,
            viewport_height=800,
            regions={name: None for name in WHITELISTED_GAME_REGIONS},
            elixir_bar=None,
        )

    payload = json.loads(target_path.read_text(encoding="utf-8"))
    vp = payload.get("viewport") or {}
    vp_w = max(320, int(vp.get("width", 1280)))
    vp_h = max(240, int(vp.get("height", 800)))
    calibrated = bool(payload.get("calibrated", False))

    raw_regions = payload.get("regions") or {}
    unknown = set(raw_regions.keys()) - WHITELISTED_GAME_REGIONS
    if unknown:
        raise ValueError(f"Non-whitelisted region key(s) in coords config: {sorted(unknown)}")

    regions: Dict[str, Optional[CoordRegion]] = {}
    for name in WHITELISTED_GAME_REGIONS:
        regions[name] = _parse_region(raw_regions.get(name), vp_w, vp_h)

    elixir_bar = _parse_region(payload.get("elixir_bar"), vp_w, vp_h)
    return WebRoyaleCoordsConfig(
        target_url=str(payload.get("target_url") or settings.webroyale_url),
        calibrated=calibrated,
        viewport_width=vp_w,
        viewport_height=vp_h,
        regions=regions,
        elixir_bar=elixir_bar,
    )


def load_deck_mapping(path: Optional[Path] = None) -> Dict[str, str]:
    """Load slot->card mapping from config/deck.json."""
    target_path = path if path is not None else settings.webroyale_deck_path
    if not target_path.is_file():
        return {"slot_1": "Arrows", "slot_2": "Giant", "slot_3": "Fireball", "slot_4": "Knight"}

    payload = json.loads(target_path.read_text(encoding="utf-8"))
    raw_slots = payload.get("slots") or {}
    resolved: Dict[str, str] = {}
    for slot_name in HAND_SLOTS:
        val = raw_slots.get(slot_name) or raw_slots.get(slot_name.replace("slot_", ""))
        if isinstance(val, str) and val.strip():
            resolved[slot_name] = val.strip()
    return resolved


def measure_elixir_from_frame(
    frame_bgr: Optional[np.ndarray],
    elixir_bar: Optional[CoordRegion],
) -> Optional[float]:
    """Measure approximate purple elixir bar fill (0.0-10.0) from a configured bar region."""
    if frame_bgr is None or not isinstance(frame_bgr, np.ndarray) or frame_bgr.size == 0:
        return None
    if elixir_bar is None:
        return None

    img_h, img_w = frame_bgr.shape[:2]
    x1 = max(0, min(img_w - 1, elixir_bar.x))
    y1 = max(0, min(img_h - 1, elixir_bar.y))
    x2 = max(x1 + 1, min(img_w, elixir_bar.x + elixir_bar.width))
    y2 = max(y1 + 1, min(img_h, elixir_bar.y + elixir_bar.height))

    crop = frame_bgr[y1:y2, x1:x2]
    if crop.size == 0:
        return None

    hsv = cv2.cvtColor(crop, cv2.COLOR_BGR2HSV)
    # Purple / magenta elixir hues (~125..172 in OpenCV 0..179 scale).
    mask = cv2.inRange(
        hsv,
        np.array([125, 65, 65], dtype=np.uint8),
        np.array([175, 255, 255], dtype=np.uint8),
    )
    col_fraction = np.mean(mask > 0, axis=0)
    active_cols = np.where(col_fraction >= 0.25)[0]
    if active_cols.size == 0:
        return 0.0

    fill_ratio = min(1.0, max(0.0, float(active_cols[-1] + 1) / float(crop.shape[1])))
    return round(fill_ratio * 10.0, 1)


def map_parsed_target_to_region(
    target_type: TargetType,
    target_side: TargetSide,
) -> Optional[str]:
    """Map structured parser target into a strictly whitelisted region name."""
    if target_type == TargetType.BRIDGE:
        if target_side == TargetSide.LEFT:
            return "left_bridge"
        if target_side == TargetSide.RIGHT:
            return "right_bridge"
        return None
    if target_type == TargetType.LANE:
        if target_side == TargetSide.LEFT:
            return "left_lane"
        if target_side == TargetSide.RIGHT:
            return "right_lane"
        return None
    if target_type == TargetType.MIDDLE and target_side == TargetSide.CENTER:
        return "middle"
    return None


def _normalize_card_token(name: str) -> str:
    return "".join(ch for ch in name.lower() if ch.isalnum())


class _PlaywrightBrowserSession:
    """Owns the live Playwright browser/page lifecycle."""

    def __init__(self, target_url: str, viewport_w: int, viewport_h: int) -> None:
        self._target_url = target_url
        self._viewport_w = viewport_w
        self._viewport_h = viewport_h
        self._pw: Any = None
        self._browser: Any = None
        self._page: Any = None

    async def start(self) -> None:
        try:
            from playwright.async_api import async_playwright
        except ImportError as exc:
            raise RuntimeError("Playwright is not installed in this Python environment.") from exc

        self._pw = await async_playwright().start()
        launch_errors: List[str] = []
        for launch_kwargs in (
            {"headless": False},
            {"headless": False, "channel": "chrome"},
            {"headless": False, "channel": "msedge"},
        ):
            try:
                self._browser = await self._pw.chromium.launch(**launch_kwargs)
                break
            except Exception as exc:  # pragma: no cover - runtime browser probe
                launch_errors.append(f"{launch_kwargs}: {exc}")

        if self._browser is None:
            await self.close()
            raise RuntimeError(
                "Could not launch Chromium/Chrome/Edge for Playwright: " + "; ".join(launch_errors)
            )

        context = await self._browser.new_context(
            viewport={"width": self._viewport_w, "height": self._viewport_h}
        )
        self._page = await context.new_page()
        await self._page.goto(self._target_url, wait_until="domcontentloaded", timeout=20000)

    async def screenshot_png(self) -> bytes:
        if self._page is None:
            raise RuntimeError("Live browser page is not open.")
        data = await self._page.screenshot(type="png")
        return bytes(data)

    async def click(self, x: int, y: int) -> None:
        if self._page is None:
            raise RuntimeError("Live browser page is not open.")
        await self._page.mouse.click(float(x), float(y))

    async def close(self) -> None:
        if self._browser is not None:
            try:
                await self._browser.close()
            except Exception as exc:
                logger.debug("Ignoring Playwright browser close error: %s", exc)
            self._browser = None
        self._page = None
        if self._pw is not None:
            try:
                await self._pw.stop()
            except Exception as exc:
                logger.debug("Ignoring Playwright stop error: %s", exc)
            self._pw = None


class WebRoyaleController:
    """Coordinates live Playwright frames, YOLO suggestions, elixir checks, and guarded clicks."""

    def __init__(
        self,
        yolo_detector: Optional[YoloCardDetector] = None,
        coords_path: Optional[Path] = None,
        deck_path: Optional[Path] = None,
        control_enabled: Optional[bool] = None,
        click_cooldown_seconds: Optional[float] = None,
        session_factory: Optional[Callable[[str, int, int], Any]] = None,
    ) -> None:
        self._yolo = yolo_detector if yolo_detector is not None else YoloCardDetector()
        self._coords_path = coords_path
        self._deck_path = deck_path
        self._control_enabled: bool = (
            bool(control_enabled)
            if control_enabled is not None
            else settings.real_control_enabled_default
        )
        self._click_cooldown = (
            float(click_cooldown_seconds)
            if click_cooldown_seconds is not None
            else settings.game_click_cooldown_seconds
        )
        self._session_factory = session_factory or (
            lambda url, w, h: _PlaywrightBrowserSession(url, w, h)
        )
        self._session: Any = None
        self._lock = asyncio.Lock()
        self._last_frame_png: Optional[bytes] = None
        self._last_frame_bgr: Optional[np.ndarray] = None
        self._last_elixir_approx: Optional[float] = None
        self._last_hand_slots: List[HandSlotSuggestion] = []
        self._last_click_monotonic: float = 0.0
        self._click_log: Deque[ClickLogEntry] = deque(maxlen=100)

    @property
    def is_running(self) -> bool:
        return self._session is not None

    @property
    def control_enabled(self) -> bool:
        return self._control_enabled

    def _load_coords(self) -> WebRoyaleCoordsConfig:
        return load_webroyale_coords(self._coords_path)

    def _load_deck(self) -> Dict[str, str]:
        return load_deck_mapping(self._deck_path)

    async def start(self) -> GameStateResponse:
        """Open the live browser window targeting https://webroyale.dev/."""
        async with self._lock:
            coords = self._load_coords()
            if self._session is None:
                session = self._session_factory(
                    coords.target_url,
                    coords.viewport_width,
                    coords.viewport_height,
                )
                await session.start()
                self._session = session
            return self._build_state_unlocked(
                coords=coords,
                message=f"Live browser started for {coords.target_url}. Real control is {'ON' if self._control_enabled else 'OFF'}.",
            )

    async def stop(self) -> GameStateResponse:
        """Close the live browser window and safely disable control."""
        async with self._lock:
            self._control_enabled = False
            if self._session is not None:
                await self._session.close()
                self._session = None
            self._last_frame_png = None
            self._last_frame_bgr = None
            coords = self._load_coords()
            return self._build_state_unlocked(
                coords=coords,
                message="Live browser stopped cleanly and control disabled.",
            )

    def kill(self) -> GameStateResponse:
        """Instant emergency kill switch: disables control immediately without blocking."""
        self._control_enabled = False
        logger.warning("KILL SWITCH activated: REAL_CONTROL_ENABLED forced to False.")
        coords = self._load_coords()
        return self._build_state_unlocked(
            coords=coords,
            message="Kill switch engaged: real browser control immediately disabled (OFF).",
        )

    def set_control_enabled(self, enabled: bool) -> GameStateResponse:
        """Explicit user control switch; refuses enabling clicks if coords are uncalibrated? Wait: allows state inspection safely."""
        coords = self._load_coords()
        if enabled and not coords.calibrated:
            self._control_enabled = False
            return self._build_state_unlocked(
                coords=coords,
                message="Cannot enable control before calibrating config/webroyale_coords.json via scripts/calibrate_coords.py.",
            )
        self._control_enabled = bool(enabled)
        return self._build_state_unlocked(
            coords=coords,
            message=f"Real browser control explicitly turned {'ON' if self._control_enabled else 'OFF'}.",
        )

    async def get_latest_frame_png(self) -> Optional[bytes]:
        """Capture and return the latest raw PNG bytes from the live browser page."""
        async with self._lock:
            if self._session is None:
                return None
            png = bytes(await self._session.screenshot_png())
            self._last_frame_png = png
            arr = np.frombuffer(png, dtype=np.uint8)
            self._last_frame_bgr = cv2.imdecode(arr, cv2.IMREAD_COLOR)
            return png

    def _evaluate_hand_slots(
        self,
        frame_bgr: Optional[np.ndarray],
        coords: WebRoyaleCoordsConfig,
        deck: Dict[str, str],
    ) -> List[HandSlotSuggestion]:
        """Use config/deck.json by default; surface YOLO >= 0.45 crop detections as suggestions only."""
        suggestions: List[HandSlotSuggestion] = []
        for slot_name in HAND_SLOTS:
            configured = deck.get(slot_name, "")
            region = coords.regions.get(slot_name)
            suggested_card: Optional[str] = None
            suggestion_conf: Optional[float] = None

            if frame_bgr is not None and region is not None and self._yolo.get_status().available:
                img_h, img_w = frame_bgr.shape[:2]
                x1 = max(0, min(img_w - 1, region.x))
                y1 = max(0, min(img_h - 1, region.y))
                x2 = max(x1 + 1, min(img_w, region.x + region.width))
                y2 = max(y1 + 1, min(img_h, region.y + region.height))
                crop = frame_bgr[y1:y2, x1:x2]
                if crop.size > 0:
                    try:
                        crop_res = self._yolo.detect_bgr(
                            crop,
                            conf_threshold=HAND_SUGGESTION_CONF_THRESHOLD,
                        )
                        if crop_res.detections:
                            top = crop_res.detections[0]
                            if top.confidence >= HAND_SUGGESTION_CONF_THRESHOLD:
                                suggested_card = top.class_name
                                suggestion_conf = top.confidence
                    except Exception as exc:
                        logger.debug("Hand crop YOLO suggestion skipped: %s", exc)

            suggestions.append(
                HandSlotSuggestion(
                    slot=slot_name,
                    configured_card=configured,
                    suggested_card=suggested_card,
                    suggestion_confidence=suggestion_conf,
                    active_card=configured,
                )
            )
        return suggestions

    def _analyze_frame_sync(
        self,
        png: bytes,
        coords: WebRoyaleCoordsConfig,
        deck: Dict[str, str],
    ) -> tuple[
        Optional[np.ndarray],
        Optional[int],
        Optional[int],
        Optional[float],
        list[Any],
        Optional[float],
        bool,
        str,
        List[HandSlotSuggestion],
        str,
    ]:
        arr = np.frombuffer(png, dtype=np.uint8)
        frame_bgr = cv2.imdecode(arr, cv2.IMREAD_COLOR)
        img_h, img_w = frame_bgr.shape[:2] if frame_bgr is not None else (None, None)
        elixir = measure_elixir_from_frame(frame_bgr, coords.elixir_bar)

        detections: list[Any] = []
        vision_ms: Optional[float] = None
        yolo_status = self._yolo.get_status()
        if frame_bgr is not None and yolo_status.available:
            det_res = self._yolo.detect_bgr(frame_bgr)
            detections = det_res.detections
            vision_ms = det_res.inference_ms

        hand_slots = self._evaluate_hand_slots(frame_bgr, coords, deck)
        frame_b64 = base64.b64encode(png).decode("ascii")
        return (
            frame_bgr,
            img_w,
            img_h,
            elixir,
            detections,
            vision_ms,
            yolo_status.available,
            yolo_status.message,
            hand_slots,
            frame_b64,
        )

    async def capture_and_analyze(self) -> GameStateResponse:
        """Capture latest frame, offload CV/YOLO analysis to worker thread, and return live state."""
        coords = self._load_coords()
        deck = self._load_deck()

        async with self._lock:
            if self._session is None:
                return self._build_state_unlocked(
                    coords=coords,
                    deck=deck,
                    message="Live game browser is stopped. Click Start Live Browser to stream frames.",
                )
            t0 = time.perf_counter()
            png = bytes(await self._session.screenshot_png())
            t1 = time.perf_counter()

        (
            frame_bgr,
            img_w,
            img_h,
            elixir,
            detections,
            vision_ms,
            yolo_ok,
            yolo_msg,
            hand_slots,
            frame_b64,
        ) = await asyncio.to_thread(self._analyze_frame_sync, png, coords, deck)

        self._last_frame_png = png
        self._last_frame_bgr = frame_bgr
        self._last_elixir_approx = elixir
        self._last_hand_slots = hand_slots
        t2 = time.perf_counter()

        region_boxes = {k: v for k, v in coords.regions.items() if v is not None}
        return GameStateResponse(
            running=True,
            target_url=coords.target_url,
            control_enabled=self._control_enabled,
            calibrated=coords.calibrated,
            image_width=img_w,
            image_height=img_h,
            frame_b64=frame_b64,
            detections=detections,
            elixir_approximate=elixir,
            elixir_is_approximate=True,
            hand_slots=hand_slots,
            region_boxes=region_boxes,
            whitelisted_regions=sorted(WHITELISTED_GAME_REGIONS),
            capture_ms=round((t1 - t0) * 1000.0, 2),
            vision_ms=vision_ms,
            total_ms=round((t2 - t0) * 1000.0, 2),
            click_log=list(self._click_log),
            message=(
                f"Streaming live frame ({img_w}x{img_h}); "
                + (
                    f"detected {len(detections)} object(s)."
                    if yolo_ok
                    else f"YOLO unavailable ({yolo_msg})."
                )
            ),
        )

    def get_status_snapshot(self) -> GameStateResponse:
        """Return current non-blocking status without capturing a new frame."""
        coords = self._load_coords()
        return self._build_state_unlocked(
            coords=coords,
            message="Live browser active."
            if self._session is not None
            else "Live browser stopped.",
        )

    def _build_state_unlocked(
        self,
        coords: WebRoyaleCoordsConfig,
        deck: Optional[Dict[str, str]] = None,
        message: str = "",
    ) -> GameStateResponse:
        resolved_deck = deck if deck is not None else self._load_deck()
        slots = self._last_hand_slots or [
            HandSlotSuggestion(
                slot=s,
                configured_card=resolved_deck.get(s, ""),
                active_card=resolved_deck.get(s, ""),
            )
            for s in HAND_SLOTS
        ]
        region_boxes = {k: v for k, v in coords.regions.items() if v is not None}
        return GameStateResponse(
            running=self._session is not None,
            target_url=coords.target_url,
            control_enabled=self._control_enabled,
            calibrated=coords.calibrated,
            elixir_approximate=self._last_elixir_approx,
            elixir_is_approximate=True,
            hand_slots=slots,
            region_boxes=region_boxes,
            whitelisted_regions=sorted(WHITELISTED_GAME_REGIONS),
            click_log=list(self._click_log),
            message=message,
        )

    async def process_command(
        self,
        transcript: str,
        is_final: bool,
        confirmed: bool = False,
        accept_yolo_suggestions: bool = False,
        target_override_region: Optional[str] = None,
    ) -> GameCommandResponse:
        """Validate a finalized voice command and optionally execute one slot->target click sequence."""
        t0 = time.perf_counter()
        raw = transcript.strip()

        if not is_final:
            return GameCommandResponse(
                status="blocked_interim",
                executed=False,
                control_enabled=self._control_enabled,
                confirmation_required=True,
                original_transcript=raw,
                total_ms=round((time.perf_counter() - t0) * 1000.0, 2),
                message="Interim transcripts never reach the parser or click controller.",
            )

        if not raw:
            return GameCommandResponse(
                status="blocked_empty",
                executed=False,
                control_enabled=self._control_enabled,
                confirmation_required=True,
                original_transcript="",
                total_ms=round((time.perf_counter() - t0) * 1000.0, 2),
                message="Empty command cannot be executed.",
            )

        t_parse0 = time.perf_counter()
        parsed = parse_gaming_command(raw)
        parse_ms = round((time.perf_counter() - t_parse0) * 1000.0, 2)

        coords = self._load_coords()
        deck = self._load_deck()
        hand_slots = self._last_hand_slots or self._evaluate_hand_slots(
            self._last_frame_bgr, coords, deck
        )
        suggestions_map = {
            item.slot: item.suggested_card for item in hand_slots if item.suggested_card is not None
        }

        if parsed.status != ParsingStatus.PARSED or not parsed.actions:
            return GameCommandResponse(
                status="blocked_needs_clarification",
                executed=False,
                control_enabled=self._control_enabled,
                confirmation_required=True,
                original_transcript=raw,
                parse_ms=parse_ms,
                total_ms=round((time.perf_counter() - t0) * 1000.0, 2),
                suggested_slot_mapping=suggestions_map,
                message=parsed.message,
            )

        # Strict policy: one voice command = one action sequence (never loop/auto-queue multiple plays).
        if len(parsed.actions) != 1:
            return GameCommandResponse(
                status="blocked_multi_action",
                executed=False,
                control_enabled=self._control_enabled,
                confirmation_required=True,
                original_transcript=raw,
                parse_ms=parse_ms,
                total_ms=round((time.perf_counter() - t0) * 1000.0, 2),
                message="Live Game permits strictly one action sequence per voice command.",
            )

        action = parsed.actions[0]
        if action.action != CommandActionType.DEPLOY or not action.card:
            return GameCommandResponse(
                status="no_click_action",
                executed=False,
                control_enabled=self._control_enabled,
                confirmation_required=False,
                original_transcript=raw,
                parsed_action=action.action.value,
                parse_ms=parse_ms,
                total_ms=round((time.perf_counter() - t0) * 1000.0, 2),
                message=f"Action '{action.action.value}' requires no card deployment clicks.",
            )

        # Determine target region strictly from whitelist.
        target_region = (
            target_override_region.strip()
            if target_override_region
            else map_parsed_target_to_region(action.target_type, action.target_side)
        )
        if (
            not target_region
            or target_region not in WHITELISTED_GAME_REGIONS
            or target_region in HAND_SLOTS
        ):
            return GameCommandResponse(
                status="rejected_non_whitelisted_target",
                executed=False,
                control_enabled=self._control_enabled,
                confirmation_required=True,
                original_transcript=raw,
                parsed_action=action.action.value,
                card=action.card,
                target_region=target_region,
                parse_ms=parse_ms,
                total_ms=round((time.perf_counter() - t0) * 1000.0, 2),
                message=f"Target '{target_region or action.target_phrase}' is not in whitelisted arena targets {list(TARGET_REGIONS)}.",
            )

        # Resolve card -> hand slot using config/deck.json (unless user accepted YOLO >= 0.45 suggestion).
        norm_card = _normalize_card_token(action.card)
        slot_used: Optional[str] = None
        for slot_item in hand_slots:
            candidate = (
                slot_item.suggested_card
                if accept_yolo_suggestions and slot_item.suggested_card
                else slot_item.configured_card
            )
            if _normalize_card_token(candidate) == norm_card:
                slot_used = slot_item.slot
                break

        if slot_used is None:
            return GameCommandResponse(
                status="blocked_card_not_in_deck",
                executed=False,
                control_enabled=self._control_enabled,
                confirmation_required=True,
                original_transcript=raw,
                parsed_action=action.action.value,
                card=action.card,
                target_region=target_region,
                parse_ms=parse_ms,
                total_ms=round((time.perf_counter() - t0) * 1000.0, 2),
                suggested_slot_mapping=suggestions_map,
                message=f"Card '{action.card}' is not mapped to any slot in config/deck.json.",
            )

        # Check elixir cost against approximate measured elixir bar when available.
        card_spec = get_card_spec(action.card)
        card_cost = card_spec.elixir_cost if card_spec else None
        approx_elixir = self._last_elixir_approx
        if approx_elixir is not None and card_cost is not None and float(card_cost) > approx_elixir:
            return GameCommandResponse(
                status="blocked_insufficient_elixir",
                executed=False,
                control_enabled=self._control_enabled,
                confirmation_required=True,
                original_transcript=raw,
                parsed_action=action.action.value,
                card=action.card,
                slot_used=slot_used,
                target_region=target_region,
                elixir_approximate=approx_elixir,
                elixir_cost=card_cost,
                parse_ms=parse_ms,
                total_ms=round((time.perf_counter() - t0) * 1000.0, 2),
                message=(
                    f"Blocked: {action.card} costs {card_cost} elixir, "
                    f"but approximate elixir bar is ~{approx_elixir:.1f} / 10."
                ),
            )

        if not confirmed:
            return GameCommandResponse(
                status="awaiting_confirmation",
                executed=False,
                control_enabled=self._control_enabled,
                confirmation_required=True,
                original_transcript=raw,
                parsed_action=action.action.value,
                card=action.card,
                slot_used=slot_used,
                target_region=target_region,
                elixir_approximate=approx_elixir,
                elixir_cost=card_cost,
                parse_ms=parse_ms,
                total_ms=round((time.perf_counter() - t0) * 1000.0, 2),
                suggested_slot_mapping=suggestions_map,
                message=(
                    f"Ready for confirmation: {action.card} ({slot_used}) -> {target_region}. "
                    f"Real control is {'ON' if self._control_enabled else 'OFF'}."
                ),
            )

        if not self._control_enabled:
            return GameCommandResponse(
                status="blocked_control_disabled",
                executed=False,
                control_enabled=False,
                confirmation_required=True,
                original_transcript=raw,
                parsed_action=action.action.value,
                card=action.card,
                slot_used=slot_used,
                target_region=target_region,
                elixir_approximate=approx_elixir,
                elixir_cost=card_cost,
                parse_ms=parse_ms,
                total_ms=round((time.perf_counter() - t0) * 1000.0, 2),
                message="REAL_CONTROL_ENABLED is OFF. Enable live control explicitly before sending clicks.",
            )

        if not coords.calibrated:
            return GameCommandResponse(
                status="blocked_uncalibrated",
                executed=False,
                control_enabled=self._control_enabled,
                confirmation_required=True,
                original_transcript=raw,
                parsed_action=action.action.value,
                card=action.card,
                slot_used=slot_used,
                target_region=target_region,
                parse_ms=parse_ms,
                total_ms=round((time.perf_counter() - t0) * 1000.0, 2),
                message="Coordinates are not calibrated. Run scripts/calibrate_coords.py first.",
            )

        slot_region = coords.regions.get(slot_used)
        arena_region = coords.regions.get(target_region)
        if slot_region is None or arena_region is None:
            return GameCommandResponse(
                status="rejected_missing_region_coords",
                executed=False,
                control_enabled=self._control_enabled,
                confirmation_required=True,
                original_transcript=raw,
                parsed_action=action.action.value,
                card=action.card,
                slot_used=slot_used,
                target_region=target_region,
                parse_ms=parse_ms,
                total_ms=round((time.perf_counter() - t0) * 1000.0, 2),
                message=f"Missing calibrated coordinates for {slot_used} or {target_region}.",
            )

        async with self._lock:
            if not self._control_enabled:
                return GameCommandResponse(
                    status="blocked_control_disabled",
                    executed=False,
                    control_enabled=False,
                    confirmation_required=True,
                    original_transcript=raw,
                    parsed_action=action.action.value,
                    card=action.card,
                    slot_used=slot_used,
                    target_region=target_region,
                    parse_ms=parse_ms,
                    total_ms=round((time.perf_counter() - t0) * 1000.0, 2),
                    message="Control disabled before click execution.",
                )

            if self._session is None:
                return GameCommandResponse(
                    status="blocked_browser_stopped",
                    executed=False,
                    control_enabled=self._control_enabled,
                    confirmation_required=True,
                    original_transcript=raw,
                    parsed_action=action.action.value,
                    card=action.card,
                    slot_used=slot_used,
                    target_region=target_region,
                    parse_ms=parse_ms,
                    total_ms=round((time.perf_counter() - t0) * 1000.0, 2),
                    message="Live browser session is stopped.",
                )

            now_mono = time.monotonic()
            if self._last_click_monotonic > 0.0:
                elapsed = now_mono - self._last_click_monotonic
                if elapsed < self._click_cooldown:
                    return GameCommandResponse(
                        status="blocked_rate_limited",
                        executed=False,
                        control_enabled=self._control_enabled,
                        confirmation_required=True,
                        original_transcript=raw,
                        parsed_action=action.action.value,
                        card=action.card,
                        slot_used=slot_used,
                        target_region=target_region,
                        parse_ms=parse_ms,
                        total_ms=round((time.perf_counter() - t0) * 1000.0, 2),
                        message=f"Rate-limited: wait {self._click_cooldown - elapsed:.2f}s before next action.",
                    )

            sx, sy = slot_region.center
            tx, ty = arena_region.center
            ts = datetime.now(timezone.utc).isoformat()

            await self._session.click(sx, sy)
            slot_entry = ClickLogEntry(
                timestamp_utc=ts,
                region=slot_used,
                x=sx,
                y=sy,
                card=action.card,
                command_transcript=raw,
            )
            self._click_log.appendleft(slot_entry)
            logger.info("LIVE_CLICK slot=%s (%d,%d) card=%s", slot_used, sx, sy, action.card)

            await asyncio.sleep(0.06)

            await self._session.click(tx, ty)
            target_entry = ClickLogEntry(
                timestamp_utc=datetime.now(timezone.utc).isoformat(),
                region=target_region,
                x=tx,
                y=ty,
                card=action.card,
                command_transcript=raw,
            )
            self._click_log.appendleft(target_entry)
            logger.info("LIVE_CLICK target=%s (%d,%d) card=%s", target_region, tx, ty, action.card)

            self._last_click_monotonic = time.monotonic()
            return GameCommandResponse(
                status="executed",
                executed=True,
                control_enabled=self._control_enabled,
                confirmation_required=False,
                original_transcript=raw,
                parsed_action=action.action.value,
                card=action.card,
                slot_used=slot_used,
                target_region=target_region,
                elixir_approximate=approx_elixir,
                elixir_cost=card_cost,
                parse_ms=parse_ms,
                total_ms=round((time.perf_counter() - t0) * 1000.0, 2),
                clicks_sent=[slot_entry, target_entry],
                suggested_slot_mapping=suggestions_map,
                message=f"Executed 1 command: {action.card} ({slot_used} @ {sx},{sy} -> {target_region} @ {tx},{ty}).",
            )
