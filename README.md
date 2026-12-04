# VOXARE — Context-Aware Voice Gaming Engine (`PS-AI-01`)

**Team:** Team Zyclops  
**Event:** VIT Chennai Clash of Commits (24-Hour Hackathon)  
**Problem Statement:** `PS-AI-01` — Voice-to-Action Clash Royale Controller  

VOXARE is a modular, context-aware voice gaming assistant that understands spoken strategic commands, analyzes user-supplied Clash Royale screenshots, checks card availability and elixir levels, and produces validated strategic recommendations in a simulated environment.

> [!IMPORTANT]
> **Project Status (Milestone 1 — Foundation Only)**  
> Currently, only the project structure, configuration, documentation, and a minimal FastAPI `/health` endpoint are implemented. Speech recognition, screenshot computer vision, NLP command parsing, decision validation, simulation, and the React dashboard are planned for Milestones 2–7 and are **not** implemented yet.

---

## Safety & Fair-Play Scope

Supercell's Terms of Service prohibit unauthorized bots and automated gameplay control. VOXARE strictly adheres to these rules:

- **No live game automation:** Does not tap, drag, click, or inject inputs into Clash Royale.
- **No automation/bypass tools:** Does not use ADB, PyAutoGUI, memory hooks, or client modifications.
- **Offline & simulation only:** Operates exclusively on user-provided screenshots, recorded gameplay frames, and a visual simulation environment.
- **Advisory output only:** Outputs a proposed strategic action, validation explanation, and visual simulation—never live match execution.

---

## Planned Pipeline

1. **Voice Capture & Offline Speech-to-Text (`backend/speech/`)** — Captures microphone audio and transcribes commands offline with Vosk (structured so Whisper can be evaluated later).
2. **Command Understanding (`backend/commands/`)** — Extracts card names, battlefield locations (e.g., `left lane`, `right lane`, `middle`, `left bridge`, `right bridge`), and sequential actions into structured JSON.
3. **Screenshot Analysis (`backend/vision/`)** — Uses OpenCV to inspect user-supplied screenshots, map battlefield coordinates, detect available cards and elixir when visible, and report confidence scores with manual fallback when uncertain.
4. **Decision Engine (`backend/engine/`)** — Validates card availability, elixir cost, target regions, and multi-step action sequences using deterministic rules with clear explanations.
5. **Visual Simulation (`backend/simulation/`)** — Generates a proposed action and visual overlay/simulation without interacting with the live game.
6. **Dashboard (`dashboard/`)** — React + Vite + TypeScript + Tailwind CSS UI (planned for Milestone 7) showing the screenshot, detected state, transcript, recommendation, confidence, and latency.

---

## Repository Structure

```text
VOXARE/
├── backend/
│   ├── main.py          # FastAPI entry point (currently exposes GET /health)
│   ├── config.py        # Central paths and settings
│   ├── speech/          # Offline speech recognition (planned: Milestone 3)
│   ├── vision/          # Screenshot analysis & coordinate mapping (planned: Milestone 2)
│   ├── commands/        # Natural-language command parsing (planned: Milestone 4)
│   ├── engine/          # Deterministic strategic rule validation (planned: Milestone 5)
│   ├── simulation/      # Visual action simulation (planned: Milestone 6)
│   └── models/          # Shared Pydantic schemas (planned across Milestones 2-6)
├── assets/
│   └── screenshots/     # User-supplied Clash Royale screenshots
├── dashboard/           # React + Vite frontend (planned: Milestone 7)
├── tests/               # Automated backend tests
├── docs/                # Architecture and design documentation
├── requirements.txt     # Initial Python dependencies
├── .gitignore
└── README.md
```

---

## Windows Setup (PowerShell)

### 1. Create and activate a Python 3.11 virtual environment

If multiple Python versions are installed on Windows, use the `py` launcher with `-3.11` to ensure Python 3.11 is used:

```powershell
py -3.11 -m venv .venv
.\.venv\Scripts\Activate.ps1
```

*(If PowerShell blocks script execution, run `Set-ExecutionPolicy -Scope Process -ExecutionPolicy Bypass` in that terminal first, then activate `.venv` again.)*

### 2. Install dependencies

