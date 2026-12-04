import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { BiasingStatus } from "../types/dashboard";
import {
  WebSpeechSession,
  checkOnDeviceLanguageAvailability,
  isContextualBiasingSupported,
  isProcessLocallySupported,
  mapWebSpeechError,
} from "../utils/webSpeechRecognizer";

describe("WebSpeechSession & On-Device Contextual Biasing", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("activates SpeechRecognition.phrases ONLY when processLocally is true in on-device mode", () => {
    class FakePhrase {
      phrase: string;
      boost?: number;
      constructor(phrase: string, boost?: number) {
        this.phrase = phrase;
        this.boost = boost;
      }
    }
    let capturedProcessLocally: boolean | undefined;
    let capturedPhrases: unknown = null;

    class OnDeviceBiasingRecognition {
      lang = "en-US";
      interimResults = false;
      continuous = false;
      maxAlternatives = 1;
      processLocally = false;
      phrases: unknown[] = [];
      onresult: ((e: unknown) => void) | null = null;
      onerror: ((e: unknown) => void) | null = null;
      onend: (() => void) | null = null;
      start() {
        capturedProcessLocally = this.processLocally;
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

    vi.stubGlobal("SpeechRecognition", OnDeviceBiasingRecognition);
    vi.stubGlobal("SpeechRecognitionPhrase", FakePhrase);
    expect(isProcessLocallySupported()).toBe(true);
    expect(isContextualBiasingSupported()).toBe(true);

    const session = new WebSpeechSession();
    let capturedStatus: BiasingStatus | null = null;
    let capturedBiasing = false;
    session.start({
      lang: "en-IN",
      mode: "on-device-preferred",
      onInterim: () => {},
      onComplete: (outcome) => {
        capturedStatus = outcome.biasingStatus;
        capturedBiasing = outcome.biasingApplied;
      },
      onError: () => {},
    });

    expect(capturedProcessLocally).toBe(true);
    expect(capturedBiasing).toBe(true);
    expect(capturedStatus).toBe("on-device-biasing-active");
    expect(Array.isArray(capturedPhrases)).toBe(true);
    expect((capturedPhrases as FakePhrase[]).some((p) => p.phrase === "Hog Rider")).toBe(true);
  });

  it("keeps biasing inactive and skips phrases when server-default mode is selected", () => {
    class FakePhrase {
      phrase: string;
      boost?: number;
      constructor(phrase: string, boost?: number) {
        this.phrase = phrase;
        this.boost = boost;
      }
    }
    let capturedProcessLocally: boolean | undefined;
    let capturedPhrasesLen = -1;

    class ServerCapableRecognition {
      lang = "en-US";
      interimResults = false;
      continuous = false;
      maxAlternatives = 1;
      processLocally = false;
      phrases: unknown[] = [];
      onresult: ((e: unknown) => void) | null = null;
      onerror: ((e: unknown) => void) | null = null;
      onend: (() => void) | null = null;
      start() {
        capturedProcessLocally = this.processLocally;
        capturedPhrasesLen = this.phrases.length;
        this.onresult?.({
          resultIndex: 0,
          results: [{ isFinal: true, 0: { transcript: "Play Fireball on the left lane", confidence: 0.84 } }],
        });
        this.onend?.();
      }
      stop() {}
      abort() {}
    }

    vi.stubGlobal("SpeechRecognition", ServerCapableRecognition);
    vi.stubGlobal("SpeechRecognitionPhrase", FakePhrase);

    const session = new WebSpeechSession();
    let capturedStatus: BiasingStatus | null = null;
    let capturedBiasing = true;
    session.start({
      lang: "en-IN",
      mode: "server-default",
      onInterim: () => {},
      onComplete: (outcome) => {
        capturedStatus = outcome.biasingStatus;
        capturedBiasing = outcome.biasingApplied;
      },
      onError: () => {},
    });

    expect(capturedProcessLocally).toBe(false);
    expect(capturedPhrasesLen).toBe(0);
    expect(capturedBiasing).toBe(false);
    expect(capturedStatus).toBe("server-biasing-inactive");
  });

  it("gracefully falls back and reports unsupported when phrases and processLocally are absent", () => {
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
    expect(isProcessLocallySupported()).toBe(false);
    expect(isContextualBiasingSupported()).toBe(false);

    const session = new WebSpeechSession();
    const outcomes: Array<{
      transcript: string;
      confidence: number | null;
      biasingApplied: boolean;
      biasingStatus: BiasingStatus;
    }> = [];
    session.start({
      lang: "en-IN",
      mode: "on-device-preferred",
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
    expect(outcomes[0].biasingStatus).toBe("unsupported");
  });

  it("reports language-not-supported and refuses claiming biasing active when on-device language pack is unavailable", async () => {
    class UnavailablePackRecognition {
      static available = vi.fn(async () => "unavailable");
      lang = "en-IN";
      interimResults = false;
      continuous = false;
      maxAlternatives = 1;
      processLocally = false;
      phrases: unknown[] = [];
      onresult: ((e: unknown) => void) | null = null;
      onerror: ((e: unknown) => void) | null = null;
      onend: (() => void) | null = null;
      start() {
        throw new Error("Should not start when pack unavailable");
      }
      stop() {}
      abort() {}
    }

    vi.stubGlobal("SpeechRecognition", UnavailablePackRecognition);
    expect(await checkOnDeviceLanguageAvailability("en-IN")).toBe("unavailable");

    const session = new WebSpeechSession();
    let errorCode = "";
    let resolvedStatus: BiasingStatus | null = null;
    await new Promise<void>((resolve) => {
      session.start({
        lang: "en-IN",
        mode: "on-device-preferred",
        onBiasingResolved: (st) => {
          resolvedStatus = st;
        },
        onInterim: () => {},
        onComplete: () => {
          throw new Error("Should not complete without language pack");
        },
        onError: (code) => {
          errorCode = code;
          resolve();
        },
      });
    });

    expect(errorCode).toBe("language-not-supported");
    expect(resolvedStatus).toBe("unsupported");
  });

  it("never fabricates a transcript from phrase hints when speech is silent", () => {
    class FakePhrase {
      phrase: string;
      boost?: number;
      constructor(phrase: string, boost?: number) {
        this.phrase = phrase;
        this.boost = boost;
      }
    }

    class SilentOnDeviceRecognition {
      lang = "en-IN";
      interimResults = true;
      continuous = true;
      maxAlternatives = 3;
      processLocally = false;
      phrases: unknown[] = [];
      onresult: ((e: unknown) => void) | null = null;
      onerror: ((e: unknown) => void) | null = null;
      onend: (() => void) | null = null;
      start() {
        // Phrases are loaded, but user said nothing.
        this.onerror?.({ error: "no-speech" });
        this.onend?.();
      }
      stop() {}
      abort() {}
    }

    vi.stubGlobal("SpeechRecognition", SilentOnDeviceRecognition);
    vi.stubGlobal("SpeechRecognitionPhrase", FakePhrase);

    const session = new WebSpeechSession();
    let errorReceived = "";
    let completed = false;
    session.start({
      lang: "en-IN",
      mode: "on-device-preferred",
      onInterim: () => {},
      onComplete: () => {
        completed = true;
      },
      onError: (code) => {
        errorReceived = code;
      },
    });

    expect(completed).toBe(false);
    expect(errorReceived).toBe("no-speech");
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
