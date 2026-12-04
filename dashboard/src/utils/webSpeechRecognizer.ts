/**
 * Browser-native Web Speech API adapter (SpeechRecognition / webkitSpeechRecognition).
 * Chrome/Chromium applies SpeechRecognition.phrases ONLY when processLocally === true and
 * an on-device language pack is available for the selected locale.
 *
 * Truthful mode & biasing rules:
 * - Never display "on-device biasing active" unless processLocally was enabled AND phrases were accepted.
 * - Never switch modes silently mid-session.
 * - Server-based mode sends audio to the browser vendor's speech service and is NOT offline.
 * - Deprecated SpeechGrammar / SpeechGrammarList is intentionally unused.
 */

import type {
  BiasingStatus,
  LanguagePackStatus,
  SpeechRecognitionMode,
} from "../types/dashboard";
import { buildContextualVocabularyPhrases } from "./clashVocabulary";

export interface WebSpeechOutcome {
  transcript: string;
  confidence: number | null;
  alternatives: string[];
  biasingApplied: boolean;
  biasingStatus: BiasingStatus;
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
  processLocally?: boolean;
  phrases?: unknown;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onerror: ((event: SpeechRecognitionErrorEventLike) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
}

interface SpeechRecognitionStaticLike {
  new (): SpeechRecognitionLike;
  available?: (options: {
    langs: string[];
    processLocally?: boolean;
  }) => Promise<string> | string;
  install?: (options: {
    langs: string[];
    processLocally?: boolean;
  }) => Promise<boolean> | boolean;
}

type SpeechRecognitionPhraseCtor = new (phrase: string, boost?: number) => unknown;

function getSpeechRecognitionCtor(): SpeechRecognitionStaticLike | null {
  if (typeof window === "undefined") return null;
  const win = window as unknown as {
    SpeechRecognition?: SpeechRecognitionStaticLike;
    webkitSpeechRecognition?: SpeechRecognitionStaticLike;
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

export function isProcessLocallySupported(): boolean {
  const Ctor = getSpeechRecognitionCtor();
  if (!Ctor) return false;
  try {
    const proto = Ctor.prototype as Record<string, unknown> | undefined;
    if (proto && "processLocally" in proto) return true;
    const sample = new Ctor();
    return "processLocally" in sample;
  } catch {
    return false;
  }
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

function normalizeAvailabilityString(raw: unknown): LanguagePackStatus {
  if (typeof raw !== "string") return "unsupported";
  const cleaned = raw.trim().toLowerCase();
  if (
    cleaned === "available" ||
    cleaned === "downloadable" ||
    cleaned === "downloading" ||
    cleaned === "unavailable"
  ) {
    return cleaned;
  }
  return "unsupported";
}

export async function checkOnDeviceLanguageAvailability(
  lang: string
): Promise<LanguagePackStatus> {
  const Ctor = getSpeechRecognitionCtor();
  if (!Ctor || typeof Ctor.available !== "function") {
    return "unsupported";
  }
  try {
    const res = await Ctor.available({ langs: [lang], processLocally: true });
    return normalizeAvailabilityString(res);
  } catch {
    return "unsupported";
  }
}

export async function installOnDeviceLanguagePack(lang: string): Promise<boolean> {
  const Ctor = getSpeechRecognitionCtor();
  if (!Ctor || typeof Ctor.install !== "function") {
    return false;
  }
  try {
    const ok = await Ctor.install({ langs: [lang], processLocally: true });
    return Boolean(ok);
  } catch {
    return false;
  }
}

function applyContextualPhrases(rec: SpeechRecognitionLike): boolean {
  const PhraseCtor = getSpeechRecognitionPhraseCtor();
  if (!PhraseCtor || !("phrases" in rec) || rec.processLocally !== true) {
    return false;
  }

  try {
    const specs = buildContextualVocabularyPhrases();
    const entries = specs.map((item) => new PhraseCtor(item.phrase, item.boost));
    if (Array.isArray(rec.phrases)) {
      rec.phrases.splice(0, rec.phrases.length, ...entries);
    } else {
      rec.phrases = entries;
    }
    return true;
  } catch {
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
          "Selected recognition locale or on-device language pack is unavailable in this browser. Install/switch mode or use an offline engine.",
        canFallbackOffline: true,
      };
    case "network":
      return {
        message:
          "Web Speech API network error (vendor cloud speech service unreachable). Switch to Offline Faster-Whisper or Vosk.",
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
  private biasingStatus: BiasingStatus = "unsupported";
  private settled = false;
  private stopRequested = false;
  private abortedBeforeStart = false;

  start(options: {
    lang: string;
    mode?: SpeechRecognitionMode;
    onBiasingResolved?: (status: BiasingStatus, packStatus: LanguagePackStatus) => void;
    onInterim: (text: string) => void;
    onComplete: (outcome: WebSpeechOutcome) => void;
    onError: (errorCode: string, message: string, canFallbackOffline: boolean) => void;
  }): void {
    void this.startInternal(options);
  }

  private async startInternal(options: {
    lang: string;
    mode?: SpeechRecognitionMode;
    onBiasingResolved?: (status: BiasingStatus, packStatus: LanguagePackStatus) => void;
    onInterim: (text: string) => void;
    onComplete: (outcome: WebSpeechOutcome) => void;
    onError: (errorCode: string, message: string, canFallbackOffline: boolean) => void;
  }): Promise<void> {
    const Ctor = getSpeechRecognitionCtor();
    if (!Ctor) {
      options.onBiasingResolved?.("unsupported", "unsupported");
      options.onError(
        "unsupported",
        "Web Speech API is not supported in this browser (Chromium/Edge required). Use Offline Faster-Whisper or Vosk.",
        true
      );
      return;
    }

    const requestedMode: SpeechRecognitionMode = options.mode ?? "on-device-preferred";

    this.settled = false;
    this.stopRequested = false;
    this.abortedBeforeStart = false;
    this.archivedFinals = [];
    this.committedFinalByIndex = new Map();
    this.committedConfidences = [];
    this.collectedAlternatives = new Set();
    this.finalTranscript = "";
    this.finalConfidence = null;
    this.biasingApplied = false;
    this.biasingStatus = "unsupported";
    this.startedAt = performance.now();

    let packStatus: LanguagePackStatus = "unsupported";
    if (requestedMode === "on-device-preferred") {
      if (typeof Ctor.available === "function") {
        packStatus = await checkOnDeviceLanguageAvailability(options.lang);
      }
      if (this.abortedBeforeStart) return;
      if (packStatus === "unavailable" || packStatus === "downloadable" || packStatus === "downloading") {
        this.settled = true;
        this.biasingStatus = "unsupported";
        options.onBiasingResolved?.("unsupported", packStatus);
        options.onError(
          "language-not-supported",
          packStatus === "unavailable"
            ? `On-device speech pack for ${options.lang} is unavailable in this browser. Switch to Server-based mode or Offline Faster-Whisper/Vosk.`
            : `On-device speech pack for ${options.lang} is not installed yet (${packStatus}). Install it in Diagnostics or choose Server-based mode.`,
          true
        );
        return;
      }
    }

    const rec = new Ctor();
    rec.lang = options.lang;
    rec.interimResults = true;
    rec.continuous = true;
    rec.maxAlternatives = 3;

    const supportsProcessLocally = "processLocally" in rec;
    const supportsPhrases = "phrases" in rec && getSpeechRecognitionPhraseCtor() !== null;

    if (requestedMode === "on-device-preferred") {
      if (supportsProcessLocally) {
        rec.processLocally = true;
        if (supportsPhrases && applyContextualPhrases(rec)) {
          this.biasingApplied = true;
          this.biasingStatus = "on-device-biasing-active";
        } else {
          this.biasingApplied = false;
          this.biasingStatus = "unsupported";
        }
      } else {
        // Never claim biasing active without processLocally=true on-device mode.
        this.biasingApplied = false;
        this.biasingStatus = supportsPhrases ? "server-biasing-inactive" : "unsupported";
      }
    } else {
      if (supportsProcessLocally) {
        rec.processLocally = false;
      }
      this.biasingApplied = false;
      this.biasingStatus = "server-biasing-inactive";
    }

    options.onBiasingResolved?.(this.biasingStatus, packStatus);

    const engineLabel =
      this.biasingStatus === "on-device-biasing-active"
        ? `web-speech (${options.lang}, on-device + biasing)`
        : this.biasingStatus === "server-biasing-inactive"
          ? `web-speech (${options.lang}, server, biasing inactive)`
          : `web-speech (${options.lang}, online)`;

    const buildOutcome = (warning: string | null = null): WebSpeechOutcome => ({
      transcript: this.finalTranscript.trim(),
      confidence: this.finalConfidence,
      alternatives: Array.from(this.collectedAlternatives).slice(0, 4),
      biasingApplied: this.biasingApplied,
      biasingStatus: this.biasingStatus,
      warning,
      engine: engineLabel,
      durationMs: Math.round(performance.now() - this.startedAt),
    });

    rec.onresult = (event) => {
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

      if (this.finalTranscript.trim()) {
        this.settled = true;
        const warning =
          errorCode === "no-speech" || errorCode === "aborted"
            ? null
            : `Trailing speech service notice (${errorCode}) ignored because transcript was captured.`;
        options.onComplete(buildOutcome(warning));
        return;
      }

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
    this.abortedBeforeStart = true;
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
