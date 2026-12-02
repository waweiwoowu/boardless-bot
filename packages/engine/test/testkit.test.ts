import {describe, expect, it} from 'vitest';
import {z} from 'zod';
import type {GameModule, Viewer} from '../src/contract.js';
import {
  assertHidden,
  assertPlainJson,
  assertStrictEvolve,
  deepEqual,
  playRandom,
  replay,
} from '../src/testkit/index.js';

type Counter = {n: number};

/** A game where nobody ever has anything to do: the kit must call it stuck, not loop. */
const idle: GameModule<Counter, never, {type: 'Tick'}, Record<string, never>, Counter> = {
  id: 'idle',
  rulesVersion: 1,
  players: {min: 1, max: 4},
  aliases: [],
  settings: {schema: z.object({}), defaults: () => ({}), validate: () => [], fields: []},
  initial: () => ({n: 0}),
  setup: () => [{type: 'Tick'}],
  decide: () => [],
  evolve: (s, e) => {
    if (e.type !== 'Tick') throw new Error(`unknown event: ${e.type as string}`);
    return {n: s.n + 1};
  },
  phase: () => 'idle',
  view: (s) => s,
  prompts: () => [],
  outcome: () => undefined,
};

describe('playRandom', () => {
  it('calls a game stuck when no seat can act and no deadline is open', () => {
    expect(() => playRandom(idle, {players: 2, seed: 'x'})).toThrow(/stuck after 0 commands/);
  });

  it('refuses settings the game says it cannot start with', () => {
    const picky = {...idle, settings: {...idle.settings, validate: () => [{code: 'nope'}]}};
    expect(() => playRandom(picky, {players: 2, seed: 'x'})).toThrow(/invalid settings/);
  });

  it('refuses an event or a state that is not plain JSON', () => {
    const dated = {...idle, setup: () => [{type: 'Tick', at: new Date()} as never]};
    expect(() => playRandom(dated, {players: 2, seed: 'x'})).toThrow(
      /is a Date, not a plain object/,
    );
  });

  it('refuses a view that is not plain JSON, naming its viewer (it crosses the wire to the AI service)', () => {
    const setView = {...idle, view: (s: Counter) => ({n: s.n, seen: new Set([1])}) as never};
    expect(() => playRandom(setView, {players: 2, seed: 'x'})).toThrow(
      /the public view after event 1: \$\.seen is a Set, not a plain object/,
    );
    const mine = {
      ...idle,
      view: (s: Counter, viewer: unknown) =>
        ({n: s.n, ...(typeof viewer === 'object' ? {mine: undefined} : {})}) as never,
    };
    expect(() => playRandom(mine, {players: 2, seed: 'x'})).toThrow(
      /the seat 1 view after event 1: \$\.mine is undefined, which JSON can't hold/,
    );
  });

  it('hands a game’s content to its setup, as the bot does from its content source (P6)', () => {
    let seen: unknown = 'none';
    const wordy = {
      ...idle,
      content: 'wordPair',
      setup: (input: {content?: unknown}) => {
        seen = input.content;
        return [{type: 'Tick' as const}];
      },
    };
    expect(() =>
      playRandom(wordy, {players: 2, seed: 'x', content: {a: '牛奶', b: '豆漿'}}),
    ).toThrow(/stuck/);
    expect(seen).toEqual({a: '牛奶', b: '豆漿'});
  });

  it('refuses a game whose evolve folds an event type it does not know (the review before P6, F3)', () => {
    const lax = {...idle, evolve: (s: Counter) => ({n: s.n + 1})};
    expect(() => playRandom(lax, {players: 2, seed: 'x'})).toThrow(
      /idle: evolve folded an unknown event type/,
    );
    expect(() => assertStrictEvolve(idle)).not.toThrow();
  });
});

