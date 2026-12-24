import {ActResponse, Health, PROTOCOL, Profiles, type GameEnd} from '@boardless/ai-protocol';
import {describe, expect, it} from 'vitest';
import type {AiPlayer, Decision, PlayerContext} from '../src/core/player.js';
import {Memories, MEMORY_TTL_MS} from '../src/core/memory.js';
import {ServiceError} from '../src/service.js';
import {profile, serviceWith, stubProvider, toyRequest} from './helpers.js';

// The service behind its HTTP server (04 §5–§9): the contract both ways, the note in dev only, one seat's memory for
// that seat alone, the same answer for the same id, the log without a word of what was seen or played.

const vote: AiPlayer = {act: () => ({moves: [{prompt: 'vote', option: '1'}]})};

const codeOf = async (p: Promise<unknown>) =>
  p.then(
    () => 'answered',
    (err: unknown) => (err instanceof ServiceError ? err.code : 'other'),
  );

const end = (game: string): GameEnd => ({
  protocol: PROTOCOL,
  game: {id: game, type: 'toy', rulesVersion: 1, mode: 'online', lang: 'zh'},
  outcome: null,
});

describe('AiService: an answer', () => {
  it('is the player’s, of the contract, with the protocol filled in', async () => {
    const {service, lines} = serviceWith(vote);
    const answer = await service.act(toyRequest());
    expect(ActResponse.parse(answer)).toEqual(answer);
    expect(answer).toEqual({protocol: PROTOCOL, moves: [{prompt: 'vote', option: '1'}]});
    expect(lines).toEqual([
      expect.stringMatching(/^\[act\] g1:2:1:1 toy\.scripted: answered in \d+ ms$/),
    ]);
  });

  it('refuses a profile it doesn’t offer, and one for another game', async () => {
    const {service} = serviceWith(vote, {
      entries: [
        {profile: profile('toy.scripted'), player: vote},
        {profile: profile('spy.scripted'), player: vote},
        {profile: profile('toy.later', ['dev']), player: vote},
      ],
      appEnv: 'staging',
    });
    expect(await codeOf(service.act(toyRequest()))).toBe('answered');
    expect(await codeOf(service.act({...toyRequest(), profile: 'toy.nobody'}))).toBe(
      'unknown_profile',
    );
    expect(await codeOf(service.act({...toyRequest(), profile: 'toy.later'}))).toBe(
      'unknown_profile',
    );
    expect(await codeOf(service.act({...toyRequest(), profile: 'spy.scripted'}))).toBe('invalid');
  });

  it('carries the note in dev only, and never logs it, a say or a move (Q73, 04 §8)', async () => {
    const player: AiPlayer = {
      act: () => ({
        moves: [{prompt: 'vote', option: '2'}],
        say: 'I think seat 3',
        note: 'seat 3 lied',
      }),
    };
    for (const appEnv of ['dev', 'staging', 'prod'] as const) {
      const {service, lines} = serviceWith(player, {appEnv});
      const answer = await service.act(toyRequest());
      expect(answer.say).toBe('I think seat 3');
      expect(answer.note).toBe(appEnv === 'dev' ? 'seat 3 lied' : undefined);
      const text = lines.join('\n');
      for (const word of ['seat 3', 'lied', '"2"', 'vote']) expect(text).not.toContain(word);
    }
  });

  it('fails an answer that isn’t of the contract, saying nothing of it', async () => {
    const player: AiPlayer = {
      act: () => ({moves: [{prompt: 'vote', option: '1', text: 'both'} as never]}),
    };
    const {service, lines} = serviceWith(player);
    expect(await codeOf(service.act(toyRequest()))).toBe('failed');
    expect(lines).toEqual([expect.stringMatching(/the player's answer is not of the contract/)]);
    expect(lines.join('\n')).not.toContain('both');
  });

  it('fails a player that throws, logging the error’s name, never its message', async () => {
    const player: AiPlayer = {
      act: () => {
        throw new TypeError('the LLM said: seat 4 is the seer');
      },
    };
    const {service, lines} = serviceWith(player);
    expect(await codeOf(service.act(toyRequest()))).toBe('failed');
    expect(lines).toEqual([expect.stringMatching(/: failed \(TypeError\) after \d+ ms$/)]);
  });

  it('logs the tokens a decision cost, in dev', async () => {
    const player: AiPlayer = {
      act: () => ({moves: [], usage: {input: 900, output: 40, cached: 512, reasoning: 12}}),
    };
    const {service, lines} = serviceWith(player);
    await service.act(toyRequest());
    expect(lines[0]).toMatch(/answered in \d+ ms, 900\+40 tokens, 512 cached, 12 thinking$/);
  });
});

describe('AiService: its log outside dev names no seat (04 §8)', () => {
  /** Seat 2 asks the LLM (狼人殺's witch at night), seat 3 fails, seat 4 answers by code. */
  const roles: AiPlayer = {
    act: (request) => {
      if (request.seat === 3) throw new TypeError('seat 3 is the seer');
      return request.seat === 2
        ? {moves: [], usage: {input: 900 + request.step, output: 40}}
        : {moves: []};
    },
  };

  it('logs nothing of an answer or a failure while the game runs, and the game’s totals at its end', async () => {
    for (const appEnv of ['staging', 'prod'] as const) {
      let now = 1_000;
      const {service, lines} = serviceWith(roles, {appEnv, now: () => (now += 5)});
      for (const step of [1, 2]) {
        for (const seat of [2, 3, 4]) await codeOf(service.act(toyRequest({seat, step})));
      }
      expect(lines).toEqual([]);
      service.end(end('g1'));
      expect(lines).toEqual([
        expect.stringMatching(
          /^\[end\] g1 toy\.scripted: 4 answered \(2 by the LLM: median \d+ ms, p95 \d+ ms, max \d+ ms; 1803\+80 tokens, 902 in at most\), 2 failed \(TypeError 2\), 0 cancelled$/,
        ),
        '[end] g1: forgotten',
      ]);
      expect(lines.join('\n')).not.toMatch(/seat|seer|g1:\d/);
    }
  });

  it('counts apart an answer whose player went on without the LLM: its name, never what it said', async () => {
    const player: AiPlayer = {act: () => ({moves: [], missed: 'TimeoutError'})};
    const {service, lines} = serviceWith(player, {appEnv: 'prod'});
    for (const step of [1, 2]) await service.act(toyRequest({step}));
    service.end(end('g1'));
    expect(lines[0]).toBe(
      '[end] g1 toy.scripted: 2 answered, 2 played without the LLM (TimeoutError 2), 0 failed, 0 cancelled',
    );
    const dev = serviceWith(player);
    await dev.service.act(toyRequest());
    expect(dev.lines[0]).toMatch(/: answered in \d+ ms, without the LLM \(TimeoutError\)$/);
  });

  it('keeps one game’s totals from another’s, and drops those of a game it forgot', async () => {
    let now = 0;
    const {service, lines} = serviceWith(roles, {appEnv: 'prod', now: () => now});
    await service.act(toyRequest({seat: 4, game: 'g1'}));
    await service.act(toyRequest({seat: 4, game: 'g2'}));
    service.end(end('g2'));
    expect(lines).toEqual([
      '[end] g2 toy.scripted: 1 answered, 0 failed, 0 cancelled',
      '[end] g2: forgotten',
    ]);
    // g1 never ended here (the bot was down at its end): a day later it is forgotten, with its totals.
    now = MEMORY_TTL_MS + 1;
    await service.act(toyRequest({seat: 4, game: 'g3'}));
    lines.length = 0;
    service.end(end('g1'));
    expect(lines).toEqual([]);
  });

  it('counts a request cancelled by the game’s end in no later line', async () => {
    const player: AiPlayer = {
      act: (_r, ctx) =>
        new Promise<Decision>((_resolve, reject) => {
          ctx.signal.addEventListener('abort', () => reject(new Error('aborted')));
        }),
    };
    const {service, lines} = serviceWith(player, {appEnv: 'staging'});
    const pending = service.act(toyRequest());
    service.end(end('g1'));
    expect(await codeOf(pending)).toBe('failed');
    expect(lines).toEqual([
      '[end] g1 toy.scripted: 0 answered, 0 failed, 0 cancelled',
      '[end] g1: forgotten',
    ]);
  });
});

describe('AiService: one request at a time', () => {
  it('answers a request sent again with the same id once, the same answer', async () => {
    let calls = 0;
    const player: AiPlayer = {act: () => ({moves: [{prompt: 'vote', option: String(++calls)}]})};
    const {service} = serviceWith(player);
    const [a, b] = await Promise.all([service.act(toyRequest()), service.act(toyRequest())]);
    const c = await service.act(toyRequest());
    expect(calls).toBe(1);
    expect(b).toEqual(a);
    expect(c).toEqual(a);
    await service.act(toyRequest({attempt: 2}));
    expect(calls).toBe(2);
  });

  it('cancels a seat’s request when a newer one for that seat comes (the bot stopped waiting)', async () => {
    const signals: AbortSignal[] = [];
    const player: AiPlayer = {
      act: (_r, ctx) =>
        new Promise<Decision>((resolve, reject) => {
          signals.push(ctx.signal);
          if (signals.length > 1) resolve({moves: []});
          ctx.signal.addEventListener('abort', () => reject(new Error('aborted')));
        }),
    };
    const {service, lines} = serviceWith(player);
    const first = service.act(toyRequest({attempt: 1}));
    const other = service.act(toyRequest({seat: 3}));
    await service.act(toyRequest({attempt: 2}));
    expect(await codeOf(first)).toBe('failed');
    expect(await codeOf(other)).toBe('answered');
    expect(signals[0]!.aborted).toBe(true);
    expect(signals[1]!.aborted).toBe(false); // seat 3: another seat, untouched
    expect(lines).toContainEqual(expect.stringMatching(/g1:2:1:1 toy\.scripted: cancelled after/));
  });

  it('gives a player until respondBy, then cancels it', async () => {
    const player: AiPlayer = {
      act: (_r, ctx) =>
        new Promise<Decision>((_, reject) =>
          ctx.signal.addEventListener('abort', () => reject(new Error('aborted'))),
        ),
    };
    const {service, lines} = serviceWith(player, {maxWaitMs: 20});
    expect(await codeOf(service.act(toyRequest()))).toBe('failed');
    expect(lines[0]).toMatch(/cancelled after/);
  });

  it('cancels what runs for a game when it ends, and everything when it stops', async () => {
    const signals: AbortSignal[] = [];
    const hang: AiPlayer = {
      act: (_r, ctx) =>
        new Promise<Decision>((_, reject) => {
          signals.push(ctx.signal);
          ctx.signal.addEventListener('abort', () => reject(new Error('aborted')));
        }),
    };
    const {service} = serviceWith(hang);
    const a = service.act(toyRequest({game: 'g1'}));
    const b = service.act(toyRequest({game: 'g2'}));
    service.end(end('g1'));
    expect(await codeOf(a)).toBe('failed');
    expect(signals[1]!.aborted).toBe(false);
    service.stop();
    expect(await codeOf(b)).toBe('failed');
  });
});

describe('AiService: memory (04 §8)', () => {
  it('hands each seat its own memory, never another seat’s, even in one game', async () => {
    const seen: PlayerContext[] = [];
    const player: AiPlayer = {
      act: (request, ctx) => {
        seen.push(ctx);
        ctx.memory.data[`secret of seat ${request.seat}`] = true;
        return {moves: []};
      },
    };
    const {service} = serviceWith(player);
    await service.act(toyRequest({seat: 1}));
    await service.act(toyRequest({seat: 2}));
    await service.act(toyRequest({seat: 1, step: 2}));
    const [one, two, again] = seen.map((c) => c.memory);
    expect(again).toBe(one);
    expect(two).not.toBe(one);
    expect(Object.keys(two!.data)).toEqual(['secret of seat 2']);
    expect(Object.keys(one!.data)).toEqual(['secret of seat 1']);
    expect([one!.seat, two!.seat]).toEqual([1, 2]);
  });

  it('keeps what each request told the seat, and forgets the game at its end', async () => {
    let memory: PlayerContext['memory'] | undefined;
    const player: AiPlayer = {
      act: (_r, ctx) => {
        memory = ctx.memory;
        return {moves: []};
      },
    };
    const {service, lines} = serviceWith(player);
    const request = toyRequest();
    await service.act({...request, news: [{kind: 'announce', text: 'round 1'}]});
    await service.act({
      ...toyRequest({step: 2}),
      news: [{kind: 'talk', from: 1, channel: 'table', text: 'hi'}],
    });
    expect(memory!.news.map((n) => n.kind)).toEqual(['announce', 'talk']);
    expect(service.health().games).toBe(1);
    service.end(end('g1'));
    expect(service.health().games).toBe(0);
    expect(lines.at(-1)).toBe('[end] g1: forgotten');
  });

  it('forgets a game quiet for longer than a day', () => {
    let now = 0;
    const memories = new Memories(() => now, 1000);
    memories.of('g1', 1);
    now = 500;
    memories.of('g2', 1);
    now = 1200;
    expect(memories.sweep()).toBe(1);
    expect(memories.size).toBe(1);
    expect(memories.of('g2', 1).seat).toBe(1);
  });
});

describe('AiService: profiles and health', () => {
  it('lists the profiles offered here', () => {
    const {service} = serviceWith(vote, {
      appEnv: 'prod',
      entries: [
        {profile: profile('toy.scripted'), player: vote},
        {profile: profile('toy.trial', ['dev', 'staging']), player: vote},
      ],
    });
    const profiles = Profiles.parse(service.profiles());
    expect(profiles.profiles.map((p) => p.id)).toEqual(['toy.scripted']);
  });

  it('names its build, Node, environment and LLMs, and is degraded while no LLM answers', () => {
    const plain = serviceWith(vote, {appEnv: 'staging'}).service.health();
    expect(Health.parse(plain)).toEqual(plain);
    expect(plain).toEqual({
      protocol: PROTOCOL,
      status: 'ok',
      version: '0.2.0',
      revision: 'abc1234',
      node: process.versions.node,
      appEnv: 'staging',
      games: 0,
      llms: [],
    });
    const up = {ok: true, at: 1};
    const down = {ok: false, at: 1, error: 'ECONNREFUSED'};
    const health = (llm: ReturnType<typeof stubProvider>) =>
      serviceWith(vote, {llm}).service.health();
    expect(health(stubProvider(down, up))).toMatchObject({
      status: 'ok',
      provider: 'openai',
      llms: [
        {model: 'local-a', ok: false},
        {model: 'local-b', ok: true},
      ],
    });
    expect(health(stubProvider(down, down)).status).toBe('degraded');
    expect(health(stubProvider(undefined, false))).toMatchObject({
      status: 'degraded',
      llms: [{model: 'local-a', ok: false}],
    });
    expect(JSON.stringify(health(stubProvider(down, down)))).not.toContain('ECONNREFUSED');
  });
});
