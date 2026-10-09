import {existsSync, readdirSync, readFileSync, statSync} from 'node:fs';
import {extname, join, resolve, sep} from 'node:path';
import type {GameDef, Lang} from '@boardless/engine';
import type {Log} from './log.js';

/** The picture formats Telegram takes as a photo. Not WebP: sent as a photo, it may arrive as a sticker. */
export const IMAGE_EXTENSIONS: readonly string[] = ['.png', '.jpg', '.jpeg'];

/**
 * A style's id: its folder's name under `ART_DIR` — lower-case letters, digits, `-` and `_`, short enough for a table
 * row and a button's callback data.
 */
const STYLE_ID = /^[a-z0-9][a-z0-9_-]{0,23}$/;

/** One entry of a game's `assets/manifest.json` (or a style's `<game>/manifest.json`). */
interface ManifestEntry {
  file: string;
  alt?: string;
}

/** An art style (畫風, Q31): its names, and its pictures by game and asset id. */
export interface ArtStyle {
  id: string;
  name: {zh: string; en: string};
}

/**
 * Every game's images, by game and asset id (03 §3, game images): read once at boot from each game's
 * `assets/manifest.json`. A game names a picture by id (`roles/merlin`), never by path; an entry whose file is missing,
 * outside the folder or not PNG/JPEG is left out with one log line, so a bad picture never breaks a game — the
 * button that would send it just doesn't appear.
 *
 * **Art styles** (畫風, the two-account live check's Q31): the default pictures are the games' own, in git; other
 * styles live outside git and outside the image, in `ART_DIR` — `<style>/style.json` (its names) and
 * `<style>/<game>/manifest.json` (the same shape and ids). A picture a style lacks is the default's, so a half-drawn
 * style works.
 */
export class AssetCatalog {
  private readonly files = new Map<string, Map<string, string>>();
  private readonly styles = new Map<string, ArtStyle & {files: Map<string, Map<string, string>>}>();

  constructor(games: readonly GameDef[], log: Log, artDir?: string) {
    for (const def of games) {
      if (!def.assets) continue;
      const found = readManifest(resolve(def.assets), def.module.id, log);
      if (found) this.files.set(def.module.id, found);
    }
    if (artDir && existsSync(artDir)) this.readStyles(resolve(artDir), games, log);
  }

  private readStyles(artDir: string, games: readonly GameDef[], log: Log): void {
    for (const id of readdirSync(artDir).sort()) {
      const dir = join(artDir, id);
      if (!statSync(dir).isDirectory() || id.startsWith('.')) continue;
      if (!STYLE_ID.test(id)) {
        log(
          `[assets] art style "${id}" left out: its folder's name must be a-z, 0-9, - or _ (24 at most)`,
        );
        continue;
      }
      let name = {zh: id, en: id};
      const meta = join(dir, 'style.json');
      if (existsSync(meta)) {
        try {
          const parsed = JSON.parse(readFileSync(meta, 'utf8')) as {
            name?: {zh?: string; en?: string};
          };
          name = {zh: parsed.name?.zh ?? id, en: parsed.name?.en ?? parsed.name?.zh ?? id};
        } catch (err) {
          log(`[assets] art style ${id}: style.json does not parse: ${String(err)}`);
        }
      }
      const files = new Map<string, Map<string, string>>();
      for (const def of games) {
        const gameDir = join(dir, def.module.id);
        if (!existsSync(gameDir)) continue;
        const found = readManifest(gameDir, `${id}/${def.module.id}`, log);
        if (found && found.size > 0) files.set(def.module.id, found);
      }
      if (files.size === 0) {
        log(`[assets] art style ${id} left out: no game's pictures in it`);
        continue;
      }
      this.styles.set(id, {id, name, files});
    }
  }

  /**
   * The image on disk for a game's asset id, if the game has it — in this art style when the style has it, else the
   * default's.
   */
  file(gameId: string, assetId: string, style?: string | null): string | undefined {
    const styled = style ? this.styles.get(style)?.files.get(gameId)?.get(assetId) : undefined;
    return styled ?? this.files.get(gameId)?.get(assetId);
  }

  /** The art styles with pictures for this game, by id. */
  stylesOf(gameId: string): ArtStyle[] {
    return [...this.styles.values()]
      .filter((s) => s.files.has(gameId))
      .map(({id, name}) => ({id, name}));
  }

  /** A style's name in a language (its id if the catalog doesn't know it). */
  styleName(id: string, lang: Lang): string {
    const s = this.styles.get(id);
    return s ? s.name[lang] : id;
  }

  /** How many images each game has, for the boot line. */
  counts(): Array<{game: string; images: number}> {
    return [...this.files].map(([game, files]) => ({game, images: files.size}));
  }

  /** Each art style and how many pictures it has per game, for the boot line. */
  styleCounts(): Array<{style: string; games: Array<{game: string; images: number}>}> {
    return [...this.styles.values()].map((s) => ({
      style: s.id,
      games: [...s.files].map(([game, files]) => ({game, images: files.size})),
    }));
  }
}

/** A folder's `manifest.json`, checked entry by entry: the good ones by asset id; undefined if it can't be read. */
function readManifest(dir: string, label: string, log: Log): Map<string, string> | undefined {
  const manifest = join(dir, 'manifest.json');
  if (!existsSync(manifest)) {
    log(`[assets] ${label}: no manifest.json in ${dir}`);
    return undefined;
  }
  let entries: Record<string, ManifestEntry>;
  try {
    entries = JSON.parse(readFileSync(manifest, 'utf8')) as Record<string, ManifestEntry>;
  } catch (err) {
    log(`[assets] ${label}: manifest.json does not parse: ${String(err)}`);
    return undefined;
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
    if (problem) log(`[assets] ${label}: ${id} left out: ${problem}`);
    else found.set(id, file);
  }
  return found;
}
