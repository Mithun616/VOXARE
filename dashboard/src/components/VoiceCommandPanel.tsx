import type {
  BackendStatus,
  BenchmarkResponse,
  SpeechEnginesResponse,
  SpeechLocaleChoice,
  TranscribeEngineChoice,
  VoiceCaptureState,
  VoiceMode,
} from "../types/dashboard";
import { WaveformVisualizer } from "./WaveformVisualizer";

interface VoiceCommandPanelProps {
  mode: VoiceMode;
  engineChoice: TranscribeEngineChoice;
  speechLocale: SpeechLocaleChoice;
  webSpeechSupported: boolean;
  captureState: VoiceCaptureState;
  waveformLevels: number[];
  recordingSeconds: number;
  activeEngineName: string | null;
  interimText: string;
  recognizedText: string;
  errorMessage: string | null;
  canFallbackOffline: boolean;
  micSignalDbfs: number | null;
  transcriptionDurationMs: number | null;
  audioDurationSeconds: number | null;
  asrConfidence: number | null;
  backendStatus: BackendStatus;
  enginesInfo: SpeechEnginesResponse | null;
  expectedTranscript: string;
  saveSampleLocally: boolean;
  benchmarkResult: BenchmarkResponse | null;
  onModeChange: (mode: VoiceMode) => void;
  onEngineChoiceChange: (engine: TranscribeEngineChoice) => void;
  onSpeechLocaleChange: (locale: SpeechLocaleChoice) => void;
  onFallbackToOffline: () => void;
  onExpectedTranscriptChange: (value: string) => void;
  onSaveSampleChange: (checked: boolean) => void;
  onStartRecording: () => void;
  onStopRecording: () => void;
}

export function VoiceCommandPanel({
  mode,
  engineChoice,
  speechLocale,
  webSpeechSupported,
  captureState,
  waveformLevels,
  recordingSeconds,
  activeEngineName,
  interimText,
  recognizedText,
  errorMessage,
  canFallbackOffline,
  micSignalDbfs,
  transcriptionDurationMs,
  audioDurationSeconds,
  asrConfidence,
  backendStatus,
  enginesInfo,
  expectedTranscript,
  saveSampleLocally,
  benchmarkResult,
  onModeChange,
  onEngineChoiceChange,
  onSpeechLocaleChange,
  onFallbackToOffline,
  onExpectedTranscriptChange,
  onSaveSampleChange,
  onStartRecording,
  onStopRecording,
}: VoiceCommandPanelProps) {
  const isListening = captureState === "listening";
  const isProcessing = captureState === "processing";

  const stateLabel =
    captureState === "listening"
      ? `Listening (${recordingSeconds.toFixed(1)}s)`
      : captureState === "processing"
        ? "Transcribing..."
        : captureState === "error"
          ? "Error"
          : recognizedText
            ? "Ready"
            : "Idle";

  const handleMicClick = () => {
    if (isProcessing) return;
    if (isListening) {
      onStopRecording();
    } else {
      onStartRecording();
    }
  };

  const transcriptDisplay = isListening
    ? interimText
      ? `Interim (not executed): “${interimText}”`
      : engineChoice === "web-speech" && mode === "transcribe"
        ? `Listening via Web Speech (${speechLocale})... speak now, then press Stop.`
        : "Listening... speak your command, then press Stop."
    : isProcessing
      ? mode === "benchmark"
        ? "Running Vosk then Faster-Whisper..."
        : "Parsing / transcribing speech..."
      : recognizedText
        ? `"${recognizedText}"`
        : "Speak your command.";

  return (
    <section className="vx-panel" aria-labelledby="vx-voice-heading">
      <div className="vx-panel-header">
        <div className="vx-panel-heading">
          <h2 id="vx-voice-heading" className="vx-panel-title">
            Voice Assistant
          </h2>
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

      {mode === "transcribe" && (
        <div className="vx-engine-picker">
          <label className="vx-field-label" htmlFor="vx-engine-select">
            Recognition Engine
          </label>
          <div className="vx-engine-select-row">
            <select
              id="vx-engine-select"
              className="vx-select vx-select-full"
              aria-label="Speech recognition engine"
              value={engineChoice}
              onChange={(e) => onEngineChoiceChange(e.target.value as TranscribeEngineChoice)}
              disabled={isListening || isProcessing}
            >
              <option value="web-speech" disabled={!webSpeechSupported}>
                {webSpeechSupported
                  ? "Browser Web Speech API (Default, Online)"
                  : "Web Speech API (Unsupported in this browser)"}
              </option>
              <option value="auto">Auto Offline (Faster-Whisper → Vosk Fallback)</option>
              <option value="faster-whisper">Faster-Whisper (base.en, Offline)</option>
              <option value="vosk">Vosk (small-en-us, Offline)</option>
            </select>
            {engineChoice === "web-speech" && (
              <select
                className="vx-select vx-locale-select"
                aria-label="Web Speech accent language"
                value={speechLocale}
                onChange={(e) => onSpeechLocaleChange(e.target.value as SpeechLocaleChoice)}
                disabled={isListening || isProcessing}
              >
                <option value="en-IN">en-IN</option>
                <option value="en-US">en-US</option>
              </select>
            )}
          </div>
        </div>
      )}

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

      {mode === "benchmark" && (
        <div className="vx-bench-inputs">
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
      )}

      <WaveformVisualizer
        captureState={captureState}
        levels={waveformLevels}
        recordingSeconds={recordingSeconds}
      />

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
            {isListening
              ? mode === "benchmark"
                ? "Stop & Bench"
                : "Stop"
              : isProcessing
                ? "Working"
                : "Speak"}
          </span>
        </button>

        <div className="vx-transcript-box" aria-live="polite">
          <span className="vx-field-label">Original Recognized Transcript</span>
          <p className={`vx-transcript-text ${!recognizedText && !interimText ? "is-placeholder" : ""}`}>
            {transcriptDisplay}
          </p>
        </div>
      </div>

      <div className="vx-live-metrics" aria-label="Actual live speech telemetry">
        <div className="vx-metric-cell">
          <span className="vx-field-label">Engine</span>
          <strong>{activeEngineName ?? "--"}</strong>
        </div>
        <div className="vx-metric-cell">
          <span className="vx-field-label">Clip</span>
          <strong>{audioDurationSeconds !== null ? `${audioDurationSeconds.toFixed(2)}s` : "--"}</strong>
        </div>
        <div className="vx-metric-cell">
          <span className="vx-field-label">Latency</span>
          <strong>
            {transcriptionDurationMs !== null ? `${transcriptionDurationMs.toFixed(0)} ms` : "--"}
          </strong>
        </div>
        <div className="vx-metric-cell">
          <span className="vx-field-label">Confidence</span>
          <strong>
            {asrConfidence !== null && Number.isFinite(asrConfidence)
              ? `${Math.round(asrConfidence * 100)}%`
              : "Not measured"}
          </strong>
        </div>
      </div>

      {micSignalDbfs !== null && micSignalDbfs < -40 && (
        <div className="vx-info-banner" role="status">
          Low microphone input detected ({micSignalDbfs.toFixed(1)} dBFS); speak closer or check input gain.
        </div>
      )}

      {mode === "benchmark" && benchmarkResult && (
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
        </div>
      )}

      {errorMessage && (
        <div className="vx-error-banner" role="alert">
          <div>{errorMessage}</div>
          {canFallbackOffline && (
            <button
              type="button"
              className="vx-confirm-btn vx-fallback-btn"
              onClick={onFallbackToOffline}
            >
              Switch to Offline Engine
            </button>
          )}
        </div>
      )}
    </section>
  );
}
