# VOXARE Frontend Companion Dashboard

React + Vite + TypeScript compact dark gaming companion UI for VOXARE (`360–420px` side-by-side layout) featuring real Web Audio `16 kHz` mono WAV microphone capture, offline STT & benchmark views, deterministic command parsing display, sample card/elixir context, and Stage 1 battlefield reference overlays.

## Setup & Run (Windows PowerShell)

1. Start the FastAPI backend on port `8001` from the project root (`VOXARE/`):

```powershell
.\.venv\Scripts\Activate.ps1
uvicorn backend.main:app --reload --port 8001
```

2. In a second PowerShell terminal, install dependencies and start Vite:

```powershell
cd dashboard
npm install
npm run dev
```

Vite proxies `/health` and `/api` to `http://127.0.0.1:8001` by default (override with `VITE_BACKEND_URL` if running the backend on another port).

## Open as a Companion Browser Window (`360–420px` Width)

Once `npm run dev` is running at `http://localhost:5173`, launch it in a compact borderless browser window beside another application (standard browser window, not a native always-on-top OS overlay):

```powershell
Start-Process "msedge.exe" "--app=http://localhost:5173 --window-size=400,880"
```

*(Or replace `msedge.exe` with `chrome.exe`.)*

## Production Build & TypeScript Check

```powershell
cd dashboard
npm run build
```
