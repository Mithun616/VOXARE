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
      ? "Connected"
      : backendStatus === "disconnected"
        ? "Disconnected"
        : "Checking...";

  const metaText =
    backendStatus === "connected" && healthInfo
      ? `API v${healthInfo.version} • /health OK`
      : `GET /health${lastChecked ? ` • ${lastChecked}` : ""}`;

  return (
    <header className="vx-header">
      <div className="vx-header-top">
        <div className="vx-brand">
          <div className="vx-logo" aria-hidden="true">
            <svg viewBox="0 0 36 36" width="24" height="24" fill="none">
              <polygon
                points="18,2 33,10 33,26 18,34 3,26 3,10"
                stroke="url(#vxGrad)"
                strokeWidth="2.4"
                fill="rgba(34, 211, 238, 0.1)"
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
              <span className="vx-pill vx-pill-purple">Companion Sim</span>
            </div>
            <p className="vx-subtitle">Speak. Understand. Validate. Execute.</p>
          </div>
        </div>

        <div className="vx-header-actions">
          <div
            className={`vx-health-pill status-${backendStatus}`}
            role="status"
            aria-live="polite"
            title={`Backend status via GET /health: ${statusLabel}`}
          >
            <span className="vx-status-dot" />
            <span>{statusLabel}</span>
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
        </div>
      </div>

      <div className="vx-header-meta">
        <span>{metaText}</span>
        <span>Advisory Only • No Live Control</span>
      </div>
    </header>
  );
}
