import {execFileSync} from 'node:child_process';
import {createRequire} from 'node:module';

/** Which build this process is: the boot banner and `/health` both report it (the bot's, copied). */
export interface BuildInfo {
  /** The shared `package.json` version. */
  version: string;
  /**
   * The short git sha the image was built from (`-dirty` with uncommitted changes): the launchers pass it as the
   * `REVISION` build arg and the image exposes it as `AI_REVISION`; undefined on the host and in an image built
   * without it.
   */
  revision: string | undefined;
}

export function buildInfo(env: NodeJS.ProcessEnv = process.env): BuildInfo {
  // `../package.json` is apps/ai/package.json from both src/ (tsx) and dist/ (the image).
  const {version} = createRequire(import.meta.url)('../package.json') as {version: string};
  return {version, revision: env.AI_REVISION?.trim() || undefined};
}

/** On a dev host, the revision from git (the short sha, `-dirty` with changes); undefined without git. */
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

/** `0.2.0+3f1c2ab` when the revision is known, else the version. */
export function buildLabel(build: BuildInfo): string {
  return build.revision ? `${build.version}+${build.revision}` : build.version;
}
