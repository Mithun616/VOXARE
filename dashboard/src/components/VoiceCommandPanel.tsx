import type { SimulatedCommandPreset } from "../types/dashboard";

interface VoiceCommandPanelProps {
  isListening: boolean;
  recognizedCommand: string;
  presets: SimulatedCommandPreset[];
  selectedPresetId: string;
  onToggleListening: () => void;
  onSelectPreset: (preset: SimulatedCommandPreset) => void;
}

export function VoiceCommandPanel({
  isListening,
  recognizedCommand,
  presets,
  selectedPresetId,
  onToggleListening,
  onSelectPreset,
}: VoiceCommandPanelProps) {
  return (
    <section className="vx-panel">
      <div className="vx-panel-header">
        <div>
          <h2 className="vx-panel-title">Voice Command Panel</h2>
          <span className="vx-tag vx-tag-warn">
            Simulated Voice Input — Offline STT (Vosk) not yet connected
          </span>
        </div>
        <span className={`vx-state-chip ${isListening ? "is-listening" : "is-idle"}`}>
          {isListening ? "Listening (Simulated)" : "Idle"}
        </span>
      </div>

      <div className="vx-mic-stage">
        <button
          type="button"
          className={`vx-mic-button ${isListening ? "listening" : ""}`}
          onClick={onToggleListening}
          aria-pressed={isListening}
        >
          <span className="vx-mic-ring" aria-hidden="true" />
          <svg
            viewBox="0 0 24 24"
            width="34"
            height="34"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.9"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <rect x="9" y="2" width="6" height="12" rx="3" />
            <path d="M5 10a7 7 0 0 0 14 0" />
            <line x1="12" y1="17" x2="12" y2="22" />
            <line x1="8" y1="22" x2="16" y2="22" />
          </svg>
          <span className="vx-mic-caption">
            {isListening ? "Simulating capture..." : "Tap to Simulate Voice"}
          </span>
        </button>

        <div className="vx-transcript-box">
          <span className="vx-field-label">Recognized Command (Simulated)</span>
          <p className="vx-transcript-text">
            {isListening ? "Listening for simulated phrase..." : `"${recognizedCommand}"`}
          </p>
        </div>
      </div>

      <div className="vx-presets">
        <span className="vx-field-label">Quick Demo Commands</span>
        <div className="vx-preset-grid">
          {presets.map((preset) => (
            <button
              key={preset.id}
              type="button"
              className={`vx-preset-btn ${
                preset.id === selectedPresetId ? "active" : ""
              }`}
              onClick={() => onSelectPreset(preset)}
            >
              {preset.spokenText}
            </button>
          ))}
        </div>
      </div>
    </section>
  );
}
