import {reject, type GameDef, type GameModule} from '@boardless/engine';
import {toyGame, toyRules, toyUi, type ToyState} from '@boardless/engine/toy';
import {describe, expect, it} from 'vitest';
import {z} from 'zod';
import {tableCopy} from '../src/tables/copy.js';
import {decodeCallback} from '../src/transport/callback.js';
import {lobby, PEOPLE, T0, world, type World} from './helpers/world.js';

const {ming, hua, wang, amy, owner} = PEOPLE;

/** The toy game's dealt secrets, read from the log (tests may look; no view ever shows them early). */
function dealt(w: World, gameId: number): {lucky: 1 | 2; oracle: number | null} {
  const [first] = w.store.games.events(gameId);
  return JSON.parse(first!.payload_json) as {lucky: 1 | 2; oracle: number | null};
}

/** A three-player toy game, started, at table 4821. */
async function started(opts: Parameters<typeof world>[0] = {}) {
  const w = world({codes: ['4821'], ...opts});
  await lobby(w, [ming, hua, wang]);
  await w.say(ming, '/go');
  const table = w.tableOf(ming)!;
  const gameId = w.runner.gameOf(table.id)!;
  return {w, table, gameId};
}

describe('a game, end to end (the toy game)', () => {
  it('gives every chat its role card, a pinned board and its prompt, in that order', async () => {
    const {w} = await started();
    const texts = w.texts(hua);
    expect(texts).toHaveLength(4);
    expect(texts[0]).toBe(tableCopy('zh').gameStarted());
    expect(texts[0]).toContain('/table');
    expect(texts[1]).toMatch(/^🎭 你的身分（點一下顯示）：\n(先知|村民)/);
    expect(texts[2]).toBe(
      [
        '🧪 多數決（測試）｜桌號 4821',
        '第 1/3 輪・🗳️ 投票中 0/3',
        '1 號 小明 🏠　0 分 ⏳',
        '2 號 阿華（你）　0 分 ⏳',
        '3 號 小王　0 分 ⏳',
        '幸運數字：？',
      ].join('\n'),
    );
    // The board is public: the oracle's shows the same "？" (S4); the number is on the spoilered role card.
    for (const p of [ming, hua, wang]) expect(w.pinned(p)[0]).toMatch(/\n幸運數字：？$/);
    expect(texts[3]).toMatch(/^🗳️ 第 1\/3 輪：選 1 或 2/);
    const [lobbyCard, role, board, prompt] = w.transport.messages(hua.id);
    expect(lobbyCard!.message.buttons).toBeUndefined();
    expect(role).toMatchObject({message: {protect: true, silent: true}});
    expect(role!.message.spoilers).toHaveLength(1);
    expect(board).toMatchObject({pinned: true, message: {silent: true}});
    expect(prompt!.message.silent).toBeUndefined(); // your turn: it buzzes
    // The host's board also carries 🔔 for whoever the game waits for (no ⏭️: the toy game has no defaults) and 🏁.
    expect(w.buttonsOf(w.transport.pinned(ming.id)[0]!).map((b) => b.label)).toEqual([
      '🔔 提醒',
      '🏁 結束本局',
    ]);
    expect(w.buttonsOf(board!)).toEqual([]);
  });

  it('a pick edits the prompt and the boards quietly; the last one reveals and opens round 2', async () => {
    const {w, table} = await started();
    const before = w.transport.calls.length;
    expect(await w.tap(ming, '1')).toEqual({text: '✅ 已投票'});
    // Edits only: ming's prompt shows the pick, every board shows ✅ for seat 1.
    expect(w.transport.calls.slice(before).map((c) => [c.method, c.chatId])).toEqual(
      expect.arrayContaining([
        ['edit', ming.id],
        ['edit', hua.id],
        ['edit', wang.id],
      ]),
    );
    expect(w.transport.calls.slice(before).every((c) => c.method === 'edit')).toBe(true);
    expect(w.last(ming)).toContain('你目前選：1（大家投完前都可以改）');
    expect(w.pinned(hua)[0]).toContain('1 號 小明 🏠　0 分 ✅');
    const step = w.tableOf(ming)!.step;
    await w.tap(hua, '2');
    expect(w.tableOf(ming)!.step).toBe(step); // the same phase: nobody's buttons went stale
    await w.say(wang, '1');
    expect(w.tableOf(ming)!.step).toBe(step + 1);
    const tail = w.texts(hua).slice(-2);
    expect(tail[0]).toBe(
      '🗳️ 第 1 輪結果：1 勝出（2 對 1）\n投 1：1 號 小明、3 號 小王\n投 2：2 號 阿華',
    );
    expect(tail[1]).toMatch(/^🗳️ 第 2\/3 輪：選 1 或 2/);
    // The round-1 prompt was edited into what this seat did.
    expect(w.texts(hua)).toContain('🗳️ 第 1 輪：你投了 2');
    expect(w.texts(ming)).toContain('🗳️ 第 1 輪：你投了 1（+1 分 ✅）');
    expect(
      w.store.ui
        .liveOfTable(table.id, hua.id)
        .map((r) => r.kind)
        .sort(),
    ).toEqual(['board', 'prompt', 'role']);
  });

  it('reads typed input: 1 or 2 votes, with a quiet ack; other text brings the board and the prompt back', async () => {
    const {w} = await started();
    await w.say(hua, '２');
    // The quiet ack says how to line the chat up again: the reply lands below the board's messages.
    expect(w.transport.last(hua.id)?.message).toEqual({
      text: `✅ 已投票\n${tableCopy('zh').tableHint()}`,
      silent: true,
    });
    await w.say(hua, 'hello');
    expect(w.last(hua)).toMatch(/^🗳️ 第 1\/3 輪：選 1 或 2\n/);
  });

  it('refuses a stale press: an old step, another table, an option not offered, someone not playing', async () => {
    const {w} = await started();
    const old = w.find(hua, '1').data;
    for (const p of [ming, hua, wang]) await w.tap(p, '1');
    expect(await w.pressData(hua, old)).toEqual({text: '這個按鈕已過期'});
    const now = decodeCallback(w.find(hua, '1').data)!;
    expect(await w.pressData(hua, `v:9999:${now.step}:1`)).toEqual({text: '這個按鈕已過期'});
    expect(await w.pressData(hua, `v:4821:${now.step}:7`)).toEqual({text: '這個按鈕已過期'});
    expect(await w.pressData(amy, `v:4821:${now.step}:1`)).toEqual({
      text: 'This button has expired.',
    });
  });

  it('ends: results, the review and a post-game card; every seat’s result and stats are stored', async () => {
    const w = world({codes: ['4821']});
    await lobby(w, [ming, hua, wang]);
    await w.tap(ming, '設定');
    await w.tap(ming, '輪數'); // 3 → 5
    await w.tap(ming, '輪數'); // 5 → 1
    await w.tap(ming, '返回');
    await w.tap(ming, '開始遊戲');
    const table = w.tableOf(ming)!;
    const gameId = w.runner.gameOf(table.id)!;
    const {oracle} = dealt(w, gameId);
    await w.tap(ming, '1');
    await w.tap(hua, '1');
    await w.tap(wang, '2');
    const tail = w.texts(wang).slice(-4);
    expect(tail[0]).toBe(
      '🗳️ 第 1 輪結果：1 勝出（2 對 1）\n投 1：1 號 小明、2 號 阿華\n投 2：3 號 小王',
    );
    expect(tail[1]).toBe('🏆 遊戲結束！贏家：1 號 小明、2 號 阿華（1 分）');
    expect(tail[2]).toMatch(/^📜 復盤\n先知：\d 號 .+｜幸運數字：[12]\n第 1 輪：1 勝出/);
    expect(tail[2]).toContain(`先知：${oracle} 號`);
    expect(tail[3]).toMatch(/^🧪 多數決（測試）｜桌號 4821\n/);
    expect(tail[3]).toContain('上一局：🏆 1 號 小明、2 號 阿華');
    // The final board stays pinned (without 🏁); the post-game card is not pinned.
    expect(w.pinned(ming)).toEqual([expect.stringContaining('🏁 遊戲結束')]);
    expect(w.buttonsOf(w.transport.pinned(ming.id)[0]!)).toEqual([]);
    expect(w.store.games.get(gameId)).toMatchObject({status: 'finished'});
    expect(JSON.parse(w.store.games.get(gameId)!.outcome_json!)).toMatchObject({
      winners: [1, 2],
      reason: 'most_points',
    });
    expect(
      w.store.games.players(gameId).map((p) => [p.seat_no, p.won, p.role, p.stats_json]),
    ).toEqual(
      [1, 2, 3].map((seat) => [
        seat,
        seat === 3 ? 0 : 1,
        seat === oracle ? 'oracle' : 'villager',
        `{"points":${seat === 3 ? 0 : 1}}`,
      ]),
    );
    expect(w.tableOf(ming)?.status).toBe('finished');
    expect(w.runner.gameOf(table.id)).toBeUndefined();
  });

  it('plays again with the same seats and settings; the old game’s buttons are stale', async () => {
    const w = world({codes: ['4821']});
    await lobby(w, [ming, hua, wang]);
    await w.tap(ming, '設定');
    await w.tap(ming, '輪數');
    await w.tap(ming, '輪數');
    await w.tap(ming, '開始遊戲').catch(() => undefined);
    await w.say(ming, '/go');
    for (const p of [ming, hua, wang]) await w.tap(p, '1');
    const oldPeek = w.find(hua, '看身分').data;
    const boardsBefore = w.transport.pinned(hua.id).length;
    await w.tap(ming, '再來一局');
    const table = w.tableOf(ming)!;
    expect(table.status).toBe('playing');
    expect(w.store.games.latestOfTable(table.id)?.id).toBe(2);
    expect(w.transport.pinned(hua.id)).toHaveLength(boardsBefore); // the new board replaced the old pin
    expect(w.pinned(hua)[0]).toContain('第 1/1 輪・🗳️ 投票中 0/3');
    expect(await w.pressData(hua, oldPeek)).toEqual({text: '這個按鈕已過期'});
    expect(await w.tap(hua, '看身分')).toMatchObject({alert: true});
  });

  it('the host can end it early: prompts closed, everyone told, a post-game card to go again', async () => {
    const {w, gameId} = await started();
    // Asked on the board itself (the owner's check, 2026-10-11: 🏁 pressed five times, its question unseen below).
    const board = () =>
      w.transport.get(ming.id, w.store.ui.live(ming.id, w.tableOf(ming)!.id, 'board')!.message_id)!;
    const sent = w.transport.messages(ming.id).length;
    await w.tap(ming, '結束本局');
    expect(w.transport.messages(ming.id)).toHaveLength(sent);
    expect(board().message.text).toMatch(/\n\n確定要結束本局嗎？$/);
    expect(w.buttonsOf(board()).map((b) => b.label)).toEqual(['🏁 確定結束', '取消']);
    expect(await w.tap(ming, '取消')).toEqual({text: '已取消'});
    expect(w.buttonsOf(board()).map((b) => b.label)).toContain('🏁 結束本局');
    await w.tap(ming, '結束本局');
    await w.tap(ming, '確定結束');
    expect(w.store.games.get(gameId)).toMatchObject({
      status: 'aborted',
      abort_reason: 'host_ended',
    });
    expect(w.texts(hua)).toContain('🏁 房主結束了本局。');
    expect(w.texts(hua)).toContain(
      '🗳️ 第 1/3 輪：選 1 或 2\n多數的一方每人得 1 分；平手時幸運數字勝出。\n（也可以直接輸入 1 或 2）\n⌛ 已結束',
    );
    expect(w.pinned(hua)[0]).toMatch(/🏁 本局提前結束$/);
    expect(w.last(hua)).toContain('上一局：提前結束');
    expect(w.buttonsOf(w.transport.last(ming.id)!).map((b) => b.label)).toContain('🔁 再來一局');
  });

  it('shows the role again as a popup (👁, ≤ 200 characters)', async () => {
    const {w, gameId} = await started();
    const {oracle, lucky} = dealt(w, gameId);
    const who = [ming, hua, wang][oracle! - 1]!;
    expect(await w.tap(who, '看身分')).toEqual({
      text: `你是先知：幸運數字是 ${lucky}`,
      alert: true,
    });
  });
});

