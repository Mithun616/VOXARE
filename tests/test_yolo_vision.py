"""Unit, API, model-loading, and actual inference tests for YOLO11s ONNX integration."""

from __future__ import annotations

import types
from pathlib import Path
from typing import Dict

import cv2
import numpy as np
import pytest
from fastapi.testclient import TestClient

from backend.config import settings
from backend.main import app, get_execution_router, get_yolo_detector
from backend.vision.yolo_detector import (
    EXPECTED_YOLO_CLASSES,
    InvalidVisionImageError,
    YoloCardDetector,
    YoloModelInvalidError,
    YoloModelUnavailableError,
    decode_yolo_output,
    letterbox_bgr_to_yolo_tensor,
    parse_yolo_class_names,
)

ACTUAL_ONNX_PATH = Path("models/yolo/best.onnx")
SAMPLE_SCREENSHOT_02 = Path("assets/screenshots/game_screen_02.png")
SAMPLE_SCREENSHOT_01 = Path("assets/screenshots/game_screen_01.png")


def _sample_155_names_map() -> Dict[str, str]:
    names = {i: f"class_{i}" for i in range(EXPECTED_YOLO_CLASSES)}
    names[3] = "arrows"
    names[43] = "fireball"
    names[52] = "giant"
    names[149] = "witch"
    return {"names": repr(names)}


class _FakeBinding:
    def __init__(self, name: str) -> None:
        self.name = name


class _FakeYoloOnnxSession:
    def __init__(self, output_tensor: np.ndarray, metadata: Dict[str, str] | None = None) -> None:
        self._output = output_tensor
        self._meta = types.SimpleNamespace(
            custom_metadata_map=metadata if metadata is not None else _sample_155_names_map()
        )
        self.run_count = 0

    def get_inputs(self):
        return [_FakeBinding("images")]

    def get_outputs(self):
        return [_FakeBinding("output0")]

    def get_modelmeta(self):
        return self._meta

    def get_providers(self):
        return ["CPUExecutionProvider"]

    def run(self, _output_names, _feed_dict):
        self.run_count += 1
        return [self._output]


# ---------------------------------------------------------------------------
# 1. Mocked & Pure Mathematical Unit Tests
# ---------------------------------------------------------------------------


def test_parse_yolo_class_names_validates_exact_155_contiguous_classes() -> None:
    """Class metadata parser must accept 155 valid classes and reject incomplete dicts."""
    parsed = parse_yolo_class_names(_sample_155_names_map())
    assert len(parsed) == 155
    assert parsed[3] == "arrows"
    assert parsed[149] == "witch"

    with pytest.raises(YoloModelInvalidError, match="missing"):
        parse_yolo_class_names({})

    with pytest.raises(YoloModelInvalidError, match="155"):
        parse_yolo_class_names({"names": repr({0: "archers", 1: "arrows"})})


def test_letterbox_preserves_aspect_ratio_and_handles_channels_and_invalid_images() -> None:
    """Preprocessing converts BGR/BGRA/Gray to 1x3x640x640 float32 [0..1] and rejects invalid shapes."""
    bgr = np.full((1600, 720, 3), 255, dtype=np.uint8)
    tensor, tr = letterbox_bgr_to_yolo_tensor(bgr)
    assert tensor.shape == (1, 3, 640, 640)
    assert tensor.dtype == np.float32
    assert float(tensor.min()) >= 0.0 and float(tensor.max()) <= 1.0
    assert tr.orig_width == 720 and tr.orig_height == 1600
    assert tr.pad_left == (640 - 288) // 2
    assert tr.pad_top == 0

    gray = np.zeros((120, 240), dtype=np.uint8)
    t_gray, _ = letterbox_bgr_to_yolo_tensor(gray)
    assert t_gray.shape == (1, 3, 640, 640)

    with pytest.raises(InvalidVisionImageError):
        letterbox_bgr_to_yolo_tensor(None)
    with pytest.raises(InvalidVisionImageError):
        letterbox_bgr_to_yolo_tensor(np.zeros((10, 10, 5), dtype=np.uint8))


