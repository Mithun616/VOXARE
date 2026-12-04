import type {
  BackendStatus,
  BenchmarkResponse,
  CommandParseResponse,
  ParserErrorInfo,
  SpeechEnginesResponse,
  VoiceCaptureState,
} from "../types/dashboard";
import { WaveformVisualizer } from "./WaveformVisualizer";

interface BenchmarkViewProps {
  captureState: VoiceCaptureState;
  waveformLevels: number[];
  recordingSeconds: number;
  expectedTranscript: string;
  saveSampleLocally: boolean;
  benchmarkResult: BenchmarkResponse | null;
  parsedCommand: CommandParseResponse | null;
  recognizedText: string;
  errorMessage: string | null;
  parserError: ParserErrorInfo | null;
  backendStatus: BackendStatus;
  enginesInfo: SpeechEnginesResponse | null;
  onExpectedTranscriptChange: (value: string) => void;
  onSaveSampleChange: (checked: boolean) => void;
  onStartRecording: () => void;
  onStopRecording: () => void;
}

export function BenchmarkView({
  captureState,
  waveformLevels,
  recordingSeconds,
  expectedTranscript,
  saveSampleLocally,
  benchmarkResult,
  parsedCommand,
  recognizedText,
  errorMessage,
  parserError,
  backendStatus,
  enginesInfo,
  onExpectedTranscriptChange,
  onSaveSampleChange,
  onStartRecording,
  onStopRecording,
}: BenchmarkViewProps) {
  const isListening = captureState === "listening";
  const isProcessing = captureState === "processing";

  const handleMicClick = () => {
    if (isProcessing) return;
    if (isListening) {
      onStopRecording();
    } else {
      onStartRecording();
    }
  };

  return (
    <section className="vx-benchmark-view" aria-labelledby="vx-benchmark-heading">
      <div className="vx-bench-header">
        <div>
          <h2 id="vx-benchmark-heading" className="vx-stage-title">
            Speech Engine Benchmark
          </h2>
          <p className="vx-bench-subtitle">
            Record one voice command and evaluate Vosk vs Faster-Whisper side by side on the exact same 16 kHz mono WAV clip.
          </p>
        </div>

        {backendStatus === "connected" && enginesInfo && (
          <div className="vx-engines-bar" aria-label="Detected speech engines and hardware">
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
      </div>

      <div className="vx-bench-controls-card">
        <div className="vx-bench-form-row">
          <div className="vx-bench-input-group">
            <label className="vx-field-label" htmlFor="vx-expected-input">
              Expected Transcript (Optional WER Ground Truth)
            </label>
            <input
              id="vx-expected-input"
              type="text"
              className="vx-text-input"
              placeholder="e.g., Deploy Valkyrie at the left lane."
              value={expectedTranscript}
              onChange={(e) => onExpectedTranscriptChange(e.target.value)}
              disabled={isListening || isProcessing}
            />
          </div>

          <label className="vx-toggle vx-save-toggle">
            <input
              type="checkbox"
              checked={saveSampleLocally}
              onChange={(e) => onSaveSampleChange(e.target.checked)}
              disabled={isListening || isProcessing}
            />
            <span>Save WAV locally (assets/audio/benchmark/)</span>
          </label>
        </div>

        <div className="vx-bench-capture-row">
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
              width="22"
              height="22"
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
              {isListening ? "Stop & Bench" : isProcessing ? "Working" : "Record Benchmark"}
            </span>
          </button>

          <div className="vx-bench-wave-wrap">
            <WaveformVisualizer
              captureState={captureState}
              levels={waveformLevels}
              recordingSeconds={recordingSeconds}
            />
          </div>
        </div>
      </div>

      {errorMessage && (
        <div className="vx-error-banner" role="alert">
          <div>{errorMessage}</div>
        </div>
      )}

      {parserError && (
        <div className="vx-error-banner" role="alert">
          <div>{parserError.friendly}</div>
          <details className="vx-tech-details">
            <summary>Technical details</summary>
            <code className="vx-tech-code">{parserError.technical}</code>
          </details>
        </div>
      )}

      {benchmarkResult && (
        <div className="vx-bench-results" aria-label="Live benchmark comparison results">
          <div className="vx-bench-summary">
            <span>{benchmarkResult.summary_note}</span>
            {benchmarkResult.audio_diagnostics && (
              <span className="vx-saved-note">
                Audio: {benchmarkResult.audio_diagnostics.rms_dbfs?.toFixed(1) ?? "--"} dBFS RMS •{" "}
                Peak {benchmarkResult.audio_diagnostics.peak_dbfs?.toFixed(1) ?? "--"} dBFS •{" "}
                Silence {Math.round((benchmarkResult.audio_diagnostics.silence_ratio ?? 0) * 100)}%
                {(benchmarkResult.audio_diagnostics.clipped_samples ?? 0) > 0
                  ? ` • Clipped: ${benchmarkResult.audio_diagnostics.clipped_samples}`
                  : ""}
              </span>
            )}
            {benchmarkResult.saved_sample_path && (
              <span className="vx-saved-note">Saved: {benchmarkResult.saved_sample_path}</span>
            )}
          </div>

          <div className="vx-bench-grid">
            {benchmarkResult.results.map((item) => {
              const isFailure =
                item.status === "engine_unavailable" ||
                item.status === "model_missing" ||
                item.status === "transcription_failed";
              return (
                <div key={item.engine} className="vx-bench-card">
                  <div className="vx-bench-card-head">
                    <strong>{item.engine}</strong>
                    <span className="vx-bench-dev">
                      {item.device} • {item.compute_type} • {item.status}
                    </span>
                  </div>

                  {isFailure || item.error_message ? (
                    <p className="vx-bench-err" role="status">
                      {item.error_code ? `[${item.error_code}] ` : ""}
                      {item.error_message ?? `Engine reported status: ${item.status}`}
                    </p>
                  ) : (
                    <>
                      <p className="vx-bench-text">
                        {item.raw_transcript ? `"${item.raw_transcript}"` : "(no speech detected)"}
                      </p>
                      <div className="vx-bench-metrics">
                        <span>Latency: {item.latency_ms.toFixed(0)} ms</span>
                        <span>
                          WER:{" "}
                          {item.wer !== null && Number.isFinite(item.wer)
                            ? `${(item.wer * 100).toFixed(1)}%`
                            : "Ground truth missing"}
                        </span>
                        {item.card_match !== null && (
                          <span>Card: {item.card_match ? "Match" : "Miss"}</span>
                        )}
                        {item.lane_match !== null && (
                          <span>Lane: {item.lane_match ? "Match" : "Miss"}</span>
                        )}
                        <span>
                          Conf:{" "}
                          {item.confidence !== null && Number.isFinite(item.confidence)
                            ? `${Math.round(item.confidence * 100)}%`
                            : "Not measured"}
                        </span>
                      </div>
                    </>
                  )}
                </div>
              );
            })}
          </div>

          {(recognizedText || parsedCommand) && (
            <div className="vx-bench-parsed-summary">
              <span className="vx-field-label">Command Parser Preview</span>
              <p className="vx-val-reason">
                Transcript: &ldquo;{recognizedText}&rdquo;
                {parsedCommand
                  ? ` → ${parsedCommand.status}${
                      parsedCommand.actions[0]
                        ? ` (${parsedCommand.actions[0].card ?? parsedCommand.actions[0].action} / ${parsedCommand.actions[0].target_side} ${parsedCommand.actions[0].target_type})`
                        : ""
                    }`
                  : ""}
              </p>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
