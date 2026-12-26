import type {GameDef, Lang} from '@boardless/engine';
import {playRandom} from '@boardless/engine/testkit';
import {avalonGame} from '@boardless/game-avalon';
import {spyGame} from '@boardless/game-spy';
import {werewolfGame} from '@boardless/game-werewolf';
import {describe, expect, it} from 'vitest';
import {height, labelFits, SCREEN} from './helpers/phone.js';
import {dealOf, say, SIX, speaker} from './helpers/spy.js';
import {PEOPLE, world, type Person, type World, type WorldOptions} from './helpers/world.js';

/**
 * A finished game on its card (20261225's 03 §7): the card turns into the result, with the next game on it, and stays.
 * Nothing moves on by itself; the next game's card, or the lobby card when somebody joins or leaves, comes below it, and
 * 📜 opens on every result of the evening.
 */

const {ming, hua, wang, amy, ken, owner} = PEOPLE;
const games = [avalonGame, werewolfGame, spyGame] as GameDef[];
const late: Person = {id: 777, name: '晚到', lang: 'zh-hant'};
const EXPIRED = {text: '這個按鈕已過期'};

const rows = (w: World, who: Person) =>
  (w.transport.last(who.id)!.message.buttons ?? []).map((row) => row.map((b) => b.label));
/** The results in a chat, oldest first. */
const results = (w: World, who: Person) =>
  w.transport.messages(who.id).filter((m) => /^(🏆|🏁)/u.test(m.message.text));
const labelsOf = (w: World, m: ReturnType<typeof results>[number]) =>
  w.buttonsOf(m).map((b) => b.label);
const tick = async (w: World, ms: number) => {
  w.scheduler.advance(ms);
  await w.settle();
};

/** Six people at a 誰是臥底 table, 4821, not started. */
async function table(opts: WorldOptions & {online?: boolean} = {}) {
  const w = world({codes: ['4821'], games, ...opts});
  await w.say(ming, '/new 誰是臥底');
  for (const p of SIX.slice(1)) await w.say(p, '4821');
  if (opts.online) {
    await w.tap(ming, '設定');
    await w.tap(ming, '線上');
    await w.tap(ming, '返回');
  }
  return w;
}
/**
 * Everybody describes, then votes the spy out: the civilians win in round 1, on the last seat's ✅ (`last` runs before
 * it).
 */
async function play(w: World, last?: (who: Person) => Promise<void>) {
  const {id} = w.tableOf(ming)!;
  const gameId = w.runner.gameOf(id)!;
  // An online start turns the seats round, in the test world.
  const bySeat = w.store.seats.list(id).map((s) => SIX.find((p) => p.id === s.user_id)!);
  for (let i = 0; i < 6; i++) await w.tap(speaker(w, gameId, bySeat)!, /說完了|Done|跳過|Skip/);
  const spy = dealOf(w, gameId).roles.indexOf('spy') + 1;
  for (const [i, p] of bySeat.entries()) {
    const target = i + 1 === spy ? (spy % 6) + 1 : spy;
    await w.tap(p, `${target} ${bySeat[target - 1]!.name}`);
    if (i === 5) await last?.(p);
    await w.tap(p, say(p, '✅ 確定', '✅ Confirm'));
  }
  return gameId;
}
async function ended(opts: WorldOptions & {online?: boolean} = {}) {
  const w = await table(opts);
  await w.say(ming, '/go');
  await w.advance(opts.intro ?? 0);
  const gameId = await play(w);
  return {w, gameId};
}
/** The bot stopped and started again over the same chats, as index.ts does it. */
async function restarted(w: World, opts: WorldOptions = {}) {
  w.runner.stop();
  const {store, transport, scheduler} = w;
  const again = world({games, ...opts, store, transport, scheduler});
  again.runner.recover(scheduler.now());
  again.tables.recover();
  await again.settle();
  return again;
}

