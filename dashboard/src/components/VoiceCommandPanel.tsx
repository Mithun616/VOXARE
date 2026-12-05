import { useState } from "react";
import type {
  BackendStatus,
  BiasingStatus,
  LanguagePackStatus,
  ParserErrorInfo,
  SpeechEnginesResponse,
  SpeechLocaleChoice,
  SpeechRecognitionMode,
  TranscribeEngineChoice,
  VoiceCaptureState,
} from "../types/dashboard";
import type { AudioInputDeviceOption } from "../utils/audioRecorder";
import { WaveformVisualizer } from "./WaveformVisualizer";

interface VoiceCommandPanelProps {
  engineChoice: TranscribeEngineChoice;
  speechLocale: SpeechLocaleChoice;
  speechMode: SpeechRecognitionMode;
  webSpeechSupported: boolean;
  biasingStatus: BiasingStatus;
  languagePackStatus: LanguagePackStatus;
  installingPack: boolean;
  availableMics: AudioInputDeviceOption[];
  selectedMicId: string;
  captureState: VoiceCaptureState;
  waveformLevels: number[];
  recordingSeconds: number;
  activeEngineName: string | null;
  interimText: string;
  recognizedText: string;
  errorMessage: string | null;
  speechNotice: string | null;
  soundMuted: boolean;
  parserError: ParserErrorInfo | null;
  canFallbackOffline: boolean;
  micSignalDbfs: number | null;
  micPeakDbfs: number | null;
  micClippedSamples: number | null;
  transcriptionDurationMs: number | null;
  audioDurationSeconds: number | null;
  asrConfidence: number | null;
  backendStatus: BackendStatus;
  enginesInfo: SpeechEnginesResponse | null;
  onEngineChoiceChange: (engine: TranscribeEngineChoice) => void;
  onSpeechLocaleChange: (locale: SpeechLocaleChoice) => void;
  onSpeechModeChange: (mode: SpeechRecognitionMode) => void;
  onInstallLanguagePack: () => void;
  onSelectedMicChange: (deviceId: string) => void;
  onRefreshMics: () => void;
  onFallbackToOffline: () => void;
  onFallbackToEnUs: () => void;
  onToggleSoundMute: () => void;
  onSubmitTypedCommand: (text: string) => void;
  onStartRecording: () => void;
  onStopRecording: () => void;
}

function formatBiasingBadge(status: BiasingStatus): { label: string; className: string } {
  switch (status) {
    case "on-device-biasing-active":
      return { label: "On-device + biasing active", className: "is-ready" };
    case "server-biasing-inactive":
      return { label: "Server-based, biasing inactive", className: "is-missing" };
    default:
      return { label: "Biasing unsupported", className: "is-missing" };
  }
}

