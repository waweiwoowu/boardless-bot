import type {Profile} from '@boardless/ai-protocol';
import type {GameDef} from '@boardless/engine';
import {toyGame} from '@boardless/engine/toy';
import {spyGame} from '@boardless/game-spy';
import {describe, expect, it} from 'vitest';
import {AiError} from '../src/ai/client.js';
import {aiName} from '../src/ai/lobby.js';
import {AiProfiles} from '../src/ai/profiles.js';
import {messages} from '../src/copy/i18n.js';
import {tableCopy} from '../src/tables/copy.js';
import {AiStub, STUB_PROFILES} from './helpers/ai-stub.js';
import {PEOPLE, world, type Person, type World, type WorldOptions} from './helpers/world.js';

/**
 * Adding AI players (0.2.0's N6b, 04 §10): the host's 🤖 AI 玩家 menu on the lobby card — a +1 per AI profile the
 * service offers for the game here, at online tables; the owner's 🎲 in dev — and the profiles' cache.
 */

const {ming, hua, owner} = PEOPLE;
const games = [spyGame as GameDef, toyGame as GameDef];
const copy = tableCopy('zh');
const AI = '🤖 AI 玩家';
const ADD_SPY = '🤖 +1 spy 的穩定 AI';

const labels = (w: World, who: Person) =>
  w.buttonsOf(w.transport.pinned(who.id)[0]!).map((b) => b.label);
const card = (w: World, who: Person) => w.pinned(who)[0]!;
const aiSeats = (w: World, tableId: number) =>
  w.store.seats.list(tableId).filter((s) => s.kind === 'ai');

/** `host` hosting an online table of this game at 4821, 阿華 seated too, with a stub AI service. */
async function online(opts: WorldOptions = {}, command = '/new 誰是臥底', host: Person = ming) {
  const stub = new AiStub();
  const w = world({codes: ['4821'], games, ai: stub, ...opts});
  await w.settle(); // the profiles, asked at boot
  await w.say(host, command);
  await w.tap(host, '設定');
  await w.tap(host, '模式'); // → 線上
  await w.tap(host, '返回');
  await w.say(hua, '/join 4821');
  return {w, stub, table: w.tableOf(host)!};
}

