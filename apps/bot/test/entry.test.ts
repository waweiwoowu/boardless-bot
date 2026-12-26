import type {GameDef} from '@boardless/engine';
import {toyGame} from '@boardless/engine/toy';
import {avalonGame} from '@boardless/game-avalon';
import {spyGame} from '@boardless/game-spy';
import {werewolfGame} from '@boardless/game-werewolf';
import {describe, expect, it} from 'vitest';
import {messages} from '../src/copy/i18n.js';
import {startButtons} from '../src/tables/entry.js';
import {dealOf, playToEnd, SIX} from './helpers/spy.js';
import {lobby, PEOPLE, world, type Person, type World} from './helpers/world.js';

/**
 * The way in (20261225's 04 §4): /start and /help with buttons, 🎲 開新桌's page, a way on for whoever is left without a
 * table, and an answer that does the thing instead of naming a command.
 */

const {ming, hua, amy} = PEOPLE;
const games = [avalonGame, werewolfGame, spyGame, toyGame] as GameDef[];
const labels = (w: World, who: Person) =>
  (w.transport.last(who.id)?.message.buttons ?? []).map((row) => row.map((b) => b.label));

describe('/start and 📖', () => {
  it('says what this is in a few lines, with 🎲, 🌐 and 📖 under it, each its command', async () => {
    const w = world({games});
    await w.say(ming, '/start');
    expect(w.last(ming)).toBe(messages('zh').welcome(4));
    expect(labels(w, ming)).toEqual([['🎲 開新桌'], ['🌐 公開牌桌', '📖 怎麼玩']]);
    await w.tap(ming, '公開牌桌');
    expect(w.last(ming)).toMatch(/^🌐 現在沒有公開的牌桌。/);
    expect(labels(w, ming)).toEqual([['🎲 開新桌']]);
    await w.tap(ming, '怎麼玩');
    expect(w.last(ming)).toBe(messages('zh').help());
    await w.tap(ming, '🎲 開新桌');
    expect(w.last(ming)).toBe('🎲 開新桌：玩哪個？');
    // Never a command nobody offered.
    expect(await w.pressData(ming, 'st:0:0:whitelist')).toEqual({text: '這個按鈕已過期'});
    expect(await w.pressData(ming, 'st:0:0:')).toEqual({text: '這個按鈕已過期'});
  });

  it('shows each game’s rules from 📖, which stays; 🎲 only for someone without a table', async () => {
    const w = world({games});
    await w.say(ming, '/help');
    expect(labels(w, ming)).toEqual([
      ['🏰 阿瓦隆', '🐺 狼人殺'],
      ['🕵️ 誰是臥底', '🧪 多數決（測試）'],
      ['🎲 開新桌'],
    ]);
    await w.tap(ming, '狼人殺');
    expect(w.last(ming)).toBe(werewolfGame.ui.rules('zh'));
    expect(w.texts(ming)[0]).toBe(messages('zh').help());
    await w.say(ming, '/new 誰是臥底');
    await w.say(ming, '/help');
    expect(labels(w, ming).flat()).not.toContain('🎲 開新桌');
  });

  it('brings their table back to someone who has one', async () => {
    const w = world({codes: ['4821']});
    await lobby(w, [ming, hua]);
    await w.say(hua, '👍');
    await w.say(hua, '/start');
    expect(w.last(hua)).toMatch(/^🧪 多數決（測試）｜桌號 4821\n/);
    expect(w.texts(hua)).toHaveLength(1);
  });
});

describe('🎲 開新桌’s page', () => {
  it('opens in person the first time; 線上 marks the page in place, and the game opens the table', async () => {
    const w = world({games, codes: ['4821']});
    await w.say(ming, '/new');
    expect(labels(w, ming)).toEqual([
      ['線上', '面對面 ✓'],
      ['🏰 阿瓦隆', '🐺 狼人殺'],
      ['🕵️ 誰是臥底', '🧪 多數決（測試）'],
    ]);
    await w.tap(ming, '線上');
    expect(w.texts(ming)).toHaveLength(1);
    expect(labels(w, ming)[0]).toEqual(['線上 ✓', '面對面']);
    await w.tap(ming, '誰是臥底');
    expect(w.tableOf(ming)).toMatchObject({game_type: 'spy', mode: 'online'});
    // The page is gone: the card is all there is.
    expect(w.texts(ming)).toEqual([expect.stringMatching(/^🕵️ 誰是臥底｜桌號 4821\n/)]);
  });

  it('is set as the host’s last table was, typed or tapped; another host’s doesn’t count', async () => {
    const w = world({games, codes: ['4821', '1234', '5678', '2222']});
    await w.say(ming, '/new 誰是臥底');
    await w.tap(ming, '設定');
    await w.tap(ming, '線上');
    await w.say(ming, '/leave');
    await w.tap(ming, '🎲 開新桌');
    expect(labels(w, ming)[0]).toEqual(['線上 ✓', '面對面']);
    await w.say(ming, '/new 狼人殺');
    expect(w.tableOf(ming)?.mode).toBe('online');
    await w.say(hua, '/new 狼人殺');
    expect(w.tableOf(hua)?.mode).toBe('in_person');
    // The last one, not the first: back in person, and so is the next.
    await w.tap(ming, '設定');
    await w.tap(ming, '面對面');
    await w.say(ming, '/leave');
    await w.say(ming, '/new');
    expect(labels(w, ming)[0]).toEqual(['線上', '面對面 ✓']);
  });

  it('still opens a table from a button sent before the page had modes', async () => {
    const w = world({games, codes: ['4821']});
    await w.pressData(ming, 'n:0:0:toy');
    expect(w.tableOf(ming)).toMatchObject({game_type: 'toy', mode: 'in_person'});
  });

  it('keeps the page when no table can be opened', async () => {
    const w = world({games});
    await w.say(ming, '/new');
    w.tables.setPaused(true);
    await w.tap(ming, '誰是臥底');
    expect(w.tableOf(ming)).toBeUndefined();
    expect(w.texts(ming)).toEqual([
      '🎲 開新桌：玩哪個？',
      expect.stringMatching(/^🛠️ 機器人維護中/),
    ]);
  });
});