describe('a finished game on its card (03 §7)', () => {
  it('has the next game on it for the host, 📜 and 🚪 for the others, and nothing after it', async () => {
    const {w} = await ended();
    expect(rows(w, ming)).toEqual([
      ['▶️ 再來一局', '🎮 換遊戲'],
      ['👍 好題', '👎 不好題'],
      ['📜 復盤', '⚙️ 設定'],
      ['⋯ 更多'],
    ]);
    expect(rows(w, hua)).toEqual([
      ['👍 好題', '👎 不好題'],
      ['📜 復盤', '🚪 離開'],
    ]);
    expect(w.last(ming)).not.toContain('等房主');
    expect(w.last(hua)).toMatch(/\n\n等房主開下一局$/);
    expect(w.last(amy)).toMatch(/^🏆 The civilians win! \| Round 1\n/);
    for (const p of SIX) expect(results(w, p)).toHaveLength(1);
    // An hour later it is still the last thing in every chat, untouched (06 Q4: no timer moves a table on).
    const calls = w.transport.calls.length;
    await tick(w, 60 * 60_000);
    expect(w.transport.calls).toHaveLength(calls);
  });

  it('calls everyone in person; online it turns up in place for who was just here (Q8)', async () => {
    const at = await table();
    await at.say(ming, '/go');
    const before = new Map<number, number>();
    await play(at, () => {
      for (const p of SIX) before.set(p.id, at.transport.last(p.id)!.id);
      return Promise.resolve();
    });
    for (const p of SIX) {
      expect(at.transport.last(p.id)!.message.silent, p.name).toBeUndefined();
      expect(at.transport.last(p.id)!.id).not.toBe(before.get(p.id));
    }

    const online = await table({online: true});
    await online.say(ming, '/go');
    const shown = new Map<number, number>();
    let slow = ming;
    // The last to answer does so when the others haven't touched their phones for 40 seconds.
    await play(online, async (who) => {
      slow = who;
      await online.advance(40_000);
      for (const p of SIX) shown.set(p.id, online.transport.last(p.id)!.id);
    });
    for (const p of SIX) {
      const {id, message} = online.transport.last(p.id)!;
      expect(message.text).toMatch(/^🏆 /);
      expect(id === shown.get(p.id), p.name).toBe(p === slow);
      if (p !== slow) expect(message.silent, p.name).toBeUndefined();
    }
  });

  it('📜 is a page of the same message: the review, the record under it, and back', async () => {
    const {w} = await ended();
    const {id, message} = w.transport.last(hua.id)!;
    const sent = w.transport.calls.length;
    await w.tap(hua, '📜 復盤');
    expect(w.last(hua)).toMatch(/^📜 復盤｜誰是臥底 4821\n/);
    expect(rows(w, hua)).toEqual([['📜 本局紀錄', '⬅️ 返回']]);
    await w.tap(hua, '📜 本局紀錄');
    expect(w.last(hua)).toMatch(/^📜 本局紀錄｜誰是臥底 4821\n/);
    expect(rows(w, hua)).toEqual([['⬅️ 返回']]);
    await w.tap(hua, '返回');
    expect(w.last(hua)).toMatch(/^📜 復盤/);
    // Somebody else's 👍 or a page left open changes nothing here.
    await w.tap(wang, '👍 好題');
    expect(w.last(hua)).toMatch(/^📜 復盤/);
    await w.tap(hua, '返回');
    expect(w.transport.last(hua.id)!.message.text).toBe(message.text);
    const calls = w.transport.calls.slice(sent).filter((c) => c.chatId === hua.id);
    expect(calls.map((c) => [c.method, c.messageId])).toEqual(Array(4).fill(['edit', id]));
  });

  it('a game ended early says why, with its record and no review, and nothing to rate', async () => {
    const w = await table();
    await w.say(ming, '/go');
    await w.say(ming, '/end');
    await w.tap(ming, '確定結束');
    expect(w.last(ming)).toBe('🏁 房主結束了本局。');
    expect(rows(w, ming)).toEqual([
      ['▶️ 再來一局', '🎮 換遊戲'],
      ['📜 本局紀錄', '⚙️ 設定'],
      ['⋯ 更多'],
    ]);
    await w.tap(hua, '📜 本局紀錄');
    expect(w.last(hua)).toMatch(/^📜 本局紀錄｜誰是臥底 4821\n/);
    await w.tap(hua, '返回');
    expect(w.last(hua)).toBe('🏁 房主結束了本局。\n\n等房主開下一局');
    // Nor by a made-up press.
    const {id} = w.store.games.latestOfTable(w.tableOf(ming)!.id)!;
    expect(await w.pressData(hua, `rs:4821:${id}:rv`)).toMatchObject({alert: true});
    expect(w.last(hua)).toMatch(/^🏁 /);
  });
});

