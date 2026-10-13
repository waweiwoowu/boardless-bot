import type {GameDef} from '@boardless/engine';
import {describe, expect, it} from 'vitest';
import {gamesFor} from '../src/core.js';

const games = gamesFor({appEnv: 'prod'});

describe('role art: the ids (20261012_role-images 06)', () => {
  it('every game the bot offers names its role art: its roles, reserved roles and extras', () => {
    expect(games.map((g) => [g.module.id, Boolean(g.art)])).toEqual([
      ['avalon', true],
      ['werewolf', true],
    ]);
  });

  it.each(games.map((g) => [g.module.id, g] as const))(
    '%s: ids are lowerCamelCase and unique — without regard to case, the roles and the reserved ones together',
    (_, def: GameDef) => {
      const art = def.art!;
      const roles = [...art.roles, ...art.reserved.map((r) => r.id)];
      const extras = art.extras.map((e) => e.id);
      for (const id of [...roles, ...extras]) expect(id).toMatch(/^[a-z][a-zA-Z0-9]*$/);
      expect(new Set(roles.map((id) => id.toLowerCase())).size).toBe(roles.length);
      expect(new Set(extras.map((id) => id.toLowerCase())).size).toBe(extras.length);
      // Every reserved role and extra is named in both languages.
      for (const n of [...art.reserved, ...art.extras]) {
        expect(n.zh, n.id).not.toBe('');
        expect(n.en, n.id).not.toBe('');
      }
    },
  );

  it('reserves the 28 roles of the friend’s page and names the 5 extras', () => {
    const count = (pick: (def: GameDef) => readonly unknown[]) =>
      games.reduce((n, g) => n + pick(g).length, 0);
    expect(count((g) => g.art!.roles)).toBe(18);
    expect(count((g) => g.art!.reserved)).toBe(28);
    expect(count((g) => g.art!.extras)).toBe(5);
  });
});
