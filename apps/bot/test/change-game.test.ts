import type {GameDef, Mode} from '@boardless/engine';
import {toyGame} from '@boardless/engine/toy';
import {avalonGame} from '@boardless/game-avalon';
import {spyGame} from '@boardless/game-spy';
import {werewolfGame} from '@boardless/game-werewolf';
import {describe, expect, it} from 'vitest';
import {AiStub, STUB_PROFILES} from './helpers/ai-stub.js';
import {hanging, mockLlm} from './helpers/llm.js';
import {dealOf, playToEnd, SIX} from './helpers/spy.js';
import {PEOPLE, T0, world, type Person, type World, type WorldOptions} from './helpers/world.js';

/**
 * 🎮 換遊戲 (20261225's 04 §1) through the core: a table plays another game without closing. What stays, whose rules come
 * back, who gives way when the new game seats fewer, the last game still drawn as the game it was, and `/new` typed by
 * the host of an open table.
 */

const {ming, hua, wang, amy, ken, owner} = PEOPLE;
const games = [avalonGame, werewolfGame, spyGame, toyGame] as GameDef[];
const defaults = (game: unknown, mode: Mode) =>
  (game as GameDef).module.settings.defaults(6, mode) as Record<string, unknown>;

/** These people at table 4821, the first its host, playing `game`; online if asked. */
async function seated(
  game: string,
  people: readonly Person[],
  opts: WorldOptions & {online?: boolean} = {},
): Promise<World> {
  const w = world({codes: ['4821'], games, ...opts});
  const [host, ...others] = people;
  await w.say(host!, `/new ${game}`);
  for (const p of others) await w.say(p, '4821');
  if (opts.online) {
    await w.tap(host!, '設定');
    await w.tap(host!, '線上');
    await w.tap(host!, '返回');
  }
  return w;
}

/** The host's two taps: 🎮, then the game. */
async function change(w: World, to: string) {
  await w.tap(ming, '🎮 換遊戲');
  return w.tap(ming, to);
}

/** Someone's lobby card, as it is now. */
function card(w: World, who: Person) {
  const live = w.store.ui.live(who.id, w.tableOf(who)!.id, 'lobby')!;
  return w.transport.get(who.id, live.message_id)!;
}
const text = (w: World, who: Person) => card(w, who).message.text;
const labels = (w: World, who: Person) => w.buttonsOf(card(w, who)).map((b) => b.label);
const seats = (w: World) => w.store.seats.list(w.tableOf(ming)!.id);
const rules = (w: World, who = ming) =>
  JSON.parse(w.tableOf(who)!.settings_json) as Record<string, unknown>;

/** A game this host finished under these rules an evening ago: at a table of its own, or at `tableId`. */
function playedBefore(
  w: World,
  host: Person,
  game: string,
  settings: Record<string, unknown>,
  opts: {mode?: Mode; tableId?: number; ended?: 'finished' | 'aborted'} = {},
) {
  const {store} = w;
  const mode = opts.mode ?? 'in_person';
  w.caller(host); // a user first: the table names them
  const tableId =
    opts.tableId ??
    store.tables.create(
      {code: '7777', gameType: game, mode, hostUserId: host.id, settingsJson: '{}'},
      T0,
    ).id;
  if (opts.tableId === undefined) store.tables.setStatus(tableId, 'closed', T0);
  const {id} = store.games.create(
    {
      tableId,
      gameType: game,
      rulesVersion: 1,
      seed: 'before',
      settingsJson: JSON.stringify(settings),
      mode,
      playerCount: 6,
      startStep: 2,
    },
    T0,
  );
  if (opts.ended === 'aborted') store.games.abort(id, 'host_ended', T0);
  else store.games.finish(id, '{"winners":[1]}', T0);
}

