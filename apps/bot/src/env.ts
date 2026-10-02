import {existsSync} from 'node:fs';
import {dirname, join, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import dotenv from 'dotenv';

/** What {@link loadEnvFile} did, for the boot banner. */
export interface EnvLoadResult {
  /** The pnpm workspace root (the folder holding `pnpm-workspace.yaml`); the cwd if none is found. */
  root: string;
  /** The env file that was loaded, or `undefined` — the normal case in Docker, where compose injects the env. */
  file: string | undefined;
  /** The file that was looked for, so a "not found" message can say where. */
  lookedFor: string;
}

/**
 * Walk up from `from` to the first folder holding `pnpm-workspace.yaml`. The default start is this module's own
 * folder, so the answer is the same from `src/` (tsx), `dist/` (node) and `/app` (the Docker image), however
 * the process was launched.
 */
export function findWorkspaceRoot(
  from: string = dirname(fileURLToPath(import.meta.url)),
): string | undefined {
  let dir = resolve(from);
  for (;;) {
    if (existsSync(join(dir, 'pnpm-workspace.yaml'))) return dir;
    const parent = dirname(dir);
    if (parent === dir) return undefined;
    dir = parent;
  }
}

/**
 * Load the env file for this process: `ENV_FILE` (absolute, or relative to the workspace root) if set, else
 * `<root>/.env`. It never overrides a variable that is already set, so compose `environment:`, a `set X=…` in a
 * .bat and CI secrets all still win. A missing `.env` is not an error (Docker has none); a missing file that
 * `ENV_FILE` names explicitly is.
 *
 * Call it from process entrypoints only, before `loadConfig()`. Never import `dotenv/config` in a module the
 * tests import: once env loading looks at the repo root, a side-effecting import would pour the developer's
 * real `.env` (a live bot token) into every test run.
 */
export function loadEnvFile(opts: {root?: string; env?: NodeJS.ProcessEnv} = {}): EnvLoadResult {
  const env = opts.env ?? process.env;
  const root = opts.root ?? findWorkspaceRoot() ?? process.cwd();
  const requested = env.ENV_FILE?.trim();
  const lookedFor = requested ? resolve(root, requested) : join(root, '.env');
  if (!existsSync(lookedFor)) {
    if (requested) throw new Error(`ENV_FILE=${requested} not found (looked for ${lookedFor})`);
    return {root, file: undefined, lookedFor};
  }
  // `processEnv` makes the target explicit (tests pass their own object); `quiet` keeps dotenv silent. `override`
  // is spelled out because dotenv ≥18 would otherwise take its default from a DOTENV_OVERRIDE in the shell.
  // dotenv types the target as all-strings; it only checks which keys exist and writes strings, so the cast holds.
  const result = dotenv.config({
    path: lookedFor,
    processEnv: env as Record<string, string>,
    quiet: true,
    override: false,
  });
  if (result.error) throw new Error(`could not read ${lookedFor}: ${result.error.message}`);
  return {root, file: lookedFor, lookedFor};
}