describe('left without a table', () => {
  it('says a leave, a removal and a closed table once, with 🎲 under it', async () => {
    const w = world({codes: ['4821']});
    await lobby(w, [ming, hua, amy]);
    await w.say(hua, '/leave');
    expect(w.texts(hua)).toEqual(['👋 你已離開牌桌 4821。']);
    expect(labels(w, hua)).toEqual([['🎲 開新桌']]);
    await w.say(ming, '/kick 2');
    expect(w.texts(amy)).toEqual(['👢 The host removed you from table 4821.']);
    expect(labels(w, amy)).toEqual([['🎲 New table']]);
    await w.say(ming, '/end');
    await w.tap(ming, '結束牌桌');
    expect(w.last(ming)).toBe('🏁 牌桌 4821 已結束，謝謝遊玩！');
    await w.tap(ming, '🎲 開新桌');
    expect(w.last(ming)).toBe('🎲 開新桌：玩哪個？');
  });

  it('has the start buttons under every answer that says there is no table', async () => {
    const w = world({codes: ['4821']});
    for (const text of ['/table', '/leave', '/role', '你好']) {
      await w.say(ming, text);
      expect(w.transport.last(ming.id)?.message.buttons, text).toEqual(startButtons('zh'));
    }
    // A sticker too; at a table its answer has none, since the way in is that table.
    w.app.nonText(w.caller(ming));
    await w.settle();
    expect(w.last(ming)).toBe(messages('zh').nonText());
    expect(w.transport.last(ming.id)?.message.buttons).toEqual(startButtons('zh'));
    await w.say(ming, '/new toy');
    w.app.nonText(w.caller(ming));
    await w.settle();
    expect(w.last(ming)).toBe(messages('zh').nonText());
    expect(w.transport.last(ming.id)?.message.buttons).toBeUndefined();
  });
});

describe('text nobody reads', () => {
  it('brings the card back in a lobby: in person, and online with nobody else to read it', async () => {
    const w = world({codes: ['4821']});
    await lobby(w, [ming, hua]);
    await w.say(hua, '你好');
    expect(w.texts(hua)).toEqual([expect.stringMatching(/^🧪 多數決（測試）｜桌號 4821\n/)]);
    expect(w.pinned(hua)).toHaveLength(1);

    const alone = world({codes: ['1234']});
    await alone.say(ming, '/new toy');
    await alone.tap(ming, '設定');
    await alone.tap(ming, '線上');
    await alone.tap(ming, '返回');
    const before = alone.transport.last(ming.id)!.id;
    await alone.say(ming, '有人嗎');
    expect(alone.texts(ming)).toHaveLength(1);
    expect(alone.transport.last(ming.id)!.id).not.toBe(before);
    // Someone to read it: table talk again.
    await alone.say(hua, '1234');
    await alone.say(ming, '有人了');
    expect(alone.last(hua)).toBe('💬 1 號 小明：有人了');
  });

  it('brings whoever is on the last result that result again, as /table does', async () => {
    const w = world({codes: ['4821'], games});
    const [host, ...others] = SIX;
    await w.say(host!, '/new 誰是臥底');
    for (const p of others) await w.say(p, '4821');
    await w.say(host!, '/go');
    const gameId = w.runner.gameOf(w.tableOf(host!)!.id)!;
    await playToEnd(w, gameId, dealOf(w, gameId), SIX);
    for (const [who, text] of [
      [ming, '再來一局吧'],
      [hua, '/table'],
    ] as const) {
      const before = w.transport.messages(who.id).length;
      const {id} = w.transport.last(who.id)!;
      const rows = labels(w, who);
      await w.say(who, text);
      expect(w.last(who)).toMatch(/^🏆 平民贏了！/);
      expect(w.transport.last(who.id)!.id).not.toBe(id);
      expect(labels(w, who)).toEqual(rows);
      expect(w.transport.messages(who.id)).toHaveLength(before);
    }
  });
});
