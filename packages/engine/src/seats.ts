import type {Seat} from './types.js';

/** What typed seat numbers came to: the seats, or the first number that can't be one. */
export type SeatListResult =
  {ok: true; seats: Seat[]} | {ok: false; error: 'range' | 'duplicate'; seat: number};

// Spaces, commas (half- and full-width), the ideographic comma, semicolons and slashes all separate seat numbers.
const SEPARATORS = /[\s,，、;；/]+/g;

/**
 * Seat numbers typed into a chat (05 §6): `1 3 4`, `1,3,4`, `1、3、4`, full-width `１３４` (NFKC-normalized), or the
 * compact `134` — only at a table of at most 9 seats, where every seat is one digit. Returns undefined when the text
 * isn't a list of numbers at all, so the caller can try reading it as something else.
 */
export function parseSeatList(text: string, players: number): SeatListResult | undefined {
  const normalized = text.normalize('NFKC').replace(SEPARATORS, ' ').trim();
  if (!/^\d+(?: \d+)*$/.test(normalized)) return undefined;
  let tokens = normalized.split(' ');
  const [only] = tokens;
  if (tokens.length === 1 && only !== undefined && only.length > 1 && players <= 9) {
    tokens = [...only];
  }
  const seen = new Set<number>();
  const seats: Seat[] = [];
  for (const token of tokens) {
    const seat = Number(token);
    if (!Number.isSafeInteger(seat) || seat < 1 || seat > players) {
      return {ok: false, error: 'range', seat};
    }
    if (seen.has(seat)) return {ok: false, error: 'duplicate', seat};
    seen.add(seat);
    seats.push(seat);
  }
  return {ok: true, seats};
}
