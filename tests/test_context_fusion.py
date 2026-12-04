"""Tests for Phase 7 Voice + Vision Context Fusion (unit, API, safety, and real ONNX inference)."""

from __future__ import annotations

import types
from pathlib import Path
from typing import List, Optional

import cv2
import numpy as np
import pytest
from fastapi.testclient import TestClient

from backend.fusion import fuse_voice_and_vision_context
from backend.main import app, get_execution_router, get_yolo_detector
from backend.models.engine import ExecutionMode
from backend.models.fusion import AmbiguityStatus, ContextMatchStatus, FusionIntentKind
from backend.models.vision import BoundingBox, CardDetection, CardDetectionResponse
from backend.vision.yolo_detector import YoloCardDetector

ACTUAL_ONNX_PATH = Path("models/yolo/best.onnx")
SAMPLE_SCREENSHOT_02 = Path("assets/screenshots/game_screen_02.png")


def _make_vision_response(
    detections: Optional[List[CardDetection]] = None,
    width: int = 720,
    height: int = 1600,
    conf_threshold: float = 0.25,
) -> CardDetectionResponse:
    dets = detections if detections is not None else []
    return CardDetectionResponse(
        success=True,
        model="YOLO11s",
        model_status="ready",
        image_width=width,
        image_height=height,
        preprocess_ms=5.0,
        inference_ms=40.0,
        postprocess_ms=4.0,
        total_ms=49.0,
        conf_threshold=conf_threshold,
        iou_threshold=0.45,
        detections=dets,
        message=f"Detected {len(dets)} object(s).",
    )


def test_identify_and_locate_matched_objects_keep_separate_confidences() -> None:
    """Identify/locate queries report detection bbox & keep speech vs vision confidence separate."""
    vision = _make_vision_response(
        [
            CardDetection(
                class_name="witch",
                class_id=147,
                confidence=0.912,
                bbox=BoundingBox(x1=80, y1=500, x2=200, y2=650),
            )
        ]
    )

    ident = fuse_voice_and_vision_context(
        transcript="What card is detected in the screenshot?",
        vision_result=vision,
        asr_confidence=0.88,
    )
    assert ident.intent_kind == FusionIntentKind.IDENTIFY_DETECTED
    assert ident.context_match_status == ContextMatchStatus.IDENTIFIED
    assert ident.ambiguity_status == AmbiguityStatus.CLEAR
    assert ident.speech_confidence == 0.88
    assert ident.detection_confidence == 0.912
    assert ident.executable_in_mock_arena is False
    assert "witch" in ident.validation_explanation.lower()

    loc = fuse_voice_and_vision_context(
        transcript="Where is Witch?",
        vision_result=vision,
        asr_confidence=0.84,
    )
    assert loc.intent_kind == FusionIntentKind.LOCATE_OBJECT
    assert loc.context_match_status == ContextMatchStatus.MATCHED
    assert loc.relevant_detections[0].horizontal_side == "left"
    assert loc.executable_in_mock_arena is False


def test_object_not_detected_and_empty_detections_handled_honestly() -> None:
    """Missing spoken cards or empty detection arrays must never be fabricated."""
    vision_with_mortar = _make_vision_response(
        [
            CardDetection(
                class_name="mortar",
                class_id=98,
                confidence=0.65,
                bbox=BoundingBox(x1=10, y1=100, x2=300, y2=400),
            )
        ]
    )
    missing_card = fuse_voice_and_vision_context(
        transcript="Where is Hog Rider?",
        vision_result=vision_with_mortar,
    )
    assert missing_card.context_match_status == ContextMatchStatus.NOT_DETECTED
    assert missing_card.detection_confidence is None
    assert "not detected" in missing_card.validation_explanation.lower()
    assert missing_card.confirmation_required is True

    empty_vision = _make_vision_response([])
    empty_res = fuse_voice_and_vision_context(
        transcript="Play Fireball on the left lane",
        vision_result=empty_vision,
        execution_mode=ExecutionMode.MOCK_ARENA,
    )
    assert empty_res.context_match_status == ContextMatchStatus.NO_VISUAL_DETECTIONS
    assert empty_res.executable_in_mock_arena is False
    assert empty_res.confirmation_required is True