describe('🎮 換遊戲 (20261225 04 §1)', () => {
  it('takes the host two taps and nobody else anything: the table, its code and every seat stay', async () => {
    const w = await seated('誰是臥底', SIX, {online: true});
    await w.tap(ming, '更多');
    await w.tap(ming, '📣 公開');
    await w.tap(ming, '🔒 鎖桌');
    await w.tap(ming, '返回');
    const before = w.tableOf(ming)!;
    const seatsBefore = seats(w);
    const calls = w.transport.calls.length;

    // The page is only the question, not the whole lobby above it.
    expect(await w.tap(ming, '🎮 換遊戲')).toEqual({});
    expect(text(w, ming)).toBe('🎮 換成哪個遊戲？\n桌號和座位都留著。');
    expect(card(w, ming).message.buttons!.map((row) => row.map((b) => b.label))).toEqual([
      ['🏰 阿瓦隆', '🐺 狼人殺'],
      ['🧪 多數決（測試）'],
      ['⬅️ 返回'],
    ]);
    expect(await w.tap(ming, '🐺 狼人殺')).toEqual({text: '🎮 這桌現在玩 🐺 狼人殺'});

    // Only the game, its rules and the step are new.
    expect(w.tableOf(ming)).toEqual({
      ...before,
      game_type: 'werewolf',
      settings_json: expect.any(String),
      step: before.step + 1,
    });
    expect(before).toMatchObject({code: '4821', mode: 'online', public: 1, locked: 1});
    expect(seats(w)).toEqual(seatsBefore);
    for (const p of [hua, wang, owner]) expect(text(w, p)).toMatch(/^🐺 狼人殺｜桌號 4821\n/);
    for (const p of [amy, ken]) expect(text(w, p)).toMatch(/^🐺 Werewolf｜table 4821\n/);
    // Nobody's phone buzzes: every card is edited where it is, once.
    const sent = w.transport.calls.slice(calls);
    expect(sent.every((c) => c.method === 'edit')).toBe(true);
    for (const p of SIX.slice(1)) expect(sent.filter((c) => c.chatId === p.id)).toHaveLength(1);

    expect(w.store.audit.recent()[0]).toMatchObject({
      action: 'game_changed',
      telegram_id: ming.id,
      detail: '4821 spy -> werewolf',
    });
    expect(w.logs).toContain('[table] 4821 game changed: spy -> werewolf');
    // And the new game starts at the same table.
    await w.say(ming, '/go');
    expect(w.store.games.latestOfTable(before.id)).toMatchObject({
      game_type: 'werewolf',
      player_count: 6,
      status: 'playing',
    });
  });

  it('goes back without changing anything', async () => {
    const w = await seated('誰是臥底', [ming, hua]);
    const before = w.tableOf(ming)!;
    await w.tap(ming, '🎮 換遊戲');
    await w.tap(ming, '⬅️ 返回');
    expect(w.tableOf(ming)).toEqual(before);
    expect(text(w, ming)).toMatch(/^🕵️ 誰是臥底｜桌號 4821\n/);
  });

  it('is for the host alone, between games', async () => {
    const w = await seated('誰是臥底', SIX);
    expect(labels(w, ming)).toContain('🎮 換遊戲');
    expect(labels(w, hua)).not.toContain('🎮 換遊戲');
    const press = (who: Person, arg: string) =>
      w.pressData(who, `h:4821:${w.tableOf(ming)!.step}:${arg}`);
    expect(await press(hua, 'to_werewolf')).toEqual({text: '只有房主可以這樣做', alert: true});
    expect(await press(ming, 'to_chess')).toEqual({text: '這個按鈕已過期'});
    await w.say(ming, '/go');
    for (const arg of ['mg', 'to_werewolf']) {
      expect(await press(ming, arg)).toEqual({text: '遊戲中不能這樣做', alert: true});
    }
    expect(w.tableOf(ming)).toMatchObject({game_type: 'spy', status: 'playing'});
  });

  it('isn’t offered by a bot with one game', async () => {
    const w = await seated('toy', [ming, hua], {games: [toyGame as GameDef]});
    expect(labels(w, ming)).not.toContain('🎮 換遊戲');
  });

  it('makes a button from before the change expire: ⚙️’s carry a field’s number in the old game', async () => {
    const w = await seated('誰是臥底', [ming, hua]);
    await w.tap(ming, '設定');
    const old = w.find(ming, '白板').data;
    expect(old).toMatch(/:s1$/);
    await w.tap(ming, '返回');
    await change(w, '狼人殺');
    const before = w.tableOf(ming)!;
    expect(await w.pressData(ming, old)).toEqual({text: '這個按鈕已過期'});
    expect(w.tableOf(ming)).toEqual(before);
  });
});

