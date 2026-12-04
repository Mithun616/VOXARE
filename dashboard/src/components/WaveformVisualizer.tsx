import type { VoiceCaptureState } from "../types/dashboard";

interface WaveformVisualizerProps {
  captureState: VoiceCaptureState;
  levels: number[];
  recordingSeconds: number;
}

const IDLE_BARS = [
  0.14, 0.2, 0.16, 0.24, 0.18, 0.28, 0.22, 0.3, 0.24, 0.28, 0.18, 0.24, 0.16, 0.2, 0.14, 0.12,
];

export function WaveformVisualizer({
  captureState,
  levels,
  recordingSeconds,
}: WaveformVisualizerProps) {
  const activeBars =
    captureState === "listening" && levels.length > 0 ? levels : IDLE_BARS;

  return (
    <div
      className={`vx-waveform state-${captureState}`}
      role="region"
      aria-label="Microphone audio waveform"
    >
      <div className="vx-waveform-bars" aria-hidden="true">
        {activeBars.map((level, idx) => {
          const heightPct =
            captureState === "listening"
              ? Math.max(12, Math.min(100, Math.round(level * 100)))
              : captureState === "processing"
                ? 28 + ((idx % 3) * 14)
                : Math.round(level * 48);
          return (
            <span
              key={idx}
              className="vx-wave-bar"
              style={{ height: `${heightPct}%` }}
            />
          );
        })}
      </div>
      <div className="vx-wave-footer">
        <span className="vx-wave-caption">
          {captureState === "listening"
            ? `Recording live audio • ${recordingSeconds.toFixed(1)}s`
            : captureState === "processing"
              ? "Transcoding WAV & transcribing..."
              : captureState === "error"
                ? "Capture error — check microphone"
                : "Ready — 16 kHz mono WAV"}
        </span>
      </div>
    </div>
  );
}
