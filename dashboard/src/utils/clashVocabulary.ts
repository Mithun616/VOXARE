/**
 * Clash Royale contextual biasing vocabulary shared by browser Web Speech API biasing.
 * Matches backend/commands/intent_parser.py and sampleData.ts without inventing transcripts.
 */

export const CLASH_CARD_PHRASES: readonly string[] = [
  "Arrows",
  "Fireball",
  "Zap",
  "Goblin Barrel",
  "Giant",
  "Minions",
  "Musketeer",
  "Knight",
  "Archers",
  "Valkyrie",
  "Mini P.E.K.K.A",
  "Mini Pekka",
  "Hog Rider",
  "Baby Dragon",
  "Skeleton Army",
  "Wizard",
  "Prince",
  "Witch",
  "P.E.K.K.A",
  "Pekka",
  "Balloon",
  "Bomber",
  "Goblins",
  "Spear Goblins",
  "Cannon",
  "Tombstone",
  "Goblin Hut",
];

export const CLASH_ACTION_PHRASES: readonly string[] = [
  "play",
  "deploy",
  "drop",
  "place",
  "use",
  "cast",
  "save elixir",
];

export const CLASH_LOCATION_PHRASES: readonly string[] = [
  "left lane",
  "right lane",
  "left bridge",
  "right bridge",
  "center",
  "middle",
  "king tower",
  "left tower",
  "right tower",
];

export const CLASH_COMMON_COMMAND_PHRASES: readonly string[] = [
  "Play Fireball on the left lane",
  "Deploy Giant at the right bridge",
  "Play Valkyrie on the left lane",
  "Use Arrows on the right lane",
  "Deploy Hog Rider at the right bridge",
  "Play Musketeer in the center",
  "Save some elixir",
];

/**
 * Initial configurable phrase boost weights for on-device contextual biasing.
 * Tune strictly via measured human-voice evaluation in docs/benchmarks.md, not guesswork.
 */
export const VOCAB_BOOST_WEIGHTS = {
  card: 7,
  location: 5,
  commandPhrase: 4,
  action: 3,
} as const;

export interface ContextualPhraseSpec {
  phrase: string;
  boost: number;
}

export function buildContextualVocabularyPhrases(
  weights: typeof VOCAB_BOOST_WEIGHTS = VOCAB_BOOST_WEIGHTS
): ContextualPhraseSpec[] {
  const seen = new Set<string>();
  const specs: ContextualPhraseSpec[] = [];

  const pushUnique = (phrase: string, boost: number) => {
    const key = phrase.trim().toLowerCase();
    if (!key || seen.has(key)) return;
    seen.add(key);
    specs.push({ phrase: phrase.trim(), boost });
  };

  for (const card of CLASH_CARD_PHRASES) pushUnique(card, weights.card);
  for (const loc of CLASH_LOCATION_PHRASES) pushUnique(loc, weights.location);
  for (const cmd of CLASH_COMMON_COMMAND_PHRASES) pushUnique(cmd, weights.commandPhrase);
  for (const act of CLASH_ACTION_PHRASES) pushUnique(act, weights.action);

  return specs;
}
