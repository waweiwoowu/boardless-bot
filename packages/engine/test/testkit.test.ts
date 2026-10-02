import {describe, expect, it} from 'vitest';
import {z} from 'zod';
import type {GameModule} from '../src/contract.js';
import {assertHidden, assertPlainJson, deepEqual, playRandom} from '../src/testkit/index.js';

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
  evolve: (s) => ({n: s.n + 1}),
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
});
