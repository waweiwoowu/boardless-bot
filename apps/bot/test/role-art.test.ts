import {existsSync, readdirSync, readFileSync} from 'node:fs';
import {join} from 'node:path';
import type {GameDef} from '@boardless/engine';
import {describe, expect, it} from 'vitest';
import {gamesFor} from '../src/app/core.js';
import {findWorkspaceRoot} from '../src/env.js';

const ROOT = findWorkspaceRoot()!;
const ART = join(ROOT, 'art');
const offered = gamesFor({appEnv: 'prod'});
/** The games with role art: 誰是臥底 has none — a picture of 平民 or 臥底 would tell a player their side (07 §1). */
const games = offered.filter((g) => g.art);

/** Every folder under art/ that holds a `.gitkeep`: what git keeps of it (the pictures are ignored). */
function keptFolders(dir: string, rel = ''): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir, {withFileTypes: true})) {
    if (!entry.isDirectory()) continue;
    const path = rel ? `${rel}/${entry.name}` : entry.name;
    if (existsSync(join(dir, entry.name, '.gitkeep'))) out.push(path);
    out.push(...keptFolders(join(dir, entry.name), path));
  }
  return out;
}

describe('role art: the ids (20261012_role-images 06)', () => {
  it('every game the bot offers names its role art: its roles, reserved roles and extras', () => {
    expect(offered.map((g) => [g.module.id, Boolean(g.art)])).toEqual([
      ['avalon', true],
      ['werewolf', true],
      ['spy', false],
    ]);
    // Without role art, no picture either: 🖼 never shows on its role card.
    const spy = offered.find((g) => g.module.id === 'spy');
    expect(spy?.assets).toBeUndefined();
    expect(spy?.ui.roleImage).toBeUndefined();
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

describe('role art: the folders in git (04 §1)', () => {
  it('has a folder with a .gitkeep for every id the code knows, and none for anything else', () => {
    const expected = games.flatMap((g) => {
      const art = g.art!;
      return [
        ...[...art.roles, ...art.reserved.map((r) => r.id)].map(
          (id) => `${g.module.id}/roles/${id}`,
        ),
        ...art.extras.map((e) => `${g.module.id}/extras/${e.id}`),
      ];
    });
    expect(keptFolders(ART).sort()).toEqual(expected.sort());
  });

  it('keeps its README and credits beside them', () => {
    expect(existsSync(join(ART, 'README.md'))).toBe(true);
    expect(existsSync(join(ART, 'CREDITS.md'))).toBe(true);
  });
});

describe('role art: the doc (docs/role-art.md)', () => {
  it('names every folder the code knows, so the doc can’t fall behind it', () => {
    const doc = readFileSync(join(ROOT, 'docs', 'role-art.md'), 'utf8');
    for (const g of games) {
      const art = g.art!;
      for (const id of [...art.roles, ...art.reserved.map((r) => r.id)]) {
        expect(doc, `${g.module.id} ${id}`).toContain(`| \`${id}\` |`);
      }
      for (const e of art.extras) expect(doc).toContain(`| \`${g.module.id}/extras/${e.id}\` |`);
    }
  });
});