describe('the rules after a change of game', () => {
  it('are the game’s defaults for the table’s mode the first time', async () => {
    const inPerson = await seated('誰是臥底', [ming, hua]);
    await change(inPerson, '狼人殺');
    expect(rules(inPerson)).toEqual(defaults(werewolfGame, 'in_person'));
    const online = await seated('誰是臥底', [ming, hua], {online: true});
    await change(online, '狼人殺');
    expect(rules(online)).toEqual(defaults(werewolfGame, 'online'));
    expect(rules(online).timers).toBe(true);
  });

  it('are the host’s own from the last time they finished that game: house rules survive the evening', async () => {
    const w = await seated('多數決', [ming, hua, wang]);
    await w.tap(ming, '設定');
    await w.tap(ming, '輪數'); // 3 → 5
    await w.tap(ming, '輪數'); // 5 → 1
    await w.tap(ming, '返回');
    await w.say(ming, '/go');
    for (const p of [ming, hua, wang]) await w.tap(p, '1');
    expect(w.tableOf(ming)!.status).toBe('finished');
    await change(w, '誰是臥底');
    expect(rules(w)).toEqual(defaults(spyGame, 'in_person'));
    await change(w, '多數決');
    expect(rules(w)).toEqual({...defaults(toyGame, 'in_person'), rounds: 1});
  });

  it('come from another evening’s table too, but not from a game ended early nor from another host', async () => {
    const w = await seated('誰是臥底', [ming, hua]);
    const own = {...defaults(werewolfGame, 'in_person'), win: 'all', deadSeeAll: true};
    playedBefore(w, ming, 'werewolf', own);
    playedBefore(w, ming, 'werewolf', {...own, win: 'sides'}, {ended: 'aborted'});
    playedBefore(w, hua, 'werewolf', defaults(werewolfGame, 'in_person'));
    await change(w, '狼人殺');
    expect(rules(w)).toEqual(own);
  });

  it('last played in the other mode: what the host had changed stays, the timers follow the table’s', async () => {
    const w = await seated('誰是臥底', [ming, hua], {online: true});
    playedBefore(w, ming, 'werewolf', {...defaults(werewolfGame, 'in_person'), win: 'all'});
    await change(w, '狼人殺');
    expect(rules(w)).toEqual({...defaults(werewolfGame, 'online'), win: 'all'});
    expect(rules(w).timers).toBe(true);
  });

  it('bring a typed theme back at its own table only: another table may be other people', async () => {
    const theme = {...defaults(spyGame, 'in_person'), blank: true, theme: '我們公司'};
    const same = await seated('狼人殺', [ming, hua]);
    playedBefore(same, ming, 'spy', theme, {tableId: same.tableOf(ming)!.id});
    await change(same, '誰是臥底');
    expect(rules(same)).toEqual(theme);
    const other = await seated('狼人殺', [ming, hua]);
    playedBefore(other, ming, 'spy', theme);
    await change(other, '誰是臥底');
    expect(rules(other)).toEqual({...theme, theme: null});
  });

  it('leave behind what the host was in the middle of: a typed setting, a timer’s value before 不限時', async () => {
    const w = await seated('誰是臥底', [ming, hua], {online: true, wordLlm: mockLlm().llm});
    // The games share their timers' names: 誰是臥底's vote had 45 s before 不限時.
    await w.tap(ming, '設定');
    await w.tap(ming, '時限');
    await w.tap(ming, /^投票 45/);
    expect(rules(w).voteSeconds).toBe(0);
    await w.tap(ming, '返回');
    await w.tap(ming, '題目');
    await w.tap(ming, '自訂主題');
    playedBefore(
      w,
      ming,
      'avalon',
      {...defaults(avalonGame, 'online'), voteSeconds: 0},
      {mode: 'online'},
    );
    expect(w.tables.typingSetting(ming.id)).toBe(true);
    // Straight from the question, as a button still on its way would.
    await w.pressData(ming, `h:4821:${w.tableOf(ming)!.step}:to_avalon`);
    // The wait names a field by its number in the old game's list, as a ⚙️ button does.
    expect(w.tables.typingSetting(ming.id)).toBe(false);
    const before = rules(w);
    await w.say(ming, '京都旅行');
    expect(rules(w)).toEqual(before);
    expect(w.last(ming)).not.toContain('自訂主題');
    // 不限時 pressed again gives 阿瓦隆's own default back, not 誰是臥底's 45 s.
    const vote = avalonGame.module.settings.fields.findIndex((f) => f.key === 'voteSeconds');
    await w.pressData(ming, `h:4821:${w.tableOf(ming)!.step}:s${vote}`);
    expect(rules(w).voteSeconds).toBe(defaults(avalonGame, 'online').voteSeconds);
  });
});