describe('the step token and snapshots (03 §6, §8)', () => {
  it('advances the step and writes a snapshot at each phase change, not at each pick', async () => {
    const {w, table, gameId} = await started();
    const start = w.store.games.get(gameId)!;
    expect(start.start_step).toBe(w.tableOf(ming)!.step);
    expect(start.snapshot_seq).toBe(2); // Dealt, RoundStarted
    await w.tap(ming, '1');
    expect(w.store.games.get(gameId)!.snapshot_seq).toBe(2);
    await w.tap(hua, '1');
    await w.tap(wang, '1');
    const after = w.store.games.get(gameId)!;
    expect(after.snapshot_seq).toBe(w.store.games.events(gameId).length);
    expect(JSON.parse(after.snapshot_json!)).toMatchObject({round: 2, scores: [1, 1, 1]});
    expect(w.store.tables.get(table.id)!.step).toBe(start.start_step + 1);
  });

  it('logs one line per dispatch, with event types only — never a pick (S6)', async () => {
    const {w} = await started();
    await w.tap(ming, '2');
    await w.say(hua, '1');
    expect(w.logs.filter((l) => l.startsWith('[game]'))).toEqual([
      '[game] 4821 g1 started: toy, 3 players',
      '[game] 4821 g1 seat:1 -> Voted',
      '[game] 4821 g1 seat:2 -> Voted',
    ]);
    expect(
      w.store.games
        .events(1)
        .filter((e) => e.secret === 1)
        .map((e) => e.type),
    ).toEqual(['Dealt', 'Voted', 'Voted']);
  });
});

