/**
 * Words as the game compares them — a description against its speaker's word (07 §4: refused when it contains it),
 * the 白板's guess against the civilians' word (07 §6: an exact match, normalized). The same normalization as the word
 * list's (`@boardless/wordgen`, which games can't import): NFKC, no whitespace, punctuation or symbols, lower-cased.
 */
export function normalize(text: string): string {
  return text
    .normalize('NFKC')
    .replace(/[\s\p{P}\p{S}]/gu, '')
    .toLowerCase();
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
