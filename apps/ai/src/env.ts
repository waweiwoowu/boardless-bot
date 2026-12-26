import {existsSync} from 'node:fs';
import {dirname, join, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import dotenv from 'dotenv';

/**
 * The AI service's env file (0.2.0's 04 §11): its own, never the bot's — the bot's token never reaches this process.
 * The bot's `env.ts`, copied (no app imports another, 03 §10's rule 7) with the service's file and key.
 */

/** What {@link loadEnvFile} did, for the boot banner. */
export interface EnvLoadResult {
  /** The pnpm workspace root (the folder holding `pnpm-workspace.yaml`); the cwd if none is found. */
  root: string;
  /** The env file that was loaded, or `undefined`: the normal case in Docker, where compose injects the env. */
  file: string | undefined;
  /** The file that was looked for, if any, so a "not found" message can say where. */
  lookedFor: string | undefined;
}

/**
 * The file the arena reads, at the workspace root: staging's, so a profile is measured on the LLMs that staging then
 * plays it with.
 */
export const ARENA_ENV_FILE = '.env.ai.staging';

/** Walk up from `from` (this module's folder) to the first folder holding `pnpm-workspace.yaml`. */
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
 * Load an env file: the one `AI_ENV_FILE` names (absolute, or relative to the workspace root) if set, else `opts.file`
 * there (the arena's), else none: the service gets its env from compose. It never overrides a variable already set, so
 * compose's `environment:` and the shell still win. A missing `opts.file` is not an error; a missing file `AI_ENV_FILE`
 * names is.
 *
 * Call it from the entrypoint only, before `loadConfig()`; never from a module the tests import.
 */
export function loadEnvFile(
  opts: {root?: string; env?: NodeJS.ProcessEnv; file?: string} = {},
): EnvLoadResult {
  const env = opts.env ?? process.env;
  const root = opts.root ?? findWorkspaceRoot() ?? process.cwd();
  const requested = env.AI_ENV_FILE?.trim();
  const wanted = requested || opts.file;
  if (!wanted) return {root, file: undefined, lookedFor: undefined};
  const lookedFor = resolve(root, wanted);
  if (!existsSync(lookedFor)) {
    if (requested) throw new Error(`AI_ENV_FILE=${requested} not found (looked for ${lookedFor})`);
    return {root, file: undefined, lookedFor};
  }
  // `override` is spelled out: dotenv ≥ 18 would otherwise take its default from a DOTENV_OVERRIDE in the shell.
  const result = dotenv.config({
    path: lookedFor,
    processEnv: env as Record<string, string>,
    quiet: true,
    override: false,
  });
  if (result.error) throw new Error(`could not read ${lookedFor}: ${result.error.message}`);
  return {root, file: lookedFor, lookedFor};
}
