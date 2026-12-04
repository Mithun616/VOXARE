import type {
  ActivityEvent,
  CommandParseResponse,
  MockArenaState,
  ParsedAction,
  ReferenceRegion,
  SampleCard,
  SampleScenario,
  ValidationEvaluation,
} from "../types/dashboard";

const CARD_META_MAP: Record<string, { elixirCost: number; category: "Troop" | "Spell" }> = {
  Arrows: { elixirCost: 3, category: "Spell" },
  Fireball: { elixirCost: 4, category: "Spell" },
  Zap: { elixirCost: 2, category: "Spell" },
  "Goblin Barrel": { elixirCost: 3, category: "Spell" },
  Giant: { elixirCost: 5, category: "Troop" },
  Minions: { elixirCost: 3, category: "Troop" },
  Musketeer: { elixirCost: 4, category: "Troop" },
  Knight: { elixirCost: 3, category: "Troop" },
  Archers: { elixirCost: 3, category: "Troop" },
  Valkyrie: { elixirCost: 4, category: "Troop" },
  "Mini P.E.K.K.A": { elixirCost: 4, category: "Troop" },
  "Hog Rider": { elixirCost: 4, category: "Troop" },
  "Baby Dragon": { elixirCost: 4, category: "Troop" },
  "Skeleton Army": { elixirCost: 3, category: "Troop" },
  Wizard: { elixirCost: 5, category: "Troop" },
  Prince: { elixirCost: 5, category: "Troop" },
  Witch: { elixirCost: 5, category: "Troop" },
  "P.E.K.K.A": { elixirCost: 7, category: "Troop" },
  Balloon: { elixirCost: 5, category: "Troop" },
  Bomber: { elixirCost: 2, category: "Troop" },
  Goblins: { elixirCost: 2, category: "Troop" },
  "Spear Goblins": { elixirCost: 2, category: "Troop" },
  Cannon: { elixirCost: 3, category: "Troop" },
  Tombstone: { elixirCost: 3, category: "Troop" },
  "Goblin Hut": { elixirCost: 5, category: "Troop" },
};

function toSampleCard(name: string, slotIndex: number): SampleCard {
  const meta = CARD_META_MAP[name] ?? { elixirCost: 3, category: "Troop" as const };
  return {
    slotIndex,
    name,
    elixirCost: meta.elixirCost,
    category: meta.category,
  };
}

export function buildScenarioFromArenaState(
  arena: MockArenaState,
  baseScenario: SampleScenario
): SampleScenario {
  return {
    ...baseScenario,
    id: "mock-arena-live",
    label: `VOXARE Mock Arena (${arena.elixir.toFixed(1)} Elixir)`,
    elixir: Number(arena.elixir.toFixed(1)),
    maxElixir: Number(arena.max_elixir),
    cards: arena.hand.map((cardName, idx) => toSampleCard(cardName, idx + 1)),
    nextCard: toSampleCard(arena.next_card, 0),
    notes: "Stateful in-memory VOXARE Mock Arena (safe simulation; live Clash Royale untouched).",
  };
}

/**
 * Manual Stage 1 reference regions measured from 720x1600 Clash Royale screenshots
 * (matching backend/vision/battlefield_preview.py). These are REFERENCE annotations,
 * not automatic computer-vision detections.
 */
export const BATTLEFIELD_REFERENCE_REGIONS: ReferenceRegion[] = [
  {
    id: "left_lane",
    label: "Left Lane (Ref)",
    category: "lane",
    normBox: [0.0972, 0.1188, 0.3611, 0.7188],
    uncertain: true,
    note: "Approximate left lane corridor",
  },
  {
    id: "right_lane",
    label: "Right Lane (Ref)",
    category: "lane",
    normBox: [0.6389, 0.1188, 0.9028, 0.7188],
    uncertain: true,
    note: "Approximate right lane corridor",
  },
  {
    id: "river",
    label: "River / Side Boundary",
    category: "boundary",
    normBox: [0.0667, 0.4375, 0.9333, 0.4563],
  },
  {
    id: "left_bridge",
    label: "Left Bridge (Ref)",
    category: "bridge",
    normBox: [0.1597, 0.4138, 0.2528, 0.4638],
  },
  {
    id: "right_bridge",
    label: "Right Bridge (Ref)",
    category: "bridge",
    normBox: [0.7472, 0.4138, 0.8403, 0.4638],
  },
  {
    id: "opp_king",
    label: "Opp. King Tower",
    category: "tower",
    normBox: [0.4167, 0.1094, 0.5833, 0.2156],
  },
  {
    id: "opp_left_princess",
    label: "Opp. Left Princess",
    category: "tower",
    normBox: [0.1458, 0.2, 0.2778, 0.275],
  },
  {
    id: "opp_right_princess",
    label: "Opp. Right Princess",
    category: "tower",
    normBox: [0.7222, 0.2062, 0.8542, 0.2656],
    uncertain: true,
    note: "Destroyed/rubble in sample screenshots",
  },
  {
    id: "player_left_princess",
    label: "Player Left Princess",
    category: "tower",
    normBox: [0.1458, 0.5594, 0.2778, 0.6406],
  },
  {
    id: "player_right_princess",
    label: "Player Right Princess",
    category: "tower",
    normBox: [0.7222, 0.5594, 0.8542, 0.6406],
  },
  {
    id: "player_king",
    label: "Player King Tower",
    category: "tower",
    normBox: [0.4167, 0.6188, 0.5833, 0.7188],
  },
];

