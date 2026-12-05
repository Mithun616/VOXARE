"""Truthful speech recognition evaluation harness over real recorded transcripts.

Reads ground-truth prompts from tests/data/speech_eval.csv and evaluates ONLY
real recorded transcripts supplied via --recordings-json or assets/audio/benchmark/manifest.json.
Reports "not measured" whenever no real recordings exist; never invents metrics.
"""

from __future__ import annotations

import argparse
import csv
import json
import sys
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Dict, List, Optional

PROJECT_ROOT = Path(__file__).resolve().parents[1]
if str(PROJECT_ROOT) not in sys.path:
    sys.path.insert(0, str(PROJECT_ROOT))

from backend.commands.intent_parser import parse_gaming_command  # noqa: E402
from backend.speech.benchmark import compute_wer  # noqa: E402

DEFAULT_EVAL_CSV = PROJECT_ROOT / "tests" / "data" / "speech_eval.csv"
DEFAULT_MANIFEST = PROJECT_ROOT / "assets" / "audio" / "benchmark" / "manifest.json"


@dataclass(frozen=True)
class EvalPrompt:
    prompt_id: str
    ground_truth: str
    expected_action: str
    expected_card: str
    expected_target: str


def load_eval_prompts(csv_path: Path) -> List[EvalPrompt]:
    """Load ground-truth prompts from CSV."""
    prompts: List[EvalPrompt] = []
    with csv_path.open("r", encoding="utf-8", newline="") as handle:
        reader = csv.DictReader(handle)
        for row in reader:
            prompts.append(
                EvalPrompt(
                    prompt_id=(row.get("id") or "").strip(),
                    ground_truth=(row.get("ground_truth") or "").strip(),
                    expected_action=(row.get("expected_action") or "").strip(),
                    expected_card=(row.get("expected_card") or "").strip(),
                    expected_target=(row.get("expected_target") or "").strip(),
                )
            )
    return prompts


def _normalize_text(text: str) -> str:
    return " ".join(text.lower().strip().rstrip(".?!").split())


def load_real_recordings(recordings_path: Optional[Path]) -> List[Dict[str, Any]]:
    """Load real recorded transcript items if present; otherwise return empty list."""
    if recordings_path is None or not recordings_path.is_file():
        return []
    raw = json.loads(recordings_path.read_text(encoding="utf-8"))
    if isinstance(raw, list):
        return [item for item in raw if isinstance(item, dict) and item.get("transcript")]
    return []


def evaluate_recordings(
    prompts: List[EvalPrompt],
    recordings: List[Dict[str, Any]],
) -> Dict[str, Any]:
    """Compute per-engine speech metrics strictly from observed recordings."""
    if not recordings:
        return {
            "prompt_count": len(prompts),
            "measured_runs": 0,
            "status": "not measured",
            "engines": {},
            "note": (
                "No real recorded transcripts found. Record clips locally or supply "
                "--recordings-json to measure exact-match, card-match, location-match, latency, and WER."
            ),
        }

    prompt_by_id = {p.prompt_id: p for p in prompts}
    by_engine: Dict[str, List[Dict[str, Any]]] = {}
    for rec in recordings:
        engine = str(rec.get("engine") or "unknown").strip()
        by_engine.setdefault(engine, []).append(rec)

    engine_reports: Dict[str, Any] = {}
    for engine, items in sorted(by_engine.items()):
        exact_hits = 0
        card_hits = 0
        card_total = 0
        loc_hits = 0
        loc_total = 0
        latencies: List[float] = []
        wers: List[float] = []

        for item in items:
            transcript = str(item.get("transcript") or "").strip()
            pid = str(item.get("prompt_id") or "").strip()
            gt_prompt = prompt_by_id.get(pid)
            ground_truth = str(
                item.get("ground_truth") or (gt_prompt.ground_truth if gt_prompt else "")
            ).strip()
            if ground_truth:
                if _normalize_text(transcript) == _normalize_text(ground_truth):
                    exact_hits += 1
                wer_val = compute_wer(ground_truth, transcript)
                if wer_val is not None:
                    wers.append(wer_val)

            parsed = parse_gaming_command(transcript)
            primary = parsed.actions[0] if parsed.actions else None
            if gt_prompt and gt_prompt.expected_card:
                card_total += 1
                if primary and primary.card == gt_prompt.expected_card:
                    card_hits += 1
            if gt_prompt and gt_prompt.expected_target not in ("", "unknown"):
                loc_total += 1
                if primary and primary.target_phrase == gt_prompt.expected_target:
                    loc_hits += 1

            raw_lat = item.get("latency_ms")
            if isinstance(raw_lat, (int, float)):
                latencies.append(float(raw_lat))

        n = len(items)
        engine_reports[engine] = {
            "runs": n,
            "exact_command_match": f"{exact_hits}/{n}",
            "card_name_match": f"{card_hits}/{card_total}" if card_total else "not measured",
            "location_match": f"{loc_hits}/{loc_total}" if loc_total else "not measured",
            "mean_latency_ms": round(sum(latencies) / len(latencies), 1)
            if latencies
            else "not measured",
            "mean_wer": round(sum(wers) / len(wers), 4) if wers else "not measured",
        }

    return {
        "prompt_count": len(prompts),
        "measured_runs": len(recordings),
        "status": "measured",
        "engines": engine_reports,
    }


def main() -> int:
    parser = argparse.ArgumentParser(
        description="Evaluate speech recognition from real recordings only."
    )
    parser.add_argument("--csv", type=Path, default=DEFAULT_EVAL_CSV)
    parser.add_argument("--recordings-json", type=Path, default=None)
    args = parser.parse_args()

    prompts = load_eval_prompts(args.csv)
    source_path = (
        args.recordings_json
        if args.recordings_json is not None
        else (DEFAULT_MANIFEST if DEFAULT_MANIFEST.is_file() else None)
    )
    recordings = load_real_recordings(source_path)
    report = evaluate_recordings(prompts, recordings)
    print(json.dumps(report, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
