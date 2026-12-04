import type {
  BackendStatus,
  BenchmarkResponse,
  SpeechEnginesResponse,
  VoiceCaptureState,
  VoiceMode,
} from "../types/dashboard";
import { WaveformVisualizer } from "./WaveformVisualizer";

interface VoiceCommandPanelProps {
  mode: VoiceMode;
  captureState: VoiceCaptureState;
  waveformLevels: number[];
  recognizedText: string;
  errorMessage: string | null;
  transcriptionDurationMs: number | null;
  audioDurationSeconds: number | null;
  asrConfidence: number | null;
  backendStatus: BackendStatus;
  enginesInfo: SpeechEnginesResponse | null;
  expectedTranscript: string;
  saveSampleLocally: boolean;
  benchmarkResult: BenchmarkResponse | null;
  onModeChange: (mode: VoiceMode) => void;
  onExpectedTranscriptChange: (value: string) => void;
  onSaveSampleChange: (checked: boolean) => void;
  onStartRecording: () => void;
  onStopRecording: () => void;
}

export function VoiceCommandPanel({
  mode,
  captureState,
  waveformLevels,
  recognizedText,
  errorMessage,
  transcriptionDurationMs,
  audioDurationSeconds,
  asrConfidence,
  backendStatus,
  enginesInfo,
  expectedTranscript,
  saveSampleLocally,
  benchmarkResult,
  onModeChange,
  onExpectedTranscriptChange,
  onSaveSampleChange,
  onStartRecording,
  onStopRecording,
}: VoiceCommandPanelProps) {
  const isListening = captureState === "listening";
  const isProcessing = captureState === "processing";

  const stateLabel =
    captureState === "listening"
      ? "Listening"
      : captureState === "processing"
        ? "Processing"
        : captureState === "error"
          ? "Error"
          : "Idle";

  const handleMicClick = () => {
    if (isProcessing) return;
    if (isListening) {
      onStopRecording();
    } else {
      onStartRecording();
    }
  };

  return (
    <section className="vx-panel" aria-labelledby="vx-voice-heading">
      <div className="vx-panel-header">
        <div className="vx-panel-heading">
          <h2 id="vx-voice-heading" className="vx-panel-title">Voice &amp; Speech</h2>
          <span className="vx-tag vx-tag-cyan">Offline STT</span>
        </div>
        <span className={`vx-state-chip state-${captureState}`} role="status" aria-live="polite">
          {stateLabel}
        </span>
      </div>

      <div className="vx-mode-tabs" role="tablist" aria-label="Voice mode">
        <button
          type="button"
          role="tab"
          aria-selected={mode === "transcribe"}
          className={`vx-mode-tab ${mode === "transcribe" ? "active" : ""}`}
          onClick={() => onModeChange("transcribe")}
          disabled={isListening || isProcessing}
        >
          Transcribe
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={mode === "benchmark"}
          className={`vx-mode-tab ${mode === "benchmark" ? "active" : ""}`}
          onClick={() => onModeChange("benchmark")}
          disabled={isListening || isProcessing}
        >
          Benchmark (Vosk vs Whisper)
        </button>
      </div>

      {backendStatus === "connected" && enginesInfo && (
        <div className="vx-engines-bar">
          {enginesInfo.engines.map((eng) => (
            <span
              key={eng.engine}
              className={`vx-eng-pill ${eng.ready ? "is-ready" : "is-missing"}`}
              title={eng.message}
            >
              {eng.engine}: {eng.ready ? "Ready" : eng.status.replace("_", " ")}
            </span>
          ))}
          <span className="vx-hw-pill">
            {enginesInfo.hardware.cuda_available
              ? `CUDA (${enginesInfo.hardware.cuda_device_count})`
              : `CPU ${enginesInfo.hardware.cpu_cores}c`}
          </span>
        </div>
      )}

      {mode === "benchmark" && (
        <div className="vx-bench-inputs">
          <label className="vx-field-label" htmlFor="vx-expected-input">
            Expected Ground-Truth Transcript (Optional, for WER)
          </label>
          <input
            id="vx-expected-input"
            type="text"
            className="vx-text-input"
            placeholder="e.g., Play Fireball near the left bridge."
            value={expectedTranscript}
            onChange={(e) => onExpectedTranscriptChange(e.target.value)}
            disabled={isListening || isProcessing}
          />
          <label className="vx-toggle vx-save-toggle">
            <input
              type="checkbox"
              checked={saveSampleLocally}
              onChange={(e) => onSaveSampleChange(e.target.checked)}
              disabled={isListening || isProcessing}
            />
            <span>Save WAV + manifest locally (assets/audio/benchmark/)</span>
          </label>
        </div>
      )}

      <WaveformVisualizer captureState={captureState} levels={waveformLevels} />

      <div className="vx-mic-row">
        <button
          type="button"
          className={`vx-mic-button state-${captureState}`}
          onClick={handleMicClick}
          disabled={isProcessing}
          aria-pressed={isListening}
          aria-label={isListening ? "Stop recording" : "Start microphone recording"}
        >
          <span className="vx-mic-ring" aria-hidden="true" />
          <svg
            viewBox="0 0 24 24"
            width="24"
            height="24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            {isListening ? (
              <rect x="7" y="7" width="10" height="10" rx="2" fill="currentColor" />
            ) : (
              <>
                <rect x="9" y="2" width="6" height="12" rx="3" />
                <path d="M5 10a7 7 0 0 0 14 0" />
                <line x1="12" y1="17" x2="12" y2="22" />
                <line x1="8" y1="22" x2="16" y2="22" />
              </>
            )}
          </svg>
          <span className="vx-mic-caption">
            {isListening
              ? mode === "benchmark"
                ? "Stop & Bench"
                : "Stop & Send"
              : isProcessing
                ? "Running..."
                : "Start Mic"}
          </span>
        </button>

        <div className="vx-transcript-box" aria-live="polite">
          <span className="vx-field-label">
            {mode === "benchmark" ? "Vosk / Primary Raw Output" : "Recognized Transcript"}
          </span>
          <p className={`vx-transcript-text ${!recognizedText ? "is-placeholder" : ""}`}>
            {isListening
              ? "Recording 16 kHz WAV from microphone..."
              : isProcessing
                ? mode === "benchmark"
                  ? "Running Vosk then faster-whisper sequentially..."
                  : "Running offline speech recognition..."
                : recognizedText
                  ? `"${recognizedText}"`
                  : "Press Start Mic, speak a command, then Stop."}
          </p>
        </div>
      </div>

      <div className="vx-live-metrics" aria-label="Live speech telemetry">
        <div className="vx-metric-cell">
          <span className="vx-field-label">Clip</span>
          <strong>{audioDurationSeconds !== null ? `${audioDurationSeconds.toFixed(2)}s` : "—"}</strong>
        </div>
        <div className="vx-metric-cell">
          <span className="vx-field-label">Latency</span>
          <strong>
            {transcriptionDurationMs !== null ? `${transcriptionDurationMs.toFixed(0)} ms` : "—"}
          </strong>
        </div>
        <div className="vx-metric-cell">
          <span className="vx-field-label">ASR Conf</span>
          <strong>{asrConfidence !== null ? `${Math.round(asrConfidence * 100)}%` : "—"}</strong>
        </div>
      </div>

      {mode === "benchmark" && benchmarkResult && (
        <div className="vx-bench-results">
          <div className="vx-bench-summary">
            <span>{benchmarkResult.summary_note}</span>
            {benchmarkResult.saved_sample_path && (
              <span className="vx-saved-note">Saved: {benchmarkResult.saved_sample_path}</span>
            )}
          </div>

          <div className="vx-bench-grid">
            {benchmarkResult.results.map((item) => (
              <div key={item.engine} className="vx-bench-card">
                <div className="vx-bench-card-head">
                  <strong>{item.engine}</strong>
                  <span className="vx-bench-dev">
                    {item.device} • {item.compute_type}
                  </span>
                </div>

                {item.error_message ? (
                  <p className="vx-bench-err">{item.error_message}</p>
                ) : (
                  <>
                    <p className="vx-bench-text">
                      {item.raw_transcript ? `"${item.raw_transcript}"` : "(no speech detected)"}
                    </p>
                    <div className="vx-bench-metrics">
                      <span>Latency: {item.latency_ms.toFixed(0)} ms</span>
                      {item.wer !== null && <span>WER: {(item.wer * 100).toFixed(1)}%</span>}
                      {item.card_match !== null && (
                        <span>Card: {item.card_match ? "OK" : "Miss"}</span>
                      )}
                      {item.lane_match !== null && (
                        <span>Lane: {item.lane_match ? "OK" : "Miss"}</span>
                      )}
                      {item.confidence !== null && (
                        <span>Conf: {Math.round(item.confidence * 100)}%</span>
                      )}
                    </div>
                  </>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {errorMessage && (
        <div className="vx-error-banner" role="alert">
          {errorMessage}
        </div>
      )}
    </section>
  );
}