def test_low_confidence_detection_is_never_treated_as_certain_fact() -> None:
    """Detections below visual certainty threshold require confirmation and block auto-accept."""
    low_vision = _make_vision_response(
        [
            CardDetection(
                class_name="skeleton-barrel-evo",
                class_id=125,
                confidence=0.2533,
                bbox=BoundingBox(x1=130, y1=1373, x2=707, y2=1589),
            )
        ]
    )
    res = fuse_voice_and_vision_context(
        transcript="Where is skeleton-barrel-evo?",
        vision_result=low_vision,
    )
    assert res.context_match_status == ContextMatchStatus.LOW_CONFIDENCE_VISUAL
    assert res.ambiguity_status == AmbiguityStatus.UNCERTAIN_DETECTION
    assert res.confirmation_required is True
    assert res.executable_in_mock_arena is False


def test_ambiguous_card_family_and_variant_mismatch_require_clarification() -> None:
    """Spoken partial family ('goblin') or variant mismatch ('witch' vs 'night-witch') blocks execution."""
    night_witch_vision = _make_vision_response(
        [
            CardDetection(
                class_name="night-witch",
                class_id=104,
                confidence=0.82,
                bbox=BoundingBox(x1=100, y1=200, x2=220, y2=340),
            )
        ]
    )
    res_goblin = fuse_voice_and_vision_context(
        transcript="Play goblin on the left lane",
        vision_result=night_witch_vision,
        execution_mode=ExecutionMode.MOCK_ARENA,
    )
    assert res_goblin.context_match_status == ContextMatchStatus.AMBIGUOUS_REFERENCE
    assert res_goblin.ambiguity_status == AmbiguityStatus.AMBIGUOUS
    assert res_goblin.executable_in_mock_arena is False

    res_witch = fuse_voice_and_vision_context(
        transcript="Where is Witch?",
        vision_result=night_witch_vision,
    )
    assert res_witch.context_match_status == ContextMatchStatus.AMBIGUOUS_REFERENCE
    assert res_witch.relevant_detections[0].match_kind == "variant_mismatch"
    assert res_witch.confirmation_required is True


def test_conflicting_voice_and_vision_side_flags_context_conflict() -> None:
    """When voice says right lane while visual object is strictly left, fusion flags conflict."""
    left_giant = _make_vision_response(
        [
            CardDetection(
                class_name="giant",
                class_id=48,
                confidence=0.89,
                bbox=BoundingBox(x1=60, y1=600, x2=200, y2=780),
            )
        ]
    )
    res = fuse_voice_and_vision_context(
        transcript="Deploy Giant on the right lane",
        vision_result=left_giant,
        asr_confidence=0.91,
        execution_mode=ExecutionMode.MOCK_ARENA,
    )
    assert res.context_match_status == ContextMatchStatus.CONTEXT_CONFLICT
    assert res.ambiguity_status == AmbiguityStatus.CONFLICT
    assert res.confirmation_required is True
    assert res.executable_in_mock_arena is False


def test_unfinalized_and_empty_transcripts_never_reach_parser_or_executor() -> None:
    """Interim transcripts (is_final_transcript=False) must be blocked before parsing."""
    vision = _make_vision_response([])
    interim_res = fuse_voice_and_vision_context(
        transcript="Deploy Giant at the left bridge",
        vision_result=vision,
        is_final_transcript=False,
        execution_mode=ExecutionMode.MOCK_ARENA,
    )
    assert interim_res.context_match_status == ContextMatchStatus.UNFINALIZED_OR_EMPTY_TRANSCRIPT
    assert interim_res.parsed_command is None
    assert interim_res.executable_in_mock_arena is False
    assert interim_res.confirmation_required is True


