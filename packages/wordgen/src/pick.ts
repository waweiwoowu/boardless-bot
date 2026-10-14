/**
 * Which pair a game is dealt (07 §5.5): a pure choice over the candidates the bot read from `word_pairs`, given what
 * the table played lately and what its players have seen — so the same table never plays a pair twice in a row of
 * games, and a player who sat at another table doesn't get last night's words again. Never stuck: when everything was
 * seen, it relaxes, and in the end the least recently used pair is played.
 */

/** A pair as the picker needs it: its id, and when it was last dealt (null: never). */
export interface PairChoice {
  id: number;
  lastUsedAt: number | null;
}

/** The pairs to keep away from: the table's latest games', and those the seated players saw lately. */
export interface Avoid {
  table: ReadonlySet<number>;
  players: ReadonlySet<number>;
}

/** The randomness the picker needs: the engine's `Rng` has it (`int(n)`: a whole number in [0, n)). */
export interface Draw {
  int(n: number): number;
}

/** How the pick was made: the tests read it, and a log line may say it — never which pair. */
export type PickedBy = 'fresh' | 'table' | 'oldest';

/**
 * The pair to deal, or undefined when there are no candidates: one at random that neither the table nor any seated
 * player has seen lately (`fresh`); else one the table hasn't played lately (`table`); else, at random among them, the
 * pairs dealt longest ago (`oldest`).
 */
export function pickPair<T extends PairChoice>(
  candidates: readonly T[],
  avoid: Avoid,
  draw: Draw,
): {pair: T; by: PickedBy} | undefined {
  if (candidates.length === 0) return undefined;
  const one = (from: readonly T[]): T => from[draw.int(from.length)]!;
  const fresh = candidates.filter((c) => !avoid.table.has(c.id) && !avoid.players.has(c.id));
  if (fresh.length > 0) return {pair: one(fresh), by: 'fresh'};
  const unplayed = candidates.filter((c) => !avoid.table.has(c.id));
  if (unplayed.length > 0) return {pair: one(unplayed), by: 'table'};
  const at = (c: T) => c.lastUsedAt ?? Number.NEGATIVE_INFINITY;
  const oldest = Math.min(...candidates.map(at));
  return {pair: one(candidates.filter((c) => at(c) === oldest)), by: 'oldest'};
}