describe('from the result to the next game (04 §5)', () => {
  it('▶️ and ✅: two taps, everyone’s result staying above the new card with 📜 alone', async () => {
    const {w} = await ended({intro: 20_000});
    await w.tap(ming, '▶️ 再來一局');
    expect(w.last(ming)).toMatch(/^🎲 開始了！先看你的身分/);
    await w.tap(ming, '準備好了');
    expect(w.last(ming)).toMatch(/第 1 輪/);
    for (const p of SIX) {
      const [result, now] = w.transport.messages(p.id).slice(-2);
      expect(result!.message.text).toMatch(/^🏆 .+\n\n.+\n.+\n\n🏅 [^\n]+$/);
      expect(labelsOf(w, result!)).toEqual([say(p, '📜 復盤', '📜 Review')]);
      expect(now!.message.text).not.toMatch(/^🏆/);
    }
  });

  it.each([
    ['in person: its result', false, 1],
    ['online: its talk and its result', true, 2],
  ] as const)('all that a finished game leaves in a chat, %s', async (_, online, each) => {
    const {w} = await ended({online});
    const before = SIX.map((p) => w.texts(p).length);
    for (let i = 0; i < 3; i++) {
      await w.tap(ming, '▶️ 再來一局');
      await w.say(hua, '再來');
      await play(w);
    }
    expect(SIX.map((p, i) => w.texts(p).length - before[i]!)).toEqual(SIX.map(() => 3 * each));
  });

  it('🎮, the game, ▶️ and ✅: four taps to another game', async () => {
    const {w} = await ended({intro: 20_000});
    await w.tap(ming, '🎮 換遊戲');
    expect(w.last(ming)).toMatch(/^🎮 換成哪個遊戲？/);
    // The others stay on the result until the game has changed.
    expect(w.last(hua)).toMatch(/^🏆 /);
    await w.tap(ming, '🏰 阿瓦隆');
    for (const p of SIX) {
      expect(results(w, p)).toHaveLength(1);
      expect(labelsOf(w, results(w, p)[0]!)).toEqual([say(p, '📜 復盤', '📜 Review')]);
    }
    expect(w.last(hua)).toMatch(/^🏰 阿瓦隆｜桌號 4821\n/);
    await w.tap(ming, '▶️ 開始遊戲');
    await w.tap(ming, '準備好了');
    expect(w.tableOf(ming)).toMatchObject({game_type: 'avalon', status: 'playing'});
    expect(w.last(ming)).toMatch(/第 1 輪/);
    // The lobby cards in between are gone: the result, then the game.
    expect(w.texts(hua).some((t) => t.startsWith('🏰 阿瓦隆｜桌號'))).toBe(false);
  });

  it('a friend joins: the lobby card comes under every result, pinned and without a sound', async () => {
    const {w} = await ended();
    await w.say(late, '4821');
    for (const p of SIX) {
      const [result, card] = w.transport.messages(p.id).slice(-2);
      expect(result!.message.text).toMatch(/^🏆 /);
      expect(labelsOf(w, result!)).toEqual([say(p, '📜 復盤', '📜 Review')]);
      expect(card!.message.text).toMatch(say(p, '桌號 4821', 'table 4821'));
      expect(card).toMatchObject({pinned: true, message: {silent: true}});
    }
    expect(w.last(ming)).toContain('7 晚到');
    expect(results(w, late)).toEqual([]);
    // From there the game begins as from any lobby, the results where they were.
    await w.tap(ming, '▶️ 再來一局');
    expect(w.tableOf(late)!.status).toBe('playing');
    expect(results(w, hua)).toHaveLength(1);
    expect(w.last(late)).toMatch(/第 1 輪/);
  });

  it('somebody leaves: theirs stays with 📜, which still opens, and the others get the lobby card', async () => {
    const {w} = await ended();
    await w.tap(hua, '🚪 離開');
    expect(w.tableOf(hua)).toBeUndefined();
    expect(labelsOf(w, results(w, hua)[0]!)).toEqual(['📜 復盤']);
    expect(w.last(hua)).toBe('👋 你已離開牌桌 4821。');
    await w.tap(hua, '📜 復盤');
    expect(w.texts(hua).some((t) => t.startsWith('📜 復盤｜誰是臥底 4821'))).toBe(true);
    expect(w.texts(wang).at(-1)).toMatch(/^🕵️ 誰是臥底｜桌號 4821\n/);
  });

  it('⚙️ and ⋯ open under the host’s result; the others stay on theirs, whatever the host sets', async () => {
    for (const button of ['⚙️ 設定', '⋯ 更多']) {
      const {w} = await ended();
      const others = SIX.slice(1);
      const calls = w.transport.calls.length;
      await w.tap(ming, button);
      expect(labelsOf(w, results(w, ming)[0]!)).toEqual(['📜 復盤']);
      expect(w.last(ming)).not.toMatch(/^🏆/);
      expect(w.pinned(ming)).toHaveLength(1);
      await w.tap(ming, '返回');
      expect(w.last(ming)).toMatch(/^🕵️ 誰是臥底｜桌號 4821\n/);
      expect(labelsOf(w, w.transport.last(ming.id)!)).toContain('▶️ 再來一局');
      await w.tap(ming, '⚙️ 設定');
      await w.tap(ming, /›$/);
      expect(w.transport.calls.slice(calls).every((c) => c.chatId === ming.id)).toBe(true);
      for (const p of others) expect(results(w, p).at(-1)!.id).toBe(w.transport.last(p.id)!.id);
    }
  });

  it('/end asks under the host’s result, and closing leaves everyone their result', async () => {
    const {w} = await ended();
    await w.say(ming, '/end');
    expect(w.last(ming)).toContain('結束');
    await w.tap(ming, '確定');
    expect(w.tableOf(ming)).toBeUndefined();
    for (const p of [ming, hua]) {
      expect(labelsOf(w, results(w, p)[0]!)).toEqual(['📜 復盤']);
      await w.tap(p, '📜 復盤');
      expect(w.texts(p).some((t) => t.startsWith('📜 復盤｜誰是臥底 4821'))).toBe(true);
    }
  });

  it('a page still open when the table moves on stays as it is, and its buttons work', async () => {
    const {w} = await ended();
    await w.tap(hua, '📜 復盤');
    await w.tap(hua, '📜 本局紀錄');
    const {id, message} = w.transport.last(hua.id)!;
    await w.tap(ming, '▶️ 再來一局');
    expect(w.transport.get(hua.id, id)!.message).toMatchObject({
      text: message.text,
      buttons: message.buttons,
    });
    const game = w.last(hua);
    await w.tap(hua, '⬅️ 返回');
    await w.tap(hua, '⬅️ 返回');
    // It ends as every older result: 📜 alone, no way into a table that has moved on.
    expect(w.transport.get(hua.id, id)!.message.text).toMatch(/^🏆 .+\n[\s\S]*\n🏅 [^\n]+$/);
    expect(labelsOf(w, w.transport.get(hua.id, id)!)).toEqual(['📜 復盤']);
    expect(w.last(hua)).toBe(game);
  });

  it('a host who went quiet can be replaced from the result: the next game’s buttons move with it', async () => {
    const {w} = await ended();
    await tick(w, 11 * 60_000);
    await w.say(hua, '/table');
    expect(rows(w, hua).flat()).toContain('👑 接手房主');
    await w.tap(hua, '👑 接手房主');
    expect(rows(w, hua)[0]).toEqual(['▶️ 再來一局', '🎮 換遊戲']);
    expect(rows(w, ming).flat()).not.toContain('▶️ 再來一局');
    expect(w.last(ming)).toMatch(/\n\n等房主開下一局$/);
    for (const p of [ming, hua]) expect(results(w, p)).toHaveLength(1);
  });

  it('the old buttons of a result that is history have expired', async () => {
    const {w} = await ended();
    const go = w.find(ming, '▶️ 再來一局').data;
    const leave = w.find(hua, '🚪 離開').data;
    await w.tap(ming, '▶️ 再來一局');
    expect(await w.pressData(ming, go)).toEqual(EXPIRED);
    expect(await w.pressData(hua, leave)).toEqual(EXPIRED);
    expect(w.tableOf(hua)!.status).toBe('playing');
  });
});

