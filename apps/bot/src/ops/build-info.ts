import {execFileSync} from 'node:child_process';
import {createRequire} from 'node:module';

/** Which build this process is: the boot banner and `/health` both report it. */
export interface BuildInfo {
  /** The shared `package.json` version. */
  version: string;
  /**
   * The short git sha the Docker image was built from, with `-dirty` when the working tree had uncommitted
   * changes. The launchers pass it as the `REVISION` build arg (`scripts/deploy/image-tag.mjs`) and the image
   * exposes it as `BOT_REVISION`; it is `undefined` on the host and in an image built without it.
   */
  revision: string | undefined;
}

export function buildInfo(env: NodeJS.ProcessEnv = process.env): BuildInfo {
  // `../../package.json` is apps/bot/package.json from both src/ops/ (tsx) and dist/ops/ (the image).
  const {version} = createRequire(import.meta.url)('../../package.json') as {version: string};
  return {version, revision: env.BOT_REVISION?.trim() || undefined};
}

/**
 * On the host (dev), the revision from git itself — the short sha, `-dirty` with uncommitted changes, the rule of
 * `scripts/deploy/image-tag.mjs` — so the dev banner names its build like the image's does (the two-account live
 * check: its log couldn't tell which commit ran). Undefined without git or outside a repository.
 */
export function gitRevision(cwd: string): string | undefined {
  const git = (...args: string[]) =>
    execFileSync('git', args, {
      cwd,
      encoding: 'utf8',
      timeout: 3000,
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
  try {
    const sha = git('rev-parse', '--short=7', 'HEAD');
    return sha ? `${sha}${git('status', '--porcelain') !== '' ? '-dirty' : ''}` : undefined;
  } catch {
    return undefined;
  }
}

/** `0.1.0+3f1c2ab` (SemVer build metadata) when the revision is known, else just the version. */
export function buildLabel(build: BuildInfo): string {
  return build.revision ? `${build.version}+${build.revision}` : build.version;
}
