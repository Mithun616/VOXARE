"""Unit and API tests for Live webroyale.dev Playwright controller safety boundaries."""

from __future__ import annotations

import json
from pathlib import Path
from typing import Dict, List, Tuple

import cv2
import numpy as np
import pytest
from fastapi.testclient import TestClient

from backend.game import (
    WebRoyaleController,
    load_deck_mapping,
    load_webroyale_coords,
    measure_elixir_from_frame,
)
from backend.main import app, get_webroyale_controller
from backend.models.game import CoordRegion
from backend.vision.yolo_detector import EXPECTED_YOLO_CLASSES, YoloCardDetector


class _FakePlaywrightSession:
    """In-memory mock Playwright browser session recording all clicks cleanly."""

    def __init__(self, frame_png: bytes) -> None:
        self._frame_png = frame_png
        self.started = False
        self.closed = False
        self.clicks: List[Tuple[int, int]] = []

    async def start(self) -> None:
        self.started = True

    async def screenshot_png(self) -> bytes:
        return self._frame_png

    async def click(self, x: int, y: int) -> None:
        self.clicks.append((x, y))

    async def close(self) -> None:
        self.closed = True


class _FakeYoloSession:
    """Stub ONNX session returning deterministic detections on crop/full calls."""

    def __init__(self, class_id: int = 48, class_name: str = "giant", conf: float = 0.82) -> None:
        names: Dict[int, str] = {i: f"class_{i}" for i in range(EXPECTED_YOLO_CLASSES)}
        names[class_id] = class_name
        self._meta = type("Meta", (), {"custom_metadata_map": {"names": repr(names)}})()
        self._conf = conf
        self._class_id = class_id

    def get_inputs(self):
        return [type("In", (), {"name": "images"})()]

    def get_outputs(self):
        return [type("Out", (), {"name": "output0"})()]

    def get_modelmeta(self):
        return self._meta

    def get_providers(self):
        return ["CPUExecutionProvider"]

    def run(self, _outputs, _feed):
        raw = np.zeros((1, 4 + EXPECTED_YOLO_CLASSES, 1), dtype=np.float32)
        raw[0, :4, 0] = [320.0, 320.0, 180.0, 220.0]
        raw[0, 4 + self._class_id, 0] = self._conf
        return [raw]


def _make_calibrated_files(
    tmp_path: Path,
    extra_region: Dict[str, object] | None = None,
) -> tuple[Path, Path]:
    regions: Dict[str, object] = {
        "slot_1": {"x": 200, "y": 650, "width": 70, "height": 90},
        "slot_2": {"x": 290, "y": 650, "width": 70, "height": 90},
        "slot_3": {"x": 380, "y": 650, "width": 70, "height": 90},
        "slot_4": {"x": 470, "y": 650, "width": 70, "height": 90},
        "left_bridge": {"x": 280, "y": 380, "width": 60, "height": 60},
        "right_bridge": {"x": 620, "y": 380, "width": 60, "height": 60},
        "middle": {"x": 450, "y": 400, "width": 60, "height": 60},
        "left_lane": {"x": 280, "y": 460, "width": 60, "height": 60},
        "right_lane": {"x": 620, "y": 460, "width": 60, "height": 60},
    }
    if extra_region:
        regions.update(extra_region)
    coords_path = tmp_path / "coords.json"
    coords_path.write_text(
        json.dumps(
            {
                "target_url": "https://webroyale.dev/",
                "calibrated": True,
                "viewport": {"width": 1280, "height": 800},
                "regions": regions,
                "elixir_bar": {"x": 200, "y": 750, "width": 400, "height": 20},
            }
        ),
        encoding="utf-8",
    )
    deck_path = tmp_path / "deck.json"
    deck_path.write_text(
        json.dumps(
            {
                "slots": {
                    "slot_1": "Arrows",
                    "slot_2": "Giant",
                    "slot_3": "Fireball",
                    "slot_4": "Knight",
                }
            }
        ),
        encoding="utf-8",
    )
    return coords_path, deck_path


