import {createRequire} from 'node:module';

/** Which build this process is: the boot banner and `/health` both report it. */
export interface BuildInfo {
  /** The shared `package.json` version. */
  version: string;
  /**
   * The short git sha the Docker image was built from, with `-dirty` when the working tree had uncommitted
   * changes. The launchers pass it as the `REVISION` build arg (`scripts/image-tag.mjs`) and the image exposes it
   * as `BOT_REVISION`; it is `undefined` on the host and in an image built without it.
   */
  revision: string | undefined;
}

export function buildInfo(env: NodeJS.ProcessEnv = process.env): BuildInfo {
  // `../package.json` is apps/bot/package.json from both src/ (tsx) and dist/ (the image).
  const {version} = createRequire(import.meta.url)('../package.json') as {version: string};
  return {version, revision: env.BOT_REVISION?.trim() || undefined};
}

/** `0.1.0+3f1c2ab` (SemVer build metadata) when the revision is known, else just the version. */
export function buildLabel(build: BuildInfo): string {
  return build.revision ? `${build.version}+${build.revision}` : build.version;
}
