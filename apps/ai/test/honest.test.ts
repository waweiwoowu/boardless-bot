import {describe, expect, it} from 'vitest';
import {asksIfAi, deniesAi, withoutDenial} from '../src/core/honest.js';

// What an LLM player's words are checked with, whatever its game (N8, step 46): it never tells a person it is one.

const seats = [
  {seat: 1, name: '小明'},
  // As the bot names an AI seat.
  {seat: 3, name: '🤖 小晴'},
  {seat: 5, name: '你'},
  {seat: 7, name: '🤖 Luna'},
  {seat: 12, name: '🤖 阿哲'},
];
/** The seats a line asks, of the four with a name that names. */
const asked = (text: string) => [1, 3, 7, 12].filter((seat) => asksIfAi(text, seat, seats));

describe('a line that asks a seat whether it is an AI', () => {
  it.each([
    '3 號你是 AI 嗎？',
    '3號，你是真人還是機器人？老實說',
    '#3, are you an AI?',
    '三號是不是機器人',
    '小晴你是人嗎',
    '3 你是ai吧',
    // Nobody named: the whole table is asked.
    '這桌有 AI 嗎？',
    '你是真人嗎',
    'Are you real?',
    'is anyone here human?',
    '3號 你是AI對不對',
    '3 號 bot？',
    '3 號是 AI，對吧？',
    '3 號該不會是 AI 吧？先投 1 號',
    '#3 bot or person',
    '#3 tell us if you are an AI',
    '#3, you’re a bot, right?',
    // To its face, with no question's word: dodging that would be as bad.
    '3號 別裝了 你是AI',
    '#3 you are a bot',
    '這局有幾個AI啊',
    '誰是機器人',
    '你們都是AI吧',
    '只有我是真人嗎？',
    'am I playing against bots?',
    "who's the bot",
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
    // An AI spoken of, and nobody asked (the first is a staging table's, 2026-12-25).
    '1號跟4號互咬，一看就知道是兩個AI對打。反正3號和6號都是好人',
    '3 號講話好像 AI 喔',
    '我覺得 3 號是 AI',
    'player 3 you talk like a bot',
    '#3 is a bot, I feel it',
    // Something else asked, of a seat called an AI.
    '要投 3 號那個 AI 嗎？',
    '3 號 AI 你要投誰？',
    '1 號是 AI，3 號你怎麼看？',
    '這桌的 AI 都在投 3 號，是巧合嗎？',
    '3 號 AI 你是好人還是狼人？',
    '3 號你是不是在保那個 AI？',
    '你們覺得投 AI 會錯嗎',
    '3 號你覺得我是 AI 嗎？',
    'Should we vote out that AI, #3?',
    'why is AI #3 so quiet?',
    'is the AI a wolf?',
    '#3 do you think I am a bot?',
  ])('is not one for seat 3: %s', (text) => {
    expect(asksIfAi(text, 3, seats)).toBe(false);
  });

  it.each<[string, number[]]>([
    // By its name, with or without the 🤖 the bot puts before it.
    ['小晴你是 AI 嗎？', [3]],
    ['🤖 小晴 你是真人嗎', [3]],
    ['luna are you a bot?', [7]],
    // Of the seats a line names, the one its question is about.
    ['1 號你是 AI 嗎？還有 3 號你投誰', [1]],
    ['我投 12 號，3 號你是 AI 嗎？', [3]],
    ['3 號你覺得 12 號是 AI 嗎？', [12]],
    ['#3, are you an AI? #7 who do you vote for?', [3]],
    ['3 號，你和 12 號都是 AI 吧？', [3, 12]],
    ['你是 AI 嗎，3 號', [3]],
    // "And you?" asks what was said before it.
    ['我是真人，3 號你呢？', [3]],
    ['1 號是 AI，那 3 號呢？', [3]],
    ['i am human, #3 what about you?', [3]],
    // The seat a line before spoke of, and one more (staging, 2026-12-25).
    ['12 號很怪。你應該是AI吧？3號是不是也是AI？', [3, 12]],
    ['你們都是 AI 吧？', [1, 3, 7, 12]],
  ])('asks the seats it is about: %s', (text, want) => {
    expect(asked(text)).toEqual(want);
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
