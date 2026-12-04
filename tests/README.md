# VOXARE Test Suite Guide

The VOXARE test suite combines unit tests, API security/contract checks, computer-vision integration tests against bundled screenshots, property-based tests (Hypothesis), and frontend React/Testing Library tests (Vitest).

## Running Tests Locally

### Backend (`pytest` + Coverage)
```powershell
.\.venv\Scripts\python.exe -m pytest --cov=backend --cov-report=term-missing
```
Configuration lives in [`pyproject.toml`](../pyproject.toml) (`fail_under = 80`).

### Frontend (`vitest`)
```powershell
cd dashboard
npm test
```

## Test Modules Overview

| File | Coverage Scope | External Model Required? |
| --- | --- | --- |
| [`test_health.py`](test_health.py) | `GET /health` schema & service metadata | No |
| [`test_screenshot_loader.py`](test_screenshot_loader.py) | File existence, dimension bounds, non-image rejection | No |
| [`test_battlefield_analyzer.py`](test_battlefield_analyzer.py) | River band, bridge, tower states, lane regions on `720x1600` & scaled inputs | No |
| [`test_battlefield_preview.py`](test_battlefield_preview.py) | Preview image generation & non-mutation of original resolution | No |
| [`test_hud_analyzer.py`](test_hud_analyzer.py) | Calibrated elixir & 4-slot detection (`game_screen_01..04.png`) + `POST /api/vision/analyze-hud` | No |
| [`test_commands.py`](test_commands.py) | Intent parsing, aliases (`mini pekka`, `hog`), action types, targets | No |
| [`test_speech.py`](test_speech.py) | WAV validation, 16 kHz enforcement, Vosk mock service & endpoints | No (mocked recognizer) |
| [`test_speech_benchmark.py`](test_speech_benchmark.py) | WER calculation, CUDA->CPU fallback logic, Vosk vs Whisper orchestration | No (stubbed models) |
| [`test_speech_accuracy.py`](test_speech_accuracy.py) | Filler stripping, regional phrasing, ambiguous lane rejection, no silent overwrites | No (stubbed recognizer) |
| [`test_engine_and_simulation.py`](test_engine_and_simulation.py) | `CARD_CATALOG`, freshness checks, sequential queue validation, `MockArena`, `SafeExecutionRouter` isolation, security headers, HTTP `429` rate limiter | No |
| [`test_security_and_api.py`](test_security_and_api.py) | 10 MB upload cap (`413`), 500-char limit (`422`), CORS non-wildcard, singleton recognizer reuse | No |
| [`test_parser_properties.py`](test_parser_properties.py) | Hypothesis property tests for original-transcript preservation, confidence safety gates, WER bounds | No |
| [`dashboard/src/__tests__/App.test.tsx`](../dashboard/src/__tests__/App.test.tsx) | Skip link, landmarks, `Mock Arena` vs `Advisory Only` toggle, `Reset Arena`, disconnected state, mic error `role="alert"` | No (mocked `fetch`) |