def test_decode_yolo_output_restores_coordinates_filters_confidence_and_applies_nms() -> None:
    """Decoding reverses letterbox padding/scale cleanly and suppresses overlapping same-class boxes."""
    _, tr = letterbox_bgr_to_yolo_tensor(np.zeros((1600, 720, 3), dtype=np.uint8))
    class_names = parse_yolo_class_names(_sample_155_names_map())

    # 3 anchors across [1, 159, 3]: two heavily overlapping 'witch' boxes (id=149) + one 'giant' (id=52)
    raw = np.zeros((1, 159, 3), dtype=np.float32)
    # Anchor 0: centered at x_lb=320, y_lb=320, w=80, h=120 -> conf 0.92
    raw[0, 0:4, 0] = [320.0, 320.0, 80.0, 120.0]
    raw[0, 4 + 149, 0] = 0.92
    # Anchor 1: nearly identical 'witch' box -> conf 0.70 (must be suppressed by NMS)
    raw[0, 0:4, 1] = [322.0, 321.0, 78.0, 118.0]
    raw[0, 4 + 149, 1] = 0.70
    # Anchor 2: below high threshold 0.50 (giant conf=0.35)
    raw[0, 0:4, 2] = [200.0, 200.0, 40.0, 40.0]
    raw[0, 4 + 52, 2] = 0.35

    detections_low = decode_yolo_output(
        raw, tr, class_names, conf_threshold=0.25, iou_threshold=0.45
    )
    assert len(detections_low) == 2
    assert detections_low[0].class_name == "witch"
    assert detections_low[0].confidence == pytest.approx(0.92, abs=1e-4)
    # x_lb 320 with pad_left=176 -> 144 / 0.4 = 360 center on 720px width; half-width 40/0.4 = 100 -> 260..460
    assert detections_low[0].bbox.x1 == 260
    assert detections_low[0].bbox.x2 == 460

    detections_high = decode_yolo_output(
        raw, tr, class_names, conf_threshold=0.50, iou_threshold=0.45
    )
    assert len(detections_high) == 1
    assert detections_high[0].class_name == "witch"

    detections_empty = decode_yolo_output(
        raw, tr, class_names, conf_threshold=0.99, iou_threshold=0.45
    )
    assert detections_empty == []


def test_missing_or_corrupt_yolo_model_reports_unavailable_without_crashing(tmp_path: Path) -> None:
    """Missing ONNX or corrupt bytes should yield clear error status and never crash."""
    missing = tmp_path / "does_not_exist.onnx"
    det_missing = YoloCardDetector(model_path=missing)
    st_missing = det_missing.get_status()
    assert st_missing.available is False
    assert "not found" in st_missing.message.lower()

    with pytest.raises(YoloModelUnavailableError):
        det_missing.detect_bgr(np.zeros((100, 100, 3), dtype=np.uint8))

    bad_file = tmp_path / "corrupt.onnx"
    bad_file.write_bytes(b"not-a-valid-onnx-protobuf")
    det_bad = YoloCardDetector(model_path=bad_file)
    st_bad = det_bad.get_status()
    assert st_bad.available is False


def test_yolo_detector_caches_session_across_multiple_calls() -> None:
    """YoloCardDetector must reuse a single loaded session instead of reloading per request."""
    raw = np.zeros((1, 159, 2), dtype=np.float32)
    fake_sess = _FakeYoloOnnxSession(raw)
    detector = YoloCardDetector(session=fake_sess)
    img = np.zeros((240, 320, 3), dtype=np.uint8)

    res1 = detector.detect_bgr(img, conf_threshold=0.25)
    res2 = detector.detect_bgr(img, conf_threshold=0.25)
    assert res1.success is True
    assert res1.detections == []
    assert res2.detections == []
    assert fake_sess.run_count == 2


def test_vision_api_endpoints_and_safety_boundary(tmp_path: Path) -> None:
    """API endpoint handles mocked detections, empty images, missing model, and preserves MockArena."""
    raw = np.zeros((1, 159, 1), dtype=np.float32)
    raw[0, 0:4, 0] = [320.0, 320.0, 100.0, 100.0]
    raw[0, 4 + 43, 0] = 0.88  # 'fireball'
    fake_detector = YoloCardDetector(session=_FakeYoloOnnxSession(raw))

    # Build a small valid PNG in memory
    ok_encode, png_buf = cv2.imencode(".png", np.zeros((480, 640, 3), dtype=np.uint8))
    assert ok_encode is True
    png_bytes = png_buf.tobytes()

    router = get_execution_router()
    before_state = router.arena.get_state().model_dump()

    app.dependency_overrides[get_yolo_detector] = lambda: fake_detector
    try:
        client = TestClient(app)

        status_resp = client.get("/api/vision/status")
        assert status_resp.status_code == 200
        assert status_resp.json()["available"] is True
        assert status_resp.json()["num_classes"] == 155

        detect_resp = client.post(
            "/api/vision/detect-cards?conf_threshold=0.50",
            files={"file": ("screen.png", png_bytes, "image/png")},
        )
        assert detect_resp.status_code == 200
        body = detect_resp.json()
        assert body["success"] is True
        assert body["model"] == "YOLO11s"
        assert body["image_width"] == 640
        assert body["image_height"] == 480
        assert len(body["detections"]) == 1
        assert body["detections"][0]["class_name"] == "fireball"
        assert body["detections"][0]["confidence"] == pytest.approx(0.88, abs=1e-4)

        # Invalid bytes -> 400
        bad_resp = client.post(
            "/api/vision/detect-cards",
            files={"file": ("broken.png", b"not-an-image", "image/png")},
        )
        assert bad_resp.status_code == 400

        # Empty file -> 400
        empty_resp = client.post(
            "/api/vision/detect-cards",
            files={"file": ("empty.png", b"", "image/png")},
        )
        assert empty_resp.status_code == 400
    finally:
        app.dependency_overrides.clear()

    # Safety boundary: vision detection MUST NEVER mutate MockArena state
    after_state = router.arena.get_state().model_dump()
    assert after_state["elixir"] == before_state["elixir"]
    assert after_state["hand"] == before_state["hand"]
    assert after_state["action_history"] == before_state["action_history"]

    # Missing model via dependency override -> 503
    missing_detector = YoloCardDetector(model_path=tmp_path / "missing.onnx")
    app.dependency_overrides[get_yolo_detector] = lambda: missing_detector
    try:
        client = TestClient(app)
        resp_503 = client.post(
            "/api/vision/detect-cards",
            files={"file": ("screen.png", png_bytes, "image/png")},
        )
        assert resp_503.status_code == 503
        assert resp_503.json()["success"] is False
        assert resp_503.json()["model_status"] == "model_missing"
    finally:
        app.dependency_overrides.clear()


