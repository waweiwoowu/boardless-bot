import {mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join, relative, sep} from 'node:path';
import type {GameDef} from '@boardless/engine';
import {toyGame} from '@boardless/engine/toy';
import {avalonGame, ROLES} from '@boardless/game-avalon';
import {ROLES as WEREWOLF_ROLES, werewolfGame} from '@boardless/game-werewolf';
import type {Api} from 'grammy';
import {afterEach, describe, expect, it} from 'vitest';
import {AssetCatalog, byCodePoint, sniffImage} from '../src/art/catalog.js';
import {gamesFor} from '../src/app/core.js';
import {TelegramTransport, uploadName} from '../src/telegram/transport.js';

const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, {recursive: true, force: true});
});

describe('game images (03 §3)', () => {
  it('finds a PNG for every Avalon role in its assets folder', () => {
    const logs: string[] = [];
    const catalog = new AssetCatalog([avalonGame as GameDef, toyGame as GameDef], (l) =>
      logs.push(l),
    );
    expect(logs).toEqual([]);
    for (const role of ROLES) {
      const file = catalog.file('avalon', `roles/${role}`);
      expect(file, role).toBeDefined();
      expect(readFileSync(file!).subarray(0, 8).equals(PNG)).toBe(true);
    }
    // The toy game has no pictures: nothing to find, nothing logged.
    expect(catalog.file('toy', 'roles/oracle')).toBeUndefined();
    expect(catalog.counts()).toEqual([{game: 'avalon', images: ROLES.length}]);
  });

  it('finds a PNG for every Werewolf role in its own folder (P4)', () => {
    const logs: string[] = [];
    const catalog = new AssetCatalog([werewolfGame as GameDef], (l) => logs.push(l));
    expect(logs).toEqual([]);
    for (const role of WEREWOLF_ROLES) {
      const file = catalog.file('werewolf', `roles/${role}`);
      expect(file, role).toBeDefined();
      expect(readFileSync(file!).subarray(0, 8).equals(PNG)).toBe(true);
    }
    expect(catalog.counts()).toEqual([{game: 'werewolf', images: WEREWOLF_ROLES.length}]);
  });

  it('leaves out a missing file, a WebP, a path outside the folder — one log line each', () => {
    const dir = mkdtempSync(join(tmpdir(), 'boardless-assets-'));
    dirs.push(dir);
    mkdirSync(join(dir, 'roles'));
    writeFileSync(join(dir, 'roles', 'a.png'), PNG);
    writeFileSync(join(dir, 'roles', 'b.JPG'), PNG);
    writeFileSync(join(dir, 'roles', 'c.webp'), PNG);
    writeFileSync(
      join(dir, 'manifest.json'),
      JSON.stringify({
        'roles/a': {file: 'roles/a.png'},
        'roles/b': {file: 'roles/b.JPG'},
        'roles/c': {file: 'roles/c.webp'},
        'roles/d': {file: 'roles/d.png'},
        'roles/e': {file: '../escape.png'},
      }),
    );
    const logs: string[] = [];
    const game = {...(avalonGame as GameDef), assets: dir};
    const catalog = new AssetCatalog([game], (l) => logs.push(l));
    expect(catalog.file('avalon', 'roles/a')).toBe(join(dir, 'roles', 'a.png'));
    expect(catalog.file('avalon', 'roles/b')).toBe(join(dir, 'roles', 'b.JPG'));
    expect(['roles/c', 'roles/d', 'roles/e'].map((id) => catalog.file('avalon', id))).toEqual([
      undefined,
      undefined,
      undefined,
    ]);
    expect(logs).toEqual([
      '[assets] avalon: roles/c left out: not PNG or JPEG (.webp)',
      '[assets] avalon: roles/d left out: missing',
      '[assets] avalon: roles/e left out: outside the folder',
    ]);
  });
});

