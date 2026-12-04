/**
 * Optional browser-native Web Speech API adapter (SpeechRecognition / webkitSpeechRecognition).
 * Requires a supporting Chromium/Edge browser and internet connectivity to vendor speech servers.
 * Confidence of 0 or undefined is normalized to null so the VOXARE parser confirmation gate holds.
 */

export interface WebSpeechOutcome {
  transcript: string;
  confidence: number | null;
  engine: string;
  durationMs: number;
}

interface SpeechRecognitionAlternativeLike {
  transcript: string;
  confidence?: number;
}

interface SpeechRecognitionResultLike {
  isFinal: boolean;
  0: SpeechRecognitionAlternativeLike;
}

interface SpeechRecognitionEventLike {
  resultIndex: number;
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
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onerror: ((event: SpeechRecognitionErrorEventLike) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
}

type SpeechRecognitionCtor = new () => SpeechRecognitionLike;

function getSpeechRecognitionCtor(): SpeechRecognitionCtor | null {
  if (typeof window === "undefined") return null;
  const win = window as unknown as {
    SpeechRecognition?: SpeechRecognitionCtor;
    webkitSpeechRecognition?: SpeechRecognitionCtor;
  };
  return win.SpeechRecognition ?? win.webkitSpeechRecognition ?? null;
}

export function isWebSpeechSupported(): boolean {
  return getSpeechRecognitionCtor() !== null;
}

export function mapWebSpeechError(errorCode: string): { message: string; canFallbackOffline: boolean } {
  switch (errorCode) {
    case "not-allowed":
    case "service-not-allowed":
      return {
        message: "Browser SpeechRecognition was denied. Check mic/site permissions or switch to an offline engine.",
        canFallbackOffline: true,
      };
    case "network":
      return {
        message: "Web Speech API network error (cloud speech service unreachable). Switch to Offline Faster-Whisper or Vosk.",
        canFallbackOffline: true,
      };
    case "audio-capture":
      return {
        message: "Microphone capture failed in Web Speech API (microphone may be busy or disconnected).",
        canFallbackOffline: false,
      };
    case "no-speech":
      return {
        message: "No speech detected by Web Speech API. Speak closer to the microphone and try again.",
        canFallbackOffline: false,
      };
    case "aborted":
      return {
        message: "Browser speech capture was cancelled.",
        canFallbackOffline: false,
      };
    default:
      return {
        message: `Web Speech API error (${errorCode}). You can switch back to Offline Faster-Whisper or Vosk.`,
        canFallbackOffline: true,
      };
  }
}

export class WebSpeechSession {
  private recognition: SpeechRecognitionLike | null = null;
  private startedAt = 0;
  private finalTranscript = "";
  private finalConfidence: number | null = null;
  private settled = false;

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
    this.finalTranscript = "";
    this.finalConfidence = null;
    this.startedAt = performance.now();

    const rec = new Ctor();
    rec.lang = options.lang;
    rec.interimResults = true;
    rec.continuous = true;
    rec.maxAlternatives = 1;

    rec.onresult = (event) => {
      let interim = "";
      let accumulatedFinal = "";
      let latestConf: number | null = this.finalConfidence;

      for (let i = 0; i < event.results.length; i += 1) {
        const res = event.results[i];
        const alt = res[0];
        if (!alt) continue;
        if (res.isFinal) {
          accumulatedFinal = `${accumulatedFinal} ${alt.transcript}`.trim();
          const rawConf = typeof alt.confidence === "number" ? alt.confidence : 0;
          latestConf = rawConf > 0 ? Number(Math.min(1, rawConf).toFixed(3)) : null;
        } else {
          interim = `${interim} ${alt.transcript}`.trim();
        }
      }

      if (accumulatedFinal) {
        this.finalTranscript = accumulatedFinal;
        this.finalConfidence = latestConf;
      }

      const display = [this.finalTranscript, interim].filter(Boolean).join(" ").trim();
      if (display) {
        options.onInterim(display);
      }
    };

    rec.onerror = (event) => {
      if (this.settled) return;
      this.settled = true;
      const mapped = mapWebSpeechError(event.error || "unknown");
      options.onError(event.error || "unknown", mapped.message, mapped.canFallbackOffline);
    };

    rec.onend = () => {
      if (this.settled) return;
      this.settled = true;
      const durationMs = Math.round(performance.now() - this.startedAt);
      options.onComplete({
        transcript: this.finalTranscript.trim(),
        confidence: this.finalConfidence,
        engine: `web-speech (${options.lang}, online)`,
        durationMs,
      });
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
    if (this.recognition) {
      try {
        this.recognition.stop();
      } catch {
        // Ignore duplicate stops if session already ended.
      }
    }
  }

  abort(): void {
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
