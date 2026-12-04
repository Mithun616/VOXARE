import { useState } from "react";
import type {
  BackendStatus,
  ExecutionMode,
  HealthResponse,
  SampleScenario,
} from "../types/dashboard";

interface HeaderProps {
  backendStatus: BackendStatus;
  healthInfo: HealthResponse | null;
  lastChecked: string | null;
  executionMode: ExecutionMode;
  scenarios: SampleScenario[];
  selectedScenarioId: string;
  showRegionOverlays: boolean;
  onModeSwitch: (mode: ExecutionMode) => void;
  onSelectScenario: (scenarioId: string) => void;
  onToggleRegionOverlays: (checked: boolean) => void;
  onResetArena: () => void;
  onRefreshHealth: () => void;
}

export function Header({
  backendStatus,
  healthInfo,
  lastChecked,
  executionMode,
  scenarios,
  selectedScenarioId,
  showRegionOverlays,
  onModeSwitch,
  onSelectScenario,
  onToggleRegionOverlays,
  onResetArena,
  onRefreshHealth,
}: HeaderProps) {
  const [settingsOpen, setSettingsOpen] = useState(false);

  const statusLabel =
    backendStatus === "connected"
      ? "Connected"
      : backendStatus === "disconnected"
        ? "Disconnected"
        : "Checking...";

  const metaText =
    backendStatus === "connected" && healthInfo
      ? `API v${healthInfo.version}`
      : `Offline Check${lastChecked ? ` • ${lastChecked}` : ""}`;

  return (
    <header className="vx-header">
      <div className="vx-header-row">
        <div className="vx-brand">
          <div className="vx-logo" aria-hidden="true">
            <svg viewBox="0 0 36 36" width="26" height="26" fill="none">
              <polygon
                points="18,2 33,10 33,26 18,34 3,26 3,10"
                stroke="url(#vxGrad)"
                strokeWidth="2.4"
                fill="rgba(34, 211, 238, 0.12)"
              />
              <path
                d="M11 12 L18 25 L25 12"
                stroke="#22d3ee"
                strokeWidth="2.8"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
              <circle cx="18" cy="11" r="2.2" fill="#a855f7" />
              <defs>
                <linearGradient id="vxGrad" x1="3" y1="2" x2="33" y2="34">
                  <stop offset="0%" stopColor="#22d3ee" />
                  <stop offset="100%" stopColor="#a855f7" />
                </linearGradient>
              </defs>
            </svg>
          </div>
          <div className="vx-brand-copy">
            <div className="vx-title-row">
              <h1 className="vx-title">VOXARE</h1>
              <span className="vx-pill vx-pill-purple">PS-AI-01</span>
            </div>
            <p className="vx-subtitle">Speak • Plan • Play</p>
          </div>
        </div>

        <div className="vx-header-center">
          <div className="vx-mode-tabs vx-header-mode-tabs" role="tablist" aria-label="Execution mode">
            <button
              type="button"
              role="tab"
              aria-selected={executionMode === "mock_arena"}
              className={`vx-mode-tab ${executionMode === "mock_arena" ? "active" : ""}`}
              onClick={() => onModeSwitch("mock_arena")}
            >
              Mock Arena (Execute)
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={executionMode === "advisory_only"}
              className={`vx-mode-tab ${executionMode === "advisory_only" ? "active" : ""}`}
              onClick={() => onModeSwitch("advisory_only")}
            >
              Advisory Only (Read-Only)
            </button>
          </div>
          <span
            className={`vx-safety-banner ${
              executionMode === "mock_arena" ? "is-mock" : "is-advisory"
            }`}
          >
            {executionMode === "mock_arena"
              ? "Simulated Mock Execution • Real Game Untouched"
              : "Read-Only Live Policy • Zero Automation"}
          </span>
        </div>

        <div className="vx-header-actions">
          <div
            className={`vx-health-pill status-${backendStatus}`}
            role="status"
            aria-live="polite"
            title={`Backend status via GET /health: ${statusLabel} (${metaText})`}
          >
            <span className="vx-status-dot" />
            <span>{statusLabel}</span>
            <span className="vx-health-meta-text">({metaText})</span>
          </div>

          <button
            type="button"
            className="vx-icon-btn"
            onClick={onRefreshHealth}
            title="Refresh GET /health status"
            aria-label="Refresh backend health check"
          >
            ↻
          </button>

          <button
            type="button"
            className={`vx-settings-btn ${settingsOpen ? "is-open" : ""}`}
            aria-expanded={settingsOpen}
            aria-controls="vx-settings-drawer"
            aria-label="Dashboard settings"
            onClick={() => setSettingsOpen((prev) => !prev)}
          >
            Settings
          </button>
        </div>
      </div>

      {settingsOpen && (
        <div id="vx-settings-drawer" className="vx-settings-drawer" role="region" aria-label="Dashboard settings">
          <div className="vx-setting-item">
            <label className="vx-field-label" htmlFor="vx-settings-scenario">
              Sample Context / Reference Frame
            </label>
            <select
              id="vx-settings-scenario"
              className="vx-select"
              value={selectedScenarioId}
              onChange={(e) => onSelectScenario(e.target.value)}
            >
              {scenarios.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.label}
                </option>
              ))}
            </select>
          </div>

          <div className="vx-setting-item vx-setting-toggles">
            <label className="vx-toggle">
              <input
                type="checkbox"
                checked={showRegionOverlays}
                onChange={(e) => onToggleRegionOverlays(e.target.checked)}
              />
              <span>Show Target &amp; Region Zones</span>
            </label>
            <button
              type="button"
              className="vx-reset-btn"
              onClick={onResetArena}
              disabled={backendStatus !== "connected" || executionMode !== "mock_arena"}
            >
              Reset Arena State
            </button>
          </div>
        </div>
      )}
    </header>
  );
}
