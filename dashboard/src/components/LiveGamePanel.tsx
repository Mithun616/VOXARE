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

export interface PixelBox {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

export interface ScaledRect {
  left: number;
  top: number;
  width: number;
  height: number;
}

/**
 * Compute pixel-accurate overlay coordinates inside an `object-fit: contain` stage box,
 * accounting for natural vs displayed dimensions and centered letterbox offsets.
 */
export function scaleBoxToDisplayed(
  box: PixelBox,
  naturalWidth: number,
  naturalHeight: number,
  displayedWidth: number,
  displayedHeight: number
): ScaledRect {
  if (naturalWidth <= 0 || naturalHeight <= 0 || displayedWidth <= 0 || displayedHeight <= 0) {
    return { left: 0, top: 0, width: 0, height: 0 };
  }
  const scale = Math.min(displayedWidth / naturalWidth, displayedHeight / naturalHeight);
  const renderedW = naturalWidth * scale;
  const renderedH = naturalHeight * scale;
  const offsetX = (displayedWidth - renderedW) / 2;
  const offsetY = (displayedHeight - renderedH) / 2;

  return {
    left: Math.round(offsetX + box.x1 * scale),
    top: Math.round(offsetY + box.y1 * scale),
    width: Math.max(2, Math.round((box.x2 - box.x1) * scale)),
    height: Math.max(2, Math.round((box.y2 - box.y1) * scale)),
  };
}

type StreamState = "idle" | "connecting" | "live" | "disconnected";

type LiveStatusKind =
  | "loading"
  | "unreachable"
  | "missing"
  | "stopped"
  | "stream_connecting"
  | "stream_disconnected"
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
  const [restReachable, setRestReachable] = useState<boolean | null>(null);
  const [loadingStatus, setLoadingStatus] = useState<boolean>(false);
  const [endpointMissing, setEndpointMissing] = useState<boolean>(false);
  const [streamState, setStreamState] = useState<StreamState>("idle");
  const [reconnectNonce, setReconnectNonce] = useState<number>(0);
  const [fallbackFrameUrl, setFallbackFrameUrl] = useState<string | null>(null);
  const [statusNote, setStatusNote] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Step 3: Explicit confirmation that opponent is the Training Camp bot
  const [confirmedTrainingBot, setConfirmedTrainingBot] = useState<boolean>(false);

  const [commandInput, setCommandInput] = useState<string>("");
  const [interimText, setInterimText] = useState<string>("");
  const [isListening, setIsListening] = useState<boolean>(false);
  const [isSending, setIsSending] = useState<boolean>(false);
  const [acceptYoloSuggestions, setAcceptYoloSuggestions] = useState<boolean>(false);
  const [lastCommandResult, setLastCommandResult] = useState<GameCommandResponse | null>(null);

  // Step 2B: ResizeObserver dimensions & Fullscreen toggle
  const stageContainerRef = useRef<HTMLDivElement | null>(null);
  const stageViewportRef = useRef<HTMLDivElement | null>(null);
  const [stageSize, setStageSize] = useState<{ width: number; height: number }>({
    width: 0,
    height: 0,
  });
  const [isFullscreen, setIsFullscreen] = useState<boolean>(false);

  // Optional 1-second armed countdown with explicit Cancel button
  const [armedCountdownMs, setArmedCountdownMs] = useState<number | null>(null);
  const armedTimerRef = useRef<number | null>(null);
  const wsRef = useRef<WebSocket | null>(null);
  const speechRef = useRef<WebSpeechSession | null>(null);
  const prevFallbackUrlRef = useRef<string | null>(null);

  const clearArmedTimer = useCallback(() => {
    if (armedTimerRef.current !== null) {
      window.clearInterval(armedTimerRef.current);
      armedTimerRef.current = null;
    }
    setArmedCountdownMs(null);
  }, []);

