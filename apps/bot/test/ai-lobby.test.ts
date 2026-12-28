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
import {OWNER_ID} from './helpers/config.js';
import {PEOPLE, T0, world, type Person, type World, type WorldOptions} from './helpers/world.js';

/**
 * Adding AI players (0.2.0's N6b, 04 §10; one tap each since 20261225's 04 §2): the host's 🤖 +1 on the card of an
 * online table, a page to choose from where the service offers several for the game here — and the profiles' cache.
 */

const {ming, hua, wang} = PEOPLE;
const games = [spyGame as GameDef, toyGame as GameDef];
const copy = tableCopy('zh');
const ADD = '🤖 +1';
const REMOVE = '🤖 −1';
const FULL = '🤖 已滿';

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
  await w.tap(host, '線上');
  await w.tap(host, '返回');
  await w.say(hua, '/join 4821');
  return {w, stub, table: w.tableOf(host)!};
}

describe('the host’s 🤖 +1 (04 §10)', () => {
  it('seats an AI player a tap, named from the profile’s list; everyone’s card says they read the chat', async () => {
    const {w, table} = await online();
    expect(labels(w, ming)).toContain(ADD);
    expect(labels(w, hua)).not.toContain(ADD);
    expect(card(w, ming)).toContain(copy.onlineTalk());
    expect(card(w, ming)).not.toContain(copy.onlineTalk(true));
    const step = w.store.tables.get(table.id)!.step;
    expect(await w.tap(ming, ADD)).toEqual({text: '🤖 阿狼 入座（3/12）'});
    expect(await w.tap(ming, ADD)).toEqual({text: '🤖 小安 入座（4/12）'});
    expect(aiSeats(w, table.id).map((s) => [s.seat_no, s.fake_name, s.ai_profile])).toEqual([
      [3, '🤖 阿狼', 'spy.steady@1'],
      [4, '🤖 小安', 'spy.steady@1'],
    ]);
    // A seat change, as a join is: the step moves, and a ▶️ from before can't start with fewer.
    expect(w.store.tables.get(table.id)!.step).toBe(step + 2);
    for (const who of [ming, hua]) {
      expect(card(w, who)).toContain('3 🤖 阿狼');
      expect(card(w, who)).toContain(copy.onlineTalk(true));
    }
    // The card stays as it is for the next one.
    expect(labels(w, ming)).toContain(ADD);
    // The log names the profile, as a seat's record will (Q71).
    expect(w.logs).toContain('[table] 4821 +1 AI player (spy.steady@1)');
  });

  it('fills the table in one tap, to the next size the game is usually played at', async () => {
    const {w, table} = await online();
    expect(labels(w, ming)).toContain('🤖 補到 6 人');
    const {data} = w.find(ming, '補到 6 人');
    const step = w.store.tables.get(table.id)!.step;
    expect(await w.tap(ming, '補到 6 人')).toEqual({text: '🤖 4 位 AI 入座（6/12）'});
    expect(aiSeats(w, table.id).map((s) => s.fake_name)).toEqual([
      '🤖 阿狼',
      '🤖 小安',
      '🤖 阿福',
      '🤖 小美',
    ]);
    // One seat change for everyone, however many sat down.
    expect(w.store.tables.get(table.id)!.step).toBe(step + 1);
    expect(w.logs).toContain('[table] 4821 +4 AI players (spy.steady@1)');
    // The same tap again (a double tap) seats nobody.
    expect(await w.pressData(ming, data)).toEqual({});
    expect(aiSeats(w, table.id)).toHaveLength(4);
    // The next sizes, 8 and 12; then the table is full and the button goes.
    expect(await w.tap(ming, '補到 8')).toEqual({text: '🤖 2 位 AI 入座（8/12）'});
    expect(await w.tap(ming, '補到 12')).toEqual({text: '🤖 4 位 AI 入座（12/12）'});
    expect(labels(w, ming).filter((l) => l.includes('補到'))).toEqual([]);
    // Nobody else can press it.
    expect(await w.pressData(hua, data)).toEqual({text: messages('zh').buttonExpired()});
  });

  it('fills with the player prod offers, or the one the host seated here last', async () => {
    const stub = new AiStub();
    // As the AI service lists them: a baseline for dev and staging first.
    stub.profileList = ['baseline', 'steady', 'bold'].map((name) => ({
      ...STUB_PROFILES.find((p) => p.id === 'spy.steady')!,
      id: `spy.${name}`,
      about: {zh: name, en: name},
      environments: name === 'baseline' ? ['dev', 'staging'] : ['dev', 'staging', 'prod'],
    }));
    const {w, table} = await online({ai: stub});
    await w.tap(ming, '補到 6 人');
    const seated = () => aiSeats(w, table.id).map((s) => s.ai_profile);
    expect(new Set(seated())).toEqual(new Set(['spy.steady@1']));
    await w.tap(ming, ADD);
    await w.tap(ming, 'bold');
    await w.tap(ming, '返回');
    await w.tap(ming, '補到 8');
    expect(seated().slice(4)).toEqual(['spy.bold@1', 'spy.bold@1']);
  });

  it('fills as far as the cap across the bot goes, and says how many sat down', async () => {
    const {w, table} = await online({config: {aiMaxSeats: 3}});
    expect(await w.tap(ming, '補到 6 人')).toEqual({text: '🤖 3 位 AI 入座（5/12）'});
    expect(await w.tap(ming, '補到 6')).toEqual({text: copy.aiCapReached(3), alert: true});
    expect(aiSeats(w, table.id)).toHaveLength(3);
  });

  it('needs no buzz for a friend who joins when AI players already make the table enough', async () => {
    const {w} = await online();
    await w.tap(ming, '🤖 補到 6 人');
    await w.say(wang, '4821');
    expect(w.store.seats.list(w.tableOf(ming)!.id)).toHaveLength(7);
    expect(w.texts(ming).filter((text) => text.startsWith('✅ 有'))).toEqual([]);
  });

  it('starts a game whose AI seats the service is asked about', async () => {
    const {w, stub, table} = await online();
    for (let i = 0; i < 2; i++) await w.tap(ming, ADD);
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
    await w.tap(ming, ADD);
    await w.tap(ming, '更多');
    await w.tap(ming, '玩家');
    await w.tap(ming, '🤖 阿狼');
    expect(labels(w, ming)).toEqual(['👢 請離開', '⬅️ 返回']);
    await w.tap(ming, '請離開');
    expect(aiSeats(w, table.id)).toEqual([]);
    expect(w.store.audit.recent(1)[0]).toMatchObject({action: 'kick', detail: '4821 seat 3 ai'});
    // A forged 👑 for an AI seat changes nothing.
    for (let i = 0; i < 2; i++) await w.tap(ming, '返回'); // 👥 → ⋯ → the card
    await w.tap(ming, ADD);
    const step = w.store.tables.get(table.id)!.step;
    expect(await w.pressData(ming, `h:4821:${step}:t3`).then((a) => a.text)).toBe(
      messages('zh').buttonExpired(),
    );
    expect(w.store.tables.get(table.id)!.host_user_id).toBe(ming.id);
  });

  it('takes the one who sat down last away with 🤖 −1, a tap each, and never a person', async () => {
    const {w, table} = await online();
    /** The rows with 🤖: two to a row, +1 first in the last one, wherever 補到 N is. */
    const rows = () =>
      w.transport
        .pinned(ming.id)[0]!
        .message.buttons!.map((row) => row.map((b) => b.label))
        .filter((row) => row.some((label) => label.startsWith('🤖')));
    // Nobody to take away yet.
    expect(rows()).toEqual([[ADD, '🤖 補到 6 人']]);
    await w.tap(ming, ADD);
    await w.tap(ming, ADD);
    // A friend who sits down after them stays.
    await w.say(wang, '4821');
    expect(rows()).toEqual([['🤖 補到 6 人'], [ADD, REMOVE]]);
    expect(labels(w, hua)).not.toContain(REMOVE);
    const {data} = w.find(ming, REMOVE);
    expect(await w.pressData(hua, data)).toEqual({text: messages('zh').buttonExpired()});
    const {step} = w.store.tables.get(table.id)!;
    const sent = w.texts(ming).length;
    expect(await w.tap(ming, REMOVE)).toEqual({text: '🤖 小安 離開了（4/12）'});
    expect(aiSeats(w, table.id).map((s) => s.fake_name)).toEqual(['🤖 阿狼']);
    // A seat change and a kick like any other: the step moves, the record says who, nothing new in the chat.
    expect(w.store.tables.get(table.id)!.step).toBe(step + 1);
    expect(w.store.audit.recent(1)[0]).toMatchObject({action: 'kick', detail: '4821 seat 4 ai'});
    expect(w.texts(ming)).toHaveLength(sent);
    expect(await w.tap(ming, REMOVE)).toEqual({text: '🤖 阿狼 離開了（3/12）'});
    expect(rows()).toEqual([[ADD, '🤖 補到 6 人']]);
    // Tapped once too often: nobody else goes.
    expect(await w.pressData(ming, data)).toEqual({});
    expect(w.store.seats.list(table.id).map((s) => s.user_id)).toEqual([ming.id, hua.id, wang.id]);
    // Nor is it there for the dev tools' 🎲, who are no AI players.
    w.store.seats.addFake(table.id, '🎲 阿福', T0);
    await w.say(ming, '/table');
    expect(rows()).toEqual([[ADD, '🤖 補到 6 人']]);
  });

  it('takes the last seated away whatever their number, and nobody during a game', async () => {
    const {w, table} = await online();
    for (let i = 0; i < 3; i++) {
      await w.tap(ming, ADD);
      await w.advance(1000);
    }
    const {data} = w.find(ming, REMOVE);
    // The start shuffles an online table's seats: here it turns them round, so the last one seated is number 1.
    await w.say(ming, '/go');
    expect(aiSeats(w, table.id)[0]).toMatchObject({seat_no: 1, fake_name: '🤖 阿福'});
    expect(await w.pressData(ming, data)).toEqual({text: messages('zh').buttonExpired()});
    expect(aiSeats(w, table.id)).toHaveLength(3);
    await w.say(ming, '/end');
    await w.tap(ming, '結束');
    // The card is that game's result: 🤖 is on the lobby card, under ⋯.
    await w.tap(ming, '⋯ 更多');
    await w.tap(ming, '返回');
    expect(await w.tap(ming, REMOVE)).toEqual({text: '🤖 阿福 離開了（4/12）'});
    expect(aiSeats(w, table.id).map((s) => s.fake_name)).toEqual(['🤖 小安', '🤖 阿狼']);
  });

  it('refuses past the table’s seats and past the cap across the bot (AI_MAX_SEATS), with a popup', async () => {
    const capped = await online({config: {aiMaxSeats: 2}});
    await capped.w.tap(ming, ADD);
    await capped.w.tap(ming, ADD);
    expect(await capped.w.tap(ming, ADD)).toEqual({text: copy.aiCapReached(2), alert: true});
    expect(aiSeats(capped.w, capped.table.id)).toHaveLength(2);

    const {w, table} = await online();
    for (let i = 0; i < 10; i++) await w.tap(ming, ADD);
    expect(w.store.seats.list(table.id)).toHaveLength(12);
    expect(await w.tap(ming, FULL)).toEqual({text: copy.tableFull('4821', 12), alert: true});
    expect(w.store.seats.list(table.id)).toHaveLength(12);
    // Every name is the table's own: the list's five, then again with a number.
    const names = aiSeats(w, table.id).map((s) => s.fake_name);
    expect(new Set(names).size).toBe(10);
    expect(names.slice(4, 7)).toEqual(['🤖 阿傑', '🤖 阿狼 2', '🤖 小安 2']);
  });

  it('says 🤖 已滿 in place of 🤖 +1 while the table is full, and nothing moves under the finger', async () => {
    const {w} = await online();
    const row = () =>
      w.transport
        .pinned(ming.id)[0]!
        .message.buttons!.find((r) => r.length > 1 && r.some((b) => b.label === REMOVE))!;
    for (let i = 0; i < 9; i++) await w.tap(ming, ADD);
    expect(row().map((b) => b.label)).toEqual([ADD, REMOVE]);
    await w.tap(ming, ADD);
    expect(row().map((b) => b.label)).toEqual([FULL, REMOVE]);
    expect(labels(w, ming)).not.toContain(ADD);
    await w.tap(ming, REMOVE);
    expect(row().map((b) => b.label)).toEqual([ADD, REMOVE]);
    // Full of people alone, it says the same, with nobody to take away.
    const spare = world({codes: ['4821'], games, ai: new AiStub()});
    await spare.settle();
    await spare.say(ming, '/new 誰是臥底');
    await spare.tap(ming, '設定');
    await spare.tap(ming, '線上');
    await spare.tap(ming, '返回');
    for (let i = 0; i < 11; i++) spare.store.seats.addFake(spare.tableOf(ming)!.id, `P${i}`, T0);
    await spare.say(ming, '/table');
    expect(labels(spare, ming).filter((l) => l.includes('🤖'))).toEqual([FULL]);
  });

  it('says 🤖 已滿 on the page of several too, which a full table’s card doesn’t open', async () => {
    const {w} = await online({}, '/new toy');
    await w.tap(ming, ADD);
    for (let i = 0; i < 8; i++) await w.tap(ming, '試用中');
    const page = ['🤖 已滿 toy 的穩定 AI', '🤖 已滿 試用中的 AI', REMOVE, '⬅️ 返回'];
    expect(labels(w, ming)).toEqual(page);
    const full = {text: copy.tableFull('4821', 10), alert: true};
    expect(await w.tap(ming, '試用中')).toEqual(full);
    expect(labels(w, ming)).toEqual(page);
    await w.tap(ming, '返回');
    expect(await w.tap(ming, FULL)).toEqual(full);
    expect(card(w, ming)).not.toBe(copy.aiMenu());
    expect(labels(w, ming)).toContain(FULL);
  });

  it('is for the host alone: anyone else’s press has expired, and so has one at another table or mid-game', async () => {
    const {w} = await online();
    const {data} = w.find(ming, ADD);
    const expired = {text: messages('zh').buttonExpired()};
    expect(await w.pressData(hua, data)).toEqual(expired);
    expect(await w.pressData(ming, data.replace('ai:4821', 'ai:9999'))).toEqual(expired);
    // A profile not offered for this game, or not at all.
    expect(await w.pressData(ming, data.replace(':p_steady', ':p_trial'))).toEqual(expired);
    expect(await w.pressData(ming, data.replace(':p_steady', ':p_Bad!'))).toEqual(expired);
    await w.tap(ming, ADD);
    await w.tap(ming, ADD);
    await w.say(ming, '/go');
    expect(w.tableOf(ming)!.status).toBe('playing');
    expect(await w.pressData(ming, data)).toEqual(expired);
  });

  it('asks which where several are offered, and offers one only in the environments it lists', async () => {
    const dev = await online({}, '/new toy');
    await dev.w.tap(ming, ADD);
    expect(card(dev.w, ming)).toBe(copy.aiMenu());
    expect(labels(dev.w, ming)).toEqual(['🤖 +1 toy 的穩定 AI', '🤖 +1 試用中的 AI', '⬅️ 返回']);
    expect(await dev.w.tap(ming, '試用中')).toEqual({text: '🤖 試試 入座（3/10）'});
    // The page stays open for the next one; ⬅️ goes back to the card.
    expect(labels(dev.w, ming)).toEqual([
      '🤖 +1 toy 的穩定 AI',
      '🤖 +1 試用中的 AI',
      REMOVE,
      '⬅️ 返回',
    ]);
    expect(await dev.w.tap(ming, REMOVE)).toEqual({text: '🤖 試試 離開了（2/10）'});
    expect(labels(dev.w, ming)).toEqual(['🤖 +1 toy 的穩定 AI', '🤖 +1 試用中的 AI', '⬅️ 返回']);
    await dev.w.tap(ming, '試用中');
    await dev.w.tap(ming, '返回');
    expect(card(dev.w, ming)).toContain('3 🤖 試試');
    const staging = await online({config: {appEnv: 'staging'}}, '/new toy');
    expect(await staging.w.tap(ming, ADD)).toEqual({text: '🤖 阿狼 入座（3/10）'});
  });

  it('isn’t at an in-person table; switched there after AI seats sat, the table can’t start', async () => {
    const stub = new AiStub();
    const w = world({codes: ['4821'], games, ai: stub});
    await w.settle();
    await w.say(ming, '/new 誰是臥底');
    expect(labels(w, ming)).not.toContain(ADD);
    await w.tap(ming, '設定');
    await w.tap(ming, '線上');
    await w.tap(ming, '返回');
    for (let i = 0; i < 3; i++) await w.tap(ming, ADD);
    await w.tap(ming, '設定');
    await w.tap(ming, '面對面');
    await w.tap(ming, '返回');
    expect(labels(w, ming)).not.toContain(ADD);
    expect(card(w, ming)).toContain(copy.issue(copy.aiOnlineOnly()));
    expect(card(w, ming)).not.toContain('💬');
    expect(await w.tap(ming, '開始遊戲')).toEqual({
      text: copy.cantStartIssue(copy.aiOnlineOnly()),
      alert: true,
    });
    expect(w.runner.gameOf(w.tableOf(ming)!.id)).toBeUndefined();
    // An old card's "which one?" has nobody to offer here.
    const menu = w.find(ming, REMOVE).data.replace(':less', ':menu');
    expect(await w.pressData(ming, menu)).toEqual({text: messages('zh').buttonExpired()});
    // 🤖 −1 is there, a tap for each one in the way; then the table is as any other in person.
    for (let i = 0; i < 3; i++) await w.tap(ming, REMOVE);
    expect(card(w, ming)).not.toContain(copy.aiOnlineOnly());
    expect(labels(w, ming).filter((l) => l.includes('🤖'))).toEqual([]);
  });

  it('isn’t there without an AI service', async () => {
    const w = world({codes: ['4821'], games});
    await w.say(ming, '/new 誰是臥底');
    await w.tap(ming, '設定');
    await w.tap(ming, '線上');
    await w.tap(ming, '返回');
    expect(labels(w, ming).filter((l) => l.includes('🤖'))).toEqual([]);
    // One who sat down while there was a service can still be taken away.
    w.store.seats.addAi(w.tableOf(ming)!.id, '🤖 阿狼', 'spy.steady@1', T0);
    await w.say(ming, '/table');
    expect(labels(w, ming).filter((l) => l.includes('🤖'))).toEqual([REMOVE]);
    expect(await w.tap(ming, REMOVE)).toEqual({text: '🤖 阿狼 離開了（1/12）'});
  });

  it('leaves only 🤖 −1 while the owner has AI players switched off', async () => {
    const {w} = await online({}, '/new 誰是臥底', {...ming, id: OWNER_ID});
    const owner = {...ming, id: OWNER_ID};
    await w.tap(owner, ADD);
    await w.say(owner, '/admin ai off');
    await w.say(owner, '/table');
    expect(labels(w, owner).filter((l) => l.includes('🤖') || l.includes('補到'))).toEqual([
      REMOVE,
    ]);
    expect(await w.tap(owner, REMOVE)).toEqual({text: '🤖 阿狼 離開了（2/12）'});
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
