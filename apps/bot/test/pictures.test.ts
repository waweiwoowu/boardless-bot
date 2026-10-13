import {describe, expect, it} from 'vitest';
import {pickPicture, type PictureDraw} from '../src/runtime/pictures.js';

/** Seats 1–5 dealt like a five-seat Avalon 基本版: Merlin, three servants (2, 3, 5), the Assassin. */
const DEALT: ReadonlyMap<number, string> = new Map([
  [1, 'roles/merlin'],
  [2, 'roles/servant'],
  [3, 'roles/servant'],
  [4, 'roles/assassin'],
  [5, 'roles/servant'],
]);
const SERVANTS = ['s1.png', 's2.png', 's3.png'];

const draw = (seat: number, over: Partial<PictureDraw> = {}) =>
  pickPicture({
    seed: 'seed-1',
    game: 'avalon',
    seat,
    dealt: DEALT,
    now: DEALT.get(seat)!,
    pool: SERVANTS,
    ...over,
  });

describe('a seat’s picture (20261012_role-images 05)', () => {
  it('is the same every time for the same seed and seat — a second 🖼, a restart', () => {
    expect(draw(2)).toBe(draw(2));
    expect(draw(2, {seed: 'seed-1'})).toBe(draw(2));
  });

  it('gives seats that share a role different pictures while the pool lasts (Q43)', () => {
    const three = [2, 3, 5].map((seat) => draw(seat));
    expect(new Set(three).size).toBe(3);
    expect([...three].sort()).toEqual(SERVANTS);
  });

  it('comes round again when more seats share a role than it has pictures', () => {
    const two = ['s1.png', 's2.png'];
    const drawn = [2, 3, 5].map((seat) => draw(seat, {pool: two}));
    expect(new Set(drawn).size).toBe(2);
    expect(drawn[2]).toBe(drawn[0]); // the third servant gets the first one's again
  });

  it('is undefined for an empty pool: the placeholder then', () => {
    expect(draw(1, {pool: []})).toBeUndefined();
  });

  it('changes with the seed: another game, another draw', () => {
    const firsts = new Set(Array.from({length: 20}, (_, i) => draw(2, {seed: `seed-${i}`})));
    expect(firsts.size).toBeGreaterThan(1);
  });

  it('never moves another seat’s picture when a seat’s role changes (05 §5)', () => {
    const before = [2, 3, 5].map((seat) => draw(seat));
    // Seat 3 becomes a minion mid-game (a future role that changes): the deal stays as it was.
    const minions = ['m1.png', 'm2.png', 'm3.png'];
    const changed = draw(3, {now: 'roles/minion', pool: minions});
    expect(minions).toContain(changed);
    expect(draw(3, {now: 'roles/minion', pool: minions})).toBe(changed); // drawn on its own, the same each time
    expect([draw(2), draw(5)]).toEqual([before[0], before[2]]);
  });
});
