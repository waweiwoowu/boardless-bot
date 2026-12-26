import {existsSync} from 'node:fs';
import {dirname, join, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import dotenv from 'dotenv';

/** What {@link loadEnvFile} did, for the boot banner. */
export interface EnvLoadResult {
  /** The pnpm workspace root (the folder holding `pnpm-workspace.yaml`); the cwd if none is found. */
  root: string;
  /** The env file `ENV_FILE` named, or `undefined` — the normal case: compose injects the container's env. */
  file: string | undefined;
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
 * Load the env file `ENV_FILE` names (absolute, or relative to the workspace root); a missing one is an error. Without
 * `ENV_FILE` it reads none: compose injects the container's env, and a process started by hand takes no token from a
 * file it wasn't given. It never overrides a variable that is already set, so compose `environment:` and the shell win.
 *
 * Call it from process entrypoints only, before `loadConfig()`. Never import `dotenv/config` in a module the
 * tests import: a side-effecting import would pour a real env file (a live bot token) into every test run.
 */
export function loadEnvFile(opts: {root?: string; env?: NodeJS.ProcessEnv} = {}): EnvLoadResult {
  const env = opts.env ?? process.env;
  const root = opts.root ?? findWorkspaceRoot() ?? process.cwd();
  const requested = env.ENV_FILE?.trim();
  if (!requested) return {root, file: undefined};
  const file = resolve(root, requested);
  if (!existsSync(file)) {
    throw new Error(`ENV_FILE=${requested} not found (looked for ${file})`);
  }
  // `processEnv` makes the target explicit (tests pass their own object); `quiet` keeps dotenv silent. `override`
  // is spelled out because dotenv ≥18 would otherwise take its default from a DOTENV_OVERRIDE in the shell.
  // dotenv types the target as all-strings; it only checks which keys exist and writes strings, so the cast holds.
  const result = dotenv.config({
    path: file,
    processEnv: env as Record<string, string>,
    quiet: true,
    override: false,
  });
  if (result.error) throw new Error(`could not read ${file}: ${result.error.message}`);
  return {root, file};
}
