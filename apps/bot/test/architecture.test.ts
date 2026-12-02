// The layering, as a test (0.2.0's 03 §10): prose rules erode, and with two contributors faster. It reads the sources
// and the manifests, with no dependency: each rule returns its violations, checked on the real tree (none) and on a
// planted one (each rule fires), so a rule that silently matches nothing fails too. The game packages and
// packages/ai-protocol are the bot's dependencies, so CI runs it when they change; apps/ai, when it arrives, gets a copy
// of rule 7 of its own (N7).
import {existsSync, readdirSync, readFileSync, statSync} from 'node:fs';
import {join, posix} from 'node:path';
import {fileURLToPath} from 'node:url';
import {describe, expect, it} from 'vitest';

const root = fileURLToPath(new URL('../../../', import.meta.url));

/** A tree of sources: a path relative to its folder (with `/`) → its text. */
type Tree = Map<string, string>;

function read(dir: string): Tree {
  const tree: Tree = new Map();
  const walk = (rel: string) => {
    for (const name of readdirSync(join(dir, rel))) {
      const path = rel ? `${rel}/${name}` : name;
      if (statSync(join(dir, path)).isDirectory()) walk(path);
      else if (name.endsWith('.ts')) tree.set(path, readFileSync(join(dir, path), 'utf8'));
    }
  };
  walk('');
  return tree;
}

const IMPORTS = [
  /^\s*(?:import|export)\b[^;]*?\bfrom\s*['"]([^'"]+)['"]/gm, // import … from, export … from (multi-line too)
  /^\s*import\s*['"]([^'"]+)['"]/gm, // import 'x' (side effects only)
  /\bimport\(\s*['"]([^'"]+)['"]\s*\)/g, // import('x')
];

/** The modules a source imports. */
export function importsOf(text: string): string[] {
  return IMPORTS.flatMap((re) => [...text.matchAll(re)].map((m) => m[1]!));
}

/** Where a relative import lands, relative to the tree's folder (`..` when it leaves it); a bare one as written. */
function target(file: string, spec: string): string {
  return spec.startsWith('.') ? posix.normalize(posix.join(posix.dirname(file), spec)) : spec;
}

const inside = (path: string, folder: string) => path.startsWith(`${folder}/`);
const relative = (spec: string) => spec.startsWith('.');

/** Rule 1: grammY only in telegram/ and index.ts. */
export function grammyOutsideTelegram(src: Tree): string[] {
  return [...src].flatMap(([file, text]) =>
    inside(file, 'telegram') || file === 'index.ts'
      ? []
      : importsOf(text)
          .filter((m) => m === 'grammy' || m.startsWith('@grammyjs/'))
          .map((m) => `${file} imports ${m}`),
  );
}

