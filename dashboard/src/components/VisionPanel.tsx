import { useEffect, useRef, useState } from "react";

interface DemoPreset {
  id: string;
  label: string;
  samplePath: string;
  command: string;
}

const DEMO_PRESETS: readonly DemoPreset[] = [
  {
    id: "demo-a",
    label: "Demo A: Locate Mortar (Sample 02)",
    samplePath: "/samples/game_screen_02.png",
    command: "Where is Mortar?",
  },
  {
    id: "demo-b",
    label: "Demo B: Absent Card (Sample 02)",
    samplePath: "/samples/game_screen_02.png",
    command: "Where is Hog Rider?",
  },
  {
    id: "demo-c",
    label: "Demo C: Ambiguous Goblin (Sample 02)",
    samplePath: "/samples/game_screen_02.png",
    command: "Play goblin at left bridge",
  },
  {
    id: "demo-d",
    label: "Demo D: Play Giant (Sample 02)",
    samplePath: "/samples/game_screen_02.png",
    command: "Play Giant at left bridge",
  },
  {
    id: "demo-e",
    label: "Demo E: Empty Frame (Sample 01)",
    samplePath: "/samples/game_screen_01.png",
    command: "Where is Mortar?",
  },
];
import type {
  BackendStatus,
  CardDetectionResponse,
  ExecutionMode,
  ExecutionOutcome,
  FusionAnalysisResponse,
  SampleScenario,
  SpeechLocaleChoice,
  SpeechRecognitionMode,
  YoloModelStatusResponse,
} from "../types/dashboard";
import { WebSpeechSession } from "../utils/webSpeechRecognizer";
import { LiveGamePanel } from "./LiveGamePanel";

/** Format an HTTP error from Vision/Fusion endpoints with actionable 404 guidance. */
export function formatVisionHttpError(
  endpoint: string,
  status: number,
  payloadMessage?: string | null
): string {
  if (status === 404) {
    return `HTTP 404 — ${endpoint} route is missing on this backend. Start the current project backend from .venv on port 8001.`;
  }
  const detail = payloadMessage?.trim();
  return detail ? `HTTP ${status} — ${detail}` : `HTTP ${status} — ${endpoint} request failed.`;
}

interface VisionPanelProps {
  backendStatus: BackendStatus;
  visionStatus: YoloModelStatusResponse | null;
  scenarios: SampleScenario[];
  executionMode: ExecutionMode;
  recognizedText: string;
  asrConfidence: number | null;
  webSpeechSupported: boolean;
  speechLocale: SpeechLocaleChoice;
  speechMode: SpeechRecognitionMode;
  onExecuteMockCommand: (
    transcript: string,
    confidence: number | null,
    confirmProposed: boolean
  ) => Promise<ExecutionOutcome | null>;
  onLogEvent: (message: string) => void;
}