```powershell
python -m pip install --upgrade pip
pip install -r requirements.txt
```

### 2b. Configure offline speech models (Vosk and faster-whisper)

#### Option A: Vosk (Lightweight CPU engine)
1. Download `vosk-model-small-en-us-0.15` (~40 MB) from `https://alphacephei.com/vosk/models`.
2. Extract it under `models/vosk/` (e.g., `models/vosk/vosk-model-small-en-us-0.15/conf`, `am`, `graph`) or set `VOXARE_VOSK_MODEL_DIR`.
3. Keep `models/` untracked (already excluded in `.gitignore`).

#### Option B: faster-whisper (Default `base.en`, CPU + optional NVIDIA CUDA)
- **Selected default (`base.en`, ~142 MB):** Balanced English accuracy and low memory footprint so laptops with 2 GB VRAM (e.g., GeForce MX550) or CPU-only setups can run offline without OOM. Configurable via `VOXARE_WHISPER_MODEL` (`tiny.en`, `base.en`, `small.en`).
- **Pre-download locally into `models/faster-whisper/`** (recommended so startup never downloads unexpectedly):
  ```powershell
  python -c "from faster_whisper import WhisperModel; WhisperModel('base.en', device='cpu', compute_type='int8', download_root='models/faster-whisper')"
  ```
- **Or allow on-demand download** on first transcription by setting `$env:VOXARE_WHISPER_ALLOW_DOWNLOAD = "true"` before starting `uvicorn`.
- **CPU & GPU requirements:** CUDA (`float16`) is used automatically when CTranslate2 detects a compatible NVIDIA GPU + CUDA runtime; otherwise VOXARE falls back automatically to CPU (`int8`). Sequential benchmarking avoids running both engines concurrently to protect limited VRAM.

Verify both engines and detected hardware:

```powershell
Invoke-RestMethod -Uri http://127.0.0.1:8000/api/speech/engines
```

### 2c. Benchmarking Vosk vs faster-whisper on real recordings

1. Open the dashboard and switch the **Voice & Speech** panel to **Benchmark (Vosk vs Whisper)**.
2. Enter your confirmed ground-truth prompt in **Expected Ground-Truth Transcript** (see starter prompts in [assets/audio/benchmark/README.md](assets/audio/benchmark/README.md)).
3. Optionally check **Save WAV + manifest locally** to archive `.wav` samples and confirmed transcripts in `assets/audio/benchmark/` (ignored by Git).
4. Click **Start Mic**, speak naturally, and click **Stop & Bench** to run `POST /api/speech/benchmark` sequentially on identical 16 kHz mono WAV audio.

**Interpreting metrics:**
- **WER (Word Error Rate):** `(Substitutions + Deletions + Insertions) / Reference Words` after punctuation/case normalization (`0.0%` = exact word match).
- **Exact Match / Card & Location Match:** Measures whether the raw transcript preserves exact phrasing, card names, and arena regions.
- **Latency (ms) & Model Load (ms):** Processing time for the audio clip vs. one-time lazy model load cost.

**Known speech recognition limitations:**
- Accuracy varies significantly with microphone quality, room/fan background noise, speaker accent, speaking speed, and chosen model size.
- Benchmarks from a single laptop should not be assumed universal across different hardware.

### 3. Run the FastAPI backend

```powershell
uvicorn backend.main:app --reload
```

Verify the health endpoint in your browser or PowerShell:

```powershell
Invoke-RestMethod -Uri http://127.0.0.1:8000/health
```

### 4. Run tests

```powershell
python -m pytest
```

### 5. Run the frontend companion dashboard

In a second PowerShell terminal (keep the FastAPI backend running for `GET /health` checks):

```powershell
cd dashboard
npm install
npm run dev
```

To open the `360–420px` companion UI in a separate side-by-side browser window (standard browser app window, not a native always-on-top overlay):

```powershell
Start-Process "msedge.exe" "--app=http://localhost:5173 --window-size=400,880"
```

*(Or replace `msedge.exe` with `chrome.exe`.)*

---

## Documentation

- [Architecture Guide](docs/ARCHITECTURE.md) — Detailed breakdown of modules, data flow, and milestone boundaries.
