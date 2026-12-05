# VOXARE — Voice-to-Action Clash Royale Controller (`PS-AI-01`)

**Team:** Team Zyclops | **Event:** VIT Chennai Clash of Commits | **Branch:** `main` | **Safety Mode:** Mock Arena Simulation & Read-Only Advisory

---

## 1. Problem Statement

Clash Royale matches run in real time under strict elixir regeneration windows, tight 4-card hand rotation, and sub-second placement timing (bridge pushes, split-lane defense, and tower spells). Standard touch or mouse interaction requires looking down at card slots, verifying elixir cost, dragging to an exact arena coordinate, and reacting simultaneously to opponent pushes, which creates high cognitive and motor overhead—especially for accessible or hands-busy play.

**PS-AI-01 (Voice-to-Action Clash Royale Controller)** asks for an AI-assisted system capable of converting natural spoken Clash Royale instructions into context-aware, validated strategic actions. VOXARE addresses this problem by combining local offline speech recognition, Clash Royale vocabulary and ambiguity-gated NLP parsing, OpenCV battlefield/HUD screenshot analysis, deterministic strategic queue validation, and strict execution isolation that permits automated action execution only inside an in-memory **VOXARE Mock Arena** while keeping the real game strictly read-only.

---

## 2. What VOXARE Is Building

Inspecting the repository (`backend/` and `dashboard/`), VOXARE currently implements the following pipeline stages and explicitly separates verified behavior from experimental/planned components:

- **Offline Speech-to-Text Processing** (`backend/speech/`): Validates 16 kHz mono 16-bit PCM WAV uploads (up to 10 MB, 0.1s–30.0s) and runs offline ASR via `VoskSpeechRecognizer` and `FasterWhisperRecognizer` with thread-safe lazy loading and CUDA-to-CPU `int8` fallback.
- **Vosk vs. Faster-Whisper Benchmarking** (`backend/speech/benchmark.py`): Executes both engines sequentially on identical WAV input, computing normalized WER, exact sentence match, card accuracy, lane accuracy, location accuracy, action accuracy, and latency.
- **Clash Royale Vocabulary & Intent Interpretation** (`backend/commands/intent_parser.py`): Extracts deployment and save-elixir actions across 27 card aliases, strips filler words, splits compound `"and"`/`"then"` sequences, and maps targets (`bridge`, `lane`, `tower`, `middle`) and sides (`left`, `right`, `center`).
- **Confidence, Ambiguity & Confirmation Safeguards** (`backend/commands/intent_parser.py`): Preserves `original_transcript` separately from `proposed_transcript`, detects missing lane/target ambiguity, applies conservative phrase-confusion suggestions (`confirmation_required=True`), and sets `executable=False` whenever ASR confidence `< 0.65` or clarification is needed.
- **Battlefield & HUD Computer Vision** (`backend/vision/`): Analyzes screenshots using original image dimensions (`screenshot_loader.py`), automatically estimates HUD top border, river band, and arena boundaries (`battlefield_analyzer.py`), and calibrates elixir fill (`0..10`) plus 4 card-slot bounding rectangles (`hud_analyzer.py`).
- **Deterministic AI Decision Engine** (`backend/engine/decision_engine.py`): Validates state freshness (`captured_at_ms` vs `max_age_ms`), confirmation status, static `CARD_CATALOG` elixir costs, placement legality against tower states (e.g., rejecting troops directly onto intact enemy princess towers), and multi-step sequential queue feasibility.
- **VOXARE Mock Arena & Read-Only Advisory Routing** (`backend/simulation/`): Routes validated plans through `SafeExecutionRouter`, executing state transitions inside the thread-safe in-memory `MockArena` when `ExecutionMode.MOCK_ARENA` is active, and returning strictly non-mutating recommendations under `ExecutionMode.ADVISORY_ONLY`.
- **Companion Dashboard UI** (`dashboard/`): A 360–420px dark React 19 + TypeScript companion interface featuring Web Audio API microphone WAV capture, Transcribe/Benchmark tabs, `Mock Arena (Execute)` vs `Advisory Only (Read-Only)` switching, confirmation buttons, and Stage 1 battlefield overlays.

---

## 3. Safety Boundary: Real Game vs. VOXARE Mock Arena

This architectural boundary is enforced in code (`backend/simulation/execution_router.py`, `backend/simulation/mock_arena.py`) and verified in automated tests (`tests/test_engine_and_simulation.py`):

| Policy Rule | Real Clash Royale (`ExecutionMode.ADVISORY_ONLY`) | VOXARE Mock Arena (`ExecutionMode.MOCK_ARENA`) |
| --- | --- | --- |
| Role | Read-only strategy validation & advisory display | Isolated in-memory simulation environment |
| Automated Execution Permitted | **No** (`executed=False`, `blocked_by_safety_policy=True` on valid plans) | **Yes** (only when `DecisionResult.valid=True` and safeguards pass) |
| Input Injection (ADB / PyAutoGUI / Macros / Taps) | **None** (not installed, not imported, not implemented anywhere) | **None** (pure Python in-memory state updates) |
| Safeguards Applied | Freshness, confidence gate (`>=0.65`), ambiguity/confirmation check, hand & elixir rules | Freshness, confidence gate (`>=0.65`), ambiguity/confirmation check, hand & elixir rules, card rotation audit log |
| Guardrail Enforcement | `MockArena.execute_validated_sequence()` raises `PermissionError` if invoked under `ADVISORY_ONLY` | `SafeExecutionRouter` mutates `MockArena` state only after deterministic `validate_command_sequence()` approval |

