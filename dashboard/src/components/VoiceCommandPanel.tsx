import type {
  BackendStatus,
  SpeechHealthResponse,
  VoiceCaptureState,
} from "../types/dashboard";

interface VoiceCommandPanelProps {
  captureState: VoiceCaptureState;
  recognizedText: string;
  errorMessage: string | null;
  transcriptionDurationMs: number | null;
  audioDurationSeconds: number | null;
  backendStatus: BackendStatus;
  speechHealth: SpeechHealthResponse | null;
  onStartRecording: () => void;
  onStopRecording: () => void;
}

export function VoiceCommandPanel({
  captureState,
  recognizedText,
  errorMessage,
  transcriptionDurationMs,
  audioDurationSeconds,
  backendStatus,
  speechHealth,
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

  const engineBadge =
    backendStatus !== "connected"
      ? "Backend Offline"
      : speechHealth?.status === "ready"
        ? "Vosk Ready"
        : speechHealth?.status === "model_missing"
          ? "Model Missing"
          : "Speech Check";

  const engineClass =
    backendStatus === "connected" && speechHealth?.status === "ready"
      ? "vx-tag-cyan"
      : "vx-tag-warn";

  const handleMicClick = () => {
    if (isProcessing) return;
    if (isListening) {
      onStopRecording();
    } else {
      onStartRecording();
    }
  };

  return (
    <section className="vx-panel">
      <div className="vx-panel-header">
        <div className="vx-panel-heading">
          <h2 className="vx-panel-title">Voice Command</h2>
          <span className={`vx-tag ${engineClass}`}>{engineBadge}</span>
        </div>
        <span className={`vx-state-chip state-${captureState}`}>{stateLabel}</span>
      </div>

      <div className="vx-mic-row">
        <button
          type="button"
          className={`vx-mic-button state-${captureState}`}
          onClick={handleMicClick}
          disabled={isProcessing}
          aria-pressed={isListening}
          aria-label={isListening ? "Stop recording and transcribe" : "Start microphone recording"}
        >
          <span className="vx-mic-ring" aria-hidden="true" />
          <svg
            viewBox="0 0 24 24"
            width="26"
            height="26"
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
            {isListening ? "Stop & Send" : isProcessing ? "Transcribing" : "Start Mic"}
          </span>
        </button>

        <div className="vx-transcript-box">
          <span className="vx-field-label">Recognized Speech (Offline STT)</span>
          <p className={`vx-transcript-text ${!recognizedText ? "is-placeholder" : ""}`}>
            {isListening
              ? "Recording microphone audio... click Stop & Send when finished."
              : isProcessing
                ? "Running offline speech recognition..."
                : recognizedText
                  ? `"${recognizedText}"`
                  : "Press Start Mic, speak a command, then press Stop & Send."}
          </p>
        </div>
      </div>

      {(transcriptionDurationMs !== null || audioDurationSeconds !== null) && (
        <div className="vx-speech-meta">
          <span>
            Engine: <strong>{speechHealth?.engine ?? "vosk"}</strong>
          </span>
          {audioDurationSeconds !== null && (
            <span>
              Clip: <strong>{audioDurationSeconds.toFixed(2)}s</strong>
            </span>
          )}
          {transcriptionDurationMs !== null && (
            <span>
              STT Latency: <strong>{transcriptionDurationMs.toFixed(0)} ms</strong>
            </span>
          )}
        </div>
      )}

      {errorMessage && (
        <div className="vx-error-banner" role="alert">
          {errorMessage}
        </div>
      )}

      {!errorMessage && backendStatus === "connected" && speechHealth?.status === "model_missing" && (
        <div className="vx-info-banner">
          Offline Vosk model not installed under <code>{speechHealth.model_path}</code>. See{" "}
          <code>README.md</code> to download and extract a model before transcribing.
        </div>
      )}
    </section>
  );
}
