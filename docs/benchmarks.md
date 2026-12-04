# Speech Recognition & Vision Benchmarks (`VOXARE`)

This document summarizes **measured, reproducible** benchmarks in VOXARE without fabricating any scores or hardware capabilities.

## 1. Speech Engine Benchmark: Vosk vs Faster-Whisper (12-Prompt Synthetic SAPI Set)

- **Audio Source:** `12` synthetic gaming command prompts generated via Windows SAPI (`16 kHz`, mono, `16-bit PCM WAV`). Live human voice recordings from a real microphone under match noise are **not** included in this run (see Limitations below).
- **Hardware Under Test:** Windows 11, 12-core CPU, NVIDIA GeForce MX550 (2048 MiB, CUDA driver 13.2). Local `ctranslate2` lacks `cublas64_12.dll`, so `FasterWhisperRecognizer` automatically fell back to CPU `int8` at transcription time.
- **Models Compared:**
  - `vosk` (`vosk-model-small-en-us-0.15`, `cpu/default`) with restricted Clash Royale vocabulary grammar.
  - `faster-whisper` (`Systran/faster-whisper-base.en`, `cpu/int8`) with Clash Royale `initial_prompt` (`beam_size=2`).

| Metric | Vosk (`cpu/default`) | Faster-Whisper `base.en` (`cpu/int8`) |
| --- | --- | --- |
| Average WER (lower is better) | `0.1530` | `0.0833` |
| Exact Sentence Match | `58.33%` (`7 / 12`) | `91.67%` (`11 / 12`) |
| Card Name Recognition | `63.64%` (`7 / 11`) | `100.00%` (`11 / 11`) |
| Lane Recognition | `100.00%` (`4 / 4`) | `100.00%` (`4 / 4`) |
| Location Type Recognition | `100.00%` (`11 / 11`) | `100.00%` (`11 / 11`) |
| Action Word Recognition | `100.00%` (`12 / 12`) | `91.67%` (`11 / 12`) |
| Mean Transcription Latency | `2637.57 ms` | `2038.02 ms` |

### Notable Failure Mode & Confidence Gating
- On prompt `eval_09` (`"Save some elixir."`), Faster-Whisper decoded `"//"` with ASR confidence `0.462`, which was automatically rejected by VOXARE's `min_confidence = 0.65` gate rather than silently executed.
- On grammar/substitution stress cases (covered in `tests/test_speech_accuracy.py`), ambiguous transcripts (e.g., `"Drop Knight in the lane."`) and fuzzy corrections (e.g., `"right blood"` -> `"right bridge"`) set `confirmation_required = True` and keep `executable = False` unless explicitly confirmed.

## 2. Calibrated HUD & Elixir Benchmark (`assets/screenshots/`)

Verified directly against bundled `720x1600` Clash Royale screenshots via `backend/vision/hud_analyzer.py` (`tests/test_hud_analyzer.py`):

| Screenshot | HUD Detected | Ground-Truth / Visual Elixir | `hud_analyzer` Estimate (`raw_fill`) | Card Slots Found |
| --- | --- | --- | --- | --- |
| `game_screen_01.png` | `True` | `8` | `8` (`8.21`) | `4` (bounds only) |
| `game_screen_02.png` | `True` | `4` | `4` (`4.21`) | `4` (bounds only) |
| `game_screen_03.png` | `True` | `5` | `5` (`5.20`) | `4` (bounds only) |
| `game_screen_04.png` | `False` (no card bar) | `N/A` | `None` | `0` |

**Honest CV Limitation:** Card artwork recognition (`recognized_card`) remains `None` (`card_identification_supported = False`) because no curated card icon template library is bundled; the system refuses to guess card names.

## 3. Reproducing Benchmarks

1. Ensure offline models are downloaded to `models/vosk/...` and `models/faster-whisper/...`.
2. Start FastAPI (`uvicorn backend.main:app --port 8001`) and open the dashboard (`npm run dev`), switch to **Benchmark (Vosk vs Whisper)**, enter an expected ground-truth phrase, and record an audio command, OR `POST /api/speech/benchmark` with any `16 kHz` mono WAV file.
