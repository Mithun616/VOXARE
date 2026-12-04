# Contributing to VOXARE

Thank you for helping improve **VOXARE** (Context-Aware Voice Gaming Engine — PS-AI-01).

## Core Principles

1. **Preserve Safe Execution Boundaries:** Never add ADB, UI automation, PyAutoGUI, macro injection, or live-game control code. Keep executable gameplay actions isolated to `backend/simulation/mock_arena.py` under `ExecutionMode.MOCK_ARENA`, while keeping `ExecutionMode.ADVISORY_ONLY` read-only.
2. **Honesty in Documentation & Metrics:** Only report verified measurements, test outputs, and implemented capabilities. Label heuristic vs. calibrated CV outputs and synthetic vs. human benchmarks explicitly.
3. **Zero Silent Ambiguity:** Never silently overwrite uncertain ASR card names or lane targets without preserving `original_transcript` and gating confirmation via `confirmation_required`.

## Local Development Setup

### Prerequisites
- Python 3.11 (`.\.venv`)
- Node.js 20+ and npm (`dashboard/`)
- Optional offline models in `models/` (excluded from Git; see `README.md`)

### Backend Commands
```powershell
.\.venv\Scripts\python.exe -m pip install -r requirements.txt -r requirements-dev.txt
.\.venv\Scripts\python.exe -m ruff check backend tests
.\.venv\Scripts\python.exe -m ruff format --check backend tests
.\.venv\Scripts\python.exe -m mypy backend
.\.venv\Scripts\python.exe -m pytest --cov=backend --cov-report=term-missing
```

### Frontend Commands
```powershell
cd dashboard
npm ci
npm run lint
npm test
npm run build
```

## Pull Request Workflow

1. Branch from `main` using a descriptive name (e.g., `feat/hud-calibration` or `fix/rate-limiter`).
2. Keep PRs focused, clean, and accompanied by unit or integration tests.
3. Verify all backend (`ruff`, `mypy`, `pytest --cov`) and frontend (`eslint`, `vitest`, `tsc`/`vite build`) checks pass locally before opening a PR.
4. Fill out [`.github/PULL_REQUEST_TEMPLATE.md`](.github/PULL_REQUEST_TEMPLATE.md) accurately.
