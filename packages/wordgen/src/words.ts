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
 * Characters written both ways in Taiwan, and the everyday form they fold to (6b: OpenCC writes 臺 where players type
 * 台 — 陽臺, 月臺). 誰是臥底's own comparison (its `normalize`: a description against its speaker's word, the 白板's
 * guess) folds the same ones — the bot's tests check the two agree, since a game can't import this package.
 */
export const VARIANTS: Readonly<Record<string, string>> = {
  臺: '台',
  裏: '裡',
  羣: '群',
  峯: '峰',
  綫: '線',
  衞: '衛',
  爲: '為',
  僞: '偽',
  着: '著',
};

/** Fold {@link VARIANTS} in `text`. */
export function foldVariants(text: string): string {
  let out = '';
  for (const ch of text) out += VARIANTS[ch] ?? ch;
  return out;
}

/**
 * A word as words are compared: NFKC (full-width letters and digits folded), without whitespace, punctuation or
 * symbols, its {@link VARIANTS} folded, lower-cased — so "牛 奶", "牛奶！" and "牛奶" are one word, and so are 陽台 and
 * 陽臺.
 */
export function normalizeWord(word: string): string {
  return foldVariants(
    word
      .normalize('NFKC')
      .replace(/[\s\p{P}\p{S}]/gu, '')
      .toLowerCase(),
  );
}

/**
 * A pair's identity (`word_pairs.pair_key`, unique): both words normalized, in order, joined by `|` — the same key
 * whichever word is `a`, so 牛奶／豆漿 and 豆漿／牛奶 are one pair.
 */
export function pairKey(a: string, b: string): string {
  const [x, y] = [normalizeWord(a), normalizeWord(b)].sort();
  return `${x}|${y}`;
}

/**
 * Never a word: the game's own (白板, 臥底, 平民 would read as its words, 07 §5.2), and 土豆 — a potato across the
 * strait, a peanut in Taiwan, so a pair with it means two things to the table.
 */
export const BLOCKED_WORDS: ReadonlySet<string> = new Set(['白板', '臥底', '平民', '土豆']);

/** Never inside a word: what 07 §5.3's prompt rules out, in words a party game can do without. */
export const BLOCKED_PARTS: readonly string[] = [
  '色情',
  '毒品',
  '吸毒',
  '自殺',
  '強姦',
  '性侵',
  '屠殺',
  '恐攻',
];

/** Whether a word is {@link BLOCKED_WORDS} or holds one of {@link BLOCKED_PARTS} (compared normalized). */
export function blockedWord(word: string): boolean {
  const w = normalizeWord(word);
  return BLOCKED_WORDS.has(w) || BLOCKED_PARTS.some((part) => w.includes(part));
}

/** Why a pair can't be played, by the rules code can check (07 §5.3). */
export type PairProblem = 'length' | 'script' | 'blocked' | 'same' | 'contains';

/**
 * The first rule a pair breaks, or undefined when it passes: each word 2–6 characters, Han characters only (a word in
 * Latin letters reads differently to each player), not {@link blockedWord}, the two not the same word, and neither
 * inside the other (牛奶 and 牛奶糖 would give the game away).
 */
export function pairProblem(a: string, b: string): PairProblem | undefined {
  const x = normalizeWord(a);
  const y = normalizeWord(b);
  for (const w of [x, y]) {
    const length = [...w].length;
    if (length < WORD_MIN || length > WORD_MAX) return 'length';
    if (!/^\p{Script=Han}+$/u.test(w)) return 'script';
    if (blockedWord(w)) return 'blocked';
  }
  if (x === y) return 'same';
  if (x.includes(y) || y.includes(x)) return 'contains';
  return undefined;
}
