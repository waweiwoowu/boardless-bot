import {LINE_WIDTH, textLines, textWidth, type UiMessage} from '@boardless/engine';
import {describe, expect, it} from 'vitest';
import {TELEGRAM_TEXT_LIMIT} from '../src/telegram/message-limit.js';
import {widen} from '../src/telegram/widen.js';

/**
 * A message with buttons is made as wide as a phone lets it be, since Telegram shares a message's width out among the
 * buttons of a row (the owner's check, 2026-12-25: "buttons are too small on both mobile and web").
 */

const buttons = [[{label: '🤖 +1', data: 'x'}]];
const widest = (m: UiMessage) => Math.max(...m.text.split('\n').map(textWidth));
/** What is read: the text without the blanks. */
const read = (text: string) => text.replace(/\u3000+\u2800/g, '');

describe('widen', () => {
  it('makes short lines nearly as long as a phone’s line, and nothing else', () => {
    const text = '🕵️ 誰是臥底｜桌號 5427\n線上・6 人（4–12）\n\n1 你 🏠　2 小安';
    const wide = widen({text, buttons, silent: true});
    expect(widest(wide)).toBeGreaterThan(LINE_WIDTH - 2.5);
    expect(widest(wide)).toBeLessThanOrEqual(LINE_WIDTH - 1);
    expect(read(wide.text)).toBe(text);
    expect(textLines(wide.text)).toBe(textLines(text));
    expect(wide).toMatchObject({buttons, silent: true});
    // The blanks end the longest line, so the fewest are needed.
    expect(wide.text.split('\n')[0]).toMatch(/5427\u3000+\u2800$/);
  });

  it('comes to the same width whatever the text says, so the buttons don’t change as a card is edited', () => {
    const texts = [
      'a\nb',
      '第 1 輪\n等 5 人',
      '🗳️ 投票：誰是臥底？｜第 1 輪\n3 小安：下雨天\n等 1、2 號',
    ];
    const widths = texts.map((text) => widest(widen({text, buttons})));
    expect(Math.max(...widths) - Math.min(...widths)).toBeLessThan(1);
  });

  it('leaves the last line alone, where the time stands, and less room is taken of a line by itself', () => {
    const wide = widen({text: '短\n這一行比上面的長', buttons});
    expect(wide.text).toMatch(/^短\u3000+\u2800\n這一行比上面的長$/);
    expect(widest(widen({text: '選一個', buttons}))).toBeLessThanOrEqual(LINE_WIDTH - 6);
  });

  it('leaves a message without buttons, a picture, a long line and a full message as they are', () => {
    const long = '一'.repeat(LINE_WIDTH);
    for (const m of [
      {text: 'a\nb'},
      {text: 'a\nb', buttons: []},
      {text: 'a\nb', buttons, photo: {asset: 'x', file: 'x.png'}},
      {text: `${long}\nb`, buttons},
      {text: 'a\n'.repeat(TELEGRAM_TEXT_LIMIT / 2), buttons},
    ]) {
      expect(widen(m)).toBe(m);
    }
  });

  it('keeps a spoiler over the words it covers', () => {
    const text = 'role: Merlin\nand\nMordred';
    const covered = (m: UiMessage) =>
      m.spoilers!.map((s) => read(m.text.slice(s.offset, s.offset + s.length)));
    const spoilers = [
      {offset: 6, length: 6},
      {offset: 6, length: 10},
      {offset: 17, length: 7},
    ];
    const words = ['Merlin', 'Merlin\nand', 'Mordred'];
    expect(covered({text, spoilers})).toEqual(words);
    expect(covered(widen({text, buttons, spoilers}))).toEqual(words);
  });
});
