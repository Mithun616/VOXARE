# VOXARE Architecture

This document defines the modular architecture for **VOXARE** (`PS-AI-01`: Voice-to-Action Clash Royale Controller). Each module is isolated behind clear interfaces so speech inference, NLP parsing, computer vision, strategic validation, and simulated execution remain independently testable and verifiable.

---

## 1. End-to-End Pipeline Data Flow

```mermaid
flowchart LR
    Mic["Browser Microphone<br/>Web Speech (On-Device / Server) or 16 kHz WAV"] -->|"Web Speech Text or FormData <= 10 MB"| API["FastAPI Security & Rate-Limit Boundary<br/>(CORS, Headers, 10MB Cap, Timeout)"]
    API -->|"POST /api/speech/transcribe<br/>or /benchmark"| Speech["backend/speech/<br/>Vosk & Faster-Whisper (Thread-Safe)"]
    Speech -->|"Raw Transcript + Confidence"| Parser["backend/commands/intent_parser.py<br/>Raw / Suggested / Confirmed Gate"]
    API -->|"POST /api/commands/parse"| Parser
    API -->|"POST /api/vision/analyze-hud"| Vision["backend/vision/<br/>Screenshot, Battlefield & HUD Elixir Calibration"]
    Parser -->|"User-Confirmed Command"| Engine["backend/engine/decision_engine.py<br/>Freshness, Card Catalog, Elixir & Queue Validation"]
    Vision -->|"Calibrated Elixir + Slot Bounds"| Engine
    Engine -->|"MOCK_ARENA (Simulated Execution + Stage Latency)"| MockArena["backend/simulation/mock_arena.py<br/>In-Memory Simulated Hand & Elixir"]
    Engine -->|"ADVISORY_ONLY (Read-Only Live Policy)"| Advisory["backend/simulation/execution_router.py<br/>Advisory Recommendation (No Execution)"]
    MockArena --> UI["dashboard/<br/>React + TypeScript Companion UI"]
    Advisory --> UI
```

---

## 2. Speech Modes, Contextual Biasing & Privacy Boundaries

1. **Browser Web Speech Modes (`dashboard/src/utils/webSpeechRecognizer.ts`):**
   - **On-device + biasing (preferred):** Sets `processLocally = true`, checks language pack availability (`SpeechRecognition.available` / `install`), and attaches `SpeechRecognition.phrases` (`SpeechRecognitionPhrase`) for Clash Royale cards, actions, locations, and phrases. Falls back honestly to explicit `"Biasing unsupported"` / `"Server-based, biasing inactive"` badges whenever browser APIs or language packs are absent — never claims `"biasing active"` unless an on-device session accepted `phrases`.
   - **Server-based (default, no biasing):** Sets `processLocally = false` and omits `phrases`. **Privacy notice:** Audio in server-based mode is sent to the browser vendor's cloud speech servers and is not offline.
   - Mode and locale (`en-IN` / `en-US`) cannot switch silently mid-session; interim text never triggers command parsing or Mock Arena execution; deprecated `SpeechGrammar` is never used.
2. **Offline Fallback Engines (`backend/speech/`):**
   - `FasterWhisperRecognizer` (`cpu/int8` fallback if CUDA runtime DLLs are absent) and `VoskSpeechRecognizer` process 16 kHz mono 16-bit PCM WAV recordings locally with zero external network transmission.

---

## 3. Safety & Design Boundaries

1. **Zero Unauthorized Live-Game Automation:** VOXARE does not bundle or call ADB, PyAutoGUI, Windows UI injection, macros, or game memory hooks.
2. **Strict Mock Arena vs. Advisory Isolation (`SafeExecutionRouter`):** Validated actions mutate game state **only** inside `MockArena` when `ExecutionMode.MOCK_ARENA` is selected, returning per-stage `stage_latency_ms` (`parse_ms`, `validate_ms`, `execute_ms`, `total_ms`). Under `ExecutionMode.ADVISORY_ONLY`, `executed` is guaranteed `False` (`blocked_by_safety_policy=True` for valid recommendations).
3. **Three-Tier Command Separation & Recovery (`intent_parser.py` & `CommandValidationPanel.tsx`):**
   - Keeps **1) Original raw transcript**, **2) Suggested interpretation** (`suggested_interpretation` / `proposed_transcript`), and **3) User-confirmed command** strictly distinct. Unconfirmed suggestions, ambiguous phrases, and top browser alternatives require explicit **Confirm**, **Edit**, **Repeat**, **Reject**, or explicit alternative selection before `MockArena` execution.
   - `HudAnalysisResult` (`backend/vision/hud_analyzer.py`) calibrates bottom-HUD bounds, elixir track fill (`0..10`), and 4 card-slot rectangles, while keeping `recognized_card = None` (`card_identification_supported = False`) because no card-template classifier is bundled.
4. **Local-First & Concurrency Safe:** Vosk (`vosk.Model`) and Faster-Whisper (`WhisperModel`) load lazily behind `threading.Lock()` guards; FastAPI routes blocking inference through Starlette's threadpool bounded by `asyncio.wait_for`.

---

## 3. Module Responsibilities

- **`backend/main.py`:** FastAPI REST API exposing `/health`, `/api/speech/*`, `/api/commands/parse`, `/api/arena/state`, `/api/arena/reset`, `/api/pipeline/execute`, and `/api/vision/analyze-hud`, wrapped with security headers middleware, CORS allowlist, 10 MB upload limits, and `SlidingWindowRateLimiter` (`429`).
- **`backend/config.py`:** Environment-aware settings (`VOXARE_*` vars) for model paths, timeouts (`speech_timeout_seconds`), rate limits (`rate_limit_per_min`), and state freshness (`max_state_age_ms`).
- **`backend/models/`:** Pydantic v2 schemas (`vision.py`, `battlefield.py`, `speech.py`, `commands.py`, `engine.py`).
- **`backend/speech/`:** 16 kHz mono WAV validation (`base.py`), Vosk (`vosk_recognizer.py`), Faster-Whisper with CUDA->CPU `int8` fallback (`faster_whisper_recognizer.py`), transcription service (`service.py`), and WER/entity benchmark service (`benchmark.py`).
- **`backend/commands/`:** Deterministic multi-action Clash Royale intent parser and conservative phonetic confusion handler (`intent_parser.py`).
- **`backend/vision/`:** Original-resolution validation & screenshot loader (`screenshot_loader.py`), Stage 1 manual annotations & preview renderer (`battlefield_preview.py`), Stage 2 automatic river/HUD/arena detection (`battlefield_analyzer.py`), and calibrated elixir/card-slot analyzer (`hud_analyzer.py`).
- **`backend/engine/`:** Static `CARD_CATALOG`, stale-state timestamp validation, tower placement legality checks, and ordered queue revalidation (`decision_engine.py`).
- **`backend/simulation/`:** Thread-safe `MockArena` (`mock_arena.py`) and policy-enforcing `SafeExecutionRouter` (`execution_router.py`).
- **`dashboard/`:** Accessible React 19 + Vite 6 + TypeScript companion interface (`360–420px`) supporting Transcribe/Benchmark recording, confirmation prompts, and `Mock Arena (Execute)` vs `Advisory Only (Read-Only)` execution views.
- **`tests/`:** Automated unit, API, security, property-based (Hypothesis), and CV verification tests (`>= 80%` enforced coverage).