describe('the host’s 🤖 AI 玩家 menu (04 §10)', () => {
  it('seats AI players of the profiles offered, named from their list; everyone’s card says they read the chat', async () => {
    const {w, table} = await online();
    expect(labels(w, ming)).toContain(AI);
    expect(labels(w, hua)).not.toContain(AI);
    expect(card(w, ming)).not.toContain(copy.aiReadsTalk());
    const step = w.store.tables.get(table.id)!.step;
    await w.tap(ming, AI);
    expect(card(w, ming)).toContain(copy.aiMenu());
    expect(labels(w, ming)).toEqual([ADD_SPY, '⬅️ 返回']);
    expect(await w.tap(ming, ADD_SPY)).toEqual({text: '🤖 阿狼 入座（3/12）'});
    expect(await w.tap(ming, ADD_SPY)).toEqual({text: '🤖 小安 入座（4/12）'});
    expect(aiSeats(w, table.id).map((s) => [s.seat_no, s.fake_name, s.ai_profile])).toEqual([
      [3, '🤖 阿狼', 'spy.steady@1'],
      [4, '🤖 小安', 'spy.steady@1'],
    ]);
    // A seat change, as a join is: the step moves, and a ▶️ from before can't start with fewer.
    expect(w.store.tables.get(table.id)!.step).toBe(step + 2);
    for (const who of [ming, hua]) {
      expect(card(w, who)).toContain('3 號 🤖 阿狼');
      expect(card(w, who)).toContain(copy.aiReadsTalk());
    }
    // The menu stays open for the next one; ⬅️ goes back to the card.
    expect(labels(w, ming)).toEqual([ADD_SPY, '⬅️ 返回']);
    await w.tap(ming, '返回');
    expect(labels(w, ming)).toContain(AI);
    // The log names the profile, as a seat's record will (Q71).
    expect(w.logs).toContain('[table] 4821 +1 AI player (spy.steady@1)');
  });

  it('starts a game whose AI seats the service is asked about', async () => {
    const {w, stub, table} = await online();
    await w.tap(ming, AI);
    for (let i = 0; i < 2; i++) await w.tap(ming, ADD_SPY);
    await w.say(ming, '/go');
    expect(w.runner.gameOf(table.id)).toBeDefined();
    // 小明 speaks first (the shuffle reverses the seats): then an AI seat's turn, and the news for the other.
    await w.say(ming, '每天早上都會喝');
    await w.advance(10_000);
    // Only ever about the AI seats, under their profile.
    const seats = aiSeats(w, table.id).map((s) => s.seat_no);
    expect(stub.requests.length).toBeGreaterThan(0);
    for (const r of stub.requests) {
      expect(seats).toContain(r.seat);
      expect(r.profile).toBe('spy.steady');
    }
  });

  it('takes an AI seat away as any seat (👥 → 👢), and never makes one host', async () => {
    const {w, table} = await online();
    await w.tap(ming, AI);
    await w.tap(ming, ADD_SPY);
    await w.tap(ming, '返回');
    await w.tap(ming, '玩家');
    await w.tap(ming, '🤖 阿狼');
    expect(labels(w, ming)).toEqual(['👢 請離開', '⬅️ 返回']);
    await w.tap(ming, '請離開');
    expect(aiSeats(w, table.id)).toEqual([]);
    expect(w.store.audit.recent(1)[0]).toMatchObject({action: 'kick', detail: '4821 seat 3 ai'});
    // A forged 👑 for an AI seat changes nothing.
    await w.tap(ming, '返回');
    await w.tap(ming, AI);
    await w.tap(ming, ADD_SPY);
    const step = w.store.tables.get(table.id)!.step;
    expect(await w.pressData(ming, `h:4821:${step}:t3`).then((a) => a.text)).toBe(
      messages('zh').buttonExpired(),
    );
    expect(w.store.tables.get(table.id)!.host_user_id).toBe(ming.id);
  });

  it('refuses past the table’s seats and past the cap across the bot (AI_MAX_SEATS), with a popup', async () => {
    const capped = await online({config: {aiMaxSeats: 2}});
    await capped.w.tap(ming, AI);
    await capped.w.tap(ming, ADD_SPY);
    await capped.w.tap(ming, ADD_SPY);
    expect(await capped.w.tap(ming, ADD_SPY)).toEqual({text: copy.aiCapReached(2), alert: true});
    expect(aiSeats(capped.w, capped.table.id)).toHaveLength(2);

    const {w, table} = await online();
    await w.tap(ming, AI);
    for (let i = 0; i < 10; i++) await w.tap(ming, ADD_SPY);
    expect(w.store.seats.list(table.id)).toHaveLength(12);
    expect(await w.tap(ming, ADD_SPY)).toEqual({text: copy.tableFull('4821', 12), alert: true});
    // Every name is the table's own: the list's five, then again with a number.
    const names = aiSeats(w, table.id).map((s) => s.fake_name);
    expect(new Set(names).size).toBe(10);
    expect(names.slice(4, 7)).toEqual(['🤖 阿傑', '🤖 阿狼 2', '🤖 小安 2']);
  });

  it('is for the host alone: anyone else’s press has expired, and so has one at another table or mid-game', async () => {
    const {w} = await online();
    const {data} = w.find(ming, AI);
    const expired = {text: messages('zh').buttonExpired()};
    expect(await w.pressData(hua, data)).toEqual(expired);
    expect(await w.pressData(hua, data.replace(':menu', ':p_steady'))).toEqual(expired);
    expect(await w.pressData(ming, data.replace('ai:4821', 'ai:9999'))).toEqual(expired);
    // A profile not offered for this game, or not at all.
    expect(await w.pressData(ming, data.replace(':menu', ':p_trial'))).toEqual(expired);
    expect(await w.pressData(ming, data.replace(':menu', ':p_Bad!'))).toEqual(expired);
    await w.tap(ming, AI);
    await w.tap(ming, ADD_SPY);
    await w.tap(ming, ADD_SPY);
    await w.say(ming, '/go');
    expect(w.tableOf(ming)!.status).toBe('playing');
    expect(await w.pressData(ming, data.replace(':menu', ':p_steady'))).toEqual(expired);
  });

  it('offers a profile only in the environments it lists', async () => {
    const dev = await online({}, '/new toy');
    await dev.w.tap(ming, AI);
    expect(labels(dev.w, ming)).toEqual(['🤖 +1 toy 的穩定 AI', '🤖 +1 試用中的 AI', '⬅️ 返回']);
    const staging = await online({config: {appEnv: 'staging'}}, '/new toy');
    await staging.w.tap(ming, AI);
    expect(labels(staging.w, ming)).toEqual(['🤖 +1 toy 的穩定 AI', '⬅️ 返回']);
  });

  it('isn’t at an in-person table; switched there after AI seats sat, the table can’t start', async () => {
    const stub = new AiStub();
    const w = world({codes: ['4821'], games, ai: stub});
    await w.settle();
    await w.say(ming, '/new 誰是臥底');
    expect(labels(w, ming)).not.toContain(AI);
    await w.tap(ming, '設定');
    await w.tap(ming, '模式'); // → 線上
    await w.tap(ming, '返回');
    await w.tap(ming, AI);
    for (let i = 0; i < 3; i++) await w.tap(ming, ADD_SPY);
    await w.tap(ming, '返回');
    await w.tap(ming, '設定');
    await w.tap(ming, '模式'); // → 面對面
    await w.tap(ming, '返回');
    expect(labels(w, ming)).not.toContain(AI);
    expect(card(w, ming)).toContain(copy.issue(copy.aiOnlineOnly()));
    expect(card(w, ming)).not.toContain(copy.aiReadsTalk());
    expect(await w.tap(ming, '開始遊戲')).toEqual({
      text: copy.cantStartIssue(copy.aiOnlineOnly()),
      alert: true,
    });
    expect(w.runner.gameOf(w.tableOf(ming)!.id)).toBeUndefined();
  });

  it('without an AI service: no 🤖 for a host — but the owner’s, in dev, with 🎲 fake players in one place', async () => {
    const w = world({codes: ['4821'], games});
    await w.say(ming, '/new 誰是臥底');
    expect(labels(w, ming)).not.toContain(AI);
    const dev = world({codes: ['4821'], games});
    await dev.say(owner, '/new 誰是臥底');
    await dev.tap(owner, AI);
    expect(labels(dev, owner)).toEqual(['🎲 假玩家（測試）+1', '⬅️ 返回']);
    expect(await dev.tap(owner, '假玩家')).toEqual({text: '🎲 +1 (2/12)'});
    expect(dev.store.seats.list(dev.tableOf(owner)!.id).map((s) => s.kind)).toEqual([
      'human',
      'fake',
    ]);
    // With the service, at an online table: 🎲 first, then the profiles.
    const both = await online({}, '/new 誰是臥底', owner);
    await both.w.tap(owner, AI);
    expect(labels(both.w, owner)).toEqual(['🎲 假玩家（測試）+1', ADD_SPY, '⬅️ 返回']);
    // The dev tools off (prod's case): no 🎲.
    const prod = await online({config: {devFakePlayers: false}}, '/new 誰是臥底', owner);
    await prod.w.tap(owner, AI);
    expect(labels(prod.w, owner)).toEqual([ADD_SPY, '⬅️ 返回']);
    const fk = prod.w.find(owner, ADD_SPY).data.replace(':p_steady', ':fk');
    expect(await prod.w.pressData(owner, fk)).toEqual({text: messages('zh').buttonExpired()});
  });
});

