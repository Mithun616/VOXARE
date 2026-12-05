export type BackendStatus = "checking" | "connected" | "disconnected";

export type VoiceCaptureState = "idle" | "listening" | "processing" | "error";

export type VoiceMode = "transcribe" | "benchmark";

export type WorkspaceView = "arena" | "benchmark" | "vision";

export type ArenaSurface = "arena" | "screenshot";

export interface ParserErrorInfo {
  friendly: string;
  technical: string;
}

export type TranscribeEngineChoice = "auto" | "faster-whisper" | "vosk" | "web-speech";

export type SpeechLocaleChoice = "en-US" | "en-IN";

export type SpeechRecognitionMode = "on-device-preferred" | "server-default";

export type BiasingStatus =
  | "on-device-biasing-active"
  | "server-biasing-inactive"
  | "unsupported";

export type LanguagePackStatus =
  | "available"
  | "downloadable"
  | "downloading"
  | "unavailable"
  | "unsupported";

export type ExecutionMode = "mock_arena" | "advisory_only";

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

export interface HardwareInfo {
  cpu: string;
  cpu_cores: number;
  cuda_available: boolean;
  cuda_device_count: number;
}

export interface EngineSummary {
  engine: string;
  status: SpeechEngineStatus;
  model_name: string;
  device: string;
  compute_type: string;
  ready: boolean;
  model_load_ms: number | null;
  message: string;
}

export interface SpeechEnginesResponse {
  hardware: HardwareInfo;
  engines: EngineSummary[];
}

export interface TranscriptionResponse {
  status:
    | "success"
    | "empty_audio"
    | "invalid_audio"
    | "model_missing"
    | "engine_unavailable"
    | "no_speech_detected"
    | "transcription_failed";
  text: string;
  engine: string;
  confidence: number | null;
  duration_ms: number;
  audio_duration_seconds: number;
  error_code?: string | null;
  message: string;
}

export interface EngineBenchmarkResult {
  engine: string;
  status: TranscriptionResponse["status"];
  raw_transcript: string;
  normalized_transcript: string;
  wer: number | null;
  exact_match: boolean | null;
  card_match: boolean | null;
  lane_match: boolean | null;
  location_match: boolean | null;
  action_match: boolean | null;
  confidence: number | null;
  latency_ms: number;
  model_load_ms: number | null;
  device: string;
  compute_type: string;
  error_code?: string | null;
  error_message: string | null;
}

export interface BenchmarkResponse {
  expected_transcript: string;
  audio_duration_seconds: number;
  audio_diagnostics?: Record<string, number> | null;
  saved_sample_path: string | null;
  hardware: HardwareInfo;
  results: EngineBenchmarkResult[];
  summary_note: string;
}

export interface ParsedAction {
  action: "deploy" | "save_elixir" | "unknown";
  card: string | null;
  target_type: "bridge" | "lane" | "tower" | "middle" | "unknown";
  target_side: "left" | "right" | "center" | "unknown";
  target_phrase: string | null;
  confidence: number;
  notes: string;
}

export interface TranscriptCorrection {
  original_phrase: string;
  proposed_phrase: string;
  reason: string;
  ambiguous: boolean;
}

export interface CommandParseResponse {
  original_transcript: string;
  proposed_transcript: string | null;
  suggested_interpretation?: string | null;
  actions: ParsedAction[];
  corrections: TranscriptCorrection[];
  asr_confidence: number | null;
  confirmation_required: boolean;
  executable: boolean;
  status: "parsed" | "needs_confirmation" | "ambiguous" | "unrecognized";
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
  statusLabel: "WAITING" | "VALID (ADVISORY)" | "NEEDS CONFIRMATION" | "INVALID (ADVISORY)";
  reason: string;
  suggestedAction: string;
}

export interface ActivityEvent {
  id: string;
  timestamp: string;
  category: "system" | "voice" | "validation" | "vision";
  message: string;
}

export interface ActionValidationDetail {
  step_index: number;
  action: "deploy" | "save_elixir" | "unknown";
  card: string | null;
  card_cost: number | null;
  target_type: "bridge" | "lane" | "tower" | "middle" | "unknown";
  target_side: "left" | "right" | "center" | "unknown";
  valid: boolean;
  reason: string;
  projected_elixir_after: number | null;
}

export interface DecisionResult {
  valid: boolean;
  execution_mode: ExecutionMode;
  stale_state: boolean;
  confirmation_required: boolean;
  overall_reason: string;
  action_details: ActionValidationDetail[];
  projected_elixir: number;
}

