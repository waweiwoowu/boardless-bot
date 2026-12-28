import {reject, type GameDef, type Rejection} from '@boardless/engine';
import {avalonGame} from '@boardless/game-avalon';
import {werewolfGame} from '@boardless/game-werewolf';
import {describe, expect, it} from 'vitest';
import {tableCopy} from '../src/tables/copy.js';

const cjk = /[㐀-鿿]/;

/** The strings that take a list. */
const LISTS = new Set([
  'settingsLine',
  'changedLine',
  'devLine',
  'devSightLine',
  'cardWaits',
  'startAi',
]);
/** Those that cut a text short. */
const TEXTS = new Set(['groupButton']);

/** Every string the copy can produce, its arguments filled with `1` (as a text, or in a list of one, where it must be). */
function all(lang: 'zh' | 'en'): Array<[string, string]> {
  return Object.entries(tableCopy(lang)).map(([name, fn]) => {
    const call = fn as (...args: unknown[]) => string;
    if (TEXTS.has(name)) return [name, call('1', '1')];
    return [name, LISTS.has(name) ? call(['1'], ['1']) : call(1, 1, 1)];
  });
}

describe('the tables’ copy', () => {
  it('leaves nothing untranslated: English has no Chinese, and every string differs by language', () => {
    const zh = new Map(all('zh'));
    // Strings made only of what they are given look the same in both languages.
    const neutral = new Set([
      'issue',
      'lastWinners',
      'channelTable',
      'stepDown',
      'stepUp',
      'stepperButton',
      'aiAddButton',
      'aiRemoveButton',
      'cardMoreButton',
      'cardClock',
    ]);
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

  it('says every game’s secret refusal in 👁 within 200 characters, at twelve seats (the review before P6, F7)', () => {
    const secret = (r: Rejection): Rejection => ({...r, secret: true});
    const refusals: Array<[GameDef, Rejection]> = [
      [avalonGame as GameDef, secret(reject('good_must_succeed'))],
      [avalonGame as GameDef, secret(reject('target_evil'))],
      ...[
        reject('no_task'),
        reject('guard_repeat', {seat: 12}),
        reject('seer_self'),
        reject('seer_repeat', {seat: 12}),
        reject('witch_wait'),
        reject('witch_save_only', {seat: 12}),
        reject('witch_no_poison'),
        reject('witch_poison_self'),
        reject('wolf_tie', {tied: '0,10,11,12'}),
        reject('wolf_agree', {target: 12}),
        reject('no_ability'),
        reject('poisoned'),
        reject('ability_lost'),
        reject('no_aim'),
        reject('boom_refused'),
        reject('duel_refused'),
        reject('duel_target', {seat: 12}),
        reject('duel_usage'),
      ].map((r): [GameDef, Rejection] => [werewolfGame as GameDef, secret(r)]),
    ];
    for (const lang of ['zh', 'en'] as const) {
      const c = tableCopy(lang);
      expect(c.secretRefusal().length).toBeLessThanOrEqual(200);
      for (const [game, r] of refusals) {
        const popup = c.secretRefusalPeek(game.ui.rejection(r, lang));
        expect(popup.length, `${r.rejected} (${lang})`).toBeLessThanOrEqual(200);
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
