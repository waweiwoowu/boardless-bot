/**
 * What makes a word pair usable (07 §5.1, §5.3), as code: both words compared the same way, a pair known by one key
 * whichever word comes first, and the mechanical rules a pair must pass — the static list's (tests check every pair)
 * and, in 6b, the LLM's. Whether two words are "similar but different" is the curator's call; this checks the rest.
 */

export type Difficulty = 'easy' | 'medium' | 'hard';
export const DIFFICULTIES: readonly Difficulty[] = ['easy', 'medium', 'hard'];

/** A word pair: two words, its category's id (`drink`) and how hard it plays. */
export interface WordPair {
  a: string;
  b: string;
  category: string;
  difficulty: Difficulty;
}

/** Words are 2–6 characters (07 §5.1): short enough to say, long enough to mean something. */
export const WORD_MIN = 2;
export const WORD_MAX = 6;

/**
 * A word as words are compared: NFKC (full-width letters and digits folded), without whitespace, punctuation or
 * symbols, lower-cased — so "牛 奶", "牛奶！" and "牛奶" are one word.
 */
export function normalizeWord(word: string): string {
  return word
    .normalize('NFKC')
    .replace(/[\s\p{P}\p{S}]/gu, '')
    .toLowerCase();
}

/**
 * A pair's identity (`word_pairs.pair_key`, unique): both words normalized, in order, joined by `|` — the same key
 * whichever word is `a`, so 牛奶／豆漿 and 豆漿／牛奶 are one pair.
 */
export function pairKey(a: string, b: string): string {
  const [x, y] = [normalizeWord(a), normalizeWord(b)].sort();
  return `${x}|${y}`;
}

/** Why a pair can't be played, by the rules code can check (07 §5.3). */
export type PairProblem = 'length' | 'script' | 'same' | 'contains';

/**
 * The first rule a pair breaks, or undefined when it passes: each word 2–6 characters, Han characters only (a word in
 * Latin letters reads differently to each player), the two not the same word, and neither inside the other (牛奶 and
 * 牛奶糖 would give the game away).
 */
export function pairProblem(a: string, b: string): PairProblem | undefined {
  const x = normalizeWord(a);
  const y = normalizeWord(b);
  for (const w of [x, y]) {
    const length = [...w].length;
    if (length < WORD_MIN || length > WORD_MAX) return 'length';
    if (!/^\p{Script=Han}+$/u.test(w)) return 'script';
  }
  if (x === y) return 'same';
  if (x.includes(y) || y.includes(x)) return 'contains';
  return undefined;
}
