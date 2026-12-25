import {mkdirSync, mkdtempSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import type {GameDef} from '@boardless/engine';
import {toyGame} from '@boardless/engine/toy';
import {avalonGame} from '@boardless/game-avalon';
import {werewolfGame, type RoleId, type WerewolfEvent} from '@boardless/game-werewolf';
import {describe, expect, it} from 'vitest';
import {tableCopy} from '../src/tables/copy.js';
import {PEOPLE, world, type Person, type World} from './helpers/world.js';

/**
 * 狼人殺 through the whole core (P4): the lobby, the dispatch pipeline, the store and the outbox with the memory
 * transport — what the bot runs, minus grammY. The game's own tests cover the rules; these cover what the chats show,
 * what the log says, and the anti-peek kit around a real table.
 */

const {ming, hua, wang, amy, ken, owner} = PEOPLE;
/** Six people, in the order they join: seats 1–6 in person (an online start reverses them). */
const SIX: Person[] = [ming, hua, wang, amy, ken, owner];
const games = [avalonGame as GameDef, werewolfGame as GameDef, toyGame as GameDef];

/** ⚙️'s button that turns the sheriff off (P5): these tests play the core game's first day. */
const NO_SHERIFF = '⭐ 警長';

/**
 * ⚙️'s button that turns the two-part night off (Q27, on by default in person): the tests of the one-part night's
 * details. The two-part night has its own.
 */
const ONE_PART = '🌙 夜晚 › 夜晚兩段';

/** Six people at a 狼人殺 table (4821), started — in person unless `online`. */
async function started(opts: {online?: boolean; settings?: string[]; artDir?: string} = {}) {
  const w = world({
    codes: ['4821'],
    games,
    ...(opts.artDir ? {config: {artDir: opts.artDir}} : {}),
  });
  await w.say(ming, '/new 狼人殺');
  for (const p of SIX.slice(1)) await w.say(p, '/join 4821');
  if (opts.online || opts.settings) {
    await w.tap(ming, '設定');
    if (opts.online) await w.tap(ming, '線上');
    for (const rule of opts.settings ?? []) await w.setRule(ming, rule);
    await w.tap(ming, '返回');
  }
  await w.say(ming, '/go');
  const table = w.tableOf(ming)!;
  const gameId = w.runner.gameOf(table.id)!;
  // Online the seats are shuffled at the start: the test world reverses them.
  const bySeat = opts.online ? [...SIX].reverse() : SIX;
  return {w, table, gameId, roles: dealtRoles(w, gameId), bySeat};
}

/** The dealt roles, read from the log (tests may look; no view shows them early). */
function dealtRoles(w: World, gameId: number): RoleId[] {
  const [first] = w.store.games.events(gameId);
  return (JSON.parse(first!.payload_json) as Extract<WerewolfEvent, {type: 'Dealt'}>).roles;
}

const seatsOf = (roles: readonly RoleId[], test: (r: RoleId) => boolean) =>
  roles.flatMap((r, i) => (test(r) ? [i + 1] : []));

/** The button a seat's night (or vote) prompt shows for `target`: "3 小王". */
const seatButton = (bySeat: readonly Person[], target: number) =>
  `${target} ${bySeat[target - 1]!.name}`;

const tick = async (w: World, ms: number) => {
  w.scheduler.advance(ms);
  await w.settle();
};

/** A night move as a player makes it: the seat's button, then ✅ (the live check, 2026-10-05). */
async function pick(w: World, who: Person, bySeat: readonly Person[], target: number) {
  await w.tap(who, seatButton(bySeat, target));
  await w.tap(who, who.lang === 'en' ? '✅ Confirm' : '✅ 確定');
}

/** These seats play their moves as fake players would, round after round, until none has anything left to do. */
async function autoplayAll(w: World, gameId: number, seats: readonly number[]) {
  for (let round = 0; round < 6; round++) {
    let moved = false;
    for (const seat of seats) {
      if (w.runner.autoplay(gameId, seat, 0, w.scheduler.now()) === 'acted') moved = true;
      await w.settle();
    }
    if (!moved) return;
  }
}

describe('a table of 狼人殺', () => {
  it('describes the setup on the lobby card; the house rules are a submenu of their own', async () => {
    const w = world({codes: ['4821'], games});
    await w.say(ming, '/new 狼人殺');
    const card = () => w.pinned(ming)[0]!;
    expect(card()).toContain('\n6 人時：預言家、女巫、平民×2｜狼人×2\n');
    expect(card()).not.toContain('不同於預設');
    await w.tap(ming, '設定');
    const rows = () =>
      w.transport.pinned(ming.id)[0]!.message.buttons!.map((r) => r.map((b) => b.label));
    const labels = () => rows().flat();
    expect(card()).toBe(
      '⚙️ 狼人殺・1 人\n6 人時：預言家、女巫、平民×2｜狼人×2\n狼人殺光神職或平民就贏',
    );
    // P5: the sheriff, on by default (06 §3), and its switch on ⚙️.
    expect(rows()).toEqual([
      ['線上', '面對面 ✓'],
      ['🎭 角色：標準 ›', '⭐ 警長：選'],
      ['👻 上帝視角：關', '⏱️ 時限：關 ›'],
      ['🌙 夜晚 ›', '📜 規則細節 ›'],
      ['↩️ 恢復預設', '⬅️ 返回'],
    ]);
    await w.tap(ming, '規則細節');
    expect(labels()).toEqual(
      expect.arrayContaining(['同守同救：死亡', '狼人自爆：可以', '競選時自爆：警徽流失']),
    );
    // Two to a row, each label short enough for its half (the owner's live check: one was cut short).
    expect(rows().filter((r) => r.length === 2).length).toBeGreaterThan(4);
    await w.tap(ming, '同守同救'); // dies → survives
    expect(labels()).toContain('同守同救：存活');
    await w.tap(ming, '返回');
    // In person: decoys and a shortest night; online: the timers and 上帝視角.
    await w.tap(ming, '🌙 夜晚');
    expect(labels()).toEqual(
      expect.arrayContaining(['夜晚大家都點：開', '夜晚最短 20 秒', '夜晚兩段：開']),
    );
    await w.tap(ming, '返回');
    await w.tap(ming, '線上');
    expect(labels()).toEqual(expect.arrayContaining(['👻 上帝視角：開', '⏱️ 時限：開 ›']));
    await w.tap(ming, '🌙 夜晚');
    expect(labels()).toContain('夜晚大家都點：關');
    // The card names the one rule the host changed.
    for (let i = 0; i < 2; i++) await w.tap(ming, '返回');
    expect(card()).toContain('\n不同於預設：同守同救 存活\n');
  });

  it('deals: the same role card for everyone; at night the same prompt for everyone, with ✅ and 👁', async () => {
    const {w, roles} = await started();
    for (const p of SIX) {
      const messages = w.transport.messages(p.id);
      const card = messages.find((m) => m.message.text.startsWith('🎭'))!;
      expect(card.message).toMatchObject({protect: true, silent: true});
      const night = w.transport.last(p.id)!;
      expect(night.message.text).toMatch(/^🌙 (第 1 夜|Night 1)/);
      // A buzz: the night prompt is your turn, whatever your role.
      expect(night.message.silent).toBeUndefined();
      expect(w.buttonsOf(night).map((b) => b.label)).toEqual([
        ...SIX.map((x, i) => `${i + 1} ${x.name}`),
        p.lang === 'en' ? '🙅 Nobody' : '🙅 不選',
        p.lang === 'en' ? '✅ Confirm' : '✅ 確定',
        p.lang === 'en' ? '👁 Show my role' : '👁 看身分',
      ]);
    }
    // Everyone reading Chinese sees the very same message: text, buttons and their data.
    const zh = SIX.filter((p) => p.lang !== 'en').map((p) => w.transport.last(p.id)!.message);
    for (const m of zh) expect(m).toEqual(zh[0]);
    // What the pick means is in the popup only.
    const wolf = SIX[roles.indexOf('wolf')]!;
    const popup = await w.tap(wolf, wolf.lang === 'en' ? 'Show my role' : '看身分');
    expect(popup).toMatchObject({alert: true});
    expect(popup.text).toMatch(/你是狼人|You are the Werewolf/);
  });

  it('plays a night in person: picks and ✅ edit the prompts in place, the step stays, the log names no role', async () => {
    const {w, table, gameId, roles, bySeat} = await started({settings: [NO_SHERIFF, ONE_PART]});
    const step = w.tableOf(ming)!.step;
    const wolves = seatsOf(roles, (r) => r === 'wolf');
    const witch = roles.indexOf('witch') + 1;
    const prey = seatsOf(roles, (r) => r === 'villager')[0]!;
    const others = [1, 2, 3, 4, 5, 6].filter((s) => s !== witch && !wolves.includes(s));
    for (const seat of others) await pick(w, bySeat[seat - 1]!, bySeat, prey === seat ? 1 : prey);
    // The first wolf's pick and ✅: only its own prompt changes, and a second tap is refused.
    const first = bySeat[wolves[0]! - 1]!;
    await pick(w, first, bySeat, prey);
    // Confirmed, without whom: the pick is in 👁 only (the review before P6, F6).
    expect(w.last(first)).toMatch(/✅ (已確定（選了誰：按 👁 看）|Confirmed \(whom: see 👁\))/);
    expect(w.buttonsOf(w.transport.last(first.id)!).some((b) => b.label.includes('✓'))).toBe(false);
    expect((await w.tap(first, seatButton(bySeat, 1))).text).toMatch(/已經確定|is confirmed/);
    // The last wolf's ✅ decides: the witch's prompt is edited (no new message: it doesn't buzz), and every
    // prompt says the wolves have decided, like a narrator.
    const witchPerson = bySeat[witch - 1]!;
    const count = w.transport.messages(witchPerson.id).length;
    await pick(w, bySeat[wolves[1]! - 1]!, bySeat, prey);
    expect(w.transport.messages(witchPerson.id)).toHaveLength(count);
    expect(w.last(witchPerson)).toMatch(/🐺 (狼人：已經決定了|The wolves: decided)/);
    expect(w.tableOf(ming)!.step).toBe(step);
    // The witch saves: every pick is in, but dawn waits for the shortest night.
    await pick(w, witchPerson, bySeat, prey);
    expect(w.store.games.events(gameId).map((e) => e.type)).not.toContain('DawnBroke');
    await tick(w, 31_000);
    expect(w.store.games.events(gameId).map((e) => e.type)).toContain('DawnBroke');
    // Dawn is no message of its own (the live check): every chat's day section says it, silently.
    for (const p of SIX) {
      expect(w.texts(p).some((t) => t.startsWith('☀️'))).toBe(false);
      const day = w.transport.messages(p.id).find((m) => m.message.text.startsWith('📊'))!;
      expect(day.message.text).toMatch(/(第 1 夜：平安夜|Night 1: a quiet night)/);
      expect(day.message.silent).toBe(true);
    }
    // Every night move logged the same way, whoever made it: a seat, then NightMove (S6).
    const night = w.logs.filter((l) => / g\d+ seat:\d+ -> /.test(l));
    expect(night.length).toBeGreaterThan(0);
    for (const line of night) expect(line).toMatch(/ -> NightMove$/);
    expect(w.logs).toContainEqual(expect.stringMatching(/ system -> DawnBroke, SpeechesBegan$/));
    expect(table.code).toBe('4821');
  });

  it('plays the two-part night in person: everyone picks, then everyone answers two once the pack decides (Q27)', async () => {
    // The two-account live check: the witch could do nothing until the wolves decided, so hers was the one prompt
    // still open. With the house rule (on by default in person) nobody is the one just waiting.
    const {w, gameId, roles, bySeat} = await started({settings: [NO_SHERIFF]});
    const wolves = seatsOf(roles, (r) => r === 'wolf');
    const witch = roles.indexOf('witch') + 1;
    const prey = seatsOf(roles, (r) => r === 'villager')[0]!;
    const witchPerson = bySeat[witch - 1]!;
    const promptOf = (p: Person) =>
      w.transport.messages(p.id).find((m) => m.message.text.startsWith('🌙'))!;
    expect(promptOf(witchPerson).message.text).toMatch(/每個人都有 3 步|Everyone has 3 steps/);
    // The witch's first pick is a suspect: accepted before the wolves have decided, like anyone's.
    await pick(w, witchPerson, bySeat, prey === 1 ? 2 : 1);
    expect(w.last(witchPerson)).toMatch(
      /第 2、3 步會直接出現在這則訊息裡|Steps 2 and 3 will appear right here/,
    );
    for (const seat of [1, 2, 3, 4, 5, 6].filter((s) => s !== witch && !wolves.includes(s))) {
      await pick(w, bySeat[seat - 1]!, bySeat, prey === seat ? 1 : prey);
    }
    await pick(w, bySeat[wolves[0]! - 1]!, bySeat, prey);
    // The last wolf's ✅: every prompt turns into the second part's first question at once — edited in place (no
    // new message: nothing buzzes), the same words for everyone at that point.
    const counts = SIX.map((p) => w.transport.messages(p.id).length);
    await pick(w, bySeat[wolves[1]! - 1]!, bySeat, prey);
    expect(SIX.map((p) => w.transport.messages(p.id).length)).toEqual(counts);
    const asked = SIX.map((p) => promptOf(p).message.text);
    for (const text of asked) expect(text).toMatch(/第 2／3 步|step 2 of 3/);
    expect(new Set(asked.filter((t) => t.startsWith('🌙 第'))).size).toBe(1);
    // Everyone answers twice — the witch saves the target, then 🙅 to the poison; the others guess.
    for (const p of SIX) {
      const seat = bySeat.indexOf(p) + 1;
      await pick(w, p, bySeat, seat === witch ? prey : prey === 1 ? 2 : 1);
      if (seat === witch) {
        await w.tap(p, p.lang === 'en' ? '🙅 Nobody' : '🙅 不選');
        await w.tap(p, p.lang === 'en' ? '✅ Confirm' : '✅ 確定');
      } else {
        await pick(w, p, bySeat, prey === 1 ? 3 : 1);
      }
    }
    await tick(w, 31_000);
    const types = w.store.games.events(gameId).map((e) => e.type);
    expect(types).toContain('DawnBroke');
    // Saved: a quiet night. And every move logged alike, whatever it was (S6).
    for (const p of SIX) {
      const day = w.transport.messages(p.id).find((m) => m.message.text.startsWith('📊'))!;
      expect(day.message.text).toMatch(/(第 1 夜：平安夜|Night 1: a quiet night)/);
    }
    for (const line of w.logs.filter((l) => / g\d+ seat:\d+ -> /.test(l))) {
      expect(line).toMatch(/ -> NightMove$/);
    }
    expect(types.filter((t) => t === 'NightMove')).toHaveLength(6 * 3 * 2);
  });

  it('lets the last wolf to confirm break a tie: 👁 names it, and nothing is logged', async () => {
    const {w, gameId, roles, bySeat} = await started();
    const [a, b] = seatsOf(roles, (r) => r === 'wolf').map((s) => bySeat[s - 1]!);
    const villagers = seatsOf(roles, (r) => r === 'villager');
    await pick(w, a!, bySeat, villagers[0]!);
    // The second (last) wolf picks someone else: ✅ would tie, so it is refused — a popup, and no log line. In
    // person the popup is the one anyone gets for a secret refusal; 👁 says why (the review before P6, F7).
    await w.tap(b!, seatButton(bySeat, villagers[1]!));
    const logged = w.logs.length;
    const popup = await w.tap(b!, b!.lang === 'en' ? '✅ Confirm' : '✅ 確定');
    expect(popup).toEqual({
      text: tableCopy(b!.lang === 'en' ? 'en' : 'zh').secretRefusal(),
      alert: true,
    });
    expect(w.logs.slice(logged).some((l) => / rejected|wolf_tie/.test(l))).toBe(false);
    expect(w.store.games.events(gameId).at(-1)!.type).toBe('NightMove');
    const peek = () => w.tap(b!, b!.lang === 'en' ? 'Show my role' : '看身分');
    expect((await peek()).text).toMatch(/^⛔ .*(平票|tie)/);
    // 👁 again shows the pack's picks, the confirmed one ✓: joining it decides.
    expect((await peek()).text).toContain('✓');
    await pick(w, b!, bySeat, villagers[0]!);
    expect(w.last(a!)).toMatch(/🐺 (狼人：已經決定了|The wolves: decided)/);
  });

  it('words a secret refusal alike for everyone in person, its reason in 👁 once; online, the game’s own words', async () => {
    const {w, roles, bySeat} = await started({settings: [ONE_PART]});
    const witch = bySeat[roles.indexOf('witch')]!;
    const seerSeat = roles.indexOf('seer') + 1;
    const seer = bySeat[seerSeat - 1]!;
    const zhOf = (p: Person) => tableCopy(p.lang === 'en' ? 'en' : 'zh');
    const logged = w.logs.length;
    // The witch taps before the wolves have decided; the seer taps their own seat: the same alert, on any phone.
    const early = await w.tap(witch, seatButton(bySeat, 1));
    const self = await w.tap(seer, seatButton(bySeat, seerSeat));
    expect(early).toEqual({text: zhOf(witch).secretRefusal(), alert: true});
    expect(self).toEqual({text: zhOf(seer).secretRefusal(), alert: true});
    expect(w.logs.slice(logged).filter((l) => l.includes('rejected'))).toEqual([]);
    // 👁, opened on purpose: the reason once, then the role again.
    const peek = (p: Person) => w.tap(p, p.lang === 'en' ? 'Show my role' : '看身分');
    expect((await peek(witch)).text).toMatch(/^⛔ .*(狼人還沒決定|haven’t decided)/);
    expect((await peek(witch)).text).toMatch(/你是女巫|You are the Witch/);
    expect((await peek(seer)).text).toMatch(/^⛔ .*(不能查驗自己|can't check yourself)/);
    // Online, nobody looks over a shoulder: the game's own words.
    const online = await started({online: true});
    const onlineSeer = online.roles.indexOf('seer') + 1;
    const who = online.bySeat[onlineSeer - 1]!;
    expect((await online.w.tap(who, seatButton(online.bySeat, onlineSeer))).text).toMatch(
      /不能查驗自己|can't check yourself/,
    );
  });

  it('keeps the host’s 🔔 and ⏭️ alike all night, whoever is still to act; ⏭️ after a grace (14 F2, F5, Q21)', async () => {
    const {w, gameId, roles, bySeat} = await started({settings: [NO_SHERIFF, ONE_PART]});
    const controls = () => w.buttonsOf(w.transport.pinned(ming.id)[0]!).map((b) => b.label);
    const atNightfall = controls();
    expect(atNightfall).toEqual(['🔔 提醒', '⏭️ 略過', '🏁 結束本局']);
    // 🔔 says no number, and neither does the log (R20).
    const logged = w.logs.length;
    expect(await w.tap(ming, '提醒')).toEqual({text: '🔔 已提醒還沒確定的玩家'});
    expect(w.logs.slice(logged)).toContain('[table] 4821 host reminded');
    // ⏭️'s grace: the shortest night plus 30 s — or 20 s after a 🔔 of this night.
    expect((await w.tap(ming, '略過')).text).toBe(tableCopy('zh').skipTooSoon(50, 20));
    await tick(w, 20_000);
    // Everyone moves, the wolves first and the witch last: the night is complete, nobody is awaited.
    const witch = roles.indexOf('witch') + 1;
    const wolves = seatsOf(roles, (r) => r === 'wolf');
    const prey = seatsOf(roles, (r) => r === 'villager')[0]!;
    const rest = [1, 2, 3, 4, 5, 6].filter((s) => !wolves.includes(s) && s !== witch);
    for (const s of [...wolves, ...rest, witch]) {
      await pick(w, bySeat[s - 1]!, bySeat, s === prey ? (s % 6) + 1 : prey);
    }
    expect(w.runner.awaited(gameId)).toEqual([]);
    expect(w.store.games.events(gameId).map((e) => e.type)).not.toContain('DawnBroke');
    // The host can't tell: the same buttons, the same question, and a skip that applies nothing answers alike.
    expect(controls()).toEqual(atNightfall);
    await w.tap(ming, '略過');
    expect(w.last(ming)).toMatch(/^⏭️ 略過：還沒按確定的人，選好的就算數/);
    const events = w.store.games.events(gameId).length;
    expect(await w.tap(ming, '確定略過')).toEqual({});
    expect(w.store.games.events(gameId)).toHaveLength(events);
    expect(w.texts(ming).some((t) => t.startsWith('⏭️ 略過'))).toBe(false);
    // Dawn has no skip to tell: nothing was skipped.
    await tick(w, 31_000);
    const day = w.transport.messages(hua.id).find((m) => m.message.text.startsWith('📊'))!;
    expect(day.message.text).not.toContain('⏭️');
    // By day the controls follow whom the game awaits again (public): the dead player's step.
    expect(controls()).toEqual(['🔔 提醒', '⏭️ 略過', '🏁 結束本局']);
    expect(await w.tap(ming, '提醒')).toEqual({text: '🔔 已提醒 1 位玩家'});
  });

  it('runs the day: a death’s step, speeches round the table, the vote with ✅ — by tap, not by typing', async () => {
    const {w, gameId, roles, bySeat} = await started({settings: [NO_SHERIFF]});
    const wolves = seatsOf(roles, (r) => r === 'wolf');
    const prey = seatsOf(roles, (r) => r === 'villager')[0]!;
    // Nobody but the wolves acts: the host's ⏭️ gives everyone still awaited their default — the witch included,
    // whose turn opened with the wolves' decision — and the question names nobody.
    for (const wolf of wolves) await pick(w, bySeat[wolf - 1]!, bySeat, prey);
    // Not at once (Q21): the night's ⏭️ waits for the shortest night (20 s) plus 30 s, and the popup says so.
    expect(await w.tap(ming, '略過')).toEqual({
      text: tableCopy('zh').skipTooSoon(50, 20),
      alert: true,
    });
    await tick(w, 50_000);
    // The question says what it really does (F4): a pick made stands, and the witch still gets her turn.
    const question =
      '⏭️ 略過：還沒按確定的人，選好的就算數，沒選的今晚不行動；狼人若還沒決定，以已選的為準（女巫之後仍有她的回合）。\n' +
      '天亮時會告訴大家房主略過了夜晚（不說是誰）。';
    await w.tap(ming, '略過');
    expect(w.last(ming)).toBe(question);
    await w.tap(ming, '確定略過');
    expect(w.runner.awaited(gameId)).toEqual([]);
    // The question goes once answered: no "好的。" left behind (the owner's live check).
    expect(w.texts(ming)).not.toContain(question);
    await tick(w, 31_000);
    // Dawn tells everyone the host skipped the night, naming nobody (F5).
    for (const p of SIX) {
      const day = w.transport.messages(p.id).find((m) => m.message.text.startsWith('📊'))!;
      expect(day.message.text).toMatch(
        /⏭️ (房主略過了夜晚|The host skipped the rest of the night)/,
      );
    }
    const dead = bySeat[prey - 1]!;
    // The dead player's step: the same for everyone, last words on the first night.
    expect(w.last(dead)).toMatch(/^💀 (你出局了。|You are out\.)/);
    expect(w.last(dead)).toMatch(/💬 (遺言時間|Your last words)/);
    await w.tap(dead, dead.lang === 'en' ? 'Done' : '結束');
    // Speeches clockwise from the seat after the dead one.
    const speaking = () =>
      w.store.games.events(gameId).filter((e) => e.type === 'SpeechEnded').length;
    for (let i = 0; i < 5; i++) {
      const speaker = bySeat.find((p) => /^🗣️ (輪到你發言|Your turn to speak)/.test(w.last(p)))!;
      // Seat prey + 1 first, then on round the table (the dead seat left out).
      expect(speaker).toBe(bySeat[(prey + i) % 6]);
      if (i === 0) {
        // Typing isn't a move any more (the owner's live check): the speech goes on, and its button comes back
        // to the bottom.
        await w.say(speaker, speaker.lang === 'en' ? 'done' : '說完了');
        expect(speaking()).toBe(0);
        expect(w.last(speaker)).toMatch(/^🗣️ (輪到你發言|Your turn to speak)/);
      }
      await w.tap(speaker, speaker.lang === 'en' ? 'Done' : '結束發言');
    }
    expect(speaking()).toBe(5);
    // The vote: everyone alive taps the seat, then ✅; a typed seat number isn't a vote.
    const voters = bySeat.filter((_, i) => i + 1 !== prey);
    const target = wolves[0]!;
    await w.say(voters[0]!, String(target));
    expect(w.store.games.events(gameId).at(-1)!.type).toBe('VoteBegan');
    for (const p of voters) await pick(w, p, bySeat, target);
    // The day section, edited in place: the night's death above, the vote seat by seat below it.
    const section = w.texts(ming).find((t) => t.startsWith('📊 第 1 天的結果'))!;
    expect(section).toContain(`🌙 第 1 夜出局：${prey} 號 ${bySeat[prey - 1]!.name}`);
    expect(section).toContain(`→ ${target} 號 ${bySeat[target - 1]!.name} 被放逐`);
    expect(w.last(bySeat[target - 1]!)).toMatch(/^💀/);
  });

  it('lets the wolves talk among themselves at night online, and nobody else', async () => {
    const {w, roles, bySeat} = await started({online: true});
    const [a, b] = seatsOf(roles, (r) => r === 'wolf').map((s) => bySeat[s - 1]!);
    await w.say(a!, '刀 3 號');
    expect(w.last(b!)).toMatch(/^🐺 (狼人|Wolves) .+[：:] ?刀 3 號$/);
    const villager = bySeat[seatsOf(roles, (r) => r === 'villager')[0]! - 1]!;
    await w.say(villager, 'hello');
    expect(w.last(villager)).toMatch(/💬 (現在不能聊天。|You can't talk right now\.)/);
  });

  it('keeps a night across a restart: the picks stay, and dawn still comes', async () => {
    const {w, gameId, roles, bySeat} = await started({settings: [NO_SHERIFF, ONE_PART]});
    const wolves = seatsOf(roles, (r) => r === 'wolf');
    await w.tap(bySeat[wolves[0]! - 1]!, seatButton(bySeat, 1));
    w.runner.stop();
    const again = world({store: w.store, scheduler: w.scheduler, transport: w.transport, games});
    expect(again.runner.recover(again.scheduler.now())).toEqual({resumed: 1, ended: 0});
    await again.settle();
    // Everyone's prompt is there again; the first wolf's pick is still in, unconfirmed: ✅ works after the restart.
    const first = bySeat[wolves[0]! - 1]!;
    expect(again.last(first)).toMatch(/已選：1 號|Picked: #1/);
    await again.tap(first, first.lang === 'en' ? '✅ Confirm' : '✅ 確定');
    // Everyone else plays as a fake would — the other wolf joins the confirmed pick, and the witch's turn opens
    // when the pack has decided.
    await autoplayAll(
      again,
      gameId,
      [1, 2, 3, 4, 5, 6].filter((s) => s !== wolves[0]),
    );
    expect(again.runner.awaited(gameId)).toEqual([]);
    again.scheduler.advance(31_000);
    await again.settle();
    expect(again.store.games.events(gameId).map((e) => e.type)).toContain('DawnBroke');
  });
});

/**
 * The owner does what the game waits for from their seat (the game's own move: a pick, then ✅), and time passes
 * otherwise — also while their move waits on the fakes (a wolf waits for the pack's picks).
 */
async function playThrough(w: World, gameId: number, seat: () => number): Promise<void> {
  for (let i = 0; i < 600 && w.store.games.get(gameId)!.status === 'playing'; i++) {
    const acted =
      w.runner.awaited(gameId).includes(seat()) &&
      w.runner.autoplay(gameId, seat(), 0, w.scheduler.now()) === 'acted';
    if (acted) await w.settle();
    else await tick(w, 31_000);
  }
}

describe('online through the core (the review before P6, C5)', () => {
  it('times the night: only the roles act, a halfway reminder, the witch’s turn as a new message, defaults', async () => {
    const {w, gameId, roles, bySeat} = await started({online: true, settings: [NO_SHERIFF]});
    const at = (r: RoleId) => roles.indexOf(r) + 1;
    const person = (s: number) => bySeat[s - 1]!;
    const nightPrompts = (s: number) =>
      w.transport
        .messages(person(s).id)
        .filter((m) => !m.deleted && /^🌙 (第 1 夜|Night 1)/.test(m.message.text));
    const wolves = seatsOf(roles, (r) => r === 'wolf');
    const villagers = seatsOf(roles, (r) => r === 'villager');
    // Online only who can act gets a night prompt (no decoys): the seer and the wolves — the witch not yet.
    for (const s of [at('seer'), ...wolves]) expect(nightPrompts(s)).toHaveLength(1);
    for (const s of [at('witch'), ...villagers]) expect(nightPrompts(s)).toHaveLength(0);
    // Halfway through the night's minute, the awaited get their prompt again (it buzzes); the log says no number.
    const seerPrompt = nightPrompts(at('seer'))[0]!.id;
    await tick(w, 30_000);
    expect(w.logs).toContain(`[game] 4821 g${gameId} reminded (night)`);
    expect(w.transport.get(person(at('seer')).id, seerPrompt)!.deleted).toBe(true);
    expect(nightPrompts(at('seer'))).toHaveLength(1);
    // The wolves decide: the witch's turn comes as a new message in her chat alone (she had no prompt to edit).
    const witch = person(at('witch'));
    const before = w.transport.messages(witch.id).length;
    for (const s of wolves) await pick(w, person(s), bySeat, villagers[0]!);
    expect(w.transport.messages(witch.id)).toHaveLength(before + 1);
    expect(w.transport.last(witch.id)!.message.text).toMatch(/^🌙 (第 1 夜|Night 1)/);
    expect(w.transport.last(witch.id)!.message.text).toMatch(/⏰/);
    // Nobody else moves: at the deadline the night's defaults apply, and dawn follows at once online.
    await tick(w, 30_000);
    const events = w.store.games.events(gameId).map((e) => e.type);
    expect(events).toContain('DefaultsApplied');
    expect(events).toContain('DawnBroke');
    // The night's dead has last words: what they type reaches everyone; the living can't talk meanwhile.
    const dead = person(villagers[0]!);
    expect(w.last(dead)).toMatch(/^💀/);
    await w.say(dead, 'I was only a villager');
    for (const p of bySeat.filter((x) => x !== dead)) {
      expect(w.last(p)).toContain('I was only a villager');
    }
    const living = person(at('seer'));
    await w.say(living, 'hello?');
    expect(w.last(living)).toBe(tableCopy(living.lang === 'en' ? 'en' : 'zh').cantTalkNow());
    // Afterwards the dead talk only among the dead: nobody living reads it.
    await w.tap(dead, dead.lang === 'en' ? 'Done' : '結束');
    w.scheduler.advance(1000);
    await w.say(dead, 'still here');
    for (const p of bySeat.filter((x) => x !== dead)) {
      expect(w.texts(p).some((t) => t.includes('still here'))).toBe(false);
    }
  });
});

describe('restarts at P5’s stages (the review before P6, C7)', () => {
  /** The bot dies and comes back on the same database and chats; the game must resume as it was. */
  async function restart(w: World): Promise<World> {
    w.runner.stop();
    const again = world({store: w.store, scheduler: w.scheduler, transport: w.transport, games});
    expect(again.runner.recover(again.scheduler.now())).toEqual({resumed: 1, ended: 0});
    await again.settle();
    return again;
  }
  const en = (p: Person) => p.lang === 'en';

  it('resumes a held dawn mid-election with ⚡ open, then a dead sheriff’s badge step', async () => {
    let {w, gameId, roles, bySeat} = await started({settings: [ONE_PART]});
    const [ming1, hua2] = [bySeat[0]!, bySeat[1]!];
    // Night 1: the wolves kill seat 1; the witch says no to both potions; everyone else as a fake would.
    const wolves = seatsOf(roles, (r) => r === 'wolf');
    const witch = roles.indexOf('witch') + 1;
    for (const s of wolves) await pick(w, bySeat[s - 1]!, bySeat, 1);
    const witchPerson = bySeat[witch - 1]!;
    for (let i = 0; i < 2; i++) {
      await w.tap(witchPerson, en(witchPerson) ? '🙅 Nobody' : '🙅 不選');
      await w.tap(witchPerson, en(witchPerson) ? '✅ Confirm' : '✅ 確定');
    }
    await autoplayAll(
      w,
      gameId,
      [1, 2, 3, 4, 5, 6].filter((s) => !wolves.includes(s) && s !== witch),
    );
    await tick(w, 31_000);
    expect(w.store.games.events(gameId).at(-1)?.type).toBe('ElectionBegan');
    // The election, the night's deaths held: seat 1 runs; seat 2 opens ⚡.
    await w.tap(ming1, '上警');
    await w.tap(ming1, '✅ 確定');
    await w.tap(hua2, '發動技能');
    expect(w.last(hua2)).toContain('↩️ 返回');
    w = await restart(w);
    expect(w.pinned(hua2)[0]).toContain('（昨晚的死訊，選完警長再公布）');
    expect(w.pinned(hua2)[0]).toMatch(/🔄 已恢復/);
    expect(w.texts(ming1)).toContainEqual(expect.stringContaining('✅ 你選了：🙋 上警'));
    expect(w.last(hua2)).toContain('↩️ 返回');
    await w.tap(hua2, '返回');
    // Nobody else runs: seat 1 is elected alone, and then the held night is told — seat 1 died: the badge first.
    for (const p of bySeat.slice(1)) {
      await w.tap(p, en(p) ? 'Don’t run' : '不上警');
      await w.tap(p, en(p) ? '✅ Confirm' : '✅ 確定');
    }
    const types = () => w.store.games.events(gameId).map((e) => e.type);
    expect(types()).toContain('DawnBroke');
    expect(types().at(-1)).toBe('BadgeBegan');
    w = await restart(w);
    expect(w.last(ming1)).toMatch(/^⭐ 你的警徽/);
    await w.tap(ming1, seatButton(bySeat, 2));
    await w.tap(ming1, '✅ 確定');
    expect(types()).toContain('BadgeMoved');
    expect(w.pinned(hua2)[0]).toMatch(/2 號 阿華.*⭐ 警長/);
  });
});

describe('a seat that leaves (Q22; the review before P6, F9 and C6)', () => {
  it('stays an empty chair until the host takes it out with 🚪; then it is out, and gets no result', async () => {
    const {w, table, gameId, roles, bySeat} = await started({settings: [NO_SHERIFF]});
    const hostOf = () => SIX.find((p) => p.id === w.store.tables.get(table.id)!.host_user_id)!;
    const wolves = seatsOf(roles, (r) => r === 'wolf');
    const leave = async (seat: number) => {
      const who = bySeat[seat - 1]!;
      await w.say(who, '/leave');
      await w.tap(who, who.lang === 'en' ? '🚪 Leave' : '確定離開');
    };
    const takeOut = async (seat: number) => {
      const host = hostOf();
      const name = bySeat[seat - 1]!.name;
      const label = host.lang === 'en' ? `Take #${seat} ${name} out` : `讓 ${seat} 號 ${name} 出局`;
      await w.tap(host, label);
      await w.tap(host, host.lang === 'en' ? '🚪 Take them out' : '確定出局');
    };
    // A 📵 seat (it can't be reached) may come back: it is never offered to be taken out.
    const villager = seatsOf(roles, (r) => r === 'villager')[0]!;
    w.store.seats.setStatus(table.id, villager, 'unreachable', w.scheduler.now());
    expect(w.runner.removable(table.id)).toEqual([]);
    w.store.seats.setStatus(table.id, villager, 'active', w.scheduler.now());
    // The first wolf leaves at night: recorded (public), alive, and the host is told about 🚪.
    await leave(wolves[0]!);
    expect(w.logs).toContain(`[game] 4821 g${gameId} system -> SeatLeft`);
    expect(w.last(hostOf())).toMatch(/讓他出局|Take … out/);
    expect(w.runner.removable(table.id)).toEqual([wolves[0]]);
    await takeOut(wolves[0]!);
    expect(w.logs).toContain(`[game] 4821 g${gameId} host -> SeatRemoved`);
    expect(w.runner.removable(table.id)).toEqual([]);
    const hostButtons = w.buttonsOf(w.transport.pinned(hostOf().id)[0]!).map((b) => b.label);
    expect(hostButtons.some((l) => l.startsWith('🚪'))).toBe(false);
    // Out: the board says so for everyone, never what it was (the roles are told at the end).
    const other = bySeat.find((_, i) => !wolves.includes(i + 1))!;
    const board = w.pinned(other)[0]!;
    expect(board).toMatch(/🚪 .* (離開了遊戲，算出局|left the game: out)/);
    expect(board).not.toMatch(/狼人陣營|Werewolf team/);
    // The second wolf leaves and is taken out: no werewolf is left, good wins.
    await leave(wolves[1]!);
    await takeOut(wolves[1]!);
    expect(w.store.games.get(gameId)?.status).toBe('finished');
    // Statistics leave both out (Q22): no result, while everyone else's is recorded.
    for (const p of w.store.games.players(gameId)) {
      expect(p.won, `seat ${p.seat_no}`).toBe(wolves.includes(p.seat_no) ? null : 1);
    }
    const departed = bySeat[wolves[0]! - 1]!;
    expect(w.store.stats.played(departed.id)).toEqual([]);
  });
});

describe('nine seats with fake players (dev)', () => {
  it('the owner plays a whole game against eight fakes; the review, the record and /stats follow', async () => {
    const w = world({codes: ['4821'], games});
    await w.say(owner, '/new 狼人殺');
    await w.say(owner, '/dev fake 8');
    expect(w.pinned(owner)[0]).toContain('\n預言家、女巫、獵人、平民×3｜狼人×3');
    await w.say(owner, '/go');
    const table = w.tableOf(owner)!;
    const gameId = w.runner.gameOf(table.id)!;
    const mine = () => w.store.seats.ofUser(table.id, owner.id)!.seat_no;
    await playThrough(w, gameId, mine);
    const game = w.store.games.get(gameId)!;
    expect(game.status).toBe('finished');
    expect(w.store.games.players(gameId)).toHaveLength(9);
    expect(w.texts(owner).some((t) => t.startsWith('📜 復盤｜狼人殺 4821'))).toBe(true);
    // The final board shows every role.
    expect(w.pinned(owner)[0]).toMatch(/預言家/);
    // No role-revealing event follows a seat's move in the log, the whole game long.
    expect(w.logs.some((l) => /seat:\d+ -> .*(WolvesDecided|WitchActed)/.test(l))).toBe(false);
    await w.say(owner, '/stats 狼人殺');
    expect(w.last(owner)).toMatch(/狼人殺/);
    expect(w.last(owner)).toMatch(/1 局/);
  });
});

/** The seats a dawn killed, from the log (tests may look). */
function dawnDeaths(w: World, gameId: number): number[] {
  return w.store.games
    .events(gameId)
    .map((e) => JSON.parse(e.payload_json) as WerewolfEvent)
    .flatMap((e) => (e.type === 'DawnBroke' ? e.deaths.map((d) => d.seat) : []));
}

/** Everyone plays the night as a fake would; then the shortest night passes. */
async function playNight(w: World, gameId: number): Promise<void> {
  await autoplayAll(w, gameId, [1, 2, 3, 4, 5, 6]);
  await tick(w, 31_000);
}

describe('P5 at a table of 狼人殺', () => {
  it('reads /boom as a typed move: refused alike to anyone at night, unlogged; by day the wolf is out', async () => {
    const {w, gameId, roles, bySeat} = await started({settings: [NO_SHERIFF]});
    const wolves = seatsOf(roles, (r) => r === 'wolf');
    const zh = bySeat.filter((p) => p.lang !== 'en');
    const wolf = zh.find((p) => wolves.includes(bySeat.indexOf(p) + 1)) ?? bySeat[wolves[0]! - 1]!;
    const villager = zh.find((p) => roles[bySeat.indexOf(p)] === 'villager')!;
    const before = w.store.games.events(gameId).length;
    const logged = w.logs.length;
    await w.say(wolf, '/boom');
    await w.say(villager, '/boom');
    // The same words whoever types it (a refusal that said "you're no wolf" would be a secret), and no log line —
    // in person the words anyone gets for a secret refusal, the reason in 👁 (the review before P6, F7).
    if (wolf.lang !== 'en') expect(w.last(wolf)).toBe(w.last(villager));
    expect(w.last(villager)).toMatch(/^這一下沒有作用：按 👁 看為什麼\n/);
    expect((await w.tap(villager, '看身分')).text).toMatch(/^⛔ 剛才那一下：現在不能自爆/);
    expect(w.store.games.events(gameId)).toHaveLength(before);
    expect(w.logs.slice(logged).some((l) => /rejected|boom/.test(l))).toBe(false);
    // A typo is pointed at the game's command while playing.
    await w.say(villager, '/bom');
    expect(w.last(villager)).toBe('沒有 /bom 這個指令，你是要 /boom 嗎？');
    // By day: a living wolf types it, and is out at once.
    await playNight(w, gameId);
    const dead = dawnDeaths(w, gameId);
    for (let i = 0; i < 10; i++) {
      const [seat] = w.runner.awaited(gameId);
      if (seat === undefined || /^🗣️/.test(w.last(bySeat[seat - 1]!))) break;
      w.runner.autoplay(gameId, seat, 0, w.scheduler.now());
      await w.settle();
    }
    const alive = wolves.find((s) => !dead.includes(s))!;
    const boomer = bySeat[alive - 1]!;
    const sectionId = (p: (typeof bySeat)[number]) =>
      w.transport.messages(p.id).find((m) => m.message.text.startsWith('📊'))?.id;
    const sectionsBefore = bySeat.map(sectionId);
    await w.say(boomer, '/boom');
    expect(w.store.games.events(gameId).map((e) => e.type)).toContain('SelfDestructed');
    expect(w.logs).toContainEqual(
      expect.stringMatching(new RegExp(` seat:${alive} -> SelfDestructed, StepBegan$`)),
    );
    expect(w.texts(boomer)).toContainEqual(
      expect.stringMatching(/^💥 (你自爆了|You self-destructed)/),
    );
    const section = w.texts(ming).find((t) => t.startsWith('📊 第 1 天的結果'))!;
    expect(section).toContain(`💥 ${alive} 號 ${boomer.name} 自爆（狼人陣營）`);
    // News moves the day section to the bottom of every chat (the old one deleted), never a message of its own: the
    // live check found a shot or a duel edited far up the chat went unnoticed.
    for (const [i, p] of bySeat.entries()) {
      const messages = w.transport.messages(p.id);
      const days = messages.filter((m) => m.message.text.startsWith('📊'));
      expect(days).toHaveLength(1);
      expect(days[0]!.id).not.toBe(sectionsBefore[i]);
      const after = messages.slice(messages.indexOf(days[0]!) + 1).map((m) => m.message.text);
      // Below it only what the self-destruct opened: the white step's prompt, and the boomer's own toast.
      for (const t of after) expect(t).toMatch(/^(💀|💥)/);
    }
  });

  it('⚡ 發動技能 is the same for anyone; opened, a villager has nothing to use and a werewolf’s 💥 self-destructs', async () => {
    const {w, gameId, roles, bySeat} = await started({settings: [NO_SHERIFF]});
    await playNight(w, gameId);
    const dead = dawnDeaths(w, gameId);
    for (let i = 0; i < 10; i++) {
      const [seat] = w.runner.awaited(gameId);
      if (seat === undefined || /^🗣️/.test(w.last(bySeat[seat - 1]!))) break;
      w.runner.autoplay(gameId, seat, 0, w.scheduler.now());
      await w.settle();
    }
    const alive = (s: number) => !dead.includes(s);
    const villagerSeat = seatsOf(roles, (r) => r === 'villager').find(
      (s) => alive(s) && bySeat[s - 1]!.lang !== 'en',
    )!;
    const wolfSeat = seatsOf(roles, (r) => r === 'wolf').find(alive)!;
    const villager = bySeat[villagerSeat - 1]!;
    const wolf = bySeat[wolfSeat - 1]!;
    const before = w.store.games.events(gameId).length;
    expect(await w.tap(villager, '⚡ 發動技能')).toEqual({text: '⚡ 技能'});
    // Opened, the villager's own: nothing to use by day.
    expect(w.last(villager)).toBe('⚡ 發動技能\n\n你沒有白天能發動的技能。\n按「↩️ 返回」關掉。');
    // One event type for anyone who opens it: the log says nothing of a role.
    expect(w.logs).toContainEqual(
      expect.stringMatching(new RegExp(` seat:${villagerSeat} -> AbilityOpened$`)),
    );
    expect(w.store.games.events(gameId)).toHaveLength(before + 1);
    await w.tap(villager, '↩️ 返回');
    expect(w.store.games.events(gameId).at(-1)!.type).toBe('AbilityClosed');
    expect(w.last(villager)).not.toMatch(/^⚡ 發動技能/);
    await w.tap(wolf, wolf.lang === 'en' ? '⚡ Use an ability' : '⚡ 發動技能');
    await w.tap(wolf, wolf.lang === 'en' ? '💥 Self-destruct' : '💥 自爆');
    expect(w.store.games.events(gameId).map((e) => e.type)).toContain('SelfDestructed');
    expect(w.logs).toContainEqual(
      expect.stringMatching(new RegExp(` seat:${wolfSeat} -> SelfDestructed, StepBegan$`)),
    );
  });

  it('elects a sheriff before the first night’s deaths are told; the board shows the badge', async () => {
    const {w, gameId, bySeat} = await started();
    await playNight(w, gameId);
    const types = () => w.store.games.events(gameId).map((e) => e.type);
    expect(types()).toContain('ElectionBegan');
    expect(types()).not.toContain('DawnBroke');
    // Everyone, the night's dead too, is asked the same question; no section tells the night yet.
    for (const p of SIX) expect(w.last(p)).toMatch(/^⭐ (警長競選|The sheriff election)/);
    expect(w.texts(ming).find((t) => t.startsWith('📊'))).toContain('死訊選完警長再公布');
    for (const p of bySeat) {
      const en = p.lang === 'en';
      await w.tap(p, p === ming ? (en ? '🙋 Run' : '🙋 上警') : en ? 'Don’t run' : '不上警');
      await w.tap(p, en ? '✅ Confirm' : '✅ 確定');
    }
    // 小明 ran alone: the sheriff — then the night is told.
    expect(types().indexOf('ElectionEnded')).toBeLessThan(types().indexOf('DawnBroke'));
    expect(w.pinned(hua)[0]).toContain(' 1 號 小明 🏠　⭐ 警長');
    expect(w.pinned(hua)[0]).toContain('⭐ 第 1 天：只有 1 號 小明 在選：當選警長');
  });
});

describe('🖼 role pictures from ART_DIR (20261012_role-images 05)', () => {
  it('gives the two wolves different pictures and the villagers the one there is', async () => {
    const art = mkdtempSync(join(tmpdir(), 'boardless-art-'));
    try {
      const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
      for (const path of ['wolf/a.png', 'wolf/b.png', 'villager/v.png']) {
        mkdirSync(join(art, 'werewolf', 'roles', path, '..'), {recursive: true});
        writeFileSync(join(art, 'werewolf', 'roles', path), PNG);
      }
      // Six seats: two wolves, the seer, the witch, two villagers.
      const {w, roles, bySeat} = await started({artDir: art});
      const shown = async (seat: number) => {
        const p = bySeat[seat - 1]!;
        await w.tap(p, p.lang === 'en' ? 'Role picture' : '角色圖');
        return w.transport.messages(p.id).findLast((m) => m.message.photo)!.message.photo!.file!;
      };
      const wolves = await Promise.all(seatsOf(roles, (r) => r === 'wolf').map(shown));
      expect(wolves).toHaveLength(2);
      expect(new Set(wolves).size).toBe(2);
      const villagers = [];
      for (const seat of seatsOf(roles, (r) => r === 'villager')) villagers.push(await shown(seat));
      expect(villagers).toEqual([
        join(art, 'werewolf', 'roles', 'villager', 'v.png'),
        join(art, 'werewolf', 'roles', 'villager', 'v.png'),
      ]);
      const [seer] = seatsOf(roles, (r) => r === 'seer');
      expect(await shown(seer!)).toMatch(/assets[\\/]roles[\\/]seer\.png$/);
    } finally {
      rmSync(art, {recursive: true, force: true});
    }
  });
});