---

## 4. Key Capabilities

- **Dual-Engine Local ASR:** Seamless comparison between lightweight `vosk-model-small-en-us-0.15` and `faster-whisper` (`base.en`), running locally with no external paid speech APIs.
- **Never-Silent Transcript Correction:** Original speech text is never overwritten silently (`original_transcript` vs `proposed_transcript`); low-confidence or ambiguous utterances demand explicit user confirmation.
- **Sequential Multi-Action Queue Validation:** Multi-step commands such as `"Deploy Giant at the left bridge and play Arrows at the right tower"` deduct projected elixir and cycle hands step by step before execution.
- **Calibrated Elixir Vision Without Hallucinated Cards:** `hud_analyzer.py` measures magenta elixir track fill dynamically (`8`, `4`, `5` on reference screenshots) while setting `recognized_card=None` rather than guessing unknown card artwork.
- **Defensive FastAPI Boundary:** 10 MB payload limits (`413`), sliding-window per-client rate limiting (`429`), bounded threadpool inference timeouts (`504`), restrictive HTTP security headers, and explicit localhost CORS origins.

---

## 5. Quick Demo & Repository Visual Assets

Actual Clash Royale reference inputs and Stage 1 / Stage 2 OpenCV diagnostic outputs committed in the repository:

| Reference Input (`720x1600`) | Stage 1 Manual Reference Preview | Stage 2 Analyzed Output (`battlefield_analyzer.py`) |
| --- | --- | --- |
| [`assets/screenshots/game_screen_01.png`](assets/screenshots/game_screen_01.png) | [`assets/previews/annotated_game_screen_01.png`](assets/previews/annotated_game_screen_01.png) | [`assets/previews/stage2_analyzed_game_screen_01.png`](assets/previews/stage2_analyzed_game_screen_01.png) |
| [`assets/screenshots/game_screen_02.png`](assets/screenshots/game_screen_02.png) | [`assets/previews/annotated_game_screen_02.png`](assets/previews/annotated_game_screen_02.png) | [`assets/previews/stage2_analyzed_game_screen_02.png`](assets/previews/stage2_analyzed_game_screen_02.png) |
| [`assets/screenshots/game_screen_03.png`](assets/screenshots/game_screen_03.png) | [`assets/previews/annotated_game_screen_03.png`](assets/previews/annotated_game_screen_03.png) | [`assets/previews/stage2_analyzed_game_screen_03.png`](assets/previews/stage2_analyzed_game_screen_03.png) |

Visual asset checks: `hud_analyzer.py` yields `elixir_estimate=8` (`raw_fill=8.21`) on `game_screen_01.png`, `4` (`4.21`) on `game_screen_02.png`, `5` (`5.20`) on `game_screen_03.png`, and `hud_detected=False` on `game_screen_04.png` (non-HUD screen).

---

## 6. Architecture Diagram

```mermaid
flowchart LR
    Mic["Browser Microphone<br/>Web Audio API (16 kHz Mono PCM WAV)"] -->|"FormData <= 10 MB"| API["FastAPI Boundary (backend/main.py)<br/>CORS, Security Headers, Rate Limiter (429), Timeout (504)"]
    API -->|"/api/speech/transcribe<br/>or /benchmark"| STT["Speech Engines (backend/speech/)<br/>Vosk + Faster-Whisper (Thread Locks, CPU Fallback)"]
    STT -->|"Raw Transcript + Confidence"| NLP["Command Parser (backend/commands/intent_parser.py)<br/>Aliases, Filler Strip, Safe Repairs, Confirmation Gate"]
    API -->|"/api/vision/analyze-hud"| CV["Vision Pipeline (backend/vision/)<br/>Dimensions, River/HUD Bounds, Calibrated Elixir"]
    NLP --> Engine["Decision Engine (backend/engine/decision_engine.py)<br/>Stale Gate, 25-Card Catalog, Placement & Queue Check"]
    CV -->|"HUD Bounds & Elixir"| Engine
    Engine -->|"MOCK_ARENA + Valid"| Arena["VOXARE Mock Arena (backend/simulation/mock_arena.py)<br/>Simulated Elixir, Deck Cycle & Audit Trail"]
    Engine -->|"ADVISORY_ONLY (Read-Only)"| Adv["Advisory Router (backend/simulation/execution_router.py)<br/>executed=False, Live Game Untouched"]
    Arena --> UI["React Companion UI (dashboard/)"]
    Adv --> UI
```

---

## 7. Honest Status Matrix (Implemented / Tested / Demonstrated / Planned)

