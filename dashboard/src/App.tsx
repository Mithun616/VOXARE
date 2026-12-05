import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ActivityLog } from "./components/ActivityLog";
import { BenchmarkView } from "./components/BenchmarkView";
import { CommandValidationPanel } from "./components/CommandValidationPanel";
import { Header } from "./components/Header";
import { MockArenaStage } from "./components/MockArenaStage";
import { VisionPanel, formatVisionHttpError } from "./components/VisionPanel";
import { VoiceCommandPanel } from "./components/VoiceCommandPanel";
import {
  BATTLEFIELD_REFERENCE_REGIONS,
  INITIAL_ACTIVITY_LOG,
  SAMPLE_SCENARIOS,
  buildScenarioFromArenaState,
  evaluateParsedCommand,
} from "./data/sampleData";
import type {
  ActivityEvent,
  ArenaSurface,
  BackendStatus,
  BenchmarkResponse,
  BiasingStatus,
  CommandParseResponse,
  ExecutionMode,
  ExecutionOutcome,
  HealthResponse,
  HumanEvalLocaleRun,
  LanguagePackStatus,
  MockArenaState,
  ParserErrorInfo,
  SpeechEnginesResponse,
  SpeechLocaleChoice,
  SpeechRecognitionMode,
  TranscribeEngineChoice,
  TranscriptionResponse,
  VoiceCaptureState,
  WorkspaceView,
  YoloModelStatusResponse,
} from "./types/dashboard";
import {
  type AudioInputDeviceOption,
  MicrophoneSession,
  listMicrophoneDevices,
  mapMicrophoneError,
} from "./utils/audioRecorder";
import {
  WebSpeechSession,
  checkOnDeviceLanguageAvailability,
  installOnDeviceLanguagePack,
  isContextualBiasingSupported,
  isProcessLocallySupported,
  isWebSpeechSupported,
} from "./utils/webSpeechRecognizer";
import { playFeedbackTone } from "./utils/audioFeedback";

function currentTimeString(): string {
  return new Date().toLocaleTimeString("en-GB", { hour12: false });
}

class CommandParseError extends Error {
  readonly technicalDetails: string;

  constructor(technicalDetails: string) {
    super(technicalDetails);
    this.name = "CommandParseError";
    this.technicalDetails = technicalDetails;
  }
}