export const SAMPLE_SCENARIOS: SampleScenario[] = [
  {
    id: "screen_01",
    label: "Sample 01 — Trainer Mike (8 Elixir)",
    screenshotPath: "/samples/game_screen_01.png",
    elixir: 8,
    maxElixir: 10,
    cards: [
      { slotIndex: 1, name: "Arrows", elixirCost: 3, category: "Spell" },
      { slotIndex: 2, name: "Fireball", elixirCost: 4, category: "Spell" },
      { slotIndex: 3, name: "Giant", elixirCost: 5, category: "Troop" },
      { slotIndex: 4, name: "Minions", elixirCost: 3, category: "Troop" },
    ],
    nextCard: { slotIndex: 0, name: "Musketeer", elixirCost: 4, category: "Troop" },
    notes: "Full HUD visible; opponent right princess tower destroyed.",
  },
  {
    id: "screen_02",
    label: "Sample 02 — Trainer Mike (4 Elixir)",
    screenshotPath: "/samples/game_screen_02.png",
    elixir: 4,
    maxElixir: 10,
    cards: [
      { slotIndex: 1, name: "Arrows", elixirCost: 3, category: "Spell" },
      { slotIndex: 2, name: "Mini P.E.K.K.A", elixirCost: 4, category: "Troop" },
      { slotIndex: 3, name: "Musketeer", elixirCost: 4, category: "Troop" },
      { slotIndex: 4, name: "Knight", elixirCost: 3, category: "Troop" },
    ],
    nextCard: { slotIndex: 0, name: "Archers", elixirCost: 3, category: "Troop" },
    notes: "2-crown banner & red opponent deploy zone visible.",
  },
  {
    id: "screen_03",
    label: "Sample 03 — Trainer Fikova (5 Elixir)",
    screenshotPath: "/samples/game_screen_03.png",
    elixir: 5,
    maxElixir: 10,
    cards: [
      { slotIndex: 1, name: "Minions", elixirCost: 3, category: "Troop" },
      { slotIndex: 2, name: "Archers", elixirCost: 3, category: "Troop" },
      { slotIndex: 3, name: "Giant", elixirCost: 5, category: "Troop" },
      { slotIndex: 4, name: "Knight", elixirCost: 3, category: "Troop" },
    ],
    nextCard: { slotIndex: 0, name: "Fireball", elixirCost: 4, category: "Spell" },
    notes: "Both opponent princess towers destroyed; clear rubble pads.",
  },
];

function mapActionToRegionId(action: ParsedAction): { id: string; label: string } {
  if (action.target_type === "bridge" && action.target_side === "left") {
    return { id: "left_bridge", label: "Left Bridge (Ref)" };
  }
  if (action.target_type === "bridge" && action.target_side === "right") {
    return { id: "right_bridge", label: "Right Bridge (Ref)" };
  }
  if (action.target_type === "lane" && action.target_side === "left") {
    return { id: "left_lane", label: "Left Lane (Ref)" };
  }
  if (action.target_type === "lane" && action.target_side === "right") {
    return { id: "right_lane", label: "Right Lane (Ref)" };
  }
  if (action.target_type === "tower" && action.target_side === "left") {
    return { id: "opp_left_princess", label: "Left Tower (Ref)" };
  }
  if (action.target_type === "tower" && action.target_side === "right") {
    return { id: "opp_right_princess", label: "Right Tower (Ref)" };
  }
  if (action.target_type === "tower" && action.target_side === "center") {
    return { id: "player_king", label: "King Tower (Ref)" };
  }
  if (action.target_type === "middle") {
    return { id: "river", label: "Middle / River (Ref)" };
  }
  return { id: "", label: action.target_phrase || "Unspecified" };
}

