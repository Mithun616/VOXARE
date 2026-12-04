# Real Human-Voice Evaluation Guide (`VOXARE`)

This guide defines a repeatable, consent-based evaluation protocol for measuring actual human microphone accuracy across **Web Speech (`en-IN`)**, **Web Speech (`en-US`)**, **`Faster-Whisper`**, and **`Vosk`**.

> **Rule:** Never substitute synthetic TTS outputs (`evaluation_prompts.json`) for human microphone accuracy. Synthetic SAPI results and human recordings must always remain clearly separated.

---

## 1. Prerequisites & Consent

1. Obtain explicit written or verbal consent from each volunteer speaker before recording audio.
2. **Privacy Rule:** Do **not** commit raw human WAV recordings or manifests containing personal identifiers, voice biometrics, or real user metadata to Git. Keep `assets/audio/benchmark/human_*.wav` and personal manifests local (ignored by `.gitignore`).
3. Keep environment conditions fixed across engines being compared:
   - Same physical microphone (`Microphone Device` selector in VOXARE `Diagnostics & Engine`, not auto-switching mid-run)
   - Quiet room (~ambient noise < 45 dBA if possible), fixed mic distance (~20–30 cm)
   - Same `N >= 3` repetitions per command per speaker

---

## 2. Target Evaluation Command Set (`HUMAN_EVAL_PROMPTS`)

Record `N = 3` (or more) repetitions for each of these `6` standard commands (`18+` clips per speaker):

1. `Play Fireball on the left lane.`
2. `Deploy Giant at the right bridge.`
3. `Play Valkyrie on the left lane.`
4. `Use Arrows on the right lane.`
5. `Deploy Hog Rider at the right bridge.`
6. `Play Musketeer in the center.`

Recommended local file naming convention:
`human_<speaker_id>_p<01..06>_r<01..N>.wav` (e.g., `human_s01_p01_r01.wav`).

---

## 3. Recording Procedure in VOXARE Dashboard

1. Start FastAPI (`uvicorn backend.main:app --host 127.0.0.1 --port 8001`) and Vite (`npm run dev`).
2. Open **`http://127.0.0.1:5173`** in Chrome/Edge and select the **`Benchmark (Vosk vs Whisper)`** tab.
3. Click a prompt preset chip (1 through 6) to populate **Expected Transcript**.
4. For **offline WAV + Whisper + Vosk** comparison:
   - Enable **`Save WAV locally (assets/audio/benchmark/)`**.
   - Click **`Record Benchmark`**, speak clearly once, then press **`Stop & Bench`**.
   - Record raw outputs, WER, latency (`ms`), and audio diagnostics (`rms_dbfs`, `peak_dbfs`, `clipped_samples`).
5. For **browser Web Speech (`en-IN` vs `en-US`)**:
   - Note browser version (e.g., Chrome `137+`) and whether **`On-device + biasing active`** or **`Server-based, biasing inactive`** was active in Diagnostics.
   - Click **`Capture en-IN (Web Speech)`**, speak the same prompt, then repeat with **`Capture en-US (Web Speech)`**.
   - Click **`Export JSON`** to save `voxare_human_eval_runs.json` locally.

---

## 4. Repeatable CLI Scoring (`backend/speech/human_eval.py`)

Combine recorded local WAV entries (`filename`, `confirmed_transcript`) and optional browser `web_speech_en_in` / `web_speech_en_us` entries into a local manifest JSON list:

```json
[
  {
    "filename": "human_s01_p01_r01.wav",
    "confirmed_transcript": "Play Fireball on the left lane.",
    "web_speech_en_in": {
      "transcript": "Play Fireball on the left lane",
      "latency_ms": 420
    },
    "web_speech_en_us": {
      "transcript": "Play fireball on left lane",
      "latency_ms": 460
    }
  }
]
```

Run the evaluator:

```powershell
.\.venv\Scripts\python.exe -m backend.speech.human_eval --manifest assets/audio/benchmark/human_manifest.json
```

`evaluate_human_manifest` automatically rejects any `"source_type": "synthetic_tts"` entries and reports **WER**, **exact command match**, **card accuracy**, **action accuracy**, **location accuracy**, **mean latency (`ms`)**, and **failed recognition rate** per engine/locale.
