import {mkdtempSync, readdirSync, readFileSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {reject, type GameDef, type UiMessage} from '@boardless/engine';
import {toyGame} from '@boardless/engine/toy';
import {spyGame} from '@boardless/game-spy';
import {describe, expect, it} from 'vitest';
import {columns, fit} from '../src/runtime/card.js';
import {DB_FILE, openStore} from '../src/store/database.js';
import type {UiKind} from '../src/store/ui-messages.js';
import {loseCards} from './helpers/card-games.js';
import {height, SCREEN} from './helpers/phone.js';
import {PEOPLE, world, type Person, type World, type WorldOptions} from './helpers/world.js';

/**
 * A game on one card (20261225's 03): when the card is sent again and when it is only edited, its pages, the talk above
 * it, what is typed at the table, and a restart — with the toy game, so that nothing here depends on a game's own
 * words. 誰是臥底's card is in `spy-card.test.ts`; that the card stays last, in `transport.test.ts`.
 */

const {ming, hua, wang, amy} = PEOPLE;
const THREE = [ming, hua, wang];

/**
 * The toy game, saying nothing in a message of its own before the end. Typed, `7` is refused and `9` is
 * refused with a secret reason.
 */
const toyCard: GameDef = {
  ...toyGame,
  module: {
    ...toyGame.module,
    parseText: (state, seat, text) =>
      text === '7'
        ? reject('bad_choice')
        : text === '9'
          ? reject('bad_choice', undefined, true)
          : toyGame.module.parseText!(state, seat, text),
  },
  ui: {
    ...toyGame.ui,
    announce: (before, after, ctx) => (after.over ? toyGame.ui.announce(before, after, ctx) : []),
    history: (view) => [{text: `紀錄：${view.history.length} 輪`}],
  },
};

async function started(
  opts: WorldOptions & {online?: boolean; people?: readonly Person[]} = {},
): Promise<World> {
  const {online, people = THREE, ...rest} = opts;
  const w = world({codes: ['4821'], games: [toyCard], ...rest});
  await w.say(people[0]!, '/new toy');
  if (online) {
    await w.tap(people[0]!, '設定');
    await w.tap(people[0]!, '線上');
    await w.tap(people[0]!, '返回');
  }
  for (const p of people.slice(1)) await w.say(p, '/join 4821');
  await w.say(people[0]!, '/go');
  return w;
}

/** A second bot on the same database and chats. */
async function restarted(w: World, games: readonly GameDef[] = [toyCard]): Promise<World> {
  w.runner.stop();
  const again = world({store: w.store, scheduler: w.scheduler, transport: w.transport, games});
  again.runner.recover(again.scheduler.now());
  await again.settle();
  return again;
}

const card = (w: World, who: Person) => w.transport.screen(who.id).at(-1)!;
const labels = (w: World, who: Person) =>
  (card(w, who).message.buttons ?? []).map((row) => row.map((b) => b.label));
/** The talk: the message right above the card. */
const talk = (w: World, who: Person) => w.transport.screen(who.id).at(-2)!;
const typed = (w: World, who: Person) =>
  w.transport.screen(who.id).filter((m) => m.typed && !m.message.text.startsWith('/'));

describe('a game on one card: sent again or edited (03 §3)', () => {
  it('is one message, the last one, with nothing of the old screens', async () => {
    const w = await started();
    for (const p of THREE) {
      expect(card(w, p).message.text).toMatch(/^選 1 或 2｜第 1 輪\n🪑 你是 \d 號\n\n1 /);
      expect(card(w, p).message.text).toMatch(/\n\n等 1、2、3 號$/);
      expect(card(w, p).message.silent).toBeUndefined(); // it asks: a buzz
      expect(labels(w, p)).toEqual([
        ['1 號球', '2 號球'],
        ['👁 身分', '📜 紀錄', '⋯'],
      ]);
      expect(w.pinned(p)).toEqual([]);
      expect(w.texts(p).some((t) => t.includes('多數決（測試）｜桌號'))).toBe(false);
    }
  });

  it('says whose seat it is under the first line, on every page, from the first one on', async () => {
    const w = await started({online: true, intro: 20_000});
    // Online the seats are shuffled: the test world reverses them.
    const second = (p: Person) => /^🪑 .*$/m.exec(card(w, p).message.text)?.[0];
    const seats = () => THREE.map(second);
    const all = ['🪑 你是 3 號', '🪑 你是 2 號', '🪑 你是 1 號'];
    expect(card(w, ming).message.text).toMatch(/^🎲 開始了/);
    expect(seats()).toEqual(all);
    for (const p of THREE) await w.tap(p, '準備好了');
    expect(card(w, ming).message.text).toMatch(/^選 1 或 2｜第 1 輪\n🪑 你是 3 號\n/);
    expect(seats()).toEqual(all);
    for (const [open, close] of [
      ['紀錄', '紀錄'],
      ['⋯', '返回'],
    ] as const) {
      await w.tap(ming, open);
      expect(second(ming), open).toBe('🪑 你是 3 號');
      await w.tap(ming, close);
    }
    await w.say(ming, '/end');
    expect(card(w, ming).message.text).toMatch(/\n🪑 你是 3 號\n+確定要結束本局嗎/);
  });

  it('edits everyone’s, silently, when someone moves', async () => {
    const w = await started();
    const ids = THREE.map((p) => card(w, p).id);
    await w.tap(ming, '1 號球');
    expect(THREE.map((p) => card(w, p).id)).toEqual(ids);
    expect(labels(w, ming)[0]).toEqual(['✓ 1 號球', '2 號球']);
    expect(labels(w, hua)[0]).toEqual(['1 號球', '2 號球']);
    for (const p of THREE) expect(card(w, p).message.text).toMatch(/\n\n等 2、3 號$/);
  });

  it('counts who is missing where their numbers would make the longest line: it sets the buttons’ width', async () => {
    const short: GameDef = {
      ...toyCard,
      ui: {
        ...toyCard.ui,
        card: (view, prompts, ctx) => ({
          ...toyCard.ui.card!(view, prompts, ctx),
          title: '選 1 或 2 吧',
          table: [],
        }),
      },
    };
    const w = await started({games: [short]});
    expect(card(w, hua).message.text).toBe('選 1 或 2 吧\n🪑 你是 2 號\n\n等 3 人');
    await w.tap(ming, '1 號球');
    // Two numbers are no longer than the first line.
    expect(card(w, hua).message.text).toBe('選 1 或 2 吧\n🪑 你是 2 號\n\n等 2、3 號');
  });

  it('gives the seat’s own part a line of its own where the last line would be the longest, for as long as it asks', async () => {
    const own: GameDef = {
      ...toyCard,
      ui: {
        ...toyCard.ui,
        card: (view, prompts, ctx) => ({
          ...toyCard.ui.card!(view, prompts, ctx),
          title: '選 1 或 2，還可以改',
          table: [],
          ...(view.myVote === null ? {} : {mine: '✅ 你選好了'}),
        }),
      },
    };
    const w = await started({games: [own]});
    await w.tap(ming, '1 號球');
    // With all three missing it would be too long: decided by that, so it doesn't change as the others answer.
    expect(card(w, ming).message.text).toBe(
      '選 1 或 2，還可以改\n🪑 你是 1 號\n\n✅ 你選好了\n等 2、3 號',
    );
    await w.tap(hua, '1 號球');
    expect(card(w, ming).message.text).toBe(
      '選 1 或 2，還可以改\n🪑 你是 1 號\n\n✅ 你選好了\n等 3 號',
    );
  });

  it('in person comes again with a buzz at every new question, the old one gone', async () => {
    const w = await started();
    const ids = THREE.map((p) => card(w, p).id);
    for (const p of THREE) await w.tap(p, '1 號球');
    for (const [i, p] of THREE.entries()) {
      expect(card(w, p).id).not.toBe(ids[i]);
      expect(w.transport.get(p.id, ids[i]!)!.deleted).toBe(true);
      expect(card(w, p).message.text).toContain('第 2 輪');
      expect(card(w, p).message.silent).toBeUndefined();
    }
  });

  it('comes once, below what the game announces with the question', async () => {
    const w = await started({
      games: [{...toyCard, ui: {...toyCard.ui, announce: toyGame.ui.announce}}],
    });
    await w.tap(ming, '1 號球');
    await w.tap(hua, '1 號球');
    const from = w.transport.calls.length;
    await w.tap(wang, '1 號球');
    const sent = w.transport.calls
      .slice(from)
      .filter((c) => c.chatId === hua.id && c.method === 'send');
    expect(sent.map((c) => c.message!.text.split(/[：｜]/)[0])).toEqual([
      '🗳️ 第 1 輪結果',
      '選 1 或 2',
    ]);
    expect(sent[1]!.message!.silent).toBeUndefined();
  });

  it('online turns into the question in place for who tapped or typed in the last 30 seconds (Q8)', async () => {
    const w = await started({online: true});
    await w.tap(ming, '1 號球');
    await w.advance(10_000);
    await w.say(hua, '1');
    await w.advance(20_000);
    const ids = THREE.map((p) => card(w, p).id); // after the reminder halfway, 小王's
    await w.tap(wang, '1 號球');
    // 小明 tapped 30 seconds ago: a new card, with a buzz. 阿華 typed 20 seconds ago, 小王 just tapped: the same one.
    expect(card(w, ming).id).not.toBe(ids[0]);
    expect(card(w, ming).message.silent).toBeUndefined();
    expect(card(w, hua).id).toBe(ids[1]);
    expect(card(w, wang).id).toBe(ids[2]);
    for (const p of THREE) expect(card(w, p).message.text).toContain('第 2 輪');
  });

  it('comes again with a buzz at the reminder halfway and at 🔔, only for who is missing', async () => {
    const w = await started({online: true});
    await w.tap(ming, '1 號球');
    const ids = THREE.map((p) => card(w, p).id);
    await w.advance(30_000);
    expect(card(w, ming).id).toBe(ids[0]);
    const halfway = [hua, wang].map((p) => card(w, p));
    expect(halfway.map((m) => ids.includes(m.id))).toEqual([false, false]);
    expect(halfway.map((m) => m.message.silent)).toEqual([undefined, undefined]);
    // 🔔 is on the host's ⋯; pressing it brings their own card back to the game.
    await w.tap(ming, '⋯');
    expect(await w.tap(ming, '提醒')).toMatchObject({text: expect.stringContaining('2')});
    expect(labels(w, ming).at(-1)).toEqual(['👁 身分', '📜 紀錄', '⋯']);
    expect(card(w, ming).id).toBe(ids[0]);
    expect(card(w, hua).id).not.toBe(halfway[0]!.id);
    expect(card(w, hua).message.silent).toBeUndefined();
  });

  it('counts the last ten seconds down on the card itself', async () => {
    const w = await started({online: true});
    expect(card(w, hua).message.text).toMatch(/\n\n等 [^　]+　⏰ 12:01:00$/);
    await w.advance(51_000);
    const {id} = card(w, hua);
    expect(card(w, hua).message.text).toMatch(/　⏳ 剩 10 秒$/);
    await w.advance(6_000);
    expect(card(w, hua).message.text).toMatch(/　⏳ 剩 3 秒$/);
    expect(card(w, hua).id).toBe(id);
  });

  it('/table brings it to the bottom without a sound; /role opens its ⋯ where it is', async () => {
    const w = await started();
    const {id} = card(w, hua);
    await w.say(hua, '/table');
    expect(card(w, hua).id).not.toBe(id);
    expect(card(w, hua).message).toMatchObject({silent: true});
    expect(
      w.transport.screen(hua.id).filter((m) => m.message.text.includes('第 1 輪')),
    ).toHaveLength(1);
    const again = card(w, hua).id;
    await w.say(hua, '/role');
    expect(card(w, hua).id).toBe(again);
    expect(labels(w, hua)).toEqual([['📖 規則'], ['🚪 離開'], ['👁 身分', '📜 紀錄', '⬅️ 返回']]);
  });

  it('is drawn again in another language', async () => {
    const w = await started();
    await w.say(hua, '/lang en');
    expect(labels(w, hua).at(-1)).toEqual(['👁 Role', '📜 Record', '⋯']);
    expect(card(w, hua).message.text).toMatch(
      /^Pick 1 or 2 \| round 1\n🪑 You are #2\n\n1 小明 0\n2 you 0\n/,
    );
    expect(
      w.transport.screen(hua.id).filter((m) => /第 1 輪|round 1/.test(m.message.text)),
    ).toHaveLength(1);
    expect(labels(w, ming).at(-1)).toEqual(['👁 身分', '📜 紀錄', '⋯']);
  });

  it('turns into the result when the game is over, which stays; a rematch starts a new card below it', async () => {
    const w = await started();
    for (let round = 0; round < 3; round++) for (const p of THREE) await w.tap(p, '1 號球');
    for (const p of THREE) {
      expect(w.texts(p).some((t) => t.startsWith('選 1 或 2'))).toBe(false);
      expect(w.last(p)).toMatch(/^🏆 遊戲結束｜最高 3 分\n/);
    }
    const results = THREE.map((p) => w.transport.last(p.id)!.id);
    await w.say(ming, '/go');
    for (const [i, p] of THREE.entries()) {
      expect(card(w, p).message.text).toContain('第 1 輪');
      expect(w.transport.get(p.id, results[i]!)!.message.text).toMatch(/^🏆 遊戲結束｜最高 3 分\n/);
    }
  });
});

describe('a card’s pages (03 §2)', () => {
  it('📜 shows the record in place of the table, the question’s buttons staying, and closes again', async () => {
    const w = await started();
    const {id} = card(w, hua);
    const game = card(w, hua).message.text;
    await w.tap(hua, '紀錄');
    expect(card(w, hua).message.text).toBe(
      '選 1 或 2｜第 1 輪\n🪑 你是 2 號\n\n紀錄：0 輪\n\n等 1、2、3 號',
    );
    expect(labels(w, hua)).toEqual([
      ['1 號球', '2 號球'],
      ['👁 身分', '📜 紀錄 ✓', '⋯'],
    ]);
    await w.tap(hua, '1 號球');
    expect(labels(w, hua)[0]).toEqual(['✓ 1 號球', '2 號球']);
    expect(card(w, hua).message.text).toContain('紀錄：0 輪');
    await w.tap(hua, '紀錄');
    expect(card(w, hua).message.text).toBe(game.replace('等 1、2、3 號', '等 1、3 號'));
    expect(card(w, hua).id).toBe(id);
  });

  it('keeps the latest part of a record longer than a message', async () => {
    const long: GameDef = {
      ...toyCard,
      ui: {...toyCard.ui, history: () => [{text: `頭${'一二三四五\n'.repeat(1000)}尾`}]},
    };
    const w = await started({games: [long]});
    await w.tap(hua, '紀錄');
    const {text} = card(w, hua).message;
    expect(text.length).toBeLessThanOrEqual(4096);
    expect(text).toMatch(/^選 1 或 2｜第 1 輪\n🪑 你是 2 號\n\n…\n/);
    expect(text).toMatch(/尾\n\n等 1、2、3 號$/);
  });

  it('⋯ has what is used once a game: the rules and 🚪 for all, 🔔 and 🏁 for the host', async () => {
    const w = await started();
    await w.tap(ming, '⋯');
    expect(labels(w, ming)).toEqual([
      ['🔔 提醒'],
      ['📖 規則'],
      ['🚪 離開', '🏁 結束本局'],
      ['👁 身分', '📜 紀錄', '⬅️ 返回'],
    ]);
    await w.tap(hua, '⋯');
    expect(labels(w, hua)).toEqual([['📖 規則'], ['🚪 離開'], ['👁 身分', '📜 紀錄', '⬅️ 返回']]);
    await w.tap(hua, '返回');
    expect(labels(w, hua)[0]).toEqual(['1 號球', '2 號球']);
  });

  it('🏁 and /end ask on the host’s card: 取消 stands where 🏁 was, ✅ ends the game', async () => {
    const w = await started();
    const {id} = card(w, ming);
    await w.tap(ming, '⋯');
    await w.tap(ming, '結束本局');
    expect(card(w, ming).message.text).toContain('確定要結束本局嗎？');
    expect(labels(w, ming)).toEqual([['🏁 確定結束'], ['取消'], ['👁 身分', '📜 紀錄', '⬅️ 返回']]);
    await w.tap(ming, '取消');
    expect(labels(w, ming)[0]).toEqual(['1 號球', '2 號球']);
    expect(card(w, ming).id).toBe(id);
    await w.say(ming, '/end');
    await w.tap(ming, '確定結束');
    expect(w.tableOf(ming)!.status).not.toBe('playing');
    for (const p of THREE) expect(w.texts(p).some((t) => t.startsWith('選 1 或 2'))).toBe(false);
  });

  it('🚪 and /leave ask there too; a seat that left has no card, and the others’ stays', async () => {
    const w = await started();
    await w.tap(hua, '⋯');
    await w.tap(hua, '離開');
    expect(labels(w, hua)[1]).toEqual(['取消']);
    await w.tap(hua, '取消');
    await w.say(hua, '/leave');
    await w.tap(hua, '離開');
    expect(w.tableOf(hua)).toBeUndefined();
    expect(w.texts(hua).some((t) => t.startsWith('選 1 或 2'))).toBe(false);
    expect(card(w, wang).message.text).toContain('第 1 輪');
    expect(w.texts(ming).some((t) => t.includes('⋯ 裡的 🏁'))).toBe(true);
  });

  it('a new question closes a page; an edit in between doesn’t', async () => {
    const w = await started();
    await w.tap(ming, '1 號球');
    await w.tap(ming, '紀錄');
    await w.tap(hua, '1 號球');
    expect(card(w, ming).message.text).toContain('紀錄：0 輪');
    await w.tap(wang, '1 號球');
    expect(card(w, ming).message.text).not.toContain('紀錄：');
    expect(card(w, ming).message.text).toContain('第 2 輪');
  });

  it('⏭️ asks on the host’s card, and the question goes with the phase it was about', async () => {
    const w = world({codes: ['4821'], games: [spyGame as GameDef]});
    await w.say(ming, '/new 誰是臥底');
    for (const p of [hua, wang, amy]) await w.say(p, '/join 4821');
    await w.say(ming, '/go');
    const events = () =>
      w.store.games.events(w.runner.gameOf(w.tableOf(ming)!.id)!).map((e) => e.type);
    const before = events().length;
    await w.tap(ming, '⋯');
    await w.tap(ming, '跳過等待');
    expect(labels(w, ming).slice(0, 2)).toEqual([[expect.stringContaining('⏭️')], ['取消']]);
    const {data} = w.find(ming, /^⏭️/);
    await w.tap(ming, /^⏭️/);
    expect(events().slice(before)).toContain('DefaultsApplied');
    expect(labels(w, ming).flat()).not.toContain('取消');
    // The same button from an old card: its phase is over.
    expect(await w.pressData(ming, data)).toEqual({text: '這個按鈕已過期'});
    // Asked again, and the turn passes by itself: the card is the game's again.
    await w.tap(ming, '⋯');
    await w.tap(ming, '跳過等待');
    const order = [ming, hua, wang, amy];
    const speaking = order.find((p) =>
      labels(w, p)
        .flat()
        .some((l) => /說完了|Done/.test(l)),
    );
    if (speaking) {
      await w.tap(speaking, /說完了|Done/);
      expect(labels(w, ming).flat()).not.toContain('取消');
    }
  });
});

describe('the talk above the card (03 §5)', () => {
  it('is one message a game, a line per thing said, the speaker’s own among them', async () => {
    const w = await started({online: true});
    const ids = THREE.map((p) => [talk(w, p).id, card(w, p).id]);
    for (const p of THREE) expect(talk(w, p).message).toMatchObject({silent: true});
    await w.say(hua, '我選好了');
    await w.advance(2_000);
    await w.say(wang, '等我\n一下');
    const [m, h] = [talk(w, ming).message.text, talk(w, hua).message.text];
    // Online the seats are shuffled: the test world reverses them.
    expect(m).toMatch(/\n\n— 第 1 輪 —\n2 阿華：我選好了\n1 小王：等我 一下$/);
    expect(h).toMatch(/\n\n— 第 1 輪 —\n2 你：我選好了\n1 小王：等我 一下$/);
    expect(THREE.map((p) => [talk(w, p).id, card(w, p).id])).toEqual(ids);
    expect(THREE.flatMap((p) => typed(w, p))).toEqual([]);
  });

  it('answers what can’t be said as its last line, with what was typed, until the next one', async () => {
    const w = await started({online: true});
    await w.say(hua, '一');
    await w.say(hua, '二');
    expect(talk(w, hua).message.text).toMatch(/2 你：一\n.*慢一點.*\n（你打的：二）$/s);
    expect(talk(w, ming).message.text).not.toContain('二');
    await w.advance(2_000);
    await w.say(hua, '二');
    expect(talk(w, hua).message.text).toMatch(/2 你：一\n2 你：二$/);
    // A refused move, and one whose reason is a secret: what was typed isn't said again.
    await w.say(hua, '7');
    expect(talk(w, hua).message.text).toMatch(/只能選 1 或 2\n（你打的：7）$/);
    await w.say(hua, '9');
    expect(talk(w, hua).message.text).toMatch(/只能選 1 或 2$/);
    // A move that counts takes the answer back.
    await w.say(hua, '1');
    expect(talk(w, hua).message.text).toMatch(/2 你：二$/);
    expect(labels(w, hua)[0]).toEqual(['✓ 1 號球', '2 號球']);
  });

  it('names the part of the game over what is said in it, a blank line before each', async () => {
    const w = await started({online: true});
    await w.say(hua, '第一句');
    const {id} = talk(w, ming);
    for (const p of THREE) await w.tap(p, '1 號球');
    await w.advance(2_000);
    await w.say(hua, '第二句');
    expect(w.transport.get(ming.id, id)!.message.text).toMatch(
      /\n\n— 第 1 輪 —\n2 阿華：第一句\n\n— 第 2 輪 —\n2 阿華：第二句$/,
    );
  });

  it('goes on in a second message when one is full, and nothing said is lost', async () => {
    const w = await started({online: true});
    const first = talk(w, ming).id;
    for (let i = 0; i < 10; i++) {
      await w.say(hua, `${i}${'字'.repeat(480)}`);
      await w.advance(1_100);
    }
    const all = w.transport
      .screen(ming.id)
      .filter((m) => m.message.text.startsWith('💬'))
      .map((m) => m.message.text);
    expect(all).toHaveLength(2);
    expect(all[1]).toMatch(/^💬 接上一則\n\n— 第 1 輪 —\n2 阿華：/);
    for (let i = 0; i < 10; i++) expect(all.join('\n')).toContain(`2 阿華：${i}字`);
    for (const text of all) expect(text.length).toBeLessThanOrEqual(4096);
    expect(w.transport.get(ming.id, first)!.deleted).toBe(false);
    expect(card(w, ming).message.text).toContain('選 1 或 2');
  });

  it('is never stored or logged, and starts anew after a restart', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'boardless-talk-'));
    const w = await started({online: true, store: openStore(join(dir, DB_FILE))});
    await w.say(hua, '不能留下的話');
    const again = await restarted(w);
    await again.advance(2_000);
    await again.say(hua, '重開之後');
    const texts = again.transport.screen(ming.id).map((m) => m.message.text);
    w.store.close();
    expect([...w.logs, ...again.logs].join('\n')).not.toMatch(/不能留下的話|重開之後/);
    const stored = readdirSync(dir).map((f) => readFileSync(join(dir, f), 'utf8'));
    expect(stored.join('')).toContain('阿華');
    expect(stored.join('')).not.toMatch(/不能留下的話|重開之後/);
    rmSync(dir, {recursive: true, force: true});
    expect(texts.at(-3)).toContain('不能留下的話');
    expect(texts.at(-2)).toContain('重開之後');
    expect(texts.at(-2)).not.toContain('不能留下的話');
    expect(texts.at(-1)).toContain('選 1 或 2');
  });

  it('isn’t there in person: an answer is a silent message above the card', async () => {
    const w = await started();
    expect(w.texts(hua).some((t) => t.startsWith('💬'))).toBe(false);
    await w.say(hua, '7');
    expect(w.transport.screen(hua.id).at(-2)!.message).toEqual({
      text: '只能選 1 或 2\n（你打的：7）',
      silent: true,
    });
    expect(card(w, hua).message.text).toContain('第 1 輪');
    expect(typed(w, hua)).toEqual([]);
  });
});

