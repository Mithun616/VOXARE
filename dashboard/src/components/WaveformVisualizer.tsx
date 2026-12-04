import type { VoiceCaptureState } from "../types/dashboard";

interface WaveformVisualizerProps {
  captureState: VoiceCaptureState;
  levels: number[];
}

const IDLE_BARS = [0.14, 0.2, 0.16, 0.24, 0.18, 0.28, 0.22, 0.3, 0.24, 0.28, 0.18, 0.24, 0.16, 0.2, 0.14, 0.12];

export function WaveformVisualizer({ captureState, levels }: WaveformVisualizerProps) {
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
      <span className="vx-wave-caption">
        {captureState === "listening"
          ? "Live 16 kHz PCM capture"
          : captureState === "processing"
            ? "Transcribing waveform..."
            : captureState === "error"
              ? "Capture error"
              : "Audio waveform ready"}
      </span>
    </div>
  );
}
