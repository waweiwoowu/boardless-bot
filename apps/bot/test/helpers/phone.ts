import type {UiMessage} from '@boardless/engine';

/**
 * How tall a message is on a phone: 20261225's 01 §1, from Telegram for Android's source at its default text size. Its
 * scripts measure with the same numbers (`records/phone-sim/phone-sim.mts` there). An estimate, not a phone: good
 * enough to notice a menu that grew past the screen.
 */

/** Full-width characters a bubble fits on one line. */
const COLS = 18;
/** dp: a line of text, a row of inline buttons, a bubble's padding and the gap under it. */
const LINE = 21;
const ROW = 48;
const PAD = 18;
/** dp of chat between the pinned bar and the input box, keyboard closed. */
export const SCREEN = 620;

const isWide = (cp: number): boolean =>
  (cp >= 0x1100 && cp <= 0x115f) ||
  (cp >= 0x2e80 && cp <= 0xa4cf) ||
  (cp >= 0xac00 && cp <= 0xd7a3) ||
  (cp >= 0xf900 && cp <= 0xfaff) ||
  (cp >= 0xfe30 && cp <= 0xfe6f) ||
  (cp >= 0xff00 && cp <= 0xff60) ||
  (cp >= 0x1f300 && cp <= 0x1faff) ||
  (cp >= 0x2600 && cp <= 0x27bf);

/** A text's width in full-width characters. */
export function width(text: string): number {
  let w = 0;
  for (const ch of text) {
    const cp = ch.codePointAt(0)!;
    if (cp === 0xfe0f || cp === 0x200d) continue;
    w += isWide(cp) ? 1 : ch === ' ' ? 0.3 : 0.55;
  }
  return w;
}

/** The lines a text takes, long ones wrapped. */
export const lines = (text: string): number =>
  text.split('\n').reduce((n, line) => n + Math.max(1, Math.ceil(width(line) / COLS)), 0);

/** A message's height in dp, its buttons included. */
export const height = (m: UiMessage): number =>
  lines(m.text) * LINE + (m.buttons?.length ?? 0) * ROW + PAD;

/**
 * Full-width characters of a label that show, by the buttons in its row: a bubble may grow to the screen's width for its
 * buttons, whose text is a little smaller than a message's. Two to a row, ten characters showed whole and twelve were cut
 * on the owner's phone (2026-10-05).
 */
const LABEL_COLS = [22, 11, 7];

/** Whether a button shows its whole label. */
export const labelFits = (label: string, inRow: number): boolean =>
  width(label) <= (LABEL_COLS[inRow - 1] ?? 5);
