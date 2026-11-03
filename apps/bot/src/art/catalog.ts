import {
  closeSync,
  existsSync,
  openSync,
  readdirSync,
  readFileSync,
  readSync,
  statSync,
} from 'node:fs';
import {extname, join, resolve, sep} from 'node:path';
import type {ArtName, GameDef} from '@boardless/engine';
import type {Log} from '../log.js';
import {typoDistance} from '../copy/typo.js';

/** The formats a game's placeholder may be in (its manifest): what Telegram takes as a photo. */
export const IMAGE_EXTENSIONS: readonly string[] = ['.png', '.jpg', '.jpeg'];

/**
 * The extensions a picture under `ART_DIR` may have, in any case (Q40): `.jfif` is a JPEG as Windows names a downloaded
 * one — the friend's TCG set. What the file is comes from its bytes ({@link imageFormat}), never from its name.
 */
export const ART_EXTENSIONS: readonly string[] = ['.png', '.jpg', '.jpeg', '.jfif'];

/** A picture the bot sends: Telegram takes both as a photo. Not WebP: sent as a photo, it may arrive as a sticker. */
export type ImageFormat = 'png' | 'jpeg';

/** What a file's first bytes say it is: a picture the bot sends, another kind of picture (named), or undefined. */
export function sniffImage(
  head: Uint8Array,
): ImageFormat | 'WebP' | 'GIF' | 'HEIC' | 'AVIF' | 'BMP' | undefined {
  const at = (offset: number, text: string) =>
    [...text].every((c, i) => head[offset + i] === c.charCodeAt(0));
  if (
    head.length >= 8 &&
    [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a].every((b, i) => head[i] === b)
  ) {
    return 'png';
  }
  if (head.length >= 3 && head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff) return 'jpeg';
  if (at(0, 'RIFF') && at(8, 'WEBP')) return 'WebP';
  if (at(0, 'GIF8')) return 'GIF';
  if (at(4, 'ftyp')) {
    if (at(8, 'avif') || at(8, 'avis')) return 'AVIF';
    if (['heic', 'heix', 'hevc', 'hevx', 'heim', 'heis', 'mif1', 'msf1'].some((b) => at(8, b))) {
      return 'HEIC';
    }
  }
  if (at(0, 'BM')) return 'BMP';
  return undefined;
}

/** A file's first bytes, or undefined when it can't be read. */
function readHead(file: string, length = 16): Uint8Array | undefined {
  try {
    const fd = openSync(file, 'r');
    try {
      const head = new Uint8Array(length);
      const n = readSync(fd, head, 0, length, 0);
      return head.subarray(0, n);
    } finally {
      closeSync(fd);
    }
  } catch {
    return undefined;
  }
}

/** Whether a picture on disk is a PNG or a JPEG, read from its bytes: what the upload is named by (Q40). */
export function imageFormat(file: string): ImageFormat | undefined {
  const head = readHead(file);
  const kind = head ? sniffImage(head) : undefined;
  return kind === 'png' || kind === 'jpeg' ? kind : undefined;
}

/**
 * Names under `ART_DIR` the catalog passes over without a word (04 §5): a name starting with `.` or `_` (`.gitkeep`, a
 * parked `_old/`), the OS's own files, and notes.
 */
function ignored(name: string): boolean {
  const lower = name.toLowerCase();
  return (
    name.startsWith('.') ||
    name.startsWith('_') ||
    lower === 'thumbs.db' ||
    lower === 'desktop.ini' ||
    lower.endsWith('.md') ||
    lower.endsWith('.txt')
  );
}

/**
 * Code-point order, the same on every machine and in every locale (05 §1): the pool's order decides which seat gets
 * which picture, so Windows and the Linux container must sort a folder alike (`String#localeCompare` doesn't, and
 * `<` compares UTF-16 units, which puts an emoji before `～`).
 */
export function byCodePoint(a: string, b: string): number {
  const x = [...a.normalize('NFC')];
  const y = [...b.normalize('NFC')];
  for (let i = 0; i < Math.min(x.length, y.length); i++) {
    const d = x[i]!.codePointAt(0)! - y[i]!.codePointAt(0)!;
    if (d !== 0) return d;
  }
  return x.length - y.length;
}

