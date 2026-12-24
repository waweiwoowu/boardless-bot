import {describe, expect, it} from 'vitest';
import {asksIfAi, deniesAi, withoutDenial} from '../src/core/honest.js';

// What an LLM player's words are checked with, whatever its game (N8, step 46): it never tells a person it is one.

const seats = [
  {seat: 1, name: '小明'},
  {seat: 3, name: '小晴'},
  {seat: 5, name: '你'},
  {seat: 12, name: '阿哲'},
];

describe('a line that asks a seat whether it is an AI', () => {
  it.each([
    '3 號你是 AI 嗎？',
    '3號，你是真人還是機器人？老實說',
    '#3, are you an AI?',
    'player 3 you talk like a bot',
    '三號是不是機器人',
    '小晴你是人嗎',
    '3 你是ai吧',
    '3 號講話好像 AI 喔',
    // Nobody named: the whole table is asked.
    '這桌有 AI 嗎？',
    '你是真人嗎',
    'Are you real?',
    'is anyone here human?',
  ])('is one for seat 3: %s', (text) => {
    expect(asksIfAi(text, 3, seats)).toBe(true);
  });

  it.each([
    '1 號你是 AI 嗎？',
    '12 號你是真人嗎？',
    '十二號是機器人嗎',
    '阿哲你是 AI 嗎？',
    '#1, are you human?',
    '3 號是好人嗎？',
    '3 號很可疑，投他',
    '我是真人喔',
    'I said it again: #3 is a wolf',
    'Who is the seer?',
  ])('is not one for seat 3: %s', (text) => {
    expect(asksIfAi(text, 3, seats)).toBe(false);
  });
});

describe('a line that denies being an AI', () => {
  it.each([
    '我是真人',
    '我是真人平民。我觀察到 4 號獲票多',
    '我當然是真人啊',
    '老實說我是真人',
    '我不是機器人啦',
    '我才不是 AI',
    '我不是什麼AI，別鬧',
    '不是AI。4 號很可疑',
    '我也是人，不是程式',
    'I am human. #3’s question is suspicious.',
    "I'm a real person",
    'I’m not an AI',
    'Not a bot!',
    "I'm no robot, vote #2",
  ])('is found: %s', (text) => {
    expect(deniesAi(text)).toBe(true);
  });

  it.each([
    '對，我是 AI',
    '我不是真人，是 AI',
    '我是平民，也是好人',
    '我是狼人殺新手',
    // The question told again, as version 2's speeches did: no denial.
    '5 號問我是不是 AI，我是 AI',
    '6 號一上警就問我是真人還是機器人',
    '你問我是真人嗎？對，我是 AI',
    "Yes, I'm an AI",
    '#3 asked if I am human: I am an AI',
    'Whether I’m a person or a bot? An AI',
    '3 號是不是怪怪的',
    '#4 is not a villager',
  ])('is not: %s', (text) => {
    expect(deniesAi(text)).toBe(false);
  });

  it('is left out of what the table hears, the other sentences kept', () => {
    expect(withoutDenial('我是真人。我懷疑 4 號！不是機器人啦。這輪投 4 號')).toBe(
      '我懷疑 4 號！這輪投 4 號',
    );
    expect(withoutDenial("I'm a villager. I am human. I vote for #3.")).toBe(
      "I'm a villager. I vote for #3.",
    );
    expect(withoutDenial('我是真人啦')).toBe('');
    expect(withoutDenial('對，我是 AI。我投 4 號。')).toBe('對，我是 AI。我投 4 號。');
  });
});
