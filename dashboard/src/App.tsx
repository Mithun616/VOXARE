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
  SIMULATED_COMMAND_PRESETS,
  evaluateSimulatedCommand,
} from "./data/sampleData";
import type {
  ActivityEvent,
  BackendStatus,
  HealthResponse,
  SimulatedCommandPreset,
} from "./types/dashboard";

function currentTimeString(): string {
  return new Date().toLocaleTimeString("en-GB", { hour12: false });
}

export function App() {
  const [backendStatus, setBackendStatus] = useState<BackendStatus>("checking");
  const [healthInfo, setHealthInfo] = useState<HealthResponse | null>(null);
  const [lastChecked, setLastChecked] = useState<string | null>(null);

  const [selectedScenarioId, setSelectedScenarioId] = useState<string>(SAMPLE_SCENARIOS[0].id);
  const [selectedPreset, setSelectedPreset] = useState<SimulatedCommandPreset>(
    SIMULATED_COMMAND_PRESETS[0]
  );
  const [isListening, setIsListening] = useState<boolean>(false);
  const [activityEvents, setActivityEvents] = useState<ActivityEvent[]>(INITIAL_ACTIVITY_LOG);

  const listenTimerRef = useRef<number | null>(null);

  const activeScenario = useMemo(
    () => SAMPLE_SCENARIOS.find((s) => s.id === selectedScenarioId) ?? SAMPLE_SCENARIOS[0],
    [selectedScenarioId]
  );

  const validation = useMemo(
    () => evaluateSimulatedCommand(selectedPreset, activeScenario),
    [selectedPreset, activeScenario]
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
      const apiBase = (import.meta.env.VITE_API_BASE_URL as string | undefined) ?? "";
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
        if (logResult) {
          appendEvent("system", `Backend GET /health responded OK (${data.service} v${data.version}).`);
        }
      } catch {
        setBackendStatus("disconnected");
        setHealthInfo(null);
        setLastChecked(currentTimeString());
        if (logResult) {
          appendEvent("system", "Backend GET /health unreachable (status: Disconnected).");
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
      if (listenTimerRef.current !== null) {
        window.clearTimeout(listenTimerRef.current);
      }
    };
  }, [checkBackendHealth]);

  const handleToggleListening = () => {
    if (isListening) {
      if (listenTimerRef.current !== null) {
        window.clearTimeout(listenTimerRef.current);
        listenTimerRef.current = null;
      }
      setIsListening(false);
      appendEvent("voice", "Simulated voice listening cancelled.");
      return;
    }

    setIsListening(true);
    appendEvent("voice", "Simulated microphone listening started...");

    listenTimerRef.current = window.setTimeout(() => {
      const currentIdx = SIMULATED_COMMAND_PRESETS.findIndex((p) => p.id === selectedPreset.id);
      const nextPreset =
        SIMULATED_COMMAND_PRESETS[(currentIdx + 1) % SIMULATED_COMMAND_PRESETS.length];
      const nextEval = evaluateSimulatedCommand(nextPreset, activeScenario);

      setSelectedPreset(nextPreset);
      setIsListening(false);
      listenTimerRef.current = null;

      appendEvent("voice", `Simulated transcript captured: "${nextPreset.spokenText}"`);
      appendEvent(
        "validation",
        `${nextEval.statusLabel}: ${nextEval.cardName} → ${nextEval.targetLabel}`
      );
    }, 1000);
  };

  const handleSelectPreset = (preset: SimulatedCommandPreset) => {
    if (listenTimerRef.current !== null) {
      window.clearTimeout(listenTimerRef.current);
      listenTimerRef.current = null;
    }
    setIsListening(false);
    setSelectedPreset(preset);
    const nextEval = evaluateSimulatedCommand(preset, activeScenario);
    appendEvent("voice", `Selected simulated preset: "${preset.spokenText}"`);
    appendEvent(
      "validation",
      `${nextEval.statusLabel}: ${nextEval.cardName} → ${nextEval.targetLabel}`
    );
  };

  const handleSelectScenario = (scenarioId: string) => {
    const target = SAMPLE_SCENARIOS.find((s) => s.id === scenarioId);
    if (!target) return;
    setSelectedScenarioId(target.id);
    appendEvent("vision", `Switched reference screenshot to ${target.label}.`);
  };

  return (
    <div className="vx-shell">
      <Header
        backendStatus={backendStatus}
        healthInfo={healthInfo}
        lastChecked={lastChecked}
        onRefreshHealth={() => void checkBackendHealth(true)}
      />

      <main className="vx-dashboard-grid">
        <div className="vx-col-main">
          <VoiceCommandPanel
            isListening={isListening}
            recognizedCommand={selectedPreset.spokenText}
            presets={SIMULATED_COMMAND_PRESETS}
            selectedPresetId={selectedPreset.id}
            onToggleListening={handleToggleListening}
            onSelectPreset={handleSelectPreset}
          />

          <CardPanel scenario={activeScenario} activeCardName={selectedPreset.cardName} />

          <CommandValidationPanel evaluation={validation} />
        </div>

        <div className="vx-col-side">
          <BattlefieldPanel
            scenario={activeScenario}
            scenarios={SAMPLE_SCENARIOS}
            regions={BATTLEFIELD_REFERENCE_REGIONS}
            highlightedRegionId={validation.targetRegionId}
            isCommandValid={validation.isValid}
            onSelectScenario={handleSelectScenario}
          />

          <ActivityLog events={activityEvents} />
        </div>
      </main>
    </div>
  );
}

export default App;
