import {createRequire} from 'node:module';

/** Which build this process is: the boot banner and `/health` both report it (the bot's, copied). */
export interface BuildInfo {
  /** The shared `package.json` version. */
  version: string;
  /**
   * The short git sha the image was built from (`-dirty` with uncommitted changes): the launchers pass it as the
   * `REVISION` build arg and the image exposes it as `AI_REVISION`; undefined outside the image and in one built
   * without it.
   */
  revision: string | undefined;
}

export function buildInfo(env: NodeJS.ProcessEnv = process.env): BuildInfo {
  // `../package.json` is apps/ai/package.json from both src/ (tsx) and dist/ (the image).
  const {version} = createRequire(import.meta.url)('../package.json') as {version: string};
  return {version, revision: env.AI_REVISION?.trim() || undefined};
}

/** `0.2.0+3f1c2ab` when the revision is known, else the version. */
export function buildLabel(build: BuildInfo): string {
  return build.revision ? `${build.version}+${build.revision}` : build.version;
}