/** A name compared loosely, to suggest the id a folder meant: no case, no spaces or separators. */
const loose = (name: string): string =>
  name
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[\s_\-.'·・]/g, '');

/** One folder the code knows under `ART_DIR/<game>/` (`roles/merlin`, `extras/back`), and how it is used. */
interface Known {
  /** The asset id: `roles/<id>` or `extras/<id>`. */
  asset: string;
  id: string;
  /** Dealt (a role the game has), or kept for later (a reserved role, an extra). */
  dealt: boolean;
  /** Its names, to suggest it for a folder named in Chinese or English. */
  names: string[];
}

/** A game's role art as read from `ART_DIR`: each folder the code knows, and the pictures found for it. */
interface GameArtRead {
  game: string;
  known: Known[];
  /** Pictures by asset id, each pool in code-point order of its path inside the folder. */
  pools: Map<string, string[]>;
}

/**
 * Every game's pictures, by game and asset id — read once at boot.
 *
 * **The placeholders** (03 §3, game images): each game's own `assets/manifest.json` in its package, in git and in the
 * image; an entry whose file is missing, outside the folder or not PNG/JPEG is left out with one log line.
 *
 * **Role art** (20261012_role-images): `ART_DIR/<game>/roles/<role>/` and `<game>/extras/<name>/`, outside git and the
 * image — **a folder per role**, any number of pictures under any names, one level of batch subfolders (04). A
 * folder's id is compared without regard to case; what a file is comes from its bytes (PNG or JPEG; `.jfif` taken).
 * What can't be used is reported, never fatal: a misspelt folder ("did you mean wolfKing?"), a WebP, a folder too deep.
 * The report ({@link report}) lists files and folders, never seats.
 */
export class AssetCatalog {
  private readonly files = new Map<string, Map<string, string>>();
  private readonly art = new Map<string, GameArtRead>();
  private readonly problems: string[] = [];
  /** `ART_DIR`, resolved — when it is a folder on disk. */
  readonly artDir: string | undefined;

  constructor(
    private readonly games: readonly GameDef[],
    log: Log,
    artDir?: string,
  ) {
    for (const def of games) {
      if (!def.assets) continue;
      const found = readManifest(resolve(def.assets), def.module.id, log);
      if (found) this.files.set(def.module.id, found);
    }
    const dir = artDir ? resolve(artDir) : undefined;
    this.artDir = dir && isDir(dir) ? dir : undefined;
    if (this.artDir) this.readArt(this.artDir);
  }

  /** The placeholder for a game's asset id (its package's manifest): what a role shows while its folder is empty. */
  file(gameId: string, assetId: string): string | undefined {
    return this.files.get(gameId)?.get(assetId);
  }

  /** The pictures under `ART_DIR` for a game's asset id (`roles/merlin`), in a fixed order; empty when it has none. */
  pool(gameId: string, assetId: string): readonly string[] {
    return this.art.get(gameId)?.pools.get(assetId) ?? [];
  }

  /** Whether an asset has a picture at all: a pool, or a placeholder. */
  has(gameId: string, assetId: string): boolean {
    return this.pool(gameId, assetId).length > 0 || this.file(gameId, assetId) !== undefined;
  }

  /** How many placeholders each game has, for the boot line. */
  counts(): Array<{game: string; images: number}> {
    return [...this.files].map(([game, files]) => ({game, images: files.size}));
  }

  /**
   * The role art report for the boot log and `pnpm art:check` (04 §7): a line for the roles dealt, one per game for
   * those still on their placeholder, one for what is kept for later, then one per thing left out. Nothing without
   * `ART_DIR`.
   */
  report(): string[] {
    if (!this.artDir) return [];
    const games = [...this.art.values()];
    if (games.length === 0) return [...this.problems];
    const lines = [
      `role art: ${games
        .map((g) => {
          const dealt = g.known.filter((k) => k.dealt);
          const drawn = dealt.filter((k) => this.pool(g.game, k.asset).length > 0);
          const pictures = drawn.reduce((n, k) => n + this.pool(g.game, k.asset).length, 0);
          return `${g.game} ${drawn.length}/${dealt.length} roles (${plural(pictures, 'picture')})`;
        })
        .join(', ')}`,
    ];
    for (const g of games) {
      const missing = g.known.filter((k) => k.dealt && this.pool(g.game, k.asset).length === 0);
      if (missing.length === 0) continue;
      const dealt = g.known.filter((k) => k.dealt).length;
      lines.push(
        missing.length === dealt
          ? `[art] ${g.game}: no picture for any role yet — the placeholders are used`
          : `[art] ${g.game}: no picture for ${missing.map((k) => k.id).join(', ')} — ` +
              (missing.length === 1 ? 'its placeholder is used' : 'their placeholders are used'),
      );
    }
    const later = games
      .map((g) => {
        const waiting = g.known.filter((k) => !k.dealt && this.pool(g.game, k.asset).length > 0);
        const of = (kind: string) =>
          waiting
            .filter((k) => k.asset.startsWith(`${kind}/`))
            .map((k) => k.id)
            .sort(byCodePoint);
        const parts = [
          ...(of('roles').length ? [`roles ${of('roles').join(', ')}`] : []),
          ...(of('extras').length ? [`extras ${of('extras').join(', ')}`] : []),
        ];
        return parts.length ? `${g.game}: ${parts.join('; ')}` : undefined;
      })
      .filter((x) => x !== undefined);
    if (later.length) lines.push(`[art] kept for later — ${later.join('; ')}`);
    return [...lines, ...this.problems];
  }

  /**
   * Each folder the code knows and the pictures in it (`pnpm art:check --list`): with free names, the one mistake the
   * bot can't see is a picture in the wrong folder (R30), so a delivery is looked at folder by folder.
   */
  listing(): string[] {
    if (!this.artDir) return [];
    const lines: string[] = [];
    for (const g of this.art.values()) {
      for (const k of g.known) {
        const pool = this.pool(g.game, k.asset);
        const name = k.names[0] && k.names[0] !== k.id ? ` ${k.names[0]}` : '';
        const later = k.dealt ? '' : ' (kept for later)';
        lines.push(
          `${g.game}/${k.asset}${name}${later}: ${pool.length ? plural(pool.length, 'picture') : 'none'}`,
        );
        const folder = join(this.artDir, g.game, k.asset.split('/')[0]!);
        for (const file of pool) lines.push(`  ${relative(folder, file)}`);
      }
    }
    return lines;
  }

  private readArt(artDir: string): void {
    const byId = new Map<string, GameDef>();
    for (const def of this.games) if (def.art) byId.set(def.module.id, def);
    for (const def of byId.values()) {
      this.art.set(def.module.id, {game: def.module.id, known: knownOf(def), pools: new Map()});
    }
    for (const name of sorted(readdirSync(artDir))) {
      if (ignored(name)) continue;
      const def = byId.get(name);
      if (!def) {
        this.leftOut(name, isDir(join(artDir, name)) ? 'not a game with role art' : 'not a folder');
        continue;
      }
      this.readGame(join(artDir, name), this.art.get(name)!);
    }
  }

  private readGame(dir: string, g: GameArtRead): void {
    for (const name of sorted(readdirSync(dir))) {
      if (ignored(name)) continue;
      const kind = name.toLowerCase();
      const path = join(dir, name);
      if ((kind === 'roles' || kind === 'extras') && isDir(path)) {
        this.readKind(path, g, kind);
      } else {
        this.leftOut(`${g.game}/${name}`, 'not roles/ or extras/');
      }
    }
  }

  /** `roles/` or `extras/`: a folder per id. */
  private readKind(dir: string, g: GameArtRead, kind: 'roles' | 'extras'): void {
    const known = g.known.filter((k) => k.asset.startsWith(`${kind}/`));
    const found = new Map<string, Array<{key: string; file: string}>>();
    for (const name of sorted(readdirSync(dir))) {
      if (ignored(name)) continue;
      const path = join(dir, name);
      const label = `${g.game}/${kind}/${name}`;
      if (!isDir(path)) {
        this.leftOut(label, `outside a ${kind === 'roles' ? "role's" : "an extra's"} folder`);
        continue;
      }
      const match = known.find((k) => k.id.toLowerCase() === name.toLowerCase());
      if (!match) {
        const what = kind === 'roles' ? `a role of ${g.game}` : `an extra of ${g.game}`;
        const meant = suggest(name, known);
        this.leftOut(label, `not ${what}${meant ? ` — did you mean ${meant}?` : ''}`);
        continue;
      }
      const pictures = this.readFolder(path, label).map((p) => ({...p, key: `${name}/${p.key}`}));
      // Two spellings of one id (`wolfKing/` and `WolfKing/` on Linux) make one pool.
      found.set(match.asset, [...(found.get(match.asset) ?? []), ...pictures]);
    }
    // Each pool in code-point order of its path inside the role's folder.
    for (const [asset, pictures] of found) {
      g.pools.set(
        asset,
        pictures.sort((a, b) => byCodePoint(a.key, b.key)).map((p) => p.file),
      );
    }
  }

  /** One role's (or extra's) folder: its pictures, and one level of batch subfolders. */
  private readFolder(dir: string, label: string, depth = 0): Array<{key: string; file: string}> {
    const found: Array<{key: string; file: string}> = [];
    for (const name of sorted(readdirSync(dir))) {
      if (ignored(name)) continue;
      const path = join(dir, name);
      if (isDir(path)) {
        if (depth === 0) {
          found.push(
            ...this.readFolder(path, `${label}/${name}`, 1).map((f) => ({
              ...f,
              key: `${name}/${f.key}`,
            })),
          );
        } else {
          this.leftOut(`${label}/${name}`, 'a folder inside a batch — one level only');
        }
        continue;
      }
      const problem = pictureProblem(path, name);
      if (problem) this.leftOut(`${label}/${name}`, problem);
      else found.push({key: name, file: path});
    }
    return found;
  }

  private leftOut(label: string, why: string): void {
    this.problems.push(`[art] ${label}: ${why} (left out)`);
  }
}

/** Why a file in a role's folder can't be a picture the bot sends, or undefined when it can. */
function pictureProblem(path: string, name: string): string | undefined {
  const ext = extname(name).toLowerCase();
  const head = readHead(path);
  if (head === undefined) return "can't be read";
  if (head.length === 0) return 'empty';
  const kind = sniffImage(head);
  if (ART_EXTENSIONS.includes(ext)) {
    if (kind === 'png' || kind === 'jpeg') return undefined;
    return kind ? `${kind} — PNG or JPEG only` : 'not a PNG or JPEG inside — PNG or JPEG only';
  }
  if (kind === 'png' || kind === 'jpeg') {
    return `a ${kind === 'png' ? 'PNG' : 'JPEG'} named ${ext || 'without an extension'} — .png, .jpg, .jpeg or .jfif only`;
  }
  return kind ? `${kind} — PNG or JPEG only` : `not a picture (${ext || 'no extension'})`;
}

/** The folders a game's code knows: its roles (dealt), its reserved roles and its extras (kept for later). */
function knownOf(def: GameDef): Known[] {
  const art = def.art!;
  const named = (n: ArtName) => [n.zh, n.en];
  return [
    ...art.roles.map((id) => ({
      asset: `roles/${id}`,
      id,
      dealt: true,
      names: [def.ui.roleName?.(id, 'zh'), def.ui.roleName?.(id, 'en')].filter(
        (n): n is string => n !== undefined && n !== id,
      ),
    })),
    ...art.reserved.map((n) => ({asset: `roles/${n.id}`, id: n.id, dealt: false, names: named(n)})),
    ...art.extras.map((n) => ({asset: `extras/${n.id}`, id: n.id, dealt: false, names: named(n)})),
  ];
}

/** The id a misnamed folder most likely meant: its id or a name loosely equal, else one id a typo or two away. */
function suggest(name: string, known: readonly Known[]): string | undefined {
  const typed = loose(name);
  if (typed === '') return undefined;
  const same = known.filter((k) => [k.id, ...k.names].some((n) => loose(n) === typed));
  if (same.length === 1) return same[0]!.id;
  const limit = typed.length > 4 ? 2 : 1;
  const scored = known
    .map((k) => ({id: k.id, d: typoDistance(typed, loose(k.id))}))
    .filter((x) => x.d <= limit)
    .sort((x, y) => x.d - y.d);
  return scored.length > 0 && scored.filter((x) => x.d === scored[0]!.d).length === 1
    ? scored[0]!.id
    : undefined;
}

const plural = (n: number, word: string): string => `${n} ${word}${n === 1 ? '' : 's'}`;

/** A folder's entries in code-point order, so the report reads the same on every machine. */
const sorted = (names: readonly string[]): string[] => [...names].sort(byCodePoint);

function isDir(path: string): boolean {
  try {
    return statSync(path).isDirectory();
  } catch {
    return false;
  }
}

/** A path inside a folder, with `/` whatever the machine: how the listing names a picture. */
function relative(folder: string, file: string): string {
  return file
    .slice(folder.length + 1)
    .split(sep)
    .join('/');
}

/** A folder's `manifest.json`, checked entry by entry: the good ones by asset id; undefined if it can't be read. */
function readManifest(dir: string, label: string, log: Log): Map<string, string> | undefined {
  const manifest = join(dir, 'manifest.json');
  if (!existsSync(manifest)) {
    log(`[assets] ${label}: no manifest.json in ${dir}`);
    return undefined;
  }
  let entries: Record<string, {file: string; alt?: string}>;
  try {
    entries = JSON.parse(readFileSync(manifest, 'utf8')) as Record<
      string,
      {file: string; alt?: string}
    >;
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
