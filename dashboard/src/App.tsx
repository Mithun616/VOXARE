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
  evaluateRecognizedTranscript,
} from "./data/sampleData";
import type {
  ActivityEvent,
  BackendStatus,
  HealthResponse,
  SpeechHealthResponse,
  TranscriptionResponse,
  VoiceCaptureState,
} from "./types/dashboard";
import { MicrophoneSession, mapMicrophoneError } from "./utils/audioRecorder";

function currentTimeString(): string {
  return new Date().toLocaleTimeString("en-GB", { hour12: false });
}

export function App() {
  const [backendStatus, setBackendStatus] = useState<BackendStatus>("checking");
  const [healthInfo, setHealthInfo] = useState<HealthResponse | null>(null);
  const [speechHealth, setSpeechHealth] = useState<SpeechHealthResponse | null>(null);
  const [lastChecked, setLastChecked] = useState<string | null>(null);

  const [selectedScenarioId, setSelectedScenarioId] = useState<string>(SAMPLE_SCENARIOS[0].id);
  const [captureState, setCaptureState] = useState<VoiceCaptureState>("idle");
  const [recognizedText, setRecognizedText] = useState<string>("");
  const [voiceError, setVoiceError] = useState<string | null>(null);
  const [transcriptionDurationMs, setTranscriptionDurationMs] = useState<number | null>(null);
  const [audioDurationSeconds, setAudioDurationSeconds] = useState<number | null>(null);

  const [activityEvents, setActivityEvents] = useState<ActivityEvent[]>(INITIAL_ACTIVITY_LOG);

  const micSessionRef = useRef<MicrophoneSession | null>(null);

  const activeScenario = useMemo(
    () => SAMPLE_SCENARIOS.find((s) => s.id === selectedScenarioId) ?? SAMPLE_SCENARIOS[0],
    [selectedScenarioId]
  );

  const validation = useMemo(
    () => evaluateRecognizedTranscript(recognizedText, activeScenario),
    [recognizedText, activeScenario]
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

        // Also check offline speech model readiness.
        const speechRes = await fetch(`${apiBase}/api/speech/status`, {
          method: "GET",
          signal: controller.signal,
        });
        if (speechRes.ok) {
          const speechData = (await speechRes.json()) as SpeechHealthResponse;
          setSpeechHealth(speechData);
        }

        if (logResult) {
          appendEvent("system", `Backend /health OK (${data.service} v${data.version}).`);
        }
      } catch {
        setBackendStatus("disconnected");
        setHealthInfo(null);
        setSpeechHealth(null);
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

  const handleStartRecording = async () => {
    setVoiceError(null);
    const session = new MicrophoneSession();
    micSessionRef.current = session;

    try {
      await session.start();
      setCaptureState("listening");
      appendEvent("voice", "Microphone permission granted. Recording audio...");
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
      const nextEval = evaluateRecognizedTranscript(payload.text, activeScenario);
      appendEvent(
        "validation",
        `${nextEval.statusLabel}: ${nextEval.cardName} → ${nextEval.targetLabel}`
      );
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

  return (
    <div className="vx-companion-frame">
      <div className="vx-companion-shell">
        <Header
          backendStatus={backendStatus}
          healthInfo={healthInfo}
          lastChecked={lastChecked}
          onRefreshHealth={() => void checkBackendHealth(true)}
        />

        <main className="vx-companion-stack">
          <VoiceCommandPanel
            captureState={captureState}
            recognizedText={recognizedText}
            errorMessage={voiceError}
            transcriptionDurationMs={transcriptionDurationMs}
            audioDurationSeconds={audioDurationSeconds}
            backendStatus={backendStatus}
            speechHealth={speechHealth}
            onStartRecording={() => void handleStartRecording()}
            onStopRecording={() => void handleStopRecording()}
          />

          <section className="vx-panel">
            <div className="vx-panel-header">
              <div className="vx-panel-heading">
                <h2 className="vx-panel-title">Game Context</h2>
                <span className="vx-tag vx-tag-cyan">Sample + Ref</span>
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

            <div className="vx-context-split">
              <BattlefieldPanel
                scenario={activeScenario}
                regions={BATTLEFIELD_REFERENCE_REGIONS}
                highlightedRegionId={validation.targetRegionId}
                isCommandValid={validation.isValid}
                compact
              />

              <CardPanel scenario={activeScenario} activeCardName={validation.cardName} />
            </div>
          </section>

          <CommandValidationPanel evaluation={validation} />

          <ActivityLog events={activityEvents} />
        </main>
      </div>
    </div>
  );
}

export default App;