describe('the rules of a new table (20261225 04 §1)', () => {
  it('are the host’s own from last time, and the card says what they changed', async () => {
    const w = world({codes: ['4821', '1234'], games});
    const own = {...defaults(werewolfGame, 'in_person'), win: 'all', deadSeeAll: true};
    playedBefore(w, ming, 'werewolf', own);
    playedBefore(w, ming, 'werewolf', defaults(werewolfGame, 'in_person'), {ended: 'aborted'});
    await w.say(ming, '/new 狼人殺');
    expect(rules(w)).toEqual(own);
    expect(text(w, ming)).toMatch(/\n不同於預設：.+/);
    // Another host's table, and another game of theirs, start from the defaults.
    await w.say(hua, '/new 狼人殺');
    expect(rules(w, hua)).toEqual(defaults(werewolfGame, 'in_person'));
    await w.say(ming, '/leave');
    await w.say(ming, '/new 誰是臥底');
    expect(rules(w)).toEqual(defaults(spyGame, 'in_person'));
  });

  it('take this mode’s defaults for what the host left alone, and never a theme typed at another table', async () => {
    const w = world({codes: ['4821'], games, wordLlm: mockLlm(() => hanging()).llm});
    playedBefore(w, ming, 'spy', {
      ...defaults(spyGame, 'in_person'),
      blank: true,
      theme: '京都旅行',
    });
    await w.say(ming, '/new');
    await w.tap(ming, '線上');
    await w.tap(ming, '誰是臥底');
    expect(rules(w)).toEqual({...defaults(spyGame, 'online'), blank: true});
    expect(text(w, ming)).not.toContain('京都旅行');
  });
});

