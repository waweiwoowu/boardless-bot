import {ActRequest, PROTOCOL} from '@boardless/ai-protocol';
import {reject, type AutoplayFor, type GameDef} from '@boardless/engine';
import {toyGame} from '@boardless/engine/toy';
import {avalonGame, isEvil, type AvalonView} from '@boardless/game-avalon';
import {spyGame} from '@boardless/game-spy';
import {werewolfGame} from '@boardless/game-werewolf';
import {describe, expect, it} from 'vitest';
import {AiError, HttpAiClient} from '../src/ai/client.js';
import {tableCopy} from '../src/tables/copy.js';
import {AiStub, steady} from './helpers/ai-stub.js';
import {PEOPLE, world, type Person, type World, type WorldOptions} from './helpers/world.js';

/**
 * AI players (0.2.0's N6b, 04 §6–§9): a seat the AI service plays reads exactly what a person in that seat would, and
 * its moves are applied as a person's would be.
 */

const {ming, hua, wang, amy, ken, owner} = PEOPLE;

/** An online toy table: 小明 hosting at 4821, 阿華, and an AI seat (or these), started — or other people. */
async function aiTable(
  w: World = world({codes: ['4821']}),
  names = ['🤖 阿狼'],
  [host, guest]: [Person, Person] = [ming, hua],
) {
  await w.say(host, '/new toy');
  await w.tap(host, '設定');
  await w.tap(host, '線上');
  await w.tap(host, '返回');
  const table = w.tableOf(host)!;
  await w.say(guest, `/join ${table.code}`);
  for (const name of names) w.store.seats.addAi(table.id, name, 'toy.steady@1', w.scheduler.now());
  await w.say(host, '/go');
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

/** The round's count, on the board as an AI seat reads it ("投票中 1/3"). */
const votes = (w: World) =>
  /投票中 (\d)\/3/.exec(w.runner.boards(w.tableOf(hua)!.id, 'zh')[0]!.text)?.[1];
/** The log's lines about AI seats (the boot's profiles line aside). */
const aiLines = (w: World) =>
  w.logs.filter((l) => l.startsWith('[ai]') && !l.startsWith('[ai] profiles'));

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
    // The board, drawn for this seat: "（你）" on its own line.
    expect(request.rendered.board).toContain(`${ai} 號 🤖 阿狼（你）`);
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
    expect(votes(w)).toBe('1');
    // Typed, as a person would type it: the pick changes.
    expect(move({text: '2'})).toEqual({kind: 'ok'});
    // Logged as any seat's move: its event types, never its pick (S6).
    expect(w.logs.filter((l) => l.includes(`seat:${ai} ->`))).toHaveLength(2);
    expect(w.logs.join('\n')).not.toMatch(/choice/);
    await w.tap(ming, '1 號球');
    await w.tap(hua, '1 號球');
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

  it('plays its fallback as one, and a fake player as a fake: the game’s autoplay is told which (Werewolf: no boom)', async () => {
    const told: Array<AutoplayFor | undefined> = [];
    const inner = toyGame.module;
    const toy = {
      ...toyGame,
      module: {
        ...inner,
        autoplay: (state, seat, rng, playsFor) => {
          told.push(playsFor);
          return inner.autoplay!(state, seat, rng, playsFor);
        },
      },
    } as GameDef;
    const stub = new AiStub();
    stub.down = true;
    const {w, gameId, ai} = await served(stub, {games: [toy]});
    await w.advance(9_000);
    expect(votes(w)).toBe('1');
    expect(told.length).toBeGreaterThan(0);
    expect(new Set(told)).toEqual(new Set(['fallback']));
    // The dev tools' fake player: the runner's default.
    told.length = 0;
    w.runner.autoplay(gameId, ai, 0, w.scheduler.now());
    expect(told).toEqual(['fake']);
  });

  it('asks again after “nothing yet” only once what the seat sees changes, else falls back at respondBy', async () => {
    const stub = new AiStub();
    stub.answer = () => ({moves: []});
    const {w, gameId, ai} = await served(stub);
    await w.tap(ming, '1 號球');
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
      await w.tap(ming, '1 號球');
      await w.tap(hua, '2 號球');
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
        record: expect.stringMatching(/^📜 紀錄\n第 1 輪：1 勝出/),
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

describe('the log tells no AI seat’s role (04 §8)', () => {
  /** The toy game with some of its rules replaced. */
  const toyWith = (over: Partial<typeof toyGame.module>): GameDef =>
    ({...toyGame, module: {...toyGame.module, ...over}}) as GameDef;
  /** Every line that names the seat, as either part of the bot writes it. */
  const naming = (w: World, seat: number) =>
    w.logs.filter((l) => new RegExp(`seat[: ]${seat}\\b`).test(l));
  const secretFirstRound = toyWith({waitSecret: (state) => state.round === 1});

  it('names no AI seat while whom the game waits on is a secret; its totals come at the end', async () => {
    const stub = new AiStub();
    const {w, gameId, ai} = await served(stub, {games: [secretFirstRound]});
    await w.advance(9_000);
    expect(votes(w)).toBe('1');
    expect(naming(w, ai)).toEqual([]);
    // A person's move there is logged as before.
    await w.tap(ming, '1 號球');
    await w.tap(hua, '2 號球');
    expect(w.logs.filter((l) => /seat:\d+ -> Voted/.test(l))).toHaveLength(2);
    // The next round is public again.
    await w.advance(9_000);
    expect(naming(w, ai)).toHaveLength(3); // asked, answered, voted
    w.runner.abort(gameId, 'host_ended', w.scheduler.now());
    expect(aiLines(w).at(-1)).toBe(
      `[ai] 4821 g${gameId} AI seats: 2 asked, the slowest answer in 0 ms, 0 past the think time; ` +
        'fallback turns: 0; 0 told the news, 0 without an answer',
    );
  });

  it('logs a failure there at the end only, counted by reason', async () => {
    const stub = new AiStub();
    stub.down = true;
    const {w, gameId, ai} = await served(stub, {games: [secretFirstRound]});
    await w.advance(9_000);
    expect(votes(w)).toBe('1');
    expect(aiLines(w)).toEqual([]);
    expect(naming(w, ai)).toEqual([]);
    w.runner.abort(gameId, 'host_ended', w.scheduler.now());
    expect(aiLines(w)).toEqual([
      expect.stringMatching(/ AI seats: 1 asked, .*; fallback turns: 1 \(failed 1\); /),
    ]);
  });

  it('keeps an answer asked for in secret out of the log when it comes after the stage', async () => {
    const stub = new AiStub();
    stub.answer = () => 'hang';
    const {w, gameId, ai, step} = await served(stub, {games: [secretFirstRound]});
    const timeout = {type: 'timeout', round: 1};
    w.runner.dispatch(gameId, 'system', timeout, {now: w.scheduler.now(), step: step()});
    await w.settle();
    // The first round's request runs out in the second, which is public: only the second's is logged.
    await w.advance(30_000);
    expect(stub.requests.map((r) => r.step)).toEqual([expect.any(Number), step()]);
    expect(naming(w, ai)).toEqual([`[ai] 4821 g${gameId} seat ${ai} asked (step ${step()})`]);
  });

  it('says nothing more of a seat refused secretly at that step: asking it again would tell (S6)', async () => {
    let seat = 0;
    const {decide} = toyGame.module;
    const toy = toyWith({
      decide: (state, command, rng) =>
        typeof command.actor === 'object' && command.actor.seat === seat
          ? reject('no', {}, true)
          : decide(state, command, rng),
    });
    const stub = new AiStub();
    const {w, gameId, ai, step} = await served(stub, {games: [toy]});
    seat = ai;
    await w.advance(40_000);
    expect(stub.requests).toHaveLength(3);
    expect(naming(w, ai)).toEqual([
      `[ai] 4821 g${gameId} seat ${ai} asked (step ${step()})`,
      `[ai] 4821 g${gameId} seat ${ai} answered in 0 ms`,
    ]);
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

describe('news, table talk and an AI seat’s words (04 §7, §9, Q85)', () => {
  /** What was said, in the talk above someone's card: its lines, but for the first and the headings. */
  const talk = (w: World, who: Person): string[] => {
    const text = w.texts(who).find((t) => t.startsWith('💬'))!;
    return text.split('\n').filter((l) => l !== '' && !/^(💬|—)/.test(l));
  };

  /** Answers a decision with the first option, and news with these words. */
  const talker = (stub: AiStub, words: (r: ActRequest) => string | undefined) => {
    stub.answer = (r) =>
      r.prompts.length > 0 && r.news.every((n) => n.kind !== 'talk')
        ? {moves: [{prompt: 'vote', option: '1'}]}
        : {...(words(r) ? {say: words(r)} : {})};
  };

  it('tells a seat what is said at the table when it isn’t its turn, and relays what it says back', async () => {
    const stub = new AiStub();
    talker(stub, () => '我投了 1');
    const {w, gameId, ai} = await served(stub);
    await w.advance(9_000); // it voted: the round waits on it no more
    const huaSeat = w.store.seats.ofUser(w.tableOf(hua)!.id, hua.id)!.seat_no;
    await w.say(hua, '你投了什麼？');
    const told = stub.requests.at(-1)!;
    expect(told.news).toEqual([
      {kind: 'talk', from: huaSeat, channel: 'table', text: '你投了什麼？'},
    ]);
    // Unlogged: talk goes where a game's channels route it, so who was told would name a team.
    expect(aiLines(w).filter((l) => l.includes(`(step ${told.step})`))).toEqual([
      `[ai] 4821 g${gameId} seat ${ai} asked (step ${told.step})`,
    ]);
    // Its words wait for its think time, then go to the people like anyone's table talk.
    await w.advance(9_000);
    expect(talk(w, ming)).toEqual([`${huaSeat} 阿華：你投了什麼？`, `${ai} 阿狼：我投了 1`]);
    expect(talk(w, hua)).toEqual([`${huaSeat} 你：你投了什麼？`, `${ai} 阿狼：我投了 1`]);
    // Nothing anyone said is in the log (04 §8).
    expect(w.logs.join(' ')).not.toMatch(/投了/);
  });

  it('relays the words of a decision whatever was said before, on the channel the request named', async () => {
    const stub = new AiStub();
    stub.answer = () => ({moves: [{prompt: 'vote', option: '2'}], say: '我選 2，跟我一起'});
    const {w, ai} = await served(stub);
    await w.advance(9_000);
    expect(talk(w, hua)).toEqual([`${ai} 阿狼：我選 2，跟我一起`]);
    expect(votes(w)).toBe('1');
  });

  it('lets two AI seats alone fall silent: unprompted words need a person or the game since the last (Q85)', async () => {
    const stub = new AiStub();
    talker(stub, (r) => `${r.seat} 號在說話`);
    const {w, ais} = await served(stub, {}, ['🤖 阿狼', '🤖 小安']);
    await w.advance(9_000); // both voted; the round waits on 小明 and 阿華
    const lines = () => talk(w, hua).filter((t) => t.includes('號在說話'));
    await w.say(ming, '大家好');
    await w.advance(20_000);
    // Each answered 小明 once; each then heard the other, and said nothing more: no person spoke since.
    expect(
      lines()
        .map((t) => Number(/^(\d+) \S+：(\d+) 號在說話$/.exec(t)?.[2]))
        .sort(),
    ).toEqual([...ais].sort());
    expect(lines()).toHaveLength(2);
    const told = stub.requests.filter((r) => r.news.some((n) => n.kind === 'talk'));
    expect(told).toHaveLength(4);
    await w.advance(20_000);
    expect(stub.requests.filter((r) => r.news.some((n) => n.kind === 'talk'))).toHaveLength(4);
    expect(lines()).toHaveLength(2);
  });

  it('serves the seats a game waits on before news, across tables', async () => {
    const stub = new AiStub();
    let first = true;
    stub.answer = (r) => {
      if (r.profile !== 'toy.steady') return 'hang';
      if (first) {
        first = false;
        return {moves: [{prompt: 'vote', option: '1'}]};
      }
      return 'hang';
    };
    const w = world({codes: ['4821', '4822', '4823'], ai: stub, config: {aiMaxConcurrent: 1}});
    const one = await aiTable(w, ['🤖 阿狼'], [ming, hua]);
    await w.advance(10_000); // its vote is in
    const two = await aiTable(w, ['🤖 小安'], [wang, amy]); // its request takes the only place, until 30 s
    await w.say(ming, '大家好'); // news for the first table's seat, which waits
    const three = await aiTable(w, ['🤖 阿福'], [owner, ken]); // a decision, which waits after it
    const order = () =>
      stub.requests.map((r) => [
        r.game.id.split('-')[0],
        r.prompts.length > 0 && r.news.length === 0,
      ]);
    expect(order()).toEqual([
      [String(one.gameId), true],
      [String(two.gameId), true],
    ]);
    await w.advance(30_000);
    expect(order().slice(2)).toEqual([[String(three.gameId), true]]);
    await w.advance(30_000);
    // The news went last, once the place was free; by then the round had closed, and its result came with it.
    const news = stub.requests[3]!;
    expect(news.game.id.split('-')[0]).toBe(String(one.gameId));
    expect(news.news[0]).toEqual({
      kind: 'talk',
      from: expect.any(Number),
      channel: 'table',
      text: '大家好',
    });
  });
});

describe('whole games with AI seats, through the core (N6b)', () => {
  const games = [spyGame, werewolfGame, avalonGame, toyGame] as GameDef[];

  /** 小明 alone with AI players at an online table of this game, started; then played until it ends. */
  async function play(
    command: string,
    profile: string,
    names: string[],
    settings: Record<string, unknown> = {},
    answer = steady,
  ) {
    const stub = new AiStub();
    stub.answer = answer;
    const w = world({codes: ['4821'], games, ai: stub});
    await w.say(ming, command);
    await w.tap(ming, '設定');
    await w.tap(ming, '線上');
    await w.tap(ming, '返回');
    const table = w.tableOf(ming)!;
    for (const name of names)
      w.store.seats.addAi(table.id, `🤖 ${name}`, profile, w.scheduler.now());
    const lobby = JSON.parse(w.store.tables.get(table.id)!.settings_json) as object;
    w.store.tables.setSettings(
      table.id,
      JSON.stringify({...lobby, ...settings}),
      w.scheduler.now(),
    );
    await w.say(ming, '/go');
    const gameId = w.runner.gameOf(table.id)!;
    // 小明 never moves: the timers give their defaults. The AI seats answer as they're asked.
    for (let i = 0; i < 400 && w.store.games.get(gameId)!.status === 'playing'; i++) {
      await w.advance(10_000);
    }
    return {w, stub, gameId};
  }

  it('plays an online 誰是臥底: the AI seats describe in words, vote, and the service hears how it ended', async () => {
    const {w, stub, gameId} = await play('/new 誰是臥底', 'spy.steady@1', [
      '阿狼',
      '小安',
      '阿福',
      '小美',
      '阿傑',
    ]);
    expect(w.store.games.get(gameId)!.status).toBe('finished');
    // What they said stood on 小明's card, which is gone with the game.
    const cards = w.transport.calls.filter((c) => c.chatId === ming.id && c.method === 'edit');
    expect(cards.some((c) => c.message!.text.includes('這個很常見'))).toBe(true);
    expect(stub.ends).toEqual([
      expect.objectContaining({
        outcome: expect.objectContaining({reason: expect.any(String)}),
        record: expect.any(String),
      }),
    ]);
    // The AI seats played their own turns: nothing fell back, and nothing they wrote is in the log.
    expect(aiLines(w).filter((l) => l.includes('its fallback plays'))).toEqual([]);
    expect(aiLines(w).at(-1)).toContain('; fallback turns: 0; ');
    expect(w.logs.join(' ')).not.toMatch(/這個很常見/);
    // Each player row keeps its profile, for its results (Q71).
    const players = w.store.games.players(gameId);
    expect(players.filter((p) => p.kind === 'ai').map((p) => p.ai_profile)).toEqual(
      Array(5).fill('spy.steady@1'),
    );
    expect(players.find((p) => p.user_id === ming.id)!.ai_profile).toBeNull();
  });

  const EIGHT = ['阿狼', '小安', '阿福', '小美', '阿傑', '小英', '阿德', '小芳'];

  it('plays an online 狼人殺 with one person and eight AI seats to its end', async () => {
    const {w, stub, gameId} = await play('/new 狼人殺', 'werewolf.steady@1', EIGHT);
    expect(w.store.games.get(gameId)!.status).toBe('finished');
    expect(stub.ends).toHaveLength(1);
    expect(stub.ends[0]!.outcome!.results).toHaveLength(9);
    // Asked at night like everyone: the same prompt for every role.
    expect(stub.requests.some((r) => r.prompts.some((p) => p.key === 'night'))).toBe(true);
    // The log names events and timings only.
    for (const line of aiLines(w)) {
      expect(line).toMatch(
        /^\[ai\] 4821 g\d+ (seat \d+ (asked|answered in|no answer|refused|made no move|the AI service)|AI seats: )/,
      );
    }
  });

  it.each([false, true])(
    'names no AI seat between nightfall and dawn in 狼人殺’s log (夜晚大家都點: %s)',
    async (decoys) => {
      const {w, stub, gameId} = await play('/new 狼人殺', 'werewolf.steady@1', EIGHT, {decoys});
      expect(w.store.games.get(gameId)!.status).toBe('finished');
      const table = w.store.games.get(gameId)!.table_id;
      const ais = new Set(
        w.store.seats
          .list(table)
          .filter((s) => s.kind === 'ai')
          .map((s) => s.seat_no),
      );
      let night = false;
      const named = {night: [] as string[], day: 0};
      for (const line of w.logs) {
        if (/ started: werewolf| system -> (ElectionBegan|DawnBroke)| over: /.test(line)) {
          night = line.includes(' started: ');
        }
        const seat = Number(/ seat[: ](\d+) /.exec(line)?.[1]);
        if (ais.has(seat)) {
          if (night) named.night.push(line);
          else named.day += 1;
        }
        if (/NightFell/.test(line)) night = true;
      }
      expect(named.night).toEqual([]);
      expect(named.day).toBeGreaterThan(0);
      // They did act there: asked, the decoys too.
      const asked = new Set(
        stub.requests.filter((r) => r.prompts.some((p) => p.key === 'night')).map((r) => r.seat),
      );
      expect(asked.size).toBeGreaterThan(decoys ? 7 : 2);
    },
  );

  it('names no AI seat in 阿瓦隆’s log once the assassination waits on one: it is the Assassin', async () => {
    // Good's three quests: every team is approved, every card a Success; then the Assassin names someone.
    const {w, stub, gameId} = await play(
      '/new 阿瓦隆',
      'avalon.steady@1',
      EIGHT.slice(0, 6),
      {},
      (r) => {
        const [prompt] = r.prompts;
        if (prompt?.key !== 'team') return steady(r);
        const view = r.view as unknown as AvalonView;
        const team = Array.from({length: view.sizes[view.round - 1]!}, (_, i) => String(i + 1));
        return {moves: [...team, 'ok'].map((option) => ({prompt: 'team', option}))};
      },
    );
    expect(w.store.games.get(gameId)!.status).toBe('finished');
    const calls = stub.requests.filter((r) => r.prompts.some((p) => p.key === 'assassin'));
    expect(calls.map((r) => isEvil((r.view as unknown as AvalonView).myRole!))).toEqual([true]);
    const from = w.logs.findIndex((l) => l.includes('AssassinationStarted'));
    expect(from).toBeGreaterThan(0);
    const assassin = calls[0]!.seat;
    const naming = (l: string) => new RegExp(`seat[: ]${assassin}\\b`).test(l);
    expect(w.logs.slice(from + 1).filter(naming)).toEqual([]);
    expect(w.logs.slice(0, from).filter(naming).length).toBeGreaterThan(0);
  });
});
