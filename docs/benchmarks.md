# Speech Recognition & Vision Benchmarks (`VOXARE`)

This document summarizes **measured, reproducible** benchmarks in VOXARE without fabricating scores or hardware claims.

## 1. Speech Engine Benchmark: Vosk vs Faster-Whisper (12-Prompt Synthetic SAPI Set)

- **Benchmark Implementation:** `backend/speech/benchmark.py` (`SpeechBenchmarkService.benchmark_audio`, `compute_wer`, `_evaluate_gaming_accuracy`).
- **Prompt Dataset:** `assets/audio/benchmark/evaluation_prompts.json` (`12` Clash Royale commands: `eval_01` through `eval_12`, covering `11` deploy commands with cards/locations, `1` save-elixir command `eval_09`, and `4` lane commands `eval_04, eval_05, eval_11, eval_12`).
- **Audio Generation Method:** Synthetic `16 kHz`, mono, `16-bit PCM WAV` generated using Windows SAPI (`System.Speech.Synthesis.SpeechSynthesizer`).
- **Hardware & Runtime Execution:** Windows 11 host (`12` CPU threads), NVIDIA GeForce MX550 (`2048 MiB`). Local `ctranslate2` runtime cannot load `cublas64_12.dll`, so `FasterWhisperRecognizer` catches the CUDA runtime error in `backend/speech/faster_whisper_recognizer.py` and falls back to CPU `int8`.
- **Models Evaluated:**
  - `vosk` (`models/vosk/vosk-model-small-en-us-0.15`, `cpu/default`, `VOXARE_VOSK_GRAMMAR=false`)
  - `faster-whisper` (`Systran/faster-whisper-base.en`, `cpu/int8`, `beam_size=2`, Clash Royale `initial_prompt`)

### Verified Aggregate Metrics

| Metric | Vosk (`cpu/default`) | Faster-Whisper `base.en` (`cpu/int8`) | Denominator / Source |
| --- | --- | --- | --- |
| Average WER (lower is better) | `0.1530` (`15.30%`) | `0.0833` (`8.33%`) | Mean of `12` prompts (`compute_wer`) |
| Exact Sentence Match | `58.33%` (`7 / 12`) | `91.67%` (`11 / 12`) | Normalized string equality |
| Card Name Accuracy | `63.64%` (`7 / 11`) | `100.00%` (`11 / 11`) | `11` prompts with expected card |
| Lane Accuracy | `100.00%` (`4 / 4`) | `100.00%` (`4 / 4`) | `4` lane-specific prompts |
| Location Accuracy | `100.00%` (`11 / 11`) | `100.00%` (`11 / 11`) | `11` prompts with expected location |
| Action Word Accuracy | `100.00%` (`12 / 12`) | `91.67%` (`11 / 12`) | All `12` prompts |
| Average Latency (2026-12-04 verification run) | `2026.04 ms` | `1870.02 ms` | Sequential `benchmark_audio` timings |
| Average Latency (prior baseline run) | `2637.57 ms` | `2038.02 ms` | Earlier host thermal/load run |

Accuracy percentages matched across both verification runs; mean latency varies slightly by CPU load and cold vs. warm CUDA fallback initialization.

### Observed Error Cases & Safeguard Behavior
- **Vosk Substitutions:** `"Knight"` -> `"night"` (`eval_04`), `"Hog Rider"` -> `"hard rider"` (`eval_05`), `"Mini P.E.K.K.A"` -> `"many p da de da de da de da de"` (`eval_07`), `"Use Zap"` -> `"usaf"` (`eval_12`).
- **Faster-Whisper Confidence Gating:** On `eval_09` (`"Save some elixir."`), Faster-Whisper decoded `"//"` (`wer=1.0`, confidence `0.462`). VOXARE's `intent_parser.py` rejects autonomous execution whenever ASR confidence is below `0.65`.

### Critical Synthetic-Audio Limitation
These metrics are measured **exclusively** on clean synthetic Windows SAPI speech. They do **not** establish real-world recognition accuracy across diverse human voices, regional accents, overlapping game sound effects, background noise, or varied hardware microphones. End-to-end human speech quality remains to be measured locally by recording real samples in the companion dashboard (`assets/audio/benchmark/`).

## 2. Human-Voice Evaluation Results (`en-IN` vs `en-US` vs `Faster-Whisper` vs `Vosk`)