describe('📜 of the evening’s games (05, U6)', () => {
  /** Three games in a row, a fourth going on. */
  async function evening() {
    const {w, gameId} = await ended();
    const ids = [gameId];
    for (let i = 0; i < 2; i++) {
      await w.tap(ming, '▶️ 再來一局');
      ids.push(await play(w));
    }
    await w.tap(ming, '▶️ 再來一局');
    return {w, ids};
  }
  /** Presses 📜 on someone's results, oldest first: what each message says then, and what the press answered. */
  async function open(w: World, who: Person) {
    const out: Array<{text: string; answer: unknown}> = [];
    for (const m of results(w, who)) {
      const b = w.buttonsOf(m).find((x) => x.label === say(who, '📜 復盤', '📜 Review'));
      if (!b || !('data' in b)) throw new Error(`no 📜 on ${m.message.text}`);
      const answer = w.app.press(w.caller(who), b.data, m.id);
      await w.settle();
      out.push({text: w.transport.get(who.id, m.id)!.message.text, answer});
    }
    return out;
  }
  /** The two words of a game: its own review says them. */
  const words = (w: World, gameId: number) => Object.values(dealOf(w, gameId).words);

  it('opens the last three, each its own, in place, while the next game is on', async () => {
    const {w, ids} = await evening();
    const game = w.last(hua);
    const count = w.transport.messages(hua.id).length;
    const opened = await open(w, hua);
    expect(opened.map((o) => o.answer)).toEqual([{}, {}, {}]);
    for (const [i, {text}] of opened.entries()) {
      expect(text).toMatch(/^📜 復盤｜誰是臥底 4821\n/);
      for (const word of words(w, ids[i]!)) expect(text).toContain(word);
    }
    expect(w.last(hua)).toBe(game);
    expect(w.transport.messages(hua.id)).toHaveLength(count);
    // The game going on is untouched by it, and it has no 📜 of this kind to forge.
    const now = w.runner.gameOf(w.tableOf(ming)!.id)!;
    expect(await w.pressData(hua, `rs:4821:${now}:rv`)).toEqual(EXPIRED);
    expect(await w.pressData(hua, `rs:4821:${now}:rc`)).toEqual(EXPIRED);
  });

  it('an older one opens on its own message, whatever the last result shows', async () => {
    const {w} = await evening();
    await play(w);
    const shown = w.last(hua);
    const [first] = results(w, hua);
    const {data} = w.buttonsOf(first!)[0] as {data: string};
    w.app.press(w.caller(hua), data, first!.id);
    await w.settle();
    expect(w.transport.get(hua.id, first!.id)!.message.text).toMatch(/^📜 復盤/);
    expect(w.last(hua)).toBe(shown);
    await w.tap(wang, '👍 好題');
    await w.say(hua, '/table');
    expect(w.last(hua)).toBe(shown);
  });

  it('is cut to one message: a review keeps its start, who was what, and a record its latest part', async () => {
    const long = {
      ...spyGame,
      ui: {
        ...spyGame.ui,
        summary: () => [{text: `頭${'一二三四五\n'.repeat(1000)}尾`}],
        history: () => [{text: `頭${'一二三四五\n'.repeat(1000)}尾`}],
      },
    } as unknown as GameDef;
    const {w} = await ended({games: [long]});
    await w.tap(hua, '📜 復盤');
    expect(w.last(hua)).toMatch(/^頭一二[\s\S]*\n…$/);
    expect(w.last(hua).length).toBeLessThanOrEqual(4096);
    await w.tap(hua, '📜 本局紀錄');
    expect(w.last(hua)).toMatch(/^…\n[\s\S]*\n尾$/);
    expect(w.last(hua).length).toBeLessThanOrEqual(4096);
  });

  it('opens them after leaving, and after a restart', async () => {
    const {w} = await evening();
    await w.say(hua, '/leave');
    await w.tap(hua, '離開');
    expect((await open(w, hua)).map((o) => o.text.split('\n')[0])).toEqual(
      Array(3).fill('📜 復盤｜誰是臥底 4821'),
    );
    const again = await restarted(w);
    expect((await open(again, wang)).map((o) => o.text.split('\n')[0])).toEqual(
      Array(3).fill('📜 復盤｜誰是臥底 4821'),
    );
  });

  it('says why not, when this build can’t read an older game any more', async () => {
    const {w} = await evening();
    const newer = {
      ...spyGame,
      module: {...spyGame.module, rulesVersion: spyGame.module.rulesVersion + 1},
    } as GameDef;
    const again = await restarted(w, {games: [avalonGame as GameDef, newer]});
    const before = results(again, hua).map((m) => m.message.text);
    const opened = await open(again, hua);
    for (const [i, {text, answer}] of opened.entries()) {
      expect(answer).toEqual({
        text: '這一局打不開了：之後機器人更新過，玩法不一樣了。',
        alert: true,
      });
      expect(text).toBe(before[i]);
    }
  });

  it('is for those who played it: a button from another chat has expired, and so has one that names no such game', async () => {
    const {w, gameId} = await ended();
    await w.say(late, '4821');
    expect(await w.pressData(late, `rs:4821:${gameId}:rv`)).toEqual(EXPIRED);
    expect(await w.pressData(hua, `rs:4821:${gameId + 50}:rv`)).toEqual(EXPIRED);
    expect(await w.pressData(hua, `rs:9999:${gameId}:rv`)).toEqual(EXPIRED);
    expect(await w.pressData(hua, `rs:4821:${gameId}:xx`)).toEqual(EXPIRED);
  });
});

