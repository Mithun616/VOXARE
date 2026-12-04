# VOXARE Frontend Dashboard

React + Vite dark gaming dashboard for VOXARE (Milestone 1 UI with simulated voice/validation data and live FastAPI `GET /health` check).

## Setup & Run (Windows PowerShell)

1. Start the FastAPI backend from the project root (`VOXARE/`):

```powershell
.\.venv\Scripts\Activate.ps1
uvicorn backend.main:app --reload
```

2. In a second terminal, install dependencies and start the Vite dashboard:

```powershell
cd dashboard
npm install
npm run dev
```

Vite proxies `/health` to `http://127.0.0.1:8000/health` during development.

## Production Build Check

```powershell
cd dashboard
npm run build
```
