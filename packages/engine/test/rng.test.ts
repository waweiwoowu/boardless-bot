import {describe, expect, it} from 'vitest';
import {createRng, deriveRng} from '../src/rng.js';

const draws = (seed: string, n: number): number[] => {
  const rng = createRng(seed);
  return Array.from({length: n}, () => rng.uint32());
};

describe('createRng', () => {
  it('gives the same sequence for the same seed, and another for another seed', () => {
    expect(draws('a1b2', 20)).toEqual(draws('a1b2', 20));
    expect(draws('a1b2', 20)).not.toEqual(draws('a1b3', 20));
  });

  it('is pinned: these draws must never change (bug reports replay by seed)', () => {
    // If this fails, the generator changed and every recorded seed now plays a different game.
    expect(draws('boardless', 4)).toMatchInlineSnapshot(`
      [
        325988431,
        3709542183,
        1425567659,
        665613582,
      ]
    `);
  });

  it('draws 32-bit unsigned integers', () => {
    for (const x of draws('range', 1000)) {
      expect(Number.isInteger(x)).toBe(true);
      expect(x).toBeGreaterThanOrEqual(0);
      expect(x).toBeLessThan(2 ** 32);
    }
  });

  it('int(n) stays in [0, n) and covers it evenly', () => {
    const rng = createRng('int');
    const counts = Array<number>(6).fill(0);
    for (let i = 0; i < 60_000; i++) counts[rng.int(6)]! += 1;
    for (const c of counts) expect(Math.abs(c - 10_000)).toBeLessThan(500);
    expect(() => rng.int(0)).toThrow(RangeError);
    expect(() => rng.int(2.5)).toThrow(RangeError);
    expect(createRng('one').int(1)).toBe(0);
  });

  it('pick, bool and shuffle', () => {
    const rng = createRng('pick');
    const items = ['a', 'b', 'c', 'd', 'e'];
    expect(items).toContain(rng.pick(items));
    expect(() => rng.pick([])).toThrow(RangeError);
    expect(typeof rng.bool()).toBe('boolean');
    const shuffled = rng.shuffle(items);
    expect([...shuffled].sort()).toEqual(items);
    expect(items).toEqual(['a', 'b', 'c', 'd', 'e']); // the input is left alone
  });
});

describe('deriveRng', () => {
  it('gives independent, reproducible streams per label', () => {
    const a = deriveRng('seed', 'setup');
    const b = deriveRng('seed', 'cmd:1');
    const again = deriveRng('seed', 'setup');
    const sa = [a.uint32(), a.uint32(), a.uint32()];
    expect([again.uint32(), again.uint32(), again.uint32()]).toEqual(sa);
    expect([b.uint32(), b.uint32(), b.uint32()]).not.toEqual(sa);
  });
});