def _make_frame_png(elixir_fill_ratio: float = 0.8) -> bytes:
    img = np.zeros((800, 1280, 3), dtype=np.uint8)
    fill_w = int(round(400 * elixir_fill_ratio))
    if fill_w > 0:
        # Purple/magenta BGR fill inside configured elixir_bar [200..600, 750..770]
        img[750:770, 200 : 200 + fill_w] = (210, 40, 200)
    ok, enc = cv2.imencode(".png", img)
    assert ok
    return bytes(enc.tobytes())


def test_measure_elixir_ratio_and_non_whitelisted_config_rejection(tmp_path: Path) -> None:
    """Purple elixir bar ratio reads 0..10 approximately and unknown whitelist regions raise ValueError."""
    frame_png = _make_frame_png(0.6)
    frame_bgr = cv2.imdecode(np.frombuffer(frame_png, dtype=np.uint8), cv2.IMREAD_COLOR)
    approx = measure_elixir_from_frame(frame_bgr, CoordRegion(x=200, y=750, width=400, height=20))
    assert approx is not None
    assert 5.8 <= approx <= 6.2

    bad_coords, _ = _make_calibrated_files(
        tmp_path,
        extra_region={"king_tower_hack": {"x": 100, "y": 100, "width": 40, "height": 40}},
    )
    with pytest.raises(ValueError, match="Non-whitelisted"):
        load_webroyale_coords(bad_coords)


@pytest.mark.anyio
async def test_controller_enforces_safety_gates_whitelist_elixir_cooldown_and_kill_switch(
    tmp_path: Path,
) -> None:
    """Verify interim blocking, confirm/control gates, parser->slot->click, whitelist, elixir, and kill."""
    coords_path, deck_path = _make_calibrated_files(tmp_path)
    fake_session = _FakePlaywrightSession(_make_frame_png(0.8))  # ~8.0 approximate elixir
    controller = WebRoyaleController(
        yolo_detector=YoloCardDetector(
            session=_FakeYoloSession(class_id=48, class_name="giant", conf=0.82)
        ),
        coords_path=coords_path,
        deck_path=deck_path,
        click_cooldown_seconds=5.0,
        session_factory=lambda _u, _w, _h: fake_session,
    )

    # Default REAL_CONTROL_ENABLED must be False
    assert controller.control_enabled is False

    await controller.start()
    state = await controller.capture_and_analyze()
    assert state.running is True
    assert state.elixir_approximate == pytest.approx(8.0, abs=0.2)
    # YOLO >= 0.45 suggestion surfaced alongside deck.json without mutating configured_card
    slot1 = next(s for s in state.hand_slots if s.slot == "slot_1")
    assert slot1.configured_card == "Arrows"
    assert slot1.suggested_card == "giant"

    # 1. Interim transcript must never reach parser or trigger clicks
    interim_res = await controller.process_command(
        transcript="Play Giant at left bridge",
        is_final=False,
        confirmed=True,
    )
    assert interim_res.status == "blocked_interim"
    assert interim_res.executed is False
    assert fake_session.clicks == []

    # 2. Unconfirmed command returns awaiting_confirmation without clicks
    preview_res = await controller.process_command(
        transcript="Play Giant at left bridge",
        is_final=True,
        confirmed=False,
    )
    assert preview_res.status == "awaiting_confirmation"
    assert preview_res.slot_used == "slot_2"
    assert preview_res.target_region == "left_bridge"
    assert fake_session.clicks == []

    # 3. Confirmed command with control OFF still sends zero clicks
    blocked_off = await controller.process_command(
        transcript="Play Giant at left bridge",
        is_final=True,
        confirmed=True,
    )
    assert blocked_off.status == "blocked_control_disabled"
    assert blocked_off.executed is False
    assert fake_session.clicks == []

    # 4. Enable control explicitly -> non-whitelisted target ("outside_arena") is rejected cleanly
    controller.set_control_enabled(True)
    assert controller.control_enabled is True
    bad_target = await controller.process_command(
        transcript="Play Giant at left bridge",
        is_final=True,
        confirmed=True,
        target_override_region="outside_arena",
    )
    assert bad_target.status == "rejected_non_whitelisted_target"
    assert bad_target.executed is False
    assert fake_session.clicks == []

    # 5. Valid confirmed command executes 1 sequence (slot_2 center -> left_bridge center)
    ok_res = await controller.process_command(
        transcript="Play Giant at left bridge",
        is_final=True,
        confirmed=True,
    )
    assert ok_res.status == "executed"
    assert ok_res.executed is True
    assert ok_res.slot_used == "slot_2"
    assert ok_res.target_region == "left_bridge"
    # slot_2 (290+35, 650+45) = (325, 695); left_bridge (280+30, 380+30) = (310, 410)
    assert fake_session.clicks == [(325, 695), (310, 410)]
    assert len(ok_res.clicks_sent) == 2

    # 6. Rate limiter blocks immediate repeat action
    rate_limited = await controller.process_command(
        transcript="Play Arrows at right bridge",
        is_final=True,
        confirmed=True,
    )
    assert rate_limited.status == "blocked_rate_limited"
    assert rate_limited.executed is False
    assert len(fake_session.clicks) == 2

    # 7. Kill switch instantly forces control_enabled = False
    kill_state = controller.kill()
    assert kill_state.control_enabled is False
    assert controller.control_enabled is False

    # 8. Stop closes Playwright session cleanly
    stopped = await controller.stop()
    assert stopped.running is False
    assert fake_session.closed is True


