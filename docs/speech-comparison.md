# Speech Architecture Comparison: VOXARE vs `haq-benefits-navigator`

Comparison source inspected directly from [`https://github.com/Mithun616/haq-benefits-navigator`](https://github.com/Mithun616/haq-benefits-navigator) (`main` branch):
- `src/lib/useSpeechRecognition.ts`
- `src/components/VoiceMicButton.tsx`

---

## 1. Side-by-Side Technical Comparison

| Dimension | `haq-benefits-navigator` (`useSpeechRecognition.ts`) | VOXARE (`webSpeechRecognizer.ts` + `backend/speech/`) |
| --- | --- | --- |
| **Primary Engine** | Browser Web Speech API (`SpeechRecognition` / `webkitSpeechRecognition`) only | Web Speech API (default optional) + Offline FastAPI fallback (`Faster-Whisper` & `Vosk`) |
| **Recognition Config** | `continuous = false`, `interimResults = true`, `maxAlternatives` default (`1`), no `processLocally`, no `SpeechRecognition.phrases` | `continuous = true`, `interimResults = true`, `maxAlternatives = 3`, explicit mode selector (`on-device-preferred` vs `server-default`), `processLocally` + `SpeechRecognition.phrases` feature-detected |
| **Locale Support** | `en-IN` default + 11 regional Indian locales (`hi-IN`, `ta-IN`, `te-IN`, `ml-IN`, `kn-IN`, `bn-IN`, `mr-IN`, `gu-IN`, `pa-IN`, `or-IN`, `ur-IN`) | Selectable `en-IN` (default) and `en-US`, locked for the duration of a capture session |
| **Event Handling & Aggregation** | Loops `event.resultIndex..results.length`; appends finalized segments with `prev + ' ' + final`; **commits unfinalized `interimRef.current` into `transcript` on `onend` and `stopListening()`** | Tracks finalized indices in a `Map<number, string>`, deduplicates consecutive identical final segments, keeps `interim` strictly separate from final transcripts, and preserves already-captured `finalTranscript` if a trailing `onerror` fires |
| **Error Handling** | Maps `not-allowed` (`denied` state) and `no-speech` (`failed` state); generic fallback error otherwise; includes 150 ms stop-retry if `start()` throws; zero offline ASR fallback | Distinct handling for `not-allowed`, `service-not-allowed`, `language-not-supported`, `network`, `audio-capture`, `no-speech`, and `aborted`; offers one-click fallback to offline `Faster-Whisper` / `Vosk` |
| **Audio Feedback** | Parallel Web Audio `AnalyserNode` (`fftSize = 64`) driving visual pulse ring (`audioLevel 0..100`) | Web Audio `MicrophoneSession` RMS/peak dBFS + clipping detection and anti-aliased `OfflineAudioContext` 16 kHz mono PCM WAV encoding for offline engines |
| **Post-Processing & Execution** | Plain free-text query forwarded to conversational backend; no domain grammar/entity gate or confirmation step | Preserves raw transcript separately from `suggested_interpretation`; gates ambiguous terms, missing locations, and low confidence (`< 0.65`) behind user Confirm / Edit / Repeat controls |
| **Cloud / Privacy Dependency** | Fully dependent on browser vendor's cloud STT service (not offline; fails without connectivity) | Server-based Web Speech shares the same vendor cloud dependency; VOXARE exposes an explicit privacy notice and supports local `processLocally` on-device packs (where Chrome supports them) or local `Faster-Whisper` / `Vosk` |

---

## 2. Techniques Ported vs Intentionally Declined

1. **Ported / Adapted Cleanly:**
   - Default `en-IN` locale option alongside selectable `en-US` for regional English clarity comparison.
   - Live interim visual feedback separated cleanly from finalized command execution.
   - Explicit permission (`not-allowed`) vs silence (`no-speech`) user messaging and visual mic state transitions (`idle`, `listening`, `processing`, `error`).
2. **Intentionally Declined (Safety & Accuracy Reasons):**
   - **Committing unfinalized interim speech on `onend`:** `haq` promotes `interimRef.current` to final text on `onend` to maximize conversational recall. For a fast-paced game controller, promoting speculative interim tokens risks acting on truncated card names (e.g., `"fire"` or `"goblin"` before `"Fireball"` or `"Goblin Barrel"` resolves). VOXARE strictly prevents interim transcripts from reaching the command parser or executor.
   - **Browser-only cloud dependency without fallback:** Relying solely on server-based Web Speech leaves users stuck offline or behind enterprise/privacy blocks (`network` / `service-not-allowed`). VOXARE pairs Web Speech with local Faster-Whisper and Vosk engines plus on-device `processLocally` contextual biasing when supported.

> **Evaluation Honesty Note:** Neither `haq-benefits-navigator` nor VOXARE guarantees 100% recognition accuracy; Web Speech accuracy depends on Chrome/Edge vendor models, microphone quality, speaker pronunciation, and browser on-device language pack availability.