describe('deadlines (03 §7)', () => {
  it('closes a round when its timer runs out: a missing pick is no pick', async () => {
    const w = world({codes: ['4821']});
    await lobby(w, [ming, hua, wang]);
    await w.tap(ming, '設定');
    await w.tap(ming, '投票時限'); // 0 → 30 s
    await w.say(ming, '/go');
    await w.tap(hua, '2');
    w.scheduler.advance(29_000);
    await w.settle();
    expect(w.pinned(ming)[0]).toContain('第 1/3 輪');
    w.scheduler.advance(1_000);
    await w.settle();
    expect(w.texts(ming)).toContain(
      '🗳️ 第 1 輪結果：2 勝出（1 對 0）\n投 2：2 號 阿華\n沒投：1 號 小明、3 號 小王',
    );
    expect(w.texts(ming)).toContain('🗳️ 第 1 輪：你沒有投票');
    expect(w.logs).toContain('[game] 4821 g1 system -> RoundRevealed, RoundStarted');
  });

  it('a timer from a step that has passed does nothing', async () => {
    const w = world({codes: ['4821']});
    await lobby(w, [ming, hua, wang]);
    await w.tap(ming, '設定');
    await w.tap(ming, '投票時限');
    await w.say(ming, '/go');
    for (const p of [ming, hua, wang]) await w.tap(p, '1'); // round 1 closes before its timer
    const gameId = w.runner.gameOf(w.tableOf(ming)!.id)!;
    const stale = w.runner.dispatch(
      gameId,
      'system',
      {type: 'timeout', round: 2},
      {now: T0, step: 1},
    );
    expect(stale).toEqual({ok: false, reason: 'stale'});
    w.scheduler.advance(30_000); // round 2's own timer
    await w.settle();
    expect(w.store.games.events(gameId).filter((e) => e.type === 'RoundRevealed')).toHaveLength(2);
  });
});

