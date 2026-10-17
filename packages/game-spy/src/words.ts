/**
 * Words as the game compares them — a description against its speaker's word (07 §4: refused when it contains it),
 * the 白板's guess against the civilians' word (07 §6: an exact match, normalized). The same normalization as the word
 * list's (`@boardless/wordgen`, which games can't import): NFKC, no whitespace, punctuation or symbols, lower-cased,
 * and the characters Taiwan writes both ways folded — a player who types 陽臺 for 陽台 said the word (6b: the LLM's
 * words come in through OpenCC, which writes 臺). The bot's tests check this table is wordgen's `VARIANTS`.
 */
const VARIANTS: Readonly<Record<string, string>> = {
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

export function normalize(text: string): string {
  let out = '';
  for (const ch of text
    .normalize('NFKC')
    .replace(/[\s\p{P}\p{S}]/gu, '')
    .toLowerCase())
    out += VARIANTS[ch] ?? ch;
  return out;
}

/** Whether `text` says `word` — "牛 奶", "（牛奶）" and "我愛喝牛奶" all do. */
export function mentions(text: string, word: string): boolean {
  const w = normalize(word);
  return w.length > 0 && normalize(text).includes(w);
}

/** Whether a guess is the word itself. */
export function sameWord(guess: string, word: string): boolean {
  const g = normalize(guess);
  return g.length > 0 && g === normalize(word);
}
