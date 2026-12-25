import {messageHeight, SCREEN_HEIGHT, textLines, textWidth} from '@boardless/engine';

/**
 * How tall a message is on a phone: the engine's ruler (`phone.ts`), which the card is fitted with, from 20261225's 01 §1.
 * Its scripts measure with the same numbers (`records/phone-sim/phone-sim.mts` there). An estimate, not a phone: good
 * enough to notice a menu that grew past the screen.
 */
export const SCREEN = SCREEN_HEIGHT;
export const width = textWidth;
export const lines = textLines;
export const height = messageHeight;

/**
 * Full-width characters of a label that show, by the buttons in its row: a bubble may grow to the screen's width for its
 * buttons, whose text is a little smaller than a message's. Two to a row, ten characters showed whole and twelve were cut
 * on the owner's phone (2026-10-05).
 */
const LABEL_COLS = [22, 11, 7];

/** Whether a button shows its whole label. */
export const labelFits = (label: string, inRow: number): boolean =>
  width(label) <= (LABEL_COLS[inRow - 1] ?? 5);
