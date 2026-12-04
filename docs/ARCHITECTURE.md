# VOXARE Architecture

This document defines the modular architecture for **VOXARE** (PS-AI-01: Voice-to-Action Clash Royale Controller). Each module is isolated behind clear responsibilities so Team Zyclops can develop, test, and demonstrate every stage independently without interacting with a live game client.

---

## 1. High-Level Data Flow (Planned)

```text
Microphone Audio
   │
   ▼
[backend/speech]      ──► Recognized Text + Speech Confidence
   │
   ▼
[backend/commands]    ──► Structured Action Sequence (cards, regions, order)
   │
   │                  ┌── User-Provided Screenshot (assets/screenshots/)
   ▼                  ▼
[backend/engine] ◄── [backend/vision] (detected cards, elixir, arena bounds, confidence)
   │
   ▼
Valid / Invalid Recommendation + Explanation
   │
   ▼
[backend/simulation]  ──► Visual Action Preview (non-interactive simulation only)
   │
   ▼
[backend/main.py]     ──► FastAPI REST API (WebSockets optional later)
   │
   ▼
[dashboard/]          ──► React + Vite + TypeScript + Tailwind UI
```

---

## 2. Safety & Design Boundaries

1. **Zero live-game interaction:** No module may use ADB, PyAutoGUI, OS input injection, or game memory/network interception.
2. **Honest uncertainty:** The vision and speech modules must report confidence scores and support manual fallback/override rather than fabricating detections.
3. **Single-responsibility modules:** Each package under `backend/` handles one concern and communicates via typed Pydantic models defined in `backend/models/`.
4. **Local-first execution:** Speech recognition (Vosk) and computer vision (OpenCV) run locally without requiring external cloud APIs during demos.

---

## 3. Module Responsibilities

### `backend/main.py` (Implemented in Milestone 1)
- Creates and configures the FastAPI application.
- Exposes `GET /health` to verify backend availability and service metadata.
- Future milestones will mount REST endpoints (and optional WebSockets) that coordinate the pipeline and report per-stage processing latency.

### `backend/config.py` (Implemented in Milestone 1)
- Centralizes filesystem paths (`PROJECT_ROOT`, `assets/screenshots/`, `models/vosk/`) and server settings (`host`, `port`, `environment`) using environment-variable overrides with safe local defaults.

### `backend/models/` (Planned: Milestones 2–6)
- Holds shared **Pydantic** data models representing:
  - Detected cards, slot indices, elixir estimate, and detection confidence.
  - Parsed voice command steps (card name, target battlefield region, sequence index).
  - Decision validation results (valid/invalid flag, reasons, remaining elixir projection).
  - Simulation coordinates and response payloads.

### `backend/vision/` (Planned: Milestone 2)
- Loads and preprocesses screenshots from `assets/screenshots/`.
- Identifies arena/battlefield boundaries and defines normalized coordinate mappings for regions (`left lane`, `right lane`, `middle`, `left bridge`, `right bridge`).
- Detects the four active hand cards, their slot coordinates, and elixir level using OpenCV (template matching, color/region analysis, and OCR only when needed).
- Reports per-detection confidence scores and flags uncertain detections for manual correction.

### `backend/speech/` (Planned: Milestone 3)
- Captures microphone audio locally with graceful error handling if no microphone is present.
- Runs offline speech-to-text using **Vosk** behind a clean adapter interface so alternative engines (e.g., Whisper) can be evaluated later without changing callers.
- Supports fallback text input when audio is unclear or unavailable.

### `backend/commands/` (Planned: Milestone 4)
- Converts natural-language transcripts (e.g., `"Drop Valkyrie in the middle"` or multi-step commands) into structured JSON action sequences.
- Normalizes Clash Royale card aliases and battlefield region phrases.

### `backend/engine/` (Planned: Milestone 5)
- Applies deterministic strategic validation rules:
  - Is the requested card currently in the four-card hand?
  - Is enough elixir available (when card cost and elixir level are reliably known)?
  - Is the target battlefield region valid?
  - For sequential commands, is each subsequent action still valid after earlier actions consume cards/elixir?
- Produces human-readable explanations for why an action is valid or invalid.

### `backend/simulation/` (Planned: Milestone 6)
- Produces a proposed action object and visual simulation (e.g., annotated target region and card placement preview on the screenshot/arena canvas).
- Strictly read-only with respect to any external game process.

### `dashboard/` (Planned: Milestone 7)
- React + Vite + TypeScript + Tailwind CSS frontend displaying:
  - Supplied screenshot and battlefield region overlay.
  - Detected cards, elixir estimate, and confidence indicators.
  - Recognized speech transcript and parsed commands.
  - Strategic decision, explanation, and end-to-end processing latency.

### `tests/` (Started in Milestone 1)
- Automated `pytest` suite covering API endpoints, schema validation, vision heuristics, command parsing, and deterministic decision rules.

---

## 4. Communication Layer

- **Initial (Milestones 1–6):** FastAPI REST JSON endpoints (starting with `GET /health`).
- **Later (Milestone 7+):** WebSockets can be added alongside REST endpoints for real-time voice transcript and dashboard state streaming.
