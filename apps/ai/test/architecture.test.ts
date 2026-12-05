// The AI service's half of the dependency rules (0.2.0's 03 §10). The bot's architecture test checks rule 7 over
// every app's manifest, but CI runs it only when the bot or its dependencies change: this copy runs when apps/ai does.
// A rule returns its violations, checked on the real tree (none) and on a planted one (it fires).
import {readdirSync, readFileSync, statSync} from 'node:fs';
import {join, posix} from 'node:path';
import {fileURLToPath} from 'node:url';
import {describe, expect, it} from 'vitest';

const root = fileURLToPath(new URL('../../../', import.meta.url));
const src = fileURLToPath(new URL('../src/', import.meta.url));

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

/**
 * And what the service never imports: grammY or SQLite (it has no token and no database: 04 §11), nor a file of
 * another app.
 */
export function serviceImportsTheBot(tree: Map<string, string>): string[] {
  const out: string[] = [];
  for (const [file, text] of tree) {
    for (const [, spec] of text.matchAll(/(?:from|import)\s*\(?\s*['"]([^'"]+)['"]/g)) {
      const name = spec!;
      if (/^(grammy|@grammyjs\/|better-sqlite3)/.test(name)) out.push(`${file} imports ${name}`);
      else if (name.startsWith('.')) {
        const target = posix.normalize(posix.join(posix.dirname(file), name));
        if (target.startsWith('../')) out.push(`${file} imports ${name}, outside apps/ai`);
      }
    }
  }
  return out;
}

/** The entry points: they alone build an LLM's clients (the root's rule: so no test reaches a server). */
const ENTRY_POINTS = new Set(['src/index.ts', 'src/arena/cli.ts']);

/** A file that isn't an entry point and builds an LLM's clients: `buildLlm`, the OpenAI SDK, `FailoverLlm`. */
export function buildsClients(tree: Map<string, string>): string[] {
  return [...tree]
    .filter(([file]) => !ENTRY_POINTS.has(file))
    .filter(([, text]) =>
      /\bbuildLlm\s*\(|\bnew FailoverLlm\b|\bopenAiEndpoint\s*\(|from\s+['"]openai['"]/.test(text),
    )
    .map(([file]) => `${file} builds an LLM's clients`);
}

function sources(dir: string, base = ''): Map<string, string> {
  const out = new Map<string, string>();
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    const rel = base ? `${base}/${name}` : name;
    if (statSync(path).isDirectory()) for (const [k, v] of sources(path, rel)) out.set(k, v);
    else if (name.endsWith('.ts')) out.set(`src/${rel}`, readFileSync(path, 'utf8'));
  }
  return out;
}

const manifest = (dir: string): Manifest =>
  JSON.parse(readFileSync(join(root, dir, 'package.json'), 'utf8')) as Manifest;

describe('the AI service’s dependency rules, on the real tree', () => {
  it('7. the apps share packages only: no app depends on another', () => {
    const apps = readdirSync(join(root, 'apps'))
      .filter((d) => statSync(join(root, 'apps', d)).isDirectory())
      .map((d) => manifest(`apps/${d}`));
    expect(apps.map((a) => a.name)).toEqual(expect.arrayContaining(['ai', 'bot']));
    expect(appsDependOnApps(apps)).toEqual([]);
  });

  it('imports neither grammY nor SQLite, nor another app’s file', () => {
    const tree = sources(src);
    expect(tree.size).toBeGreaterThan(5);
    expect(serviceImportsTheBot(tree)).toEqual([]);
  });

  it('builds an LLM’s clients in its entry points only: the service’s and the arena’s', () => {
    const tree = sources(src);
    expect(buildsClients(tree)).toEqual([]);
    for (const entry of ENTRY_POINTS) expect(tree.get(entry)).toMatch(/\bbuildLlm\s*\(/);
  });
});

describe('the rules, on a planted tree (each one fires)', () => {
  it('7', () => {
    expect(
      appsDependOnApps([
        {name: 'bot', devDependencies: {ai: 'workspace:*'}},
        {name: 'ai', dependencies: {'@boardless/llm': 'workspace:*'}},
      ]),
    ).toEqual(['bot depends on ai']);
  });

  it('the bot’s things', () => {
    expect(
      serviceImportsTheBot(
        new Map([
          ['src/a.ts', "import {Bot} from 'grammy';"],
          ['src/core/b.ts', "import Database from 'better-sqlite3';"],
          ['src/c.ts', "import {log} from '../../bot/src/log.js';"],
          ['src/core/d.ts', "import {Memories} from '../core/memory.js';"],
        ]),
      ),
    ).toEqual([
      'src/a.ts imports grammy',
      'src/core/b.ts imports better-sqlite3',
      'src/c.ts imports ../../bot/src/log.js, outside apps/ai',
    ]);
  });

  it('an LLM’s clients', () => {
    expect(
      buildsClients(
        new Map([
          ['src/index.ts', 'const llm = buildLlm(config, opts);'],
          ['src/core/a.ts', 'const llm = buildLlm(config, opts);'],
          ['src/b.ts', "import OpenAI from 'openai';"],
          ['src/c.ts', 'import {buildLlm, type LlmProvider} from "@boardless/llm";'],
        ]),
      ),
    ).toEqual(["src/core/a.ts builds an LLM's clients", "src/b.ts builds an LLM's clients"]);
  });
});
