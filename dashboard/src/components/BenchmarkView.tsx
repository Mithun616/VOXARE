import type {
  BackendStatus,
  BenchmarkResponse,
  CommandParseResponse,
  HumanEvalLocaleRun,
  ParserErrorInfo,
  SpeechEnginesResponse,
  SpeechLocaleChoice,
  VoiceCaptureState,
} from "../types/dashboard";
import { CLASH_COMMON_COMMAND_PHRASES } from "../utils/clashVocabulary";
import { WaveformVisualizer } from "./WaveformVisualizer";

const HUMAN_EVAL_PROMPTS = CLASH_COMMON_COMMAND_PHRASES.slice(0, 6);

interface BenchmarkViewProps {
  captureState: VoiceCaptureState;
  waveformLevels: number[];
  recordingSeconds: number;
  expectedTranscript: string;
  saveSampleLocally: boolean;
  benchmarkResult: BenchmarkResponse | null;
  humanEvalRuns: HumanEvalLocaleRun[];
  webSpeechSupported: boolean;
  interimText: string;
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
  onRunWebSpeechLocaleEval: (locale: SpeechLocaleChoice) => void;
  onClearHumanEvalRuns: () => void;
}

export function BenchmarkView({
  captureState,
  waveformLevels,
  recordingSeconds,
  expectedTranscript,
  saveSampleLocally,
  benchmarkResult,
  humanEvalRuns,
  webSpeechSupported,
  interimText,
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
  onRunWebSpeechLocaleEval,
  onClearHumanEvalRuns,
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

  const handleExportHumanRuns = () => {
    const payload = JSON.stringify(
      {
        source: "real_human_microphone_capture",
        prompts: HUMAN_EVAL_PROMPTS,
        runs: humanEvalRuns,
      },
      null,
      2
    );
    const blob = new Blob([payload], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = "voxare_human_eval_runs.json";
    anchor.click();
    URL.revokeObjectURL(url);
  };

  return (
    <section className="vx-benchmark-view" aria-labelledby="vx-benchmark-heading">
      <div className="vx-bench-header">
        <div>
          <h2 id="vx-benchmark-heading" className="vx-stage-title">
            Speech Engine Benchmark
          </h2>
          <p className="vx-bench-subtitle">
            Compare Vosk vs Faster-Whisper on identical recorded WAV audio, or evaluate live human speech across en-IN and en-US.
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
        <div className="vx-prompt-chips-wrap">
          <span className="vx-field-label">Human-Voice Evaluation Prompt Presets</span>
          <div className="vx-prompt-chips">
            {HUMAN_EVAL_PROMPTS.map((prompt) => (
              <button
                key={prompt}
                type="button"
                className={`vx-prompt-chip ${expectedTranscript === prompt ? "active" : ""}`}
                onClick={() => onExpectedTranscriptChange(prompt)}
                disabled={isListening || isProcessing}
              >
                {prompt}
              </button>
            ))}
          </div>
        </div>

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
            {isListening && interimText && (
              <p className="vx-val-reason" style={{ marginTop: 6 }}>
                Interim (not executed): &ldquo;{interimText}&rdquo;
              </p>
            )}
          </div>
        </div>

        <div className="vx-locale-eval-bar">
          <span className="vx-field-label">Browser Web Speech Locale Comparison (Human Mic)</span>
          <div className="vx-locale-eval-actions">
            <button
              type="button"
              className="vx-reset-btn"
              onClick={() => onRunWebSpeechLocaleEval("en-IN")}
              disabled={!webSpeechSupported || isListening || isProcessing}
            >
              Capture en-IN (Web Speech)
            </button>
            <button
              type="button"
              className="vx-reset-btn"
              onClick={() => onRunWebSpeechLocaleEval("en-US")}
              disabled={!webSpeechSupported || isListening || isProcessing}
            >
              Capture en-US (Web Speech)
            </button>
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

      {humanEvalRuns.length > 0 && (
        <div className="vx-locale-eval-panel" aria-label="Recorded human locale evaluation log">
          <div className="vx-bench-header">
            <div>
              <span className="vx-field-label">Human-Voice Locale Comparison Log</span>
              <p className="vx-val-reason">
                Recorded directly from live browser microphone runs ({humanEvalRuns.length} entries).
              </p>
            </div>
            <div className="vx-setting-actions">
              <button type="button" className="vx-reset-btn" onClick={handleExportHumanRuns}>
                Export JSON
              </button>
              <button type="button" className="vx-reset-btn" onClick={onClearHumanEvalRuns}>
                Clear Log
              </button>
            </div>
          </div>

          <div className="vx-eval-table-wrap">
            <table className="vx-eval-table">
              <thead>
                <tr>
                  <th>Locale</th>
                  <th>Expected</th>
                  <th>Raw Transcript</th>
                  <th>Latency</th>
                  <th>Confidence</th>
                  <th>Biasing</th>
                </tr>
              </thead>
              <tbody>
                {humanEvalRuns.map((run) => (
                  <tr key={run.id}>
                    <td>{run.localeOrEngine}</td>
                    <td>{run.expectedTranscript || "--"}</td>
                    <td>{run.failed ? run.error || "Failed" : `"${run.rawTranscript}"`}</td>
                    <td>{run.latencyMs} ms</td>
                    <td>
                      {run.confidence !== null && Number.isFinite(run.confidence)
                        ? `${Math.round(run.confidence * 100)}%`
                        : "Not measured"}
                    </td>
                    <td>{run.biasingApplied ? "On-device active" : "Inactive / fallback"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </section>
  );
}