  const revokeFallbackUrl = useCallback(() => {
    if (prevFallbackUrlRef.current && typeof URL.revokeObjectURL === "function") {
      URL.revokeObjectURL(prevFallbackUrlRef.current);
      prevFallbackUrlRef.current = null;
    }
    setFallbackFrameUrl(null);
  }, []);

  const fetchGameStatus = useCallback(async () => {
    setLoadingStatus(true);
    const apiBase = import.meta.env.VITE_API_BASE_URL ?? "";
    try {
      const res = await fetch(`${apiBase}/api/game/status`);
      const body = (await res.json().catch(() => null)) as
        | (GameStateResponse & { detail?: string })
        | null;
      if (!res.ok) {
        setRestReachable(true);
        if (res.status === 404) {
          setEndpointMissing(true);
        }
        setStatusNote(formatGameApiError("/api/game/status", res.status, body?.detail));
        setGameState(null);
        return;
      }
      setRestReachable(true);
      setEndpointMissing(false);
      setStatusNote(null);
      if (body) setGameState(body);
    } catch {
      setRestReachable(false);
      setStatusNote("Unable to reach /api/game/status.");
    } finally {
      setLoadingStatus(false);
    }
  }, []);

  useEffect(() => {
    void fetchGameStatus();
  }, [fetchGameStatus, backendStatus]);

  // Measure displayed stage viewport cleanly so YOLO & hand-slot overlays stay aligned on resize
  useEffect(() => {
    const el = stageViewportRef.current;
    if (!el) return;

    const updateDims = () => {
      const rect = el.getBoundingClientRect();
      setStageSize((prev) =>
        prev.width === Math.round(rect.width) && prev.height === Math.round(rect.height)
          ? prev
          : { width: Math.round(rect.width), height: Math.round(rect.height) }
      );
    };
    updateDims();

    if (typeof ResizeObserver === "function") {
      const ro = new ResizeObserver(updateDims);
      ro.observe(el);
      return () => ro.disconnect();
    }
    window.addEventListener("resize", updateDims);
    return () => window.removeEventListener("resize", updateDims);
  }, [gameState?.running, gameState?.frame_b64, fallbackFrameUrl, isFullscreen]);

  // Keep Fullscreen state synchronized with browser Esc key / Exit
  useEffect(() => {
    const onFsChange = () => {
      setIsFullscreen(Boolean(document.fullscreenElement));
    };
    document.addEventListener("fullscreenchange", onFsChange);
    return () => document.removeEventListener("fullscreenchange", onFsChange);
  }, []);

  useEffect(() => {
    return () => {
      clearArmedTimer();
      revokeFallbackUrl();
      speechRef.current?.abort();
      wsRef.current?.close();
    };
  }, [clearArmedTimer, revokeFallbackUrl]);

