import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ActivityLog } from "./components/ActivityLog";
import { BattlefieldPanel } from "./components/BattlefieldPanel";
import { CardPanel } from "./components/CardPanel";
import { CommandValidationPanel } from "./components/CommandValidationPanel";
import { Header } from "./components/Header";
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
  BackendStatus,
  BenchmarkResponse,
  CommandParseResponse,
  ExecutionMode,
  ExecutionOutcome,
  HealthResponse,
  MockArenaState,
  SpeechEnginesResponse,
  TranscriptionResponse,
  VoiceCaptureState,
  VoiceMode,
} from "./types/dashboard";
import { MicrophoneSession, mapMicrophoneError } from "./utils/audioRecorder";

function currentTimeString(): string {
  return new Date().toLocaleTimeString("en-GB", { hour12: false });
}

export function App() {
  const [backendStatus, setBackendStatus] = useState<BackendStatus>("checking");
  const [healthInfo, setHealthInfo] = useState<HealthResponse | null>(null);
  const [enginesInfo, setEnginesInfo] = useState<SpeechEnginesResponse | null>(null);
  const [lastChecked, setLastChecked] = useState<string | null>(null);

  const [executionMode, setExecutionMode] = useState<ExecutionMode>("mock_arena");
  const [arenaState, setArenaState] = useState<MockArenaState | null>(null);
  const [executionOutcome, setExecutionOutcome] = useState<ExecutionOutcome | null>(null);
  const [pipelineError, setPipelineError] = useState<string | null>(null);

  const [selectedScenarioId, setSelectedScenarioId] = useState<string>(SAMPLE_SCENARIOS[0].id);
  const [voiceMode, setVoiceMode] = useState<VoiceMode>("transcribe");
  const [captureState, setCaptureState] = useState<VoiceCaptureState>("idle");
  const [recognizedText, setRecognizedText] = useState<string>("");
  const [parsedCommand, setParsedCommand] = useState<CommandParseResponse | null>(null);
  const [correctionConfirmed, setCorrectionConfirmed] = useState<boolean>(false);

  const [expectedTranscript, setExpectedTranscript] = useState<string>("");
  const [saveSampleLocally, setSaveSampleLocally] = useState<boolean>(false);
  const [benchmarkResult, setBenchmarkResult] = useState<BenchmarkResponse | null>(null);

  const [voiceError, setVoiceError] = useState<string | null>(null);
  const [transcriptionDurationMs, setTranscriptionDurationMs] = useState<number | null>(null);
  const [audioDurationSeconds, setAudioDurationSeconds] = useState<number | null>(null);

  const [activityEvents, setActivityEvents] = useState<ActivityEvent[]>(INITIAL_ACTIVITY_LOG);
  const micSessionRef = useRef<MicrophoneSession | null>(null);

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

        const [enginesRes, arenaRes] = await Promise.all([
          fetch(`${apiBase}/api/speech/engines`, {
            method: "GET",
            signal: controller.signal,
          }).catch(() => null),
          fetch(`${apiBase}/api/arena/state`, {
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

        if (logResult) {
          appendEvent("system", `Backend /health OK (${data.service} v${data.version}).`);
        }
      } catch {
        setBackendStatus("disconnected");
        setHealthInfo(null);
        setEnginesInfo(null);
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
    const interval = window.setInterval(() => {
      void checkBackendHealth(false);
    }, 15000);

    return () => {
      window.clearInterval(interval);
      if (micSessionRef.current) {
        void micSessionRef.current.cancel();
      }
    };
  }, [checkBackendHealth]);

  const executeThroughPipeline = useCallback(
    async (
      transcript: string,
      asrConfidence: number | null,
      confirmProposed: boolean
    ): Promise<ExecutionOutcome | null> => {
      const apiBase = import.meta.env.VITE_API_BASE_URL ?? "";
      setPipelineError(null);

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
            transcript,
            asr_confidence: asrConfidence,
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
        return null;
      }
    },
    [executionMode, activeScenario, appendEvent]
  );

  const parseTranscriptWithBackend = useCallback(
    async (transcript: string, asrConfidence: number | null = null) => {
      const apiBase = import.meta.env.VITE_API_BASE_URL ?? "";
      const res = await fetch(`${apiBase}/api/commands/parse`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ transcript, asr_confidence: asrConfidence }),
      });
      if (!res.ok) {
        throw new Error(`Command parser failed (HTTP ${res.status})`);
      }
      const parsed = (await res.json()) as CommandParseResponse;
      setParsedCommand(parsed);
      setCorrectionConfirmed(false);
      await executeThroughPipeline(transcript, asrConfidence, false);
      return parsed;
    },
    [executeThroughPipeline]
  );

  const handleResetArena = async () => {
    const apiBase = import.meta.env.VITE_API_BASE_URL ?? "";
    setPipelineError(null);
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
      appendEvent("system", "Reset VOXARE Mock Arena to initial 8.0 Elixir hand.");
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Failed to reset Mock Arena.";
      setPipelineError(msg);
    }
  };

  const handleModeSwitch = (nextMode: ExecutionMode) => {
    setExecutionMode(nextMode);
    setExecutionOutcome(null);
    setPipelineError(null);
    appendEvent(
      "system",
      nextMode === "mock_arena"
        ? "Switched to Mock Arena simulation mode (live Clash Royale remains untouched)."
        : "Switched to Advisory Only read-only mode (no game or arena state mutation)."
    );
  };

  const handleStartRecording = async () => {
    setVoiceError(null);
    const session = new MicrophoneSession();
    micSessionRef.current = session;

    try {
      await session.start();
      setCaptureState("listening");
      appendEvent("voice", `Microphone recording started (${voiceMode} mode)...`);
    } catch (err) {
      micSessionRef.current = null;
      const friendly = mapMicrophoneError(err);
      setCaptureState("error");
      setVoiceError(friendly);
      appendEvent("voice", `Microphone error: ${friendly}`);
    }
  };

  const handleStopRecording = async () => {
    const session = micSessionRef.current;
    if (!session) return;

    micSessionRef.current = null;
    setCaptureState("processing");
    setVoiceError(null);

    try {
      const { blob, durationSeconds } = await session.stop();
      setAudioDurationSeconds(durationSeconds);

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
        setRecognizedText(rawText);
        setCaptureState("idle");

        appendEvent("voice", `Benchmark completed (${bench.summary_note})`);
        if (rawText) {
          const parsed = await parseTranscriptWithBackend(rawText, primaryHit?.confidence ?? null);
          appendEvent("validation", `Parsed status=${parsed.status} for "${rawText}"`);
        } else {
          setParsedCommand(null);
          setExecutionOutcome(null);
        }
        return;
      }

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

      setTranscriptionDurationMs(payload.duration_ms);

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
        setCaptureState("idle");
        setVoiceError(payload.message);
        appendEvent("voice", `No speech detected (${durationSeconds.toFixed(2)}s clip).`);
        return;
      }

      setRecognizedText(payload.text);
      setCaptureState("idle");
      appendEvent(
        "voice",
        `Transcribed (${payload.duration_ms.toFixed(0)} ms): "${payload.text}"`
      );
      const parsed = await parseTranscriptWithBackend(payload.text, payload.confidence ?? null);
      appendEvent("validation", `Parser status: ${parsed.status} (${parsed.actions.length} action).`);
    } catch (err) {
      const message =
        err instanceof Error && err.message
          ? err.message
          : "Failed to process or transcribe audio.";
      setCaptureState("error");
      setVoiceError(message);
      appendEvent("voice", `Speech error: ${message}`);
    }
  };

  const handleSelectScenario = (scenarioId: string) => {
    const target = SAMPLE_SCENARIOS.find((s) => s.id === scenarioId);
    if (!target) return;
    setSelectedScenarioId(target.id);
    appendEvent("vision", `Switched sample to ${target.label}.`);
  };

  const handleConfirmCorrection = () => {
    setCorrectionConfirmed(true);
    appendEvent("validation", "User confirmed proposed transcript interpretation.");
    if (parsedCommand?.original_transcript) {
      void executeThroughPipeline(
        parsedCommand.original_transcript,
        parsedCommand.asr_confidence ?? null,
        true
      );
    }
  };

  return (
    <div className="vx-companion-frame">
      <a href="#vx-main" className="vx-skip-link">
        Skip to main controls
      </a>
      <div className="vx-companion-shell">
        <Header
          backendStatus={backendStatus}
          healthInfo={healthInfo}
          lastChecked={lastChecked}
          onRefreshHealth={() => void checkBackendHealth(true)}
        />

        <main id="vx-main" className="vx-companion-stack">
          <VoiceCommandPanel
            mode={voiceMode}
            captureState={captureState}
            recognizedText={recognizedText}
            errorMessage={voiceError}
            transcriptionDurationMs={transcriptionDurationMs}
            audioDurationSeconds={audioDurationSeconds}
            backendStatus={backendStatus}
            enginesInfo={enginesInfo}
            expectedTranscript={expectedTranscript}
            saveSampleLocally={saveSampleLocally}
            benchmarkResult={benchmarkResult}
            onModeChange={setVoiceMode}
            onExpectedTranscriptChange={setExpectedTranscript}
            onSaveSampleChange={setSaveSampleLocally}
            onStartRecording={() => void handleStartRecording()}
            onStopRecording={() => void handleStopRecording()}
          />

          <section className="vx-panel" aria-labelledby="vx-context-heading">
            <div className="vx-panel-header">
              <div className="vx-panel-heading">
                <h2 id="vx-context-heading" className="vx-panel-title">
                  Game Context
                </h2>
                <span className="vx-tag vx-tag-cyan">
                  {isUsingMockArena ? "Mock Arena" : "Sample + Ref"}
                </span>
              </div>

              <select
                className="vx-select"
                aria-label="Select sample screenshot"
                value={activeScenario.id}
                onChange={(e) => handleSelectScenario(e.target.value)}
              >
                {SAMPLE_SCENARIOS.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="vx-arena-controls">
              <div className="vx-mode-tabs" role="tablist" aria-label="Execution mode">
                <button
                  type="button"
                  role="tab"
                  aria-selected={executionMode === "mock_arena"}
                  className={`vx-mode-tab ${executionMode === "mock_arena" ? "active" : ""}`}
                  onClick={() => handleModeSwitch("mock_arena")}
                >
                  Mock Arena (Execute)
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={executionMode === "advisory_only"}
                  className={`vx-mode-tab ${executionMode === "advisory_only" ? "active" : ""}`}
                  onClick={() => handleModeSwitch("advisory_only")}
                >
                  Advisory Only (Read-Only)
                </button>
              </div>
              {executionMode === "mock_arena" && (
                <button
                  type="button"
                  className="vx-reset-btn"
                  onClick={() => void handleResetArena()}
                  disabled={backendStatus !== "connected"}
                >
                  Reset Arena
                </button>
              )}
            </div>

            <div className="vx-context-split">
              <BattlefieldPanel
                scenario={displayScenario}
                regions={BATTLEFIELD_REFERENCE_REGIONS}
                highlightedRegionId={validation.targetRegionId}
                isCommandValid={validation.isValid}
                compact
              />

              <CardPanel
                scenario={displayScenario}
                activeCardName={validation.cardName}
                isMockArena={isUsingMockArena}
              />
            </div>
          </section>

          <CommandValidationPanel
            parsedCommand={parsedCommand}
            evaluation={validation}
            executionMode={executionMode}
            executionOutcome={executionOutcome}
            pipelineError={pipelineError}
            correctionConfirmed={correctionConfirmed}
            onConfirmCorrection={handleConfirmCorrection}
          />

          <ActivityLog events={activityEvents} />
        </main>
      </div>
    </div>
  );
}

export default App;