- **Evaluation Harness:** `backend/speech/human_eval.py` (`evaluate_human_manifest`, `score_utterance`, `aggregate_evaluations`).
- **Recording Guide:** See [`docs/speech-evaluation.md`](speech-evaluation.md).
- **Local Runtime Environment Inspected (`2026-12-05`):**
  - `faster-whisper`: `1.2.1` installed in `.venv` (`SpeechEngineStatus.READY`, `models/faster-whisper`)
  - OS / CPU: Windows 11 (`Intel64 Family 6 Model 186 Stepping 3, GenuineIntel`, 12 logical cores)
  - GPU: CUDA device `1` detected (`NVIDIA GeForce MX550`); `cublas64_12.dll` unavailable in local runtime -> **`FasterWhisperRecognizer` runs on `cpu` / `int8`**
  - Browser On-Device Language Pack (`en-IN` / `en-US`): Dependent on user's local Chrome/Edge installation at capture time
- **Dataset Status (`2026-12-05`):** Checked `assets/audio/benchmark/` (`evaluation_prompts.json` + `README.md` only). **Zero consented human microphone recordings or human manifests have been collected locally yet.** Per project accuracy policy, synthetic TTS results are never reported as human accuracy.

| Engine / Locale | Browser / Runtime & Mode | Sample Count | WER | Exact Match | Card Acc. | Action Acc. | Location Acc. | Mean Latency | Failed Rate | Date |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Web Speech (`en-IN`) | Browser (on-device + biasing or server) | `0` | *not yet measured* | *not yet measured* | *not yet measured* | *not yet measured* | *not yet measured* | *not yet measured* | *not yet measured* | *not yet measured* |
| Web Speech (`en-US`) | Browser (on-device + biasing or server) | `0` | *not yet measured* | *not yet measured* | *not yet measured* | *not yet measured* | *not yet measured* | *not yet measured* | *not yet measured* | *not yet measured* |
| Faster-Whisper (`base.en`) | Python `.venv`, `cpu` / `int8` | `0` | *not yet measured* | *not yet measured* | *not yet measured* | *not yet measured* | *not yet measured* | *not yet measured* | *not yet measured* | *not yet measured* |
| Vosk (`small-en-us-0.15`) | Python `.venv`, `cpu` / `default` | `0` | *not yet measured* | *not yet measured* | *not yet measured* | *not yet measured* | *not yet measured* | *not yet measured* | *not yet measured* | *not yet measured* |

- **Required Real-Microphone Commands (`HUMAN_EVAL_PROMPTS`):**
  1. `"Play Fireball on the left lane."`
  2. `"Deploy Giant at the right bridge."`
  3. `"Play Valkyrie on the left lane."`
  4. `"Use Arrows on the right lane."`
  5. `"Deploy Hog Rider at the right bridge."`
  6. `"Play Musketeer in the center."`
- **Dashboard Capture Workflow:** Open the **Benchmark (Vosk vs Whisper)** tab in VOXARE, select each prompt preset, enable local WAV saving (`Save WAV locally`), and record live human microphone runs for **Vosk + Faster-Whisper**, **Web Speech (`en-IN`)**, and **Web Speech (`en-US`)**. Export the browser capture log (`Export JSON`) and run `.\.venv\Scripts\python.exe -m backend.speech.human_eval --manifest <manifest.json>`.

## 3. Calibrated HUD & Elixir Benchmark (`assets/screenshots/`)

Verified directly against bundled `720x1600` Clash Royale screenshots via `backend/vision/hud_analyzer.py` (`tests/test_hud_analyzer.py`):

| Screenshot | HUD Detected | Visual Ground-Truth Elixir | `hud_analyzer` Estimate (`raw_fill`) | Card Slots Detected |
| --- | --- | --- | --- | --- |
| `game_screen_01.png` | `True` | `8` | `8` (`8.21`) | `4` (bounds only) |
| `game_screen_02.png` | `True` | `4` | `4` (`4.21`) | `4` (bounds only) |
| `game_screen_03.png` | `True` | `5` | `5` (`5.20`) | `4` (bounds only) |
| `game_screen_04.png` | `False` (no bottom card HUD) | `N/A` | `None` | `0` |

**Honest CV Limitation:** Card identity classification (`recognized_card`) remains `None` (`card_identification_supported = False`) because no curated card-template dataset is bundled; card bounds and visual variance confidence are reported without guessing card names.
