import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  WebSpeechSession,
  isContextualBiasingSupported,
  mapWebSpeechError,
} from "../utils/webSpeechRecognizer";

describe("WebSpeechSession & Contextual Biasing", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("gracefully falls back when SpeechRecognition.phrases biasing is unsupported", () => {
    class MinimalSpeechRecognition {
      lang = "en-US";
      interimResults = false;
      continuous = false;
      maxAlternatives = 1;
      onresult: ((e: unknown) => void) | null = null;
      onerror: ((e: unknown) => void) | null = null;
      onend: (() => void) | null = null;
      start() {
        this.onresult?.({
          resultIndex: 0,
          results: [{ isFinal: true, 0: { transcript: "Play Fireball on the left lane", confidence: 0 } }],
        });
        this.onend?.();
      }
      stop() {}
      abort() {}
    }

    vi.stubGlobal("SpeechRecognition", MinimalSpeechRecognition);
    expect(isContextualBiasingSupported()).toBe(false);

    const session = new WebSpeechSession();
    const outcomes: Array<{ transcript: string; confidence: number | null; biasingApplied: boolean }> = [];
    session.start({
      lang: "en-IN",
      onInterim: () => {},
      onComplete: (outcome) => outcomes.push(outcome),
      onError: () => {
        throw new Error("Should not call onError");
      },
    });

    expect(outcomes).toHaveLength(1);
    expect(outcomes[0].transcript).toBe("Play Fireball on the left lane");
    expect(outcomes[0].confidence).toBeNull();
    expect(outcomes[0].biasingApplied).toBe(false);
  });

  it("configures SpeechRecognitionPhrase contextual biasing when supported", () => {
    class FakePhrase {
      phrase: string;
      boost?: number;
      constructor(phrase: string, boost?: number) {
        this.phrase = phrase;
        this.boost = boost;
      }
    }
    let capturedPhrases: unknown = null;

    class BiasingSpeechRecognition {
      lang = "en-US";
      interimResults = false;
      continuous = false;
      maxAlternatives = 1;
      phrases: unknown[] = [];
      onresult: ((e: unknown) => void) | null = null;
      onerror: ((e: unknown) => void) | null = null;
      onend: (() => void) | null = null;
      start() {
        capturedPhrases = this.phrases;
        this.onresult?.({
          resultIndex: 0,
          results: [{ isFinal: true, 0: { transcript: "Deploy Giant at the right bridge", confidence: 0.87 } }],
        });
        this.onend?.();
      }
      stop() {}
      abort() {}
    }

    vi.stubGlobal("SpeechRecognition", BiasingSpeechRecognition);
    vi.stubGlobal("SpeechRecognitionPhrase", FakePhrase);
    expect(isContextualBiasingSupported()).toBe(true);

    const session = new WebSpeechSession();
    let capturedBiasing = false;
    let capturedConf: number | null = null;
    session.start({
      lang: "en-IN",
      onInterim: () => {},
      onComplete: (outcome) => {
        capturedBiasing = outcome.biasingApplied;
        capturedConf = outcome.confidence;
      },
      onError: () => {},
    });

    expect(capturedBiasing).toBe(true);
    expect(Array.isArray(capturedPhrases)).toBe(true);
    expect((capturedPhrases as FakePhrase[]).some((p) => p.phrase === "Hog Rider")).toBe(true);
    expect(capturedConf).toBe(0.87);
  });

  it("deduplicates duplicate consecutive final segments, keeps interim separate, and captures alternatives", () => {
    class DuplicateEmittingRecognition {
      lang = "en-IN";
      interimResults = true;
      continuous = true;
      maxAlternatives = 1;
      onresult: ((e: unknown) => void) | null = null;
      onerror: ((e: unknown) => void) | null = null;
      onend: (() => void) | null = null;
      start() {
        // First interim + finalized result with duplicate segment delivered across cumulative event
        this.onresult?.({
          resultIndex: 0,
          results: [
            {
              isFinal: true,
              length: 2,
              0: { transcript: "Play Fireball on the left lane", confidence: 0.85 },
              1: { transcript: "Play fireball on left lane", confidence: 0.6 },
            },
            {
              isFinal: true,
              length: 1,
              0: { transcript: "Play Fireball on the left lane", confidence: 0.85 },
            },
            {
              isFinal: false,
              length: 1,
              0: { transcript: "trailing noise" },
            },
          ],
        });
        this.onend?.();
      }
      stop() {}
      abort() {}
    }

    vi.stubGlobal("webkitSpeechRecognition", DuplicateEmittingRecognition);
    const interims: string[] = [];
    const finalOutcomes: Array<{ transcript: string; alternatives: string[] }> = [];

    const session = new WebSpeechSession();
    session.start({
      lang: "en-IN",
      onInterim: (t) => interims.push(t),
      onComplete: (outcome) => {
        finalOutcomes.push(outcome);
      },
      onError: () => {},
    });

    expect(interims[0]).toContain("trailing noise");
    expect(finalOutcomes).toHaveLength(1);
    expect(finalOutcomes[0].transcript).toBe("Play Fireball on the left lane");
    expect(finalOutcomes[0].alternatives).toContain("Play fireball on left lane");
  });

  it("preserves already-captured final transcript instead of triggering capture error when trailing onerror fires", () => {
    class TrailingErrorRecognition {
      lang = "en-IN";
      interimResults = true;
      continuous = true;
      maxAlternatives = 1;
      onresult: ((e: unknown) => void) | null = null;
      onerror: ((e: unknown) => void) | null = null;
      onend: (() => void) | null = null;
      start() {
        this.onresult?.({
          resultIndex: 0,
          results: [{ isFinal: true, 0: { transcript: "Use Arrows on the right lane", confidence: 0.9 } }],
        });
        // Simulated trailing browser silence/abort error right after final speech
        this.onerror?.({ error: "no-speech" });
        this.onend?.();
      }
      stop() {}
      abort() {}
    }

    vi.stubGlobal("SpeechRecognition", TrailingErrorRecognition);
    let completed = "";
    let errorCalled = false;

    const session = new WebSpeechSession();
    session.start({
      lang: "en-IN",
      onInterim: () => {},
      onComplete: (outcome) => {
        completed = outcome.transcript;
      },
      onError: () => {
        errorCalled = true;
      },
    });

    expect(errorCalled).toBe(false);
    expect(completed).toBe("Use Arrows on the right lane");
  });

  it("maps distinct Web Speech error codes properly", () => {
    expect(mapWebSpeechError("no-speech").canFallbackOffline).toBe(false);
    expect(mapWebSpeechError("network").canFallbackOffline).toBe(true);
    expect(mapWebSpeechError("not-allowed").canFallbackOffline).toBe(true);
    expect(mapWebSpeechError("service-not-allowed").canFallbackOffline).toBe(true);
    expect(mapWebSpeechError("language-not-supported").canFallbackOffline).toBe(true);
  });
});
