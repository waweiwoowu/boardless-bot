import {describe, expect, it} from 'vitest';
import {mentions, normalize, sameWord} from '../src/index.js';

describe('words as the game compares them', () => {
  it('a description says the word in any spelling — 臺 for 台 too (6b: OpenCC writes 臺)', () => {
    expect(mentions('我家的陽臺很大', '陽台')).toBe(true);
    expect(mentions('在月台等車', '月臺')).toBe(true);
    expect(mentions('牛 奶！', '牛奶')).toBe(true);
    expect(mentions('早餐會喝', '牛奶')).toBe(false);
  });

  it('a guess is the word itself, its variants folded', () => {
    expect(sameWord('陽臺', '陽台')).toBe(true);
    expect(sameWord(' 裏面 ', '裡面')).toBe(true);
    expect(sameWord('陽台燈', '陽台')).toBe(false);
    expect(normalize('ＡＢＣ 臺')).toBe('abc台');
  });
});
