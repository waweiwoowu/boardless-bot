import {ActRequest, PROTOCOL} from '@boardless/ai-protocol';
import {describe, expect, it} from 'vitest';
import {AiError, HttpAiClient} from '../src/ai/client.js';
import {tableCopy} from '../src/tables/copy.js';
import {AiStub} from './helpers/ai-stub.js';
import {PEOPLE, world, type World, type WorldOptions} from './helpers/world.js';

/**
 * AI players (0.2.0's N6b, 04 §6–§9): a seat the AI service plays reads exactly what a person in that seat would, and
 * its moves are applied as a person's would be.
 */

const {ming, hua} = PEOPLE;

/** An online toy table at 4821: 小明 hosting, 阿華, and an AI seat (or these), started. */
async function aiTable(w: World = world({codes: ['4821']}), names = ['🤖 阿狼']) {
  await w.say(ming, '/new toy');
  await w.tap(ming, '設定');
  await w.tap(ming, '模式'); // → 線上
  await w.tap(ming, '返回');
  await w.say(hua, '/join 4821');
  const table = w.tableOf(ming)!;
  for (const name of names) w.store.seats.addAi(table.id, name, 'toy.steady@1', w.scheduler.now());
  await w.say(ming, '/go');
  const gameId = w.runner.gameOf(table.id)!;
  const seats = w.store.seats.list(table.id).filter((s) => s.kind === 'ai');
  const ai = seats[0]!.seat_no;
  const step = () => w.store.tables.get(table.id)!.step;
  return {w, table, gameId, ai, ais: seats.map((s) => s.seat_no), step};
}

/** The same, with a stub AI service answering. */
async function served(stub: AiStub, opts: WorldOptions = {}, names?: string[]) {
  return aiTable(world({codes: ['4821'], ai: stub, ...opts}), names);
}

/** The round's count on 阿華's board ("投票中 1/3"). */
const votes = (w: World) => /投票中 (\d)\/3/.exec(w.pinned(hua)[0] ?? '')?.[1];
const aiLines = (w: World) => w.logs.filter((l) => l.startsWith('[ai]'));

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
      secret: false,
    });
    expect(move({prompt: 'night', option: '1'})).toEqual({
      kind: 'refused',
      text: copy.aiNotOffered(),
      secret: false,
    });
    expect(move({text: '好'})).toEqual({kind: 'refused', text: copy.aiNoText(), secret: false});
    expect(move({command: 'boom'})).toEqual({
      kind: 'refused',
      text: copy.aiNoCommand('boom'),
      secret: false,
    });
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

