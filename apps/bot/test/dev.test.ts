import {mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import type {GameDef} from '@boardless/engine';
import {toyGame} from '@boardless/engine/toy';
import {avalonGame} from '@boardless/game-avalon';
import {werewolfGame} from '@boardless/game-werewolf';
import {afterEach, describe, expect, it} from 'vitest';
import {DevPrefs} from '../src/dev/prefs.js';
import {messages} from '../src/copy/i18n.js';
import {PEOPLE, world, type Person, type World} from './helpers/world.js';

/**
 * The owner's dev tools (16, 2026-10-12: a six-player 狼人殺 restarted some twenty times to be dealt the witch, then
 * killed the first night): 🧪 on the owner's own lobby card — 🎭 a role pinned for every deal, Werewolf's 矛盾 from the
 * start (🛡️ the shield, 🔱 the spear), 🔮 透視 — `/dev role`, `/dev shield`, `/dev spear` and `/dev god`, and 矛盾
 * and 🔮 behind the owner's ⋯ during a game. The games' own tests cover what a pin deals, what the shield refuses and where the
 * fake players aim under the spear.
 */

const {ming, hua, owner} = PEOPLE;
const games = [avalonGame as GameDef, werewolfGame as GameDef, toyGame as GameDef];
const DEV = '🧪 開發工具';

const labels = (w: World, who: Person) =>
  w.buttonsOf(w.transport.pinned(who.id)[0]!).map((b) => b.label);
const card = (w: World, who: Person) => w.pinned(who)[0]!;
/** What a game's card has under it: the ⋯ page, once it is open. */
const more = (w: World, who: Person) => w.buttonsOf(w.transport.last(who.id)!).map((b) => b.label);
/** The roles the table's game dealt, from its log (tests may look). */
const dealt = (w: World, gameId: number): string[] =>
  (JSON.parse(w.store.games.events(gameId)[0]!.payload_json) as {roles: string[]}).roles;
const gameOf = (w: World, who: Person) => w.runner.gameOf(w.tableOf(who)!.id)!;

describe('🧪 on the lobby card', () => {
  it('is on the owner’s own card only, and only with the dev tools on', async () => {
    const w = world({codes: ['4821'], games});
    await w.say(owner, '/new 狼人殺');
    await w.say(ming, '/join 4821');
    expect(labels(w, owner)).toContain(DEV);
    expect(labels(w, ming)).not.toContain(DEV);
    // A card that isn't the host's carries it too.
    const other = world({codes: ['4821'], games});
    await other.say(ming, '/new 阿瓦隆');
    await other.say(owner, '/join 4821');
    expect(labels(other, owner)).toContain(DEV);
    // The toy game takes no pin, has no 矛盾 and no roles to see: fake players alone.
    const toy = world({games});
    await toy.say(owner, '/new toy');
    await toy.tap(owner, DEV);
    expect(labels(toy, owner)).toEqual(['🎲 假玩家 +1', '⬅️ 返回']);
    // The dev tools off (prod's case): nothing, and a 🧪 press from before has expired.
    const off = world({games, config: {devFakePlayers: false}});
    await off.say(owner, '/new 狼人殺');
    expect(labels(off, owner)).not.toContain(DEV);
    expect(await off.pressData(owner, w.find(owner, DEV).data)).toEqual({
      text: messages('zh').buttonExpired(),
    });
  });

  it('seats fake players: one a tap, or as many as the game is usually played with', async () => {
    const w = world({codes: ['4821'], games});
    await w.say(owner, '/new 狼人殺');
    await w.tap(owner, DEV);
    expect(await w.tap(owner, '假玩家 +1')).toEqual({text: '🎲 +1 (2/12)'});
    expect(await w.tap(owner, '補到 9 人')).toEqual({text: '🎲 +7 (9/12)'});
    expect(await w.tap(owner, '補到 12 人')).toEqual({text: '🎲 +3 (12/12)'});
    expect(labels(w, owner).filter((l) => l.includes('補到'))).toEqual([]);
    const seats = w.store.seats.list(w.tableOf(owner)!.id);
    expect(seats.slice(1).every((s) => s.kind === 'fake')).toBe(true);
  });

  it('has expired for anyone but the owner', async () => {
    const w = world({codes: ['4821'], games});
    await w.say(ming, '/new 狼人殺');
    await w.say(owner, '/join 4821');
    const {data} = w.find(owner, DEV);
    expect(await w.pressData(ming, data)).toEqual({text: messages('zh').buttonExpired()});
    expect(await w.pressData(ming, data.replace(':menu', ':sh'))).toEqual({
      text: messages('zh').buttonExpired(),
    });
  });
});

describe('🎭 a pinned role', () => {
  it('opens on the card: the roles at this count, 🎲, 矛盾 and 🔮; a tap pins one, game after game', async () => {
    const w = world({codes: ['4821'], games});
    await w.say(owner, '/new 狼人殺');
    await w.tap(owner, DEV);
    // Fewer than six seated: the roles a six-seat deal hands out, so the owner can pick before the fakes sit.
    expect(card(w, owner)).toContain('（6 人的牌）');
    expect(labels(w, owner)).toEqual([
      '🎲 假玩家 +1',
      '🎲 補到 9 人',
      '預言家',
      '女巫',
      '平民',
      '狼人',
      '🎲 隨機 ✓',
      '🔱 矛',
      '🛡️ 盾',
      '關 ✓',
      '🔮 透視：關',
      '⬅️ 返回',
    ]);
    await w.tap(owner, '女巫');
    expect(labels(w, owner)).toContain('女巫 ✓');
    await w.tap(owner, '返回');
    expect(labels(w, owner)).toContain(DEV);
    expect(card(w, owner)).toContain('🧪 開發：你會拿到 女巫');
    await w.say(owner, '/dev fake 5');
    await w.say(owner, '/go');
    const first = gameOf(w, owner);
    expect(dealt(w, first)[0]).toBe('witch');
    // The log says a seat was pinned, never which role.
    expect(w.logs).toContain(`[dev] 4821 g${first}: seat 1's role pinned`);
    expect(w.logs.filter((l) => l.startsWith('[dev]')).join('\n')).not.toMatch(/witch|女巫/);
    // The rematch deals it again.
    w.runner.abort(first, 'host_ended', w.scheduler.now());
    await w.settle();
    await w.say(owner, '/go');
    expect(dealt(w, gameOf(w, owner))[0]).toBe('witch');
  });

  it('works on the owner’s own card when someone else hosts', async () => {
    const w = world({codes: ['4821'], games});
    await w.say(ming, '/new 狼人殺');
    await w.say(owner, '/join 4821');
    await w.say(owner, '/dev fake 4');
    await w.tap(owner, DEV);
    expect(card(w, owner)).toContain('（6 人的牌）');
    await w.tap(owner, '預言家');
    // The host's card shows none of it.
    expect(card(w, ming)).not.toContain('🧪');
    await w.say(ming, '/go');
    expect(dealt(w, gameOf(w, ming))[1]).toBe('seer');
  });

  it('is typed too: /dev role by either language’s name, a part of one, or off; refused when not in play', async () => {
    const w = world({codes: ['4821'], games});
    await w.say(owner, '/new 狼人殺');
    await w.say(owner, '/dev role');
    expect(w.last(owner)).toContain('🎭 狼人殺：隨機發。可以選：預言家、女巫、平民、狼人。');
    await w.say(owner, '/dev role Witch');
    expect(w.last(owner)).toBe('🎭 狼人殺：開局時你會拿到 女巫（/dev role off 改回隨機）。');
    expect(card(w, owner)).toContain('🧪 開發：你會拿到 女巫');
    await w.say(owner, '/dev role 守衛');
    expect(w.last(owner)).toBe('這局沒有「守衛」。可以選：預言家、女巫、平民、狼人');
    await w.say(owner, '/dev role 預言');
    expect(w.last(owner)).toContain('你會拿到 預言家');
    await w.say(owner, '/dev role off');
    expect(w.last(owner)).toBe('🎲 狼人殺：角色改回隨機發。');
    expect(card(w, owner)).not.toContain('🧪 開發：');
  });

  it('pins an Avalon role the same way', async () => {
    const w = world({codes: ['4821'], games});
    await w.say(owner, '/new 阿瓦隆');
    await w.say(owner, '/dev fake 6');
    await w.say(owner, '/dev role 梅林');
    expect(w.last(owner)).toContain('你會拿到 梅林');
    // Avalon has no 矛盾: the menu has 🔮 but no 🛡️ or 🔱.
    await w.tap(owner, DEV);
    expect(labels(w, owner)).not.toContain('🛡️ 盾');
    expect(labels(w, owner)).toContain('🔮 透視：關');
    await w.say(owner, '/dev shield');
    expect(w.last(owner)).toBe('阿瓦隆沒有矛盾（只有狼人殺有）。');
    await w.say(owner, '/dev spear');
    expect(w.last(owner)).toBe('阿瓦隆沒有矛盾（只有狼人殺有）。');
    await w.tap(owner, '返回');
    await w.say(owner, '/go');
    expect(dealt(w, gameOf(w, owner))[0]).toBe('merlin');
  });
});

describe('矛盾: the shield and the spear (狼人殺)', () => {
  /** Owner (seat 1, host), 小明 (2) and four fakes, the owner's shield on for the next games. */
  async function shieldedTable() {
    const w = world({codes: ['4821'], games});
    await w.say(owner, '/new 狼人殺');
    await w.say(ming, '/join 4821');
    await w.say(owner, '/dev fake 4');
    await w.tap(owner, DEV);
    await w.tap(owner, '🛡️ 盾');
    expect(labels(w, owner)).toContain('🛡️ 盾 ✓');
    await w.tap(owner, '返回');
    expect(card(w, owner)).toContain('🧪 開發：🛡️ 開局：盾');
    await w.say(owner, '/go');
    return {w, table: w.tableOf(owner)!, gameId: gameOf(w, owner)};
  }

  it('starts the owner’s game shielded: 🛡️ on everyone’s card, 矛盾’s buttons behind the owner’s ⋯ alone', async () => {
    const {w, table, gameId} = await shieldedTable();
    // Dealt with the roles (the fake players' night moves follow at once).
    expect(
      w.store.games
        .events(gameId)
        .slice(0, 3)
        .map((e) => e.type),
    ).toEqual(['Dealt', 'StanceSet', 'NightFell']);
    expect(w.logs).toContain(`[dev] 4821 g${gameId}: seat 1 shielded`);
    expect(w.runner.stanceOf(table.id, 1)).toBe('shield');
    for (const p of [owner, ming]) await w.tap(p, '⋯');
    expect(more(w, owner)).toEqual(expect.arrayContaining(['🛡️ 盾 ✓', '🔱 矛', '關']));
    expect(more(w, ming)).not.toContain('🛡️ 盾 ✓');
    expect(w.last(ming)).toContain('🛡️ 1');
    // Off from there, and the mark goes; /dev shield turns it on again.
    expect(await w.tap(owner, /^關/)).toEqual({text: '矛盾關了：和大家一樣'});
    expect(w.runner.stanceOf(table.id, 1)).toBeNull();
    expect(more(w, owner)).toContain('關 ✓');
    expect(w.last(ming)).not.toContain('🛡️');
    await w.say(owner, '/dev shield');
    expect(w.texts(owner)).toContain('🛡️ 盾：別人選不到你');
    expect(w.last(ming)).toContain('🛡️ 1');
    // The spear in its place, from ⋯: one at a time, 🔱 on everyone's card.
    expect(await w.tap(owner, '🔱 矛')).toEqual({text: '🔱 矛：假玩家都衝著你來'});
    expect(w.runner.stanceOf(table.id, 1)).toBe('spear');
    expect(more(w, owner)).toEqual(expect.arrayContaining(['🛡️ 盾', '🔱 矛 ✓', '關']));
    expect(w.last(ming)).toContain('🔱 1');
    expect(w.last(ming)).not.toContain('🛡️');
    await w.say(owner, '/dev spear off');
    expect(w.texts(owner)).toContain('矛盾關了：和大家一樣');
    // The buttons are the owner's: anyone else's press of one has expired.
    expect(await w.pressData(ming, w.find(owner, '🛡️ 盾').data)).toEqual({
      text: messages('zh').buttonExpired(),
    });
  });

  it('follows the owner into another seat (/dev as), and comes back after a restart', async () => {
    const {w, table} = await shieldedTable();
    await w.say(owner, '/dev as 3');
    expect(w.runner.stanceOf(table.id, 1)).toBeNull();
    expect(w.runner.stanceOf(table.id, 3)).toBe('shield');
    await w.tap(owner, '⋯');
    expect(more(w, owner)).toContain('🛡️ 盾 ✓');
    const again = world({store: w.store, scheduler: w.scheduler, transport: w.transport, games});
    again.runner.recover(again.scheduler.now());
    await again.settle();
    expect(again.runner.stanceOf(table.id, 3)).toBe('shield');
    await again.tap(owner, '⋯');
    expect(more(again, owner)).toContain('🛡️ 盾 ✓');
  });

  it('keeps the owner in the game to its end against fake players: no kill, poison, vote or shot takes them', async () => {
    const w = world({codes: ['4821'], games});
    await w.say(owner, '/new 狼人殺');
    await w.say(owner, '/dev fake 8');
    await w.say(owner, '/dev role 平民');
    await w.say(owner, '/dev shield on');
    await w.say(owner, '/go');
    const table = w.tableOf(owner)!;
    const gameId = gameOf(w, owner);
    // The owner plays as a fake would, and time passes: nights end, votes and steps go on.
    for (let i = 0; i < 400 && w.runner.gameOf(table.id) !== undefined; i++) {
      w.runner.autoplay(gameId, 1, i % 5, w.scheduler.now());
      w.scheduler.advance(10_000);
      await w.settle();
    }
    expect(w.runner.gameOf(table.id)).toBeUndefined();
    const events = w.store.games
      .events(gameId)
      .map((e) => JSON.parse(e.payload_json) as {type: string; [key: string]: unknown});
    expect(events.some((e) => e.type === 'GameOver')).toBe(true);
    for (const e of events) {
      if (e.type === 'DawnBroke')
        expect(e.deaths).not.toContainEqual(expect.objectContaining({seat: 1}));
      if (e.type === 'Exiled' || e.type === 'SeatRemoved') expect(e.seat).not.toBe(1);
      if (e.type === 'Shot' || e.type === 'Dueled') expect(e.target).not.toBe(1);
    }
    expect(w.store.games.players(gameId).find((p) => p.seat_no === 1)?.survived).toBe(1);
  });

  it('a whole game with the spear: the owner, the hunter, is killed by the pack the first night — and shoots', async () => {
    const w = world({codes: ['4821'], games});
    await w.say(owner, '/new 狼人殺');
    await w.say(owner, '/dev fake 8');
    await w.say(owner, '/dev role 獵人');
    await w.say(owner, '/dev spear on');
    await w.say(owner, '/go');
    const table = w.tableOf(owner)!;
    const gameId = gameOf(w, owner);
    expect(w.logs).toContain(`[dev] 4821 g${gameId}: seat 1's role pinned, seat 1 speared`);
    // The owner plays as a fake would (their own moves aren't drawn to themselves), and time passes.
    for (let i = 0; i < 400 && w.runner.gameOf(table.id) !== undefined; i++) {
      w.runner.autoplay(gameId, 1, i % 5, w.scheduler.now());
      w.scheduler.advance(10_000);
      await w.settle();
    }
    const events = w.store.games
      .events(gameId)
      .map((e) => JSON.parse(e.payload_json) as {type: string; [key: string]: unknown});
    const dawn = events.find((e) => e.type === 'DawnBroke');
    expect(dawn?.deaths).toContainEqual(expect.objectContaining({seat: 1, cause: 'wolves'}));
    expect(events).toContainEqual(expect.objectContaining({type: 'Shot', seat: 1}));
  });

  it('is a lobby preference before a game: /dev shield and /dev spear, one at a time, and the card says so', async () => {
    const w = world({codes: ['4821'], games});
    await w.say(owner, '/new 狼人殺');
    await w.say(owner, '/dev shield on');
    expect(w.last(owner)).toBe('🛡️ 盾：之後每局開局就開著，遊戲中按 ⋯ 隨時換。');
    expect(card(w, owner)).toContain('🛡️ 開局：盾');
    await w.say(owner, '/dev spear');
    expect(w.last(owner)).toBe('🔱 矛：之後每局開局就開著，遊戲中按 ⋯ 隨時換。');
    expect(card(w, owner)).toContain('🔱 開局：矛');
    expect(card(w, owner)).not.toContain('🛡️ 開局');
    await w.tap(owner, DEV);
    expect(labels(w, owner)).toEqual(expect.arrayContaining(['🛡️ 盾', '🔱 矛 ✓', '關']));
    await w.tap(owner, /^關/);
    expect(card(w, owner)).not.toContain('🧪 開發：');
    await w.tap(owner, '返回');
    await w.say(owner, '/dev 矛');
    expect(card(w, owner)).toContain('🔱 開局：矛');
    await w.say(owner, '/dev shield off');
    expect(w.last(owner)).toBe('矛盾：關。之後的遊戲照常。');
    expect(card(w, owner)).not.toContain('🧪 開發：');
    await w.say(owner, '/dev shield maybe');
    expect(w.last(owner)).toMatch(/^🧪 開發工具/);
    // Not seated anywhere: nothing to set it at.
    await w.say(hua, '/dev shield');
    expect(w.last(hua)).toBe('我不認識這個指令。輸入 /help 看看能做什麼。');
  });
});

describe('🔮 透視', () => {
  /** The roles listed under 🔮, by seat (empty when there are none), on the owner's card once its ⋯ is open. */
  const seen = (w: World): Map<number, string> => {
    const text = w.last(owner);
    const at = text.indexOf('🔮 透視（假玩家）');
    const out = new Map<number, string>();
    if (at < 0) return out;
    for (const line of text.slice(at).split('\n').slice(1)) {
      const m = /^(.+)：(.+)$/.exec(line);
      if (!m) break;
      for (const seat of m[2]!.split('、')) out.set(Number.parseInt(seat, 10), m[1]!);
    }
    return out;
  };

  it('lists every fake player’s role behind the owner’s ⋯ — never a person’s, never the owner’s own', async () => {
    const w = world({codes: ['4821'], games});
    await w.say(owner, '/new 狼人殺');
    await w.say(ming, '/join 4821');
    await w.say(owner, '/dev fake 4');
    await w.say(owner, '/dev god');
    expect(w.last(owner)).toBe('🔮 透視：開。遊戲中按 ⋯，假玩家的身分列在上面。');
    expect(card(w, owner)).toContain('🧪 開發：🔮 透視');
    await w.say(owner, '/go');
    await w.say(owner, '/table');
    expect(w.last(owner)).not.toContain('🔮');
    for (const p of [owner, ming]) await w.tap(p, '⋯');
    const roles = dealt(w, gameOf(w, owner));
    const name = werewolfGame.ui.roleName!;
    expect(seen(w)).toEqual(new Map([3, 4, 5, 6].map((s) => [s, name(roles[s - 1]!, 'zh')])));
    // Nobody else's has it.
    expect(w.last(ming)).not.toContain('🔮');
    // Off during the game: nothing more there.
    await w.say(owner, '/dev god off');
    expect(w.texts(owner)).toContain('🔮 透視：關。');
    expect(w.last(owner)).not.toContain('🔮');
  });

  it('is behind ⋯ on a game’s card (阿瓦隆), set from 🧪’s menu', async () => {
    const w = world({codes: ['4821'], games});
    await w.say(owner, '/new 阿瓦隆');
    await w.say(owner, '/dev fake 4');
    await w.tap(owner, DEV);
    await w.tap(owner, '🔮 透視');
    expect(labels(w, owner)).toContain('🔮 透視：開');
    await w.tap(owner, '返回');
    await w.say(owner, '/go');
    await w.say(owner, '/table');
    expect(w.last(owner)).not.toContain('🔮');
    await w.tap(owner, '⋯');
    const roles = dealt(w, gameOf(w, owner));
    const name = avalonGame.ui.roleName!;
    expect(seen(w)).toEqual(new Map([2, 3, 4, 5].map((s) => [s, name(roles[s - 1]!, 'zh')])));
  });
});

describe('the owner’s dev preferences', () => {
  const dirs: string[] = [];
  afterEach(() => {
    for (const dir of dirs.splice(0)) rmSync(dir, {recursive: true, force: true});
  });

  it('are kept in a file across restarts, and a broken file is a fresh start', () => {
    const dir = mkdtempSync(join(tmpdir(), 'boardless-dev-'));
    dirs.push(dir);
    const file = join(dir, 'dev-prefs.json');
    const logs: string[] = [];
    const prefs = new DevPrefs({file, log: (l) => logs.push(l)});
    expect(prefs.pin(1, 'werewolf')).toBeUndefined();
    prefs.setPin(1, 'werewolf', 'witch');
    prefs.setPin(1, 'avalon', 'merlin');
    prefs.setStance(1, 'spear');
    prefs.setSight(1, true);
    const again = new DevPrefs({file, log: () => {}});
    expect(again.pin(1, 'werewolf')).toBe('witch');
    expect(again.pin(1, 'avalon')).toBe('merlin');
    expect(again.stance(1)).toBe('spear');
    expect(again.sight(1)).toBe(true);
    again.setPin(1, 'werewolf', null);
    expect(JSON.parse(readFileSync(file, 'utf8'))).toEqual({
      '1': {pins: {avalon: 'merlin'}, stance: 'spear', sight: true},
    });
    // A file from 16's first build: `shield: true` is the shield.
    writeFileSync(file, JSON.stringify({'1': {pins: {}, shield: true}}));
    expect(new DevPrefs({file, log: () => {}}).stance(1)).toBe('shield');
    writeFileSync(file, '{not json');
    const broken = new DevPrefs({file, log: (l) => logs.push(l)});
    expect(broken.pin(1, 'avalon')).toBeUndefined();
    expect(logs.some((l) => l.startsWith(`[dev] ${file} ignored`))).toBe(true);
    // No file (the tests): memory only.
    const memory = new DevPrefs({log: () => {}});
    memory.setStance(2, 'shield');
    expect(memory.stance(2)).toBe('shield');
    expect(memory.sight(2)).toBe(false);
  });
});