# ---------------------------------------------------------------------------
# 2. Real ONNX Model Loading & Metadata Tests (models/yolo/best.onnx)
# ---------------------------------------------------------------------------


@pytest.mark.skipif(
    not ACTUAL_ONNX_PATH.is_file(),
    reason="Local models/yolo/best.onnx not present in environment.",
)
def test_real_yolo11s_onnx_model_loads_and_verifies_155_classes() -> None:
    """Actual ONNX model loads on CPUExecutionProvider with 155 embedded classes."""
    detector = YoloCardDetector(model_path=settings.yolo_model_path)
    status = detector.get_status()
    assert status.available is True
    assert status.provider == "CPUExecutionProvider"
    assert status.num_classes == 155
    assert status.input_size == (640, 640)


# ---------------------------------------------------------------------------
# 3. Actual End-to-End ONNX Inference on Real Screenshots
# ---------------------------------------------------------------------------


@pytest.mark.skipif(
    not (
        ACTUAL_ONNX_PATH.is_file()
        and SAMPLE_SCREENSHOT_02.is_file()
        and SAMPLE_SCREENSHOT_01.is_file()
    ),
    reason="Local best.onnx or bundled sample screenshots missing.",
)
def test_real_yolo11s_onnx_inference_on_bundled_screenshots() -> None:
    """Run actual CPUExecutionProvider inference against bundled Clash Royale screenshots."""
    detector = YoloCardDetector(model_path=ACTUAL_ONNX_PATH)

    img2 = cv2.imread(str(SAMPLE_SCREENSHOT_02))
    assert img2 is not None
    res2 = detector.detect_bgr(img2, conf_threshold=0.25, iou_threshold=0.45)
    assert res2.success is True
    assert res2.model_status == "ready"
    assert res2.image_width == 720 and res2.image_height == 1600
    assert res2.inference_ms > 0.0
    assert len(res2.detections) >= 1
    for det in res2.detections:
        assert 0 <= det.class_id < 155
        assert 0.25 <= det.confidence <= 1.0
        assert 0 <= det.bbox.x1 < det.bbox.x2 <= 720
        assert 0 <= det.bbox.y1 < det.bbox.y2 <= 1600

    # game_screen_01 has no detections above 0.25 confidence and should cleanly return empty list
    img1 = cv2.imread(str(SAMPLE_SCREENSHOT_01))
    assert img1 is not None
    res1 = detector.detect_bgr(img1, conf_threshold=0.25, iou_threshold=0.45)
    assert res1.success is True
    assert res1.detections == []


def test_synthetic_known_box_letterbox_coordinate_restoration() -> None:
    """Verify forward letterbox + un-padding restores exact pixel coordinates on portrait and landscape frames."""
    names = {i: f"class_{i}" for i in range(EXPECTED_YOLO_CLASSES)}
    names[98] = "mortar"

    for orig_w, orig_h, known_box in (
        (720, 1600, (120, 340, 360, 780)),
        (1920, 1080, (240, 180, 780, 620)),
    ):
        synth = np.zeros((orig_h, orig_w, 3), dtype=np.uint8)
        kx1, ky1, kx2, ky2 = known_box
        cv2.rectangle(synth, (kx1, ky1), (kx2, ky2), (255, 255, 255), thickness=3)

        _, transform = letterbox_bgr_to_yolo_tensor(synth, target_size=640)
        cx_lb = ((kx1 + kx2) / 2.0) * transform.scale_x + transform.pad_left
        cy_lb = ((ky1 + ky2) / 2.0) * transform.scale_y + transform.pad_top
        bw_lb = (kx2 - kx1) * transform.scale_x
        bh_lb = (ky2 - ky1) * transform.scale_y

        raw = np.zeros((1, 4 + EXPECTED_YOLO_CLASSES, 1), dtype=np.float32)
        raw[0, :4, 0] = [cx_lb, cy_lb, bw_lb, bh_lb]
        raw[0, 4 + 98, 0] = 0.91

        decoded = decode_yolo_output(raw, transform, names, conf_threshold=0.25)
        assert len(decoded) == 1
        assert decoded[0].class_name == "mortar"
        assert decoded[0].confidence == pytest.approx(0.91, abs=1e-4)
        assert (
            decoded[0].bbox.x1,
            decoded[0].bbox.y1,
            decoded[0].bbox.x2,
            decoded[0].bbox.y2,
        ) == known_box
