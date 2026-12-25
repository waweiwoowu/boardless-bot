import {LINE_WIDTH, textWidth, type UiMessage} from '@boardless/engine';
import {TELEGRAM_TEXT_LIMIT} from './message-limit.js';

/** Full-width characters a widened line comes to: a little less than a phone's line holds, so it doesn't wrap there. */
const WIDE = LINE_WIDTH - 1;
/** What the time takes of a message's last line ("已編輯 17:12"): a line longer than that pushes it to one of its own. */
const TIME = 5;
/** An ideographic space, one full-width character in every app; and a blank that isn't white space, which no app trims. */
const SPACE = '\u3000';
const BLANK = '\u2800';

/**
 * A message with buttons, as wide as a phone lets it be. Telegram makes a message as wide as its longest line and shares
 * that width out among the buttons of a row, so short lines make small buttons, on a phone and on the web alike (the
 * owner's check, 2026-12-25). There is no setting for it: the longest line gets blanks at its end, up to
 * {@link WIDE} characters. Not the last line if there is another, where the time stands. A picture has its own width, and a
 * message without buttons keeps its own.
 */
export function widen(message: UiMessage): UiMessage {
  const {text, spoilers} = message;
  if (!message.buttons?.length || message.photo) return message;
  const lines = text.split('\n');
  const widths = lines.map(textWidth);
  if (Math.max(...widths) >= WIDE) return message;
  const alone = lines.length === 1;
  const at = alone ? 0 : widths.indexOf(Math.max(...widths.slice(0, -1)));
  const spaces = Math.floor(WIDE - (alone ? TIME : 0) - widths[at]!) - 1;
  if (spaces < 1) return message;
  const pad = SPACE.repeat(spaces) + BLANK;
  if (text.length + pad.length > TELEGRAM_TEXT_LIMIT) return message;
  const end = lines.slice(0, at + 1).join('\n').length;
  return {
    ...message,
    text: text.slice(0, end) + pad + text.slice(end),
    ...(spoilers
      ? {
          spoilers: spoilers.map(({offset, length}) =>
            offset >= end
              ? {offset: offset + pad.length, length}
              : {offset, length: offset + length > end ? length + pad.length : length},
          ),
        }
      : {}),
  };
}