const SQL =
  /\.(?:prepare|exec)\(\s*[`'"]\s*(?:SELECT|INSERT|UPDATE|DELETE|CREATE|ALTER|DROP|PRAGMA|WITH|BEGIN)\b|\.pragma\(/i;

/** Rule 2: SQL only in store/ — no better-sqlite3 and no statement anywhere else. */
export function sqlOutsideStore(src: Tree): string[] {
  return [...src].flatMap(([file, text]) => {
    if (inside(file, 'store')) return [];
    const out = importsOf(text)
      .filter((m) => m === 'better-sqlite3')
      .map((m) => `${file} imports ${m}`);
    if (SQL.test(text)) out.push(`${file} runs SQL`);
    return out;
  });
}

/** Rule 3: store/ imports nothing of the bot outside store/. */
export function storeImportsTheBot(src: Tree): string[] {
  return [...src].flatMap(([file, text]) =>
    !inside(file, 'store')
      ? []
      : importsOf(text)
          .filter((m) => relative(m) && !inside(target(file, m), 'store'))
          .map((m) => `${file} imports ${m}`),
  );
}

/** Rule 4: copy/ imports copy/ and config.ts (its Lang type) only: no service, the store or the runtime. */
export function copyImportsAService(src: Tree): string[] {
  return [...src].flatMap(([file, text]) =>
    !inside(file, 'copy')
      ? []
      : importsOf(text)
          .filter((m) => relative(m))
          .filter((m) => !inside(target(file, m), 'copy') && target(file, m) !== 'config.js')
          .map((m) => `${file} imports ${m}`),
  );
}

/** What a package may import besides its own files (rules 5 and 6). */
export function importsBeyond(pkg: string, src: Tree, allowed: readonly string[]): string[] {
  return [...src].flatMap(([file, text]) =>
    importsOf(text)
      .filter((m) => (relative(m) ? target(file, m).startsWith('..') : !allowed.includes(m)))
      .map((m) => `${pkg}/src/${file} imports ${m}`),
  );
}

/** Rule 5: a game is the engine's rules over zod; node:url only names its assets/ folder (no I/O). */
const GAME_IMPORTS = ['@boardless/engine', 'zod', 'node:url'] as const;
/** Rule 6: the AI protocol is zod and the engine's types, so both sides can depend on it. */
const PROTOCOL_IMPORTS = ['zod', '@boardless/engine'] as const;

/** Rule 6's second half: the engine only as `import type` (or `export type`), never its code. */
export function protocolImportsEngineCode(src: Tree): string[] {
  return [...src].flatMap(([file, text]) =>
    [
      ...text.matchAll(
        /^\s*(?:import|export)\s+(?!type\b)[^;]*?\bfrom\s*['"]@boardless\/engine['"]/gm,
      ),
    ].map(() => `packages/ai-protocol/src/${file} imports @boardless/engine's code, not its types`),
  );
}

interface Manifest {
  name: string;
  dependencies?: Record<string, string>;
  devDependencies?: Record<string, string>;
}

/** Rule 7: the apps share packages only — no app depends on another (apps/ai on bot, apps/bot on ai). */
export function appsDependOnApps(apps: Manifest[]): string[] {
  const names = new Set(apps.map((a) => a.name));
  return apps.flatMap((app) =>
    Object.keys({...app.dependencies, ...app.devDependencies})
      .filter((d) => names.has(d))
      .map((d) => `${app.name} depends on ${d}`),
  );
}

const dirs = (parent: string) =>
  readdirSync(join(root, parent)).filter((d) => existsSync(join(root, parent, d, 'package.json')));
const manifest = (dir: string) =>
  JSON.parse(readFileSync(join(root, dir, 'package.json'), 'utf8')) as Manifest;

describe('the dependency rules (03 §10), on the tree', () => {
  const bot = read(join(root, 'apps/bot/src'));

  it('finds the sources it checks', () => {
    expect(bot.size).toBeGreaterThan(50);
    expect(importsOf(bot.get('app/core.ts')!)).toContain('../store/database.js');
  });
  it('1. grammY only in telegram/ and index.ts', () => {
    expect(grammyOutsideTelegram(bot)).toEqual([]);
  });
  it('2. SQL only in store/', () => {
    expect(sqlOutsideStore(bot)).toEqual([]);
  });
  it('3. store/ imports nothing of the bot outside it', () => {
    expect(storeImportsTheBot(bot)).toEqual([]);
  });
  it('4. copy/ imports no service, the store or the runtime', () => {
    expect(copyImportsAService(bot)).toEqual([]);
  });
  it('5. a game package imports @boardless/engine and zod only', () => {
    const games = dirs('packages').filter((d) => d.startsWith('game-'));
    expect(games.length).toBeGreaterThanOrEqual(3);
    for (const game of games) {
      const pkg = `packages/${game}`;
      expect(importsBeyond(pkg, read(join(root, pkg, 'src')), GAME_IMPORTS)).toEqual([]);
      expect(Object.keys(manifest(pkg).dependencies ?? {}).sort()).toEqual([
        '@boardless/engine',
        'zod',
      ]);
    }
  });
  it('6. packages/ai-protocol imports zod and the engine’s types only', () => {
    const src = read(join(root, 'packages/ai-protocol/src'));
    expect(importsOf(src.get('observe.ts')!)).toContain('@boardless/engine');
    expect(importsBeyond('packages/ai-protocol', src, PROTOCOL_IMPORTS)).toEqual([]);
    expect(protocolImportsEngineCode(src)).toEqual([]);
    expect(Object.keys(manifest('packages/ai-protocol').dependencies ?? {}).sort()).toEqual([
      '@boardless/engine',
      'zod',
    ]);
  });
  it('7. the apps share packages only: no app depends on another', () => {
    const apps = dirs('apps').map((d) => manifest(`apps/${d}`));
    expect(apps.map((a) => a.name)).toContain('bot');
    expect(appsDependOnApps(apps)).toEqual([]);
  });
});

