import {existsSync, readFileSync} from 'node:fs';
import {extname, join, resolve, sep} from 'node:path';
import type {GameDef} from '@boardless/engine';
import type {Log} from './log.js';

/** The picture formats Telegram takes as a photo. Not WebP: sent as a photo, it may arrive as a sticker. */
export const IMAGE_EXTENSIONS: readonly string[] = ['.png', '.jpg', '.jpeg'];

/** One entry of a game's `assets/manifest.json`. */
interface ManifestEntry {
  file: string;
  alt?: string;
}

/**
 * Every game's images, by game and asset id (03 §3, game images): read once at boot from each game's
 * `assets/manifest.json`. A game names a picture by id (`roles/merlin`), never by path; an entry whose file is missing,
 * outside the folder or not PNG/JPEG is left out with one log line, so a bad picture never breaks a game — the
 * button that would send it just doesn't appear.
 */
export class AssetCatalog {
  private readonly files = new Map<string, Map<string, string>>();

  constructor(games: readonly GameDef[], log: Log) {
    for (const def of games) {
      if (!def.assets) continue;
      const dir = resolve(def.assets);
      const manifest = join(dir, 'manifest.json');
      if (!existsSync(manifest)) {
        log(`[assets] ${def.module.id}: no manifest.json in ${dir}`);
        continue;
      }
      let entries: Record<string, ManifestEntry>;
      try {
        entries = JSON.parse(readFileSync(manifest, 'utf8')) as Record<string, ManifestEntry>;
      } catch (err) {
        log(`[assets] ${def.module.id}: manifest.json does not parse: ${String(err)}`);
        continue;
      }
      const found = new Map<string, string>();
      for (const [id, entry] of Object.entries(entries)) {
        const file = resolve(dir, entry?.file ?? '');
        const problem = !entry?.file
          ? 'no file'
          : !file.startsWith(dir + sep)
            ? 'outside the folder'
            : !IMAGE_EXTENSIONS.includes(extname(file).toLowerCase())
              ? `not PNG or JPEG (${extname(file) || 'no extension'})`
              : !existsSync(file)
                ? 'missing'
                : undefined;
        if (problem) log(`[assets] ${def.module.id}: ${id} left out: ${problem}`);
        else found.set(id, file);
      }
      this.files.set(def.module.id, found);
    }
  }

  /** The image on disk for a game's asset id, if the game has it. */
  file(gameId: string, assetId: string): string | undefined {
    return this.files.get(gameId)?.get(assetId);
  }

  /** How many images each game has, for the boot line. */
  counts(): Array<{game: string; images: number}> {
    return [...this.files].map(([game, files]) => ({game, images: files.size}));
  }
}
