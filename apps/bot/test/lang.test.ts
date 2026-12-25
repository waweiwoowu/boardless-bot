import type {GameDef} from '@boardless/engine';
import {avalonGame} from '@boardless/game-avalon';
import {describe, expect, it} from 'vitest';
import {messages} from '../src/copy/i18n.js';
import {PEOPLE, world, type Person} from './helpers/world.js';

/**
 * `/lang` (03 §11): a user picks 繁體中文 or English over their Telegram client's language, or follows it again. The
 * choice is `users.lang`, which every message to that user reads — fan-out included — and their table is redrawn in it.
 */

const {ming, hua, wang, amy, ken} = PEOPLE;
const zh = messages('zh');
const en = messages('en');
const games = [avalonGame as GameDef];

describe('/lang', () => {
  it('shows the language in use and three buttons; a tap switches, and everything after speaks it', async () => {
    const w = world({games});
    await w.say(ming, '/lang');
    expect(w.last(ming)).toBe(zh.langNow(false));
    const picker = w.transport.last(ming.id)!;
    expect(w.buttonsOf(picker).map((b) => b.label)).toEqual([
      '繁體中文',
      'English',
      '🔄 跟隨 Telegram',
    ]);
    expect(await w.tap(ming, 'English')).toEqual({});
    expect(w.store.users.get(ming.id)?.lang).toBe('en');
    expect(w.transport.get(ming.id, picker.id)?.message.text).toBe('🌐 English');
    expect(w.last(ming)).toBe(en.langSet(true));
    await w.say(ming, '/help');
    expect(w.last(ming)).toBe(en.help());
    await w.say(ming, '/lang');
    expect(w.last(ming)).toBe(en.langNow(true));
  });

  it('takes the language as an argument too, in either language, and follows Telegram again on `auto`', async () => {
    const w = world({games});
    await w.say(amy, '/lang 中文'); // an English client
    expect(w.store.users.get(amy.id)?.lang).toBe('zh');
    expect(w.last(amy)).toBe(zh.langSet(true));
    await w.say(amy, '/lang AUTO');
    expect(w.store.users.get(amy.id)?.lang).toBeNull();
    expect(w.last(amy)).toBe(en.langSet(false));
    await w.say(amy, '/language zh');
    expect(w.store.users.get(amy.id)?.lang).toBe('zh');
    await w.say(amy, '/lang klingon');
    expect(w.last(amy)).toBe(zh.langUsage());
    expect(w.logs).toContain(`[bot] ${amy.id} language: zh`);
  });

  it('redraws the lobby card in the new language, for that player only', async () => {
    const w = world({codes: ['4821'], games});
    await w.say(ming, '/new 阿瓦隆');
    await w.say(hua, '/join 4821');
    const huaCalls = () => w.transport.calls.filter((c) => c.chatId === hua.id).length;
    const before = huaCalls();
    await w.say(ming, '/lang en');
    expect(w.pinned(ming)[0]).toMatch(/^🏰 Avalon｜table 4821\n/);
    expect(w.pinned(hua)[0]).toMatch(/^🏰 阿瓦隆｜桌號 4821\n/);
    expect(huaCalls()).toBe(before);
  });

  it('redraws the card, its question included, in the new language during a game', async () => {
    const w = world({codes: ['4821'], games});
    await w.say(ming, '/new 阿瓦隆');
    for (const p of [hua, wang, amy, ken]) await w.say(p, '/join 4821');
    await w.tap(ming, '設定');
    await w.tap(ming, '首任隊長'); // seat 1 leads
    await w.say(ming, '/go');
    await w.say(ming, '/lang en');
    const cardOf = (p: Person) => w.transport.last(p.id)!.message;
    expect(cardOf(ming).text).toMatch(/^👑 You lead: pick 2｜/);
    const labels = () => w.buttonsOf(w.transport.last(ming.id)!).map((b) => b.label);
    expect(labels().slice(-4)).toEqual(['✅ Confirm (0/2)', '👁 Role', '📜 Record', '⋯']);
    // The table goes on, and later messages to this player are in English too.
    await w.say(ming, '1 2');
    await w.tap(ming, 'Confirm');
    expect(cardOf(ming).text).toMatch(/^🗳️ Send this team\?/);
    expect(cardOf(hua).text).toMatch(/^🗳️ 投票：這隊出任務嗎？/);
  });
});