describe('the dependency rules, on a planted tree (each one fires)', () => {
  const planted: Tree = new Map([
    ['index.ts', "import {Bot} from 'grammy';"],
    ['telegram/bot.ts', "import {autoRetry} from '@grammyjs/auto-retry';"],
    ['tables/service.ts', "import {Bot} from 'grammy';\nconst t = db.prepare(\n  'SELECT 1');"],
    ['ops/admin.ts', "import type Database from 'better-sqlite3';\nconst m = /x/.exec(s);"],
    ['store/users.ts', "import type {Lang} from '../config.js';\nimport {x} from './seats.js';"],
    ['copy/i18n.ts', "import type {Lang} from '../config.js';\nimport {typo} from './typo.js';"],
    [
      'copy/more.ts',
      "import {\n  TableService,\n} from '../tables/service.js';\nconst r = await import('../runtime/runner.js');",
    ],
  ]);

  it('reads every form of import', () => {
    expect(
      importsOf(
        "import a from 'a';\nimport {\n  b,\n} from 'b';\nexport {c} from 'c';\nimport 'd';\nawait import('e');",
      ).sort(),
    ).toEqual(['a', 'b', 'c', 'd', 'e']);
  });
  it('1–4', () => {
    expect(grammyOutsideTelegram(planted)).toEqual(['tables/service.ts imports grammy']);
    expect(sqlOutsideStore(planted)).toEqual([
      'tables/service.ts runs SQL',
      'ops/admin.ts imports better-sqlite3',
    ]);
    expect(storeImportsTheBot(planted)).toEqual(['store/users.ts imports ../config.js']);
    expect(copyImportsAService(planted)).toEqual([
      'copy/more.ts imports ../tables/service.js',
      'copy/more.ts imports ../runtime/runner.js',
    ]);
  });
  it('5–6', () => {
    const game: Tree = new Map([
      ['index.ts', "import {z} from 'zod';\nimport {readFileSync} from 'node:fs';"],
      ['rules.ts', "import {x} from './index.js';\nimport {y} from '../../engine/src/rng.js';"],
    ]);
    expect(importsBeyond('packages/game-x', game, GAME_IMPORTS)).toEqual([
      'packages/game-x/src/index.ts imports node:fs',
      'packages/game-x/src/rules.ts imports ../../engine/src/rng.js',
    ]);
    const protocol: Tree = new Map([
      ['index.ts', "import type {Mode} from '@boardless/engine';\nimport {z} from 'zod';"],
      ['act.ts', "import {createRegistry} from '@boardless/engine';"],
      [
        'kit.ts',
        "export {isOpen} from '@boardless/engine';\nexport type {Seat} from '@boardless/engine';",
      ],
      ['deep.ts', "import {deepEqual} from '@boardless/engine/testkit';"],
    ]);
    expect(importsBeyond('packages/ai-protocol', protocol, PROTOCOL_IMPORTS)).toEqual([
      'packages/ai-protocol/src/deep.ts imports @boardless/engine/testkit',
    ]);
    expect(protocolImportsEngineCode(protocol)).toEqual([
      "packages/ai-protocol/src/act.ts imports @boardless/engine's code, not its types",
      "packages/ai-protocol/src/kit.ts imports @boardless/engine's code, not its types",
    ]);
  });
  it('7', () => {
    expect(
      appsDependOnApps([
        {name: 'bot', dependencies: {'@boardless/engine': 'workspace:*'}},
        {name: 'ai', dependencies: {bot: 'workspace:*', '@boardless/ai-protocol': 'workspace:*'}},
      ]),
    ).toEqual(['ai depends on bot']);
  });
});