describe('the last game after a change of game', () => {
  it('is still drawn as the game it was: its name, its record and its words to rate', async () => {
    const w = await seated('誰是臥底', SIX);
    await w.say(ming, '/go');
    const tableId = w.tableOf(ming)!.id;
    const gameId = w.runner.gameOf(tableId)!;
    await playToEnd(w, gameId, dealOf(w, gameId), SIX);
    // ⋯ brings the lobby card under the result: this table's game still.
    await w.tap(ming, '⋯ 更多');
    await w.tap(ming, '返回');
    expect(labels(w, ming)).toEqual(
      expect.arrayContaining(['▶️ 再來一局', '📜 本局紀錄', '🎮 換遊戲']),
    );
    expect(text(w, ming)).toMatch(/\n上一局：🏆 \d 號 /);

    await change(w, '狼人殺');
    // ▶️ starts a game, not another round; the result and the record say whose they are.
    expect(labels(w, ming)).toEqual(expect.arrayContaining(['▶️ 開始遊戲', '📜 上一局紀錄']));
    expect(labels(w, ming)).not.toContain('▶️ 再來一局');
    for (const p of [ming, hua]) {
      expect(text(w, p)).toMatch(/^🐺 狼人殺｜桌號 4821\n/);
      expect(text(w, p)).toMatch(/\n上一局（誰是臥底）：🏆 \d 號 /);
      expect(text(w, p)).toContain('\n🔤 上一局的詞：');
    }
    expect(text(w, amy)).toMatch(/\nLast game \(Who's the Spy\): 🏆 #\d /);
    expect(text(w, hua)).toContain('\n等房主開始');
    expect(await w.tap(hua, '👍 好題')).toEqual({text: '👍 謝謝評分'});
    expect(labels(w, hua)).toContain('👍 好題 ✓');
    await w.tap(hua, '📜 上一局紀錄');
    expect(w.last(hua)).toContain('誰是臥底');

    // Changed back, it is this table's game again.
    await change(w, '誰是臥底');
    expect(labels(w, ming)).toEqual(expect.arrayContaining(['▶️ 再來一局', '📜 本局紀錄']));
    expect(text(w, ming)).toMatch(/\n上一局：🏆 \d 號 /);
  });
});

describe('a new game that seats fewer', () => {
  it('never sends people away: the card says there are too many, and ▶️ waits until it fits', async () => {
    const more = Array.from({length: 6}, (_, i) => ({
      id: 201 + i,
      name: `客人${i + 1}`,
      lang: 'zh-hant',
    }));
    const w = await seated('誰是臥底', [...SIX, ...more]);
    await change(w, '阿瓦隆');
    expect(seats(w)).toHaveLength(12);
    expect(text(w, ming)).toContain('\n面對面・12 人（5–10）\n');
    for (const p of [ming, hua]) expect(text(w, p)).toContain('\n⚠️ 最多 10 人，現在 12 人');
    expect(text(w, amy)).toContain('\n⚠️ 10 players at most, 12 now\n');
    expect(await w.tap(ming, '開始遊戲')).toEqual({
      text: '還不能開始：需要 5–10 人，現在 12 人',
      alert: true,
    });
    await w.say(more[0]!, '/leave');
    expect(text(w, ming)).toContain('⚠️ 最多 10 人，現在 11 人');
    await w.say(more[1]!, '/leave');
    expect(text(w, ming)).not.toContain('⚠️');
    await w.tap(ming, '開始遊戲');
    expect(w.tableOf(ming)).toMatchObject({game_type: 'avalon', status: 'playing'});
  });

  it('sends the seats without a person away first, the last ones seated, and says so until the seats change', async () => {
    const w = await seated('誰是臥底', [ming, hua], {config: {ownerTelegramId: ming.id}});
    await w.say(ming, '/dev fake 10');
    // 小王 sits last, but a person stays.
    await w.say(ming, '/kick 12');
    await w.say(wang, '4821');
    const names = seats(w).map((s) => s.fake_name ?? s.user_id);
    expect(names).toHaveLength(12);
    await change(w, '阿瓦隆');
    expect(seats(w).map((s) => s.fake_name ?? s.user_id)).toEqual([...names.slice(0, 9), wang.id]);
    const said = `👋 ${names[9]}、${names[10]} 離開了：阿瓦隆最多 10 人`;
    for (const p of [ming, hua, wang]) expect(text(w, p)).toContain(`\n${said}`);
    expect(w.logs).toContain(
      '[table] 4821 game changed: spy -> avalon (2 seats without a person left)',
    );
    await w.say(ming, '/kick 9');
    expect(text(w, hua)).not.toContain('離開了：');
  });
});

describe('AI players after a change of game (Q3)', () => {
  /** 小明 (the host) and 阿華 at an online table of `game`, with AI players seated a second apart. */
  async function withAi(game: string, players: readonly string[], opts: WorldOptions = {}) {
    const stub = new AiStub();
    const w = await seated(game, [ming, hua], {online: true, ai: stub, ...opts});
    for (const about of players) {
      await w.advance(1_000);
      const {text: toast} = await w.tap(ming, '🤖 +1');
      if (toast !== undefined) continue;
      await w.tap(ming, about); // several players for this game: it asks which
      await w.tap(ming, '返回');
    }
    return {w, stub};
  }
  const SPY = 'spy 的穩定 AI';
  const ai = (w: World) =>
    seats(w).flatMap((s) => (s.kind === 'ai' ? [[s.fake_name, s.ai_profile]] : []));

  it('the new game’s player of the same name takes each seat over, in the version offered now', async () => {
    const {w, stub} = await withAi('誰是臥底', [SPY, SPY, SPY, SPY]);
    stub.profileList = STUB_PROFILES.map((p) =>
      p.id === 'werewolf.steady' ? {...p, version: 3} : p,
    );
    await w.ai!.profiles.refresh();
    const before = seats(w);
    await w.tap(ming, '🎮 換遊戲');
    expect(text(w, ming)).toBe('🎮 換成哪個遊戲？\n桌號、座位和 AI 都留著。');
    await w.tap(ming, '🐺 狼人殺');
    // Their seats, their names, when they sat: nothing but who plays them.
    expect(ai(w).map(([, profile]) => profile)).toEqual(Array(4).fill('werewolf.steady@3'));
    expect(seats(w).map((s) => ({...s, ai_profile: null}))).toEqual(
      before.map((s) => ({...s, ai_profile: null})),
    );
    expect(text(w, hua)).not.toContain('👋');
    expect(w.logs).toContain(
      '[table] 4821 game changed: spy -> werewolf (4 AI seats: werewolf.steady@3)',
    );
    // The AI service is asked for the new game's player.
    await w.say(ming, '/go');
    await w.advance(60_000);
    expect(new Set(stub.requests.map((r) => `${r.game.type} ${r.profile}`))).toEqual(
      new Set(['werewolf werewolf.steady']),
    );
  });

  it('one the new game has no player of that name for leaves, and every card says so', async () => {
    const {w} = await withAi('toy', ['toy 的穩定 AI', '試用中的 AI', '試用中的 AI']);
    await w.say(amy, '4821');
    expect(ai(w)).toEqual([
      ['🤖 阿狼', 'toy.steady@1'],
      ['🤖 試試', 'toy.trial@1'],
      ['🤖 試試 2', 'toy.trial@1'],
    ]);
    // No other game would keep them all: the page doesn't say that they stay.
    await w.tap(ming, '🎮 換遊戲');
    expect(text(w, ming)).toBe('🎮 換成哪個遊戲？\n桌號和座位都留著。');
    await w.tap(ming, '🕵️ 誰是臥底');
    expect(ai(w)).toEqual([['🤖 阿狼', 'spy.steady@1']]);
    // The seats close up: Amy sat after them.
    expect(seats(w).map((s) => [s.seat_no, s.user_id])).toEqual([
      [1, ming.id],
      [2, hua.id],
      [3, null],
      [4, amy.id],
    ]);
    for (const p of [ming, hua]) {
      expect(text(w, p)).toContain(
        '\n👋 🤖 試試、🤖 試試 2 離開了：誰是臥底現在沒有可以接手的 AI 玩家\n',
      );
    }
    expect(text(w, amy)).toContain(
      "\n👋 🤖 試試, 🤖 試試 2 left: Who's the Spy has no AI player to take over right now\n",
    );
  });

  it('give way first when the new game seats fewer: the last ones seated, wherever the start shuffled them', async () => {
    const {w} = await withAi('誰是臥底', Array<string>(10).fill(SPY));
    await w.say(ming, '/go');
    await w.say(ming, '/end');
    await w.tap(ming, '確定結束');
    const names = seats(w).map((s) => s.fake_name);
    expect(names).toEqual([
      // The world's shuffle turns the order around: the last one seated is at 1.
      '🤖 阿傑 2',
      '🤖 小美 2',
      '🤖 阿福 2',
      '🤖 小安 2',
      '🤖 阿狼 2',
      '🤖 阿傑',
      '🤖 小美',
      '🤖 阿福',
      '🤖 小安',
      '🤖 阿狼',
      null,
      null,
    ]);
    await change(w, '阿瓦隆');
    expect(seats(w).map((s) => s.fake_name)).toEqual(names.slice(2));
    expect(new Set(ai(w).map(([, profile]) => profile))).toEqual(new Set(['avalon.steady@1']));
    for (const p of [ming, hua]) {
      expect(text(w, p)).toContain('\n👋 🤖 阿傑 2、🤖 小美 2 離開了：阿瓦隆最多 10 人\n');
      expect(text(w, p)).not.toContain('⚠️');
    }
    expect(w.logs).toContain(
      '[table] 4821 game changed: spy -> avalon (8 AI seats: avalon.steady@1; 2 seats without a person left)',
    );
    expect(await w.tap(ming, '開始遊戲')).toEqual({});
    expect(w.tableOf(ming)!.status).toBe('playing');
  });

  it('switched off by the owner, they stay as they would without a change', async () => {
    const {w} = await withAi('誰是臥底', [SPY, SPY]);
    await w.say(owner, '/admin ai off');
    await change(w, '狼人殺');
    expect(ai(w)).toEqual([
      ['🤖 阿狼', 'werewolf.steady@1'],
      ['🤖 小安', 'werewolf.steady@1'],
    ]);
  });

  it('the service down since the bot started: nobody to take over, so they leave and the page doesn’t say they stay', async () => {
    const {w} = await withAi('誰是臥底', [SPY, SPY]);
    const down = new AiStub();
    down.down = true;
    const {store, transport, scheduler} = w;
    const again = world({games, ai: down, store, transport, scheduler});
    await again.say(ming, '/table');
    await again.tap(ming, '🎮 換遊戲');
    expect(text(again, ming)).toBe('🎮 換成哪個遊戲？\n桌號和座位都留著。');
    await again.tap(ming, '🐺 狼人殺');
    expect(ai(again)).toEqual([]);
    expect(text(again, hua)).toContain('\n👋 🤖 阿狼、🤖 小安 離開了：狼人殺現在沒有');
  });
});

describe('/new by the host of an open table', () => {
  const ASKED = '🎮 你的牌桌 4821 還開著（🕵️ 誰是臥底）。';
  /** The newest message in someone's chat: its text, and its buttons row by row. */
  const newest = (w: World, who: Person) => {
    const m = w.transport.last(who.id)!;
    return {
      text: m.message.text,
      rows: (m.message.buttons ?? []).map((row) => row.map((b) => b.label)),
    };
  };
  const CLOSE = '🏁 結束這桌，另開一桌';

  it('asks which way: another game here, or this table closed and another opened', async () => {
    // Prod's three games, as players see it.
    const three = {games: [avalonGame, werewolfGame, spyGame] as GameDef[]};
    const w = await seated('誰是臥底', [ming, hua], three);
    const before = w.tableOf(ming)!;
    await w.say(ming, '/new');
    expect(newest(w, ming)).toEqual({
      text: `${ASKED}要換遊戲嗎？\n桌號和座位都留著。`,
      rows: [['🏰 換成阿瓦隆', '🐺 換成狼人殺'], [CLOSE], ['取消']],
    });
    // Asking changes nothing, and neither does 取消.
    expect(await w.tap(ming, '取消')).toEqual({text: '已取消'});
    expect(w.tableOf(ming)).toEqual(before);
    expect(newest(w, ming).text).not.toContain('還開著');
    // In English, by an English host.
    const en = await seated('誰是臥底', [amy, ken], three);
    await en.say(amy, '/new');
    expect(newest(en, amy)).toEqual({
      text: "🎮 Your table 4821 is still open (🕵️ Who's the Spy). Change its game?\nThe code and the seats stay.",
      rows: [
        ['🏰 Change to Avalon'],
        ['🐺 Change to Werewolf'],
        ['🏁 Close it, open another'],
        ['Cancel'],
      ],
    });
  });

  it('changes the game: the question goes, and the host’s card comes again at the bottom', async () => {
    const w = await seated('誰是臥底', [ming, hua]);
    const {id, code} = w.tableOf(ming)!;
    await w.say(ming, '/new');
    expect(await w.tap(ming, '🐺 換成狼人殺')).toEqual({text: '🎮 這桌現在玩 🐺 狼人殺'});
    expect(w.tableOf(ming)).toMatchObject({id, code, game_type: 'werewolf'});
    expect(newest(w, ming).text).toMatch(/^🐺 狼人殺｜桌號 4821\n/);
    expect(w.pinned(ming)).toEqual([expect.stringMatching(/^🐺 狼人殺｜桌號 4821\n/)]);
    expect(w.texts(ming).filter((t) => t.includes('還開著') || t.startsWith('🕵️'))).toEqual([]);
    // Everyone else's card is edited where it is.
    expect(w.transport.messages(hua.id)).toHaveLength(1);
    expect(text(w, hua)).toMatch(/^🐺 狼人殺｜桌號 4821\n/);
  });

  it('closes the table and opens another: with the picker, or with the game that was named', async () => {
    const w = await seated('誰是臥底', [ming, hua], {codes: ['4821', '3706', '5150']});
    const first = w.tableOf(ming)!.id;
    await w.say(ming, '/new');
    expect(await w.tap(ming, CLOSE)).toEqual({});
    expect(w.store.tables.get(first)!.status).toBe('closed');
    expect(w.tableOf(hua)).toBeUndefined();
    expect(w.last(hua)).toBe('🏁 牌桌 4821 已結束，謝謝遊玩！');
    expect(w.texts(ming).some((t) => t.includes('還開著'))).toBe(false);
    expect(newest(w, ming).text).toBe('🎲 開新桌：玩哪個？');
    await w.tap(ming, '🏰 阿瓦隆');
    expect(w.tableOf(ming)).toMatchObject({code: '3706', game_type: 'avalon', status: 'lobby'});

    // Named: only that game is offered, for this table or for the next.
    await w.say(ming, '/new 狼人殺');
    expect(newest(w, ming).rows).toEqual([['🐺 換成狼人殺'], [CLOSE], ['取消']]);
    await w.tap(ming, CLOSE);
    expect(w.tableOf(ming)).toMatchObject({code: '5150', game_type: 'werewolf', status: 'lobby'});
    expect(w.store.tables.open()).toHaveLength(1);
  });

  it('has nothing to change to for the game the table plays, or with one game: only another table', async () => {
    const same = {
      text: `${ASKED}要結束它、另開一桌嗎？所有人都會離開。`,
      rows: [[CLOSE], ['取消']],
    };
    const w = await seated('誰是臥底', [ming, hua]);
    await w.say(ming, '/new 誰是臥底');
    expect(newest(w, ming)).toEqual(same);
    const one = await seated('誰是臥底', [ming, hua], {games: [spyGame as GameDef]});
    await one.say(ming, '/new');
    expect(newest(one, ming)).toEqual(same);
    // A game it doesn't know: said first, then the question with every game.
    await w.say(ming, '/new 橋牌');
    expect(w.texts(ming).at(-2)).toBe('我不認識「橋牌」這個遊戲。');
    expect(newest(w, ming).rows).toHaveLength(5);
  });

  it('is answered by state: someone may have joined since, but a game on, another host or maintenance refuse', async () => {
    const w = await seated('誰是臥底', [ming, hua], {ai: new AiStub(), online: true});
    await w.tap(ming, '🤖 +1');
    await w.say(ming, '/new');
    expect(newest(w, ming).text).toContain('桌號、座位和 AI 都留著。');
    const [toWerewolf, closeIt] = ['🐺 換成狼人殺', CLOSE].map((label) => w.find(ming, label).data);
    // Maintenance: the table isn't closed for one that couldn't be opened.
    await w.say(owner, '/admin pause');
    expect((await w.pressData(ming, closeIt!)).text).toMatch(/^🛠️ 機器人維護中/);
    await w.say(owner, '/admin resume');
    // The seats moved on: the answer still counts.
    await w.say(wang, '4821');
    expect(await w.pressData(ming, toWerewolf!)).toEqual({text: '🎮 這桌現在玩 🐺 狼人殺'});
    expect(seats(w)).toHaveLength(4);
    for (let i = 0; i < 2; i++) await w.tap(ming, '🤖 +1');
    await w.say(ming, '/go');
    for (const data of [toWerewolf!, closeIt!]) {
      expect(await w.pressData(ming, data)).toEqual({text: '遊戲中不能這樣做', alert: true});
      expect(await w.pressData(hua, data)).toEqual({text: '只有房主可以這樣做', alert: true});
    }
    expect(w.tableOf(ming)).toMatchObject({code: '4821', status: 'playing'});
    // During a game, /new says where they are, as ever.
    await w.say(ming, '/new');
    expect(w.texts(ming)).toContain('你已經在牌桌 4821 了（/table 查看，/leave 離開）。');
  });

  it('from a picker opened before the table: the same question', async () => {
    const w = world({codes: ['4821'], games});
    await w.say(ming, '/new');
    const old = w.find(ming, '狼人殺').data;
    await w.say(ming, '/new 誰是臥底');
    await w.say(hua, '4821');
    expect(await w.pressData(ming, old)).toEqual({});
    expect(newest(w, ming).rows).toEqual([['🐺 換成狼人殺'], [CLOSE], ['取消']]);
    expect((await w.pressData(hua, old)).alert).toBe(true);
  });

  it('typed at a result: the question comes under it, then the new game’s card, and everyone’s result stays', async () => {
    const w = await seated('誰是臥底', SIX);
    await w.say(ming, '/go');
    const gameId = w.runner.gameOf(w.tableOf(ming)!.id)!;
    await playToEnd(w, gameId, dealOf(w, gameId), SIX);
    await w.say(ming, '/new 狼人殺');
    expect(w.texts(ming).at(-1)).toMatch(/^🎮 你的牌桌 4821 還開著/);
    await w.tap(ming, '🐺 換成狼人殺');
    for (const p of [ming, hua]) {
      const [result, now] = w.transport.messages(p.id).slice(-2);
      expect(result!.message.text).toMatch(/^🏆 平民贏了！/);
      expect(w.buttonsOf(result!).map((b) => b.label)).toEqual(['📜 復盤']);
      expect(now!.message.text).toMatch(/^🐺 狼人殺｜桌號 4821\n/);
    }
  });
});

describe('a change of game while the table is about to start', () => {
  it('waits: the words of a custom theme are being written, and the game begins when they are ready', async () => {
    const w = await seated('誰是臥底', [ming, hua, wang, amy], {
      wordLlm: mockLlm(() => hanging()).llm,
    });
    await w.tap(ming, '設定');
    await w.tap(ming, '題目');
    await w.tap(ming, '自訂主題');
    await w.say(ming, '京都旅行');
    await w.tap(ming, '返回');
    await w.tap(ming, '開始遊戲');
    const before = w.tableOf(ming)!;
    expect(await change(w, '狼人殺')).toEqual({
      text: '🎲 正在出題，好了就會開始，請稍候',
      alert: true,
    });
    expect(w.tableOf(ming)).toEqual(before);
    w.pool!.stop();
  });
});
