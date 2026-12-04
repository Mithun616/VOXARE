"""Deterministic Voice + Vision Context Fusion service for VOXARE (Phase 7).

Combines a finalized speech transcript with real YOLO11s ONNX detection outputs and
existing command/decision validation rules. Preserves speech confidence and object
detection confidence separately, never invents visual objects, never treats low-confidence
detections as certain facts, and always preserves Mock Arena / Advisory safety gates.
"""

from __future__ import annotations

import re
import time
from typing import Dict, List, Optional, Sequence, Tuple

from backend.commands.intent_parser import (
    CARD_ALIASES,
    extract_location_from_text,
    parse_gaming_command,
)
from backend.engine.decision_engine import validate_command_sequence
from backend.models.commands import (
    CommandActionType,
    CommandParseResponse,
    ParsingStatus,
    TargetSide,
)
from backend.models.engine import ExecutionMode, GameStateSnapshot
from backend.models.fusion import (
    AmbiguityStatus,
    ContextMatchStatus,
    FusionAnalysisResponse,
    FusionIntentKind,
    FusionLatencyMetrics,
    MatchedVisualObject,
)
from backend.models.vision import CardDetection, CardDetectionResponse

VISUAL_CERTAINTY_THRESHOLD = 0.45

_IDENTIFY_QUERY_RE = re.compile(
    r"\b(?:what|which|identify|name|show|describe)\b.*\b(?:card|cards|unit|units|object|objects|detected|screen|see|visible)\b"
    r"|\bidentify\b|\bwhat(?:'s| is) (?:on|in) (?:the )?(?:screen|screenshot)\b",
    flags=re.IGNORECASE,
)

_LOCATE_QUERY_RE = re.compile(
    r"\b(?:where\s+is|locate|find|position\s+of)\b",
    flags=re.IGNORECASE,
)

_AMBIGUOUS_VISUAL_FAMILIES: Dict[str, str] = {
    "goblin": "Multiple Goblin card/unit classes exist (goblin-barrel, goblins, spear-goblins, goblin-giant, etc.).",
    "skeleton": "Multiple Skeleton card/unit classes exist (skeleton-army, skeleton-barrel, skeletons, skeleton-king, etc.).",
    "dragon": "Multiple Dragon card/unit classes exist (baby-dragon, inferno-dragon, electro-dragon, skeleton-dragons).",
    "pekka": "Clarify 'Mini P.E.K.K.A' vs 'P.E.K.K.A'.",
    "p.e.k.k.a": "Clarify 'Mini P.E.K.K.A' vs 'P.E.K.K.A'.",
    "spirit": "Multiple Spirit card classes exist (ice-spirit, fire-spirit, heal-spirit, electro-spirit).",
    "wiz": "Incomplete reference 'wiz'; specify Wizard, Ice Wizard, or Electro Wizard.",
}


def normalize_class_label(label: str) -> str:
    """Normalize card/YOLO class labels for exact deterministic comparison."""
    cleaned = re.sub(r"[-_.]+", " ", label.strip().lower())
    return re.sub(r"\s+", " ", cleaned)


def _describe_spatial_region(
    det: CardDetection,
    image_width: int,
    image_height: int,
) -> Tuple[str, str]:
    """Derive honest horizontal side and vertical arena band from bbox center."""
    if image_width <= 0 or image_height <= 0:
        return "unknown", "unknown area"

    cx = (det.bbox.x1 + det.bbox.x2) / (2.0 * float(image_width))
    cy = (det.bbox.y1 + det.bbox.y2) / (2.0 * float(image_height))

    if cx < 0.42:
        side = "left"
    elif cx > 0.58:
        side = "right"
    else:
        side = "center"

    if cy >= 0.80:
        band = "card hand HUD"
    elif cy < 0.36:
        band = "opponent upper arena"
    elif cy <= 0.54:
        band = "river / bridge band"
    else:
        band = "player lower arena"

    return side, f"{side} ({band})"