describe('asking AI seats for their moves (04 §9)', () => {
  it('asks a seat the game waits on, once, and plays its answer after its think time', async () => {
    const stub = new AiStub();
    const {w, gameId, ai} = await served(stub);
    expect(stub.requests).toHaveLength(1);
    const [request] = stub.requests;
    const asked = w.scheduler.now();
    expect(request).toMatchObject({
      seat: ai,
      profile: 'toy.steady',
      news: [],
      respondBy: asked + 30_000,
    });
    expect(request!.prompts.map((p) => p.key)).toEqual(['vote']);
    const think = w.runner.aiThink(gameId, ai, request!.step, 0, [3_000, 9_000]);
    await w.advance(think - 1);
    expect(votes(w)).toBe('0');
    await w.advance(1);
    expect(votes(w)).toBe('1');
    // It voted: the round waits on it no more, and it isn't asked again.
    expect(stub.requests).toHaveLength(1);
    // Asked and answered, with timings; its move logged as any seat's, never what it picked (04 §8).
    expect(aiLines(w)).toEqual([
      `[ai] 4821 g${gameId} seat ${ai} asked (step ${request!.step})`,
      `[ai] 4821 g${gameId} seat ${ai} answered in 0 ms`,
    ]);
    expect(w.logs.filter((l) => l.includes(`seat:${ai} -> `))).toHaveLength(1);
    expect(w.logs.join('\n')).not.toMatch(/option|choice/);
  });

  it('gives up at respondBy — 5 s before the deadline when that comes first — and its fallback plays', async () => {
    const stub = new AiStub();
    stub.answer = () => 'hang';
    const {w, gameId, ai} = await served(stub, {config: {aiTimeoutMs: 120_000}});
    const asked = w.scheduler.now();
    // The vote closes in 60 s: the bot waits 55.
    expect(stub.requests[0]!.respondBy).toBe(asked + 55_000);
    await w.advance(54_999);
    expect(votes(w)).toBe('0');
    await w.advance(1);
    expect(stub.aborted).toBe(1);
    expect(votes(w)).toBe('1');
    expect(aiLines(w)).toContain(
      `[ai] 4821 g${gameId} seat ${ai} no answer in 55000 ms: its fallback plays this turn`,
    );
  });

  it('tells a refused seat why and asks again; after three refusals its fallback plays', async () => {
    const stub = new AiStub();
    stub.answer = () => ({moves: [{prompt: 'vote', option: '9'}]});
    const {w, gameId, ai} = await served(stub);
    await w.advance(40_000);
    expect(stub.requests).toHaveLength(3);
    const refused = {kind: 'refused', text: tableCopy('zh').aiNotOffered()};
    expect(stub.requests.map((r) => r.news)).toEqual([[], [refused], [refused]]);
    expect(stub.requests.map((r) => r.id.split(':').at(-1))).toEqual(['0', '1', '2']);
    expect(votes(w)).toBe('1');
    expect(aiLines(w)).toContain(
      `[ai] 4821 g${gameId} seat ${ai} refused 3 times: its fallback plays this turn`,
    );
  });

  it('falls back when the service is down, after the seat’s think time', async () => {
    const stub = new AiStub();
    stub.down = true;
    const {w, gameId, ai} = await served(stub);
    expect(aiLines(w)).toContain(
      `[ai] 4821 g${gameId} seat ${ai} the AI service failed (unreachable): its fallback plays this turn`,
    );
    expect(votes(w)).toBe('0');
    await w.advance(9_000);
    expect(votes(w)).toBe('1');
  });

  it('asks again after “nothing yet” only once what the seat sees changes, else falls back at respondBy', async () => {
    const stub = new AiStub();
    stub.answer = () => ({moves: []});
    const {w, gameId, ai} = await served(stub);
    await w.tap(ming, '1');
    await w.advance(9_000);
    // 小明's vote changed its board: asked again, once.
    expect(stub.requests).toHaveLength(2);
    expect(stub.requests[1]!.rendered.board).toContain('投票中 1/3');
    await w.advance(9_000);
    expect(stub.requests).toHaveLength(2);
    await w.advance(30_000);
    expect(aiLines(w)).toContain(
      `[ai] 4821 g${gameId} seat ${ai} made no move in time: its fallback plays this turn`,
    );
    expect(votes(w)).toBe('2');
  });

  it('keeps AI_MAX_CONCURRENT requests in flight at most: the rest wait their turn', async () => {
    const stub = new AiStub();
    stub.answer = () => 'hang';
    const {w, ais} = await served(stub, {config: {aiMaxConcurrent: 1}}, ['🤖 阿狼', '🤖 小安']);
    expect(stub.requests.map((r) => r.seat)).toEqual([ais[0]]);
    await w.advance(30_000);
    expect(stub.requests.map((r) => r.seat)).toEqual([ais[0], ais[1]]);
  });

  it('tells the seat what the game announced, and the service how the game ended', async () => {
    const stub = new AiStub();
    stub.answer = (r) => (r.prompts.length > 0 ? {moves: [{prompt: 'vote', option: '1'}]} : {});
    const {w, gameId, ai} = await served(stub);
    const game = w.store.games.get(gameId)!;
    for (let round = 1; round <= 3; round++) {
      await w.tap(ming, '1');
      await w.tap(hua, '2');
      await w.advance(9_000);
    }
    expect(w.store.games.get(gameId)!.status).toBe('finished');
    // Each round's result reached it as news with its next request.
    expect(stub.requests).toHaveLength(3);
    expect(stub.requests[1]!.news).toEqual([
      {kind: 'announce', text: expect.stringMatching(/^🗳️ 第 1 輪結果：1 勝出/)},
    ]);
    expect(stub.ends).toEqual([
      {
        protocol: 1,
        game: {
          id: `${gameId}-${game.started_at.toString(36)}`,
          type: 'toy',
          rulesVersion: 1,
          mode: 'online',
          lang: 'zh',
        },
        outcome: {
          winners: expect.arrayContaining([ai]),
          reason: 'most_points',
          results: expect.arrayContaining([expect.objectContaining({seat: ai, won: true})]),
        },
      },
    ]);
  });

  it('tells the service of a game ended early, without an outcome, and stops asking', async () => {
    const stub = new AiStub();
    stub.answer = () => 'hang';
    const {w} = await served(stub);
    w.runner.abort(w.runner.gameOf(w.tableOf(ming)!.id)!, 'host_ended', w.scheduler.now());
    await w.settle();
    expect(stub.aborted).toBe(1);
    expect(stub.ends).toEqual([expect.objectContaining({outcome: null})]);
    expect(stub.ends[0]).not.toHaveProperty('record');
    await w.advance(60_000);
    expect(stub.requests).toHaveLength(1);
  });

  it('asks every waiting seat again after a restart', async () => {
    const stub = new AiStub();
    stub.answer = () => 'hang';
    const {w, ai} = await served(stub);
    w.runner.stop();
    w.ai!.stop();
    const fresh = new AiStub();
    const again = world({
      store: w.store,
      scheduler: w.scheduler,
      transport: w.transport,
      ai: fresh,
    });
    expect(again.runner.recover(again.scheduler.now())).toEqual({resumed: 1, ended: 0});
    await again.settle();
    expect(fresh.requests.map((r) => [r.seat, r.news])).toEqual([[ai, []]]);
  });
});