  // Live /ws/game stream when running, falling back to ~500ms GET /api/game/frame polling if WS fails
  useEffect(() => {
    if (!gameState?.running || restReachable === false) {
      wsRef.current?.close();
      wsRef.current = null;
      setStreamState("idle");
      revokeFallbackUrl();
      return;
    }

    let cancelled = false;
    let pollTimer: number | null = null;
    const apiBase = import.meta.env.VITE_API_BASE_URL ?? "";

    const startPolling = () => {
      if (pollTimer !== null || cancelled) return;
      setStreamState("disconnected");
      pollTimer = window.setInterval(async () => {
        try {
          const frameRes = await fetch(`${apiBase}/api/game/frame`);
          if (frameRes.ok) {
            const ctype = frameRes.headers.get("Content-Type") ?? "";
            if (ctype.includes("image/png") && typeof URL.createObjectURL === "function") {
              const blob = await frameRes.blob();
              if (!cancelled) {
                const nextUrl = URL.createObjectURL(blob);
                if (prevFallbackUrlRef.current && typeof URL.revokeObjectURL === "function") {
                  URL.revokeObjectURL(prevFallbackUrlRef.current);
                }
                prevFallbackUrlRef.current = nextUrl;
                setFallbackFrameUrl(nextUrl);
              }
            }
          }
          const stateRes = await fetch(`${apiBase}/api/game/state`);
          if (stateRes.ok) {
            const payload = (await stateRes.json()) as GameStateResponse;
            if (!cancelled) {
              setRestReachable(true);
              setGameState(payload);
            }
          }
        } catch {
          // Keep polling quietly; next tick retries.
        }
      }, 500);
    };

    if (typeof WebSocket === "function") {
      try {
        setStreamState("connecting");
        const wsProto = window.location.protocol === "https:" ? "wss:" : "ws:";
        const wsUrl = `${wsProto}//${window.location.host}/ws/game`;
        const ws = new WebSocket(wsUrl);
        wsRef.current = ws;

        ws.onopen = () => {
          if (cancelled) return;
          setStreamState("live");
        };
        ws.onmessage = (evt) => {
          if (cancelled) return;
          try {
            const parsed = JSON.parse(String(evt.data)) as GameStateResponse;
            setStreamState("live");
            revokeFallbackUrl();
            setGameState(parsed);
          } catch {
            // Ignore malformed socket frames.
          }
        };
        ws.onerror = () => {
          if (!cancelled) startPolling();
        };
        ws.onclose = () => {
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
  }, [gameState?.running, restReachable, reconnectNonce, revokeFallbackUrl]);

  const handleReconnectStream = () => {
    setReconnectNonce((n) => n + 1);
    void fetchGameStatus();
  };

  const handleToggleFullscreen = async () => {
    const el = stageContainerRef.current;
    if (!el) return;
    try {
      if (isFullscreen || document.fullscreenElement) {
        if (document.fullscreenElement && typeof document.exitFullscreen === "function") {
          await document.exitFullscreen();
        } else {
          setIsFullscreen(false);
        }
      } else if (typeof el.requestFullscreen === "function") {
        await el.requestFullscreen();
      } else {
        setIsFullscreen(true);
      }
    } catch {
      setIsFullscreen((prev) => !prev);
    }
  };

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
      setRestReachable(true);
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
    const nextEnabled = !(gameState?.control_enabled ?? false);
    if (nextEnabled && !confirmedTrainingBot) {
      setErrorMsg(
        "Confirm the opponent is the training bot before enabling real control."
      );
      return;
    }
    const apiBase = import.meta.env.VITE_API_BASE_URL ?? "";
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

  // Distinct, honest state resolution (REST reachability is NEVER masked by WebSocket failure)
  let statusKind: LiveStatusKind;
  let statusText: string;
  let statusClass: string;

  if (restReachable === false || (restReachable === null && backendStatus === "disconnected")) {
    statusKind = "unreachable";
    statusText = "Backend Unreachable";
    statusClass = "is-state-unreachable";
  } else if (endpointMissing) {
    statusKind = "missing";
    statusText = "Endpoint Missing (404)";
    statusClass = "is-state-missing";
  } else if (loadingStatus && !gameState) {
    statusKind = "loading";
    statusText = "Loading Live Game...";
    statusClass = "is-state-loading";
  } else if (!gameState?.running) {
    statusKind = "stopped";
    statusText = "Browser Not Started";
    statusClass = "is-state-loading";
  } else if (streamState === "disconnected") {
    statusKind = "stream_disconnected";
    statusText = "Stream Disconnected (Polling Frame Fallback)";
    statusClass = "is-state-unavailable";
  } else if (streamState === "connecting" && !gameState.frame_b64 && !fallbackFrameUrl) {
    statusKind = "stream_connecting";
    statusText = "Stream Connecting...";
    statusClass = "is-state-loading";
  } else if (gameState.detections.length === 0) {
    statusKind = "zero_detections";
    statusText = "Stream Live · Zero Detections";
    statusClass = "is-state-empty";
  } else {
    statusKind = "detections";
    statusText = `Stream Live · ${gameState.detections.length} Detection(s)`;
    statusClass = "is-state-ready";
  }

  const controlOn = Boolean(gameState?.control_enabled);
  const frameSrc =
    fallbackFrameUrl ??
    (gameState?.frame_b64 ? `data:image/png;base64,${gameState.frame_b64}` : null);
  const natW = gameState?.image_width ?? 1280;
  const natH = gameState?.image_height ?? 800;
  const dispW = stageSize.width || natW;
  const dispH = stageSize.height || natH;

  return (
    <section
      className="vx-live-primary-shell"
      aria-labelledby="vx-live-game-heading"
      data-live-status={statusKind}
    >
      <div className="vx-live-workspace-grid">
        {/* ~68% Left Primary Live Frame + Overlay + Fullscreen */}
        <div
          ref={stageContainerRef}
          className={`vx-live-frame-column ${isFullscreen ? "is-fullscreen" : ""}`}
        >
          <div className="vx-live-frame-topbar">
            <div className="vx-live-title-wrap">
              <span className="vx-step-tag">Live Browser · Training Camp Only</span>
              <h2 id="vx-live-game-heading" className="vx-stage-title">
                Live Game View (webroyale.dev)
              </h2>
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
              {streamState === "disconnected" && gameState?.running && (
                <button
                  type="button"
                  className="vx-inline-action-btn"
                  onClick={handleReconnectStream}
                >
                  Reconnect
                </button>
              )}
              <button
                type="button"
                className="vx-reset-btn"
                onClick={() => void handleToggleFullscreen()}
              >
                {isFullscreen ? "Exit Fullscreen" : "Fullscreen"}
              </button>
              {isFullscreen && (
                <button
                  type="button"
                  className="vx-kill-btn"
                  onClick={() => void handleKillSwitch()}
                >
                  KILL SWITCH
                </button>
              )}
            </div>
          </div>

          <div
            ref={stageViewportRef}
            className="vx-live-stage-viewport"
            aria-label="Live game frame viewport"
          >
            {frameSrc ? (
              <>
                <img
                  src={frameSrc}
                  alt="Live webroyale.dev browser stream"
                  className="vx-live-stage-img"
                />
                {/* Scaled YOLO + Hand-Slot Overlays */}
                <div className="vx-live-overlay-layer" aria-hidden="true">
                  {gameState?.detections.map((det, idx) => {
                    const rect = scaleBoxToDisplayed(det.bbox, natW, natH, dispW, dispH);
                    const isUncertain = det.confidence < 0.45;
                    return (
                      <div
                        key={`det-${det.class_id}-${idx}`}
                        className={`vx-scaled-box ${isUncertain ? "is-uncertain" : "is-det"}`}
                        style={{
                          left: `${rect.left}px`,
                          top: `${rect.top}px`,
                          width: `${rect.width}px`,
                          height: `${rect.height}px`,
                        }}
                      >
                        <span className="vx-scaled-box-label">
                          {det.class_name} ({Math.round(det.confidence * 100)}%
                          {isUncertain ? " · uncertain" : ""})
                        </span>
                      </div>
                    );
                  })}

                  {gameState?.region_boxes &&
                    Object.entries(gameState.region_boxes)
                      .filter(([name]) => name.startsWith("slot_"))
                      .map(([slotName, reg]) => {
                        const rect = scaleBoxToDisplayed(
                          {
                            x1: reg.x,
                            y1: reg.y,
                            x2: reg.x + reg.width,
                            y2: reg.y + reg.height,
                          },
                          natW,
                          natH,
                          dispW,
                          dispH
                        );
                        const slotMeta = gameState.hand_slots.find((s) => s.slot === slotName);
                        return (
                          <div
                            key={slotName}
                            className="vx-scaled-box is-slot"
                            style={{
                              left: `${rect.left}px`,
                              top: `${rect.top}px`,
                              width: `${rect.width}px`,
                              height: `${rect.height}px`,
                            }}
                          >
                            <span className="vx-scaled-box-label">
                              {slotName}: {slotMeta?.active_card || ""}
                            </span>
                          </div>
                        );
                      })}
                </div>
              </>
            ) : (
              <div className="vx-vision-empty-box">
                <p className="vx-val-reason">
                  {gameState?.message || "Click Start Live Browser to open webroyale.dev."}
                </p>
              </div>
            )}

            {/* Fullscreen transcript + status HUD */}
            {isFullscreen && (
              <div className="vx-fullscreen-hud" role="status" aria-live="polite">
                <span>
                  Transcript:{" "}
                  {interimText
                    ? `Interim (not parsed): "${interimText}"`
                    : commandInput || lastCommandResult?.original_transcript || "Waiting for command"}
                </span>
                {lastCommandResult && (
                  <span>
                    {" · "}
                    {lastCommandResult.parsed_action ?? "none"} ({lastCommandResult.slot_used ?? "--"} →{" "}
                    {lastCommandResult.target_region ?? "--"})
                  </span>
                )}
              </div>
            )}
          </div>
        </div>

        {/* ~30% Narrow Control Column */}
        <aside className="vx-live-controls-column" aria-label="Live game safety and controls">
          <div className="vx-live-controls-row">
            {!gameState?.running ? (
              <button
                type="button"
                className="vx-confirm-btn"
                onClick={() => void handleStartBrowser()}
                disabled={loadingStatus || restReachable === false}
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
              className="vx-kill-btn"
              onClick={() => void handleKillSwitch()}
              disabled={restReachable === false}
            >
              KILL SWITCH
            </button>
          </div>

          {/* Step 3: Explicit opponent safety warning & checkbox */}
          <div className="vx-opponent-warning-box" role="note">
            <p className="vx-val-reason" style={{ color: "#fde68a", margin: 0 }}>
              WebRoyale matches real players first; a training bot appears only after about a minute. Enable control only against the training bot / Training Camp.
            </p>
            <label className="vx-toggle" style={{ marginTop: 6 }}>
              <input
                type="checkbox"
                checked={confirmedTrainingBot}
                onChange={(e) => setConfirmedTrainingBot(e.target.checked)}
              />
              <span>I confirm the opponent is the training bot</span>
            </label>
            <button
              type="button"
              className="vx-reset-btn"
              style={{ marginTop: 6, width: "100%" }}
              onClick={() => void handleToggleControl()}
              disabled={restReachable === false || (!controlOn && !confirmedTrainingBot)}
            >
              {controlOn ? "Turn Control OFF" : "Enable Real Control"}
            </button>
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

          <div className="vx-live-metrics">
            <div className="vx-metric-cell">
              <span className="vx-field-label">Calibration</span>
              <strong>{gameState?.calibrated ? "Calibrated" : "Uncalibrated"}</strong>
            </div>
            <div className="vx-metric-cell">
              <span className="vx-field-label">Elixir (Approx.)</span>
              <strong>
                {gameState?.elixir_approximate !== null && gameState?.elixir_approximate !== undefined
                  ? `~${gameState.elixir_approximate.toFixed(1)} / 10 (approximate)`
                  : "Not calibrated"}
              </strong>
            </div>
          </div>

          <div className="vx-vision-field">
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

          <label className="vx-toggle">
            <input
              type="checkbox"
              checked={acceptYoloSuggestions}
              onChange={(e) => setAcceptYoloSuggestions(e.target.checked)}
            />
            <span>Use YOLO ≥ 45% hand suggestions (else config/deck.json)</span>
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
                    <button type="button" className="vx-kill-btn" onClick={clearArmedTimer}>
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
        </aside>
      </div>
    </section>
  );
}