export function VisionPanel({
  backendStatus,
  visionStatus,
  scenarios,
  executionMode,
  recognizedText,
  asrConfidence,
  webSpeechSupported,
  speechLocale,
  speechMode,
  onExecuteMockCommand,
  onLogEvent,
}: VisionPanelProps) {
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [selectedSamplePath, setSelectedSamplePath] = useState<string>("");
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [confThreshold, setConfThreshold] = useState<number>(0.25);
  const [isDetecting, setIsDetecting] = useState<boolean>(false);
  const [result, setResult] = useState<CardDetectionResponse | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Phase 7: Voice + Vision Context Fusion state
  const [fusionTranscript, setFusionTranscript] = useState<string>("");
  const [fusionSpeechConf, setFusionSpeechConf] = useState<number | null>(null);
  const [fusionListening, setFusionListening] = useState<boolean>(false);
  const [fusionInterim, setFusionInterim] = useState<string>("");
  const [fusionResult, setFusionResult] = useState<FusionAnalysisResponse | null>(null);
  const [fusionConfirmed, setFusionConfirmed] = useState<boolean>(false);
  const [fusionAnnouncement, setFusionAnnouncement] = useState<string | null>(null);
  const [mockOutcomeNote, setMockOutcomeNote] = useState<string | null>(null);
  const fusionSpeechRef = useRef<WebSpeechSession | null>(null);
  const transcriptInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    return () => {
      if (
        previewUrl &&
        previewUrl.startsWith("blob:") &&
        typeof URL.revokeObjectURL === "function"
      ) {
        URL.revokeObjectURL(previewUrl);
      }
    };
  }, [previewUrl]);

  useEffect(() => {
    return () => {
      fusionSpeechRef.current?.abort();
    };
  }, []);

  const cleanupOldBlobUrl = () => {
    if (previewUrl && previewUrl.startsWith("blob:") && typeof URL.revokeObjectURL === "function") {
      URL.revokeObjectURL(previewUrl);
    }
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0] ?? null;
    if (!file) return;
    cleanupOldBlobUrl();
    setSelectedFile(file);
    setSelectedSamplePath("");
    const nextUrl = typeof URL.createObjectURL === "function" ? URL.createObjectURL(file) : "";
    setPreviewUrl(nextUrl);
    setResult(null);
    setFusionResult(null);
    setFusionConfirmed(false);
    setMockOutcomeNote(null);
    setErrorMsg(null);
  };

  const handleSelectSample = (path: string) => {
    if (!path) return;
    cleanupOldBlobUrl();
    setSelectedFile(null);
    setSelectedSamplePath(path);
    setPreviewUrl(path);
    setResult(null);
    setFusionResult(null);
    setFusionConfirmed(false);
    setMockOutcomeNote(null);
    setErrorMsg(null);
  };

  const handleLoadDemoPreset = (preset: DemoPreset) => {
    if (isDetecting || fusionListening) return;
    handleSelectSample(preset.samplePath);
    setFusionTranscript(preset.command);
    setFusionSpeechConf(null);
    setFusionAnnouncement(
      `Loaded ${preset.label}. Click Run Detection or Analyze Voice + Vision Context to step through manually.`
    );
    onLogEvent(`Demo Mode preloaded: ${preset.label} (no auto-execution).`);
  };

  const resolveImageUpload = async (): Promise<{ blob: Blob; filename: string }> => {
    if (selectedFile) {
      return { blob: selectedFile, filename: selectedFile.name || "screenshot.png" };
    }
    const sampleRes = await fetch(selectedSamplePath);
    if (!sampleRes.ok) {
      throw new Error(`Could not load sample screenshot (HTTP ${sampleRes.status}).`);
    }
    const blob = await sampleRes.blob();
    const filename = selectedSamplePath.split("/").pop() || "sample_screenshot.png";
    return { blob, filename };
  };

  const handleDetect = async () => {
    if (isDetecting) return;
    if (!selectedFile && !selectedSamplePath) {
      setErrorMsg("Upload a screenshot or choose a sample screenshot first.");
      return;
    }

    setIsDetecting(true);
    setErrorMsg(null);

    try {
      const { blob, filename } = await resolveImageUpload();
      const apiBase = import.meta.env.VITE_API_BASE_URL ?? "";
      const formData = new FormData();
      formData.append("file", blob, filename);

      const url = `${apiBase}/api/vision/detect-cards?conf_threshold=${confThreshold.toFixed(2)}`;
      const res = await fetch(url, { method: "POST", body: formData });
      const payload = (await res.json().catch(() => null)) as
        | (CardDetectionResponse & { detail?: string })
        | null;

      if (!res.ok) {
        throw new Error(
          formatVisionHttpError(
            "/api/vision/detect-cards",
            res.status,
            payload?.message || payload?.detail
          )
        );
      }
      if (!payload) {
        throw new Error("Empty response from /api/vision/detect-cards.");
      }

      setResult(payload);
      onLogEvent(
        `YOLO11s detected ${payload.detections.length} object(s) (${payload.inference_ms.toFixed(1)} ms).`
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Vision inference request failed.";
      setErrorMsg(msg);
      setResult(null);
    } finally {
      setIsDetecting(false);
    }
  };

  const handleAnalyzeFusion = async (overrideTranscript?: string, overrideConf?: number | null) => {
    if (isDetecting) return;
    if (!selectedFile && !selectedSamplePath) {
      setErrorMsg("Upload a screenshot or choose a sample screenshot before fusing context.");
      return;
    }
    const finalTranscript = (overrideTranscript ?? fusionTranscript).trim();
    if (!finalTranscript) {
      setErrorMsg("Speak or enter a finalized command before running Voice + Vision fusion.");
      return;
    }

    setIsDetecting(true);
    setErrorMsg(null);
    setFusionConfirmed(false);
    setMockOutcomeNote(null);

    try {
      const { blob, filename } = await resolveImageUpload();
      const apiBase = import.meta.env.VITE_API_BASE_URL ?? "";
      const formData = new FormData();
      formData.append("file", blob, filename);
      formData.append("transcript", finalTranscript.slice(0, 500));
      formData.append("is_final", "true");
      formData.append("execution_mode", executionMode);
      formData.append("conf_threshold", confThreshold.toFixed(2));
      const confToSend = overrideConf !== undefined ? overrideConf : fusionSpeechConf;
      if (confToSend !== null && Number.isFinite(confToSend)) {
        formData.append("asr_confidence", String(confToSend));
      }

      const res = await fetch(`${apiBase}/api/fusion/analyze`, {
        method: "POST",
        body: formData,
      });
      const payload = (await res.json().catch(() => null)) as
        | (FusionAnalysisResponse & { detail?: string; message?: string })
        | null;

      if (!res.ok) {
        throw new Error(
          formatVisionHttpError(
            "/api/fusion/analyze",
            res.status,
            payload?.message || payload?.detail
          )
        );
      }
      if (!payload) {
        throw new Error("Empty response from /api/fusion/analyze.");
      }

      setFusionResult(payload);
      setResult(payload.vision_summary);
      setFusionAnnouncement(
        `Context fusion status: ${payload.context_match_status}. ${payload.validation_explanation}`
      );
      onLogEvent(
        `Context fusion [${payload.context_match_status}] for "${finalTranscript}" (${payload.vision_summary.detections.length} visual detections).`
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Context fusion request failed.";
      setErrorMsg(msg);
      setFusionResult(null);
    } finally {
      setIsDetecting(false);
    }
  };

  const handleToggleFusionSpeak = () => {
    if (isDetecting) return;
    if (fusionListening && fusionSpeechRef.current) {
      fusionSpeechRef.current.stop();
      return;
    }

    const ws = new WebSpeechSession();
    fusionSpeechRef.current = ws;
    setFusionListening(true);
    setFusionInterim("");
    setErrorMsg(null);

    ws.start({
      lang: speechLocale,
      mode: speechMode,
      onInterim: (text) => {
        // Interim speech stays display-only and NEVER triggers /api/fusion/analyze.
        setFusionInterim(text);
      },
      onComplete: (outcome) => {
        fusionSpeechRef.current = null;
        setFusionListening(false);
        setFusionInterim("");
        if (!outcome.transcript) {
          setErrorMsg("No speech recognized. Speak clearly or enter a command below.");
          return;
        }
        setFusionTranscript(outcome.transcript);
        setFusionSpeechConf(outcome.confidence);
        if (selectedFile || selectedSamplePath) {
          void handleAnalyzeFusion(outcome.transcript, outcome.confidence);
        }
      },
      onError: (_code, message) => {
        fusionSpeechRef.current = null;
        setFusionListening(false);
        setFusionInterim("");
        setErrorMsg(message);
      },
    });
  };

  const handleConfirmFusion = async () => {
    if (!fusionResult) return;
    setFusionConfirmed(true);
    if (
      executionMode === "mock_arena" &&
      fusionResult.executable_in_mock_arena &&
      fusionResult.original_transcript
    ) {
      const outcome = await onExecuteMockCommand(
        fusionResult.original_transcript,
        fusionResult.speech_confidence,
        true
      );
      if (outcome) {
        setMockOutcomeNote(outcome.message);
        setFusionAnnouncement(`Confirmed & simulated in Mock Arena: ${outcome.message}`);
      }
      return;
    }
    setMockOutcomeNote("Confirmed read-only visual/advisory interpretation (live game untouched).");
    setFusionAnnouncement("Read-only interpretation confirmed.");
  };

  const handleEditFusion = () => {
    setFusionConfirmed(false);
    setMockOutcomeNote(null);
    setFusionAnnouncement("Edit the finalized command text and run context fusion again.");
    transcriptInputRef.current?.focus();
  };

  const handleRepeatFusion = () => {
    setFusionResult(null);
    setFusionConfirmed(false);
    setMockOutcomeNote(null);
    setFusionTranscript("");
    setFusionSpeechConf(null);
    setFusionAnnouncement("Context fusion cleared. Speak or enter a new finalized command.");
  };

  const handleRejectFusion = () => {
    setFusionResult(null);
    setFusionConfirmed(false);
    setMockOutcomeNote(null);
    setFusionAnnouncement("Suggestion rejected cleanly without executing.");
  };

  let modelBadgeText: string;
  let modelBadgeClass: string;

  if (backendStatus !== "connected") {
    modelBadgeText =
      backendStatus === "checking" ? "Checking model..." : "Backend Disconnected (Unreachable)";
    modelBadgeClass = backendStatus === "checking" ? "is-state-loading" : "is-state-unreachable";
  } else if (visionStatus === null) {
    modelBadgeText = "Checking model...";
    modelBadgeClass = "is-state-loading";
  } else if (!visionStatus.available) {
    const isMissing404 =
      visionStatus.httpStatus === 404 || visionStatus.message.includes("HTTP 404");
    modelBadgeText = `Unavailable: ${visionStatus.message}`;
    modelBadgeClass = isMissing404 ? "is-state-missing" : "is-state-unavailable";
  } else if (result && result.detections.length === 0) {
    modelBadgeText = "Ready · 0 Detections (Empty Frame)";
    modelBadgeClass = "is-state-empty";
  } else if (result && result.detections.length > 0) {
    modelBadgeText = `Ready · ${result.detections.length} Detection(s) (${visionStatus.provider})`;
    modelBadgeClass = "is-state-ready";
  } else {
    modelBadgeText = `Ready (${visionStatus.provider} · ${visionStatus.num_classes ?? 155} classes)`;
    modelBadgeClass = "is-state-ready";
  }

  const matchedBoxes = fusionResult?.relevant_detections ?? [];
  const isMatchedDetection = (classId: number, x1: number, y1: number, x2: number, y2: number) =>
    matchedBoxes.some(
      (m) =>
        m.class_id === classId &&
        m.bbox.x1 === x1 &&
        m.bbox.y1 === y1 &&
        m.bbox.x2 === x2 &&
        m.bbox.y2 === y2
    );

  return (
    <section className="vx-vision-view" aria-labelledby="vx-vision-heading">
      <LiveGamePanel
        backendStatus={backendStatus}
        webSpeechSupported={webSpeechSupported}
        speechLocale={speechLocale}
        speechMode={speechMode}
        onLogEvent={onLogEvent}
      />

      <details className="vx-screenshot-collapse">
        <summary className="vx-diagnostics-summary">
          <span>Static Screenshot Detection &amp; Demo Presets (Offline Reference)</span>
          <span className={`vx-eng-pill ${modelBadgeClass}`} role="status" aria-live="polite">
            {modelBadgeText}
          </span>
        </summary>

        <div className="vx-screenshot-collapse-body">
          <div className="vx-bench-header">
            <div>
              <h2 id="vx-vision-heading" className="vx-stage-title">
                Voice + Vision Assistant
              </h2>
              <p className="vx-bench-subtitle">
                Linear flow: (1) screenshot → (2) voice/typed command → (3) YOLO11s detections → (4) interpretation → (5) confirm/reject.
              </p>
            </div>
          </div>

          <div className="vx-vision-controls-card">
        <div className="vx-demo-bar" role="region" aria-label="Demo mode presets">
          <span className="vx-field-label">Demo Mode (Preloads sample + command; click each step manually)</span>
          <div className="vx-demo-presets-row">
            {DEMO_PRESETS.map((preset) => (
              <button
                key={preset.id}
                type="button"
                className="vx-inline-action-btn"
                onClick={() => handleLoadDemoPreset(preset)}
                disabled={isDetecting || fusionListening}
              >
                {preset.label}
              </button>
            ))}
          </div>
        </div>

        <span className="vx-step-tag">Step 1 · Choose or Upload Screenshot</span>
        <div className="vx-vision-control-row">
          <div className="vx-vision-field">
            <label className="vx-field-label" htmlFor="vx-vision-upload">
              Upload Clash Royale Screenshot
            </label>
            <input
              id="vx-vision-upload"
              type="file"
              accept="image/png,image/jpeg,image/webp,image/bmp"
              className="vx-file-input"
              onChange={handleFileChange}
              disabled={isDetecting}
            />
          </div>

          <div className="vx-vision-field">
            <label className="vx-field-label" htmlFor="vx-vision-sample-select">
              Or Load Reference Sample
            </label>
            <select
              id="vx-vision-sample-select"
              className="vx-select vx-select-full"
              value={selectedSamplePath}
              onChange={(e) => handleSelectSample(e.target.value)}
              disabled={isDetecting}
            >
              <option value="">Choose bundled sample...</option>
              {scenarios.map((s) => (
                <option key={s.id} value={s.screenshotPath}>
                  {s.label}
                </option>
              ))}
            </select>
          </div>

          <div className="vx-vision-field">
            <label className="vx-field-label" htmlFor="vx-vision-conf-slider">
              Confidence Threshold ({Math.round(confThreshold * 100)}%)
            </label>
            <input
              id="vx-vision-conf-slider"
              type="range"
              min="0.10"
              max="0.90"
              step="0.05"
              value={confThreshold}
              onChange={(e) => setConfThreshold(Number(e.target.value))}
              disabled={isDetecting}
            />
          </div>

          <button
            type="button"
            className="vx-confirm-btn vx-vision-detect-btn"
            onClick={() => void handleDetect()}
            disabled={isDetecting || (!selectedFile && !selectedSamplePath)}
          >
            {isDetecting ? "Detecting..." : "Run Detection"}
          </button>
        </div>

        <span className="vx-step-tag" style={{ marginTop: 6 }}>
          Step 2 · Speak or Type a Command
        </span>
        <div className="vx-fusion-command-bar">
          <div className="vx-vision-field vx-fusion-input-grow">
            <label className="vx-field-label" htmlFor="vx-fusion-transcript">
              Finalized Voice / Text Command for Context Fusion
            </label>
            <input
              ref={transcriptInputRef}
              id="vx-fusion-transcript"
              type="text"
              className="vx-text-input"
              placeholder='e.g., "Where is Mortar?", "What cards are detected?", or "Play Giant at left bridge"'
              value={fusionTranscript}
              onChange={(e) => {
                setFusionTranscript(e.target.value);
                setFusionSpeechConf(null);
              }}
              maxLength={500}
              disabled={isDetecting || fusionListening}
            />
            {fusionListening && fusionInterim && (
              <span className="vx-val-reason">Interim (not parsed): &ldquo;{fusionInterim}&rdquo;</span>
            )}
          </div>

          <div className="vx-fusion-action-btns">
            {webSpeechSupported && (
              <button
                type="button"
                className="vx-reset-btn"
                onClick={handleToggleFusionSpeak}
                disabled={isDetecting}
              >
                {fusionListening ? "Stop Speaking" : `Speak (${speechLocale})`}
              </button>
            )}
            {recognizedText && (
              <button
                type="button"
                className="vx-reset-btn"
                onClick={() => {
                  setFusionTranscript(recognizedText);
                  setFusionSpeechConf(asrConfidence);
                }}
                disabled={isDetecting || fusionListening}
              >
                Use Last Voice Transcript
              </button>
            )}
            <button
              type="button"
              className="vx-confirm-btn vx-vision-detect-btn"
              onClick={() => void handleAnalyzeFusion()}
              disabled={
                isDetecting ||
                fusionListening ||
                (!selectedFile && !selectedSamplePath) ||
                !fusionTranscript.trim()
              }
            >
              Analyze Voice + Vision Context
            </button>
          </div>
        </div>
      </div>

      {errorMsg && (
        <div className="vx-error-banner" role="alert">
          <div>{errorMsg}</div>
        </div>
      )}

      <div className="vx-sr-live" role="status" aria-live="polite">
        {fusionAnnouncement ?? ""}
      </div>

      <div className="vx-vision-grid">
        <div className="vx-vision-preview-card">
          <div className="vx-section-header">
            <div>
              <span className="vx-step-tag">Step 3 · Detections &amp; Overlay</span>
              <h3 className="vx-section-title">Screenshot &amp; Bounding Boxes</h3>
            </div>
            {result && (
              <span className="vx-diagnostics-meta">
                {result.image_width}×{result.image_height}
              </span>
            )}
          </div>

          {previewUrl ? (
            <div className="vx-vision-preview-stage">
              <img
                src={previewUrl}
                alt="Uploaded screenshot for YOLO11s card detection"
                className="vx-vision-preview-img"
              />
              {result && result.detections.length > 0 && (
                <svg
                  className="vx-vision-svg-overlay"
                  viewBox={`0 0 ${result.image_width} ${result.image_height}`}
                  preserveAspectRatio="xMidYMid meet"
                  role="img"
                  aria-label={`${result.detections.length} detected bounding boxes`}
                >
                  {result.detections.map((det, idx) => {
                    const w = Math.max(1, det.bbox.x2 - det.bbox.x1);
                    const h = Math.max(1, det.bbox.y2 - det.bbox.y1);
                    const labelY = det.bbox.y1 > 22 ? det.bbox.y1 - 6 : det.bbox.y1 + 16;
                    const isUncertain = det.confidence < 0.45;
                    const isMatched = isMatchedDetection(
                      det.class_id,
                      det.bbox.x1,
                      det.bbox.y1,
                      det.bbox.x2,
                      det.bbox.y2
                    );
                    const strokeColor = isMatched
                      ? "#10b981"
                      : isUncertain
                        ? "#f59e0b"
                        : "#3b82f6";
                    const fillColor = isMatched
                      ? "rgba(16, 185, 129, 0.22)"
                      : isUncertain
                        ? "rgba(245, 158, 11, 0.14)"
                        : "rgba(59, 130, 246, 0.14)";
                    const baseWidth = Math.max(2, Math.round(result.image_width / 240));
                    return (
                      <g key={`${det.class_id}-${idx}`}>
                        <rect
                          x={det.bbox.x1}
                          y={det.bbox.y1}
                          width={w}
                          height={h}
                          fill={fillColor}
                          stroke={strokeColor}
                          strokeWidth={isMatched ? Math.round(baseWidth * 1.6) : baseWidth}
                          strokeDasharray={isUncertain ? "8 5" : undefined}
                        />
                        <text
                          x={det.bbox.x1 + 4}
                          y={labelY}
                          fill="#ffffff"
                          fontSize={Math.max(12, Math.round(result.image_width / 42))}
                          fontWeight="700"
                          paintOrder="stroke"
                          stroke="#050608"
                          strokeWidth={Math.max(3, Math.round(result.image_width / 180))}
                        >
                          {det.class_name} ({Math.round(det.confidence * 100)}%
                          {isUncertain ? " · uncertain" : ""}
                          {isMatched ? " · match" : ""})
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
                Select a local Clash Royale screenshot or choose a bundled sample above to inspect YOLO11s detections.
              </p>
            </div>
          )}
        </div>

        <div className="vx-vision-results-card">
          <div className="vx-section-header">
            <h3 className="vx-section-title">Detection Results</h3>
            <span className="vx-count-chip">{result ? result.detections.length : 0}</span>
          </div>

          {result ? (
            <>
              <div className="vx-live-metrics" aria-label="YOLO inference latency metrics">
                <div className="vx-metric-cell">
                  <span className="vx-field-label">Inference</span>
                  <strong>{result.inference_ms.toFixed(1)} ms</strong>
                </div>
                <div className="vx-metric-cell">
                  <span className="vx-field-label">Total</span>
                  <strong>{result.total_ms.toFixed(1)} ms</strong>
                </div>
                <div className="vx-metric-cell">
                  <span className="vx-field-label">Preprocess</span>
                  <strong>{result.preprocess_ms.toFixed(1)} ms</strong>
                </div>
                <div className="vx-metric-cell">
                  <span className="vx-field-label">Postprocess</span>
                  <strong>{result.postprocess_ms.toFixed(1)} ms</strong>
                </div>
              </div>

              {result.detections.length === 0 ? (
                <div className="vx-vision-empty-box" role="status">
                  <p className="vx-val-reason">{result.message}</p>
                </div>
              ) : (
                <ul className="vx-vision-detections-list" aria-label="Detected classes">
                  {result.detections.map((det, idx) => {
                    const isUncertain = det.confidence < 0.45;
                    const isMatched = isMatchedDetection(
                      det.class_id,
                      det.bbox.x1,
                      det.bbox.y1,
                      det.bbox.x2,
                      det.bbox.y2
                    );
                    return (
                      <li key={`${det.class_id}-${idx}`} className="vx-vision-det-item">
                        <div>
                          <strong>{det.class_name}</strong>
                          {isMatched && (
                            <span className="vx-tag vx-tag-blue" style={{ marginLeft: 8 }}>
                              Matched
                            </span>
                          )}
                          <span className="vx-val-reason" style={{ marginLeft: 8 }}>
                            #{det.class_id} • [{det.bbox.x1}, {det.bbox.y1}, {det.bbox.x2}, {det.bbox.y2}]
                          </span>
                        </div>
                        <span className={`vx-eng-pill ${isUncertain ? "is-uncertain" : "is-ready"}`}>
                          {(det.confidence * 100).toFixed(1)}%
                          {isUncertain ? " · uncertain" : ""}
                        </span>
                      </li>
                    );
                  })}
                </ul>
              )}
            </>
          ) : (
            <div className="vx-vision-empty-box">
              <p className="vx-val-reason">Run detection to view class labels, percentages, and latency.</p>
            </div>
          )}
        </div>
      </div>

      {fusionResult && (
        <section className="vx-fusion-result-card" aria-label="Voice and Vision Context Fusion Result">
          <div className="vx-section-header">
            <div>
              <span className="vx-step-tag">Step 4 · Interpretation &amp; Step 5 · Confirmation</span>
              <h3 className="vx-section-title">Combined Voice + Vision Interpretation</h3>
            </div>
            <span className="vx-tag vx-tag-blue">
              Advisory-only — real game untouched
            </span>
          </div>

          <div className="vx-fusion-metrics-grid">
            <div className="vx-metric-cell">
              <span className="vx-field-label">Speech Recognition</span>
              <strong>
                {fusionResult.speech_confidence !== null &&
                Number.isFinite(fusionResult.speech_confidence)
                  ? `${(fusionResult.speech_confidence * 100).toFixed(1)}%`
                  : "Not measured"}
              </strong>
            </div>
            <div className="vx-metric-cell">
              <span className="vx-field-label">Object Detection</span>
              <strong>
                {fusionResult.detection_confidence !== null &&
                Number.isFinite(fusionResult.detection_confidence)
                  ? `${(fusionResult.detection_confidence * 100).toFixed(1)}%${
                      fusionResult.detection_confidence < 0.45 ? " (uncertain)" : ""
                    }`
                  : "None detected"}
              </strong>
            </div>
            <div className="vx-metric-cell">
              <span className="vx-field-label">Context Match</span>
              <strong className={`vx-match-pill is-match-${fusionResult.context_match_status}`}>
                {fusionResult.context_match_status}
              </strong>
            </div>
            <div className="vx-metric-cell">
              <span className="vx-field-label">Command Validation</span>
              <strong>{fusionResult.command_validation_status}</strong>
            </div>
          </div>

          <p className="vx-val-suggested">{fusionResult.validation_explanation}</p>

          {fusionResult.relevant_detections.length > 0 && (
            <div className="vx-val-reason">
              Relevant boxes:{" "}
              {fusionResult.relevant_detections
                .map(
                  (m) =>
                    `${m.class_name} (${(m.detection_confidence * 100).toFixed(1)}%, ${m.spatial_region}, [${m.bbox.x1}, ${m.bbox.y1}, ${m.bbox.x2}, ${m.bbox.y2}])`
                )
                .join(" | ")}
            </div>
          )}

          <div className="vx-recovery-actions" role="group" aria-label="Context fusion confirmation controls">
            <button
              type="button"
              className="vx-confirm-btn"
              onClick={() => void handleConfirmFusion()}
              disabled={fusionConfirmed || isDetecting}
            >
              {fusionResult.executable_in_mock_arena && executionMode === "mock_arena"
                ? "Confirm & Execute in Mock Arena"
                : "Confirm Interpretation"}
            </button>
            <button type="button" className="vx-reset-btn" onClick={handleEditFusion} disabled={isDetecting}>
              Edit
            </button>
            <button type="button" className="vx-reset-btn" onClick={handleRepeatFusion} disabled={isDetecting}>
              Repeat
            </button>
            <button type="button" className="vx-reset-btn" onClick={handleRejectFusion} disabled={isDetecting}>
              Reject
            </button>
          </div>

          {mockOutcomeNote && (
            <p className="vx-confirmed-command-box" role="status">
              {mockOutcomeNote}
            </p>
          )}
        </section>
      )}
        </div>
      </details>
    </section>
  );
}
