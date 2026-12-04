import type {
  ActivityEvent,
  ReferenceRegion,
  SampleScenario,
  ValidationEvaluation,
} from "../types/dashboard";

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

/**
 * Sample hand/elixir scenarios populated from the three inspected screenshots
 * in assets/screenshots/. Clearly labeled as sample demonstration data.
 */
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

const KNOWN_CARD_ALIASES: Array<{ match: string; canonical: string }> = [
  { match: "mini pekka", canonical: "Mini P.E.K.K.A" },
  { match: "mini p.e.k.k.a", canonical: "Mini P.E.K.K.A" },
  { match: "fireball", canonical: "Fireball" },
  { match: "arrows", canonical: "Arrows" },
  { match: "giant", canonical: "Giant" },
  { match: "minions", canonical: "Minions" },
  { match: "musketeer", canonical: "Musketeer" },
  { match: "knight", canonical: "Knight" },
  { match: "archers", canonical: "Archers" },
  { match: "valkyrie", canonical: "Valkyrie" },
];

const KNOWN_REGION_KEYWORDS: Array<{ match: string; regionId: string; label: string }> = [
  { match: "left bridge", regionId: "left_bridge", label: "Left Bridge (Ref)" },
  { match: "right bridge", regionId: "right_bridge", label: "Right Bridge (Ref)" },
  { match: "left lane", regionId: "left_lane", label: "Left Lane (Ref)" },
  { match: "right lane", regionId: "right_lane", label: "Right Lane (Ref)" },
  { match: "middle", regionId: "river", label: "Middle / River (Ref)" },
  { match: "river", regionId: "river", label: "River / Side Boundary" },
  { match: "left", regionId: "left_lane", label: "Left Lane (Ref)" },
  { match: "right", regionId: "right_lane", label: "Right Lane (Ref)" },
];

/**
 * Local demonstration preview matching real recognized speech text against
 * sample hand/elixir state until Milestone 3/4 NLP & engine modules are built.
 */
export function evaluateRecognizedTranscript(
  transcript: string,
  scenario: SampleScenario
): ValidationEvaluation {
  const cleaned = transcript.trim();
  if (!cleaned) {
    return {
      commandText: "",
      cardName: "—",
      targetRegionId: "",
      targetLabel: "—",
      hasCommand: false,
      isValid: false,
      statusLabel: "WAITING",
      reason: "Record a voice command using the microphone to evaluate against the sample hand.",
      suggestedAction: "No command captured yet (full NLP & decision engine pending in later milestones).",
    };
  }

  const lower = cleaned.toLowerCase();
  const cardHit = KNOWN_CARD_ALIASES.find((item) => lower.includes(item.match));
  const regionHit = KNOWN_REGION_KEYWORDS.find((item) => lower.includes(item.match));

  if (!cardHit) {
    return {
      commandText: cleaned,
      cardName: "Unrecognized",
      targetRegionId: regionHit?.regionId ?? "",
      targetLabel: regionHit?.label ?? "Unspecified",
      hasCommand: true,
      isValid: false,
      statusLabel: "INVALID (DEMO PREVIEW)",
      reason: `No known sample card name found in "${cleaned}".`,
      suggestedAction: `Try mentioning an active sample card (${scenario.cards
        .map((c) => c.name)
        .join(", ")}).`,
    };
  }

  const matchedCard = scenario.cards.find(
    (card) => card.name.toLowerCase() === cardHit.canonical.toLowerCase()
  );

  if (!matchedCard) {
    return {
      commandText: cleaned,
      cardName: cardHit.canonical,
      targetRegionId: regionHit?.regionId ?? "",
      targetLabel: regionHit?.label ?? "Unspecified",
      hasCommand: true,
      isValid: false,
      statusLabel: "INVALID (DEMO PREVIEW)",
      reason: `Card "${cardHit.canonical}" is not in the 4-card sample hand for ${scenario.label}.`,
      suggestedAction: `Hold action — available sample cards: ${scenario.cards
        .map((c) => c.name)
        .join(", ")}.`,
    };
  }

  if (scenario.elixir < matchedCard.elixirCost) {
    return {
      commandText: cleaned,
      cardName: matchedCard.name,
      targetRegionId: regionHit?.regionId ?? "",
      targetLabel: regionHit?.label ?? "Unspecified",
      hasCommand: true,
      isValid: false,
      statusLabel: "INVALID (DEMO PREVIEW)",
      reason: `Insufficient sample elixir (${scenario.elixir} available, ${matchedCard.elixirCost} required for ${matchedCard.name}).`,
      suggestedAction: `Wait for +${matchedCard.elixirCost - scenario.elixir} elixir.`,
    };
  }

  const targetLabel = regionHit?.label ?? "Arena (Unspecified Region)";
  return {
    commandText: cleaned,
    cardName: matchedCard.name,
    targetRegionId: regionHit?.regionId ?? "",
    targetLabel,
    hasCommand: true,
    isValid: true,
    statusLabel: "VALID (DEMO PREVIEW)",
    reason: `${matchedCard.name} is in sample Slot ${matchedCard.slotIndex} (${matchedCard.elixirCost} of ${scenario.elixir} sample elixir).`,
    suggestedAction: `Advisory preview: ${matchedCard.name} → ${targetLabel}. Remaining sample elixir: ${
      scenario.elixir - matchedCard.elixirCost
    }.`,
  };
}

export const INITIAL_ACTIVITY_LOG: ActivityEvent[] = [
  {
    id: "evt-1",
    timestamp: "Ready",
    category: "system",
    message: "Companion UI loaded. Use the microphone button to record real speech.",
  },
  {
    id: "evt-2",
    timestamp: "Ready",
    category: "vision",
    message: "Loaded sample screenshot reference layout (game_screen_01.png, 720×1600).",
  },
];