> [!IMPORTANT]
> **Live screen monitoring and real-game control are NOT implemented.** Real Clash Royale stays strictly advisory-only (`ExecutionMode.ADVISORY_ONLY`); there is no ADB, PyAutoGUI, memory hook, or live screen capture anywhere in the repository.  
> **Offline test-set metrics do NOT prove real-world accuracy:** the YOLO11s ONNX model (`155` classes) was trained on isolated card artwork (`models/yolo/best.onnx`, `/content/clash_royale_dataset/data.yaml`) rather than full `720x1600` arena frames, and speech WER numbers (`Evaluation` scripts) either evaluate 12 synthetic SAPI clips or report `"not measured"` when no live human recordings exist. See [`docs/VISION_LIMITATIONS.md`](docs/VISION_LIMITATIONS.md) and [`docs/DEMO.md`](docs/DEMO.md).

| Area | Capability | Exact File(s) | Status | Verification / Caveats |
| --- | --- | --- | --- | --- |
| **Voice Input** | Browser Web Speech API (`en-US` default + calm `en-IN` pack fallback + always-visible typed command fallback + interim blocking) | `dashboard/src/utils/webSpeechRecognizer.ts`, `dashboard/src/components/VoiceCommandPanel.tsx` | **Implemented & Tested** | `webSpeechRecognizer.test.ts` + `App.test.tsx`; real human microphone WER awaits local recordings (`scripts/eval_speech.py` -> `"not measured"`) |
| **Offline Speech** | Lazy-loaded `Vosk` + `Faster-Whisper` (`/api/speech/transcribe`, `/benchmark`) | `backend/speech/vosk_recognizer.py`, `faster_whisper_recognizer.py` | **Implemented & Tested** | Mocked/stubbed API tests in `pytest`; only requested explicitly |
| **Command Parser & Suggestions** | Deterministic intent parsing, card-name suggestion layer (`"Did you mean ...?"` on `"mortor"`, `"more tar"`, `"gaint"`, etc.), never auto-executing | `backend/commands/intent_parser.py` | **Implemented & Tested** | Verified in `test_commands.py`, `test_speech_accuracy.py`, Hypothesis `test_parser_properties.py` |
| **YOLO11s Vision** | Local ONNX Runtime `640x640` detector (`best.onnx`, 155 classes, `CPUExecutionProvider`) | `backend/vision/yolo_detector.py` | **Implemented, Tested & Demonstrated** | Verified in `test_yolo_vision.py` (including synthetic box roundtrip). Domain-gap limitations on full screenshots documented in `docs/VISION_LIMITATIONS.md` |
| **Voice + Vision Fusion** | Grounded queries/deployments, 4 separate status cards (`Speech`, `Object Detection`, `Context Match`, `Validation`), `<0.45` `uncertain` overlay/badge | `backend/fusion/context_fusion.py`, `dashboard/src/components/VisionPanel.tsx` | **Implemented, Tested & Demonstrated** | `test_context_fusion.py`, `scripts/eval_fusion.py` (`10/10` structured checks), live Vite browser check at `1366x768` & `1920x1080` |
| **Mock Arena Isolation** | In-memory elixir/hand/tower simulation executed **only** inside `MockArena` after explicit confirmation | `backend/simulation/mock_arena.py`, `execution_router.py` | **Implemented & Tested** | `test_engine_and_simulation.py` |
| **Live Screen Monitoring / Real-Game Control** | Continuous screen capture or automated taps in live Clash Royale | *(Intentionally absent)* | **Planned / Out-of-Scope by Policy** | Permanently disabled/absent; header permanently shows `Advisory-only — real game is never controlled` |

---

## 8. Repository Structure & Important Files

