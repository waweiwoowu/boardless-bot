import {mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import type {GameDef} from '@boardless/engine';
import {toyGame} from '@boardless/engine/toy';
import {avalonGame, ROLES} from '@boardless/game-avalon';
import {ROLES as WEREWOLF_ROLES, werewolfGame} from '@boardless/game-werewolf';
import type {Api} from 'grammy';
import {afterEach, describe, expect, it} from 'vitest';
import {AssetCatalog} from '../src/assets.js';
import {TelegramTransport} from '../src/telegram/transport.js';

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

describe('art styles (畫風, Q31)', () => {
  it('reads the styles in ART_DIR: their names, their pictures, the default’s for what a style lacks', () => {
    const art = mkdtempSync(join(tmpdir(), 'boardless-art-'));
    dirs.push(art);
    const style = (id: string, files: Record<string, string>, name?: object) => {
      mkdirSync(join(art, id, 'avalon', 'roles'), {recursive: true});
      if (name) writeFileSync(join(art, id, 'style.json'), JSON.stringify({name}));
      const manifest: Record<string, {file: string}> = {};
      for (const [asset, file] of Object.entries(files)) {
        writeFileSync(join(art, id, 'avalon', file), PNG);
        manifest[asset] = {file};
      }
      writeFileSync(join(art, id, 'avalon', 'manifest.json'), JSON.stringify(manifest));
    };
    style('watercolor', {'roles/merlin': 'roles/merlin.png'}, {zh: '水彩', en: 'Watercolour'});
    style('ink', {'roles/assassin': 'roles/assassin.jpg'});
    style('Bad Name', {'roles/merlin': 'roles/merlin.png'});
    mkdirSync(join(art, 'empty'));
    const logs: string[] = [];
    const catalog = new AssetCatalog(
      [avalonGame as GameDef, werewolfGame as GameDef],
      (l) => logs.push(l),
      art,
    );
    // The style's own picture; the default's for one it lacks, and with no style.
    expect(catalog.file('avalon', 'roles/merlin', 'watercolor')).toBe(
      join(art, 'watercolor', 'avalon', 'roles', 'merlin.png'),
    );
    expect(catalog.file('avalon', 'roles/servant', 'watercolor')).toBe(
      catalog.file('avalon', 'roles/servant'),
    );
    expect(catalog.file('avalon', 'roles/merlin', null)).toBe(
      catalog.file('avalon', 'roles/merlin'),
    );
    expect(catalog.file('avalon', 'roles/merlin', 'gone')).toBe(
      catalog.file('avalon', 'roles/merlin'),
    );
    // Only the styles with pictures for the game; a style without style.json is named by its folder.
    expect(catalog.stylesOf('avalon')).toEqual([
      {id: 'ink', name: {zh: 'ink', en: 'ink'}},
      {id: 'watercolor', name: {zh: '水彩', en: 'Watercolour'}},
    ]);
    expect(catalog.stylesOf('werewolf')).toEqual([]);
    expect(catalog.styleName('watercolor', 'en')).toBe('Watercolour');
    expect(catalog.styleCounts()).toEqual([
      {style: 'ink', games: [{game: 'avalon', images: 1}]},
      {style: 'watercolor', games: [{game: 'avalon', images: 1}]},
    ]);
    expect(logs).toEqual([
      `[assets] art style "Bad Name" left out: its folder's name must be a-z, 0-9, - or _ (24 at most)`,
      `[assets] art style empty left out: no game's pictures in it`,
    ]);
    // No ART_DIR on disk: no styles, nothing logged.
    const none: string[] = [];
    expect(
      new AssetCatalog([avalonGame as GameDef], (l) => none.push(l), join(art, 'nope')).stylesOf(
        'avalon',
      ),
    ).toEqual([]);
    expect(none).toEqual([]);
  });
});

describe('a picture through Telegram', () => {
  it('uploads the file once, blurred and protected, then sends it again by Telegram’s id', async () => {
    const calls: Array<{photo: unknown; options: Record<string, unknown>}> = [];
    const api = {
      sendPhoto: (_chat: number, photo: unknown, options: Record<string, unknown>) => {
        calls.push({photo, options});
        return Promise.resolve({message_id: 7, photo: [{file_id: 'small'}, {file_id: 'large'}]});
      },
    } as unknown as Api;
    const transport = new TelegramTransport(api);
    const message = {
      text: '🖼 你的角色',
      photo: {asset: 'roles/merlin', file: '/assets/roles/merlin.png', spoiler: true},
      protect: true,
      silent: true,
    };
    expect(await transport.send(100, message)).toBe(7);
    await transport.send(100, message);
    expect(calls[0]!.photo).toMatchObject({fileData: '/assets/roles/merlin.png'});
    expect(calls[0]!.options).toEqual({
      caption: '🖼 你的角色',
      has_spoiler: true,
      disable_notification: true,
      protect_content: true,
    });
    expect(calls[1]!.photo).toBe('large');
  });
});
