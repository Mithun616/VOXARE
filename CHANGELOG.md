# Changelog

All notable changes to **VOXARE** are documented in this file.

## [0.2.0] - 2026-12-04 (Evaluation Excellence & Full-Pipeline Hardening)

### Added
- **Deterministic Decision Engine (`backend/engine/decision_engine.py`)**: Static `CARD_CATALOG`, stale snapshot detection (`captured_at_ms`/`max_age_ms`), confirmation-gated confidence enforcement, legal placement checks (intact vs. destroyed enemy princess towers), and sequential multi-action queue revalidation across hand and elixir.
- **VOXARE Mock Arena & Safe Execution Router (`backend/simulation/`)**: Thread-safe in-memory Mock Arena (`GET /api/arena/state`, `POST /api/arena/reset`) and `SafeExecutionRouter` (`POST /api/pipeline/execute`) strictly isolating executable simulation (`MOCK_ARENA`) from read-only live recommendations (`ADVISORY_ONLY`).
- **Calibrated HUD Analyzer (`backend/vision/hud_analyzer.py`)**: Automatic bottom-HUD boundary detection (`hud_top_y`), dark elixir track + magenta fill calibration, and 4 active card-slot bounding boxes exposed via `POST /api/vision/analyze-hud`, without fabricating unverified card names.
- **Hardening & Tooling**: `pyproject.toml`, `requirements-dev.txt`, `.env.example`, `.editorconfig`, `.pre-commit-config.yaml`, `SlidingWindowRateLimiter` (`429`), request worker timeouts (`504`), defensive HTTP security headers, thread locks around lazy Vosk/Whisper model loading, and GitHub CI/community governance files.
- **Frontend Pipeline Integration & Accessibility**: `Mock Arena (Execute)` vs `Advisory Only (Read-Only)` toggle, `Reset Arena` button, `prefers-reduced-motion` CSS support, responsive mobile/desktop breakpoints, ESLint + `jsx-a11y`, and Vitest + Testing Library UI tests.

## [0.1.0] - Milestones 1–2B (Foundation, Speech Recognition & Vision Analysis)

### Added
- FastAPI backend foundation with screenshot validation (`screenshot_loader.py`), battlefield river/bridge/tower region analysis (`battlefield_analyzer.py`, `battlefield_preview.py`), real browser Web Audio microphone capture (`16 kHz` mono WAV), Vosk + Faster-Whisper STT benchmark service, confidence-aware Clash Royale intent parser (`intent_parser.py`), and dark companion React dashboard.
