import fc from 'fast-check';
import {describe, expect, it} from 'vitest';
import {pinRoles} from '../src/dev.js';
import {createRng} from '../src/rng.js';

describe('pinned roles (the owner’s 🎭, dev only — 16)', () => {
  const deal = ['wolf', 'seer', 'villager', 'witch', 'wolf', 'villager'] as const;

  it('swaps the pinned role into the seat, from the first other seat that drew it', () => {
    expect(pinRoles(deal, [{seat: 1, role: 'witch'}])).toEqual([
      'witch',
      'seer',
      'villager',
      'wolf',
      'wolf',
      'villager',
    ]);
    // A role drawn twice: the first other copy moves; a seat that already holds it keeps its deal.
    expect(pinRoles(deal, [{seat: 2, role: 'wolf'}])).toEqual([
      'seer',
      'wolf',
      'villager',
      'witch',
      'wolf',
      'villager',
    ]);
    expect(pinRoles(deal, [{seat: 4, role: 'witch'}])).toEqual([...deal]);
  });

  it('leaves the deal alone for a role it has no copy of, or a seat outside it', () => {
    expect(pinRoles(deal, [{seat: 1, role: 'guard'}])).toEqual([...deal]);
    expect(pinRoles(deal, [{seat: 0, role: 'witch'}])).toEqual([...deal]);
    expect(pinRoles(deal, [{seat: 7, role: 'witch'}])).toEqual([...deal]);
    expect(pinRoles(deal)).toEqual([...deal]);
  });

  it('keeps an earlier pin when a later one asks for the same, last copy', () => {
    expect(
      pinRoles(deal, [
        {seat: 1, role: 'witch'},
        {seat: 3, role: 'witch'},
      ]),
    ).toEqual(['witch', 'seer', 'villager', 'wolf', 'wolf', 'villager']);
    // Two copies: each pinned seat gets one.
    expect(
      pinRoles(deal, [
        {seat: 2, role: 'villager'},
        {seat: 4, role: 'villager'},
      ]),
    ).toEqual(['wolf', 'villager', 'seer', 'villager', 'wolf', 'witch']);
  });

  it('always deals the same roles, the pinned ones where they were asked for', () => {
    const roles = ['merlin', 'percival', 'servant', 'servant', 'assassin', 'morgana', 'minion'];
    fc.assert(
      fc.property(
        fc.string(),
        fc.integer({min: 1, max: roles.length}),
        fc.constantFrom(...roles),
        (seed, seat, role) => {
          const shuffled = createRng(seed).shuffle(roles);
          const pinned = pinRoles(shuffled, [{seat, role}]);
          expect([...pinned].sort()).toEqual([...roles].sort());
          expect(pinned[seat - 1]).toBe(role);
          // Two seats at most changed hands.
          expect(pinned.filter((r, i) => r !== shuffled[i]).length).toBeLessThanOrEqual(2);
        },
      ),
    );
  });
});
