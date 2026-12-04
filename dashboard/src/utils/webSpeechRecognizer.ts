/**
 * Optional browser-native Web Speech API adapter (SpeechRecognition / webkitSpeechRecognition).
 * Supports feature-detected contextual biasing via SpeechRecognition.phrases / SpeechRecognitionPhrase,
 * inspects alternatives without mutating the raw transcript, prevents duplicate final segments,
 * and never discards an already-captured final transcript if a trailing error event fires before onend.
 */

import { buildContextualVocabularyPhrases } from "./clashVocabulary";

export interface WebSpeechOutcome {
  transcript: string;
  confidence: number | null;
  alternatives: string[];
  biasingApplied: boolean;
  warning: string | null;
  engine: string;
  durationMs: number;
}

interface SpeechRecognitionAlternativeLike {
  transcript: string;
  confidence?: number;
}

interface SpeechRecognitionResultLike {
  isFinal: boolean;
  length?: number;
  [index: number]: SpeechRecognitionAlternativeLike | undefined;
  0: SpeechRecognitionAlternativeLike;
}

interface SpeechRecognitionEventLike {
  resultIndex?: number;
  results: ArrayLike<SpeechRecognitionResultLike>;
}

interface SpeechRecognitionErrorEventLike {
  error: string;
  message?: string;
}

interface SpeechRecognitionLike {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  maxAlternatives: number;
  phrases?: unknown;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onerror: ((event: SpeechRecognitionErrorEventLike) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
}

type SpeechRecognitionCtor = new () => SpeechRecognitionLike;
type SpeechRecognitionPhraseCtor = new (phrase: string, boost?: number) => unknown;

function getSpeechRecognitionCtor(): SpeechRecognitionCtor | null {
  if (typeof window === "undefined") return null;
  const win = window as unknown as {
    SpeechRecognition?: SpeechRecognitionCtor;
    webkitSpeechRecognition?: SpeechRecognitionCtor;
  };
  return win.SpeechRecognition ?? win.webkitSpeechRecognition ?? null;
}

function getSpeechRecognitionPhraseCtor(): SpeechRecognitionPhraseCtor | null {
  if (typeof window === "undefined") return null;
  const win = window as unknown as {
    SpeechRecognitionPhrase?: SpeechRecognitionPhraseCtor;
  };
  return typeof win.SpeechRecognitionPhrase === "function"
    ? win.SpeechRecognitionPhrase
    : null;
}

export function isWebSpeechSupported(): boolean {
  return getSpeechRecognitionCtor() !== null;
}

export function isContextualBiasingSupported(): boolean {
  const Ctor = getSpeechRecognitionCtor();
  const PhraseCtor = getSpeechRecognitionPhraseCtor();
  if (!Ctor || !PhraseCtor) return false;
  try {
    const proto = Ctor.prototype as Record<string, unknown> | undefined;
    if (proto && "phrases" in proto) return true;
    const sample = new Ctor();
    return "phrases" in sample;
  } catch {
    return false;
  }
}

function applyContextualPhrases(rec: SpeechRecognitionLike): boolean {
  const PhraseCtor = getSpeechRecognitionPhraseCtor();
  if (!PhraseCtor || !("phrases" in rec)) {
    return false;
  }

  try {
    const specs = buildContextualVocabularyPhrases();
    const entries = specs.map((item) => new PhraseCtor(item.phrase, item.boost));
    // Support both writable SpeechRecognition.phrases array and live list containers.
    if (Array.isArray(rec.phrases)) {
      rec.phrases.splice(0, rec.phrases.length, ...entries);
    } else {
      rec.phrases = entries;
    }
    return true;
  } catch {
    // Gracefully continue without contextual biasing if browser rejects experimental format.
    return false;
  }
}

export function mapWebSpeechError(errorCode: string): {
  message: string;
  canFallbackOffline: boolean;
} {
  switch (errorCode) {
    case "not-allowed":
      return {
        message:
          "Microphone permission was denied by the browser. Allow site microphone access or switch to an offline engine.",
        canFallbackOffline: true,
      };
    case "service-not-allowed":
      return {
        message:
          "Browser speech recognition service is blocked by privacy/system policy. Switch to Offline Faster-Whisper or Vosk.",
        canFallbackOffline: true,
      };
    case "language-not-supported":
      return {
        message:
          "Selected recognition locale is not supported by your browser speech service. Choose another locale or offline engine.",
        canFallbackOffline: true,
      };
    case "network":
      return {
        message:
          "Web Speech API network error (cloud speech service unreachable). Switch to Offline Faster-Whisper or Vosk.",
        canFallbackOffline: true,
      };
    case "audio-capture":
      return {
        message:
          "Microphone capture failed in Web Speech API (device busy, muted, or disconnected).",
        canFallbackOffline: false,
      };
    case "no-speech":
      return {
        message:
          "No speech detected by Web Speech API. Speak closer to the microphone and try again.",
        canFallbackOffline: false,
      };
    case "aborted":
      return {
        message: "Browser speech capture was stopped or cancelled.",
        canFallbackOffline: false,
      };
    default:
      return {
        message: `Web Speech API error (${errorCode}). You can switch back to Offline Faster-Whisper or Vosk.`,
        canFallbackOffline: true,
      };
  }
}

function normalizeSegmentKey(text: string): string {
  return text.trim().toLowerCase().replace(/\s+/g, " ");
}

export class WebSpeechSession {
  private recognition: SpeechRecognitionLike | null = null;
  private startedAt = 0;
  private archivedFinals: string[] = [];
  private committedFinalByIndex = new Map<number, string>();
  private committedConfidences: number[] = [];
  private collectedAlternatives = new Set<string>();
  private finalTranscript = "";
  private finalConfidence: number | null = null;
  private biasingApplied = false;
  private settled = false;
  private stopRequested = false;