describe('a result after a restart', () => {
  it('is where it was and stays the last message; ▶️ works', async () => {
    const {w} = await ended();
    await w.tap(hua, '📜 復盤');
    const ids = SIX.map((p) => w.transport.last(p.id)!.id);
    const again = await restarted(w);
    expect(SIX.map((p) => again.transport.last(p.id)!.id)).toEqual(ids);
    // An open page is closed: the result, as everywhere else.
    expect(again.last(hua)).toMatch(/^🏆 /);
    await again.say(ken, '/stats');
    expect(again.last(ken)).toMatch(/^🏆 /);
    await again.tap(ming, '▶️ 再來一局');
    for (const p of SIX) expect(labelsOf(again, results(again, p)[0]!)).toHaveLength(1);
    expect(again.tableOf(ming)!.status).toBe('playing');
  });

  it('is what a game the bot can’t go on with turns into, and what a stop at the very end left unsaid', async () => {
    const w = await table();
    await w.say(ming, '/go');
    // The last vote was counted and stored, and the bot stopped before a chat heard of it.
    w.transport.fail = ({method}) => (method === 'send' ? 'blocked' : undefined);
    const gameId = w.runner.gameOf(w.tableOf(ming)!.id)!;
    w.transport.fail = undefined;
    const game = w.store.games.get(gameId)!;
    w.runner.stop();
    w.store.games.abort(gameId, 'host_ended', w.scheduler.now());
    w.store.tables.setStatus(game.table_id, 'finished', w.scheduler.now());
    const again = await restarted(w);
    for (const p of SIX) expect(again.last(p)).toMatch(/^🏁 /);
    expect(rows(again, ming)[0]).toEqual(['▶️ 再來一局', '🎮 換遊戲']);
  });
});