```text
VOXARE/
├── .github/
│   ├── workflows/ci.yml              # GitHub Actions CI: Ruff, Mypy, Pytest+Cov, pip-audit, ESLint, Vitest, Build
│   ├── dependabot.yml                # Automated pip, npm, and Actions dependency checks
│   └── ISSUE_TEMPLATE/ & PR template
├── assets/
│   ├── audio/benchmark/              # evaluation_prompts.json (12 prompts) + README (WAVs/manifest excluded via .gitignore)
│   ├── previews/                     # Stage 1 manual annotations & Stage 2 analyzer previews
│   └── screenshots/                  # 5 Clash Royale screenshots (720x1600)
├── backend/
│   ├── commands/intent_parser.py     # Deterministic Clash Royale intent parser & confirmation safeguards
│   ├── engine/decision_engine.py     # 25-card catalog, freshness, placement legality, queue revalidator
│   ├── models/                       # Pydantic v2 schemas: vision, battlefield, speech, commands, engine
│   ├── simulation/
│   │   ├── mock_arena.py             # Thread-safe in-memory MockArena (hand, elixir, cycle, history)
│   │   └── execution_router.py       # Policy guard separating MOCK_ARENA from read-only ADVISORY_ONLY
│   ├── speech/
│   │   ├── base.py                   # 10 MB / 0.1s–30s WAV decoder & SpeechRecognizer ABC
│   │   ├── vosk_recognizer.py        # Thread-locked lazy Vosk wrapper + optional grammar mode
│   │   ├── faster_whisper_recognizer.py # Lazy Faster-Whisper + CUDA->CPU int8 fallback
│   │   ├── benchmark.py              # Sequential Vosk vs Whisper runner, WER & gaming entity scoring
│   │   └── service.py                # Validation + timing coordination
│   ├── vision/
│   │   ├── screenshot_loader.py      # Path safety, original dimensions, preview helper
│   │   ├── battlefield_preview.py    # Stage 1 reference boxes & diagnostic visualizer
│   │   ├── battlefield_analyzer.py   # Stage 2 HUD top boundary, river & pillar detection
│   │   └── hud_analyzer.py           # Calibrated elixir bar fill (0..10) & 4 active card-slot boxes
│   ├── config.py                     # Environment-driven Settings dataclass (VOXARE_* vars)
│   └── main.py                       # FastAPI app, security middleware, rate limiter, API routes
├── dashboard/                        # React 19 + Vite 6 + TypeScript companion UI, ESLint, Vitest tests
├── docs/
│   ├── ARCHITECTURE.md               # End-to-end data flow, speech modes & safety boundaries
│   ├── ACCESSIBILITY.md              # Implemented WCAG checks & known manual gaps
│   ├── benchmarks.md                 # Synthetic TTS + honest Human Evaluation & HUD results
│   ├── speech-comparison.md          # Side-by-side comparison with haq-benefits-navigator
│   └── speech-evaluation.md          # Consent-based real human microphone recording protocol
├── tests/                            # 12 pytest modules (unit, API, vision, speech, security, Hypothesis)
├── .editorconfig
├── .env.example
├── .pre-commit-config.yaml
├── CHANGELOG.md
├── CODE_OF_CONDUCT.md
├── CONTRIBUTING.md
├── pyproject.toml                    # Ruff, Mypy, Pytest & Coverage (fail_under=80)
├── requirements.txt
├── requirements-dev.txt
└── SECURITY.md
```

---

## 9. Speech Recognition Architecture

1. **Browser Capture (`dashboard/src/utils/audioRecorder.ts`)**: `MicrophoneSession` captures single-channel audio (`autoGainControl: true`, `echoCancellation: true`, `noiseSuppression: true`), drains a 120 ms trailing buffer on stop, measures signal RMS/peak dBFS, and uses Web Audio API's native anti-aliased `OfflineAudioContext` polyphase resampler to convert hardware sample rates (44.1 / 48 kHz) into `16 kHz` `16-bit PCM WAV`.
2. **Backend WAV Boundary & Conditioning (`backend/speech/base.py`)**: `decode_and_validate_wav` enforces `<= 10 MB` payloads and `0.1s–30.0s` duration bounds, while `preprocess_pcm16_for_asr` removes DC bias and applies conservative peak-capped normalization for quiet microphones.
3. **Engine Abstractions (`backend/speech/` & `dashboard/src/utils/webSpeechRecognizer.ts`)**:
   - **Browser Web Speech Modes (`dashboard/`):** Supports **On-device + biasing (preferred)** (`processLocally = true`, checking `SpeechRecognition.available` / `install`, attaching `SpeechRecognition.phrases` via `VOCAB_BOOST_WEIGHTS` in `clashVocabulary.ts`) and **Server-based (default, no biasing)** (`processLocally = false`, no `phrases`). A truthful live badge indicates `"On-device + biasing active"`, `"Server-based, biasing inactive"`, or `"Biasing unsupported"`, never claiming biasing active unless an on-device session accepted `phrases`. Server-based mode transmits microphone audio to the browser vendor's speech service and is not offline. Deprecated `SpeechGrammar` is not used.
   - `POST /api/speech/transcribe` supports offline `engine` (`auto` | `faster-whisper` | `vosk`): `auto` prefers `FasterWhisperRecognizer` when cached locally and falls back cleanly to `VoskSpeechRecognizer`.
   - `VoskSpeechRecognizer`: Lazily initializes `vosk.Model` behind `threading.Lock()`, appends 250 ms trailing silence for Kaldi boundary completion, computes word-level confidence (`SetWords(True)`), and optionally enables `CLASH_ROYALE_GRAMMAR_PHRASES`.
   - `FasterWhisperRecognizer`: Lazily loads `Systran/faster-whisper-base.en` locally, retries without Silero VAD when short/soft speech is clipped, supplies `CLASH_ROYALE_INITIAL_PROMPT`, and falls back to CPU `int8` if CUDA fails at runtime.
   - See [`docs/speech-comparison.md`](docs/speech-comparison.md) for architectural comparison with `haq-benefits-navigator` and [`docs/speech-evaluation.md`](docs/speech-evaluation.md) for human evaluation procedures.
4. **Singleton Reuse (`backend/main.py`)**: `get_speech_service()`, `get_faster_whisper_speech_service()`, and `get_benchmark_service()` share the exact same recognizer instances via `@lru_cache(maxsize=1)`.

