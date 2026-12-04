# Security Policy

## Scope & Safe Execution Guarantee

VOXARE is a voice-powered gaming intelligence and advisory companion for Clash Royale gameplay analysis (PS-AI-01).

**Safety Policy (Non-Negotiable):**
- VOXARE **never** automates, taps, clicks, or injects keyboard/pointer/ADB events into the live Clash Royale application.
- Execution of validated command queues is strictly restricted to VOXARE's isolated in-memory **Mock Arena** (`ExecutionMode.MOCK_ARENA`).
- Live/real-game contexts run in **Advisory Only** mode (`ExecutionMode.ADVISORY_ONLY`), which enforces read-only recommendations (`executed=False`, `blocked_by_safety_policy=True`).

## Defensive Controls Implemented

- **Strict input validation & upload bounds:** WAV audio and screenshot image uploads enforce a 10 MB payload limit (`HTTP 413`), format checks, duration bounds (`0.1s`–`30.0s`), and Pydantic length/range validation (`transcript <= 500 chars`).
- **Rate limiting & request timeouts:** Expensive speech inference endpoints (`/api/speech/transcribe`, `/api/speech/benchmark`) apply an in-memory per-client `SlidingWindowRateLimiter` (`HTTP 429`) and `asyncio.wait_for` bounded worker execution (`HTTP 504`).
- **Security HTTP headers & CORS allowlist:** FastAPI middleware attaches `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: no-referrer`, `Permissions-Policy`, and a restrictive `Content-Security-Policy`, paired with explicit local dashboard origins (no wildcard `*`).
- **Offline privacy & zero hardcoded secrets:** Speech models (Vosk & Faster-Whisper) run locally with no third-party cloud uploads. Sample recordings saved during benchmarking are opt-in and excluded from Git tracking.

## Supported Versions

| Branch / Release | Security Support Status |
| --- | --- |
| `main` (`0.2.x`) | Active development & fixes |

## Reporting a Vulnerability

Please do **not** open a public GitHub issue for suspected security vulnerabilities.

Instead:
1. Use GitHub's private Security Advisories ("Report a vulnerability" on the repository's **Security** tab), or contact the repository maintainer privately via GitHub (`@Mithun616`).
2. Include reproduction steps, affected endpoint/module, and potential impact.
3. Do not include secrets, credentials, or personal audio recordings in reports.