  start(options: {
    lang: string;
    onInterim: (text: string) => void;
    onComplete: (outcome: WebSpeechOutcome) => void;
    onError: (errorCode: string, message: string, canFallbackOffline: boolean) => void;
  }): void {
    const Ctor = getSpeechRecognitionCtor();
    if (!Ctor) {
      options.onError(
        "unsupported",
        "Web Speech API is not supported in this browser (Chromium/Edge required). Use Offline Faster-Whisper or Vosk.",
        true
      );
      return;
    }

    this.settled = false;
    this.stopRequested = false;
    this.archivedFinals = [];
    this.committedFinalByIndex = new Map();
    this.committedConfidences = [];
    this.collectedAlternatives = new Set();
    this.finalTranscript = "";
    this.finalConfidence = null;
    this.startedAt = performance.now();

    const rec = new Ctor();
    rec.lang = options.lang;
    rec.interimResults = true;
    rec.continuous = true;
    rec.maxAlternatives = 3;
    this.biasingApplied = applyContextualPhrases(rec);

    const buildOutcome = (warning: string | null = null): WebSpeechOutcome => ({
      transcript: this.finalTranscript.trim(),
      confidence: this.finalConfidence,
      alternatives: Array.from(this.collectedAlternatives).slice(0, 4),
      biasingApplied: this.biasingApplied,
      warning,
      engine: `web-speech (${options.lang}, online)`,
      durationMs: Math.round(performance.now() - this.startedAt),
    });

    rec.onresult = (event) => {
      // If a browser reset its results array after a silence break, archive prior finalized indices first.
      const highestKnownIndex =
        this.committedFinalByIndex.size > 0
          ? Math.max(...Array.from(this.committedFinalByIndex.keys()))
          : -1;
      if (highestKnownIndex >= event.results.length) {
        const sortedPrev = Array.from(this.committedFinalByIndex.entries())
          .sort((a, b) => a[0] - b[0])
          .map(([, seg]) => seg);
        for (const seg of sortedPrev) {
          const lastArchived = this.archivedFinals[this.archivedFinals.length - 1];
          if (!lastArchived || normalizeSegmentKey(lastArchived) !== normalizeSegmentKey(seg)) {
            this.archivedFinals.push(seg);
          }
        }
        this.committedFinalByIndex.clear();
      }

      const interimParts: string[] = [];

      for (let i = 0; i < event.results.length; i += 1) {
        const res = event.results[i];
        const alt0 = res?.[0];
        if (!alt0) continue;

        const text = (alt0.transcript ?? "").trim();
        if (!text) continue;

        if (res.isFinal) {
          const altCount = typeof res.length === "number" ? res.length : 1;
          for (let j = 1; j < altCount; j += 1) {
            const altCandidate = (res[j]?.transcript ?? "").trim();
            if (
              altCandidate &&
              normalizeSegmentKey(altCandidate) !== normalizeSegmentKey(text)
            ) {
              this.collectedAlternatives.add(altCandidate);
            }
          }

          const existing = this.committedFinalByIndex.get(i);
          if (existing === undefined) {
            const orderedCurrent = Array.from(this.committedFinalByIndex.entries())
              .sort((a, b) => a[0] - b[0])
              .map(([, seg]) => seg);
            const prevSegment =
              orderedCurrent[orderedCurrent.length - 1] ??
              this.archivedFinals[this.archivedFinals.length - 1];

            // Skip identical consecutive final segments produced by some continuous browser engines.
            if (!prevSegment || normalizeSegmentKey(prevSegment) !== normalizeSegmentKey(text)) {
              this.committedFinalByIndex.set(i, text);
              const rawConf = typeof alt0.confidence === "number" ? alt0.confidence : 0;
              if (Number.isFinite(rawConf) && rawConf > 0) {
                this.committedConfidences.push(Math.min(1, rawConf));
              }
            }
          }
        } else {
          interimParts.push(text);
        }
      }

      const currentFinals = Array.from(this.committedFinalByIndex.entries())
        .sort((a, b) => a[0] - b[0])
        .map(([, seg]) => seg);
      this.finalTranscript = [...this.archivedFinals, ...currentFinals].join(" ").trim();

      if (this.committedConfidences.length > 0) {
        const mean =
          this.committedConfidences.reduce((sum, val) => sum + val, 0) /
          this.committedConfidences.length;
        this.finalConfidence = Number(mean.toFixed(3));
      } else {
        this.finalConfidence = null;
      }

      const interimText = interimParts.join(" ").trim();
      const display = [this.finalTranscript, interimText].filter(Boolean).join(" ").trim();
      if (display) {
        options.onInterim(display);
      }
    };

    rec.onerror = (event) => {
      if (this.settled) return;
      const errorCode = event.error || "unknown";

      // Never discard an already-recognized final transcript because of trailing onerror events
      // (e.g., Chromium continuous no-speech or abort right after final speech or user stop).
      if (this.finalTranscript.trim()) {
        this.settled = true;
        const warning =
          errorCode === "no-speech" || errorCode === "aborted"
            ? null
            : `Trailing speech service notice (${errorCode}) ignored because transcript was captured.`;
        options.onComplete(buildOutcome(warning));
        return;
      }

      // If the user explicitly pressed Stop before any result arrived, let onend complete cleanly as empty.
      if (this.stopRequested && errorCode === "aborted") {
        return;
      }

      this.settled = true;
      const mapped = mapWebSpeechError(errorCode);
      options.onError(errorCode, mapped.message, mapped.canFallbackOffline);
    };

    rec.onend = () => {
      if (this.settled) return;
      this.settled = true;
      options.onComplete(buildOutcome(null));
    };

    this.recognition = rec;
    try {
      rec.start();
    } catch (err) {
      this.settled = true;
      const msg = err instanceof Error ? err.message : "Failed to start Web Speech API.";
      options.onError("start-failed", msg, true);
    }
  }

  stop(): void {
    this.stopRequested = true;
    if (this.recognition) {
      try {
        this.recognition.stop();
      } catch {
        // Ignore duplicate stops if session already ended.
      }
    }
  }

  abort(): void {
    this.stopRequested = true;
    this.settled = true;
    if (this.recognition) {
      try {
        this.recognition.abort();
      } catch {
        // Ignore cleanup errors.
      }
      this.recognition = null;
    }
  }
}
