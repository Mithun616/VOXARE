export type BackendStatus = "checking" | "connected" | "disconnected";

export type VoiceCaptureState = "idle" | "listening" | "processing" | "error";

export type SpeechEngineStatus = "ready" | "model_missing" | "engine_unavailable" | "unknown";

export interface HealthResponse {
  status: string;
  service: string;
  version: string;
  environment: string;
}

export interface SpeechHealthResponse {
  engine: string;
  status: SpeechEngineStatus;
  model_configured: boolean;
  model_path: string;
  message: string;
}

export interface TranscriptionResponse {
  status:
    | "success"
    | "empty_audio"
    | "invalid_audio"
    | "model_missing"
    | "no_speech_detected"
    | "transcription_failed";
  text: string;
  engine: string;
  duration_ms: number;
  audio_duration_seconds: number;
  message: string;
}

export interface SampleCard {
  slotIndex: number;
  name: string;
  elixirCost: number;
  category: "Troop" | "Spell";
}

export type RegionCategory = "lane" | "bridge" | "boundary" | "tower";

export interface ReferenceRegion {
  id: string;
  label: string;
  category: RegionCategory;
  /** Normalized [x1, y1, x2, y2] bounds from Stage 1 manual reference annotations (720x1600). */
  normBox: [number, number, number, number];
  uncertain?: boolean;
  note?: string;
}

export interface SampleScenario {
  id: string;
  label: string;
  screenshotPath: string;
  elixir: number;
  maxElixir: number;
  cards: SampleCard[];
  nextCard: SampleCard;
  notes: string;
}

export interface ValidationEvaluation {
  commandText: string;
  cardName: string;
  targetRegionId: string;
  targetLabel: string;
  hasCommand: boolean;
  isValid: boolean;
  statusLabel: "WAITING" | "VALID (DEMO PREVIEW)" | "INVALID (DEMO PREVIEW)";
  reason: string;
  suggestedAction: string;
}

export interface ActivityEvent {
  id: string;
  timestamp: string;
  category: "system" | "voice" | "validation" | "vision";
  message: string;
}