describe('what is typed at a result', () => {
  it('online: a line above it, in every chat, under a heading of its own; what was typed is gone', async () => {
    const {w} = await ended({online: true});
    const ids = SIX.map((p) => w.transport.last(p.id)!.id);
    await w.say(hua, '我就知道是你');
    for (const p of SIX) {
      const talk = w.texts(p).at(-2)!;
      expect(talk).toContain(say(p, '— 賽後 —', '— After the game —'));
      expect(talk.split('\n').at(-1)).toMatch(/我就知道是你$/);
    }
    expect(SIX.map((p) => w.transport.last(p.id)!.id)).toEqual(ids);
    expect(
      w.transport.screen(hua.id).some((m) => m.typed && m.message.text === '我就知道是你'),
    ).toBe(false);
    // Too fast: said there too, and gone with the next line.
    await w.say(hua, '一');
    expect(w.texts(hua).at(-2)).toContain('一');
    expect(w.last(hua)).toMatch(/^🏆 /);
    await tick(w, 2_000);
    await w.say(hua, '對吧');
    expect(w.texts(hua).at(-2)!.split('\n').at(-1)).toMatch(/對吧$/);
    // Never stored or logged.
    expect(w.logs.join('\n')).not.toContain('我就知道是你');
  });

  it('online: goes to a chat on the lobby card as ever, and stays above the result once the next game begins', async () => {
    const {w} = await ended({online: true});
    await w.tap(ming, '⚙️ 設定');
    await w.say(hua, '再一局');
    expect(w.texts(ming).some((t) => /^💬 \d 號 阿華：再一局$/.test(t))).toBe(true);
    // At the lobby card nothing typed is deleted.
    await w.say(ming, '好啊');
    expect(w.transport.screen(ming.id).some((m) => m.message.text === '好啊')).toBe(true);
    await w.say(ming, '/go');
    const texts = w.texts(hua);
    const talk = texts.findIndex((t) => t.includes('再一局'));
    const result = texts.findIndex((t) => t.startsWith('🏆 '));
    expect(talk).toBeGreaterThan(-1);
    expect(result).toBeGreaterThan(talk);
    await tick(w, 2_000);
    // The new game's talk is its own message.
    await w.say(wang, '開始囉');
    expect(w.texts(hua)[talk]).toBe(texts[talk]);
  });

  it('in person: a command’s answer goes above it, and what was typed is gone', async () => {
    const {w} = await ended();
    await w.say(hua, '/stats');
    expect(w.last(hua)).toMatch(/^🏆 /);
    expect(w.transport.screen(hua.id).some((m) => m.typed && m.message.text === '/stats')).toBe(
      false,
    );
  });
});