export interface ArenaActionRecord {
  action_id: number;
  timestamp_utc: string;
  mode: ExecutionMode;
  card: string | null;
  card_cost: number;
  target_type: "bridge" | "lane" | "tower" | "middle" | "unknown";
  target_side: "left" | "right" | "center" | "unknown";
  status: string;
  message: string;
}

export interface MockArenaState {
  hand: string[];
  next_card: string;
  deck_cycle: string[];
  elixir: number;
  max_elixir: number;
  enemy_left_princess_down: boolean;
  enemy_right_princess_down: boolean;
  updated_at_ms: number;
  action_history: ArenaActionRecord[];
}

export interface StageLatencyMetrics {
  parse_ms: number;
  validate_ms: number;
  execute_ms: number;
  total_ms: number;
}

export interface ExecutionOutcome {
  execution_mode: ExecutionMode;
  executed: boolean;
  blocked_by_safety_policy: boolean;
  decision: DecisionResult;
  records: ArenaActionRecord[];
  arena_state: MockArenaState | null;
  stage_latency_ms?: StageLatencyMetrics | null;
  message: string;
}

export interface HumanEvalLocaleRun {
  id: string;
  recordedAtUtc: string;
  localeOrEngine: string;
  expectedTranscript: string;
  rawTranscript: string;
  alternatives: string[];
  latencyMs: number;
  confidence: number | null;
  biasingApplied: boolean;
  failed: boolean;
  error: string | null;
}

export interface YoloBoundingBox {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

export interface YoloCardDetection {
  class_name: string;
  class_id: number;
  confidence: number;
  bbox: YoloBoundingBox;
}

export interface YoloModelStatusResponse {
  available: boolean;
  model: string;
  model_path: string;
  provider: string;
  num_classes: number | null;
  input_size: [number, number];
  message: string;
  httpStatus?: number;
}

export interface CardDetectionResponse {
  success: boolean;
  model: string;
  model_status: string;
  image_width: number;
  image_height: number;
  preprocess_ms: number;
  inference_ms: number;
  postprocess_ms: number;
  total_ms: number;
  conf_threshold: number;
  iou_threshold: number;
  detections: YoloCardDetection[];
  message: string;
}

export interface MatchedVisualObject {
  class_name: string;
  class_id: number;
  detection_confidence: number;
  bbox: YoloBoundingBox;
  spatial_region: string;
  horizontal_side: string;
  match_kind: string;
}

export interface FusionLatencyMetrics {
  vision_ms: number;
  parse_ms: number;
  fusion_ms: number;
  total_ms: number;
}

export interface FusionAnalysisResponse {
  success: boolean;
  original_transcript: string;
  is_final_transcript: boolean;
  speech_confidence: number | null;
  detection_confidence: number | null;
  intent_kind: string;
  parsed_command: CommandParseResponse | null;
  vision_summary: CardDetectionResponse;
  relevant_detections: MatchedVisualObject[];
  context_match_status: string;
  ambiguity_status: string;
  command_validation_status: string;
  validation_explanation: string;
  confirmation_required: boolean;
  executable_in_mock_arena: boolean;
  execution_mode: ExecutionMode;
  stage_latency_ms: FusionLatencyMetrics;
}

export interface HandSlotSuggestion {
  slot: string;
  configured_card: string;
  suggested_card: string | null;
  suggestion_confidence: number | null;
  active_card: string;
}

export interface ClickLogEntry {
  timestamp_utc: string;
  region: string;
  x: number;
  y: number;
  card: string | null;
  command_transcript: string;
}

export interface CoordRegion {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface GameStateResponse {
  running: boolean;
  target_url: string;
  control_enabled: boolean;
  calibrated: boolean;
  browser_available: boolean;
  image_width: number | null;
  image_height: number | null;
  frame_b64: string | null;
  detections: YoloCardDetection[];
  elixir_approximate: number | null;
  elixir_is_approximate: boolean;
  hand_slots: HandSlotSuggestion[];
  region_boxes?: Record<string, CoordRegion>;
  whitelisted_regions: string[];
  capture_ms: number | null;
  vision_ms: number | null;
  total_ms: number | null;
  click_log: ClickLogEntry[];
  message: string;
}

export interface GameCommandResponse {
  status: string;
  executed: boolean;
  control_enabled: boolean;
  confirmation_required: boolean;
  original_transcript: string;
  parsed_action: string | null;
  card: string | null;
  slot_used: string | null;
  target_region: string | null;
  elixir_approximate: number | null;
  elixir_cost: number | null;
  parse_ms: number;
  total_ms: number;
  clicks_sent: ClickLogEntry[];
  suggested_slot_mapping: Record<string, string>;
  message: string;
}
