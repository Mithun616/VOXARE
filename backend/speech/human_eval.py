"""Repeatable human-voice evaluation suite across en-IN, en-US, faster-whisper, and vosk.

Evaluates ONLY recorded human microphone manifests and explicitly rejects synthetic TTS tagging.
Computes WER, exact command match, card-name accuracy, action accuracy, lane/location accuracy,
recognition latency (ms), and failed recognition rate cleanly without fabricating missing runs.
"""

from __future__ import annotations

import argparse
import json
import time
from dataclasses import asdict, dataclass
from pathlib import Path
from typing import Any, Dict, List, Optional, Sequence

from backend.commands.intent_parser import (
    _parse_single_clause,
    _split_clauses,
    _strip_filler_words,
    extract_card_from_text,
    extract_location_from_text,
)
from backend.models.commands import TargetSide, TargetType
from backend.models.speech import SpeechEngineStatus
from backend.speech.base import SpeechRecognizer, decode_and_validate_wav
from backend.speech.benchmark import compute_wer, normalize_for_scoring
from backend.speech.faster_whisper_recognizer import FasterWhisperRecognizer
from backend.speech.vosk_recognizer import VoskSpeechRecognizer

HUMAN_EVAL_PROMPTS: tuple[str, ...] = (
    "Play Fireball on the left lane.",
    "Deploy Giant at the right bridge.",
    "Play Valkyrie on the left lane.",
    "Use Arrows on the right lane.",
    "Deploy Hog Rider at the right bridge.",
    "Play Musketeer in the center.",
)


@dataclass
class EngineUtteranceEvaluation:
    """Single-utterance accuracy and latency measurement for one engine or locale."""

    engine_or_locale: str
    expected_transcript: str
    raw_transcript: str
    failed: bool
    wer: Optional[float]
    exact_match: bool
    card_match: Optional[bool]
    action_match: Optional[bool]
    location_match: Optional[bool]
    latency_ms: Optional[float]
    error: Optional[str] = None


@dataclass
class EngineAggregateReport:
    """Aggregate human-voice metrics for one engine or browser locale."""

    engine_or_locale: str
    sample_count: int
    failed_count: int
    failed_recognition_rate: float
    mean_wer: Optional[float]
    exact_match_rate: Optional[float]
    card_accuracy: Optional[float]
    action_accuracy: Optional[float]
    location_accuracy: Optional[float]
    mean_latency_ms: Optional[float]


def score_utterance(
    engine_or_locale: str,
    expected_transcript: str,
    raw_transcript: str,
    latency_ms: Optional[float] = None,
    error: Optional[str] = None,
) -> EngineUtteranceEvaluation:
    """Score one raw transcript against expected_transcript without auto-correcting."""
    raw_clean = raw_transcript.strip()
    failed = bool(error) or not raw_clean

    expected_norm = normalize_for_scoring(expected_transcript)
    actual_norm = normalize_for_scoring(raw_clean)
    exact_match = (actual_norm == expected_norm) if (expected_norm and not failed) else False
    wer = compute_wer(expected_transcript, raw_clean) if expected_norm else None

    exp_clauses = _split_clauses(_strip_filler_words(expected_transcript))
    hyp_clauses = _split_clauses(_strip_filler_words(raw_clean)) if raw_clean else []
    exp_primary = exp_clauses[0] if exp_clauses else expected_transcript
    hyp_primary = hyp_clauses[0] if hyp_clauses else raw_clean

    exp_card = extract_card_from_text(exp_primary)
    hyp_card = extract_card_from_text(hyp_primary) if hyp_primary else None
    card_match: Optional[bool] = (exp_card == hyp_card) if exp_card is not None else None

    exp_action = _parse_single_clause(exp_primary).action if exp_primary.strip() else None
    hyp_action = _parse_single_clause(hyp_primary).action if hyp_primary.strip() else None
    action_match: Optional[bool] = (exp_action == hyp_action) if exp_action is not None else None

    exp_type, exp_side, _, _ = extract_location_from_text(exp_primary)
    hyp_type, hyp_side, _, _ = (
        extract_location_from_text(hyp_primary)
        if hyp_primary
        else (TargetType.UNKNOWN, TargetSide.UNKNOWN, None, False)
    )
    if exp_type.value == "unknown" and exp_side.value == "unknown":
        location_match: Optional[bool] = None
    else:
        location_match = (exp_type == hyp_type) and (exp_side == hyp_side)

    return EngineUtteranceEvaluation(
        engine_or_locale=engine_or_locale,
        expected_transcript=expected_transcript.strip(),
        raw_transcript=raw_clean,
        failed=failed,
        wer=wer,
        exact_match=exact_match,
        card_match=card_match,
        action_match=action_match,
        location_match=location_match,
        latency_ms=round(latency_ms, 2) if latency_ms is not None else None,
        error=error,
    )


