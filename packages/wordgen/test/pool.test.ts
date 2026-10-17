import {describe, expect, it} from 'vitest';
import {
  BATCH_MAX,
  BATCH_MIN,
  cellKey,
  lowWater,
  nextRefill,
  STATIC_PAIRS,
  type CellStock,
} from '../src/index.js';

const stock = (rows: Array<[string, 'easy' | 'medium' | 'hard', number]>): CellStock[] =>
  rows.map(([category, difficulty, unused]) => ({category, difficulty, unused}));

describe('the pool’s plan (07 §5.4): the smallest cells first (Q49)', () => {
  it('refills the cell with the fewest unused pairs among those below the low-water mark', () => {
    const cells = stock([
      ['drink', 'easy', 5],
      ['drink', 'medium', 9],
      ['produce', 'easy', 2],
      ['produce', 'hard', 3],
    ]);
    expect(lowWater(10)).toBe(5);
    expect(nextRefill(cells, {target: 10})).toEqual({
      category: 'produce',
      difficulty: 'easy',
      unused: 2,
      ask: 16, // twice the 8 it lacks
    });
  });

  it('takes ties in the order given, and skips a cell whose last batch added nothing', () => {
    const cells = stock([
      ['food', 'easy', 2],
      ['job', 'easy', 2],
      ['job', 'hard', 3],
    ]);
    expect(cellKey(nextRefill(cells, {target: 10})!)).toBe('food/easy');
    expect(cellKey(nextRefill(cells, {target: 10, skip: new Set(['food/easy'])})!)).toBe(
      'job/easy',
    );
    expect(
      nextRefill(cells, {target: 10, skip: new Set(['food/easy', 'job/easy', 'job/hard'])}),
    ).toBeUndefined();
  });

  it('asks within a batch’s bounds', () => {
    expect(nextRefill(stock([['tech', 'hard', 0]]), {target: 30})?.ask).toBe(BATCH_MAX);
    expect(nextRefill(stock([['tech', 'hard', 1]]), {target: 4})?.ask).toBe(BATCH_MIN);
  });

  it('needs nothing while every cell is at the low-water mark or above, nor with a target of 0', () => {
    const cells = stock([
      ['drink', 'easy', 5],
      ['drink', 'medium', 11],
    ]);
    expect(nextRefill(cells, {target: 10})).toBeUndefined();
    expect(nextRefill(stock([['drink', 'easy', 0]]), {target: 0})).toBeUndefined();
  });

  it('on a new database starts where the static list is thinnest', () => {
    // The list as shipped: every pair unused. Its smallest cells hold two pairs.
    const counts = new Map<string, number>();
    for (const p of STATIC_PAIRS) counts.set(cellKey(p), (counts.get(cellKey(p)) ?? 0) + 1);
    const cells: CellStock[] = [...counts].map(([key, unused]) => {
      const [category, difficulty] = key.split('/') as [string, 'easy' | 'medium' | 'hard'];
      return {category, difficulty, unused};
    });
    const plan = nextRefill(cells, {target: 10})!;
    expect(plan.unused).toBe(2);
    expect(plan.difficulty).not.toBe('medium');
  });
});