describe('the AI profiles’ cache', () => {
  const log: string[] = [];
  let now = 0;
  const profiles = (stub: AiStub, appEnv: 'dev' | 'staging' | 'prod' = 'prod') =>
    new AiProfiles({
      client: stub,
      appEnv,
      log: (l) => log.push(l),
      now: () => now,
      timeoutMs: 1_000,
    });

  it('keeps those offered in this environment, names them in the log once, and leaves out a name too long', async () => {
    log.length = 0;
    const stub = new AiStub();
    const long: Profile = {...STUB_PROFILES[0]!, id: `toy.${'a'.repeat(31)}`};
    stub.profileList = [...STUB_PROFILES, long];
    const cache = profiles(stub);
    expect(cache.forGame('toy')).toEqual([]); // asked now, in the background
    await cache.refresh();
    expect(cache.forGame('toy').map((p) => p.id)).toEqual(['toy.steady']);
    expect(cache.find('toy', 'steady')?.version).toBe(1);
    expect(cache.find('toy', 'trial')).toBeUndefined();
    expect(cache.count).toBe(4);
    expect(log).toEqual([
      '[ai] profiles: 4 offered here (toy.steady@1 spy.steady@1 werewolf.steady@1 avalon.steady@1)',
      `[ai] profile toy.${'a'.repeat(31)} left out: its name is too long`,
    ]);
    await cache.refresh();
    expect(log).toHaveLength(2);
  });

  it('keeps the last list through a failure, logged once, and asks again later: 30 s after a failure, else 5 minutes', async () => {
    log.length = 0;
    now = 0;
    const stub = new AiStub();
    const cache = profiles(stub);
    await cache.refresh();
    stub.down = true;
    now = 5 * 60_000;
    cache.freshen();
    await cache.refresh(); // the same call
    expect(cache.failure).toBe(new AiError('unreachable').message);
    expect(cache.forGame('spy')).toHaveLength(1);
    now += 10_000;
    cache.freshen();
    await cache.refresh();
    expect(log.filter((l) => l.includes('failed'))).toEqual([
      '[ai] profiles: the AI service failed (unreachable); kept the last list',
    ]);
    stub.down = false;
    now += 30_000;
    cache.forGame('spy');
    await cache.refresh();
    expect(cache.failure).toBeUndefined();
    expect(log.at(-1)).toMatch(/^\[ai\] profiles: 4 offered here/);
  });
});

describe('an AI seat’s name', () => {
  it('is the profile’s first one the table doesn’t use, then the same again with a number', () => {
    expect(aiName(['阿狼', '小安'], new Set([null, '🤖 阿狼']))).toBe('🤖 小安');
    expect(aiName(['阿狼', '小安'], new Set(['🤖 阿狼', '🤖 小安', '🤖 阿狼 2']))).toBe(
      '🤖 小安 2',
    );
  });
});