@pytest.mark.anyio
async def test_live_game_blocks_play_when_elixir_insufficient_and_via_api(tmp_path: Path) -> None:
    """Insufficient approximate elixir blocks costly deploys and FastAPI /api/game/* enforces boundaries."""
    coords_path, deck_path = _make_calibrated_files(tmp_path)
    fake_session = _FakePlaywrightSession(_make_frame_png(0.2))  # ~2.0 approximate elixir
    controller = WebRoyaleController(
        yolo_detector=YoloCardDetector(session=_FakeYoloSession()),
        coords_path=coords_path,
        deck_path=deck_path,
        session_factory=lambda _u, _w, _h: fake_session,
    )
    controller.set_control_enabled(True)

    app.dependency_overrides[get_webroyale_controller] = lambda: controller
    try:
        client = TestClient(app)

        start_resp = client.post("/api/game/start")
        assert start_resp.status_code == 200
        assert start_resp.json()["running"] is True

        frame_resp = client.get("/api/game/frame")
        assert frame_resp.status_code == 200
        assert frame_resp.headers["content-type"] == "image/png"

        state_resp = client.get("/api/game/state")
        assert state_resp.status_code == 200
        state_json = state_resp.json()
        assert state_json["elixir_approximate"] == pytest.approx(2.0, abs=0.2)
        assert state_json["region_boxes"]["slot_1"]["x"] == 200
        assert "left_bridge" in state_json["region_boxes"]

        # Giant costs 5 > ~2.0 approximate elixir -> blocked
        cmd_resp = client.post(
            "/api/game/command",
            json={"transcript": "Play Giant at left bridge", "is_final": True, "confirmed": True},
        )
        assert cmd_resp.status_code == 200
        assert cmd_resp.json()["status"] == "blocked_insufficient_elixir"
        assert cmd_resp.json()["executed"] is False
        assert fake_session.clicks == []

        # Interim transcript via HTTP returns 400 blocked_interim
        interim_resp = client.post(
            "/api/game/command",
            json={"transcript": "Play Arrows at left bridge", "is_final": False, "confirmed": True},
        )
        assert interim_resp.status_code == 400
        assert interim_resp.json()["status"] == "blocked_interim"

        # Kill switch via HTTP turns control OFF immediately
        kill_resp = client.post("/api/game/kill")
        assert kill_resp.status_code == 200
        assert kill_resp.json()["control_enabled"] is False

        stop_resp = client.post("/api/game/stop")
        assert stop_resp.status_code == 200
        assert stop_resp.json()["running"] is False
    finally:
        app.dependency_overrides.clear()


def test_default_deck_and_uncalibrated_coords_load_cleanly() -> None:
    """Repo config/deck.json and uncalibrated config/webroyale_coords.json load safely without guessing."""
    deck = load_deck_mapping()
    assert set(deck.keys()) == {"slot_1", "slot_2", "slot_3", "slot_4"}
    coords = load_webroyale_coords()
    assert coords.calibrated is False