export function VoiceCommandPanel({
  engineChoice,
  speechLocale,
  speechMode,
  webSpeechSupported,
  biasingStatus,
  languagePackStatus,
  installingPack,
  availableMics,
  selectedMicId,
  captureState,
  waveformLevels,
  recordingSeconds,
  activeEngineName,
  interimText,
  recognizedText,
  errorMessage,
  speechNotice,
  soundMuted,
  parserError,
  canFallbackOffline,
  micSignalDbfs,
  micPeakDbfs,
  micClippedSamples,
  transcriptionDurationMs,
  audioDurationSeconds,
  asrConfidence,
  backendStatus,
  enginesInfo,
  onEngineChoiceChange,
  onSpeechLocaleChange,
  onSpeechModeChange,
  onInstallLanguagePack,
  onSelectedMicChange,
  onRefreshMics,
  onFallbackToOffline,
  onFallbackToEnUs,
  onToggleSoundMute,
  onSubmitTypedCommand,
  onStartRecording,
  onStopRecording,
}: VoiceCommandPanelProps) {
  const [typedDraft, setTypedDraft] = useState("");
  const isListening = captureState === "listening";
  const isProcessing = captureState === "processing";

  const stateLabel =
    captureState === "listening"
      ? `Listening (${recordingSeconds.toFixed(1)}s)`
      : captureState === "processing"
        ? "Processing..."
        : captureState === "error"
          ? "Error"
          : recognizedText
            ? "Ready"
            : "Idle";

  const biasingBadge = formatBiasingBadge(biasingStatus);
  const showServerPrivacyNote =
    engineChoice === "web-speech" &&
    (speechMode === "server-default" || biasingStatus === "server-biasing-inactive");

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
      : engineChoice === "web-speech"
        ? `Listening (${speechLocale})... speak your command.`
        : "Listening... speak your command, then press Stop."
    : isProcessing
      ? "Processing speech..."
      : recognizedText
        ? `"${recognizedText}"`
        : "Speak your command.";

  return (
    <section className="vx-voice-section" aria-labelledby="vx-voice-heading">
      <div className="vx-section-header">
        <h2 id="vx-voice-heading" className="vx-section-title">
          Voice Assistant
        </h2>
        <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
          <button
            type="button"
            className="vx-inline-action-btn"
            onClick={onToggleSoundMute}
            aria-pressed={soundMuted}
            aria-label={soundMuted ? "Unmute sound feedback" : "Mute sound feedback"}
          >
            {soundMuted ? "Sound: Muted" : "Sound: On"}
          </button>
          <span className={`vx-state-chip state-${captureState}`} role="status" aria-live="polite">
            {stateLabel}
          </span>
        </div>
      </div>

      <div className="vx-mic-hero">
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
            {isListening ? "Stop" : isProcessing ? "Working" : "Speak"}
          </span>
        </button>

        <WaveformVisualizer
          captureState={captureState}
          levels={waveformLevels}
          recordingSeconds={recordingSeconds}
        />
      </div>

      {engineChoice === "web-speech" && (
        <div className="vx-biasing-status-row" aria-label="Speech biasing mode status">
          <span className={`vx-eng-pill ${biasingBadge.className}`} role="status">
            {biasingBadge.label}
          </span>
          {languagePackStatus === "downloadable" && (
            <button
              type="button"
              className="vx-inline-action-btn"
              onClick={onInstallLanguagePack}
              disabled={installingPack || isListening || isProcessing}
            >
              {installingPack ? "Installing..." : `Install ${speechLocale} Pack`}
            </button>
          )}
        </div>
      )}

      {showServerPrivacyNote && (
        <p className="vx-privacy-note">
          Server-based Web Speech sends microphone audio to your browser vendor&apos;s speech service and is not offline.
        </p>
      )}

      <div className="vx-transcript-box" aria-live="polite">
        <span className="vx-field-label">Raw Recognized Transcript</span>
        <p className={`vx-transcript-text ${!recognizedText && !interimText ? "is-placeholder" : ""}`}>
          {transcriptDisplay}
        </p>
      </div>

      <form
        className="vx-typed-fallback-form"
        onSubmit={(e) => {
          e.preventDefault();
          const cleaned = typedDraft.trim();
          if (!cleaned) return;
          onSubmitTypedCommand(cleaned);
          setTypedDraft("");
        }}
      >
        <label className="vx-field-label" htmlFor="vx-typed-command">
          Typed Command Fallback
        </label>
        <div className="vx-engine-select-row">
          <input
            id="vx-typed-command"
            type="text"
            className="vx-text-input"
            value={typedDraft}
            onChange={(e) => setTypedDraft(e.target.value)}
            placeholder='Type command (e.g. "Play Giant at left bridge")'
            disabled={isListening || isProcessing}
            maxLength={500}
          />
          <button
            type="submit"
            className="vx-reset-btn"
            disabled={isListening || isProcessing || !typedDraft.trim()}
          >
            Submit Typed
          </button>
        </div>
      </form>

      {speechNotice && (
        <div className="vx-info-banner" role="status">
          <div>{speechNotice}</div>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 8, marginTop: 6 }}>
            <button type="button" className="vx-inline-action-btn" onClick={onFallbackToEnUs}>
              Switch to Web Speech (en-US)
            </button>
            {canFallbackOffline && (
              <button type="button" className="vx-inline-action-btn" onClick={onFallbackToOffline}>
                Switch to Offline Engine
              </button>
            )}
          </div>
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

      {micSignalDbfs !== null && micSignalDbfs < -40 && (
        <div className="vx-info-banner" role="status">
          Low microphone input detected ({micSignalDbfs.toFixed(1)} dBFS RMS); speak closer or raise input gain.
        </div>
      )}

      {micClippedSamples !== null && micClippedSamples > 0 && (
        <div className="vx-info-banner" role="status">
          Audio clipping detected ({micClippedSamples} clipped samples{micPeakDbfs !== null ? `, peak ${micPeakDbfs.toFixed(1)} dBFS` : ""}); lower mic gain slightly.
        </div>
      )}

      <details className="vx-diagnostics-details">
        <summary className="vx-diagnostics-summary">
          <span>Diagnostics &amp; Engine</span>
          <span className="vx-diagnostics-meta">
            {activeEngineName ?? (engineChoice === "web-speech" ? `Web Speech (${speechLocale})` : engineChoice)}
          </span>
        </summary>

        <div className="vx-diagnostics-body">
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
                    ? "Browser Web Speech API (Default)"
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
                  <option value="en-US">en-US (Default)</option>
                  <option value="en-IN">en-IN</option>
                </select>
              )}
            </div>
          </div>

          {engineChoice === "web-speech" && (
            <div className="vx-engine-picker">
              <label className="vx-field-label" htmlFor="vx-speech-mode-select">
                Web Speech Recognition Mode
              </label>
              <select
                id="vx-speech-mode-select"
                className="vx-select vx-select-full"
                aria-label="Web Speech recognition mode"
                value={speechMode}
                onChange={(e) => onSpeechModeChange(e.target.value as SpeechRecognitionMode)}
                disabled={isListening || isProcessing}
              >
                <option value="on-device-preferred">
                  On-device + biasing (preferred)
                </option>
                <option value="server-default">
                  Server-based (default, no biasing)
                </option>
              </select>
            </div>
          )}

          <div className="vx-engine-picker">
            <label className="vx-field-label" htmlFor="vx-mic-device-select">
              Microphone Device
            </label>
            <div className="vx-engine-select-row">
              <select
                id="vx-mic-device-select"
                className="vx-select vx-select-full"
                aria-label="Microphone input device"
                value={selectedMicId}
                onChange={(e) => onSelectedMicChange(e.target.value)}
                disabled={isListening || isProcessing}
              >
                <option value="">System Default Microphone</option>
                {availableMics.map((mic) => (
                  <option key={mic.deviceId} value={mic.deviceId}>
                    {mic.label}
                  </option>
                ))}
              </select>
              <button
                type="button"
                className="vx-icon-btn"
                onClick={onRefreshMics}
                disabled={isListening || isProcessing}
                title="Refresh microphone devices"
                aria-label="Refresh microphone devices"
              >
                ↻
              </button>
            </div>
          </div>

          <div className="vx-live-metrics" aria-label="Actual live speech telemetry">
            <div className="vx-metric-cell">
              <span className="vx-field-label">Engine</span>
              <strong>{activeEngineName ?? "Not run yet"}</strong>
            </div>
            <div className="vx-metric-cell">
              <span className="vx-field-label">Clip</span>
              <strong>{audioDurationSeconds !== null ? `${audioDurationSeconds.toFixed(2)}s` : "Not recorded"}</strong>
            </div>
            <div className="vx-metric-cell">
              <span className="vx-field-label">Latency</span>
              <strong>
                {transcriptionDurationMs !== null ? `${transcriptionDurationMs.toFixed(0)} ms` : "Not measured"}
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
            <div className="vx-metric-cell">
              <span className="vx-field-label">Biasing</span>
              <strong>{biasingBadge.label}</strong>
            </div>
            <div className="vx-metric-cell">
              <span className="vx-field-label">Lang Pack</span>
              <strong>{languagePackStatus}</strong>
            </div>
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
      </details>
    </section>
  );
}
