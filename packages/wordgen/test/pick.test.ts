import {describe, expect, it} from 'vitest';
import {pickPair, type Draw} from '../src/index.js';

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