export function evaluateParsedCommand(
  parsed: CommandParseResponse | null,
  scenario: SampleScenario,
  correctionConfirmed: boolean
): ValidationEvaluation {
  if (!parsed || !parsed.original_transcript.trim()) {
    return {
      commandText: "",
      cardName: "—",
      targetRegionId: "",
      targetLabel: "—",
      hasCommand: false,
      isValid: false,
      statusLabel: "WAITING",
      reason: "Record a voice command to transcribe and parse it.",
      suggestedAction: "No command recorded yet (game execution not implemented).",
    };
  }

  const primary = parsed.actions[0];
  if (!primary || parsed.status === "unrecognized") {
    return {
      commandText: parsed.original_transcript,
      cardName: "Unrecognized",
      targetRegionId: "",
      targetLabel: "—",
      hasCommand: true,
      isValid: false,
      statusLabel: "INVALID (ADVISORY)",
      reason: parsed.message,
      suggestedAction: "Rephrase command with a card name and arena target.",
    };
  }

  const region = mapActionToRegionId(primary);

  if (parsed.confirmation_required && !correctionConfirmed) {
    return {
      commandText: parsed.original_transcript,
      cardName: primary.card ?? "Missing",
      targetRegionId: region.id,
      targetLabel: region.label,
      hasCommand: true,
      isValid: false,
      statusLabel: "NEEDS CONFIRMATION",
      reason: parsed.message,
      suggestedAction: parsed.proposed_transcript
        ? `Confirm proposed interpretation ("${parsed.proposed_transcript}") before proceeding.`
        : "Clarify or re-record command; unconfirmed ambiguous transcripts are never executed.",
    };
  }

  if (primary.action === "save_elixir") {
    return {
      commandText: parsed.proposed_transcript ?? parsed.original_transcript,
      cardName: "Hold / Save Elixir",
      targetRegionId: "",
      targetLabel: "None",
      hasCommand: true,
      isValid: true,
      statusLabel: "VALID (ADVISORY)",
      reason: `Parsed save-elixir instruction against ${scenario.elixir} sample elixir.`,
      suggestedAction: "Advisory: Hold card deployment and accumulate elixir (no live control).",
    };
  }

  const cardName = primary.card ?? "Unknown";
  const matchedCard = scenario.cards.find(
    (card) => card.name.toLowerCase() === cardName.toLowerCase()
  );

  if (!matchedCard) {
    return {
      commandText: parsed.proposed_transcript ?? parsed.original_transcript,
      cardName,
      targetRegionId: region.id,
      targetLabel: region.label,
      hasCommand: true,
      isValid: false,
      statusLabel: "INVALID (ADVISORY)",
      reason: `Card "${cardName}" is not in the 4-card sample hand for ${scenario.label}.`,
      suggestedAction: `Advisory hold — available sample cards: ${scenario.cards
        .map((c) => c.name)
        .join(", ")}.`,
    };
  }

  if (scenario.elixir < matchedCard.elixirCost) {
    return {
      commandText: parsed.proposed_transcript ?? parsed.original_transcript,
      cardName: matchedCard.name,
      targetRegionId: region.id,
      targetLabel: region.label,
      hasCommand: true,
      isValid: false,
      statusLabel: "INVALID (ADVISORY)",
      reason: `Insufficient sample elixir (${scenario.elixir} available, ${matchedCard.elixirCost} required).`,
      suggestedAction: `Advisory hold — wait for +${matchedCard.elixirCost - scenario.elixir} elixir.`,
    };
  }

  return {
    commandText: parsed.proposed_transcript ?? parsed.original_transcript,
    cardName: matchedCard.name,
    targetRegionId: region.id,
    targetLabel: region.label,
    hasCommand: true,
    isValid: true,
    statusLabel: "VALID (ADVISORY)",
    reason: `${matchedCard.name} is in sample Slot ${matchedCard.slotIndex} (${matchedCard.elixirCost} of ${scenario.elixir} sample elixir).`,
    suggestedAction: `Advisory preview: ${matchedCard.name} → ${region.label} (no live game execution).`,
  };
}

export const INITIAL_ACTIVITY_LOG: ActivityEvent[] = [
  {
    id: "evt-1",
    timestamp: "Ready",
    category: "system",
    message: "Companion UI ready. Choose Transcribe or Benchmark and record real audio.",
  },
  {
    id: "evt-2",
    timestamp: "Ready",
    category: "vision",
    message: "Loaded sample screenshot reference layout (game_screen_01.png, 720×1600).",
  },
];
