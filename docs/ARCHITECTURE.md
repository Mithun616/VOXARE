# VOXARE Architecture

This document defines the modular architecture for **VOXARE** (`PS-AI-01`: Voice-to-Action Clash Royale Controller). Each module is isolated behind clear responsibilities so Team Zyclops can develop, test, and verify each stage independently.

---

## 1. Current Data Flow

```text
Browser Microphone (Web Audio API → 16 kHz mono 16-bit PCM WAV)
   │
   ▼
[backend/speech]      ──► Vosk / faster-whisper raw transcript + latency + WER benchmark
   │
   ▼
[backend/commands]    ──► Deterministic intent parsing + conservative correction + confirmation gate
   │
   │                  ┌── Supplied Screenshots (assets/screenshots/)
   ▼                  ▼
[backend/engine] ◄── [backend/vision] (screenshot loader, Stage 1 refs, Stage 2 HUD/river/arena bounds)
(Planned)
   │
   ▼
[backend/simulation]  ──► Visual Action Preview (Planned — no live automation)
   │
   ▼
[backend/main.py]     ──► FastAPI REST API + CORS + bounded upload guards
   │
   ▼
[dashboard/]          ──► React + Vite + TypeScript Companion UI (360–420px)
```

---

## 2. Safety & Design Boundaries

1. **No unauthorized automation:** VOXARE does not use ADB, PyAutoGUI, memory hooks, or client modifications.
2. **Honest uncertainty:** Speech and vision modules report confidence, model availability, and provenance (`automatic`, `hybrid`, `manual_reference`) rather than fabricating detections.
3. **Never overwrite user speech silently:** `CommandParseResponse` preserves `original_transcript` and requires explicit user confirmation when a conservative correction is proposed or details are ambiguous.
4. **Local-first execution:** Offline speech recognition (Vosk / faster-whisper) and OpenCV image analysis run locally without cloud LLM/STT API keys.

---

## 3. Module Status & Responsibilities

- **`backend/main.py` (Implemented):** Exposes `GET /health`, `GET /api/speech/status`, `GET /api/speech/engines`, `POST /api/speech/transcribe`, `POST /api/speech/benchmark`, and `POST /api/commands/parse` with bounded `10 MB` upload checks, shared recognizer singletons, and localhost CORS middleware.
- **`backend/config.py` (Implemented):** Centralizes paths (`assets/screenshots/`, `assets/audio/benchmark/`, `models/vosk/`, `models/faster-whisper/`) and environment overrides.
- **`backend/models/` (Implemented for Vision, Battlefield, Speech, Commands):** Shared Pydantic v2 schemas (`vision.py`, `battlefield.py`, `speech.py`, `commands.py`).
- **`backend/speech/` (Implemented):**
  - `base.py`: `SpeechRecognizer` interface and `decode_and_validate_wav` (PCM validation, stereo-to-mono, resampling to 16 kHz).
  - `vosk_recognizer.py`: Lazy-loaded offline Vosk recognizer (`vosk-model-small-en-us-0.15`).
  - `faster_whisper_recognizer.py`: Lazy-loaded `faster-whisper` (`base.en`) with CUDA `float16` and automatic CPU `int8` fallback.
  - `benchmark.py`: Sequential Vosk vs. faster-whisper runner with WER, exact-match, card/location match, and optional local dataset saving.
  - `service.py`: Coordinates validation, timing, and safe error handling.
- **`backend/commands/` (Implemented):** `intent_parser.py` provides deterministic multi-action parsing (`deploy`, `save_elixir`), card/location extraction, and conservative phonetic confusion handling.
- **`backend/vision/` (Implemented for Stages 1–2):** `screenshot_loader.py`, `battlefield_preview.py` (manual Stage 1 references), and `battlefield_analyzer.py` (automatic HUD/river/arena bounds + hybrid bridge/lane mapping). Card and elixir CV detection remain planned.
- **`backend/engine/` & `backend/simulation/` (Planned):** Placeholders for full rule validation and visual simulation.
- **`dashboard/` (Implemented Companion UI):** React 19 + Vite 6 + TypeScript dark companion UI (`360–420px`) with real microphone recording, Transcribe/Benchmark modes, command confirmation display, and sample game context.
- **`tests/` (Implemented):** Automated `pytest` suite covering health, vision loading/analysis, WAV validation, speech endpoints, benchmark scoring, command parsing, and security/upload limits.