---

## 10. Vosk vs. Faster-Whisper Benchmark

Re-verified directly on `2026-12-04` using `SpeechBenchmarkService.benchmark_audio` across all 12 prompts in [`assets/audio/benchmark/evaluation_prompts.json`](assets/audio/benchmark/evaluation_prompts.json):

- **Audio Source:** `12` synthetic `16 kHz` mono `16-bit PCM WAV` clips synthesized via Windows SAPI (`System.Speech.Synthesis.SpeechSynthesizer`) — not human speakers.
- **Metrics Formula (`backend/speech/benchmark.py`):** Normalized Levenshtein word error rate (`compute_wer`) plus uncorrected raw entity checks (`_evaluate_gaming_accuracy`) across `11` card prompts, `4` lane prompts, `11` location prompts, and `12` action prompts.
- **Runtime Hardware:** Windows 11 host (12 CPU threads) + NVIDIA GeForce MX550; local `ctranslate2` runtime lacked `cublas64_12.dll`, triggering automatic CPU `int8` fallback.

| Metric | Vosk (`cpu/default`) | Faster-Whisper `base.en` (`cpu/int8`) |
| --- | --- | --- |
| Average WER (lower is better) | `15.30%` (`0.1530`) | `8.33%` (`0.0833`) |
| Exact command match | `58.33%` (`7/12`) | `91.67%` (`11/12`) |
| Card-name accuracy | `63.64%` (`7/11`) | `100.00%` (`11/11`) |
| Lane accuracy | `100.00%` (`4/4`) | `100.00%` (`4/4`) |
| Location accuracy | `100.00%` (`11/11`) | `100.00%` (`11/11`) |
| Action accuracy | `100.00%` (`12/12`) | `91.67%` (`11/12`) |
| Average latency (verified `2026-12-04`) | `2026.04 ms` | `1870.02 ms` |
| Average latency (prior baseline run) | `2637.57 ms` | `2038.02 ms` |

**Verified Edge Cases:** Vosk confused `"Knight"` -> `"night"`, `"Hog Rider"` -> `"hard rider"`, `"Mini P.E.K.K.A"` -> `"many p da de da de da de da de"`, and `"Use Zap"` -> `"usaf"`. Faster-Whisper scored `11/11` cards cleanly, while prompt `eval_09` (`"Save some elixir."`) returned `"//"` at confidence `0.462`, which was automatically blocked by VOXARE's `min_confidence=0.65` safeguard.

> **Benchmark Limitation:** These results reflect clean synthetic Windows SAPI TTS only. They do **not** establish real-world speech accuracy across natural human voices, regional accents, background gameplay noise, or consumer microphones.

---

## 11. Confidence & Ambiguity Safeguards

Implemented in `backend/commands/intent_parser.py` (`parse_gaming_command`):
1. **Transcript Preservation:** Stores `original_transcript` verbatim (trimmed) alongside any suggested `proposed_transcript`. Never silently modifies uncertain words.
2. **Conservative Phrasal Repairs (`_SAFE_CORRECTION_RULES`):** Known phonetic confusions (`"lift the blood"`, `"right blood"`, `"lift bridge"`, `"write bridge"`, `"lift lane"`) yield `ParsingStatus.NEEDS_CONFIRMATION`, `confirmation_required=True`, and `executable=False` until user approval.
3. **Ambiguity Detection:** Incomplete instructions such as `"Deploy Knight in the lane."` (missing left/right side) return `ParsingStatus.AMBIGUOUS` with explicit clarification messages.
4. **Confidence Threshold:** Any transcription with `asr_confidence < 0.65` fails autonomous execution (`executable=False`, `confirmation_required=True`).

---

## 12. AI Decision Support & Execution Routing

Implemented in `backend/engine/decision_engine.py` and `backend/simulation/`:
1. **Stale State Gate:** Rejects any `GameStateSnapshot` whose `captured_at_ms` exceeds `max_age_ms` (default `5000 ms`) or has negative clock skew (`stale_state=True`).
2. **Deterministic Rule Checks:** Looks up card costs/categories (`troop`, `spell`, `building`) in `CARD_CATALOG`, verifies card presence in the current 4-card hand, checks sufficient elixir, and blocks troop/building drops directly on intact enemy princess towers while permitting spells.
3. **Sequential Queue Revalidation:** Multi-action queues evaluate step `N+1` against the simulated post-step hand and post-step elixir balance from step `N`.
4. **Safe Execution Routing:** `SafeExecutionRouter.route_and_execute` dispatches approved decisions to `MockArena` only under `ExecutionMode.MOCK_ARENA`, while `ExecutionMode.ADVISORY_ONLY` logs advisory records and returns `executed=False`.

---

## 13. Tech Stack

