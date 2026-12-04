# VOXARE — Context-Aware Voice Gaming Engine (`PS-AI-01`)

**Team:** Team Zyclops  
**Event:** VIT Chennai Clash of Commits (24-Hour Hackathon)  
**Problem Statement:** `PS-AI-01` — Voice-to-Action Clash Royale Controller  

VOXARE is a modular, local-first voice gaming assistant designed to capture spoken commands from a browser microphone, transcribe them offline, parse gaming intent with conservative error correction, analyze user-supplied Clash Royale screenshots, and display validated advisory recommendations in a compact companion dashboard.

---

## Current Implementation Status

### Implemented and Tested (Verified via `pytest` + `npm run build`)
- **FastAPI Backend ([backend/main.py](backend/main.py)):**
  - `GET /health` — Service readiness and metadata.
  - `GET /api/speech/status` — Offline Vosk readiness check.
  - `GET /api/speech/engines` — Hardware summary (`CPU`, `CUDA`) and readiness for Vosk and faster-whisper.
  - `POST /api/speech/transcribe` — Bounded (`<= 10 MB`) 16-bit PCM WAV validation, resampling to `16 kHz` mono, and offline transcription.
  - `POST /api/speech/benchmark` — Sequential Vosk vs. faster-whisper comparison on identical WAV audio (`WER`, exact match, card/location match, latency, optional local dataset saving).
  - `POST /api/commands/parse` — Deterministic gaming command parsing (`deploy`, `save_elixir`), multi-action splitting, and conservative transcript correction with confirmation gating.
- **Browser Microphone & Companion Dashboard ([dashboard/](dashboard/)):**
  - React + Vite + TypeScript dark gaming companion (`360–420px` side-by-side layout) with real Web Audio API microphone capture (`16 kHz` mono PCM WAV encoding), live `/health` status polling, Transcribe & Benchmark views, parsed command/correction confirmation UI, sample card/elixir context, and Stage 1 reference battlefield overlays.
- **Screenshot Loading & Battlefield Region Analysis ([backend/vision/](backend/vision/)):**
  - OpenCV/Pillow image loading, validation, aspect-ratio-preserving resizing, diagnostic preview generation, Stage 1 manual reference annotations, and Stage 2 automatic HUD/river/stone-pillar/fence region estimation with explicit separation of automatic vs. hybrid vs. manual-reference regions.

### Implemented, Pending Live Hardware/Model Verification
- **Faster-Whisper Live Benchmark (`faster_whisper_recognizer.py`):** Implemented with lazy loading, `base.en` default, CUDA `float16` + automatic CPU `int8` fallback, and covered by mocked unit tests. Live on-device comparison against Vosk requires installing `faster-whisper` and caching `base.en` locally, then recording real microphone samples in the dashboard Benchmark tab.
- **Live Browser Microphone End-to-End Check:** Microphone capture and WAV encoding are wired in `dashboard/src/utils/audioRecorder.ts`, while automated backend tests verify WAV decoding and endpoints with synthetic/mocked audio.

### Planned Future Capabilities (Not Yet Implemented)
- **Live Card & Elixir Recognition (`backend/vision/`):** Currently the dashboard displays labeled sample card/elixir data from `assets/screenshots/`; automated card-slot classification and elixir OCR are not implemented yet.
- **Strategic Decision Engine (`backend/engine/`) & Visual Simulation (`backend/simulation/`):** Package placeholders exist; full multi-step revalidation against live detected state and visual arena simulation remain planned.
- **Live Game Capture & Execution:** Live screen capture and permitted game-control integration are not implemented. VOXARE does not use ADB, PyAutoGUI, or automated tapping/clicking.

---

## Problem Statement (`PS-AI-01`) Alignment

| Requirement | Current Status | Notes |
| --- | --- | --- |
| Voice capture & offline STT | **Implemented** | Browser Web Audio `16 kHz` mono WAV + offline Vosk (`faster-whisper` ready for live benchmark) |
| Gaming command understanding | **Implemented & Tested** | Deterministic parser (`deploy`, `save_elixir`, multi-step, safe corrections, confirmation gating) |
| Screenshot & battlefield analysis | **Partial (Stage 2)** | Image loading + automatic HUD/river/arena bounds; tower regions remain manual references |
| Card & elixir identification | **Pending (Sample UI Only)** | Dashboard shows labeled sample data from `game_screen_01–03.png` |
| Strategic validation & simulation | **Pending** | Advisory command/sample preview in UI; `backend/engine/` and `backend/simulation/` planned |
| Companion dashboard UI | **Implemented & Built** | `360–420px` accessible React + Vite + TypeScript companion interface |