def test_fusion_api_endpoint_safety_invalid_image_and_mock_arena_isolation() -> None:
    """POST /api/fusion/analyze checks invalid PNGs, blocks interim transcripts, and leaves MockArena intact."""
    ok, png_buf = cv2.imencode(".png", np.zeros((480, 640, 3), dtype=np.uint8))
    assert ok is True
    png_bytes = png_buf.tobytes()

    raw = np.zeros((1, 159, 1), dtype=np.float32)
    raw[0, 0:4, 0] = [180.0, 320.0, 80.0, 80.0]
    raw[0, 4 + 48, 0] = 0.85  # giant

    fake_meta = types.SimpleNamespace(
        custom_metadata_map={
            "names": repr({i: "giant" if i == 48 else f"c{i}" for i in range(155)})
        }
    )

    class _FakeSess:
        def get_inputs(self):
            return [types.SimpleNamespace(name="images")]

        def get_outputs(self):
            return [types.SimpleNamespace(name="output0")]

        def get_modelmeta(self):
            return fake_meta

        def get_providers(self):
            return ["CPUExecutionProvider"]

        def run(self, _outs, _feed):
            return [raw]

    fake_det = YoloCardDetector(session=_FakeSess())
    router = get_execution_router()
    before = router.arena.get_state().model_dump()

    app.dependency_overrides[get_yolo_detector] = lambda: fake_det
    try:
        client = TestClient(app)

        # Invalid image -> 400
        bad_resp = client.post(
            "/api/fusion/analyze",
            data={"transcript": "What card is detected?"},
            files={"file": ("bad.png", b"corrupt", "image/png")},
        )
        assert bad_resp.status_code == 400

        # Interim blocked cleanly -> parsed_command is None
        interim_resp = client.post(
            "/api/fusion/analyze",
            data={"transcript": "Play Fireball on the left lane", "is_final": "false"},
            files={"file": ("ok.png", png_bytes, "image/png")},
        )
        assert interim_resp.status_code == 200
        assert interim_resp.json()["context_match_status"] == "unfinalized_or_empty_transcript"
        assert interim_resp.json()["parsed_command"] is None

        # Valid fused analysis in MOCK_ARENA still must NOT auto-execute MockArena
        fused_resp = client.post(
            "/api/fusion/analyze",
            data={
                "transcript": "Where is Giant?",
                "is_final": "true",
                "execution_mode": "mock_arena",
            },
            files={"file": ("ok.png", png_bytes, "image/png")},
        )
        assert fused_resp.status_code == 200
        fused_body = fused_resp.json()
        assert fused_body["context_match_status"] == "matched"
        assert fused_body["confirmation_required"] is True
        assert fused_body["executable_in_mock_arena"] is False
    finally:
        app.dependency_overrides.clear()

    after = router.arena.get_state().model_dump()
    assert after["elixir"] == before["elixir"]
    assert after["hand"] == before["hand"]
    assert after["action_history"] == before["action_history"]


@pytest.mark.skipif(
    not (ACTUAL_ONNX_PATH.is_file() and SAMPLE_SCREENSHOT_02.is_file()),
    reason="Local best.onnx or sample screenshot missing.",
)
def test_real_onnx_voice_vision_fusion_on_game_screen_02() -> None:
    """Run actual YOLO11s ONNX detection on game_screen_02.png fused with voice queries."""
    detector = YoloCardDetector(model_path=ACTUAL_ONNX_PATH)
    img2 = cv2.imread(str(SAMPLE_SCREENSHOT_02))
    assert img2 is not None

    vision_res = detector.detect_bgr(img2, conf_threshold=0.25, iou_threshold=0.45)
    assert len(vision_res.detections) >= 1

    # Grounded match against actual 'mortar' detection (~0.6476 conf)
    mortar_res = fuse_voice_and_vision_context(
        transcript="Where is Mortar?",
        vision_result=vision_res,
        asr_confidence=0.90,
    )
    assert mortar_res.context_match_status == ContextMatchStatus.MATCHED
    assert mortar_res.detection_confidence is not None
    assert mortar_res.detection_confidence >= 0.45
    assert mortar_res.speech_confidence == 0.90
    assert mortar_res.confirmation_required is True

    # Identify all detections
    ident_res = fuse_voice_and_vision_context(
        transcript="What cards are detected in this screenshot?",
        vision_result=vision_res,
    )
    assert ident_res.context_match_status == ContextMatchStatus.IDENTIFIED
    assert "mortar" in ident_res.validation_explanation.lower()
