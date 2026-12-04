import type { BackendStatus, HealthResponse } from "../types/dashboard";

interface HeaderProps {
  backendStatus: BackendStatus;
  healthInfo: HealthResponse | null;
  lastChecked: string | null;
  onRefreshHealth: () => void;
}

export function Header({
  backendStatus,
  healthInfo,
  lastChecked,
  onRefreshHealth,
}: HeaderProps) {
  const statusLabel =
    backendStatus === "connected"
      ? "Backend Connected"
      : backendStatus === "disconnected"
        ? "Backend Disconnected"
        : "Checking Backend...";

  return (
    <header className="vx-header">
      <div className="vx-brand">
        <div className="vx-logo" aria-hidden="true">
          <svg viewBox="0 0 36 36" width="32" height="32" fill="none">
            <polygon
              points="18,2 33,10 33,26 18,34 3,26 3,10"
              stroke="url(#vxGrad)"
              strokeWidth="2.2"
              fill="rgba(34, 211, 238, 0.08)"
            />
            <path
              d="M11 12 L18 25 L25 12"
              stroke="#22d3ee"
              strokeWidth="2.6"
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
        <div>
          <div className="vx-title-row">
            <h1 className="vx-title">VOXARE</h1>
            <span className="vx-pill vx-pill-purple">Simulation &amp; Advisory UI</span>
          </div>
          <p className="vx-subtitle">Speak. Understand. Validate. Execute.</p>
        </div>
      </div>

      <div className="vx-header-status">
        <div className={`vx-health-badge status-${backendStatus}`}>
          <span className="vx-status-dot" />
          <div className="vx-health-text">
            <strong>{statusLabel}</strong>
            <span className="vx-health-meta">
              {backendStatus === "connected" && healthInfo
                ? `GET /health • v${healthInfo.version} (${healthInfo.environment})`
                : `GET /health${lastChecked ? ` • checked ${lastChecked}` : ""}`}
            </span>
          </div>
        </div>
        <button
          type="button"
          className="vx-btn vx-btn-outline"
          onClick={onRefreshHealth}
          title="Check FastAPI GET /health endpoint"
        >
          Check Health
        </button>
      </div>
    </header>
  );
}
