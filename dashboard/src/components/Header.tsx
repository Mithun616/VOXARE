import { useState } from "react";
import type {
  ArenaSurface,
  BackendStatus,
  ExecutionMode,
  HealthResponse,
  SampleScenario,
  WorkspaceView,
  YoloModelStatusResponse,
} from "../types/dashboard";

interface HeaderProps {
  workspaceView: WorkspaceView;
  arenaSurface: ArenaSurface;
  isVoiceBusy: boolean;
  hasBenchmarkData?: boolean;
  backendStatus: BackendStatus;
  healthInfo: HealthResponse | null;
  visionStatus: YoloModelStatusResponse | null;
  lastChecked: string | null;
  executionMode: ExecutionMode;
  scenarios: SampleScenario[];
  selectedScenarioId: string;
  showRegionOverlays: boolean;
  onWorkspaceViewChange: (view: WorkspaceView) => void;
  onArenaSurfaceChange: (surface: ArenaSurface) => void;
  onModeSwitch: (mode: ExecutionMode) => void;
  onSelectScenario: (scenarioId: string) => void;
  onToggleRegionOverlays: (checked: boolean) => void;
  onResetArena: () => void;
  onRefreshHealth: () => void;
}

export function Header({
  workspaceView,
  arenaSurface,
  isVoiceBusy,
  hasBenchmarkData = false,
  backendStatus,
  healthInfo,
  visionStatus,
  lastChecked,
  executionMode,
  scenarios,
  selectedScenarioId,
  showRegionOverlays,
  onWorkspaceViewChange,
  onArenaSurfaceChange,
  onModeSwitch,
  onSelectScenario,
  onToggleRegionOverlays,
  onResetArena,
  onRefreshHealth,
}: HeaderProps) {
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [devOpen, setDevOpen] = useState(false);

  let statusClass: string;
  let statusLabel: string;
  let statusDetail: string;

  if (backendStatus === "disconnected") {
    statusClass = "status-disconnected";
    statusLabel = "Disconnected (Unreachable)";
    statusDetail = "Backend /health is unreachable.";
  } else if (backendStatus === "checking") {
    statusClass = "status-checking";
    statusLabel = "Checking Backend...";
    statusDetail = "Checking /health and /api/vision/status.";
  } else if (visionStatus === null) {
    statusClass = "status-checking";
    statusLabel = "Backend OK · Loading Model...";
    statusDetail = "Backend /health OK; waiting for /api/vision/status.";
  } else if (!visionStatus.available) {
    const isMissingRoute =
      visionStatus.httpStatus === 404 || visionStatus.message.includes("HTTP 404");
    statusClass = isMissingRoute ? "status-missing" : "status-degraded";
    statusLabel = isMissingRoute
      ? "Backend OK · Vision Route Missing (404)"
      : "Backend OK · Vision Unavailable";
    statusDetail = visionStatus.message;
  } else {
    statusClass = "status-connected";
    statusLabel = "Connected · Vision Ready";
    statusDetail = visionStatus.message;
  }

  const metaText =
    backendStatus === "connected" && healthInfo
      ? `API v${healthInfo.version}`
      : `Offline Check${lastChecked ? ` • ${lastChecked}` : ""}`;

  return (
    <header className="vx-header">
      <div className="vx-header-row">
        <div className="vx-brand">
          <div className="vx-logo" aria-hidden="true">
            <svg viewBox="0 0 36 36" width="24" height="24" fill="none">
              <polygon
                points="18,2 33,10 33,26 18,34 3,26 3,10"
                stroke="#e2e8f0"
                strokeWidth="2"
                fill="rgba(255, 255, 255, 0.04)"
              />
              <path
                d="M11 12 L18 25 L25 12"
                stroke="#ffffff"
                strokeWidth="2.6"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
              <circle cx="18" cy="11" r="2.2" fill="#3b82f6" />
            </svg>
          </div>
          <div className="vx-brand-copy">
            <h1 className="vx-title">VOXARE</h1>
            <p className="vx-subtitle">Speak • Plan • Play</p>
          </div>
        </div>

        <nav className="vx-header-nav" aria-label="Workspace navigation">
          <div className="vx-mode-tabs" role="tablist" aria-label="Workspace view">
            <button
              type="button"
              role="tab"
              aria-selected={workspaceView === "vision"}
              className={`vx-mode-tab ${workspaceView === "vision" ? "active" : ""}`}
              onClick={() => onWorkspaceViewChange("vision")}
              disabled={isVoiceBusy}
            >
              Voice + Vision
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={workspaceView === "arena"}
              className={`vx-mode-tab ${workspaceView === "arena" ? "active" : ""}`}
              onClick={() => onWorkspaceViewChange("arena")}
              disabled={isVoiceBusy}
            >
              Mock Arena
            </button>
            {(devOpen || hasBenchmarkData || workspaceView === "benchmark") && (
              <button
                type="button"
                role="tab"
                aria-selected={workspaceView === "benchmark"}
                className={`vx-mode-tab ${workspaceView === "benchmark" ? "active" : ""}`}
                onClick={() => onWorkspaceViewChange("benchmark")}
                disabled={isVoiceBusy}
              >
                Benchmark
              </button>
            )}
          </div>

          <button
            type="button"
            className={`vx-dev-toggle-btn ${devOpen ? "is-open" : ""}`}
            aria-expanded={devOpen || hasBenchmarkData || workspaceView === "benchmark"}
            onClick={() => setDevOpen((prev) => !prev)}
          >
            Developer
          </button>

          <span className="vx-permanent-safety-badge" role="note">
            Advisory-only — real game is never controlled
          </span>
        </nav>

        <div className="vx-header-actions">
          <div
            className={`vx-health-pill ${statusClass}`}
            role="status"
            aria-live="polite"
            title={`${statusLabel} (${metaText}) — ${statusDetail}`}
          >
            <span className="vx-status-dot" />
            <span>{statusLabel}</span>
          </div>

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
        <div
          id="vx-settings-drawer"
          className="vx-settings-drawer"
          role="region"
          aria-label="Dashboard settings"
        >
          <div className="vx-setting-item">
            <span className="vx-field-label">Arena Display</span>
            <div className="vx-mode-tabs" role="tablist" aria-label="Arena surface view">
              <button
                type="button"
                role="tab"
                aria-selected={arenaSurface === "arena"}
                className={`vx-mode-tab ${arenaSurface === "arena" ? "active" : ""}`}
                onClick={() => onArenaSurfaceChange("arena")}
              >
                Tactical Arena
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={arenaSurface === "screenshot"}
                className={`vx-mode-tab ${arenaSurface === "screenshot" ? "active" : ""}`}
                onClick={() => onArenaSurfaceChange("screenshot")}
              >
                Reference Frame
              </button>
            </div>
          </div>

          <div className="vx-setting-item">
            <span className="vx-field-label">Simulation Execution Mode</span>
            <div className="vx-mode-tabs" role="tablist" aria-label="Execution mode">
              <button
                type="button"
                role="tab"
                aria-selected={executionMode === "mock_arena"}
                className={`vx-mode-tab ${executionMode === "mock_arena" ? "active" : ""}`}
                onClick={() => onModeSwitch("mock_arena")}
                disabled={isVoiceBusy}
              >
                Mock Arena (Execute)
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={executionMode === "advisory_only"}
                className={`vx-mode-tab ${executionMode === "advisory_only" ? "active" : ""}`}
                onClick={() => onModeSwitch("advisory_only")}
                disabled={isVoiceBusy}
              >
                Advisory Only (Read-Only)
              </button>
            </div>
          </div>

          <div className="vx-setting-item">
            <label className="vx-field-label" htmlFor="vx-settings-scenario">
              Sample Reference Scenario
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
              <span>Show Target Zones</span>
            </label>

            <div className="vx-setting-actions">
              <button
                type="button"
                className="vx-reset-btn"
                onClick={onResetArena}
                disabled={backendStatus !== "connected" || executionMode !== "mock_arena"}
              >
                Reset Arena State
              </button>
              <button
                type="button"
                className="vx-reset-btn"
                onClick={onRefreshHealth}
                aria-label="Refresh backend health check"
              >
                Refresh ({metaText})
              </button>
            </div>
          </div>

          <p className="vx-settings-safety-note">
            Safety boundary: Simulated commands run in Mock Arena only; real Clash Royale is never automated.
          </p>
        </div>
      )}
    </header>
  );
}
