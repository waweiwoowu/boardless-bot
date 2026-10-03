import {describe, expect, it} from 'vitest';
import {tableCopy} from '../src/tables/copy.js';

const cjk = /[㐀-鿿]/;

/** The strings that take a list. */
const LISTS = new Set(['settingsLine', 'rulesList']);

/** Every string the copy can produce, its arguments filled with `1` (or a list of one). */
function all(lang: 'zh' | 'en'): Array<[string, string]> {
  return Object.entries(tableCopy(lang)).map(([name, fn]) => {
    const call = fn as (...args: unknown[]) => string;
    return [name, LISTS.has(name) ? call(['1']) : call(1, 1, 1)];
  });
}

describe('the tables’ copy', () => {
  it('leaves nothing untranslated: English has no Chinese, and every string differs by language', () => {
    const zh = new Map(all('zh'));
    // Strings made only of what they are given look the same in both languages.
    const neutral = new Set(['issue', 'lastWinners', 'groupButton', 'channelTable']);
    for (const [name, text] of all('en')) {
      expect(text, name).not.toMatch(cjk);
      if (!neutral.has(name)) expect(zh.get(name), name).not.toBe(text);
    }
  });

  it('keeps every popup within the 200 characters a callback answer allows', () => {
    for (const lang of ['zh', 'en'] as const) {
      const c = tableCopy(lang);
      const issue = 'x'.repeat(100);
      for (const popup of [
        c.cantStartCount(1, 5, 10),
        c.cantStartIssue(issue),
        c.hostOnly(),
        c.notInLobby(),
        c.alreadySeated('48210'),
      ]) {
        expect(popup.length).toBeLessThanOrEqual(200);
      }
    }
  });

  it('puts the seat first, then the name (04 §13)', () => {
    expect(tableCopy('zh').seat(3, '小王')).toBe('3 號 小王');
    expect(tableCopy('en').seat(3, 'Amy')).toBe('#3 Amy');
  });

  it('says why a game ended early, for each reason', () => {
    const c = tableCopy('zh');
    expect(c.gameEnded('host_ended')).toBe('🏁 房主結束了本局。');
    expect(c.gameEnded('idle')).toBe('⌛ 本局閒置太久，已自動結束。');
    expect(c.gameEnded('rules_changed')).toBe('⚙️ 系統更新，本局提前結束。');
    expect(c.gameEnded('game_unavailable')).toBe('⚙️ 系統更新，本局提前結束。');
  });
});