describe('a result fits a phone’s screen', () => {
  /** A game drawn from a seed, played out by the engine and put in the store as if this table had played it. */
  function finish(w: World, host: Person, game: GameDef, seed: string): void {
    const now = w.scheduler.now();
    const t = w.tableOf(host)!;
    const seats = w.store.seats.list(t.id);
    const {module} = game;
    const pair = w.store.wordPairs.get(w.store.wordPairs.candidates()[0]!.id)!;
    const {id, word_a: a, word_b: b, category, difficulty} = pair;
    const content = {id, a, b, category, difficulty};
    const {events, state} = playRandom(module, {
      players: seats.length,
      seed,
      ...(module.content ? {content} : {}),
    });
    const row = w.store.games.create(
      {
        tableId: t.id,
        gameType: module.id,
        rulesVersion: module.rulesVersion,
        seed,
        settingsJson: t.settings_json,
        mode: t.mode,
        playerCount: seats.length,
        startStep: t.step,
      },
      now,
    );
    w.store.games.addPlayers(
      row.id,
      module.id,
      seats.map((s) => ({seat: s.seat_no, userId: s.user_id, kind: s.kind, fakeName: s.fake_name})),
    );
    w.store.games.append(
      row.id,
      events.map((e, i) => ({
        seq: i + 1,
        ts: now,
        actor: 'system',
        type: e.type,
        payloadJson: JSON.stringify(e),
        secret: false,
      })),
    );
    if (module.content) w.store.wordPairs.dealt(pair.id, row.id, now);
    w.store.games.finish(row.id, JSON.stringify(module.outcome(state)), now);
    w.store.tables.setStatus(t.id, 'finished', now);
    w.tables.onGameEnded({tableId: t.id, gameId: row.id, aborted: null});
  }

  describe.each(games.map((g) => [g.module.id, g] as const))(
    '%s at its largest table',
    (_, game) => {
      it.each(['zh', 'en'] satisfies Lang[])(
        'every result of twenty games, everyone’s name as long as names get, %s',
        async (lang) => {
          const names = ['一二三四五六七八九十一二三四', 'Maximiliana-Ro'];
          // The first is the owner: 🧪 is one button more.
          const all = Array.from({length: game.module.players.max}, (_x, i) => ({
            id: i === 0 ? owner.id : 200 + i,
            name: `${names[i % 2]}${i + 10}`,
            lang: lang === 'en' ? 'en' : 'zh-hant',
          }));
          const w = world({codes: ['4821'], games});
          await w.say(all[0]!, `/new ${game.module.id}`);
          for (const p of all.slice(1)) await w.say(p, '4821');
          let tallest = 0;
          for (let i = 1; i <= 20; i++) {
            finish(w, all[0]!, game, `result-${i}`);
            await w.settle();
            // 👑 beside the rest for a friend whose host went quiet.
            if (i === 20) await tick(w, 11 * 60_000);
            await w.say(all[1]!, '/table');
            for (const p of all.slice(0, 2)) {
              const {message} = w.transport.last(p.id)!;
              expect(message.text).toMatch(/^(🏆|😈|🐺|🕵️)/u);
              tallest = Math.max(tallest, height(message));
              expect(height(message), message.text).toBeLessThanOrEqual(SCREEN);
              for (const row of message.buttons ?? []) {
                expect(row.length).toBeLessThanOrEqual(2);
                for (const b of row) expect(labelFits(b.label, row.length), b.label).toBe(true);
              }
            }
          }
          // The games had a real table to show: roles for every seat.
          expect(tallest).toBeGreaterThan(300);
        },
      );
    },
  );
});
