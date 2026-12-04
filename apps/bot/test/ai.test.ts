import {ActRequest} from '@boardless/ai-protocol';
import {describe, expect, it} from 'vitest';
import {tableCopy} from '../src/tables/copy.js';
import {PEOPLE, world, type World} from './helpers/world.js';

/**
 * AI players (0.2.0's N6b, 04 §6–§9): a seat the AI service plays reads exactly what a person in that seat would, and
 * its moves are applied as a person's would be.
 */

const {ming, hua} = PEOPLE;

/** An online toy table at 4821: 小明 hosting, 阿華, and an AI seat, started. */
async function aiTable(w: World = world({codes: ['4821']})) {
  await w.say(ming, '/new toy');
  await w.tap(ming, '設定');
  await w.tap(ming, '模式'); // → 線上
  await w.tap(ming, '返回');
  await w.say(hua, '/join 4821');
  const table = w.tableOf(ming)!;
  w.store.seats.addAi(table.id, '🤖 阿狼', 'toy.steady@1', w.scheduler.now());
  await w.say(ming, '/go');
  const gameId = w.runner.gameOf(table.id)!;
  const ai = w.store.seats.list(table.id).find((s) => s.kind === 'ai')!.seat_no;
  const step = () => w.store.tables.get(table.id)!.step;
  return {w, table, gameId, ai, step};
}

const ask = (w: World) => ({
  attempt: 0,
  news: [],
  now: w.scheduler.now(),
  respondBy: w.scheduler.now() + 30_000,
});

describe('an AI seat in the runtime (04 §6–§7)', () => {
  it('reads what a person in its seat would, in the host’s language, as a request of the contract', async () => {
    const {w, gameId, ai, step} = await aiTable();
    const request = w.runner.aiRequest(gameId, ai, ask(w))!;
    expect(() => ActRequest.parse(request)).not.toThrow();
    const game = w.store.games.get(gameId)!;
    expect(request).toMatchObject({
      id: `${gameId}-${game.started_at.toString(36)}:${ai}:${step()}:0`,
      profile: 'toy.steady',
      game: {
        id: `${gameId}-${game.started_at.toString(36)}`,
        type: 'toy',
        mode: 'online',
        lang: 'zh',
      },
      seat: ai,
      step: step(),
      talk: {channel: 'table', label: '💬'},
    });
    expect(request.seats).toContainEqual({seat: ai, name: '🤖 阿狼', kind: 'ai', status: 'active'});
    expect(request.seats.filter((s) => s.kind === 'human')).toHaveLength(2);
    // The prompt a person in that seat gets, with its buttons' words and its ⏰.
    expect(request.prompts).toEqual([
      {
        key: 'vote',
        text: expect.stringMatching(/^🗳️ 第 1\/3 輪：選 1 或 2/),
        options: [
          {arg: '1', label: expect.any(String)},
          {arg: '2', label: expect.any(String)},
        ],
        deadline: w.scheduler.now() + 60_000,
      },
    ]);
    // The board people see, drawn for this seat: "（你）" on its own line.
    expect(request.rendered.board).toContain(`${ai} 號 🤖 阿狼（你）`);
    expect(w.pinned(hua)[0]).toContain(`${ai} 號 🤖 阿狼`);
    expect(request.rendered.roleCard).toMatch(/^🎭 你的身分/);
    // Never asked for a person's seat.
    const human = w.store.seats.list(w.tableOf(ming)!.id).find((s) => s.user_id === hua.id)!;
    expect(w.runner.aiRequest(gameId, human.seat_no, ask(w))).toBeUndefined();
  });

  it('applies its moves as a person’s: a press, typed text; a refusal says why; a step gone by is stale', async () => {
    const {w, gameId, ai, step} = await aiTable();
    const now = () => w.scheduler.now();
    const copy = tableCopy('zh');
    const at = step();
    const move = (m: Parameters<typeof w.runner.aiMove>[3], s = at) =>
      w.runner.aiMove(gameId, ai, s, m, now());
    expect(move({prompt: 'vote', option: '3'})).toEqual({
      kind: 'refused',
      text: copy.aiNotOffered(),
    });
    expect(move({prompt: 'night', option: '1'})).toEqual({
      kind: 'refused',
      text: copy.aiNotOffered(),
    });
    expect(move({text: '好'})).toEqual({kind: 'refused', text: copy.aiNoText()});
    expect(move({command: 'boom'})).toEqual({kind: 'refused', text: copy.aiNoCommand('boom')});
    expect(move({prompt: 'vote', option: '1'})).toEqual({kind: 'ok'});
    await w.settle();
    expect(w.pinned(hua)[0]).toContain('投票中 1/3');
    // Typed, as a person would type it: the pick changes.
    expect(move({text: '2'})).toEqual({kind: 'ok'});
    // Logged as any seat's move: its event types, never its pick (S6).
    expect(w.logs.filter((l) => l.includes(`seat:${ai} ->`))).toHaveLength(2);
    expect(w.logs.join('\n')).not.toMatch(/choice/);
    await w.tap(ming, '1');
    await w.tap(hua, '1');
    expect(step()).toBeGreaterThan(at);
    expect(move({prompt: 'vote', option: '1'})).toEqual({kind: 'stale'});
  });

  it('thinks for a time drawn from the game’s seed, the seat and the step: never its role (04 §8)', async () => {
    const a = await aiTable();
    const b = await aiTable(world({codes: ['4821']}));
    const think = (t: typeof a, attempt: number) =>
      t.w.runner.aiThink(t.gameId, t.ai, t.step(), attempt, [3000, 9000]);
    const times = [0, 1, 2, 3, 4].map((n) => think(a, n));
    for (const ms of times) expect(ms).toBeGreaterThanOrEqual(3000);
    for (const ms of times) expect(ms).toBeLessThanOrEqual(9000);
    expect(new Set(times).size).toBeGreaterThan(1);
    // The same game, seat and step: the same time, in another run too.
    expect(think(b, 0)).toBe(times[0]);
    expect(a.w.runner.aiThink(a.gameId, a.ai, a.step(), 0, [0, 0])).toBe(0);
  });
});
