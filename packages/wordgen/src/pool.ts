import type {Difficulty} from './words.js';

/**
 * The pool's plan (07 §5.4, 6b): which category × difficulty cell the bot asks the LLM for next. The pool keeps every
 * cell stocked with pairs **nobody has been dealt yet** — so even a table that set a category and a difficulty finds
 * that many it has never played — and fills **the smallest cells first** (Q49's other half: 13 of the static list's
 * 48 cells hold two pairs, mostly the easy and hard ones). Pure: the bot counts the cells in SQLite and runs the plan.
 */

/** A category × difficulty cell. */
export interface Cell {
  category: string;
  difficulty: Difficulty;
}

/** A cell's key, as the bot's logs and its skip list name it: `drink/easy`. */
export function cellKey(cell: Cell): string {
  return `${cell.category}/${cell.difficulty}`;
}

/** A cell and how many of its pairs nobody has been dealt (open, not a theme's, `times_used` 0). */
export interface CellStock extends Cell {
  unused: number;
}

/** The next refill: a cell, how many it has, and how many pairs to ask the LLM for. */
export interface RefillPlan extends CellStock {
  ask: number;
}

/** The fewest and the most pairs one request asks for. */
export const BATCH_MIN = 8;
export const BATCH_MAX = 20;

/** A cell is refilled once it has fewer than this many unused pairs: half the target, rounded up. */
export function lowWater(target: number): number {
  return Math.ceil(target / 2);
}

/**
 * The next cell to refill, or undefined when none needs it: of the cells below the low-water mark and not skipped
 * (a cell whose last batch added nothing waits), the one with the fewest unused pairs — ties in the order given —
 * asked for twice what tops it up to the target (the screening and the review keep about half), within
 * {@link BATCH_MIN}–{@link BATCH_MAX}. A target of 0 refills nothing.
 */
export function nextRefill(
  stock: readonly CellStock[],
  opts: {target: number; skip?: ReadonlySet<string>},
): RefillPlan | undefined {
  if (opts.target <= 0) return undefined;
  const low = lowWater(opts.target);
  let best: CellStock | undefined;
  for (const cell of stock) {
    if (cell.unused >= low || opts.skip?.has(cellKey(cell))) continue;
    if (!best || cell.unused < best.unused) best = cell;
  }
  if (!best) return undefined;
  const ask = Math.min(BATCH_MAX, Math.max(BATCH_MIN, 2 * (opts.target - best.unused)));
  return {...best, ask};
}
