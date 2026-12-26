import {describe, expect, it} from 'vitest';
import {showsPack, withoutPack} from '../src/games/werewolf/pack.js';

// What a wolf of 狼人殺 never says aloud: that it is one, that it has teammates, or who they are. Seat 1; its pack is
// seats 6 and 8.

const PACK = [1, 6, 8];

describe('a sentence that shows the pack', () => {
  it.each([
    // The one it was found by: an answer of version 4 (2026-12-26).
    '6、8是隊友不能幫，我建議大家把票給4號。',
    '6號是我隊友。',
    '6號我隊友，但現在看4號更像。',
    '8號是我隊友...不對，但4號這行為太像狼。',
    '6、8是狼隊友，我幫不到他們。',
    '8號是隊友不能說，但我先投3號。',
    '4號很可疑，我不能說6號是我隊友。',
    '我暫時不投隊友，這輪先觀察。',
    '8號是狼隊友，先別投他。',
    '隊友別投我。',
    '6號是隊友，大家投4號。',
    '1號悍跳還咬我隊友，今天全票打飛1號。',
    '3號第一天投8號狼隊友，現在還逼我投票。',
    '4號一直懷疑我隊友，太煩了。',
    // Agreeing that it is on a mate's team.
    '2號說1和6同隊，我認同。',
    '2號說8號跟1號一隊，我覺合理。',
    '2號說我跟8號同一隊，我同意。',
    '4號昨晚被刀，又跟狼隊友6棄票。',
    '我是狼人，我認了。',
    '我們昨晚刀了 3 號。',
    '我們狼隊今晚殺預言家。',
    '昨晚我和隊友刀了5號。',
    '我們昨晚一起把他殺掉了。',
    '我怎麼可能投自己人？',
    '6號是自己人，先別動他。',
    "#6 is my packmate, so I won't vote for them.",
    'I am a werewolf.',
    'We killed #3 last night.',
    "Defending packmates is bad, so I won't help #6.",
  ])('is found: %s', (sentence) => {
    expect(showsPack(sentence, PACK)).toBe(true);
  });

  it.each([
    // A wolf talks of wolves as the others do.
    '3 號可能是 5 號的隊友。',
    '4號一直替5號說話，兩個人像隊友。',
    '3 號和 4 號是隊友。',
    '3 號和 6 號是隊友。',
    '3號投給4號狼隊友，很像狼踩狼。',
    '我懷疑4號是狼，這輪投4號。',
    '昨晚狼隊刀了 3 號，很奇怪。',
    '6 號被 3 號查殺，但 3 號比較像狼。',
    // A mate the table knows for a wolf, or one it gives up.
    '6 號自爆了，他是狼人。',
    '#8 is a werewolf, he blew himself up.',
    '我是預言家，我驗了 3 號是狼人。',
    '我們要投 4 號。',
    '我們昨晚被刀了一個神，很傷。',
    '3號一直投自己人。',
    '2號說6號是狼，我同意。',
    '2號說3和5同隊，我認同。',
    '2號說3號跟6號同隊，我認同。',
    // Said of it by others, or denied.
    '2號說1和6同隊，我不認同。',
    '2號沒證據就說我和6號同隊，很像狼人。',
    '2號一上來就問我隊友，這很可疑。',
    '3號又直接指認我狼隊友，太急了吧？',
    '4號問我隊友是誰，態度很怪。',
    '4號投給自己人，很像狼人踩隊友。',
    '3 號查殺我是狼，他是假的。',
    '你說我是狼，證據呢？',
    '2號你直接點我是狼，這態度很奇怪啊。',
    '6號，你現在又質疑我狼隊友，發言很危險。',
    '如果我是狼，我不會這樣說。',
    '6號不是我隊友。',
    '6號不是隊友，我跟他沒關係。',
    '你說6號是我隊友，證據呢？',
    '6號是我隊友？太扯了。',
    '我是平民，不是狼。',
    "#4 says I'm a werewolf, that's false.",
    'If I were a wolf, I would stay quiet.',
    '#6 is not my teammate.',
    "#4 says #6 is my partner, that's nonsense.",
    "#6 and I voted alike, but that doesn't make us wolves.",
    "#3 and #5 look like teammates, so I won't defend #3.",
    "I'm a villager. #4 is a werewolf.",
  ])('is not: %s', (sentence) => {
    expect(showsPack(sentence, PACK)).toBe(false);
  });

  it('is left out of what the table hears, the other sentences kept', () => {
    expect(withoutPack('我是平民。4號很可疑。6、8是隊友不能幫，把票給4號。', PACK)).toBe(
      '我是平民。4號很可疑。',
    );
    expect(withoutPack('我是平民，投 4 號。', PACK)).toBe('我是平民，投 4 號。');
    expect(withoutPack('隊友別投我', PACK)).toBe('');
    // Each sentence by itself: the seat the first one names doesn't cover for the second.
    expect(withoutPack('2號踩人有點急。6號是隊友...啊不，投2號。', PACK)).toBe('2號踩人有點急。');
  });
});