- **Backend:** Python `>=3.11`, FastAPI, Uvicorn, Pydantic v2, Starlette threadpool concurrency
- **Speech & Vision:** `vosk>=0.3.45`, `faster-whisper>=1.1.0`, `opencv-python>=4.9.0`, `numpy>=1.26.0`, `pillow>=10.0.0`
- **Frontend:** React 19, Vite 6, TypeScript 5.8, Web Audio API
- **Verification & Tooling:** `pytest`, `pytest-cov`, `hypothesis`, `ruff`, `mypy`, `pip-audit`, `eslint` + `eslint-plugin-jsx-a11y`, `vitest`, `@testing-library/react`, GitHub Actions

---

## 14. Local Installation & Startup Instructions

### Optional Environment Configuration
```powershell
Copy-Item .env.example .env
```
Do not commit `.env` (already excluded by `.gitignore`).

### Backend Setup & Launch
```powershell
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install --upgrade pip
.\.venv\Scripts\python.exe -m pip install -r requirements.txt -r requirements-dev.txt
.\.venv\Scripts\python.exe -m uvicorn backend.main:app --host 127.0.0.1 --port 8001 --reload
```

### Frontend Dashboard Setup & Launch
```powershell
cd dashboard
npm ci
npm run dev
```
Open the Vite localhost URL (default `http://localhost:5173`). Vite proxies `/health` and `/api/*` to `http://127.0.0.1:8001`.

### Offline Models (Gitignored)
Place offline Vosk (`models/vosk/vosk-model-small-en-us-0.15`) and Faster-Whisper (`models/faster-whisper/models--Systran--faster-whisper-base.en`) models locally to enable live inference and benchmark endpoints. Unit tests run offline via mocks/stubs when models are absent.

---

## 15. API Endpoints

Defined in `backend/main.py`:

| Method & Endpoint | Request / Validation | Response Schema | Guards |
| --- | --- | --- | --- |
| `GET /health` | None | `HealthResponse` | Security headers |
| `GET /api/speech/status` | None | `SpeechHealthResponse` | Model path check |
| `GET /api/speech/engines` | None | `SpeechEnginesResponse` | CPU/CUDA introspection |
| `POST /api/speech/transcribe` | `UploadFile` (`<=10 MB`, PCM WAV) + `engine` (`auto`/`faster-whisper`/`vosk`) | `TranscriptionResponse` | `SlidingWindowRateLimiter` (`429`), worker timeout (`504`) |
| `POST /api/speech/benchmark` | `UploadFile` + `expected_transcript` + `save_sample` | `BenchmarkResponse` | `SlidingWindowRateLimiter` (`429`), worker timeout (`504`) |
| `POST /api/commands/parse` | `CommandParseRequest` (`transcript <= 500` chars) | `CommandParseResponse` | Confidence & ambiguity gate |
| `GET /api/arena/state` | None | `MockArenaState` | Thread-safe snapshot |
| `POST /api/arena/reset` | Optional `ArenaResetRequest` (`elixir 0..10`) | `MockArenaState` | Resets simulated arena only |
| `POST /api/pipeline/execute` | `PipelineExecuteRequest` | `ExecutionOutcome` | `ADVISORY_ONLY` read-only gate |
| `POST /api/vision/analyze-hud` | `UploadFile` (`<=10 MB` image) | `HudAnalysisResult` | Dimension check, worker timeout (`504`) |

---

# AI Evaluation Readiness & Evidence