def aggregate_evaluations(
    engine_or_locale: str,
    rows: Sequence[EngineUtteranceEvaluation],
) -> EngineAggregateReport:
    """Aggregate utterance scores cleanly without fabricating metrics for missing fields."""
    n = len(rows)
    if n == 0:
        return EngineAggregateReport(
            engine_or_locale=engine_or_locale,
            sample_count=0,
            failed_count=0,
            failed_recognition_rate=0.0,
            mean_wer=None,
            exact_match_rate=None,
            card_accuracy=None,
            action_accuracy=None,
            location_accuracy=None,
            mean_latency_ms=None,
        )

    failed_count = sum(1 for r in rows if r.failed)
    wers = [r.wer for r in rows if r.wer is not None]
    cards = [r.card_match for r in rows if r.card_match is not None]
    actions = [r.action_match for r in rows if r.action_match is not None]
    locs = [r.location_match for r in rows if r.location_match is not None]
    latencies = [r.latency_ms for r in rows if r.latency_ms is not None]

    return EngineAggregateReport(
        engine_or_locale=engine_or_locale,
        sample_count=n,
        failed_count=failed_count,
        failed_recognition_rate=round(failed_count / n, 4),
        mean_wer=round(sum(wers) / len(wers), 4) if wers else None,
        exact_match_rate=round(sum(1 for r in rows if r.exact_match) / n, 4),
        card_accuracy=round(sum(1 for x in cards if x) / len(cards), 4) if cards else None,
        action_accuracy=round(sum(1 for x in actions if x) / len(actions), 4) if actions else None,
        location_accuracy=round(sum(1 for x in locs if x) / len(locs), 4) if locs else None,
        mean_latency_ms=round(sum(latencies) / len(latencies), 2) if latencies else None,
    )


def evaluate_human_manifest(
    manifest_path: Path,
    audio_dir: Optional[Path] = None,
    vosk_recognizer: Optional[SpeechRecognizer] = None,
    whisper_recognizer: Optional[SpeechRecognizer] = None,
) -> Dict[str, Any]:
    """Evaluate recorded human microphone utterances across en-IN, en-US, faster-whisper, and vosk."""
    entries = json.loads(manifest_path.read_text(encoding="utf-8"))
    if not isinstance(entries, list):
        raise ValueError("Human evaluation manifest must be a JSON list.")

    base_dir = audio_dir or manifest_path.parent
    vosk = vosk_recognizer or VoskSpeechRecognizer()
    whisper = whisper_recognizer or FasterWhisperRecognizer()

    per_engine_rows: Dict[str, List[EngineUtteranceEvaluation]] = {
        "en-IN": [],
        "en-US": [],
        "faster-whisper": [],
        "vosk": [],
    }

    for entry in entries:
        if entry.get("source_type") == "synthetic_tts":
            raise ValueError(
                "Synthetic TTS entries must not be included in human-voice evaluation."
            )
        expected = str(entry.get("confirmed_transcript") or entry.get("expected_transcript") or "")
        if not expected.strip():
            continue

        # Browser Web Speech recorded results (when present in the human manifest)
        for locale_key, field_name in (
            ("en-IN", "web_speech_en_in"),
            ("en-US", "web_speech_en_us"),
        ):
            loc_data = entry.get(field_name)
            if isinstance(loc_data, dict):
                per_engine_rows[locale_key].append(
                    score_utterance(
                        engine_or_locale=locale_key,
                        expected_transcript=expected,
                        raw_transcript=str(loc_data.get("transcript", "")),
                        latency_ms=(
                            float(loc_data["latency_ms"])
                            if loc_data.get("latency_ms") is not None
                            else None
                        ),
                        error=loc_data.get("error"),
                    )
                )

        filename = entry.get("filename")
        if filename:
            wav_path = base_dir / str(filename)
            if wav_path.is_file():
                pcm_bytes, sample_rate, _ = decode_and_validate_wav(wav_path.read_bytes())
                for engine_key, rec in (("faster-whisper", whisper), ("vosk", vosk)):
                    status = rec.get_status()
                    if status.status != SpeechEngineStatus.READY and not rec.is_ready():
                        per_engine_rows[engine_key].append(
                            score_utterance(
                                engine_or_locale=engine_key,
                                expected_transcript=expected,
                                raw_transcript="",
                                error=status.message,
                            )
                        )
                        continue

                    t0 = time.perf_counter()
                    try:
                        raw = rec.transcribe_pcm16(pcm_bytes, sample_rate=sample_rate)
                        elapsed = (time.perf_counter() - t0) * 1000.0
                        per_engine_rows[engine_key].append(
                            score_utterance(
                                engine_or_locale=engine_key,
                                expected_transcript=expected,
                                raw_transcript=raw,
                                latency_ms=elapsed,
                            )
                        )
                    except Exception as exc:
                        elapsed = (time.perf_counter() - t0) * 1000.0
                        per_engine_rows[engine_key].append(
                            score_utterance(
                                engine_or_locale=engine_key,
                                expected_transcript=expected,
                                raw_transcript="",
                                latency_ms=elapsed,
                                error=str(exc),
                            )
                        )

    reports = {
        key: asdict(aggregate_evaluations(key, rows)) for key, rows in per_engine_rows.items()
    }
    return {
        "evaluation_type": "human_microphone_recordings",
        "required_prompts": list(HUMAN_EVAL_PROMPTS),
        "reports": reports,
        "utterances": {key: [asdict(r) for r in rows] for key, rows in per_engine_rows.items()},
    }


def main() -> None:
    parser = argparse.ArgumentParser(description="Run VOXARE human-voice ASR evaluation.")
    parser.add_argument(
        "--manifest",
        type=Path,
        required=True,
        help="Path to recorded human evaluation manifest.json",
    )
    parser.add_argument(
        "--audio-dir",
        type=Path,
        default=None,
        help="Optional directory containing WAV recordings referenced by manifest.",
    )
    args = parser.parse_args()
    result = evaluate_human_manifest(args.manifest, audio_dir=args.audio_dir)
    print(json.dumps(result, indent=2))


if __name__ == "__main__":
    main()
