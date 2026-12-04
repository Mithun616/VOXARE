import type {
  ActivityEvent,
  ReferenceRegion,
  SampleScenario,
  SimulatedCommandPreset,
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

export const SIMULATED_COMMAND_PRESETS: SimulatedCommandPreset[] = [
  {
    id: "cmd_fireball_right_bridge",
    spokenText: "Play Fireball near the right bridge.",
    cardName: "Fireball",
    cardCost: 4,
    targetRegionId: "right_bridge",
    targetLabel: "Right Bridge (Ref)",
  },
  {
    id: "cmd_giant_left_bridge",
    spokenText: "Drop Giant at the left bridge.",
    cardName: "Giant",
    cardCost: 5,
    targetRegionId: "left_bridge",
    targetLabel: "Left Bridge (Ref)",
  },
  {
    id: "cmd_arrows_left_lane",
    spokenText: "Use Arrows on the left lane.",
    cardName: "Arrows",
    cardCost: 3,
    targetRegionId: "left_lane",
    targetLabel: "Left Lane (Ref)",
  },
  {
    id: "cmd_valkyrie_middle",
    spokenText: "Drop Valkyrie in the middle.",
    cardName: "Valkyrie",
    cardCost: 4,
    targetRegionId: "river",
    targetLabel: "Middle / River (Ref)",
  },
];

export function evaluateSimulatedCommand(
  preset: SimulatedCommandPreset,
  scenario: SampleScenario
): ValidationEvaluation {
  const matchedCard = scenario.cards.find(
    (card) => card.name.toLowerCase() === preset.cardName.toLowerCase()
  );

  if (!matchedCard) {
    return {
      commandText: preset.spokenText,
      cardName: preset.cardName,
      targetRegionId: preset.targetRegionId,
      targetLabel: preset.targetLabel,
      isValid: false,
      statusLabel: "INVALID (SIMULATED)",
      reason: `Card "${preset.cardName}" is not in the 4-card sample hand for ${scenario.label}.`,
      suggestedAction: `Hold action — select an available card (${scenario.cards
        .map((c) => c.name)
        .join(", ")}).`,
    };
  }

  if (scenario.elixir < matchedCard.elixirCost) {
    return {
      commandText: preset.spokenText,
      cardName: matchedCard.name,
      targetRegionId: preset.targetRegionId,
      targetLabel: preset.targetLabel,
      isValid: false,
      statusLabel: "INVALID (SIMULATED)",
      reason: `Insufficient sample elixir (${scenario.elixir} available, ${matchedCard.elixirCost} required for ${matchedCard.name}).`,
      suggestedAction: `Wait for +${matchedCard.elixirCost - scenario.elixir} elixir before simulating ${matchedCard.name}.`,
    };
  }

  const remainingElixir = scenario.elixir - matchedCard.elixirCost;
  return {
    commandText: preset.spokenText,
    cardName: matchedCard.name,
    targetRegionId: preset.targetRegionId,
    targetLabel: preset.targetLabel,
    isValid: true,
    statusLabel: "VALID (SIMULATED)",
    reason: `${matchedCard.name} is in hand (Slot ${matchedCard.slotIndex}) and costs ${matchedCard.elixirCost} of ${scenario.elixir} sample elixir.`,
    suggestedAction: `Simulate ${matchedCard.name} (${matchedCard.elixirCost} elixir) → ${preset.targetLabel}. Projected remaining elixir: ${remainingElixir}.`,
  };
}

export const INITIAL_ACTIVITY_LOG: ActivityEvent[] = [
  {
    id: "evt-1",
    timestamp: "18:45:10",
    category: "system",
    message: "Dashboard initialized in local simulation mode (no live game control).",
  },
  {
    id: "evt-2",
    timestamp: "18:45:12",
    category: "vision",
    message: "Loaded sample screenshot reference layout (game_screen_01.png, 720×1600).",
  },
  {
    id: "evt-3",
    timestamp: "18:45:14",
    category: "voice",
    message: 'Simulated voice preset ready: "Play Fireball near the right bridge."',
  },
  {
    id: "evt-4",
    timestamp: "18:45:15",
    category: "validation",
    message: "Simulated check passed: Fireball (4 elixir) valid for Right Bridge.",
  },
];
