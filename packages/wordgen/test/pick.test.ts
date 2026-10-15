import {describe, expect, it} from 'vitest';
import {pickPair, pickWidening, type Draw} from '../src/index.js';

/** A draw that always takes the first of what it is offered. */
const first: Draw = {int: () => 0};
/** A draw that takes the last. */
const last: Draw = {int: (n) => n - 1};

const pairs = [
  {id: 1, lastUsedAt: 300},
  {id: 2, lastUsedAt: null},
  {id: 3, lastUsedAt: 100},
  {id: 4, lastUsedAt: 100},
];

describe('which pair a game is dealt (07 §5.5)', () => {
  it('is one nobody at the table has seen lately', () => {
    const picked = pickPair(pairs, {table: new Set([1]), players: new Set([2])}, first);
    expect(picked).toEqual({pair: {id: 3, lastUsedAt: 100}, by: 'fresh'});
    expect(pickPair(pairs, {table: new Set([1]), players: new Set([2])}, last)?.pair.id).toBe(4);
  });

  it('when every one was seen by a player, one the table hasn’t played lately', () => {
    const picked = pickPair(pairs, {table: new Set([1, 3]), players: new Set([2, 4])}, first);
    expect(picked).toEqual({pair: {id: 2, lastUsedAt: null}, by: 'table'});
  });

  it('when the table has played them all, one of those dealt longest ago — never-dealt first', () => {
    const all = new Set([1, 2, 3, 4]);
    expect(pickPair(pairs, {table: all, players: new Set()}, last)).toEqual({
      pair: {id: 2, lastUsedAt: null},
      by: 'oldest',
    });
    const dealt = pairs.filter((p) => p.lastUsedAt !== null);
    expect(pickPair(dealt, {table: all, players: new Set()}, last)?.pair.id).toBe(4);
    expect(pickPair(dealt, {table: all, players: new Set()}, first)?.pair.id).toBe(3);
  });

  it('is nothing without candidates', () => {
    expect(pickPair([], {table: new Set(), players: new Set()}, first)).toBeUndefined();
  });
});

describe('widening when a setting has few pairs (Q49)', () => {
  // The table's category and difficulty (two pairs), its category (four), any (six).
  const narrow = [
    {id: 1, lastUsedAt: 200},
    {id: 2, lastUsedAt: 100},
  ];
  const category = [...narrow, {id: 3, lastUsedAt: null}, {id: 4, lastUsedAt: 50}];
  const any = [...category, {id: 5, lastUsedAt: null}, {id: 6, lastUsedAt: null}];
  const none = new Set<number>();

  it('deals from the narrowest list while it has a fresh pair — the same draw as pickPair', () => {
    for (const draw of [first, last]) {
      const avoid = {table: new Set([1]), players: none};
      expect(pickWidening([narrow, category, any], avoid, draw)).toEqual({
        ...pickPair(narrow, avoid, draw)!,
        widened: 0,
      });
    }
  });

  it('moves on to the category once the table has seen the setting’s pairs, instead of dealing them in turn', () => {
    const picked = pickWidening(
      [narrow, category, any],
      {table: new Set([1, 2]), players: none},
      first,
    );
    expect(picked).toMatchObject({pair: {id: 3}, by: 'fresh', widened: 1});
    // The category seen too: any pair.
    const wider = pickWidening(
      [narrow, category, any],
      {table: new Set([1, 2, 3, 4]), players: none},
      last,
    );
    expect(wider).toMatchObject({pair: {id: 6}, by: 'fresh', widened: 2});
  });

  it('widens for a player’s recent pairs too, before settling for one only the table hasn’t played', () => {
    const players = new Set([1, 2]);
    expect(pickWidening([narrow, category], {table: none, players}, first)).toMatchObject({
      pair: {id: 3},
      by: 'fresh',
      widened: 1,
    });
    const everyone = new Set([1, 2, 3, 4]);
    expect(
      pickWidening([narrow, category], {table: new Set([3, 4]), players: everyone}, first),
    ).toMatchObject({pair: {id: 1}, by: 'table', widened: 0});
  });

  it('with everything seen, the narrowest list’s oldest — and skips empty lists', () => {
    const all = new Set([1, 2, 3, 4, 5, 6]);
    expect(pickWidening([[], narrow, any], {table: all, players: none}, first)).toMatchObject({
      pair: {id: 2},
      by: 'oldest',
      widened: 1,
    });
    expect(pickWidening([[], []], {table: none, players: none}, first)).toBeUndefined();
  });
});