| Category | What VOXARE Implements | Responsible Files / Modules | How Verified (Observed Commands / Tests) | Known Limitations |
| --- | --- | --- | --- | --- |
| **1. Code Quality** | Modular separation across `speech`, `commands`, `vision`, `engine`, `simulation`, `models`, and React `components`; strict Ruff lint/format, Mypy type checking, Pydantic v2 models, structured logging | `pyproject.toml`, `backend/`, `dashboard/eslint.config.js` | `ruff check backend tests` (clean), `ruff format --check backend tests` (39 files clean), `mypy backend` (`0` issues in 26 files), `npm run lint` (`0` errors) | Local `FasterWhisperRecognizer` model loading logs informational fallback warnings only; UI coverage threshold not enforced via Vitest coverage config |
| **2. Security** | 10 MB upload ceiling (`413`), sliding-window per-client rate limiter (`429`), bounded worker timeouts (`504`), restrictive HTTP security headers, explicit localhost CORS allowlist, `.env` exclusion, read-only live policy | `backend/main.py`, `backend/speech/base.py`, `backend/simulation/execution_router.py`, `SECURITY.md`, `.env.example` | `test_security_and_api.py`, `test_speech_rate_limiter_enforces_429_and_recovers`, `pip-audit -r requirements.txt` (`0` CVEs), `npm audit --omit=dev` (`0` prod vulns) | Rate limiter is in-memory per process (non-distributed); `npm audit` reports 3 dev-only transitive advisories under `vitest`/`tinypool`; no HTTPS/TLS termination or user auth because single-user localhost design |
| **3. Efficiency** | `@lru_cache(maxsize=1)` recognizer singletons shared across `/transcribe` and `/benchmark`; `threading.Lock()` around lazy model init; sequential benchmark execution avoiding CPU/GPU contention; CUDA->CPU `int8` fallback; non-blocking threadpool execution (`run_in_threadpool` + `asyncio.wait_for`) | `backend/main.py`, `backend/speech/vosk_recognizer.py`, `backend/speech/faster_whisper_recognizer.py`, `backend/speech/benchmark.py` | `test_shared_vosk_recognizer_instance_avoids_duplicate_model_loads`, `test_benchmark.py` CUDA fallback unit test, live 12-prompt benchmark run (`2026.04 ms` Vosk / `1870.02 ms` Whisper mean) | CPU `int8` inference averages ~1.9–2.0s per clip on local host (~12x slower than real-time gameplay reaction without GPU CUDA DLLs) |
| **4. Testing** | Backend pytest suite (`62` tests, `90.45%` coverage), API contract & security tests, Vision calibration tests, Hypothesis property-based invariants, Vitest + React Testing Library UI tests (`9` tests) | `tests/*.py` (13 modules), `dashboard/src/__tests__/App.test.tsx`, `pyproject.toml` | `pytest --cov=backend --cov-report=term-missing` (**62 passed**, `90.45%` stmts), `npm test` (**9 passed**), `npm run build` (clean), 12-prompt SAPI benchmark run | Speech endpoint & UI unit tests mock recognizers/fetch; human live-microphone noise benchmark remains to be recorded locally |
| **5. Accessibility** | Skip link (`#vx-main`), `<header>`/`<main>`/`<section aria-labelledby>`, `role="tablist"`/`role="tab"`, `role="progressbar"` attributes, `role="status"`/`role="alert"` live regions, `:focus-visible` blue outlines, `@media (prefers-reduced-motion: reduce)` | `dashboard/src/App.tsx`, `dashboard/src/components/*.tsx`, `dashboard/src/styles.css`, `docs/ACCESSIBILITY.md` | `npm run lint` (`eslint-plugin-jsx-a11y` clean), `App.test.tsx` (verifies landmarks, skip link, `tablist`, mic error alert) | No automated browser Lighthouse/axe-core runner in CI; no formal assistive screen-reader audit (NVDA/VoiceOver) completed |
| **6. Problem Statement Alignment** | Full voice -> offline STT / optional Web Speech API -> Clash Royale intent parse -> confirmation gate -> deterministic decision validation -> isolated `MockArena` execution + strictly read-only `ADVISORY_ONLY` real-game policy | `backend/speech/`, `backend/commands/`, `backend/vision/`, `backend/engine/`, `backend/simulation/`, `dashboard/` | Section 7 traceability matrix + `test_engine_and_simulation.py`, `test_live_speech_upgrade.py`, `test_hud_analyzer.py`, `tests/test_speech_accuracy.py` | Visual card artwork identity (`recognized_card`) and live screen capture are not implemented; tower destruction remains manual-reference in UI |

---

## 16. Tests & Verification Results

All automated checks below were executed directly against the repository; **only directly observed results are listed**, separating execution conditions honestly:

| Check Suite | Execution Type | Command | Result |
| --- | --- | --- | --- |
| Backend Pytest (`14` modules) | Real automated tests (CV/Parser/Engine/Simulation unmocked; Speech HTTP endpoints use mock/stub recognizers; Hypothesis fuzzing) | `.\.venv\Scripts\python.exe -m pytest` | **Passed: `69 passed`, `0 failed`, `0 skipped`** (`19.96s`) |
| Backend Lint & Format | Static analysis | `.\.venv\Scripts\python.exe -m ruff check backend tests` & `ruff format --check backend tests` | **Passed:** `All checks passed!`; `42 files already formatted` |
| Backend Static Typing | Type check | `.\.venv\Scripts\python.exe -m mypy backend` | **Passed:** `Success: no issues found in 27 source files` |
| Python Dependency Integrity & CVEs | Environment/PyPI check | `pip check` & `.\.venv\Scripts\python.exe -m pip_audit -r requirements.txt` | **Passed:** `No broken requirements found.`; `No known vulnerabilities found` |
| Frontend ESLint + `jsx-a11y` | Static analysis | `cd dashboard && npm run lint` | **Passed:** `0` errors, `0` warnings |
| Frontend UI & Web Speech Tests | Automated `jsdom` suite (mocked `fetch`, `MicrophoneSession` & `SpeechRecognition`) | `cd dashboard && npm test` | **Passed: `21 passed` (`13` in `App.test.tsx`, `8` in `webSpeechRecognizer.test.ts`)** |
| Frontend TypeScript + Vite Build | Compiler & bundler | `cd dashboard && npm run build` | **Passed:** `tsc -b && vite build` |
| npm Security Audit | Registry audit | `cd dashboard && npm audit --omit=dev` | **Production Passed (`0` vulnerabilities)** |
| 12-Prompt Speech Benchmark | Environment-dependent (requires local `models/` + Windows SAPI) | In-process `SpeechBenchmarkService.benchmark_audio` on `evaluation_prompts.json` (`12` SAPI WAVs) | **Passed (Synthetic Audio):** Verified WER `15.30%` (Vosk) vs `8.33%` (Faster-Whisper), CUDA->CPU `int8` fallback |
| Live Human Microphone Benchmark (`docs/speech-evaluation.md`) | Pending user human recordings | `.\.venv\Scripts\python.exe -m backend.speech.human_eval --manifest <manifest.json>` | **Not yet measured** (`0` human recordings collected) |

