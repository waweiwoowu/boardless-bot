import {describe, expect, it} from 'vitest';
import {
  buttonSeat,
  cardSeat,
  clipText,
  LINE_WIDTH,
  linesAbove,
  messageHeight,
  packLines,
  SCREEN_HEIGHT,
  textLines,
  textWidth,
} from '../src/index.js';

describe('a phone’s ruler', () => {
  it('counts a CJK character and an emoji as one, a Latin letter as about half', () => {
    expect(textWidth('投票')).toBe(2);
    expect(textWidth('🗳️')).toBe(1); // the variation selector takes no room
    expect(textWidth('ab')).toBeCloseTo(1.1);
    expect(textLines('字'.repeat(LINE_WIDTH))).toBe(1);
    expect(textLines(`${'字'.repeat(LINE_WIDTH + 1)}\n\n行`)).toBe(4);
  });

  it('knows how many lines fit above some rows of buttons', () => {
    for (const rows of [1, 3, 5]) {
      const card = (lines: number) => ({
        text: Array(lines).fill('行').join('\n'),
        buttons: Array.from({length: rows}, () => [{label: 'x', data: 'x'}]),
      });
      expect(messageHeight(card(linesAbove(rows)))).toBeLessThanOrEqual(SCREEN_HEIGHT);
      expect(messageHeight(card(linesAbove(rows) + 1))).toBeGreaterThan(SCREEN_HEIGHT);
    }
  });

  it('cuts a text to a width, and only when it has to', () => {
    expect(clipText('早餐常常會配它', 7)).toBe('早餐常常會配它');
    expect(clipText('早餐常常會配它', 6)).toBe('早餐常常會…');
    for (const width of [1, 4, 9]) {
      expect(textWidth(clipText('a mixed 早餐 line 🍞 of text', width))).toBeLessThanOrEqual(width);
    }
  });

  it('packs short items into lines, never breaking one', () => {
    expect(packLines(['1 你', '2 阿福', '3 小安', '4 阿傑'], 3)).toEqual([
      '1 你　2 阿福　3 小安',
      '4 阿傑',
    ]);
    const long = '9 一二三四五六七八九十一二三四五六七八九十';
    expect(packLines(['1 你', long, '2 阿福'])).toEqual(['1 你', long, '2 阿福']);
  });
});

describe('a seat on a card', () => {
  const seats = [
    {seat: 1, name: '小明', host: true, fake: false, status: 'active' as const},
    {seat: 2, name: '🤖 阿福', host: false, fake: false, status: 'active' as const},
    {seat: 3, name: '一二三四五六七八九十', host: false, fake: false, status: 'active' as const},
  ];
  it('is its number and name: the reader 你, no 🤖, a long name cut', () => {
    expect(cardSeat(1, {lang: 'zh', seats, me: 1})).toBe('1 你');
    expect(cardSeat(1, {lang: 'en', seats, me: 1})).toBe('1 you');
    expect(cardSeat(1, {lang: 'zh', seats, me: 2})).toBe('1 小明');
    expect(cardSeat(2, {lang: 'zh', seats, me: 1})).toBe('2 阿福');
    expect(cardSeat(3, {lang: 'zh', seats})).toBe('3 一二三四五六七…');
    expect(cardSeat(9, {lang: 'zh', seats})).toBe('9');
    // On a button the app cuts it: the whole name, and still no 🤖.
    expect(buttonSeat(3, {lang: 'zh', seats, me: 1})).toBe('3 一二三四五六七八九十');
    expect(buttonSeat(2, {lang: 'zh', seats, me: 1})).toBe('2 阿福');
    expect(buttonSeat(1, {lang: 'zh', seats, me: 1})).toBe('1 你');
  });
});
