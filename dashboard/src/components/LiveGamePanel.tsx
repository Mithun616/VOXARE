import { useCallback, useEffect, useRef, useState } from "react";
import type {
  BackendStatus,
  GameCommandResponse,
  GameStateResponse,
  SpeechLocaleChoice,
  SpeechRecognitionMode,
} from "../types/dashboard";
import { WebSpeechSession } from "../utils/webSpeechRecognizer";

interface LiveGamePanelProps {
  backendStatus: BackendStatus;
  webSpeechSupported: boolean;
  speechLocale: SpeechLocaleChoice;
  speechMode: SpeechRecognitionMode;
  onLogEvent: (message: string) => void;
}

type LiveStatusKind =
  | "loading"
  | "unreachable"
  | "missing"
  | "stopped"
  | "zero_detections"
  | "detections";

function formatGameApiError(endpoint: string, status: number, detail?: string | null): string {
  if (status === 404) {
    return `HTTP 404 — ${endpoint} route is missing. Start the current .venv backend on port 8001.`;
  }
  const cleanDetail = detail?.trim();
  return cleanDetail ? `HTTP ${status} — ${cleanDetail}` : `HTTP ${status} — ${endpoint} failed.`;
}

export function LiveGamePanel({
  backendStatus,
  webSpeechSupported,
  speechLocale,
  speechMode,
  onLogEvent,
}: LiveGamePanelProps) {
  const [gameState, setGameState] = useState<GameStateResponse | null>(null);
  const [loadingStatus, setLoadingStatus] = useState<boolean>(false);
  const [endpointMissing, setEndpointMissing] = useState<boolean>(false);
  const [statusNote, setStatusNote] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [commandInput, setCommandInput] = useState<string>("");
  const [interimText, setInterimText] = useState<string>("");
  const [isListening, setIsListening] = useState<boolean>(false);
  const [isSending, setIsSending] = useState<boolean>(false);
  const [acceptYoloSuggestions, setAcceptYoloSuggestions] = useState<boolean>(false);
  const [lastCommandResult, setLastCommandResult] = useState<GameCommandResponse | null>(null);

  // Optional 1-second armed countdown with explicit Cancel button
  const [armedCountdownMs, setArmedCountdownMs] = useState<number | null>(null);
  const armedTimerRef = useRef<number | null>(null);
  const wsRef = useRef<WebSocket | null>(null);
  const speechRef = useRef<WebSpeechSession | null>(null);

  const clearArmedTimer = useCallback(() => {
    if (armedTimerRef.current !== null) {
      window.clearInterval(armedTimerRef.current);
      armedTimerRef.current = null;
    }
    setArmedCountdownMs(null);
  }, []);

  const fetchGameStatus = useCallback(async () => {
    if (backendStatus !== "connected") return;
    setLoadingStatus(true);
    const apiBase = import.meta.env.VITE_API_BASE_URL ?? "";
    try {
      const res = await fetch(`${apiBase}/api/game/status`);
      const body = (await res.json().catch(() => null)) as
        | (GameStateResponse & { detail?: string })
        | null;
      if (!res.ok) {
        if (res.status === 404) {
          setEndpointMissing(true);
        }
        setStatusNote(formatGameApiError("/api/game/status", res.status, body?.detail));
        setGameState(null);
        return;
      }
      setEndpointMissing(false);
      setStatusNote(null);
      if (body) setGameState(body);
    } catch {
      setStatusNote("Unable to reach /api/game/status.");
    } finally {
      setLoadingStatus(false);
    }
  }, [backendStatus]);

  useEffect(() => {
    void fetchGameStatus();
  }, [fetchGameStatus]);

  useEffect(() => {
    return () => {
      clearArmedTimer();
      speechRef.current?.abort();
      wsRef.current?.close();
    };
  }, [clearArmedTimer]);

  // Live /ws/game stream when running, with safe polling fallback if WebSocket unavailable
  useEffect(() => {
    if (backendStatus !== "connected" || !gameState?.running) {
      wsRef.current?.close();
      wsRef.current = null;
      return;
    }

    let cancelled = false;
    let pollTimer: number | null = null;
    const apiBase = import.meta.env.VITE_API_BASE_URL ?? "";

    const startPolling = () => {
      if (pollTimer !== null || cancelled) return;
      pollTimer = window.setInterval(async () => {
        try {
          const res = await fetch(`${apiBase}/api/game/state`);
          if (res.ok) {
            const payload = (await res.json()) as GameStateResponse;
            if (!cancelled) setGameState(payload);
          }
        } catch {
          // Ignore transient poll errors; next tick retries.
        }
      }, 450);
    };

    if (typeof WebSocket === "function") {
      try {
        const wsProto = window.location.protocol === "https:" ? "wss:" : "ws:";
        const wsUrl = `${wsProto}//${window.location.host}/ws/game`;
        const ws = new WebSocket(wsUrl);
        wsRef.current = ws;

        ws.onmessage = (evt) => {
          if (cancelled) return;
          try {
            const parsed = JSON.parse(String(evt.data)) as GameStateResponse;
            setGameState(parsed);
          } catch {
            // Ignore malformed socket frames.
          }
        };
        ws.onerror = () => {
          if (!cancelled) startPolling();
        };
      } catch {
        startPolling();
      }
    } else {
      startPolling();
    }

    return () => {
      cancelled = true;
      if (pollTimer !== null) window.clearInterval(pollTimer);
      wsRef.current?.close();
      wsRef.current = null;
    };
  }, [backendStatus, gameState?.running]);

  const handleStartBrowser = async () => {
    setErrorMsg(null);
    setLoadingStatus(true);
    const apiBase = import.meta.env.VITE_API_BASE_URL ?? "";
    try {
      const res = await fetch(`${apiBase}/api/game/start`, { method: "POST" });
      const body = (await res.json().catch(() => null)) as
        | (GameStateResponse & { detail?: string })
        | null;
      if (!res.ok) {
        if (res.status === 404) setEndpointMissing(true);
        throw new Error(formatGameApiError("/api/game/start", res.status, body?.detail));
      }
      setEndpointMissing(false);
      setStatusNote(null);
      if (body) setGameState(body);
      onLogEvent("Live Game browser started for webroyale.dev (control defaults OFF).");
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Failed to start Live Game browser.");
    } finally {
      setLoadingStatus(false);
    }
  };

  const handleStopBrowser = async () => {
    clearArmedTimer();
    setErrorMsg(null);
    const apiBase = import.meta.env.VITE_API_BASE_URL ?? "";
    try {
      const res = await fetch(`${apiBase}/api/game/stop`, { method: "POST" });
      const body = (await res.json().catch(() => null)) as GameStateResponse | null;
      if (res.ok && body) setGameState(body);
      onLogEvent("Live Game browser stopped and control disabled.");
    } catch {
      setErrorMsg("Failed to stop Live Game browser cleanly.");
    }
  };

  const handleToggleControl = async () => {
    setErrorMsg(null);
    const apiBase = import.meta.env.VITE_API_BASE_URL ?? "";
    const nextEnabled = !(gameState?.control_enabled ?? false);
    try {
      const res = await fetch(`${apiBase}/api/game/control`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ enabled: nextEnabled }),
      });
      const body = (await res.json().catch(() => null)) as
        | (GameStateResponse & { detail?: string })
        | null;
      if (!res.ok) {
        throw new Error(formatGameApiError("/api/game/control", res.status, body?.detail));
      }
      if (body) setGameState(body);
      onLogEvent(`Live Game control toggled to ${body?.control_enabled ? "ON" : "OFF"}.`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Failed to toggle control.");
    }
  };

  const handleKillSwitch = async () => {
    clearArmedTimer();
    speechRef.current?.abort();
    setIsListening(false);
    setInterimText("");
    setErrorMsg(null);
    const apiBase = import.meta.env.VITE_API_BASE_URL ?? "";
    try {
      const res = await fetch(`${apiBase}/api/game/kill`, { method: "POST" });
      const body = (await res.json().catch(() => null)) as GameStateResponse | null;
      if (res.ok && body) setGameState(body);
      onLogEvent("KILL SWITCH activated: Live Game control forced OFF immediately.");
    } catch {
      setErrorMsg("Kill switch request failed — stop backend manually if needed.");
    }
  };

  const sendLiveCommand = async (transcriptText: string, confirmed: boolean) => {
    const cleaned = transcriptText.trim();
    if (!cleaned || isSending) return;
    setIsSending(true);
    setErrorMsg(null);
    const apiBase = import.meta.env.VITE_API_BASE_URL ?? "";
    try {
      const res = await fetch(`${apiBase}/api/game/command`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          transcript: cleaned,
          is_final: true,
          confirmed,
          accept_yolo_suggestions: acceptYoloSuggestions,
        }),
      });
      const body = (await res.json().catch(() => null)) as
        | (GameCommandResponse & { detail?: string })
        | null;
      if (!res.ok) {
        if (res.status === 404) setEndpointMissing(true);
        throw new Error(formatGameApiError("/api/game/command", res.status, body?.detail));
      }
      if (body) {
        setLastCommandResult(body);
        onLogEvent(`Live Game command [${body.status}]: ${body.message}`);
        if (body.executed) {
          void fetchGameStatus();
        }
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Live Game command failed.");
    } finally {
      setIsSending(false);
    }
  };

  const startArmedCountdown = (transcriptText: string) => {
    clearArmedTimer();
    const started = performance.now();
    setArmedCountdownMs(1000);
    armedTimerRef.current = window.setInterval(() => {
      const remaining = Math.max(0, Math.round(1000 - (performance.now() - started)));
      setArmedCountdownMs(remaining);
      if (remaining <= 0) {
        clearArmedTimer();
        void sendLiveCommand(transcriptText, true);
      }
    }, 100);
  };

  const handleToggleVoice = () => {
    if (isSending) return;
    if (isListening && speechRef.current) {
      speechRef.current.stop();
      return;
    }
    const ws = new WebSpeechSession();
    speechRef.current = ws;
    setIsListening(true);
    setInterimText("");
    setErrorMsg(null);

    ws.start({
      lang: speechLocale,
      mode: speechMode,
      onInterim: (text) => setInterimText(text), // Interim never hits /api/game/command
      onComplete: (outcome) => {
        speechRef.current = null;
        setIsListening(false);
        setInterimText("");
        if (outcome.transcript.trim()) {
          setCommandInput(outcome.transcript.trim());
          void sendLiveCommand(outcome.transcript.trim(), false);
        }
      },
      onError: (_code, msg) => {
        speechRef.current = null;
        setIsListening(false);
        setInterimText("");
        setErrorMsg(msg);
      },
    });
  };

  // Determine exact distinct UI status
  let statusKind: LiveStatusKind;
  let statusText: string;
  let statusClass: string;

  if (backendStatus === "disconnected") {
    statusKind = "unreachable";
    statusText = "Backend Unreachable";
    statusClass = "is-state-unreachable";
  } else if (endpointMissing) {
    statusKind = "missing";
    statusText = "Endpoint Missing (404)";
    statusClass = "is-state-missing";
  } else if (loadingStatus || (backendStatus === "checking" && !gameState)) {
    statusKind = "loading";
    statusText = "Loading Live Game...";
    statusClass = "is-state-loading";
  } else if (gameState?.running) {
    if (gameState.detections.length === 0) {
      statusKind = "zero_detections";
      statusText = "Live Stream · Zero Detections";
      statusClass = "is-state-empty";
    } else {
      statusKind = "detections";
      statusText = `Live Stream · ${gameState.detections.length} Detection(s)`;
      statusClass = "is-state-ready";
    }
  } else {
    statusKind = "stopped";
    statusText = "Browser Stopped (Idle)";
    statusClass = "is-state-loading";
  }

  const controlOn = Boolean(gameState?.control_enabled);
  const frameSrc = gameState?.frame_b64 ? `data:image/png;base64,${gameState.frame_b64}` : null;

  return (
    <section
      className="vx-live-game-card"
      aria-labelledby="vx-live-game-heading"
      data-live-status={statusKind}
    >
      <div className="vx-bench-header">
        <div>
          <span className="vx-step-tag">Live Browser Integration · Training Camp Only</span>
          <h3 id="vx-live-game-heading" className="vx-stage-title">
            Live Game View (webroyale.dev)
          </h3>
          <p className="vx-bench-subtitle">
            Playwright stream with YOLO overlay, configured deck slots, and approximate elixir gate. Mock Arena remains a dry-run simulator.
          </p>
        </div>

        <div className="vx-live-safety-pills">
          <span className={`vx-eng-pill ${statusClass}`} role="status" aria-live="polite">
            {statusText}
          </span>
          <span
            className={`vx-eng-pill ${controlOn ? "is-state-ready" : "is-state-missing"}`}
            role="status"
          >
            Real Control: {controlOn ? "ON" : "OFF"}
          </span>
        </div>
      </div>

      <div className="vx-live-controls-row">
        {!gameState?.running ? (
          <button
            type="button"
            className="vx-confirm-btn"
            onClick={() => void handleStartBrowser()}
            disabled={loadingStatus || backendStatus !== "connected"}
          >
            Start Live Browser
          </button>
        ) : (
          <button
            type="button"
            className="vx-reset-btn"
            onClick={() => void handleStopBrowser()}
            disabled={loadingStatus}
          >
            Stop Browser
          </button>
        )}

        <button
          type="button"
          className="vx-reset-btn"
          onClick={() => void handleToggleControl()}
          disabled={backendStatus !== "connected"}
        >
          {controlOn ? "Turn Control OFF" : "Enable Real Control"}
        </button>

        <button
          type="button"
          className="vx-kill-btn"
          onClick={() => void handleKillSwitch()}
          disabled={backendStatus !== "connected"}
        >
          KILL SWITCH
        </button>

        <span className="vx-val-reason">
          {gameState?.calibrated
            ? "Coords: Calibrated"
            : "Coords: Uncalibrated (run scripts/calibrate_coords.py)"}
        </span>
      </div>

      {statusNote && !errorMsg && (
        <div className="vx-info-banner" role="status">
          <div>{statusNote}</div>
        </div>
      )}

      {errorMsg && (
        <div className="vx-error-banner" role="alert">
          <div>{errorMsg}</div>
        </div>
      )}

      <div className="vx-live-game-grid">
        <div className="vx-vision-preview-card">
          <div className="vx-section-header">
            <h4 className="vx-section-title">Live Frame Stream &amp; YOLO Overlay</h4>
            <span className="vx-diagnostics-meta">
              {gameState?.elixir_approximate !== null && gameState?.elixir_approximate !== undefined
                ? `Elixir ~${gameState.elixir_approximate.toFixed(1)} / 10 (approximate)`
                : "Elixir: Not calibrated"}
            </span>
          </div>

          {frameSrc && gameState?.image_width && gameState?.image_height ? (
            <div className="vx-vision-preview-stage">
              <img
                src={frameSrc}
                alt="Live webroyale.dev browser stream"
                className="vx-vision-preview-img"
              />
              {gameState.detections.length > 0 && (
                <svg
                  className="vx-vision-svg-overlay"
                  viewBox={`0 0 ${gameState.image_width} ${gameState.image_height}`}
                  preserveAspectRatio="xMidYMid meet"
                  role="img"
                  aria-label={`${gameState.detections.length} live game detections`}
                >
                  {gameState.detections.map((det, idx) => {
                    const w = Math.max(1, det.bbox.x2 - det.bbox.x1);
                    const h = Math.max(1, det.bbox.y2 - det.bbox.y1);
                    const isUncertain = det.confidence < 0.45;
                    return (
                      <g key={`${det.class_id}-${idx}`}>
                        <rect
                          x={det.bbox.x1}
                          y={det.bbox.y1}
                          width={w}
                          height={h}
                          fill={isUncertain ? "rgba(245, 158, 11, 0.14)" : "rgba(59, 130, 246, 0.16)"}
                          stroke={isUncertain ? "#f59e0b" : "#3b82f6"}
                          strokeWidth={2}
                          strokeDasharray={isUncertain ? "6 4" : undefined}
                        />
                        <text
                          x={det.bbox.x1 + 4}
                          y={det.bbox.y1 > 20 ? det.bbox.y1 - 6 : det.bbox.y1 + 16}
                          fill="#ffffff"
                          fontSize={13}
                          fontWeight="700"
                          paintOrder="stroke"
                          stroke="#050608"
                          strokeWidth={3}
                        >
                          {det.class_name} ({Math.round(det.confidence * 100)}%
                          {isUncertain ? " · uncertain" : ""})
                        </text>
                      </g>
                    );
                  })}
                </svg>
              )}
            </div>
          ) : (
            <div className="vx-vision-empty-box">
              <p className="vx-val-reason">
                {gameState?.message || "Start Live Browser to stream webroyale.dev Training Camp frames."}
              </p>
            </div>
          )}
        </div>

        <div className="vx-vision-results-card">
          <div className="vx-section-header">
            <h4 className="vx-section-title">Command Dispatch &amp; Deck Slots</h4>
            <span className="vx-diagnostics-meta">
              {gameState?.total_ms !== null && gameState?.total_ms !== undefined
                ? `Frame ${gameState.total_ms.toFixed(1)} ms`
                : "Latency: Idle"}
            </span>
          </div>

          <div className="vx-fusion-command-bar">
            <div className="vx-vision-field vx-fusion-input-grow">
              <label className="vx-field-label" htmlFor="vx-live-game-cmd">
                Finalized Command for Live Game
              </label>
              <input
                id="vx-live-game-cmd"
                type="text"
                className="vx-text-input"
                value={commandInput}
                onChange={(e) => setCommandInput(e.target.value)}
                placeholder='e.g. "Play Giant at left bridge"'
                disabled={isSending || isListening}
                maxLength={500}
              />
              {isListening && interimText && (
                <span className="vx-val-reason">Interim (not parsed): &ldquo;{interimText}&rdquo;</span>
              )}
            </div>
            <div className="vx-fusion-action-btns">
              {webSpeechSupported && (
                <button
                  type="button"
                  className="vx-reset-btn"
                  onClick={handleToggleVoice}
                  disabled={isSending}
                >
                  {isListening ? "Stop Speaking" : `Speak (${speechLocale})`}
                </button>
              )}
              <button
                type="button"
                className="vx-confirm-btn"
                onClick={() => void sendLiveCommand(commandInput, false)}
                disabled={isSending || isListening || !commandInput.trim()}
              >
                Preview Action
              </button>
            </div>
          </div>

          <label className="vx-toggle" style={{ marginTop: 8 }}>
            <input
              type="checkbox"
              checked={acceptYoloSuggestions}
              onChange={(e) => setAcceptYoloSuggestions(e.target.checked)}
            />
            <span>Use YOLO ≥ 45% hand-slot suggestions (otherwise config/deck.json)</span>
          </label>

          {gameState && gameState.hand_slots.length > 0 && (
            <ul className="vx-vision-detections-list" aria-label="Configured deck hand slots">
              {gameState.hand_slots.map((slot) => (
                <li key={slot.slot} className="vx-vision-det-item">
                  <span>
                    <strong>{slot.slot}</strong>: {slot.configured_card}
                  </span>
                  {slot.suggested_card && slot.suggestion_confidence !== null && (
                    <span className="vx-eng-pill is-state-empty">
                      YOLO suggests: {slot.suggested_card} ({Math.round(slot.suggestion_confidence * 100)}%)
                    </span>
                  )}
                </li>
              ))}
            </ul>
          )}

          {lastCommandResult && (
            <div className="vx-feedback-line" aria-label="Live game command summary">
              <p className="vx-val-suggested">{lastCommandResult.message}</p>
              <div className="vx-live-metrics">
                <div className="vx-metric-cell">
                  <span className="vx-field-label">Transcript</span>
                  <strong>{lastCommandResult.original_transcript}</strong>
                </div>
                <div className="vx-metric-cell">
                  <span className="vx-field-label">Parsed Action</span>
                  <strong>
                    {lastCommandResult.parsed_action ?? "None"}
                    {lastCommandResult.card ? ` • ${lastCommandResult.card}` : ""}
                  </strong>
                </div>
                <div className="vx-metric-cell">
                  <span className="vx-field-label">Slot / Target</span>
                  <strong>
                    {lastCommandResult.slot_used ?? "None"} → {lastCommandResult.target_region ?? "None"}
                  </strong>
                </div>
                <div className="vx-metric-cell">
                  <span className="vx-field-label">Measured Latency</span>
                  <strong>{lastCommandResult.total_ms.toFixed(1)} ms</strong>
                </div>
              </div>

              {lastCommandResult.confirmation_required && lastCommandResult.slot_used && (
                <div className="vx-recovery-actions" style={{ marginTop: 8 }}>
                  <button
                    type="button"
                    className="vx-confirm-btn"
                    onClick={() => void sendLiveCommand(lastCommandResult.original_transcript, true)}
                    disabled={isSending || !controlOn}
                  >
                    Confirm &amp; Execute Clicks
                  </button>
                  {armedCountdownMs === null ? (
                    <button
                      type="button"
                      className="vx-reset-btn"
                      onClick={() => startArmedCountdown(lastCommandResult.original_transcript)}
                      disabled={isSending || !controlOn}
                    >
                      Arm 1s Execute
                    </button>
                  ) : (
                    <button
                      type="button"
                      className="vx-kill-btn"
                      onClick={clearArmedTimer}
                    >
                      Cancel ({(armedCountdownMs / 1000).toFixed(1)}s)
                    </button>
                  )}
                </div>
              )}
            </div>
          )}

          {gameState && gameState.click_log.length > 0 && (
            <div className="vx-multi-actions" aria-label="Live click audit log">
              <span className="vx-field-label">Click Audit Log ({gameState.click_log.length})</span>
              <ul className="vx-vision-detections-list">
                {gameState.click_log.slice(0, 6).map((c, idx) => (
                  <li key={`${c.timestamp_utc}-${idx}`} className="vx-vision-det-item">
                    <span>
                      <strong>{c.region}</strong> @ ({c.x}, {c.y}) {c.card ? `• ${c.card}` : ""}
                    </span>
                    <span className="vx-val-reason">{c.timestamp_utc.slice(11, 19)} UTC</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
