export type BackendStatus = "checking" | "connected" | "disconnected";

export interface HealthResponse {
  status: string;
  service: string;
  version: string;
  environment: string;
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

export interface SimulatedCommandPreset {
  id: string;
  spokenText: string;
  cardName: string;
  cardCost: number;
  targetRegionId: string;
  targetLabel: string;
}

export interface ValidationEvaluation {
  commandText: string;
  cardName: string;
  targetRegionId: string;
  targetLabel: string;
  isValid: boolean;
  statusLabel: "VALID (SIMULATED)" | "INVALID (SIMULATED)";
  reason: string;
  suggestedAction: string;
}

export interface ActivityEvent {
  id: string;
  timestamp: string;
  category: "system" | "voice" | "validation" | "vision";
  message: string;
}
