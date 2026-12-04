# VOXARE Frontend Companion Dashboard

React + Vite compact dark gaming companion UI for VOXARE (designed for a `360–420px` side-by-side desktop browser window, with simulated voice/validation data and live FastAPI `GET /health` checking).

## Setup & Run (Windows PowerShell)

1. Start the FastAPI backend from the project root (`VOXARE/`):

```powershell
.\.venv\Scripts\Activate.ps1
uvicorn backend.main:app --reload
```

2. In a second PowerShell terminal, install dependencies and start Vite:

```powershell
cd dashboard
npm install
npm run dev
```

Vite proxies `/health` to `http://127.0.0.1:8000/health` during development.

## Open as a Companion Browser Window (`360–420px` Width)

Once `npm run dev` is running at `http://localhost:5173`, you can launch it in a compact, borderless browser app window beside another desktop application (this is a standard browser window, not a native always-on-top OS overlay):

**Microsoft Edge (Windows PowerShell):**
```powershell
Start-Process "msedge.exe" "--app=http://localhost:5173 --window-size=400,880"
```

**Google Chrome (Windows PowerShell):**
```powershell
Start-Process "chrome.exe" "--app=http://localhost:5173 --window-size=400,880"
```

## Production Build Check

```powershell
cd dashboard
npm run build
```
