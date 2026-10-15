import {describe, expect, it} from 'vitest';
import {normalizeWord, pairKey, pairProblem} from '../src/index.js';

describe('a word as words are compared', () => {
  it('folds full-width forms and drops spaces, punctuation and symbols', () => {
    expect(normalizeWord(' 牛 奶！')).toBe('牛奶');
    expect(normalizeWord('牛奶～')).toBe('牛奶');
    expect(normalizeWord('ＡＢＣ')).toBe('abc');
    expect(normalizeWord('「豆漿」')).toBe('豆漿');
  });
});

describe('a pair’s key', () => {
  it('is the same whichever word comes first', () => {
    expect(pairKey('牛奶', '豆漿')).toBe(pairKey('豆漿', '牛奶'));
    expect(pairKey(' 牛奶', '豆漿。')).toBe(pairKey('牛奶', '豆漿'));
    expect(pairKey('牛奶', '豆漿')).not.toBe(pairKey('牛奶', '米漿'));
  });
});

describe('the rules a pair must pass (07 §5.3)', () => {
  it('passes a good pair', () => {
    expect(pairProblem('牛奶', '豆漿')).toBeUndefined();
    expect(pairProblem('掃地機器人', '吸塵器')).toBeUndefined();
  });

  it('refuses a word too short or too long', () => {
    expect(pairProblem('貓', '狗狗')).toBe('length');
    expect(pairProblem('貓咪', '一隻很可愛的小狗')).toBe('length');
  });

  it('refuses anything but Han characters', () => {
    expect(pairProblem('KTV', '夜店')).toBe('script');
    expect(pairProblem('3C店', '書店')).toBe('script');
  });

  it('refuses the same word twice, written alike or not', () => {
    expect(pairProblem('牛奶', '牛奶')).toBe('same');
    expect(pairProblem('牛奶', '牛 奶')).toBe('same');
  });

  it('refuses a word inside the other', () => {
    expect(pairProblem('牛奶', '牛奶糖')).toBe('contains');
    expect(pairProblem('太陽眼鏡', '眼鏡')).toBe('contains');
  });
});