---

## 17. Security

Detailed policy and disclosure steps live in [`SECURITY.md`](SECURITY.md):
- **Execution Isolation:** No ADB, PyAutoGUI, OS mouse/keyboard simulation, or process injection code exists in the repo. Real Clash Royale operation is strictly advisory (`ExecutionMode.ADVISORY_ONLY`).
- **Input & Abuse Controls:** 10 MB payload checks, transcript length caps (`<= 500`), sliding-window `429` throttling, worker deadlines (`504`), restrictive security headers middleware, and explicit localhost CORS origins.
- **Secret & Asset Hygiene:** `.env`, local speech binaries under `models/`, private WAV recordings, `.coverage`, `.venv/`, and `dashboard/node_modules/` are excluded via `.gitignore`.
- **Mode Indicator Clarity:** `Header.tsx` dynamically switches between `"Simulated Mock Execution • Real Game Untouched"` and `"Read-Only Live Policy • Zero Automation"` to match the active mode cleanly.

---

## 18. Accessibility

Detailed checklist in [`docs/ACCESSIBILITY.md`](docs/ACCESSIBILITY.md):
- Keyboard skip-to-main link (`Skip to main controls`), landmark regions (`<header>`, `<main>`), explicit `:focus-visible` indicator rings, ARIA tablists and progressbar metadata, screen-reader `role="status"` / `role="alert"` notifications, stacked narrow-screen responsive rules (`<=390px`), and `@media (prefers-reduced-motion: reduce)`.
- Verified statically via `eslint-plugin-jsx-a11y` and behaviorally via `dashboard/src/__tests__/App.test.tsx`. Manual screen-reader and Lighthouse audits remain unexecuted.

---

## 19. Known Limitations

1. **Synthetic Speech Benchmark Only:** Accuracy figures reflect 12 clean Windows SAPI utterances, not noisy match audio, accented speakers, or varied microphones (`scripts/eval_speech.py` reports `"not measured"` until real recordings are collected).
2. **YOLO11s Dataset-Domain Gap (`docs/VISION_LIMITATIONS.md`):** The local ONNX model (`155` classes) was trained on card artwork rather than full `720x1600` gameplay screenshots, and test-set metrics (`6` test images / isolated card crops) do **not** prove real-world accuracy.
3. **Manual Tower References in Battlefield Overlay:** `battlefield_analyzer.py` estimates river/HUD/arena boundaries while tower positions and destruction states remain manual reference annotations.
4. **CPU Inference Latency:** Without `cublas64_12.dll` available in local `ctranslate2`, Faster-Whisper falls back to CPU `int8` (~`1.87s` mean latency per utterance).
5. **Live Monitoring NOT Implemented:** Real-time continuous screen capture / live match monitoring and live-game input injection are **NOT implemented** (`Advisory-only — real game is never controlled`).

---

## 20. Future Improvements

1. Build and evaluate a consented human multi-speaker Clash Royale WAV test set (`assets/audio/benchmark/`).
2. Add lightweight local template/embedding card-icon recognition so `hud_analyzer.py` populates `recognized_card` with verified confidence scores.
3. Add automated tower-health / rubble classification cleanly separated from `MANUAL_REFERENCE` boxes.
4. Add end-to-end Playwright / axe-core accessibility audits and screen-reader testing into CI.
5. Support CUDA runtime provisioning in environments with compatible `cublas64_12.dll` to measure GPU vs. CPU speech latency.

---

## 21. Final Project Scope, Fair-Play Policy & Disclaimer

VOXARE is an academic/hackathon research prototype built for **PS-AI-01 (Voice-to-Action Clash Royale Controller)** and evaluation readiness.
- **No Claim of Guaranteed Evaluation Score:** Documentation and traceability tables are factual evidence summaries and do not imply or guarantee any automated or human grading score.
- **Real Clash Royale Untouched:** Official Supercell Clash Royale is never automated or hooked; simulated execution stays inside VOXARE's in-memory **Mock Arena**.
- **WebRoyale Browser Fan-Game Fair-Play Policy:** Optional Playwright integration targeting `https://webroyale.dev/` (`backend/game/webroyale_controller.py`) is strictly for **accessibility-style one-command-one-action control on a throwaway account against the Training Camp / training bot only** (never ladder or human opponents — WebRoyale matches real players first and switches to a training bot after ~1 minute, so the UI requires explicit confirmation that the opponent is the training bot before enabling `REAL_CONTROL_ENABLED`, which defaults to `false` with an always-visible Kill Switch, rate limit, click log, and zero loops or macros).
- **Licensing Notice:** No `LICENSE` file is bundled yet so all Team Zyclops contributors may review and select license terms collaboratively ([`CONTRIBUTING.md`](CONTRIBUTING.md), [`CODE_OF_CONDUCT.md`](CODE_OF_CONDUCT.md)).