describe('recovery after a restart (03 §6)', () => {
  it('rebuilds a game mid-round: same state, boards marked 🔄, no prompt sent twice, and it goes on', async () => {
    const {w, table, gameId} = await started();
    await w.tap(ming, '1');
    const boardsBefore = w.runner.boards(table.id, 'zh');
    const messagesBefore = w.transport.calls.filter((c) => c.method === 'send').length;
    w.runner.stop(); // the process dies (timers and cache gone; the database and the chats remain)

    const again = world({store: w.store, scheduler: w.scheduler, transport: w.transport});
    expect(again.runner.recover(again.scheduler.now())).toEqual({resumed: 1, ended: 0});
    await again.settle();
    expect(again.runner.boards(table.id, 'zh')).toEqual(boardsBefore);
    for (const p of [ming, hua, wang]) {
      expect(again.pinned(p)[0]).toMatch(/\n🔄 已恢復：機器人剛剛重新啟動，可以繼續玩了。$/);
    }
    // Nothing new was sent: the live prompts were found and edited in place.
    expect(again.transport.calls.filter((c) => c.method === 'send').length).toBe(messagesBefore);
    expect(again.last(ming)).toContain('你目前選：1');
    // And the game goes on.
    await again.tap(hua, '2');
    await again.tap(wang, '1');
    expect(again.texts(hua)).toContain(
      '🗳️ 第 1 輪結果：1 勝出（2 對 1）\n投 1：1 號 小明、3 號 小王\n投 2：2 號 阿華',
    );
    expect(again.pinned(hua)[0]).not.toContain('🔄');
    expect(again.store.games.get(gameId)?.status).toBe('playing');
  });

  it('re-arms a deadline at its original time', async () => {
    const w = world({codes: ['4821']});
    await lobby(w, [ming, hua, wang]);
    await w.tap(ming, '設定');
    await w.tap(ming, '投票時限');
    await w.say(ming, '/go');
    w.scheduler.advance(10_000);
    w.runner.stop();
    const again = world({store: w.store, scheduler: w.scheduler, transport: w.transport});
    again.runner.recover(again.scheduler.now());
    await again.settle();
    again.scheduler.advance(19_000);
    await again.settle();
    expect(again.texts(ming).some((t) => t.startsWith('🗳️ 第 1 輪結果'))).toBe(false);
    again.scheduler.advance(1_000);
    await again.settle();
    expect(again.texts(ming).some((t) => t.startsWith('🗳️ 第 1 輪結果'))).toBe(true);
  });

  it('ends a game whose rules this build does not have, and tells everyone', async () => {
    const {w, table, gameId} = await started();
    w.runner.stop();
    const newer: GameDef = {module: {...toyRules, rulesVersion: 2}, ui: toyUi};
    const again = world({
      store: w.store,
      scheduler: w.scheduler,
      transport: w.transport,
      games: [newer],
    });
    expect(again.runner.recover(again.scheduler.now())).toEqual({resumed: 0, ended: 1});
    await again.settle();
    expect(again.store.games.get(gameId)).toMatchObject({
      status: 'aborted',
      abort_reason: 'rules_changed',
    });
    expect(again.store.tables.get(table.id)?.status).toBe('finished');
    expect(again.texts(hua)).toContain('⚙️ 系統更新，本局提前結束。');
    expect(again.store.ui.liveOfTable(table.id, hua.id).filter((r) => r.kind === 'prompt')).toEqual(
      [],
    );
  });

  it('ends a game of a game type this build does not offer', async () => {
    const {w, gameId} = await started();
    w.runner.stop();
    const again = world({
      store: w.store,
      scheduler: w.scheduler,
      transport: w.transport,
      games: [],
    });
    expect(again.runner.recover(again.scheduler.now())).toEqual({resumed: 0, ended: 1});
    expect(again.store.games.get(gameId)?.abort_reason).toBe('game_unavailable');
  });

  it('ends a game it cannot fold or cannot draw, alone: the boot goes on (the review before P6, F3)', async () => {
    const w = world();
    const tables: Array<{code: string; gameId: number}> = [];
    for (const people of [
      [ming, hua],
      [wang, amy],
      [PEOPLE.ken, owner],
    ]) {
      await lobby(w, people);
      // Two players: no oracle (it needs three).
      await w.tap(people[0]!, /設定|Settings/);
      await w.tap(people[0]!, /先知|Oracle/);
      await w.say(people[0]!, '/go');
      const table = w.tableOf(people[0]!)!;
      tables.push({code: table.code, gameId: w.runner.gameOf(table.id)!});
    }
    const [unfolded, undrawn, fine] = tables as [
      (typeof tables)[0],
      (typeof tables)[0],
      (typeof tables)[0],
    ];
    // The first game's log ends in an event this build doesn't know (a rollback across a new event type).
    const seq = w.store.games.events(unfolded.gameId).length + 1;
    w.store.games.append(unfolded.gameId, [
      {seq, ts: T0, actor: 'system', type: 'Later', payloadJson: '{"type":"Later"}', secret: false},
    ]);
    w.runner.stop();
    // The second one replays, but its board can't be drawn: the throw came after the replay's `try`.
    const fragile: GameDef = {
      module: toyRules,
      ui: {
        ...toyUi,
        board: (view, ctx) => {
          if (ctx.code === undrawn.code) throw new Error('cannot draw this board');
          return toyUi.board(view, ctx);
        },
      },
    };
    const again = world({
      store: w.store,
      scheduler: w.scheduler,
      transport: w.transport,
      games: [fragile],
    });
    expect(again.runner.recover(again.scheduler.now())).toEqual({resumed: 1, ended: 2});
    await again.settle();
    for (const {gameId} of [unfolded, undrawn]) {
      expect(again.store.games.get(gameId)).toMatchObject({
        status: 'aborted',
        abort_reason: 'replay_failed',
      });
    }
    expect(again.logs).toContain(
      `[game] g${unfolded.gameId} does not recover: the toy game can't fold an unknown event: Later`,
    );
    expect(again.logs).toContain(
      `[game] g${undrawn.gameId} does not recover: cannot draw this board`,
    );
    expect(again.texts(wang)).toContain('⚙️ 系統更新，本局提前結束。');
    // The third game plays on.
    expect(again.store.games.get(fine.gameId)?.status).toBe('playing');
    expect(again.runner.gameOf(again.tableOf(owner)!.id)).toBe(fine.gameId);
    await again.tap(owner, '1');
    expect(again.store.games.events(fine.gameId).at(-1)?.type).toBe('Voted');
  });
});