describe('what is typed at the table', () => {
  it('is deleted, commands too, and the card stays last', async () => {
    const w = await started();
    for (const text of ['1', '隨便說說', '/table', '/nonsense']) {
      await w.say(hua, text);
      expect(card(w, hua).message.text).toContain('第 1 輪');
    }
    const since = w.transport.screen(hua.id).filter((m) => m.typed);
    expect(since.map((m) => m.message.text)).toEqual(['/join 4821']);
  });

  it('words turn the first page into the game; the talk is above it from the start', async () => {
    const w = await started({online: true, intro: 20_000});
    expect(w.last(hua)).toMatch(/^🎲 開始了！/);
    await w.say(hua, '準備好了');
    expect(card(w, hua).message.text).toContain('第 1 輪');
    expect(talk(w, hua).message.text).toMatch(/2 你：準備好了$/);
    // 小明 is still on it, and reads the line above it.
    expect(w.last(ming)).toMatch(/^🎲 開始了！/);
    expect(w.transport.screen(ming.id).at(-2)!.message.text).toMatch(/2 阿華：準備好了$/);
  });
});

describe('a card after a restart', () => {
  it('is edited in place, says so, and its buttons work', async () => {
    const w = await started();
    await w.tap(ming, '1 號球');
    const ids = THREE.map((p) => card(w, p).id);
    const again = await restarted(w);
    expect(THREE.map((p) => card(again, p).id)).toEqual(ids);
    expect(card(again, hua).message.text).toMatch(/\n\n.*重新啟動.*\n等 2、3 號$/);
    await again.tap(hua, '2 號球');
    expect(card(again, hua).message.text).not.toContain('重新啟動');
    expect(labels(again, hua)[0]).toEqual(['1 號球', '✓ 2 號球']);
  });

  it('is sent when the bot stopped between deleting the old card and sending the new one', async () => {
    const w = await started();
    const {id} = card(w, hua);
    // The deletion went through, the new card never left.
    let sends = 0;
    w.transport.fail = ({method, chatId}) =>
      chatId === hua.id && method === 'send' && ++sends ? 'network' : undefined;
    for (const p of THREE) await w.tap(p, '1 號球');
    expect(sends).toBeGreaterThan(0);
    expect(w.transport.get(hua.id, id)!.deleted).toBe(true);
    w.transport.fail = undefined;
    const again = await restarted(w);
    expect(card(again, hua).message.text).toContain('第 2 輪');
    expect(card(again, hua).message.silent).toBeUndefined();
  });

  it('takes the place of the board and the prompts a build without cards left there', async () => {
    const w = await started();
    const {id: tableId} = w.tableOf(ming)!;
    const old = async (who: Person, kind: UiKind, key: string | null, message: UiMessage) => {
      const messageId = await w.transport.send(who.id, message);
      const pinned = kind === 'board';
      if (pinned) await w.transport.pin(who.id, messageId);
      w.store.ui.record(
        {
          ...{chatId: who.id, messageId, tableId, gameId: 1, seat: 1, kind, key, step: 1},
          pinned: false,
        },
        w.scheduler.now(),
      );
      if (pinned) w.store.ui.setPinned(who.id, messageId, true, w.scheduler.now());
    };
    await loseCards(w, THREE);
    for (const p of THREE) {
      await old(p, 'board', null, {text: '看板'});
      await old(p, 'prompt', 'vote', {text: '🗳️', buttons: [[{label: '1', data: 'v:4821:1:1'}]]});
    }
    const again = await restarted(w);
    for (const p of THREE) {
      expect(again.pinned(p)).toEqual([]);
      expect(card(again, p).message.text).toContain('選 1 或 2｜第 1 輪');
      expect(again.texts(p)).toContain('看板');
      expect(again.texts(p)).not.toContain('🗳️');
    }
  });
});