describe('role art (20261012_role-images 04)', () => {
  const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46]);
  const WEBP = Buffer.from('RIFF\0\0\0\0WEBPVP8 ', 'latin1');
  const PSD = Buffer.from('8BPS\0\x01', 'latin1');
  const prod = gamesFor({appEnv: 'prod'});

  /** A temp ART_DIR holding these files (`path: bytes`; a path ending in `/` is an empty folder). */
  function artDir(files: Record<string, Buffer | string>): string {
    const art = mkdtempSync(join(tmpdir(), 'boardless-art-'));
    dirs.push(art);
    for (const [path, bytes] of Object.entries(files)) {
      const full = join(art, ...path.split('/'));
      if (path.endsWith('/')) {
        mkdirSync(full, {recursive: true});
        continue;
      }
      mkdirSync(join(full, '..'), {recursive: true});
      writeFileSync(full, bytes);
    }
    return art;
  }

  it('reads a folder per role: any name, any case, a batch, .jfif — and reports what it leaves out', () => {
    const art = artDir({
      'README.md': '# art/',
      'CREDITS.md': '# Credits',
      '_old/roles/x.png': PNG,
      'avalon/roles/Merlin/.gitkeep': '',
      'avalon/roles/Merlin/style3_梅林.jfif': JPEG,
      'avalon/roles/servant/.gitkeep': '',
      'avalon/roles/servant/b.png': PNG,
      'avalon/roles/servant/a.JPG': PNG, // a PNG named .JPG: the bytes decide
      'avalon/roles/servant/Z.png': PNG,
      'avalon/roles/servant/～.png': PNG,
      'avalon/roles/servant/😀.png': PNG,
      'avalon/roles/servant/tcg/x.jfif': JPEG,
      'avalon/roles/servant/tcg/old/y.png': PNG,
      'avalon/roles/servant/_parked.png': PNG,
      'avalon/roles/servant/notes.md': 'drawn by…',
      'avalon/roles/servant/Thumbs.db': 'x',
      'avalon/roles/servant/fake.jpg': WEBP,
      'avalon/roles/servant/pic.webp': WEBP,
      'avalon/roles/servant/sketch.psd': PSD,
      'avalon/roles/servant/named.bmp': PNG,
      'avalon/roles/servant/empty.png': '',
      'avalon/roles/goodLancelot/a.png': PNG,
      'avalon/roles/梅林/m.png': PNG,
      'avalon/roles/stray.png': PNG,
      'avalon/extras/back/back.png': PNG,
      'avalon/extras/sword/s.png': PNG,
      'avalon/pictures/p.png': PNG,
      'werewolf/roles/seer/Gemini_Generated_Image_490gjc490gjc490g.jfif': JPEG,
      'werewolf/roles/cupid/c.jfif': JPEG,
      'werewolf/roles/wolf_king/w.png': PNG,
      'werewolf/roles/idiot/': '',
      'tcg/avalon/manifest.json': '{}', // an art style of the old layout
    });
    const logs: string[] = [];
    const catalog = new AssetCatalog(prod, (l) => logs.push(l), art);
    expect(logs).toEqual([]); // role art reports, it doesn't log as it reads
    const pool = (game: string, asset: string) =>
      catalog.pool(game, asset).map((f) => relative(art, f).split(sep).join('/'));
    // A folder found whatever its case; any name, a non-ASCII one too.
    expect(pool('avalon', 'roles/merlin')).toEqual(['avalon/roles/Merlin/style3_梅林.jfif']);
    // Code-point order (not UTF-16's, which would put 😀 before ～), a batch's pictures in the same pool.
    expect(pool('avalon', 'roles/servant')).toEqual([
      'avalon/roles/servant/Z.png',
      'avalon/roles/servant/a.JPG',
      'avalon/roles/servant/b.png',
      'avalon/roles/servant/tcg/x.jfif',
      'avalon/roles/servant/～.png',
      'avalon/roles/servant/😀.png',
    ]);
    // A reserved role and an extra: read, kept for later.
    expect(pool('avalon', 'roles/goodLancelot')).toEqual(['avalon/roles/goodLancelot/a.png']);
    expect(pool('avalon', 'extras/back')).toEqual(['avalon/extras/back/back.png']);
    expect(pool('werewolf', 'roles/cupid')).toEqual(['werewolf/roles/cupid/c.jfif']);
    // Nothing for a role without pictures, nor for a misspelt folder's role.
    expect(pool('avalon', 'roles/percival')).toEqual([]);
    expect(pool('werewolf', 'roles/wolfKing')).toEqual([]);
    expect(catalog.has('werewolf', 'roles/wolfKing')).toBe(true); // its placeholder
    expect(catalog.report()).toEqual([
      'role art: avalon 2/8 roles (7 pictures), werewolf 1/10 roles (1 picture)',
      '[art] avalon: no picture for percival, assassin, morgana, mordred, oberon, minion — their placeholders are used',
      '[art] werewolf: no picture for witch, hunter, guard, idiot, knight, villager, wolf, wolfKing, whiteWolf — their placeholders are used',
      '[art] kept for later — avalon: roles goodLancelot; extras back; werewolf: roles cupid',
      '[art] avalon/extras/sword: not an extra of avalon (left out)',
      '[art] avalon/pictures: not roles/ or extras/ (left out)',
      '[art] avalon/roles/servant/empty.png: empty (left out)',
      '[art] avalon/roles/servant/fake.jpg: WebP — PNG or JPEG only (left out)',
      '[art] avalon/roles/servant/named.bmp: a PNG named .bmp — .png, .jpg, .jpeg or .jfif only (left out)',
      '[art] avalon/roles/servant/pic.webp: WebP — PNG or JPEG only (left out)',
      '[art] avalon/roles/servant/sketch.psd: not a picture (.psd) (left out)',
      '[art] avalon/roles/servant/tcg/old: a folder inside a batch — one level only (left out)',
      "[art] avalon/roles/stray.png: outside a role's folder (left out)",
      '[art] avalon/roles/梅林: not a role of avalon — did you mean merlin? (left out)',
      '[art] tcg: not a game with role art (left out)',
      '[art] werewolf/roles/wolf_king: not a role of werewolf — did you mean wolfKing? (left out)',
    ]);
    // `art:check --list`: each folder the code knows, its names, and its pictures.
    const listing = catalog.listing();
    expect(listing.slice(0, 4)).toEqual([
      'avalon/roles/merlin 梅林: 1 picture',
      '  Merlin/style3_梅林.jfif',
      'avalon/roles/percival 派西維爾: none',
      'avalon/roles/servant 亞瑟的忠臣: 6 pictures',
    ]);
    expect(listing).toContain('  servant/tcg/x.jfif');
    expect(listing).toContain('avalon/roles/goodLancelot 善良蘭斯洛特 (kept for later): 1 picture');
    expect(listing).toContain('werewolf/extras/badge 警徽 (kept for later): none');
  });

  it('a checkout’s empty folders: every role on its placeholder, said once per game', () => {
    const art = artDir({'README.md': '# art/', 'avalon/roles/merlin/.gitkeep': ''});
    const catalog = new AssetCatalog(prod, () => {}, art);
    expect(catalog.report()).toEqual([
      'role art: avalon 0/8 roles (0 pictures), werewolf 0/10 roles (0 pictures)',
      '[art] avalon: no picture for any role yet — the placeholders are used',
      '[art] werewolf: no picture for any role yet — the placeholders are used',
    ]);
  });

  it('without ART_DIR: the placeholders only, nothing logged, nothing to report', () => {
    const logs: string[] = [];
    const catalog = new AssetCatalog(prod, (l) => logs.push(l), join(tmpdir(), 'boardless-no-art'));
    expect(catalog.artDir).toBeUndefined();
    expect(catalog.report()).toEqual([]);
    expect(catalog.listing()).toEqual([]);
    expect(catalog.pool('avalon', 'roles/merlin')).toEqual([]);
    expect(catalog.file('avalon', 'roles/merlin')).toBeDefined();
    expect(logs).toEqual([]);
  });

  it('every role a game deals keeps a placeholder, so 🖼 is on every role card alike', () => {
    const catalog = new AssetCatalog(prod, () => {});
    // 誰是臥底 has no role art at all (07 §1: a picture would tell a side): no 🖼 on any of its cards.
    for (const def of prod.filter((g) => g.art)) {
      for (const role of def.art!.roles) {
        expect(
          catalog.file(def.module.id, `roles/${role}`),
          `${def.module.id} ${role}`,
        ).toBeDefined();
      }
    }
  });

  it('tells a picture by its bytes', () => {
    expect(sniffImage(PNG)).toBe('png');
    expect(sniffImage(JPEG)).toBe('jpeg');
    expect(sniffImage(WEBP)).toBe('WebP');
    expect(sniffImage(Buffer.from('GIF89a', 'latin1'))).toBe('GIF');
    expect(sniffImage(Buffer.from('\0\0\0\x18ftypheic', 'latin1'))).toBe('HEIC');
    expect(sniffImage(Buffer.from('\0\0\0\x18ftypavif', 'latin1'))).toBe('AVIF');
    expect(sniffImage(PSD)).toBeUndefined();
    expect(sniffImage(new Uint8Array())).toBeUndefined();
  });

  it('sorts by code point', () => {
    expect(['😀', '～', 'a', 'Z', 'é'].sort(byCodePoint)).toEqual(['Z', 'a', 'é', '～', '😀']);
  });
});