def _to_matched_object(
    det: CardDetection,
    image_width: int,
    image_height: int,
    match_kind: str,
) -> MatchedVisualObject:
    side, region_desc = _describe_spatial_region(det, image_width, image_height)
    return MatchedVisualObject(
        class_name=det.class_name,
        class_id=det.class_id,
        detection_confidence=det.confidence,
        bbox=det.bbox,
        spatial_region=region_desc,
        horizontal_side=side,
        match_kind=match_kind,
    )


def _extract_spoken_card_query(
    transcript: str,
    available_class_names: Sequence[str] | List[str],
) -> Tuple[Optional[str], Optional[str]]:
    """Extract an unambiguous card/class reference or report ambiguous family mentions.

    Returns (resolved_normalized_name_or_canonical, ambiguity_reason_if_any).
    Never guesses when a partial word matches multiple card variants.
    """
    lowered = transcript.lower()

    # 1. Check multi-word / canonical aliases longest-first
    for alias in sorted(CARD_ALIASES.keys(), key=len, reverse=True):
        if re.search(rf"\b{re.escape(alias)}\b", lowered):
            return CARD_ALIASES[alias], None

    # 2. Check exact normalized YOLO class names longest-first (excluding ambiguous single stems)
    normalized_yolo = {normalize_class_label(c): c for c in available_class_names}
    for norm_cls in sorted(normalized_yolo.keys(), key=len, reverse=True):
        if len(norm_cls) >= 3 and re.search(
            rf"\b{re.escape(norm_cls)}\b", normalize_class_label(lowered)
        ):
            return normalized_yolo[norm_cls], None

    # 3. Explicitly detect ambiguous partial stems ("goblin", "skeleton", "dragon", etc.)
    for stem, reason in _AMBIGUOUS_VISUAL_FAMILIES.items():
        if re.search(rf"\b{re.escape(stem)}\b", lowered):
            return None, reason

    return None, None


def _match_detections_to_target(
    target_name: str,
    detections: List[CardDetection],
) -> Tuple[List[CardDetection], List[CardDetection]]:
    """Return (exact_matches, related_variant_matches) without silently promoting variants."""
    target_norm = normalize_class_label(target_name)
    exact: List[CardDetection] = []
    variants: List[CardDetection] = []

    for det in detections:
        det_norm = normalize_class_label(det.class_name)
        if det_norm == target_norm:
            exact.append(det)
        elif target_norm in det_norm.split() or det_norm.startswith(f"{target_norm} "):
            variants.append(det)

    return exact, variants


def _best_confidence(objs: List[MatchedVisualObject]) -> Optional[float]:
    if not objs:
        return None
    return round(max(o.detection_confidence for o in objs), 4)


