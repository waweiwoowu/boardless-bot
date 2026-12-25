import type {UiMessage} from './ui.js';

/**
 * How big a message is on a phone: 20261225's 01 §1, from Telegram for Android's source at its default text size. An
 * estimate, not a phone: good enough to keep a card on one screen, and its lines and buttons where they are.
 */

/** Full-width characters a bubble fits on one line. */
export const LINE_WIDTH = 18;
/** dp of chat between the top bar and the input box, keyboard closed. */
export const SCREEN_HEIGHT = 620;
/** dp: a line of text, a row of buttons, a bubble's padding and the gap under it. */
const LINE = 21;
const ROW = 48;
const PAD = 18;

const isWide = (cp: number): boolean =>
  (cp >= 0x1100 && cp <= 0x115f) ||
  (cp >= 0x2e80 && cp <= 0xa4cf) ||
  (cp >= 0xac00 && cp <= 0xd7a3) ||
  (cp >= 0xf900 && cp <= 0xfaff) ||
  (cp >= 0xfe30 && cp <= 0xfe6f) ||
  (cp >= 0xff00 && cp <= 0xff60) ||
  (cp >= 0x1f300 && cp <= 0x1faff) ||
  (cp >= 0x2600 && cp <= 0x27bf);

/** Joiners and variation selectors take no room of their own. */
const isJoiner = (cp: number): boolean => cp === 0xfe0f || cp === 0x200d;

/** A text's width in full-width characters. */
export function textWidth(text: string): number {
  let width = 0;
  for (const ch of text) {
    const cp = ch.codePointAt(0)!;
    if (!isJoiner(cp)) width += isWide(cp) ? 1 : ch === ' ' ? 0.3 : 0.55;
  }
  return width;
}

/** The lines a text takes, long ones wrapped. */
export const textLines = (text: string): number =>
  text.split('\n').reduce((n, line) => n + Math.max(1, Math.ceil(textWidth(line) / LINE_WIDTH)), 0);

/** A message's height in dp, its buttons included. */
export const messageHeight = (m: Pick<UiMessage, 'text' | 'buttons'>): number =>
  textLines(m.text) * LINE + (m.buttons?.length ?? 0) * ROW + PAD;

/** How many lines of text still fit on a screen above `rows` rows of buttons. */
export const linesAbove = (rows: number): number =>
  Math.floor((SCREEN_HEIGHT - PAD - rows * ROW) / LINE);

/** A text cut to `width` full-width characters, "…" at its end when something is missing. */
export function clipText(text: string, width: number): string {
  if (textWidth(text) <= width) return text;
  let out = '';
  for (const ch of text) {
    if (textWidth(out + ch) > width - 1) break;
    out += ch;
  }
  return `${out.trimEnd()}…`;
}

/** Short items side by side, as many to a line as fit it (at most `most`). An item is never broken in two. */
export function packLines(items: readonly string[], most = Infinity, gap = '　'): string[] {
  const lines: string[][] = [];
  for (const item of items) {
    const line = lines.at(-1);
    if (line && line.length < most && textWidth([...line, item].join(gap)) <= LINE_WIDTH) {
      line.push(item);
    } else {
      lines.push([item]);
    }
  }
  return lines.map((line) => line.join(gap));
}