describe('a picture through Telegram', () => {
  const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46]);

  function fakeApi() {
    const calls: Array<{photo: unknown; options: Record<string, unknown>}> = [];
    const api = {
      sendPhoto: (_chat: number, photo: unknown, options: Record<string, unknown>) => {
        calls.push({photo, options});
        return Promise.resolve({message_id: 7, photo: [{file_id: 'small'}, {file_id: 'large'}]});
      },
    } as unknown as Api;
    return {api, calls};
  }

  /** A file in a temp folder. */
  function onDisk(name: string, bytes: Buffer): string {
    const dir = mkdtempSync(join(tmpdir(), 'boardless-photo-'));
    dirs.push(dir);
    writeFileSync(join(dir, name), bytes);
    return join(dir, name);
  }

  it('uploads the file once, blurred and protected, then sends it again by Telegram’s id', async () => {
    const {api, calls} = fakeApi();
    const transport = new TelegramTransport(api);
    const file = onDisk('merlin.png', PNG);
    const message = {
      text: '🖼 你的角色',
      photo: {asset: 'roles/merlin', file, spoiler: true},
      protect: true,
      silent: true,
    };
    expect(await transport.send(100, message)).toBe(7);
    await transport.send(100, message);
    expect(calls[0]!.photo).toMatchObject({fileData: file, filename: 'merlin.png'});
    expect(calls[0]!.options).toEqual({
      caption: '🖼 你的角色',
      has_spoiler: true,
      disable_notification: true,
      protect_content: true,
    });
    expect(calls[1]!.photo).toBe('large');
  });

  it('names an upload by its content (Q40): a .jfif goes as <id>.jpg, a PNG named .jpg as <id>.png', async () => {
    expect(uploadName('roles/merlin', onDisk('style3_梅林.jfif', JPEG))).toBe('merlin.jpg');
    expect(uploadName('roles/servant', onDisk('Gemini_Generated_Image_7c6o3f.JPG', PNG))).toBe(
      'servant.png',
    );
    const {api, calls} = fakeApi();
    const file = onDisk('Gemini_Generated_Image_kqieo7kqieo7kqie.jfif', JPEG);
    await new TelegramTransport(api).send(100, {
      text: '🖼',
      photo: {asset: 'roles/wolfKing', file, spoiler: true},
    });
    expect(calls[0]!.photo).toMatchObject({fileData: file, filename: 'wolfKing.jpg'});
  });

  it('fails without naming the file when the picture is gone from disk', async () => {
    const {api, calls} = fakeApi();
    const gone = join(tmpdir(), 'boardless-gone', 'roles', 'merlin', 'x.jfif');
    const sending = new TelegramTransport(api).send(100, {
      text: '🖼',
      photo: {asset: 'roles/merlin', file: gone},
    });
    await expect(sending).rejects.toMatchObject({
      kind: 'failed',
      message: 'the picture is no longer on disk',
    });
    expect(calls).toEqual([]);
  });
});
