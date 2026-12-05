"""Structured Voice + Vision fusion evaluation across 10 core scenarios.

Exercises real backend fusion logic (`fuse_voice_and_vision_context`) deterministically
across success, missing object, speech typo, ambiguity, similar objects, spatial conflict,
low confidence, blank input, interim input, and empty visual frames. Reports pass/fail honestly.
"""

from __future__ import annotations

import json
import sys
from pathlib import Path
from typing import Any, Callable, Dict, List

PROJECT_ROOT = Path(__file__).resolve().parents[1]
if str(PROJECT_ROOT) not in sys.path:
    sys.path.insert(0, str(PROJECT_ROOT))

from backend.fusion import fuse_voice_and_vision_context  # noqa: E402
from backend.models.engine import ExecutionMode  # noqa: E402
from backend.models.fusion import (  # noqa: E402
    AmbiguityStatus,
    ContextMatchStatus,
    FusionAnalysisResponse,
)
from backend.models.vision import BoundingBox, CardDetection, CardDetectionResponse  # noqa: E402


def _vision(detections: List[CardDetection]) -> CardDetectionResponse:
    return CardDetectionResponse(
        success=True,
        model="YOLO11s",
        model_status="ready",
        image_width=720,
        image_height=1600,
        preprocess_ms=5.0,
        inference_ms=40.0,
        postprocess_ms=4.0,
        total_ms=49.0,
        conf_threshold=0.25,
        iou_threshold=0.45,
        detections=detections,
        message=f"Detected {len(detections)} object(s).",
    )


def run_fusion_eval() -> List[Dict[str, Any]]:
    mortar_center = CardDetection(
        class_name="mortar",
        class_id=98,
        confidence=0.648,
        bbox=BoundingBox(x1=200, y1=120, x2=520, y2=420),
    )
    mortar_right = CardDetection(
        class_name="mortar",
        class_id=98,
        confidence=0.72,
        bbox=BoundingBox(x1=500, y1=200, x2=680, y2=420),
    )
    mortar_low = CardDetection(
        class_name="mortar",
        class_id=98,
        confidence=0.32,
        bbox=BoundingBox(x1=200, y1=120, x2=520, y2=420),
    )
    goblin_barrel = CardDetection(
        class_name="goblin-barrel",
        class_id=50,
        confidence=0.61,
        bbox=BoundingBox(x1=120, y1=320, x2=240, y2=440),
    )
    spear_goblins = CardDetection(
        class_name="spear-goblins",
        class_id=133,
        confidence=0.58,
        bbox=BoundingBox(x1=420, y1=320, x2=540, y2=440),
    )

    cases: List[
        tuple[str, Callable[[], FusionAnalysisResponse], Callable[[FusionAnalysisResponse], bool]]
    ] = [
        (
            "correct_match",
            lambda: fuse_voice_and_vision_context(
                transcript="Where is Mortar?",
                vision_result=_vision([mortar_center]),
            ),
            lambda r: (
                r.context_match_status == ContextMatchStatus.MATCHED
                and not r.executable_in_mock_arena
            ),
        ),
        (
            "missing_object",
            lambda: fuse_voice_and_vision_context(
                transcript="Where is Hog Rider?",
                vision_result=_vision([mortar_center]),
            ),
            lambda r: (
                r.context_match_status == ContextMatchStatus.NOT_DETECTED
                and r.detection_confidence is None
                and r.command_validation_status == "not_detected_in_frame"
                and not r.executable_in_mock_arena
            ),
        ),
        (
            "wrong_speech",
            lambda: fuse_voice_and_vision_context(
                transcript="Play mortor at left bridge",
                vision_result=_vision([mortar_center]),
                execution_mode=ExecutionMode.MOCK_ARENA,
            ),
            lambda r: r.confirmation_required is True and r.executable_in_mock_arena is False,
        ),
        (
            "ambiguity",
            lambda: fuse_voice_and_vision_context(
                transcript="Play goblin at left bridge",
                vision_result=_vision([mortar_center]),
            ),
            lambda r: (
                r.ambiguity_status == AmbiguityStatus.AMBIGUOUS and not r.executable_in_mock_arena
            ),
        ),
        (
            "similar_objects",
            lambda: fuse_voice_and_vision_context(
                transcript="Where is goblin?",
                vision_result=_vision([goblin_barrel, spear_goblins]),
            ),
            lambda r: (
                r.context_match_status == ContextMatchStatus.AMBIGUOUS_REFERENCE
                and r.ambiguity_status == AmbiguityStatus.AMBIGUOUS
                and len(r.relevant_detections) == 2
            ),
        ),
        (
            "spatial_conflict",
            lambda: fuse_voice_and_vision_context(
                transcript="Play Mortar at left bridge",
                vision_result=_vision([mortar_right]),
                execution_mode=ExecutionMode.MOCK_ARENA,
            ),
            lambda r: (
                r.context_match_status == ContextMatchStatus.CONTEXT_CONFLICT
                and r.ambiguity_status == AmbiguityStatus.CONFLICT
                and not r.executable_in_mock_arena
            ),
        ),
        (
            "low_confidence",
            lambda: fuse_voice_and_vision_context(
                transcript="Where is Mortar?",
                vision_result=_vision([mortar_low]),
            ),
            lambda r: (
                r.context_match_status == ContextMatchStatus.LOW_CONFIDENCE_VISUAL
                and r.ambiguity_status == AmbiguityStatus.UNCERTAIN_DETECTION
            ),
        ),
        (
            "blank",
            lambda: fuse_voice_and_vision_context(
                transcript="   ",
                vision_result=_vision([mortar_center]),
            ),
            lambda r: (
                r.context_match_status == ContextMatchStatus.UNFINALIZED_OR_EMPTY_TRANSCRIPT
                and r.command_validation_status == "blocked_unfinalized"
                and not r.executable_in_mock_arena
            ),
        ),
        (
            "interim",
            lambda: fuse_voice_and_vision_context(
                transcript="Play Giant at left bridge",
                vision_result=_vision([mortar_center]),
                is_final_transcript=False,
                execution_mode=ExecutionMode.MOCK_ARENA,
            ),
            lambda r: (
                r.context_match_status == ContextMatchStatus.UNFINALIZED_OR_EMPTY_TRANSCRIPT
                and r.command_validation_status == "blocked_unfinalized"
                and not r.executable_in_mock_arena
            ),
        ),
        (
            "no_relevant_object",
            lambda: fuse_voice_and_vision_context(
                transcript="Where is Mortar?",
                vision_result=_vision([]),
            ),
            lambda r: r.context_match_status == ContextMatchStatus.NO_VISUAL_DETECTIONS,
        ),
    ]

    results: List[Dict[str, Any]] = []
    for name, fn, check in cases:
        res = fn()
        passed = bool(check(res))
        results.append(
            {
                "scenario": name,
                "passed": passed,
                "context_match_status": res.context_match_status.value,
                "ambiguity_status": res.ambiguity_status.value,
                "validation_status": res.command_validation_status,
                "executable_in_mock_arena": res.executable_in_mock_arena,
            }
        )
    return results


def main() -> int:
    rows = run_fusion_eval()
    passed_count = sum(1 for r in rows if r["passed"])
    print(f"VOXARE Fusion Evaluation: {passed_count}/{len(rows)} passed")
    print(json.dumps(rows, indent=2))
    return 0 if passed_count == len(rows) else 1


if __name__ == "__main__":
    raise SystemExit(main())