export function App() {
  const [backendStatus, setBackendStatus] = useState<BackendStatus>("checking");
  const [healthInfo, setHealthInfo] = useState<HealthResponse | null>(null);
  const [enginesInfo, setEnginesInfo] = useState<SpeechEnginesResponse | null>(null);
  const [visionStatus, setVisionStatus] = useState<YoloModelStatusResponse | null>(null);
  const [lastChecked, setLastChecked] = useState<string | null>(null);

  const [workspaceView, setWorkspaceView] = useState<WorkspaceView>("vision");
  const [arenaSurface, setArenaSurface] = useState<ArenaSurface>("arena");
  const [executionMode, setExecutionMode] = useState<ExecutionMode>("mock_arena");
  const [arenaState, setArenaState] = useState<MockArenaState | null>(null);
  const [executionOutcome, setExecutionOutcome] = useState<ExecutionOutcome | null>(null);
  const [pipelineError, setPipelineError] = useState<string | null>(null);
  const [animatingActionId, setAnimatingActionId] = useState<number | null>(null);

  const [selectedScenarioId, setSelectedScenarioId] = useState<string>(SAMPLE_SCENARIOS[0].id);
  const [showRegionOverlays, setShowRegionOverlays] = useState<boolean>(true);
  const webSpeechSupported = useMemo(() => isWebSpeechSupported(), []);
  const supportsOnDeviceBiasing = useMemo(
    () => isProcessLocallySupported() && isContextualBiasingSupported(),
    []
  );
  const [engineChoice, setEngineChoice] = useState<TranscribeEngineChoice>(() =>
    webSpeechSupported ? "web-speech" : "auto"
  );
  const [speechLocale, setSpeechLocale] = useState<SpeechLocaleChoice>("en-US");
  const [speechMode, setSpeechMode] = useState<SpeechRecognitionMode>(() =>
    supportsOnDeviceBiasing ? "on-device-preferred" : "server-default"
  );
  const [biasingStatus, setBiasingStatus] = useState<BiasingStatus>(() =>
    !webSpeechSupported
      ? "unsupported"
      : supportsOnDeviceBiasing
        ? "server-biasing-inactive"
        : isContextualBiasingSupported()
          ? "server-biasing-inactive"
          : "unsupported"
  );
  const [languagePackStatus, setLanguagePackStatus] =
    useState<LanguagePackStatus>("unsupported");
  const [installingPack, setInstallingPack] = useState<boolean>(false);

  const [availableMics, setAvailableMics] = useState<AudioInputDeviceOption[]>([]);
  const [selectedMicId, setSelectedMicId] = useState<string>("");

  const [captureState, setCaptureState] = useState<VoiceCaptureState>("idle");
  const [waveformLevels, setWaveformLevels] = useState<number[]>([]);
  const [recordingSeconds, setRecordingSeconds] = useState<number>(0);

  const [activeEngineName, setActiveEngineName] = useState<string | null>(null);
  const [interimText, setInterimText] = useState<string>("");
  const [recognizedText, setRecognizedText] = useState<string>("");
  const [alternatives, setAlternatives] = useState<string[]>([]);
  const [asrConfidence, setAsrConfidence] = useState<number | null>(null);
  const [micSignalDbfs, setMicSignalDbfs] = useState<number | null>(null);
  const [micPeakDbfs, setMicPeakDbfs] = useState<number | null>(null);
  const [micClippedSamples, setMicClippedSamples] = useState<number | null>(null);
  const [parsedCommand, setParsedCommand] = useState<CommandParseResponse | null>(null);
  const [confirmedCommand, setConfirmedCommand] = useState<string | null>(null);
  const [correctionConfirmed, setCorrectionConfirmed] = useState<boolean>(false);
  const [recoveryAnnouncement, setRecoveryAnnouncement] = useState<string | null>(null);
  const [parseLatencyMs, setParseLatencyMs] = useState<number | null>(null);

  const [expectedTranscript, setExpectedTranscript] = useState<string>("");
  const [saveSampleLocally, setSaveSampleLocally] = useState<boolean>(false);
  const [benchmarkResult, setBenchmarkResult] = useState<BenchmarkResponse | null>(null);
  const [humanEvalRuns, setHumanEvalRuns] = useState<HumanEvalLocaleRun[]>([]);

  const [voiceError, setVoiceError] = useState<string | null>(null);
  const [speechNotice, setSpeechNotice] = useState<string | null>(null);
  const [parserError, setParserError] = useState<ParserErrorInfo | null>(null);
  const [canFallbackOffline, setCanFallbackOffline] = useState<boolean>(false);
  const [soundMuted, setSoundMuted] = useState<boolean>(false);
  const [transcriptionDurationMs, setTranscriptionDurationMs] = useState<number | null>(null);
  const [audioDurationSeconds, setAudioDurationSeconds] = useState<number | null>(null);

  const [activityEvents, setActivityEvents] = useState<ActivityEvent[]>(INITIAL_ACTIVITY_LOG);
  const micSessionRef = useRef<MicrophoneSession | null>(null);
  const webSpeechRef = useRef<WebSpeechSession | null>(null);
  const recordStartMsRef = useRef<number>(0);
  const animTimerRef = useRef<number | null>(null);
  const isPipelineBusyRef = useRef<boolean>(false);

  const voiceMode = workspaceView === "benchmark" ? "benchmark" : "transcribe";

  const activeScenario = useMemo(
    () => SAMPLE_SCENARIOS.find((s) => s.id === selectedScenarioId) ?? SAMPLE_SCENARIOS[0],
    [selectedScenarioId]
  );

  const isUsingMockArena = executionMode === "mock_arena" && arenaState !== null;

  const displayScenario = useMemo(
    () =>
      isUsingMockArena && arenaState
        ? buildScenarioFromArenaState(arenaState, activeScenario)
        : activeScenario,
    [isUsingMockArena, arenaState, activeScenario]
  );

  const validation = useMemo(
    () => evaluateParsedCommand(parsedCommand, displayScenario, correctionConfirmed),
    [parsedCommand, displayScenario, correctionConfirmed]
  );

  const appendEvent = useCallback(
    (category: ActivityEvent["category"], message: string) => {
      setActivityEvents((prev) => [
        {
          id: `evt-${Date.now()}-${Math.random().toString(16).slice(2, 6)}`,
          timestamp: currentTimeString(),
          category,
          message,
        },
        ...prev.slice(0, 19),
      ]);
    },
    []
  );

  const refreshMicDevices = useCallback(async () => {
    const mics = await listMicrophoneDevices();
    setAvailableMics(mics);
  }, []);

  const refreshLanguagePackStatus = useCallback(async (locale: SpeechLocaleChoice) => {
    const status = await checkOnDeviceLanguageAvailability(locale);
    setLanguagePackStatus(status);
  }, []);

  useEffect(() => {
    if (engineChoice === "web-speech") {
      void refreshLanguagePackStatus(speechLocale);
    }
  }, [engineChoice, speechLocale, refreshLanguagePackStatus]);

  const checkBackendHealth = useCallback(
    async (logResult = false) => {
      const apiBase = import.meta.env.VITE_API_BASE_URL ?? "";
      const controller = new AbortController();
      const timeoutId = window.setTimeout(() => controller.abort(), 3000);

      try {
        const res = await fetch(`${apiBase}/health`, {
          method: "GET",
          signal: controller.signal,
        });
        if (!res.ok) {
          throw new Error(`HTTP ${res.status}`);
        }
        const data = (await res.json()) as HealthResponse;
        if (data.status !== "ok") {
          throw new Error(`Unexpected status: ${String(data.status)}`);
        }
        setBackendStatus("connected");
        setHealthInfo(data);
        setLastChecked(currentTimeString());

        const [enginesRes, arenaRes, visionRes] = await Promise.all([
          fetch(`${apiBase}/api/speech/engines`, {
            method: "GET",
            signal: controller.signal,
          }).catch(() => null),
          fetch(`${apiBase}/api/arena/state`, {
            method: "GET",
            signal: controller.signal,
          }).catch(() => null),
          fetch(`${apiBase}/api/vision/status`, {
            method: "GET",
            signal: controller.signal,
          }).catch(() => null),
        ]);

        if (enginesRes?.ok) {
          const enginesPayload = (await enginesRes.json()) as SpeechEnginesResponse;
          setEnginesInfo(enginesPayload);
        }
        if (arenaRes?.ok) {
          const arenaPayload = (await arenaRes.json()) as MockArenaState;
          setArenaState(arenaPayload);
        }
        let visionErrorMessage: string | null = null;
        let visionHttpStatus: number | undefined;
        if (!visionRes) {
          visionErrorMessage = "Request failed — unable to reach /api/vision/status.";
        } else if (!visionRes.ok) {
          visionHttpStatus = visionRes.status;
          const errPayload = (await visionRes.json().catch(() => null)) as
            | { message?: string; detail?: string }
            | null;
          visionErrorMessage = formatVisionHttpError(
            "/api/vision/status",
            visionRes.status,
            errPayload?.message || errPayload?.detail
          );
        } else {
          try {
            const visionPayload = (await visionRes.json()) as YoloModelStatusResponse;
            setVisionStatus({ ...visionPayload, httpStatus: visionRes.status });
          } catch {
            visionHttpStatus = visionRes.status;
            visionErrorMessage = "Invalid JSON received from /api/vision/status.";
          }
        }
        if (visionErrorMessage !== null) {
          setVisionStatus({
            available: false,
            model: "YOLO11s",
            model_path: "models/yolo/best.onnx",
            provider: "unknown",
            num_classes: null,
            input_size: [640, 640],
            message: visionErrorMessage,
            httpStatus: visionHttpStatus,
          });
        }

        if (logResult) {
          appendEvent("system", `Backend /health OK (${data.service} v${data.version}).`);
        }
      } catch {
        setBackendStatus("disconnected");
        setHealthInfo(null);
        setEnginesInfo(null);
        setVisionStatus(null);
        setLastChecked(currentTimeString());
        if (logResult) {
          appendEvent("system", "Backend /health unreachable (Disconnected).");
        }
      } finally {
        window.clearTimeout(timeoutId);
      }
    },
    [appendEvent]
  );

  useEffect(() => {
    void checkBackendHealth(false);
    void refreshMicDevices();
    const interval = window.setInterval(() => {
      void checkBackendHealth(false);
    }, 15000);

    return () => {
      window.clearInterval(interval);
      if (animTimerRef.current !== null) {
        window.clearTimeout(animTimerRef.current);
      }
      if (micSessionRef.current) {
        void micSessionRef.current.cancel();
      }
      if (webSpeechRef.current) {
        webSpeechRef.current.abort();
      }
    };
  }, [checkBackendHealth, refreshMicDevices]);

  useEffect(() => {
    if (captureState !== "listening") {
      return;
    }
    recordStartMsRef.current = performance.now();
    setRecordingSeconds(0);
    const tick = window.setInterval(() => {
      setRecordingSeconds(
        Number(((performance.now() - recordStartMsRef.current) / 1000).toFixed(1))
      );
    }, 100);
    return () => window.clearInterval(tick);
  }, [captureState]);

  const triggerExecutionAnimation = useCallback((actionId: number) => {
    if (animTimerRef.current !== null) {
      window.clearTimeout(animTimerRef.current);
    }
    setAnimatingActionId(actionId);
    animTimerRef.current = window.setTimeout(() => {
      setAnimatingActionId(null);
      animTimerRef.current = null;
    }, 1800);
  }, []);

  const executeThroughPipeline = useCallback(
    async (
      transcript: string,
      confidence: number | null,
      confirmProposed: boolean
    ): Promise<ExecutionOutcome | null> => {
      if (isPipelineBusyRef.current) return null;
      isPipelineBusyRef.current = true;
      const apiBase = import.meta.env.VITE_API_BASE_URL ?? "";
      setPipelineError(null);

      const boundedTranscript = transcript.trim().slice(0, 500);

      const externalState =
        executionMode === "advisory_only"
          ? {
              hand: activeScenario.cards.map((c) => c.name),
              next_card: activeScenario.nextCard.name,
              elixir: activeScenario.elixir,
              captured_at_ms: Date.now(),
              max_age_ms: 5000,
              source: `sample:${activeScenario.id}`,
            }
          : null;

      try {
        const res = await fetch(`${apiBase}/api/pipeline/execute`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            transcript: boundedTranscript,
            asr_confidence: confidence,
            execution_mode: executionMode,
            confirm_proposed: confirmProposed,
            external_state: externalState,
          }),
        });
        if (!res.ok) {
          throw new Error(`Pipeline execution check failed (HTTP ${res.status})`);
        }
        const outcome = (await res.json()) as ExecutionOutcome;
        setExecutionOutcome(outcome);
        if (outcome.arena_state) {
          setArenaState(outcome.arena_state);
        }

        if (outcome.executed && outcome.execution_mode === "mock_arena") {
          const actionId = outcome.records[outcome.records.length - 1]?.action_id ?? Date.now();
          triggerExecutionAnimation(actionId);
        } else {
          setAnimatingActionId(null);
        }

        appendEvent(
          "validation",
          outcome.executed
            ? `Mock Arena executed: ${outcome.message}`
            : `Pipeline (${outcome.execution_mode}): ${outcome.message}`
        );
        return outcome;
      } catch (err) {
        const msg = err instanceof Error ? err.message : "Pipeline request failed.";
        setPipelineError(msg);
        setAnimatingActionId(null);
        return null;
      } finally {
        isPipelineBusyRef.current = false;
      }
    },
    [executionMode, activeScenario, appendEvent, triggerExecutionAnimation]
  );

  const parseTranscriptWithBackend = useCallback(
    async (transcript: string, confidence: number | null = null) => {
      const apiBase = import.meta.env.VITE_API_BASE_URL ?? "";
      setExecutionOutcome(null);
      setPipelineError(null);
      setParserError(null);
      setConfirmedCommand(null);
      setRecoveryAnnouncement(null);

      const boundedTranscript = transcript.trim().slice(0, 500);
      const tParseStart = performance.now();

      let res: Response;
      try {
        res = await fetch(`${apiBase}/api/commands/parse`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ transcript: boundedTranscript, asr_confidence: confidence }),
        });
      } catch (err) {
        const networkMsg = err instanceof Error ? err.message : "Network request failed";
        throw new CommandParseError(`Could not reach /api/commands/parse: ${networkMsg}`);
      }

      if (!res.ok) {
        let serverDetail = res.statusText || "Server error";
        try {
          const errJson = (await res.json()) as { detail?: unknown; error_code?: unknown };
          if (typeof errJson.detail === "string" && errJson.detail) {
            serverDetail = errJson.detail;
          } else if (errJson.detail) {
            serverDetail = JSON.stringify(errJson.detail);
          }
          if (typeof errJson.error_code === "string" && errJson.error_code) {
            serverDetail = `[${errJson.error_code}] ${serverDetail}`;
          }
        } catch {
          if (res.status === 500) {
            serverDetail = "Backend unavailable or returned an empty HTTP 500 response.";
          }
        }
        throw new CommandParseError(`Command parser failed (HTTP ${res.status}): ${serverDetail}`);
      }

      const parsed = (await res.json()) as CommandParseResponse;
      setParseLatencyMs(Number((performance.now() - tParseStart).toFixed(1)));
      setParsedCommand(parsed);
      setCorrectionConfirmed(false);

      if (executionMode === "advisory_only") {
        await executeThroughPipeline(boundedTranscript, confidence, false);
      }
      return parsed;
    },
    [executionMode, executeThroughPipeline]
  );

  const handleParserFailure = useCallback(
    (err: unknown) => {
      const technical =
        err instanceof CommandParseError
          ? err.technicalDetails
          : err instanceof Error
            ? err.message
            : "Unknown command parser failure.";
      setParsedCommand(null);
      setExecutionOutcome(null);
      setCorrectionConfirmed(false);
      setConfirmedCommand(null);
      setParseLatencyMs(null);
      setParserError({
        friendly: "Couldn't understand this command. Please try again.",
        technical,
      });
      setCaptureState("idle");
      appendEvent("validation", `Parser error (transcript kept): ${technical}`);
    },
    [appendEvent]
  );

  const handleResetArena = async () => {
    if (captureState === "listening" || captureState === "processing") return;
    const apiBase = import.meta.env.VITE_API_BASE_URL ?? "";
    setPipelineError(null);
    setAnimatingActionId(null);
    try {
      const res = await fetch(`${apiBase}/api/arena/reset`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({}),
      });
      if (!res.ok) {
        throw new Error(`Arena reset failed (HTTP ${res.status})`);
      }
      const resetState = (await res.json()) as MockArenaState;
      setArenaState(resetState);
      setExecutionOutcome(null);
      setConfirmedCommand(null);
      appendEvent("system", "Reset VOXARE Mock Arena to initial 8.0 Elixir hand.");
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Failed to reset Mock Arena.";
      setPipelineError(msg);
    }
  };

  const handleModeSwitch = (nextMode: ExecutionMode) => {
    if (captureState === "listening" || captureState === "processing") return;
    setExecutionMode(nextMode);
    setExecutionOutcome(null);
    setPipelineError(null);
    setConfirmedCommand(null);
    setAnimatingActionId(null);
    appendEvent(
      "system",
      nextMode === "mock_arena"
        ? "Switched to Mock Arena simulation mode (real Clash Royale remains untouched)."
        : "Switched to Advisory Only read-only mode (no game or arena state mutation)."
    );
  };

  const handleSpeechModeChange = (nextMode: SpeechRecognitionMode) => {
    if (captureState === "listening" || captureState === "processing") return;
    setSpeechMode(nextMode);
    setBiasingStatus(
      !webSpeechSupported
        ? "unsupported"
        : nextMode === "server-default"
          ? "server-biasing-inactive"
          : isContextualBiasingSupported() && isProcessLocallySupported()
            ? "server-biasing-inactive"
            : "unsupported"
    );
  };

  const handleInstallLanguagePack = async () => {
    if (installingPack || captureState === "listening" || captureState === "processing") return;
    setInstallingPack(true);
    try {
      const ok = await installOnDeviceLanguagePack(speechLocale);
      await refreshLanguagePackStatus(speechLocale);
      appendEvent(
        "system",
        ok
          ? `On-device language pack installed for ${speechLocale}.`
          : `Could not install on-device language pack for ${speechLocale}.`
      );
    } finally {
      setInstallingPack(false);
    }
  };

  const startWebSpeechCapture = (
    lockedLocale: SpeechLocaleChoice,
    lockedMode: SpeechRecognitionMode,
    recordHumanEval = false
  ) => {
    const ws = new WebSpeechSession();
    webSpeechRef.current = ws;
    setCaptureState("listening");
    appendEvent("voice", `Web Speech API started (${lockedLocale}, mode=${lockedMode})...`);

    ws.start({
      lang: lockedLocale,
      mode: lockedMode,
      onBiasingResolved: (resolvedStatus, packStatus) => {
        setBiasingStatus(resolvedStatus);
        if (packStatus !== "unsupported") {
          setLanguagePackStatus(packStatus);
        }
      },
      onInterim: (text) => setInterimText(text),
      onComplete: async (outcome) => {
        webSpeechRef.current = null;
        setInterimText("");
        setActiveEngineName(outcome.engine);
        setTranscriptionDurationMs(outcome.durationMs);
        setAudioDurationSeconds(Number((outcome.durationMs / 1000).toFixed(2)));
        setAsrConfidence(outcome.confidence);
        setAlternatives(outcome.alternatives);
        setBiasingStatus(outcome.biasingStatus);

        if (recordHumanEval) {
          setHumanEvalRuns((prev) => [
            {
              id: `eval-${Date.now()}-${Math.random().toString(16).slice(2, 5)}`,
              recordedAtUtc: new Date().toISOString(),
              localeOrEngine: `web-speech (${lockedLocale})`,
              expectedTranscript: expectedTranscript.trim(),
              rawTranscript: outcome.transcript,
              alternatives: outcome.alternatives,
              latencyMs: outcome.durationMs,
              confidence: outcome.confidence,
              biasingApplied: outcome.biasingApplied,
              failed: !outcome.transcript,
              error: outcome.transcript ? outcome.warning : "Empty transcript",
            },
            ...prev,
          ]);
        }

        if (!outcome.transcript) {
          setRecognizedText("");
          setAlternatives([]);
          setParsedCommand(null);
          setExecutionOutcome(null);
          setConfirmedCommand(null);
          setCaptureState("idle");
          setVoiceError("No speech recognized by Web Speech API.");
          appendEvent("voice", "Web Speech API returned empty transcript.");
          return;
        }

        setRecognizedText(outcome.transcript);
        if (outcome.warning) {
          appendEvent("voice", outcome.warning);
        }
        setCaptureState("processing");
        appendEvent("voice", `Web Speech API (${outcome.durationMs} ms): "${outcome.transcript}"`);
        try {
          const parsed = await parseTranscriptWithBackend(outcome.transcript, outcome.confidence);
          appendEvent("validation", `Parser status: ${parsed.status} (${parsed.actions.length} action).`);
          setCaptureState("idle");
        } catch (err) {
          handleParserFailure(err);
        }
      },
      onError: (code, message, fallbackFlag) => {
        webSpeechRef.current = null;
        setInterimText("");
        if (code === "language-not-supported") {
          setCaptureState("idle");
          setVoiceError(null);
          setSpeechNotice(
            `On-device speech pack for ${lockedLocale} isn't available in this browser. You can switch to Web Speech (en-US) or an offline engine with one click.`
          );
          setCanFallbackOffline(fallbackFlag);
          appendEvent("voice", `Web Speech locale fallback notice (${lockedLocale}): ${message}`);
          return;
        }
        setCaptureState("error");
        setVoiceError(message);
        setCanFallbackOffline(fallbackFlag);
        if (recordHumanEval) {
          setHumanEvalRuns((prev) => [
            {
              id: `eval-${Date.now()}-${Math.random().toString(16).slice(2, 5)}`,
              recordedAtUtc: new Date().toISOString(),
              localeOrEngine: `web-speech (${lockedLocale})`,
              expectedTranscript: expectedTranscript.trim(),
              rawTranscript: "",
              alternatives: [],
              latencyMs: 0,
              confidence: null,
              biasingApplied: false,
              failed: true,
              error: `${code}: ${message}`,
            },
            ...prev,
          ]);
        }
        appendEvent("voice", `Web Speech error (${code}): ${message}`);
      },
    });
  };

  const handleStartRecording = async () => {
    if (captureState === "listening" || captureState === "processing") return;
    setVoiceError(null);
    setSpeechNotice(null);
    setParserError(null);
    setRecoveryAnnouncement(null);
    setCanFallbackOffline(false);
    setInterimText("");
    setAlternatives([]);
    setMicSignalDbfs(null);
    setMicPeakDbfs(null);
    setMicClippedSamples(null);
    setWaveformLevels([]);

    if (voiceMode === "transcribe" && engineChoice === "web-speech") {
      startWebSpeechCapture(speechLocale, speechMode, false);
      return;
    }

    const session = new MicrophoneSession();
    micSessionRef.current = session;

    try {
      await session.start((levels) => setWaveformLevels(levels), selectedMicId || undefined);
      setCaptureState("listening");
      void refreshMicDevices();
      appendEvent("voice", `Microphone recording started (${voiceMode} / ${engineChoice})...`);
    } catch (err) {
      micSessionRef.current = null;
      const friendly = mapMicrophoneError(err);
      setCaptureState("error");
      setVoiceError(friendly);
      appendEvent("voice", `Microphone error: ${friendly}`);
    }
  };

  const handleRunWebSpeechLocaleEval = (locale: SpeechLocaleChoice) => {
    if (captureState === "listening" || captureState === "processing") return;
    setVoiceError(null);
    setParserError(null);
    setCanFallbackOffline(false);
    setInterimText("");
    setAlternatives([]);
    startWebSpeechCapture(locale, speechMode, true);
  };

  const handleStopRecording = async () => {
    if (captureState === "processing") return;

    if (webSpeechRef.current) {
      setCaptureState("processing");
      webSpeechRef.current.stop();
      return;
    }

    const session = micSessionRef.current;
    if (!session) return;

    micSessionRef.current = null;
    setCaptureState("processing");
    setVoiceError(null);
    setParserError(null);
    setCanFallbackOffline(false);

    try {
      const { blob, durationSeconds, rmsDbfs, peakDbfs, clippedSamples, deviceLabel } =
        await session.stop();
      setAudioDurationSeconds(durationSeconds);
      setMicSignalDbfs(rmsDbfs);
      setMicPeakDbfs(peakDbfs);
      setMicClippedSamples(clippedSamples);
      setWaveformLevels([]);
      if (deviceLabel) {
        appendEvent("voice", `Captured ${durationSeconds.toFixed(2)}s clip on "${deviceLabel}".`);
      }

      const apiBase = import.meta.env.VITE_API_BASE_URL ?? "";
      const formData = new FormData();
      formData.append("file", blob, "voice_command.wav");

      if (voiceMode === "benchmark") {
        formData.append("expected_transcript", expectedTranscript);
        formData.append("save_sample", String(saveSampleLocally));

        let response: Response;
        try {
          response = await fetch(`${apiBase}/api/speech/benchmark`, {
            method: "POST",
            body: formData,
          });
        } catch {
          setBackendStatus("disconnected");
          throw new Error("Could not reach /api/speech/benchmark. Ensure uvicorn is running.");
        }

        if (!response.ok) {
          const errBody = (await response.json().catch(() => null)) as { detail?: string } | null;
          throw new Error(errBody?.detail ?? `Benchmark failed (HTTP ${response.status}).`);
        }

        const bench = (await response.json()) as BenchmarkResponse;
        setBenchmarkResult(bench);

        const primaryHit = bench.results.find((r) => r.raw_transcript.trim()) ?? bench.results[0];
        const rawText = primaryHit?.raw_transcript ?? "";
        const rawConf = primaryHit?.confidence;
        const conf = rawConf !== null && rawConf !== undefined && Number.isFinite(rawConf) ? rawConf : null;
        setActiveEngineName(primaryHit?.engine ?? null);
        setRecognizedText(rawText);
        setAlternatives([]);
        setAsrConfidence(conf);
        setTranscriptionDurationMs(primaryHit?.latency_ms ?? null);

        appendEvent("voice", `Benchmark completed (${bench.summary_note})`);
        if (rawText) {
          try {
            const parsed = await parseTranscriptWithBackend(rawText, conf);
            appendEvent("validation", `Parsed status=${parsed.status} for "${rawText}"`);
          } catch (err) {
            handleParserFailure(err);
            return;
          }
        } else {
          setParsedCommand(null);
          setExecutionOutcome(null);
          setConfirmedCommand(null);
        }
        setCaptureState("idle");
        return;
      }

      formData.append("engine", engineChoice);

      let response: Response;
      try {
        response = await fetch(`${apiBase}/api/speech/transcribe`, {
          method: "POST",
          body: formData,
        });
      } catch {
        setBackendStatus("disconnected");
        throw new Error(
          "Could not reach the FastAPI backend at /api/speech/transcribe. Ensure uvicorn is running."
        );
      }

      const payload = (await response.json().catch(() => null)) as TranscriptionResponse | null;
      if (!payload) {
        throw new Error(`Unexpected response from speech server (HTTP ${response.status}).`);
      }

      setActiveEngineName(payload.engine || null);
      setTranscriptionDurationMs(payload.duration_ms);
      setAsrConfidence(payload.confidence ?? null);
      setAlternatives([]);

      if (!response.ok) {
        setCaptureState("error");
        setVoiceError(payload.message);
        appendEvent("voice", `Transcription failed (${payload.status}): ${payload.message}`);
        return;
      }

      if (payload.status === "no_speech_detected" || !payload.text.trim()) {
        setRecognizedText("");
        setParsedCommand(null);
        setExecutionOutcome(null);
        setConfirmedCommand(null);
        setCaptureState("idle");
        setVoiceError(payload.message);
        appendEvent("voice", `No speech detected (${durationSeconds.toFixed(2)}s clip).`);
        return;
      }

      setRecognizedText(payload.text);
      appendEvent(
        "voice",
        `Transcribed [${payload.engine}] (${payload.duration_ms.toFixed(0)} ms): "${payload.text}"`
      );
      try {
        const parsed = await parseTranscriptWithBackend(payload.text, payload.confidence ?? null);
        appendEvent("validation", `Parser status: ${parsed.status} (${parsed.actions.length} action).`);
        setCaptureState("idle");
      } catch (err) {
        handleParserFailure(err);
      }
    } catch (err) {
      const message =
        err instanceof Error && err.message
          ? err.message
          : "Failed to process or transcribe audio.";
      setCaptureState("error");
      setWaveformLevels([]);
      setVoiceError(message);
      appendEvent("voice", `Speech error: ${message}`);
    }
  };

  const handleFallbackToOffline = () => {
    setEngineChoice("auto");
    setVoiceError(null);
    setSpeechNotice(null);
    setCanFallbackOffline(false);
    setCaptureState("idle");
    appendEvent("system", "Switched speech recognition to Auto Offline (Faster-Whisper → Vosk fallback).");
  };

  const handleFallbackToEnUs = () => {
    setEngineChoice("web-speech");
    setSpeechLocale("en-US");
    setVoiceError(null);
    setSpeechNotice(null);
    setCanFallbackOffline(false);
    setCaptureState("idle");
    appendEvent("system", "Switched Web Speech locale to en-US.");
  };

  const handleTypedCommandSubmit = async (typedText: string) => {
    const cleaned = typedText.trim();
    if (!cleaned || captureState === "listening" || captureState === "processing") return;
    setVoiceError(null);
    setSpeechNotice(null);
    setParserError(null);
    setInterimText("");
    setAlternatives([]);
    setActiveEngineName("typed-command");
    setAsrConfidence(null);
    setTranscriptionDurationMs(0);
    setAudioDurationSeconds(0);
    setRecognizedText(cleaned);
    setCaptureState("processing");
    appendEvent("voice", `Typed fallback command submitted: "${cleaned}"`);
    try {
      const parsed = await parseTranscriptWithBackend(cleaned, null);
      appendEvent("validation", `Parser status: ${parsed.status} (${parsed.actions.length} action).`);
      setCaptureState("idle");
    } catch (err) {
      handleParserFailure(err);
    }
  };

  const handleSelectScenario = (scenarioId: string) => {
    const target = SAMPLE_SCENARIOS.find((s) => s.id === scenarioId);
    if (!target) return;
    setSelectedScenarioId(target.id);
    appendEvent("vision", `Switched sample to ${target.label}.`);
  };

  const handleConfirmCorrection = () => {
    playFeedbackTone("success", soundMuted);
    setCorrectionConfirmed(true);
    const chosen =
      parsedCommand?.suggested_interpretation ??
      parsedCommand?.proposed_transcript ??
      parsedCommand?.original_transcript ??
      null;
    setConfirmedCommand(chosen);
    setRecoveryAnnouncement(`Confirmed command: ${chosen ?? ""}`);
    appendEvent("validation", `User confirmed command: "${chosen ?? ""}".`);
    if (parsedCommand?.original_transcript) {
      void executeThroughPipeline(
        parsedCommand.original_transcript,
        parsedCommand.asr_confidence ?? null,
        true
      );
    }
  };

  const handleApplyEdit = async (editedTranscript: string) => {
    const cleaned = editedTranscript.trim();
    if (!cleaned) return;
    setRecognizedText(cleaned);
    setRecoveryAnnouncement(`Applied edited transcript "${cleaned}". Review before confirming.`);
    appendEvent("validation", `User edited transcript to: "${cleaned}".`);
    try {
      await parseTranscriptWithBackend(cleaned, null);
    } catch (err) {
      handleParserFailure(err);
    }
  };

  const handleSelectAlternative = async (altTranscript: string) => {
    const cleaned = altTranscript.trim();
    if (!cleaned) return;
    setRecognizedText(cleaned);
    setRecoveryAnnouncement(`Selected alternative "${cleaned}". Review before confirming.`);
    appendEvent("validation", `User picked alternative: "${cleaned}".`);
    try {
      await parseTranscriptWithBackend(cleaned, asrConfidence);
    } catch (err) {
      handleParserFailure(err);
    }
  };

  const handleRepeatCommand = () => {
    setParsedCommand(null);
    setExecutionOutcome(null);
    setConfirmedCommand(null);
    setCorrectionConfirmed(false);
    setParserError(null);
    setVoiceError(null);
    setCaptureState("idle");
    setRecoveryAnnouncement("Command cleared. Press Speak to repeat your voice command.");
    appendEvent("validation", "User chose Repeat; pending command cleared without execution.");
  };

  const handleRejectCommand = () => {
    playFeedbackTone("error", soundMuted);
    setParsedCommand(null);
    setExecutionOutcome(null);
    setConfirmedCommand(null);
    setCorrectionConfirmed(false);
    setParserError(null);
    setCaptureState("idle");
    setRecoveryAnnouncement("Command rejected cleanly without executing.");
    appendEvent("validation", "User rejected suggested command; no action executed.");
  };

  const isVoiceBusy = captureState === "listening" || captureState === "processing";

  return (
    <div className="vx-app-frame">
      <a href="#vx-main" className="vx-skip-link">
        Skip to main controls
      </a>

      <div className="vx-app-shell">
        <Header
          workspaceView={workspaceView}
          arenaSurface={arenaSurface}
          isVoiceBusy={isVoiceBusy}
          hasBenchmarkData={benchmarkResult !== null || humanEvalRuns.length > 0}
          backendStatus={backendStatus}
          healthInfo={healthInfo}
          visionStatus={visionStatus}
          lastChecked={lastChecked}
          executionMode={executionMode}
          scenarios={SAMPLE_SCENARIOS}
          selectedScenarioId={activeScenario.id}
          showRegionOverlays={showRegionOverlays}
          onWorkspaceViewChange={setWorkspaceView}
          onArenaSurfaceChange={setArenaSurface}
          onModeSwitch={handleModeSwitch}
          onSelectScenario={handleSelectScenario}
          onToggleRegionOverlays={setShowRegionOverlays}
          onResetArena={() => void handleResetArena()}
          onRefreshHealth={() => void checkBackendHealth(true)}
        />

        {workspaceView === "arena" ? (
          <main id="vx-main" className="vx-game-workspace">
            <div className="vx-arena-column">
              <MockArenaStage
                arenaSurface={arenaSurface}
                executionMode={executionMode}
                backendStatus={backendStatus}
                arenaState={arenaState}
                activeScenario={activeScenario}
                displayScenario={displayScenario}
                regions={BATTLEFIELD_REFERENCE_REGIONS}
                validation={validation}
                executionOutcome={executionOutcome}
                showRegionOverlays={showRegionOverlays}
                animatingActionId={animatingActionId}
                scenarios={SAMPLE_SCENARIOS}
                onSelectScenario={handleSelectScenario}
                onResetArena={() => void handleResetArena()}
              />
            </div>

            <aside className="vx-assistant-sidebar" aria-label="Voice assistant and controls">
              <div className="vx-assistant-card">
                <VoiceCommandPanel
                  engineChoice={engineChoice}
                  speechLocale={speechLocale}
                  speechMode={speechMode}
                  webSpeechSupported={webSpeechSupported}
                  biasingStatus={biasingStatus}
                  languagePackStatus={languagePackStatus}
                  installingPack={installingPack}
                  availableMics={availableMics}
                  selectedMicId={selectedMicId}
                  captureState={captureState}
                  waveformLevels={waveformLevels}
                  recordingSeconds={recordingSeconds}
                  activeEngineName={activeEngineName}
                  interimText={interimText}
                  recognizedText={recognizedText}
                  errorMessage={voiceError}
                  speechNotice={speechNotice}
                  soundMuted={soundMuted}
                  parserError={parserError}
                  canFallbackOffline={canFallbackOffline}
                  micSignalDbfs={micSignalDbfs}
                  micPeakDbfs={micPeakDbfs}
                  micClippedSamples={micClippedSamples}
                  transcriptionDurationMs={transcriptionDurationMs}
                  audioDurationSeconds={audioDurationSeconds}
                  asrConfidence={asrConfidence}
                  backendStatus={backendStatus}
                  enginesInfo={enginesInfo}
                  onEngineChoiceChange={setEngineChoice}
                  onSpeechLocaleChange={setSpeechLocale}
                  onSpeechModeChange={handleSpeechModeChange}
                  onInstallLanguagePack={() => void handleInstallLanguagePack()}
                  onSelectedMicChange={setSelectedMicId}
                  onRefreshMics={() => void refreshMicDevices()}
                  onFallbackToOffline={handleFallbackToOffline}
                  onFallbackToEnUs={handleFallbackToEnUs}
                  onToggleSoundMute={() => setSoundMuted((prev) => !prev)}
                  onSubmitTypedCommand={(text) => void handleTypedCommandSubmit(text)}
                  onStartRecording={() => void handleStartRecording()}
                  onStopRecording={() => void handleStopRecording()}
                />

                <CommandValidationPanel
                  parsedCommand={parsedCommand}
                  confirmedCommand={confirmedCommand}
                  alternatives={alternatives}
                  evaluation={validation}
                  executionMode={executionMode}
                  executionOutcome={executionOutcome}
                  pipelineError={pipelineError}
                  recoveryAnnouncement={recoveryAnnouncement}
                  asrLatencyMs={transcriptionDurationMs}
                  parseLatencyMs={parseLatencyMs}
                  correctionConfirmed={correctionConfirmed}
                  isBusy={isVoiceBusy}
                  onConfirmCorrection={handleConfirmCorrection}
                  onApplyEdit={(edited) => void handleApplyEdit(edited)}
                  onRepeatCommand={handleRepeatCommand}
                  onRejectCommand={handleRejectCommand}
                  onSelectAlternative={(alt) => void handleSelectAlternative(alt)}
                />

                <ActivityLog events={activityEvents} />
              </div>
            </aside>
          </main>
        ) : workspaceView === "benchmark" ? (
          <main id="vx-main" className="vx-benchmark-workspace">
            <BenchmarkView
              captureState={captureState}
              waveformLevels={waveformLevels}
              recordingSeconds={recordingSeconds}
              expectedTranscript={expectedTranscript}
              saveSampleLocally={saveSampleLocally}
              benchmarkResult={benchmarkResult}
              humanEvalRuns={humanEvalRuns}
              webSpeechSupported={webSpeechSupported}
              interimText={interimText}
              parsedCommand={parsedCommand}
              recognizedText={recognizedText}
              errorMessage={voiceError}
              parserError={parserError}
              backendStatus={backendStatus}
              enginesInfo={enginesInfo}
              onExpectedTranscriptChange={setExpectedTranscript}
              onSaveSampleChange={setSaveSampleLocally}
              onStartRecording={() => void handleStartRecording()}
              onStopRecording={() => void handleStopRecording()}
              onRunWebSpeechLocaleEval={handleRunWebSpeechLocaleEval}
              onClearHumanEvalRuns={() => setHumanEvalRuns([])}
            />
          </main>
        ) : (
          <main id="vx-main" className="vx-benchmark-workspace">
            <VisionPanel
              backendStatus={backendStatus}
              visionStatus={visionStatus}
              scenarios={SAMPLE_SCENARIOS}
              executionMode={executionMode}
              recognizedText={recognizedText}
              asrConfidence={asrConfidence}
              webSpeechSupported={webSpeechSupported}
              speechLocale={speechLocale}
              speechMode={speechMode}
              onExecuteMockCommand={executeThroughPipeline}
              onLogEvent={(msg) => appendEvent("vision", msg)}
            />
          </main>
        )}
      </div>
    </div>
  );
}

export default App;