describe('the AI service over HTTP (ai/client.ts)', () => {
  const request = (): ActRequest => ({
    protocol: PROTOCOL,
    id: '7-mabc:1:4:0',
    profile: 'toy.steady',
    game: {id: '7-mabc', type: 'toy', rulesVersion: 1, mode: 'online', lang: 'zh'},
    seat: 1,
    step: 4,
    now: 0,
    respondBy: 30_000,
    seats: [],
    settings: {},
    view: {},
    prompts: [],
    talk: null,
    rendered: {board: '', sections: []},
    news: [],
    rules: '',
  });

  /** A fetch that records the call and answers `status` with `body`. */
  function fake(status: number, body: unknown) {
    const calls: Array<{url: string; method: string; body: string | undefined}> = [];
    const fetchFn = ((url: URL, init: RequestInit) => {
      calls.push({
        url: String(url),
        method: init.method ?? 'GET',
        body: init.body as string | undefined,
      });
      return Promise.resolve(
        new Response(
          status === 204 ? null : typeof body === 'string' ? body : JSON.stringify(body),
          {status},
        ),
      );
    }) as typeof fetch;
    return {calls, client: new HttpAiClient('http://127.0.0.1:18100', fetchFn)};
  }

  it('posts a request to /v1/act and reads an answer of the contract', async () => {
    const {calls, client} = fake(200, {
      protocol: PROTOCOL,
      moves: [{prompt: 'vote', option: '1'}],
      extra: 1,
    });
    const req = request();
    const answer = await client.act(req, new AbortController().signal);
    expect(answer).toEqual({protocol: 1, moves: [{prompt: 'vote', option: '1'}]});
    expect(calls).toEqual([
      {url: 'http://127.0.0.1:18100/v1/act', method: 'POST', body: JSON.stringify(req)},
    ]);
  });

  it('fails by kind, never with what was sent or answered', async () => {
    const signal = new AbortController().signal;
    const fails = async (status: number, body: unknown) => {
      try {
        await fake(status, body).client.act(request(), signal);
      } catch (err) {
        return err as AiError;
      }
      throw new Error('it answered');
    };
    expect((await fails(503, {error: 'busy'})).message).toBe('refused (busy)');
    expect((await fails(500, 'Internal error: the seer is seat 3')).message).toBe(
      'refused (HTTP 500)',
    );
    expect((await fails(200, {protocol: 1, moves: [{prompt: 'vote'}]})).message).toBe('invalid');
    expect((await fails(200, 'the seer is seat 3')).message).toBe('invalid (not JSON)');
    const down = new HttpAiClient('http://127.0.0.1:18100', (() =>
      Promise.reject(new TypeError('fetch failed: seat 3'))) as typeof fetch);
    await expect(down.act(request(), signal)).rejects.toThrow(/^unreachable \(TypeError\)$/);
    const gone = new AbortController();
    const slow = new HttpAiClient(
      'http://127.0.0.1:18100',
      ((_: URL, init: RequestInit) =>
        new Promise((_resolve, reject) =>
          init.signal!.addEventListener('abort', () => reject(new Error('aborted'))),
        )) as typeof fetch,
    );
    const late = slow.act(request(), gone.signal);
    gone.abort();
    await expect(late).rejects.toThrow(/^timeout$/);
  });

  it('reads the profiles, posts a game’s end to its own path, and reads /health', async () => {
    const profiles = fake(200, {protocol: 1, profiles: []});
    expect(await profiles.client.profiles()).toEqual([]);
    expect(profiles.calls[0]).toMatchObject({
      url: 'http://127.0.0.1:18100/v1/profiles',
      method: 'GET',
    });
    const end = fake(204, '');
    await end.client.end({
      protocol: 1,
      game: {id: '7-mabc', type: 'toy', rulesVersion: 1, mode: 'online', lang: 'zh'},
      outcome: null,
    });
    expect(end.calls[0]).toMatchObject({
      url: 'http://127.0.0.1:18100/v1/games/7-mabc/end',
      method: 'POST',
    });
    const health = fake(200, {protocol: 1, status: 'ok', version: '0.2.0', games: 2, llms: []});
    expect(await health.client.health()).toMatchObject({status: 'ok', games: 2});
  });
});
