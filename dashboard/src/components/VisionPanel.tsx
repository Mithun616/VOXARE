import { useEffect, useState } from "react";
import type {
  BackendStatus,
  CardDetectionResponse,
  SampleScenario,
  YoloModelStatusResponse,
} from "../types/dashboard";

interface VisionPanelProps {
  backendStatus: BackendStatus;
  visionStatus: YoloModelStatusResponse | null;
  scenarios: SampleScenario[];
  onLogEvent: (message: string) => void;
}

export function VisionPanel({
  backendStatus,
  visionStatus,
  scenarios,
  onLogEvent,
}: VisionPanelProps) {
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [selectedSamplePath, setSelectedSamplePath] = useState<string>("");
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [confThreshold, setConfThreshold] = useState<number>(0.25);
  const [isDetecting, setIsDetecting] = useState<boolean>(false);
  const [result, setResult] = useState<CardDetectionResponse | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    return () => {
      if (previewUrl && previewUrl.startsWith("blob:") && typeof URL.revokeObjectURL === "function") {
        URL.revokeObjectURL(previewUrl);
      }
    };
  }, [previewUrl]);

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0] ?? null;
    if (!file) return;
    if (previewUrl && previewUrl.startsWith("blob:") && typeof URL.revokeObjectURL === "function") {
      URL.revokeObjectURL(previewUrl);
    }
    setSelectedFile(file);
    setSelectedSamplePath("");
    const nextUrl =
      typeof URL.createObjectURL === "function" ? URL.createObjectURL(file) : "";
    setPreviewUrl(nextUrl);
    setResult(null);
    setErrorMsg(null);
  };

  const handleSelectSample = (path: string) => {
    if (!path) return;
    if (previewUrl && previewUrl.startsWith("blob:") && typeof URL.revokeObjectURL === "function") {
      URL.revokeObjectURL(previewUrl);
    }
    setSelectedFile(null);
    setSelectedSamplePath(path);
    setPreviewUrl(path);
    setResult(null);
    setErrorMsg(null);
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
      let uploadBlob: Blob;
      let uploadName: string;

      if (selectedFile) {
        uploadBlob = selectedFile;
        uploadName = selectedFile.name || "screenshot.png";
      } else {
        const sampleRes = await fetch(selectedSamplePath);
        if (!sampleRes.ok) {
          throw new Error(`Could not load sample screenshot (HTTP ${sampleRes.status}).`);
        }
        uploadBlob = await sampleRes.blob();
        uploadName = selectedSamplePath.split("/").pop() || "sample_screenshot.png";
      }

      const apiBase = import.meta.env.VITE_API_BASE_URL ?? "";
      const formData = new FormData();
      formData.append("file", uploadBlob, uploadName);

      const url = `${apiBase}/api/vision/detect-cards?conf_threshold=${confThreshold.toFixed(2)}`;
      const res = await fetch(url, { method: "POST", body: formData });
      const payload = (await res.json().catch(() => null)) as
        | (CardDetectionResponse & { detail?: string })
        | null;

      if (!res.ok) {
        throw new Error(
          payload?.message || payload?.detail || `YOLO detection failed (HTTP ${res.status}).`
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

  const modelBadgeText =
    backendStatus !== "connected"
      ? "Backend Disconnected"
      : visionStatus === null
        ? "Checking model..."
        : visionStatus.available
          ? `Ready (${visionStatus.provider} · ${visionStatus.num_classes ?? 155} classes)`
          : `Unavailable: ${visionStatus.message}`;

  const modelBadgeClass =
    backendStatus === "connected" && visionStatus?.available ? "is-ready" : "is-missing";

  return (
    <section className="vx-vision-view" aria-labelledby="vx-vision-heading">
      <div className="vx-bench-header">
        <div>
          <h2 id="vx-vision-heading" className="vx-stage-title">
            YOLO11s Screenshot Detection
          </h2>
          <p className="vx-bench-subtitle">
            Read-only ONNX Runtime card and unit detection (640×640, 155 classes). Detections never trigger live gameplay input or Mock Arena actions autonomously.
          </p>
        </div>

        <span className={`vx-eng-pill ${modelBadgeClass}`} role="status" aria-live="polite">
          {modelBadgeText}
        </span>
      </div>

      <div className="vx-vision-controls-card">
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
      </div>

      {errorMsg && (
        <div className="vx-error-banner" role="alert">
          <div>{errorMsg}</div>
        </div>
      )}

      <div className="vx-vision-grid">
        <div className="vx-vision-preview-card">
          <div className="vx-section-header">
            <h3 className="vx-section-title">Screenshot &amp; Bounding Boxes</h3>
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
                    return (
                      <g key={`${det.class_id}-${idx}`}>
                        <rect
                          x={det.bbox.x1}
                          y={det.bbox.y1}
                          width={w}
                          height={h}
                          fill="rgba(59, 130, 246, 0.14)"
                          stroke="#3b82f6"
                          strokeWidth={Math.max(2, Math.round(result.image_width / 240))}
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
                          {det.class_name} ({Math.round(det.confidence * 100)}%)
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
                  {result.detections.map((det, idx) => (
                    <li key={`${det.class_id}-${idx}`} className="vx-vision-det-item">
                      <div>
                        <strong>{det.class_name}</strong>
                        <span className="vx-val-reason" style={{ marginLeft: 8 }}>
                          #{det.class_id} • [{det.bbox.x1}, {det.bbox.y1}, {det.bbox.x2}, {det.bbox.y2}]
                        </span>
                      </div>
                      <span className="vx-eng-pill is-ready">
                        {(det.confidence * 100).toFixed(1)}%
                      </span>
                    </li>
                  ))}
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
    </section>
  );
}
