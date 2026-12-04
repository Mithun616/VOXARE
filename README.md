# VOXARE — Context-Aware Voice Gaming Engine (`PS-AI-01`)

**Team:** Team Zyclops · **Repository:** [`Mithun616/VOXARE`](https://github.com/Mithun616/VOXARE) · **Problem Statement:** `PS-AI-01` — Voice-to-Action Clash Royale Controller

VOXARE is a local-first, voice-powered gaming controller and companion interface designed to capture real microphone speech (`16 kHz` mono PCM WAV), transcribe offline via **Vosk** and **Faster-Whisper**, parse Clash Royale tactics with conservative confidence gating, analyze Clash Royale screenshots and bottom HUDs via OpenCV, deterministically validate ordered command queues, and safely execute moves inside **VOXARE Mock Arena** while keeping real-game interaction strictly read-only.

---

## 1. Non-Negotiable Safety Policy

> **VOXARE NEVER automates live Clash Royale.** There is zero ADB control, zero PyAutoGUI/Win32 click injection, zero macro recording, and zero memory hooking.

| Execution Mode | Enum Value | Validates State & Rules? | Mutates State? | Real-Game Control? |
| --- | --- | --- | --- | --- |
| **Mock Arena** | `ExecutionMode.MOCK_ARENA` | Yes (hand, elixir, placement, freshness) | Yes (**in-memory `MockArena` only**: deducts elixir, cycles card, logs audit trail) | **None** |
| **Advisory Only** | `ExecutionMode.ADVISORY_ONLY` | Yes (sample/external snapshot) | **No** (`executed=False`, `blocked_by_safety_policy=True`) | **None (Enforced Read-Only)** |

---

## 2. End-to-End Architecture

```mermaid
flowchart LR
    Browser["React Companion Dashboard<br/>360-420px Accessible UI"] -->|"16 kHz Mono WAV"| API["FastAPI Boundary<br/>CORS, CSP/Headers, Rate Limit, Timeouts"]
    API --> STT["Speech Layer<br/>Vosk + Faster-Whisper (CPU/CUDA)"]
    STT -->|"Raw Text + Confidence"| NLP["Command Parser<br/>Safe Corrections & Confirmation Gate"]
    API -->|"PNG/JPEG Screenshot"| CV["Vision Layer<br/>Battlefield Bounds + Calibrated HUD Elixir"]
    NLP --> Engine["Decision Engine<br/>Stale Gate, Catalog, Queue Revalidation"]
    CV -->|"HUD Bounds & Elixir"| Engine
    Engine -->|"mock_arena"| Sim["VOXARE Mock Arena<br/>Isolated Hand/Elixir Cycle"]
    Engine -->|"advisory_only"| Adv["Read-Only Advisory Router<br/>Never Executes"]
    Sim --> Browser
    Adv --> Browser
```

See [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) for module-level design details.

---

## 3. Problem Statement (`PS-AI-01`) Alignment & Honest Status

| Capability | Status | Implementation & Verification Notes |
| --- | --- | --- |
| Real microphone audio capture | **Implemented & Tested** | Browser Web Audio API -> `16 kHz`, mono, `16-bit PCM WAV` (`dashboard/src/utils/audioRecorder.ts`, verified WAV decoder tests) |
| Offline speech recognition | **Implemented & Benchmarked** | Dual engine support: `Vosk` & `Faster-Whisper` behind `threading.Lock()`, WER/card/lane benchmarking |
| Gaming command understanding | **Implemented & Tested** | Multi-step parser (`deploy`, `save_elixir`), phonetic repair suggestions, explicit confirmation gate |
| Battlefield region analysis | **Implemented & Tested** | Original-resolution check, automatic HUD/river/stone boundaries + manual tower references |
| HUD & elixir CV analysis | **Implemented & Tested** | Calibrated dark track + magenta elixir fill (`0..10`) + 4 card-slot bounding boxes (`hud_analyzer.py`) |
| Card artwork classification | **Not Bundled (Honest Limitation)** | Slot locations & presence confidence are returned; `recognized_card` stays `None` (never guessed) |
| Deterministic decision engine | **Implemented & Tested** | Static 25-card catalog, stale-state rejection, tower legality checks, multi-action queue revalidation |
| Safe execution & simulation | **Implemented & Tested** | Stateful `MockArena` + policy-enforcing `SafeExecutionRouter`; live Clash Royale untouched |
| Companion UI & accessibility | **Implemented & Tested** | React 19 + TypeScript UI with ESLint `jsx-a11y`, `prefers-reduced-motion`, Vitest suite |

---

## 4. Key Engineering Features

- **Confidence-Gated Intent Parsing (`backend/commands/intent_parser.py`)**: Preserves `original_transcript`, strips filler words, splits compound `"and ..."` instructions, rejects ambiguous targets (e.g. `"in the lane"` without left/right), and refuses autonomous execution whenever ASR confidence drops below `0.65` or conservative repairs (e.g. `"right blood"` -> `"right bridge"`) require user confirmation.
- **Sequential Queue Revalidation (`backend/engine/decision_engine.py`)**: Validates every step against `captured_at_ms` freshness (`<= max_age_ms`), checks placement legality (e.g., troops cannot deploy directly onto intact enemy princess towers), and simulates progressive hand cycling & elixir deduction across multi-action queues.
- **Calibrated HUD & Battlefield Vision (`backend/vision/`)**: Measures dimensions strictly from original screenshots (never from diagnostic previews), automatically detects bottom HUD boundaries (`hud_top_y`), river bands, and elixir bar fill without fabricating card names.
- **Defensive API Hardening (`backend/main.py`)**: Enforces 10 MB upload caps (`413`), sliding-window per-client rate limiting (`429`) on inference routes, bounded worker thread execution (`asyncio.wait_for`, `504`), restrictive HTTP security headers, and strict localhost CORS origins.

---

## 5. Prerequisites & Tech Stack

- **Backend:** Python `3.11+`, FastAPI, Pydantic v2, OpenCV (`opencv-python`), NumPy, Pillow, Vosk (`0.3.45`), `faster-whisper` (`CTranslate2`)
- **Frontend:** Node.js `20+`, React `19`, Vite `6`, TypeScript `5.8`
- **Quality & Testing:** Ruff, Mypy, Pytest + `pytest-cov`, Hypothesis, `pip-audit`, ESLint (`eslint-plugin-jsx-a11y`), Vitest, React Testing Library

---

## 6. Quickstart (Local Development)

### 1. Configure Environment Variables (Optional)
Copy the template if you want custom paths or limits (never commit `.env`):
```powershell
Copy-Item .env.example .env
```

### 2. Backend Setup (`.venv`)
```powershell
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install --upgrade pip
.\.venv\Scripts\python.exe -m pip install -r requirements.txt -r requirements-dev.txt
.\.venv\Scripts\python.exe -m uvicorn backend.main:app --host 127.0.0.1 --port 8001 --reload
```

### 3. Frontend Setup (`dashboard/`)
```powershell
cd dashboard
npm ci
npm run dev
```
Open the local URL printed by Vite (default `http://localhost:5173`). Vite proxies `/health` and `/api/*` directly to `http://127.0.0.1:8001`.

### 4. Offline Speech Models (Excluded from Git)
Model binaries under `models/` are gitignored:
- **Vosk (`models/vosk/vosk-model-small-en-us-0.15`)**: Required for offline Vosk transcription.
- **Faster-Whisper (`models/faster-whisper/`)**: Defaults to `base.en` via `faster-whisper`; falls back automatically from CUDA `float16` to CPU `int8` when CUDA runtime libraries (e.g. `cublas64_12.dll`) are absent.

---

## 7. API Endpoints Summary

| Method & Path | Purpose | Security / Bounds |
| --- | --- | --- |
| `GET /health` | Backend liveness & version check | FastAPI security headers |
| `GET /api/speech/status` | Offline Vosk model readiness check | Path validation |
| `GET /api/speech/engines` | Hardware summary + Vosk / Faster-Whisper status | Safe introspection |
| `POST /api/speech/transcribe` | Transcribe `16-bit PCM WAV` offline | `<=10 MB` (`413`), rate-limited (`429`), timeout (`504`) |
| `POST /api/speech/benchmark` | Compare Vosk vs Faster-Whisper on identical WAV audio | `<=10 MB` (`413`), rate-limited (`429`), timeout (`504`) |
| `POST /api/commands/parse` | Parse transcript -> structured actions & confirmation state | `transcript <= 500` chars (`422`) |
| `GET /api/arena/state` | Inspect current VOXARE Mock Arena hand, elixir, history | Thread-safe read |
| `POST /api/arena/reset` | Reset Mock Arena hand/elixir/history | Pydantic validated (`elixir 0..10`) |
| `POST /api/pipeline/execute` | Parse + validate + route via `mock_arena` or `advisory_only` | Enforces read-only policy on `advisory_only` |
| `POST /api/vision/analyze-hud` | Detect HUD bounds, elixir level & 4 card-slot boxes | `<=10 MB` (`413`), worker timeout (`504`) |

---

## 8. Speech Recognition & Vision Benchmarks (Measured Evidence)

Full benchmark tables and reproduction steps live in [`docs/benchmarks.md`](docs/benchmarks.md).

### Speech Engine Benchmark (12-Prompt Synthetic Windows SAPI TTS Set)
- **Limitation disclosed:** Evaluated on `12` synthetic `16 kHz` mono Windows SAPI TTS WAV prompts (`cpu/default` for Vosk; `cpu/int8` after runtime CUDA fallback on MX550 for Faster-Whisper `base.en`). No personal human microphone recordings are committed.
- **Vosk (`cpu/default`):** Avg WER `0.1530`, Exact Match `58.33%` (`7/12`), Card Match `63.64%` (`7/11`), Lane `100%` (`4/4`), Location `100%` (`11/11`), Action `100%` (`12/12`), Mean Latency `2637.57 ms`.
- **Faster-Whisper `base.en` (`cpu/int8`):** Avg WER `0.0833`, Exact Match `91.67%` (`11/12`), Card Match `100%` (`11/11`), Lane `100%` (`4/4`), Location `100%` (`11/11`), Action `91.67%` (`11/12` — `eval_09` confidence `0.462` safely gated out), Mean Latency `2038.02 ms`.

### Calibrated Vision HUD Benchmark (`tests/test_hud_analyzer.py`)
- `assets/screenshots/game_screen_01.png` (`720x1600`): `hud_detected=True`, `elixir_estimate=8` (`raw_fill=8.21`), `4` card slots.
- `assets/screenshots/game_screen_02.png` (`720x1600`): `hud_detected=True`, `elixir_estimate=4` (`raw_fill=4.21`), `4` card slots.
- `assets/screenshots/game_screen_03.png` (`720x1600`): `hud_detected=True`, `elixir_estimate=5` (`raw_fill=5.20`), `4` card slots.
- `assets/screenshots/game_screen_04.png` (`720x1600`): `hud_detected=False` (non-HUD screen cleanly detected with explicit limitation note).

---

## 9. Security & Privacy Architecture

See [`SECURITY.md`](SECURITY.md) for the full policy and vulnerability reporting process:
- Strict payload bounds (`10 MB` file cap, `0.1s–30.0s` WAV bounds, `500`-char transcript max).
- `SlidingWindowRateLimiter` returning `HTTP 429` on `/api/speech/transcribe` and `/api/speech/benchmark` bursts.
- Worker thread offload + `asyncio.wait_for` deadline returning `HTTP 504`.
- Response security headers (`X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy`, `Permissions-Policy`, restrictive `Content-Security-Policy`) and non-wildcard CORS allowlist.
- Dependency vulnerability auditing verified locally: `pip-audit -r requirements.txt` (`No known vulnerabilities found`) and `npm audit --omit=dev` (`found 0 vulnerabilities`). Dev-only `vitest` transitive advisories are tracked separately via `npm audit`.

---

## 10. Accessibility (`WCAG 2.1 AA` Practices)

See [`docs/ACCESSIBILITY.md`](docs/ACCESSIBILITY.md) for details:
- Skip-to-main navigation link (`#vx-main`), `<header>` / `<main>` landmarks, `role="tablist"` / `role="tab"` with `aria-selected`, and `role="status"` / `role="alert"` live regions.
- High-contrast `:focus-visible` indicator rings across all interactive controls.
- `@media (prefers-reduced-motion: reduce)` honoring user motion preferences.
- Verified with `eslint-plugin-jsx-a11y` (`0` errors/warnings) and Vitest + Testing Library UI checks (`dashboard/src/__tests__/App.test.tsx`).

---

## 11. Verification, Coverage & CI/CD

### Backend Verification Commands
```powershell
.\.venv\Scripts\python.exe -m ruff check backend tests
.\.venv\Scripts\python.exe -m ruff format --check backend tests
.\.venv\Scripts\python.exe -m mypy backend
.\.venv\Scripts\python.exe -m pytest --cov=backend --cov-report=term-missing
.\.venv\Scripts\python.exe -m pip check
.\.venv\Scripts\python.exe -m pip_audit -r requirements.txt
```
- **Observed Backend Results:** `59 passed` across `12` test modules, **`90.99%` (`91%`)** statement coverage (`1953` statements, `176` missed; `fail_under=80` satisfied), Ruff `All checks passed!` (`38` files formatted), Mypy `Success: no issues found in 26 source files`, `pip check` clean, `pip-audit` 0 known CVEs.

### Frontend Verification Commands
```powershell
cd dashboard
npm run lint
npm test
npm run build
npm audit --omit=dev
```
- **Observed Frontend Results:** ESLint (`jsx-a11y` + `typescript-eslint` + `react-hooks`) clean, Vitest `5 passed` (`App.test.tsx`), `tsc -b && vite build` succeeded cleanly, `npm audit --omit=dev` reported `0` vulnerabilities.

### CI Workflows
Automated checks run on push/PR to `main` via [`.github/workflows/ci.yml`](.github/workflows/ci.yml), paired with Dependabot updates in [`.github/dependabot.yml`](.github/dependabot.yml).

---

## 12. Repository Structure

```text
VOXARE/
├── .github/                  # CI workflow, Dependabot, PR & issue templates
├── assets/
│   ├── previews/             # Stage 1 & 2 battlefield diagnostic images
│   └── screenshots/          # Reference 720x1600 screenshots (01..05)
├── backend/
│   ├── commands/             # Intent parser & conservative correction layer
│   ├── engine/               # Deterministic decision engine & 25-card catalog
│   ├── models/               # Pydantic schemas (vision, battlefield, speech, commands, engine)
│   ├── simulation/           # Thread-safe MockArena & SafeExecutionRouter
│   ├── speech/               # WAV validator, Vosk, Faster-Whisper, WER benchmark
│   ├── vision/               # Screenshot loader, battlefield analyzer, calibrated HUD analyzer
│   ├── config.py             # Environment settings
│   └── main.py               # FastAPI server, middleware, rate limiter, API routes
├── dashboard/                # React 19 + Vite + TypeScript companion UI & Vitest tests
├── docs/                     # ARCHITECTURE.md, ACCESSIBILITY.md, benchmarks.md
├── tests/                    # Unit, security, vision, speech, property-based & API tests
├── .editorconfig
├── .env.example
├── .gitignore
├── .pre-commit-config.yaml
├── CHANGELOG.md
├── CODE_OF_CONDUCT.md
├── CONTRIBUTING.md
├── pyproject.toml            # Ruff, Mypy, Pytest & Coverage configuration
├── requirements.txt
├── requirements-dev.txt
└── SECURITY.md
```

---

## 13. Requirement-to-Evidence Traceability Table

| Evaluation Area | Requirement / Control | File / Module Evidence | Automated Verification |
| --- | --- | --- | --- |
| Problem Statement | End-to-end voice -> STT -> parse -> validate -> safe Mock Arena | `backend/main.py`, `backend/engine/decision_engine.py`, `backend/simulation/` | `tests/test_engine_and_simulation.py` (`6` tests) |
| Problem Statement | Read-only live protection (`ADVISORY_ONLY` never executes) | `backend/simulation/execution_router.py` (`SafeExecutionRouter`) | `test_mock_arena_and_safe_execution_router_isolation` |
| Problem Statement | Calibrated HUD elixir & 4-slot detection without fake cards | `backend/vision/hud_analyzer.py` | `tests/test_hud_analyzer.py` (`3` tests) |
| Code Quality | Typed models, clean formatting, strict lint & type checking | `pyproject.toml`, `dashboard/eslint.config.js` | `ruff check/format`, `mypy backend` (`26` files), `eslint .` |
| Security | Upload bounds, HTTP headers, rate limiter, timeouts, clean deps | `backend/main.py` (`SlidingWindowRateLimiter`), `SECURITY.md` | `test_security_and_api.py`, `test_speech_rate_limiter_enforces_429_and_recovers`, `pip-audit`, `npm audit --omit=dev` |
| Efficiency | Thread-safe lazy singletons, worker pool offload, timeouts | `vosk_recognizer.py`, `faster_whisper_recognizer.py`, `main.py` | `test_shared_vosk_recognizer_instance_avoids_duplicate_model_loads` |
| Testing | High statement coverage + property-based safety invariants | `tests/`, `tests/test_parser_properties.py`, `App.test.tsx` | `59` Python tests (`90.99%` cov) + `5` Vitest tests |
| Accessibility | Landmarks, skip link, keyboard/focus, reduced motion, ARIA | `dashboard/src/App.tsx`, `styles.css`, `docs/ACCESSIBILITY.md` | `eslint-plugin-jsx-a11y`, `App.test.tsx` |

---

## 14. Known Honest Limitations & Future Roadmap

1. **Card Artwork Classification:** `hud_analyzer.py` calibrates elixir levels and 4 active card-slot rectangles, while card identity (`recognized_card`) requires manual selection or a curated template/classifier dataset in a future release.
2. **Tower Destruction Vision:** `battlefield_analyzer.py` combines automatic river/HUD/arena detection with manual Stage 1 reference overlays (`battlefield_preview.py`); automated tower health/rubble classification remains future work.
3. **Human Live-Mic Match Dataset:** Speech metrics in `docs/benchmarks.md` currently measure a 12-prompt synthetic SAPI TTS baseline rather than live human microphone audio under noisy gameplay.
4. **Live Screen Capture / Authorized Game Integration:** Not implemented; VOXARE intentionally stops at read-only `ADVISORY_ONLY` guidance for real gameplay and stateful execution inside `MockArena`.

---

## 15. Governance & Licensing Notice

- Contributions are governed by [`CONTRIBUTING.md`](CONTRIBUTING.md), [`CODE_OF_CONDUCT.md`](CODE_OF_CONDUCT.md), and [`SECURITY.md`](SECURITY.md).
- No repository `LICENSE` file has been added automatically so all Team Zyclops contributors can agree on an open-source license explicitly before publishing licensing terms.
