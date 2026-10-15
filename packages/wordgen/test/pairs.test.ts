import {describe, expect, it} from 'vitest';
import {
  CATEGORY_IDS,
  DIFFICULTIES,
  normalizeWord,
  pairKey,
  pairProblem,
  STATIC_PAIRS,
} from '../src/index.js';

/**
 * The static list (07 §5.2) as code can check it: every pair passes the rules, no pair is there twice, no word is in
 * two pairs (each game's words feel new), and every category has enough to play from.
 */
describe('the static word list', () => {
  it('holds about two hundred pairs (07 §5.2)', () => {
    expect(STATIC_PAIRS.length).toBeGreaterThanOrEqual(200);
  });

  it('passes the rules, pair by pair, written as it is compared', () => {
    const broken = STATIC_PAIRS.flatMap((p) => {
      const problem =
        pairProblem(p.a, p.b) ??
        // No stray space or punctuation in the file: a word is written as it is compared.
        (normalizeWord(p.a) !== p.a || normalizeWord(p.b) !== p.b ? 'written' : undefined) ??
        (DIFFICULTIES.includes(p.difficulty) ? undefined : 'difficulty');
      return problem ? [`${p.a}／${p.b}: ${problem}`] : [];
    });
    expect(broken).toEqual([]);
  });

  it('has no pair twice, whichever word comes first', () => {
    const keys = STATIC_PAIRS.map((p) => pairKey(p.a, p.b));
    expect(new Set(keys).size).toBe(keys.length);
  });

  it('has no word in two pairs', () => {
    const words = STATIC_PAIRS.flatMap((p) => [p.a, p.b]);
    const twice = words.filter((w, i) => words.indexOf(w) !== i);
    expect(twice).toEqual([]);
  });

  it('names its categories by lower-case ids, each with ten pairs or more', () => {
    for (const id of CATEGORY_IDS) {
      expect(id).toMatch(/^[a-z]+$/);
      expect(STATIC_PAIRS.filter((p) => p.category === id).length, id).toBeGreaterThanOrEqual(10);
    }
  });

  it('has every difficulty well represented', () => {
    for (const d of DIFFICULTIES) {
      expect(STATIC_PAIRS.filter((p) => p.difficulty === d).length, d).toBeGreaterThanOrEqual(30);
    }
  });
});