describe('playRandom and a game’s scrub (D10)', () => {
  type Hidden = {left: number; secrets: number; done: boolean};
  type Played = {type: 'Played'; secret: number | null} | {type: 'Done'};
  /** Each seat hides a number; once all are in, the numbers are erased and only their count stays. */
  const hide: GameModule<Hidden, {n: number}, Played, Record<string, never>, {done: boolean}> = {
    ...(idle as unknown as GameModule<
      Hidden,
      {n: number},
      Played,
      Record<string, never>,
      {done: boolean}
    >),
    initial: () => ({left: 0, secrets: 0, done: false}),
    setup: () => [],
    decide: (s) =>
      s.secrets + 1 >= 3
        ? [{type: 'Played', secret: 7}, {type: 'Done'}]
        : [{type: 'Played', secret: 7}],
    evolve: (s, e) => {
      if (e.type === 'Played') return {...s, secrets: s.secrets + 1};
      if (e.type === 'Done') return {...s, done: true};
      throw new Error(`unknown event: ${(e as {type: string}).type}`);
    },
    view: (s) => ({done: s.done}),
    prompts: (s) => (s.done ? [] : [{key: 'x', ns: 'x', options: [{arg: 'a', action: {n: 1}}]}]),
    outcome: (s) => (s.done ? {winners: [], reason: 'done', results: []} : undefined),
    scrub: (appended, history) =>
      appended.some((e) => e.type === 'Done')
        ? history().flatMap(({seq, event}) =>
            event.type === 'Played' ? [{seq, event: {...event, secret: null}}] : [],
          )
        : [],
  };

  it('hands every decided command and its answer to onCommand, as the runner would log it', () => {
    const seen: Array<{actor: unknown; types: string[]}> = [];
    playRandom(hide, {
      players: 1,
      seed: 'x',
      onCommand: (_state, command, result) => {
        seen.push({
          actor: command.actor,
          types: Array.isArray(result) ? result.map((e) => e.type) : [],
        });
      },
    });
    expect(seen).toEqual([
      {actor: {seat: 1}, types: ['Played']},
      {actor: {seat: 1}, types: ['Played']},
      {actor: {seat: 1}, types: ['Played', 'Done']},
    ]);
  });

  it('returns the log as the store keeps it, erased, and it still replays', () => {
    const result = playRandom(hide, {players: 1, seed: 'x'});
    expect(result.events).toEqual([
      {type: 'Played', secret: null},
      {type: 'Played', secret: null},
      {type: 'Played', secret: null},
      {type: 'Done'},
    ]);
    expect(deepEqual(replay(hide, result.events), result.state)).toBe(true);
  });
});

describe('assertPlainJson', () => {
  it('accepts plain data', () => {
    expect(() => assertPlainJson({a: [1, 'x', null, true, {b: -0.5}]})).not.toThrow();
  });

  it('names the first value JSON cannot hold, with its path', () => {
    expect(() => assertPlainJson({a: {b: undefined}})).toThrow(/\$\.a\.b is undefined/);
    expect(() => assertPlainJson({a: [1, Number.NaN]})).toThrow(/\$\.a\[1\] is NaN/);
    expect(() => assertPlainJson({m: new Map()})).toThrow(/\$\.m is a Map/);
    expect(() => assertPlainJson({f: () => 1})).toThrow(/\$\.f is function/);
  });
});

describe('deepEqual', () => {
  it('compares structure, not identity or key order', () => {
    expect(deepEqual({a: [1, {b: 2}], c: null}, {c: null, a: [1, {b: 2}]})).toBe(true);
    expect(deepEqual({a: 1}, {a: 1, b: undefined})).toBe(false);
    expect(deepEqual([1, 2], [2, 1])).toBe(false);
    expect(deepEqual([], {})).toBe(false);
  });
});

describe('assertHidden', () => {
  const secretive: GameModule<
    {secret: number},
    never,
    {type: 'X'},
    Record<string, never>,
    unknown
  > = {
    ...(idle as unknown as GameModule<
      {secret: number},
      never,
      {type: 'X'},
      Record<string, never>,
      unknown
    >),
    view: (s, viewer) => (viewer === 'public' ? {} : {secret: s.secret}),
  };

  it('passes when the viewers see the same, and names the one who can tell', () => {
    expect(() => assertHidden(secretive, {secret: 1}, {secret: 2}, ['public'])).not.toThrow();
    expect(() => assertHidden(secretive, {secret: 1}, {secret: 2}, ['public', {seat: 2}])).toThrow(
      /seat 2 can tell the two states apart/,
    );
  });

  it('compares what else a seat is sent, for the seats only', () => {
    const hidden = {...secretive, view: () => ({})};
    const leaky = (s: unknown) => (s as {secret: number}).secret;
    const check = (viewers: Viewer[], see?: (s: unknown) => unknown) => () =>
      assertHidden(hidden, {secret: 1}, {secret: 2}, viewers, see);
    expect(check([{seat: 2}])).not.toThrow();
    expect(check([{seat: 2}], () => 'the same')).not.toThrow();
    expect(check(['public'], leaky)).not.toThrow();
    expect(check([{seat: 2}], leaky)).toThrow(/seat 2 is sent different things: 1 vs 2/);
  });
});