describe('the intro (the role card alone first, 2026-10-03)', () => {
  it('a game over before the card was read: its board comes first, and the last game’s board is left alone', async () => {
    const w = world({codes: ['4821'], intro: 20_000});
    await w.say(owner, '/new toy');
    await w.say(owner, '/dev fake 2');
    await w.tap(owner, '設定');
    await w.tap(owner, '輪數'); // 3 → 5
    await w.tap(owner, '輪數'); // 5 → 1
    await w.tap(owner, '返回');
    const play = async () => {
      // The fakes have picked; the owner types a pick while still on the card, and the one round ends the game.
      expect(w.last(owner)).toMatch(/^🎭 /);
      await w.say(owner, '1');
      expect(w.texts(owner).filter((t) => t.startsWith('🏆 遊戲結束')).length).toBeGreaterThan(0);
    };
    await w.say(owner, '/go');
    await play();
    const first = w.transport.pinned(owner.id)[0]!;
    expect(first.message.text).toMatch(/^🧪 多數決（測試）｜桌號 4821\n🏁 遊戲結束\n/);
    const card = w.transport.messages(owner.id).find((m) => m.message.text.startsWith('🎭'))!;
    expect(card.message.text).not.toContain('▶️');
    // A rematch: its own board, and the first game's final board untouched.
    const edits = first.edits;
    await w.tap(owner, '再來一局');
    await play();
    expect(w.transport.get(owner.id, first.id)!.edits).toBe(edits);
    expect(w.transport.pinned(owner.id)[0]!.id).not.toBe(first.id);
    expect(w.logs.filter((l) => l.includes('intro failed'))).toEqual([]);
  });
});