def fuse_voice_and_vision_context(
    transcript: str,
    vision_result: CardDetectionResponse,
    is_final_transcript: bool = True,
    asr_confidence: Optional[float] = None,
    execution_mode: ExecutionMode = ExecutionMode.ADVISORY_ONLY,
    arena_snapshot: Optional[GameStateSnapshot] = None,
    confirm_proposed: bool = False,
    visual_certainty_threshold: float = VISUAL_CERTAINTY_THRESHOLD,
) -> FusionAnalysisResponse:
    """Fuse finalized speech intent with verified YOLO11s screenshot detections safely."""
    t_fusion_start = time.perf_counter()
    raw = transcript.strip()
    vision_ms = float(vision_result.inference_ms)

    # Guard 1: Unfinalized or empty transcripts must never reach the command parser or executor.
    if not is_final_transcript or not raw:
        fusion_ms = round((time.perf_counter() - t_fusion_start) * 1000.0, 3)
        reason = (
            "Interim or unfinalized speech transcript rejected; wait for final speech before parsing."
            if not is_final_transcript
            else "Empty voice transcript; speak or enter a finalized command."
        )
        return FusionAnalysisResponse(
            success=True,
            original_transcript=raw,
            is_final_transcript=is_final_transcript,
            speech_confidence=asr_confidence,
            detection_confidence=None,
            intent_kind=FusionIntentKind.UNFINALIZED,
            parsed_command=None,
            vision_summary=vision_result,
            relevant_detections=[],
            context_match_status=ContextMatchStatus.UNFINALIZED_OR_EMPTY_TRANSCRIPT,
            ambiguity_status=AmbiguityStatus.UNRECOGNIZED,
            command_validation_status="blocked_unfinalized",
            validation_explanation=reason,
            confirmation_required=True,
            executable_in_mock_arena=False,
            execution_mode=execution_mode,
            stage_latency_ms=FusionLatencyMetrics(
                vision_ms=vision_ms,
                parse_ms=0.0,
                fusion_ms=fusion_ms,
                total_ms=round(vision_ms + fusion_ms, 2),
            ),
        )

    # Parse finalized transcript cleanly through VOXARE's existing deterministic parser.
    t_parse0 = time.perf_counter()
    parsed = parse_gaming_command(raw, asr_confidence=asr_confidence)
    parse_ms = round((time.perf_counter() - t_parse0) * 1000.0, 3)

    detections = list(vision_result.detections)
    img_w = vision_result.image_width
    img_h = vision_result.image_height
    all_detected_summary = [_to_matched_object(d, img_w, img_h, "summary") for d in detections]

    detected_names = [d.class_name for d in detections]
    spoken_target, family_ambiguity_reason = _extract_spoken_card_query(raw, detected_names)
    _, spoken_side, spoken_loc_phrase, _ = extract_location_from_text(raw)

    is_identify = bool(_IDENTIFY_QUERY_RE.search(raw)) and parsed.status in {
        ParsingStatus.UNRECOGNIZED,
        ParsingStatus.AMBIGUOUS,
    }
    is_locate = bool(_LOCATE_QUERY_RE.search(raw))

    # Case A: Screenshot contains zero detections -> explain honestly regardless of voice intent.
    if not detections:
        if parsed.actions and parsed.actions[0].action == CommandActionType.SAVE_ELIXIR:
            val_status = _evaluate_validation_status(
                parsed, execution_mode, arena_snapshot, confirm_proposed
            )
            fusion_ms = round((time.perf_counter() - t_fusion_start) * 1000.0, 3)
            return FusionAnalysisResponse(
                success=True,
                original_transcript=raw,
                is_final_transcript=True,
                speech_confidence=asr_confidence,
                detection_confidence=None,
                intent_kind=FusionIntentKind.SAVE_ELIXIR,
                parsed_command=parsed,
                vision_summary=vision_result,
                relevant_detections=[],
                context_match_status=ContextMatchStatus.NO_VISUAL_DETECTIONS,
                ambiguity_status=AmbiguityStatus.CLEAR,
                command_validation_status=val_status,
                validation_explanation=(
                    "Save-elixir instruction parsed; screenshot has 0 YOLO detections above threshold."
                ),
                confirmation_required=True,
                executable_in_mock_arena=(
                    execution_mode == ExecutionMode.MOCK_ARENA and parsed.executable
                ),
                execution_mode=execution_mode,
                stage_latency_ms=FusionLatencyMetrics(
                    vision_ms=vision_ms,
                    parse_ms=parse_ms,
                    fusion_ms=fusion_ms,
                    total_ms=round(vision_ms + parse_ms + fusion_ms, 2),
                ),
            )

        intent_kind = (
            FusionIntentKind.IDENTIFY_DETECTED
            if is_identify
            else FusionIntentKind.LOCATE_OBJECT
            if is_locate
            else FusionIntentKind.AMBIGUOUS
            if parsed.status == ParsingStatus.AMBIGUOUS or family_ambiguity_reason
            else FusionIntentKind.DEPLOY_COMMAND
            if parsed.actions and parsed.actions[0].action == CommandActionType.DEPLOY
            else FusionIntentKind.UNRECOGNIZED
        )
        fusion_ms = round((time.perf_counter() - t_fusion_start) * 1000.0, 3)
        return FusionAnalysisResponse(
            success=True,
            original_transcript=raw,
            is_final_transcript=True,
            speech_confidence=asr_confidence,
            detection_confidence=None,
            intent_kind=intent_kind,
            parsed_command=parsed,
            vision_summary=vision_result,
            relevant_detections=[],
            context_match_status=ContextMatchStatus.NO_VISUAL_DETECTIONS,
            ambiguity_status=(
                AmbiguityStatus.AMBIGUOUS if family_ambiguity_reason else AmbiguityStatus.CLEAR
            ),
            command_validation_status="needs_confirmation",
            validation_explanation=(
                f"No objects were detected in the screenshot above {vision_result.conf_threshold:.0%} confidence. "
                + (
                    f"Spoken target '{spoken_target}' cannot be visually grounded."
                    if spoken_target
                    else family_ambiguity_reason
                    or "Try lowering confidence or providing a clearer gameplay frame."
                )
            ),
            confirmation_required=True,
            executable_in_mock_arena=False,
            execution_mode=execution_mode,
            stage_latency_ms=FusionLatencyMetrics(
                vision_ms=vision_ms,
                parse_ms=parse_ms,
                fusion_ms=fusion_ms,
                total_ms=round(vision_ms + parse_ms + fusion_ms, 2),
            ),
        )

    # Case B: Ambiguous card mention (e.g. "goblin", "skeleton", "pekka")
    if family_ambiguity_reason:
        fusion_ms = round((time.perf_counter() - t_fusion_start) * 1000.0, 3)
        return FusionAnalysisResponse(
            success=True,
            original_transcript=raw,
            is_final_transcript=True,
            speech_confidence=asr_confidence,
            detection_confidence=_best_confidence(all_detected_summary),
            intent_kind=FusionIntentKind.AMBIGUOUS,
            parsed_command=parsed,
            vision_summary=vision_result,
            relevant_detections=all_detected_summary,
            context_match_status=ContextMatchStatus.AMBIGUOUS_REFERENCE,
            ambiguity_status=AmbiguityStatus.AMBIGUOUS,
            command_validation_status="needs_confirmation",
            validation_explanation=(
                f"{family_ambiguity_reason} Clarify the exact card name before acting."
            ),
            confirmation_required=True,
            executable_in_mock_arena=False,
            execution_mode=execution_mode,
            stage_latency_ms=FusionLatencyMetrics(
                vision_ms=vision_ms,
                parse_ms=parse_ms,
                fusion_ms=fusion_ms,
                total_ms=round(vision_ms + parse_ms + fusion_ms, 2),
            ),
        )

    # Case C: User asks to identify what cards/objects are detected in the screenshot
    if is_identify and not spoken_target:
        uncertain_only = all(d.confidence < visual_certainty_threshold for d in detections)
        matched = [
            _to_matched_object(
                d,
                img_w,
                img_h,
                "low_confidence" if d.confidence < visual_certainty_threshold else "summary",
            )
            for d in detections
        ]
        labels = ", ".join(
            f"{m.class_name} ({m.detection_confidence:.1%}, {m.spatial_region})" for m in matched
        )
        fusion_ms = round((time.perf_counter() - t_fusion_start) * 1000.0, 3)
        return FusionAnalysisResponse(
            success=True,
            original_transcript=raw,
            is_final_transcript=True,
            speech_confidence=asr_confidence,
            detection_confidence=_best_confidence(matched),
            intent_kind=FusionIntentKind.IDENTIFY_DETECTED,
            parsed_command=parsed,
            vision_summary=vision_result,
            relevant_detections=matched,
            context_match_status=(
                ContextMatchStatus.LOW_CONFIDENCE_VISUAL
                if uncertain_only
                else ContextMatchStatus.IDENTIFIED
            ),
            ambiguity_status=(
                AmbiguityStatus.UNCERTAIN_DETECTION if uncertain_only else AmbiguityStatus.CLEAR
            ),
            command_validation_status="read_only_query",
            validation_explanation=(
                f"Detected {len(matched)} object(s) in screenshot: {labels}."
                + (
                    f" Note: all detections are below {visual_certainty_threshold:.0%} certainty."
                    if uncertain_only
                    else ""
                )
            ),
            confirmation_required=uncertain_only,
            executable_in_mock_arena=False,
            execution_mode=execution_mode,
            stage_latency_ms=FusionLatencyMetrics(
                vision_ms=vision_ms,
                parse_ms=parse_ms,
                fusion_ms=fusion_ms,
                total_ms=round(vision_ms + parse_ms + fusion_ms, 2),
            ),
        )

    # Case D: Spoken target card / class named (Locate query OR Deploy command)
    target_to_ground = spoken_target or (
        parsed.actions[0].card if parsed.actions and parsed.actions[0].card else None
    )
    if target_to_ground:
        exact_hits, variant_hits = _match_detections_to_target(target_to_ground, detections)
        intent_kind = (
            FusionIntentKind.LOCATE_OBJECT
            if is_locate
            else FusionIntentKind.DEPLOY_COMMAND
            if parsed.actions and parsed.actions[0].action == CommandActionType.DEPLOY
            else FusionIntentKind.AMBIGUOUS
        )

        # D1: Exact visual match found
        if exact_hits:
            low_conf_hits = [d for d in exact_hits if d.confidence < visual_certainty_threshold]
            certain_hits = [d for d in exact_hits if d.confidence >= visual_certainty_threshold]

            matched_objs = [
                _to_matched_object(
                    d,
                    img_w,
                    img_h,
                    "low_confidence" if d.confidence < visual_certainty_threshold else "exact",
                )
                for d in exact_hits
            ]

            # Check spatial disagreement if voice names left/right side
            side_conflict = False
            if spoken_side in {TargetSide.LEFT, TargetSide.RIGHT}:
                hit_sides = {m.horizontal_side for m in matched_objs}
                if spoken_side.value not in hit_sides and hit_sides.intersection({"left", "right"}):
                    side_conflict = True
                    for m in matched_objs:
                        m.match_kind = "conflict"

            if side_conflict:
                observed_sides = ", ".join(sorted({m.spatial_region for m in matched_objs}))
                fusion_ms = round((time.perf_counter() - t_fusion_start) * 1000.0, 3)
                return FusionAnalysisResponse(
                    success=True,
                    original_transcript=raw,
                    is_final_transcript=True,
                    speech_confidence=asr_confidence,
                    detection_confidence=_best_confidence(matched_objs),
                    intent_kind=intent_kind,
                    parsed_command=parsed,
                    vision_summary=vision_result,
                    relevant_detections=matched_objs,
                    context_match_status=ContextMatchStatus.CONTEXT_CONFLICT,
                    ambiguity_status=AmbiguityStatus.CONFLICT,
                    command_validation_status="needs_confirmation",
                    validation_explanation=(
                        f"Voice referenced '{target_to_ground}' at '{spoken_loc_phrase or spoken_side.value}', "
                        f"but visual detection is located at {observed_sides}. Confirm or repeat."
                    ),
                    confirmation_required=True,
                    executable_in_mock_arena=False,
                    execution_mode=execution_mode,
                    stage_latency_ms=FusionLatencyMetrics(
                        vision_ms=vision_ms,
                        parse_ms=parse_ms,
                        fusion_ms=fusion_ms,
                        total_ms=round(vision_ms + parse_ms + fusion_ms, 2),
                    ),
                )

            if not certain_hits and low_conf_hits:
                best = matched_objs[0]
                fusion_ms = round((time.perf_counter() - t_fusion_start) * 1000.0, 3)
                return FusionAnalysisResponse(
                    success=True,
                    original_transcript=raw,
                    is_final_transcript=True,
                    speech_confidence=asr_confidence,
                    detection_confidence=_best_confidence(matched_objs),
                    intent_kind=intent_kind,
                    parsed_command=parsed,
                    vision_summary=vision_result,
                    relevant_detections=matched_objs,
                    context_match_status=ContextMatchStatus.LOW_CONFIDENCE_VISUAL,
                    ambiguity_status=AmbiguityStatus.UNCERTAIN_DETECTION,
                    command_validation_status="needs_confirmation",
                    validation_explanation=(
                        f"Detected '{best.class_name}' at {best.spatial_region}, but confidence is low "
                        f"({best.detection_confidence:.1%} < {visual_certainty_threshold:.0%}). Confirmation required."
                    ),
                    confirmation_required=True,
                    executable_in_mock_arena=False,
                    execution_mode=execution_mode,
                    stage_latency_ms=FusionLatencyMetrics(
                        vision_ms=vision_ms,
                        parse_ms=parse_ms,
                        fusion_ms=fusion_ms,
                        total_ms=round(vision_ms + parse_ms + fusion_ms, 2),
                    ),
                )

            # High-certainty match!
            best = matched_objs[0]
            can_mock = (
                intent_kind == FusionIntentKind.DEPLOY_COMMAND
                and execution_mode == ExecutionMode.MOCK_ARENA
                and parsed.executable
                and not parsed.confirmation_required
            )
            val_status = (
                "read_only_query"
                if intent_kind == FusionIntentKind.LOCATE_OBJECT
                else _evaluate_validation_status(
                    parsed, execution_mode, arena_snapshot, confirm_proposed
                )
            )
            fusion_ms = round((time.perf_counter() - t_fusion_start) * 1000.0, 3)
            return FusionAnalysisResponse(
                success=True,
                original_transcript=raw,
                is_final_transcript=True,
                speech_confidence=asr_confidence,
                detection_confidence=_best_confidence(matched_objs),
                intent_kind=intent_kind,
                parsed_command=parsed,
                vision_summary=vision_result,
                relevant_detections=matched_objs,
                context_match_status=ContextMatchStatus.MATCHED,
                ambiguity_status=(
                    AmbiguityStatus.AMBIGUOUS
                    if intent_kind == FusionIntentKind.DEPLOY_COMMAND
                    and parsed.status == ParsingStatus.AMBIGUOUS
                    else AmbiguityStatus.CLEAR
                ),
                command_validation_status=val_status,
                validation_explanation=(
                    f"Visually grounded '{best.class_name}' ({best.detection_confidence:.1%}) "
                    f"at {best.spatial_region} (bbox [{best.bbox.x1}, {best.bbox.y1}, {best.bbox.x2}, {best.bbox.y2}])."
                ),
                confirmation_required=True,
                executable_in_mock_arena=can_mock,
                execution_mode=execution_mode,
                stage_latency_ms=FusionLatencyMetrics(
                    vision_ms=vision_ms,
                    parse_ms=parse_ms,
                    fusion_ms=fusion_ms,
                    total_ms=round(vision_ms + parse_ms + fusion_ms, 2),
                ),
            )

        # D2: Variant mismatch (e.g. user said "witch" while only "night-witch" was detected)
        if variant_hits:
            variant_objs = [
                _to_matched_object(d, img_w, img_h, "variant_mismatch") for d in variant_hits
            ]
            seen_variants = ", ".join(
                f"{m.class_name} ({m.detection_confidence:.1%})" for m in variant_objs
            )
            fusion_ms = round((time.perf_counter() - t_fusion_start) * 1000.0, 3)
            return FusionAnalysisResponse(
                success=True,
                original_transcript=raw,
                is_final_transcript=True,
                speech_confidence=asr_confidence,
                detection_confidence=_best_confidence(variant_objs),
                intent_kind=intent_kind,
                parsed_command=parsed,
                vision_summary=vision_result,
                relevant_detections=variant_objs,
                context_match_status=ContextMatchStatus.AMBIGUOUS_REFERENCE,
                ambiguity_status=AmbiguityStatus.AMBIGUOUS,
                command_validation_status="needs_confirmation",
                validation_explanation=(
                    f"Exact '{target_to_ground}' was not detected, only related class(es): {seen_variants}. "
                    "Clarify before proceeding."
                ),
                confirmation_required=True,
                executable_in_mock_arena=False,
                execution_mode=execution_mode,
                stage_latency_ms=FusionLatencyMetrics(
                    vision_ms=vision_ms,
                    parse_ms=parse_ms,
                    fusion_ms=fusion_ms,
                    total_ms=round(vision_ms + parse_ms + fusion_ms, 2),
                ),
            )

        # D3: Card mentioned in speech was NOT detected in screenshot
        detected_preview = ", ".join(
            f"{m.class_name} ({m.detection_confidence:.1%})" for m in all_detected_summary[:4]
        )
        fusion_ms = round((time.perf_counter() - t_fusion_start) * 1000.0, 3)
        return FusionAnalysisResponse(
            success=True,
            original_transcript=raw,
            is_final_transcript=True,
            speech_confidence=asr_confidence,
            detection_confidence=None,
            intent_kind=intent_kind,
            parsed_command=parsed,
            vision_summary=vision_result,
            relevant_detections=all_detected_summary,
            context_match_status=ContextMatchStatus.NOT_DETECTED,
            ambiguity_status=(
                AmbiguityStatus.CONFLICT
                if intent_kind == FusionIntentKind.LOCATE_OBJECT
                else AmbiguityStatus.CLEAR
            ),
            command_validation_status=(
                "not_detected_in_frame"
                if intent_kind == FusionIntentKind.LOCATE_OBJECT
                else "needs_confirmation"
            ),
            validation_explanation=(
                f"'{target_to_ground}' was not detected in the screenshot "
                f"(detected instead: {detected_preview}). Confirm if you still intend a Mock Arena action."
            ),
            confirmation_required=True,
            executable_in_mock_arena=(
                intent_kind == FusionIntentKind.DEPLOY_COMMAND
                and execution_mode == ExecutionMode.MOCK_ARENA
                and parsed.executable
                and not parsed.confirmation_required
            ),
            execution_mode=execution_mode,
            stage_latency_ms=FusionLatencyMetrics(
                vision_ms=vision_ms,
                parse_ms=parse_ms,
                fusion_ms=fusion_ms,
                total_ms=round(vision_ms + parse_ms + fusion_ms, 2),
            ),
        )

    # Fallback: transcript did not name a specific card or identification query
    fusion_ms = round((time.perf_counter() - t_fusion_start) * 1000.0, 3)
    return FusionAnalysisResponse(
        success=True,
        original_transcript=raw,
        is_final_transcript=True,
        speech_confidence=asr_confidence,
        detection_confidence=_best_confidence(all_detected_summary),
        intent_kind=FusionIntentKind.UNRECOGNIZED,
        parsed_command=parsed,
        vision_summary=vision_result,
        relevant_detections=all_detected_summary,
        context_match_status=ContextMatchStatus.NOT_DETECTED,
        ambiguity_status=AmbiguityStatus.UNRECOGNIZED,
        command_validation_status="needs_confirmation",
        validation_explanation=(
            "Could not match the transcript to a Clash Royale command or detected object. "
            "Ask 'What card is detected?', 'Where is <card>?', or state a card deployment command."
        ),
        confirmation_required=True,
        executable_in_mock_arena=False,
        execution_mode=execution_mode,
        stage_latency_ms=FusionLatencyMetrics(
            vision_ms=vision_ms,
            parse_ms=parse_ms,
            fusion_ms=fusion_ms,
            total_ms=round(vision_ms + parse_ms + fusion_ms, 2),
        ),
    )


def _evaluate_validation_status(
    parsed: CommandParseResponse,
    execution_mode: ExecutionMode,
    arena_snapshot: Optional[GameStateSnapshot],
    confirm_proposed: bool,
) -> str:
    if arena_snapshot is not None:
        decision = validate_command_sequence(
            parsed=parsed,
            state=arena_snapshot,
            execution_mode=execution_mode,
            allow_confirmed=confirm_proposed,
        )
        if decision.valid:
            return (
                "valid_for_mock_confirmation"
                if execution_mode == ExecutionMode.MOCK_ARENA
                else "valid_advisory"
            )
        return "rejected_or_incomplete"
    if parsed.executable and not parsed.confirmation_required:
        return (
            "valid_for_mock_confirmation"
            if execution_mode == ExecutionMode.MOCK_ARENA
            else "valid_advisory"
        )
    return "needs_confirmation"