---

## Repository Structure

```text
VOXARE/
├── backend/
│   ├── main.py              # FastAPI REST endpoints & CORS/upload guards
│   ├── config.py            # Environment-aware paths and model/server settings
│   ├── models/              # Pydantic schemas (vision, battlefield, speech, commands)
│   ├── speech/              # Base WAV validator, Vosk, faster-whisper, sequential benchmark
│   ├── commands/            # Deterministic intent parser & conservative transcript correction
│   ├── vision/              # Screenshot loader, Stage 1 previews, Stage 2 battlefield analyzer
│   ├── engine/              # Strategic decision engine (planned)
│   └── simulation/          # Visual simulation module (planned)
├── assets/
│   ├── screenshots/         # User-supplied Clash Royale screenshots
│   ├── previews/            # Diagnostic & annotated battlefield previews
│   └── audio/benchmark/     # Local benchmark prompt guide (personal .wav files ignored in Git)
├── dashboard/               # React + Vite + TypeScript companion UI (360-420px)
├── tests/                   # Automated pytest test suite (41 tests)
├── docs/ARCHITECTURE.md     # Module breakdown and safety boundaries
├── requirements.txt
└── .gitignore
```

---

## Windows Setup & Run Instructions (PowerShell)

### 1. Create and activate a Python 3.11 virtual environment

```powershell
py -3.11 -m venv .venv
.\.venv\Scripts\Activate.ps1
```

*(If PowerShell blocks script execution, run `Set-ExecutionPolicy -Scope Process -ExecutionPolicy Bypass` first.)*

### 2. Install Python dependencies

```powershell
python -m pip install --upgrade pip
pip install -r requirements.txt
```

### 3. Configure offline speech models

- **Vosk (Lightweight CPU engine):** Download `vosk-model-small-en-us-0.15` (~40 MB) from `https://alphacephei.com/vosk/models` and extract it under `models/vosk/` (or set `VOXARE_VOSK_MODEL_DIR`).
- **faster-whisper (Optional comparison engine, default `base.en` ~142 MB):**
  ```powershell
  python -c "from faster_whisper import WhisperModel; WhisperModel('base.en', device='cpu', compute_type='int8', download_root='models/faster-whisper')"
  ```
  Or set `$env:VOXARE_WHISPER_ALLOW_DOWNLOAD = "true"` to allow on-demand caching. Keep `models/` untracked (ignored in `.gitignore`).

### 4. Start the FastAPI backend (Port `8001`)

The Vite dashboard proxies `/health` and `/api` to `http://127.0.0.1:8001` by default (configurable via `VITE_BACKEND_URL`):

```powershell
uvicorn backend.main:app --reload --port 8001
```

Verify backend & speech readiness:

```powershell
Invoke-RestMethod -Uri http://127.0.0.1:8001/health
Invoke-RestMethod -Uri http://127.0.0.1:8001/api/speech/engines
```

### 5. Run the React + Vite companion dashboard

In a second PowerShell terminal:

```powershell
cd dashboard
npm install
npm run dev
```

Open in a compact `400×880` side-by-side browser window (standard browser app window, not a native OS overlay):

```powershell
Start-Process "msedge.exe" "--app=http://localhost:5173 --window-size=400,880"
```

### 6. Run automated tests and frontend build

```powershell
# Backend tests (from VOXARE root)
.\.venv\Scripts\python.exe -m pytest -q

# Frontend TypeScript check + production build
cd dashboard
npm run build
```

---

## Documentation

- [Architecture Guide](docs/ARCHITECTURE.md) — Module responsibilities, pipeline flow, and safety rules.
- [Benchmark Dataset Guide](assets/audio/benchmark/README.md) — Starter voice prompts and manifest workflow.
- [Dashboard Guide](dashboard/README.md) — Frontend setup and companion window instructions.