describe('fake players and /dev (dev only)', () => {
  it('fills seats with fake players who play their turns, so the owner can play alone', async () => {
    const w = world({codes: ['4821']});
    await w.say(owner, '/new toy');
    await w.say(owner, '/dev fake 4');
    expect(w.last(owner)).toBe('🎲 +4 (5/10)');
    expect(w.pinned(owner)[0]).toContain('　2 🎲 阿福　');
    await w.say(owner, '/go');
    for (let round = 1; round <= 3; round++) await w.tap(owner, '1');
    expect(w.texts(owner).some((t) => t.startsWith('🏆 遊戲結束'))).toBe(true);
    const gameId = w.store.games.latestOfTable(w.tableOf(owner)!.id)!.id;
    expect(w.store.games.players(gameId).filter((p) => p.kind === 'fake')).toHaveLength(4);
    // The post-game card names every winner, fake players by their name (never "2 號 2 號").
    const card = w.last(owner);
    expect(card).toMatch(/\n上一局：🏆 /);
    expect(card).not.toMatch(/(\d+) 號 \1 號/);
  });

  it('/dev as swaps the owner into a fake player’s seat mid-game', async () => {
    const w = world({codes: ['4821']});
    await w.say(owner, '/new toy');
    await w.say(owner, '/dev fake 2');
    await w.say(owner, '/go');
    const table = w.tableOf(owner)!;
    await w.say(owner, '/dev as 3');
    expect(w.store.seats.ofUser(table.id, owner.id)?.seat_no).toBe(3);
    expect(w.pinned(owner)[0]).toContain('3 號 Owner 🏠（你）');
    // The fake now in seat 1 picks at once, which was the last pick of round 1.
    expect(w.texts(owner).some((t) => t.startsWith('🗳️ 第 1 輪結果'))).toBe(true);
    const gameId = w.runner.gameOf(table.id)!;
    expect(w.store.games.players(gameId).find((p) => p.user_id === owner.id)?.seat_no).toBe(3);
  });

  it('is an unknown command for anyone but the owner, and where the dev tools are off', async () => {
    const w = world();
    await w.say(ming, '/dev fake 3');
    expect(w.last(ming)).toBe('我不認識這個指令。輸入 /help 看看能做什麼。');
    const off = world({config: {devFakePlayers: false}});
    expect(off.dev).toBeUndefined();
    await off.say(owner, '/dev fake 3');
    expect(off.last(owner)).toBe('我不認識這個指令。輸入 /help 看看能做什麼。');
    await w.say(owner, '/dev');
    expect(w.last(owner)).toMatch(/^🧪 開發工具/);
  });
});