describe('a card fits a phone’s screen (fit)', () => {
  const tall = (text: string, rows: number): number =>
    height({text, buttons: Array.from({length: rows}, () => [{label: 'x', data: 'x'}])});

  it('leaves what fits as it is', () => {
    const blocks = {title: 'A', table: ['B', 'C'], tail: ['D']};
    expect(fit(blocks, 3)).toBe('A\n\nB\nC\n\nD');
  });

  it('gives up its blank lines before a word', () => {
    // Six rows of buttons leave fourteen lines: with its two blank ones this is fifteen.
    const table = [...Array.from({length: 9}, (_, i) => `第 ${i} 行`), '很長的描述'.repeat(5)];
    expect(fit({title: 'A', table, tail: ['Z']}, 6)).toBe(['A', ...table, 'Z'].join('\n'));
  });

  it('cuts the long lines alike, then the blank lines, never the title or the tail', () => {
    const long = Array.from({length: 12}, (_, i) => `${i + 1} 名字：${'很長的描述'.repeat(18)}`);
    const text = fit({title: '標題', table: long, tail: ['👉 建議', '等 12 人']}, 5);
    expect(tall(text, 5)).toBeLessThanOrEqual(SCREEN);
    expect(text).toMatch(/^標題\n/);
    expect(text).toMatch(/👉 建議\n等 12 人$/);
    const lines = text.split('\n').filter((l) => l.includes('名字'));
    expect(lines).toHaveLength(12);
    expect(new Set(lines.map((l) => l.endsWith('…'))).size).toBe(1);
  });

  it('has two choices to a row while it says everything, three while every line is there, else four', () => {
    const says = (lines: number, line = '一行') => ({
      title: 'A',
      table: Array.from({length: lines}, () => line),
      tail: ['Z'],
    });
    // Above ✅ and 👁 📜 ⋯: six seats' choices in three rows, and twelve lines over them.
    expect(columns(says(6), 6, 2)).toBe(2);
    expect(columns(says(6, '很長的描述'.repeat(5)), 6, 2)).toBe(2);
    // Eight descriptions of two lines each: whole over rows of three, cut over rows of two.
    expect(columns(says(8, '很長的描述'.repeat(5)), 8, 2)).toBe(3);
    expect(columns(says(12), 12, 2)).toBe(3);
    expect(columns(says(13), 12, 2)).toBe(4);
    // Nothing to pick from is nothing to lay out.
    expect(columns(says(3), 0, 2)).toBe(2);
  });

  it('still fits with more lines than a screen has', () => {
    const table = Array.from({length: 60}, (_, i) => `第 ${i} 行`);
    expect(tall(fit({title: 'A', table, tail: ['Z']}, 6), 6)).toBeLessThanOrEqual(SCREEN);
  });
});
