import type {UiButton} from '@boardless/engine';

/**
 * How the tables' menus sit on a phone (20261225's 01 §1): what fits a line and half a row of buttons, so a card stays
 * short and no label is cut.
 */

/**
 * How wide a text is on a phone, in half-width units: a CJK character or an emoji counts two. Half a row shows about 20
 * (「女巫自救：只有第一晚」 fits; 「解藥用完後看刀口：看得到」 is cut).
 */
export function labelWidth(label: string): number {
  let width = 0;
  for (const ch of label) width += WIDE.test(ch) ? 2 : 1;
  return width;
}

const WIDE = /[\p{Script=Han}\p{Emoji_Presentation}　-ヿ＀-￯]/u;

/**
 * Whether a label shows whole on a third of a row, between a stepper's ➖ and ➕: about seven CJK characters. So near the
 * limit the widths are nearer the truth: a Latin letter is a little wider than half a CJK character, a space narrower.
 */
export function fitsThird(label: string): boolean {
  let width = 0;
  for (const ch of label) width += WIDE.test(ch) ? 2 : ch === ' ' ? 0.6 : 1.1;
  return width <= 14;
}

/** The widest label that still fits half a row. */
const HALF_ROW = 20;
/** What a line of text holds for sure, Latin letters being a little wider than half a CJK character. */
const TEXT_LINE = 32;
/** Seats to a line of the lobby card, when their names are short enough. */
const SEATS_A_LINE = 3;

/** Buttons `width` to a row. */
export function inRows<T>(buttons: readonly T[], width: number): T[][] {
  const rows: T[][] = [];
  for (let i = 0; i < buttons.length; i += width) rows.push(buttons.slice(i, i + width));
  return rows;
}

/** Buttons two to a row: the rule everywhere, since Telegram sets a button's height and only its width is ours. */
export const pairs = (buttons: readonly UiButton[]): UiButton[][] => inRows(buttons, 2);

/**
 * Buttons two to a row while every label fits half a row, else one a row — all of them, so a list of like things
 * (games, roles) stays even.
 */
export function fitted(buttons: UiButton[]): UiButton[][] {
  return buttons.every((b) => labelWidth(b.label) <= HALF_ROW)
    ? pairs(buttons)
    : buttons.map((b) => [b]);
}

/**
 * A page of settings, in order: two to a row, a label too wide for half a row on a row of its own, and ready rows (a
 * stepper's ➖ value ➕) as they are. Never a cut label (the owner's live check, 2026-10-05: 「解藥用完後看刀口：…」).
 */
export function packed(items: ReadonlyArray<UiButton | UiButton[][]>): UiButton[][] {
  const rows: UiButton[][] = [];
  let open: UiButton[] | undefined;
  for (const item of items) {
    if (Array.isArray(item)) {
      rows.push(...item);
      open = undefined;
    } else if (labelWidth(item.label) > HALF_ROW) {
      rows.push([item]);
      open = undefined;
    } else if (open) {
      open.push(item);
      open = undefined;
    } else {
      open = [item];
      rows.push(open);
    }
  }
  return rows;
}

/** The seats, three to a line, fewer where the names are long: a name is never broken in two. */
export function seatLines(seats: readonly string[]): string[] {
  const lines: string[][] = [];
  for (const seat of seats) {
    const line = lines.at(-1);
    const fits =
      line !== undefined &&
      line.length < SEATS_A_LINE &&
      labelWidth([...line, seat].join('　')) <= TEXT_LINE;
    if (fits) line.push(seat);
    else lines.push([seat]);
  }
  return lines.map((line) => line.join('　'));
}