describe('the erasure hook (D10, S8)', () => {
  type CardState = {played: Array<'a' | 'b' | null>; resolved: number | null};
  type CardEvent =
    {type: 'Played'; seat: number; card: 'a' | 'b' | null} | {type: 'Resolved'; aCount: number};
  // Two seats each play a secret card; once both are in, only the count of a's is kept — the cards are erased.
  const cards: GameModule<
    CardState,
    {card: 'a' | 'b'},
    CardEvent,
    Record<string, never>,
    CardState
  > = {
    id: 'cards',
    rulesVersion: 1,
    players: {min: 2, max: 2},
    aliases: [],
    settings: {schema: z.object({}), defaults: () => ({}), validate: () => [], fields: []},
    initial: () => ({played: [null, null], resolved: null}),
    setup: () => [],
    decide: (s, cmd) => {
      if (typeof cmd.actor !== 'object') return reject('no');
      const played = s.played.with(cmd.actor.seat - 1, cmd.action.card);
      const events: CardEvent[] = [{type: 'Played', seat: cmd.actor.seat, card: cmd.action.card}];
      if (!played.includes(null))
        events.push({type: 'Resolved', aCount: played.filter((c) => c === 'a').length});
      return events;
    },
    evolve: (s, e) =>
      e.type === 'Played'
        ? {...s, played: s.played.with(e.seat - 1, e.card)}
        : {played: [null, null], resolved: e.aCount},
    phase: (s) => (s.resolved === null ? 'play' : 'over'),
    view: (s) => ({played: s.played.map(() => null), resolved: s.resolved}),
    prompts: (s, seat) =>
      s.resolved === null
        ? [
            {
              key: 'card',
              ns: 'c',
              options: [
                {arg: 'a', action: {card: 'a'}},
                {arg: 'b', action: {card: 'b'}},
              ],
            },
          ]
        : [],
    outcome: (s) => (s.resolved === null ? undefined : {winners: [], reason: 'done', results: []}),
    secret: () => true,
    scrub: (appended, history) =>
      appended.some((e) => e.type === 'Resolved')
        ? history()
            .filter((h) => h.event.type === 'Played')
            .map((h) => ({
              seq: h.seq,
              event: {...(h.event as CardEvent & {type: 'Played'}), card: null},
            }))
        : [],
  };
  const cardGame: GameDef = {
    module: cards,
    ui: {
      ...toyUi,
      name: () => 'Cards',
      board: () => ({text: 'board'}),
      prompt: () => ({
        text: 'play',
        buttons: [
          [
            {label: 'A', option: 'a'},
            {label: 'B', option: 'b'},
          ],
        ],
      }),
      announce: () => [],
      summary: () => [],
      roleCard: undefined,
      peek: undefined,
      retired: undefined,
    } as GameDef['ui'],
  };

  it('rewrites the earlier events in the commit that resolves them', async () => {
    const w = world({codes: ['4821'], games: [cardGame]});
    await w.say(ming, '/new cards');
    await w.say(hua, '4821');
    await w.say(ming, '/go');
    const gameId = w.runner.gameOf(w.tableOf(ming)!.id)!;
    await w.tap(ming, 'A');
    expect(JSON.parse(w.store.games.events(gameId)[0]!.payload_json)).toMatchObject({card: 'a'});
    await w.tap(hua, 'B');
    const stored = w.store.games.events(gameId).map((e) => JSON.parse(e.payload_json) as CardEvent);
    expect(stored).toEqual([
      {type: 'Played', seat: 1, card: null},
      {type: 'Played', seat: 2, card: null},
      {type: 'Resolved', aCount: 1},
    ]);
  });
});

describe('the toy game is dev-only', () => {
  it('is not offered in prod, where Avalon, Werewolf and 誰是臥底 are the games', async () => {
    const {gamesFor} = await import('../src/app/core.js');
    expect(gamesFor({appEnv: 'prod'}).map((g) => g.module.id)).toEqual([
      'avalon',
      'werewolf',
      'spy',
    ]);
    expect(gamesFor({appEnv: 'dev'}).map((g) => g.module.id)).toEqual([
      'avalon',
      'werewolf',
      'spy',
      'toy',
    ]);
    expect(gamesFor({appEnv: 'staging'}).map((g) => g.module.id)).toEqual([
      'avalon',
      'werewolf',
      'spy',
      'toy',
    ]);
    const state: ToyState = toyRules.initial();
    expect(state.round).toBe(0);
    expect(toyGame.module.devOnly).toBe(true);
  });
});
