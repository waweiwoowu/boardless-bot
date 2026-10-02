/**
 * Telegram refuses a text message longer than 4096 characters (`400: message is too long`), and output that grows
 * with the data — a vote track, a 復盤, a long list — gets there on its own. Splitting it is the sender's job, so a
 * long reply arrives in parts instead of not at all (ported from the reference, 01 L8).
 *
 * `String.length` counts UTF-16 code units, which is how Telegram measures too; an emoji counts as two.
 */
export const TELEGRAM_TEXT_LIMIT = 4096;

/**
 * Split `text` into messages of at most `limit` characters. A paragraph (a blank-line-separated block) that fits
 * in a message is never broken: it starts the next part instead. One too long for any single message is split
 * anyway, so it fills the current part line by line, and only a line that alone exceeds the limit is cut. A text
 * that fits comes back unchanged as the one part.
 */
export function splitMessageText(text: string, limit = TELEGRAM_TEXT_LIMIT): string[] {
  if (text.length <= limit) return [text];
  const parts: string[] = [];
  let current = '';
  const add = (piece: string, sep: string): void => {
    const joined = current ? `${current}${sep}${piece}` : piece;
    if (joined.length <= limit) {
      current = joined;
      return;
    }
    if (current) parts.push(current);
    current = piece;
  };
  for (const paragraph of text.split(/\n{2,}/)) {
    if (!paragraph) continue;
    if (paragraph.length <= limit) {
      add(paragraph, '\n\n');
      continue;
    }
    paragraph.split('\n').forEach((line, i) => {
      hardCut(line, limit).forEach((piece, j) => add(piece, j > 0 ? '' : i > 0 ? '\n' : '\n\n'));
    });
  }
  if (current) parts.push(current);
  return parts;
}

/** Cut one over-long line into `limit`-sized pieces, never between the two halves of an emoji. */
function hardCut(line: string, limit: number): string[] {
  const pieces: string[] = [];
  let rest = line;
  while (rest.length > limit) {
    const high = rest.charCodeAt(limit - 1);
    const cut = high >= 0xd800 && high <= 0xdbff ? limit - 1 : limit;
    pieces.push(rest.slice(0, cut));
    rest = rest.slice(cut);
  }
  pieces.push(rest);
  return pieces;
}
