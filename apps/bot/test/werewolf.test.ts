import {mkdirSync, mkdtempSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import type {RoleId, WerewolfEvent} from '@boardless/game-werewolf';
import {describe, expect, it} from 'vitest';
import {messages} from '../src/copy/i18n.js';
import {tableCopy} from '../src/tables/copy.js';
import {isCard} from './helpers/card-games.js';
import {
  autoplayAll,
  confirm,
  games,
  NO_SHERIFF,
  ONE_PART,
  pick,
  playNight,
  said,
  seatButton,
  seatsOf,
  SIX,
  started,
  tick,
} from './helpers/werewolf.js';
import {PEOPLE, world, type Person, type World, withoutSeat} from './helpers/world.js';

/**
 * 狼人殺 through the whole core (P4): the lobby, the dispatch pipeline, the store and the outbox with the memory
 * transport — what the bot runs, minus grammY. The game's own tests cover the rules and what its card says; these cover
 * what the chats show, what the log says, and the anti-peek kit around a real table. Nothing moving under a finger, and
 * which phones ring: `werewolf-card.test.ts`.
 */

const {ming, hua, owner} = PEOPLE;

/** A chat's card: its last message, always. */
const cardOf = (w: World, p: Person) => {
  const m = w.transport.last(p.id)!;
  expect(isCard(m.message)).toBe(true);
  return m;
};
const peek = (w: World, p: Person) => w.tap(p, said(p, '👁 身分', '👁 Role'));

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

  it('deals: at night the same card for everyone, with ✅ and 👁', async () => {
    const {w, roles} = await started();
    for (const p of SIX) {
      const night = cardOf(w, p);
      expect(night.message.text).toMatch(/^🌙 (第 1 夜|Night 1)/);
      // A buzz: the night is your turn, whatever your role.
      expect(night.message.silent).toBeUndefined();
      expect(w.buttonsOf(night).map((b) => b.label)).toEqual([
        ...SIX.map((_, i) => seatButton(p, SIX, i + 1)),
        said(p, '🙅 不選', '🙅 Nobody'),
        said(p, '✅ 確定', '✅ Confirm'),
        said(p, '👁 身分', '👁 Role'),
        said(p, '📜 紀錄', '📜 Record'),
        '⋯',
      ]);
    }
    // Everyone reading Chinese sees the very same card, but for their own seat's "你": text, buttons and their data.
    const zh = SIX.flatMap((p, i) =>
      p.lang === 'en'
        ? []
        : [
            JSON.stringify({
              ...cardOf(w, p).message,
              text: withoutSeat(cardOf(w, p).message.text),
            }).replaceAll(`"${i + 1} 你"`, `"${i + 1} ${p.name}"`),
          ],
    );
    expect(new Set(zh).size).toBe(1);
    // What the pick means is in the popup only.
    const wolf = SIX[roles.indexOf('wolf')]!;
    const popup = await peek(w, wolf);
    expect(popup).toMatchObject({alert: true});
    expect(popup.text).toMatch(/你是狼人|You are the Werewolf/);
  });

  it('plays a night in person: picks and ✅ edit the cards in place, the step stays, the log names no role', async () => {
    const {w, table, gameId, roles, bySeat} = await started({settings: [NO_SHERIFF, ONE_PART]});
    const step = w.tableOf(ming)!.step;
    const wolves = seatsOf(roles, (r) => r === 'wolf');
    const witch = roles.indexOf('witch') + 1;
    const prey = seatsOf(roles, (r) => r === 'villager')[0]!;
    const others = [1, 2, 3, 4, 5, 6].filter((s) => s !== witch && !wolves.includes(s));
    const nightCards = SIX.map((p) => cardOf(w, p).id);
    for (const seat of others) await pick(w, bySeat[seat - 1]!, bySeat, prey === seat ? 1 : prey);
    const first = bySeat[wolves[0]! - 1]!;
    await pick(w, first, bySeat, prey);
    // Confirmed, without whom: the pick is in 👁 only (the review before P6, F6), and a second tap is refused.
    expect(w.last(first)).toMatch(/✅ (選好了，繼續看著手機|Done: keep looking at your phone)/);
    expect(w.buttonsOf(cardOf(w, first)).some((b) => b.label.includes('✓'))).toBe(false);
    expect((await w.tap(first, seatButton(first, bySeat, 1))).text).toMatch(
      /已經確定|is confirmed/,
    );
    // The last wolf's ✅ decides: the witch's card is edited (nothing buzzes), and every card says the wolves have
    // decided, like a narrator.
    const witchPerson = bySeat[witch - 1]!;
    await pick(w, bySeat[wolves[1]! - 1]!, bySeat, prey);
    for (const p of SIX) expect(w.last(p)).toMatch(/🐺 (狼人決定了|The wolves have decided)/);
    expect(w.tableOf(ming)!.step).toBe(step);
    // The witch saves: every pick is in, but dawn waits for the shortest night.
    await pick(w, witchPerson, bySeat, prey);
    expect(SIX.map((p) => cardOf(w, p).id)).toEqual(nightCards);
    expect(w.store.games.events(gameId).map((e) => e.type)).not.toContain('DawnBroke');
    await tick(w, 31_000);
    expect(w.store.games.events(gameId).map((e) => e.type)).toContain('DawnBroke');
    // Dawn is no message of its own (the live check): every chat's card says it.
    for (const p of SIX) {
      expect(w.last(p)).toMatch(/🌙 (昨晚平安夜|Last night: nobody died)/);
      expect(w.transport.screen(p.id).filter((m) => isCard(m.message))).toHaveLength(1);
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
    expect(w.last(witchPerson)).toMatch(/^🌙 (第 1 夜・第 1\/3 步|Night 1 · step 1 of 3)\n/);
    const nightCards = SIX.map((p) => cardOf(w, p).id);
    // The witch's first pick is a suspect: accepted before the wolves have decided, like anyone's.
    await pick(w, witchPerson, bySeat, prey === 1 ? 2 : 1);
    expect(w.last(witchPerson)).toMatch(/✅ (選好了，繼續看著手機|Done: keep looking)/);
    for (const seat of [1, 2, 3, 4, 5, 6].filter((s) => s !== witch && !wolves.includes(s))) {
      await pick(w, bySeat[seat - 1]!, bySeat, prey === seat ? 1 : prey);
    }
    await pick(w, bySeat[wolves[0]! - 1]!, bySeat, prey);
    // The last wolf's ✅: every card turns into the second part's first question at once — edited in place (nothing
    // buzzes), the same words for everyone at that point.
    await pick(w, bySeat[wolves[1]! - 1]!, bySeat, prey);
    expect(SIX.map((p) => cardOf(w, p).id)).toEqual(nightCards);
    for (const lang of ['zh-hant', 'en']) {
      const asked = SIX.filter((p) => p.lang === lang).map((p) => withoutSeat(w.last(p)));
      for (const text of asked) expect(text).toMatch(/^🌙 .*(第 2\/3 步|step 2 of 3)\n/);
      expect(new Set(asked).size).toBe(1);
    }
    // Everyone answers twice — the witch saves the target, then 🙅 to the poison; the others guess.
    for (const p of SIX) {
      const seat = bySeat.indexOf(p) + 1;
      await pick(w, p, bySeat, seat === witch ? prey : prey === 1 ? 2 : 1);
      await pick(w, p, bySeat, seat === witch ? 0 : prey === 1 ? 3 : 1);
      expect(w.last(p)).toMatch(/^🌙 .*(3 步都好了 ✅|all 3 steps ✅)\n/);
    }
    expect(SIX.map((p) => cardOf(w, p).id)).toEqual(nightCards);
    await tick(w, 31_000);
    const types = w.store.games.events(gameId).map((e) => e.type);
    expect(types).toContain('DawnBroke');
    // Saved: a quiet night. And every move logged alike, whatever it was (S6).
    for (const p of SIX) expect(w.last(p)).toMatch(/🌙 (昨晚平安夜|Last night: nobody died)/);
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
    await w.tap(b!, seatButton(b!, bySeat, villagers[1]!));
    const logged = w.logs.length;
    const popup = await confirm(w, b!);
    expect(popup).toEqual({
      text: tableCopy(b!.lang === 'en' ? 'en' : 'zh').secretRefusal(),
      alert: true,
    });
    expect(w.logs.slice(logged).some((l) => / rejected|wolf_tie/.test(l))).toBe(false);
    expect(w.store.games.events(gameId).at(-1)!.type).toBe('NightMove');
    expect((await peek(w, b!)).text).toMatch(/^⛔ .*(平票|tie)/);
    // 👁 again shows the pack's picks, the confirmed one ✓: joining it decides.
    expect((await peek(w, b!)).text).toContain('✓');
    await pick(w, b!, bySeat, villagers[0]!);
    expect(w.last(a!)).toMatch(/🐺 (狼人決定了|The wolves have decided)/);
  });

  it('words a secret refusal alike for everyone in person, its reason in 👁 once; online, the game’s own words', async () => {
    const {w, roles, bySeat} = await started({settings: [ONE_PART]});
    const witch = bySeat[roles.indexOf('witch')]!;
    const seerSeat = roles.indexOf('seer') + 1;
    const seer = bySeat[seerSeat - 1]!;
    const zhOf = (p: Person) => tableCopy(p.lang === 'en' ? 'en' : 'zh');
    const logged = w.logs.length;
    // The witch taps before the wolves have decided; the seer taps their own seat: the same alert, on any phone.
    const early = await w.tap(witch, seatButton(witch, bySeat, 1));
    const self = await w.tap(seer, seatButton(seer, bySeat, seerSeat));
    expect(early).toEqual({text: zhOf(witch).secretRefusal(), alert: true});
    expect(self).toEqual({text: zhOf(seer).secretRefusal(), alert: true});
    expect(w.logs.slice(logged).filter((l) => l.includes('rejected'))).toEqual([]);
    // 👁, opened on purpose: the reason once, then the role again.
    expect((await peek(w, witch)).text).toMatch(/^⛔ .*(狼人還沒決定|haven’t decided)/);
    expect((await peek(w, witch)).text).toMatch(/你是女巫|You are the Witch/);
    expect((await peek(w, seer)).text).toMatch(/^⛔ .*(不能查驗自己|can't check yourself)/);
    // Online, nobody looks over a shoulder: the game's own words.
    const online = await started({online: true});
    const onlineSeer = online.roles.indexOf('seer') + 1;
    const who = online.bySeat[onlineSeer - 1]!;
    expect((await online.w.tap(who, seatButton(who, online.bySeat, onlineSeer))).text).toMatch(
      /不能查驗自己|can't check yourself/,
    );
  });

  it('keeps the host’s 🔔 and ⏭️ alike all night, whoever is still to act; ⏭️ after a grace (14 F2, F5, Q21)', async () => {
    const {w, gameId, roles, bySeat} = await started({settings: [NO_SHERIFF, ONE_PART]});
    /** What ⋯ offers the host, the page closed again. */
    const controls = async () => {
      await w.tap(ming, '⋯');
      const labels = w.buttonsOf(cardOf(w, ming)).map((b) => b.label);
      await w.tap(ming, '返回');
      return labels;
    };
    const atNightfall = await controls();
    expect(atNightfall).toEqual(expect.arrayContaining(['🔔 提醒', '⏭️ 跳過等待', '🏁 結束本局']));
    // 🔔 says no number, and neither does the log (R20).
    const logged = w.logs.length;
    await w.tap(ming, '⋯');
    expect(await w.tap(ming, '提醒')).toEqual({text: '🔔 已提醒還沒確定的玩家'});
    expect(w.logs.slice(logged)).toContain('[table] 4821 host reminded');
    // ⏭️'s grace: the shortest night plus 30 s — or 20 s after a 🔔 of this night.
    await w.tap(ming, '⋯');
    expect((await w.tap(ming, '跳過等待')).text).toBe(tableCopy('zh').skipTooSoon(50, 20));
    await w.tap(ming, '返回');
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
    expect(await controls()).toEqual(atNightfall);
    await w.tap(ming, '⋯');
    await w.tap(ming, '跳過等待');
    expect(w.last(ming)).toMatch(
      /^🌙 第 1 夜\n🪑 你是 1 號\n+⏭️ 略過：還沒按確定的人，選好的就算數/,
    );
    const events = w.store.games.events(gameId).length;
    expect(await w.tap(ming, '確定略過')).toEqual({});
    expect(w.store.games.events(gameId)).toHaveLength(events);
    expect(w.last(ming)).not.toContain('⏭️ 略過');
    // Dawn has no skip to tell: nothing was skipped.
    await tick(w, 31_000);
    expect(w.last(hua)).toMatch(/🌙 (昨晚|Last night)/);
    expect(w.last(hua)).not.toContain('⏭️ ');
    // By day the controls follow whom the game awaits again (public): the dead player's step.
    expect(await controls()).toEqual(atNightfall);
    await w.tap(ming, '⋯');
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
    await w.tap(ming, '⋯');
    expect(await w.tap(ming, '跳過等待')).toEqual({
      text: tableCopy('zh').skipTooSoon(50, 20),
      alert: true,
    });
    await tick(w, 50_000);
    // The question says what it really does (F4): a pick made stands, and the witch still gets her turn.
    const question =
      '⏭️ 略過：還沒按確定的人，選好的就算數，沒選的今晚不行動；狼人若還沒決定，以已選的為準（女巫之後仍有她的回合）。\n' +
      '天亮時會告訴大家房主略過了夜晚（不說是誰）。';
    await w.tap(ming, '跳過等待');
    expect(w.last(ming)).toContain(question);
    await w.tap(ming, '確定略過');
    expect(w.runner.awaited(gameId)).toEqual([]);
    // The question goes once answered.
    expect(w.last(ming)).not.toContain('⏭️ 略過');
    await tick(w, 31_000);
    // Dawn tells everyone the host skipped the night, naming nobody (F5).
    for (const p of SIX)
      expect(w.last(p)).toMatch(/🌙 .*（⏭️ 房主略過）|🌙 .*\(⏭️ skipped by the host\)/);
    const dead = bySeat[prey - 1]!;
    // The dead player's step: the same for everyone, last words on the first night.
    expect(w.last(dead)).toMatch(/^💀 (你出局了，說遺言吧|You are out: last words)/);
    await w.tap(dead, said(dead, '⏭️ 結束', '⏭️ Done'));
    // Speeches clockwise from the seat after the dead one.
    const speaking = () =>
      w.store.games.events(gameId).filter((e) => e.type === 'SpeechEnded').length;
    for (let i = 0; i < 5; i++) {
      const speaker = bySeat.find((p) => /^🗣️ (輪到你發言|Your turn to speak)/.test(w.last(p)))!;
      // Seat prey + 1 first, then on round the table (the dead seat left out).
      expect(speaker).toBe(bySeat[(prey + i) % 6]);
      if (i === 0) {
        // Typing isn't a move any more (the owner's live check): the speech goes on, on the same card.
        await w.say(speaker, speaker.lang === 'en' ? 'done' : '說完了');
        expect(speaking()).toBe(0);
        expect(w.last(speaker)).toMatch(/^🗣️ (輪到你發言|Your turn to speak)/);
      }
      await w.tap(speaker, said(speaker, '⏭️ 說完了', '⏭️ Done'));
    }
    expect(speaking()).toBe(5);
    // The vote: everyone alive taps the seat, then ✅; a typed seat number isn't a vote.
    const voters = bySeat.filter((_, i) => i + 1 !== prey);
    const target = wolves[0]!;
    await w.say(voters[0]!, String(target));
    expect(w.store.games.events(gameId).at(-1)!.type).toBe('VoteBegan');
    for (const p of voters) await pick(w, p, bySeat, target);
    // The card: the night's death, then the vote seat by seat below it.
    const seat = (n: number, who: Person) =>
      `${n} ${bySeat[n - 1] === who ? '你' : bySeat[n - 1]!.name}`;
    expect(w.last(ming)).toContain(
      [
        `🌙 昨晚 ${seat(prey, ming)} 出局（⏭️ 房主略過）`,
        `🗳️ ${seat(target, ming)} 被放逐`,
        `${target} 號（${voters.map((p) => bySeat.indexOf(p) + 1).join('、')}）`,
      ].join('\n'),
    );
    expect(w.last(bySeat[target - 1]!)).toMatch(/^💀/);
  });

  it('lets the wolves talk among themselves at night online, and nobody else; at dawn what they said is gone', async () => {
    const {w, gameId, roles, bySeat} = await started({online: true, settings: [NO_SHERIFF]});
    const [a, b] = seatsOf(roles, (r) => r === 'wolf').map((s) => bySeat[s - 1]!);
    const talkOf = (p: Person) =>
      w.transport.screen(p.id).find((m) => m.message.text.startsWith('💬'))?.message.text;
    await w.say(a!, '刀 3 號');
    // Both of them read it, the one who said it too, marked as the pack's.
    for (const p of [a!, b!]) expect(talkOf(p)).toMatch(/^🐺 .+[：:] ?刀 3 號$/m);
    for (const p of bySeat.filter((x) => x !== a && x !== b)) {
      expect(talkOf(p) ?? '').not.toContain('刀 3 號');
    }
    const villager = bySeat[seatsOf(roles, (r) => r === 'villager')[0]! - 1]!;
    await w.say(villager, 'hello');
    expect(talkOf(villager)).toMatch(/💬 (現在不能聊天。|You can't talk right now\.)/);
    await tick(w, 120_000);
    expect(w.store.games.events(gameId).map((e) => e.type)).toContain('DawnBroke');
    // By day anyone may glance at the screen: nothing in the chat says who had said it. What is said now begins the talk
    // again, under its own phase.
    for (const p of bySeat) {
      expect(JSON.stringify(w.transport.screen(p.id))).not.toContain('刀 3 號');
      const note = said(
        p,
        '💬 輪到你發言時打字，大家都看得到\n🐺 夜裡狼人打字，只有狼隊友看得到',
        '💬 On your turn, everyone reads you\n🐺 At night, only the wolves read a wolf',
      );
      expect(talkOf(p)!.startsWith(note)).toBe(true);
    }
    const speaker = bySeat.find((p) => /^(🗣️ (輪到你|Your turn)|💀 (你|You))/.test(w.last(p)))!;
    await w.say(speaker, '早安');
    const [first] = [a!, b!].filter((p) => p !== speaker);
    expect(talkOf(first!)!.split('\n').slice(3).join('\n')).toMatch(
      /^— (第 1 天・(🗣️ 白天發言|💀 遺言)|Day 1 · (🗣️ Speeches|💀 Last words)) —\n\d \S+[：:] ?早安$/,
    );
  });

  it('keeps a night across a restart: the picks stay, and dawn still comes', async () => {
    const {w, gameId, roles, bySeat} = await started({settings: [NO_SHERIFF, ONE_PART]});
    const wolves = seatsOf(roles, (r) => r === 'wolf');
    const first = bySeat[wolves[0]! - 1]!;
    await w.tap(first, seatButton(first, bySeat, 1));
    w.runner.stop();
    const again = world({store: w.store, scheduler: w.scheduler, transport: w.transport, games});
    expect(again.runner.recover(again.scheduler.now())).toEqual({resumed: 1, ended: 0});
    await again.settle();
    // The first wolf's pick is still in, unconfirmed: ✅ works after the restart.
    const labels = again.buttonsOf(again.transport.last(first.id)!).map((b) => b.label);
    expect(labels).toContain(`✓ ${seatButton(first, bySeat, 1)}`);
    await confirm(again, first);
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
  it('times the night: only the roles act, a halfway reminder, the witch’s turn as her card again, defaults', async () => {
    const {w, gameId, roles, bySeat} = await started({online: true, settings: [NO_SHERIFF]});
    const at = (r: RoleId) => roles.indexOf(r) + 1;
    const person = (s: number) => bySeat[s - 1]!;
    const options = (s: number) =>
      w
        .buttonsOf(cardOf(w, person(s)))
        .map((b) => b.label)
        .filter((l) => /^(✅|🙅|\d)/.test(l)).length;
    const wolves = seatsOf(roles, (r) => r === 'wolf');
    const villagers = seatsOf(roles, (r) => r === 'villager');
    // Online only who can act is asked at night (no decoys): the seer and the wolves — the witch not yet.
    for (const s of [at('seer'), ...wolves]) expect(options(s)).toBe(8);
    for (const s of [at('witch'), ...villagers]) {
      expect(options(s)).toBe(0);
      expect(w.last(person(s))).toMatch(/等天亮…|Waiting for dawn…/);
    }
    // Halfway through the night's minute, the awaited get their card again (it buzzes); the log says no number.
    const seerCard = cardOf(w, person(at('seer'))).id;
    await tick(w, 30_000);
    expect(w.logs).toContain(`[game] 4821 g${gameId} reminded (night)`);
    expect(w.transport.get(person(at('seer')).id, seerCard)!.deleted).toBe(true);
    expect(cardOf(w, person(at('seer'))).message.silent).toBeUndefined();
    // The wolves decide: the witch's turn comes as her card again, with a buzz, in her chat alone.
    const witch = person(at('witch'));
    const before = cardOf(w, witch).id;
    const others = villagers.map((s) => cardOf(w, person(s)).id);
    for (const s of wolves) await pick(w, person(s), bySeat, villagers[0]!);
    expect(w.transport.get(witch.id, before)!.deleted).toBe(true);
    expect(cardOf(w, witch).message.silent).toBeUndefined();
    expect(options(at('witch'))).toBe(8);
    expect(w.last(witch)).toMatch(/⏰/);
    expect(villagers.map((s) => cardOf(w, person(s)).id)).toEqual(others);
    // Nobody else moves: at the deadline the night's defaults apply, and dawn follows at once online.
    await tick(w, 30_000);
    const events = w.store.games.events(gameId).map((e) => e.type);
    expect(events).toContain('DefaultsApplied');
    expect(events).toContain('DawnBroke');
    // The night's dead has last words: what they type reaches everyone; the living can't talk meanwhile.
    const dead = person(villagers[0]!);
    expect(w.last(dead)).toMatch(/^💀/);
    await w.say(dead, 'I was only a villager');
    for (const p of bySeat) {
      expect(w.texts(p).some((t) => t.includes('I was only a villager'))).toBe(true);
    }
    const living = person(at('seer'));
    await w.say(living, 'hello?');
    const no = tableCopy(living.lang === 'en' ? 'en' : 'zh').cantTalkNow();
    expect(w.texts(living).some((t) => t.includes(no))).toBe(true);
    // Afterwards the dead talk only among the dead: nobody living reads it.
    await w.tap(dead, said(dead, '⏭️ 結束', '⏭️ Done'));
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

  it('resumes a held dawn mid-election with ⚡ open, then a dead sheriff’s badge step', async () => {
    let {w, gameId, roles, bySeat} = await started({settings: [ONE_PART]});
    const [ming1, hua2] = [bySeat[0]!, bySeat[1]!];
    // Night 1: the wolves kill seat 1; the witch says no to both potions; everyone else as a fake would.
    const wolves = seatsOf(roles, (r) => r === 'wolf');
    const witch = roles.indexOf('witch') + 1;
    for (const s of wolves) await pick(w, bySeat[s - 1]!, bySeat, 1);
    for (let i = 0; i < 2; i++) await pick(w, bySeat[witch - 1]!, bySeat, 0);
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
    await w.tap(hua2, said(hua2, '發動技能', 'Use an ability'));
    const open = (p: Person) => w.buttonsOf(cardOf(w, p)).map((b) => b.label);
    expect(open(hua2)).toContain(said(hua2, '↩️ 返回', '↩️ Back'));
    w = await restart(w);
    expect(w.last(hua2)).toMatch(
      /🌙 (昨晚的死訊，選完警長再公布|Last night: told after the election)/,
    );
    expect(w.last(hua2)).toMatch(/🔄 (已恢復|Resumed)/);
    expect(w.last(ming1)).toContain('✅ 你要競選');
    expect(open(hua2)).toContain(said(hua2, '↩️ 返回', '↩️ Back'));
    await w.tap(hua2, said(hua2, '↩️ 返回', '↩️ Back'));
    // Nobody else runs: seat 1 is elected alone, and then the held night is told — seat 1 died: the badge first.
    for (const p of bySeat.slice(1)) {
      await w.tap(p, said(p, '不上警', 'Don’t run'));
      await confirm(w, p);
    }
    const types = () => w.store.games.events(gameId).map((e) => e.type);
    expect(types()).toContain('DawnBroke');
    expect(types().at(-1)).toBe('BadgeBegan');
    w = await restart(w);
    expect(w.last(ming1)).toMatch(/^⭐ 警徽交給誰？/);
    await pick(w, ming1, bySeat, 2);
    expect(types()).toContain('BadgeMoved');
    expect(w.last(ming1)).toContain(`⭐ 2 ${hua2.name}`);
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
      await w.tap(who, said(who, '確定離開', '🚪 Leave'));
    };
    const labels = (p: Person) => w.buttonsOf(cardOf(w, p)).map((b) => b.label);
    /** 🚪 on the host's ⋯ asks first, on the card itself; 取消 stands where 🚪 was. */
    const takeOut = async (seat: number) => {
      const host = hostOf();
      const {name} = bySeat[seat - 1]!;
      await w.tap(host, '⋯');
      await w.tap(host, said(host, `讓 ${seat} 號 ${name} 出局`, `Take #${seat} ${name} out`));
      expect(w.last(host)).toContain(
        said(host, `🚪 讓 ${seat} 號 ${name} 出局？`, `🚪 Take #${seat} ${name} out?`),
      );
      const {data} = w.find(host, said(host, '確定出局', '🚪 Take them out'));
      await w.pressData(host, data!);
      return data!;
    };
    // A 📵 seat (it can't be reached) may come back: it is never offered to be taken out.
    const villager = seatsOf(roles, (r) => r === 'villager')[0]!;
    w.store.seats.setStatus(table.id, villager, 'unreachable', w.scheduler.now());
    expect(w.runner.removable(table.id)).toEqual([]);
    w.store.seats.setStatus(table.id, villager, 'active', w.scheduler.now());
    // The first wolf leaves at night: recorded (public), alive, and the host is told about 🚪, on ⋯.
    await leave(wolves[0]!);
    expect(w.logs).toContain(`[game] 4821 g${gameId} system -> SeatLeft`);
    expect(w.texts(hostOf()).some((t) => /⋯.*讓他出局|Take … out.*⋯/s.test(t))).toBe(true);
    expect(w.runner.removable(table.id)).toEqual([wolves[0]]);
    // Everyone sees that the seat is empty: on its button, and in the state.
    const other = bySeat.find((p, i) => !wolves.includes(i + 1) && p !== hostOf())!;
    expect(labels(other)).toContain(`🚪 ${seatButton(other, bySeat, wolves[0]!)}`);
    expect(w.last(other)).toContain(`🚪 ${wolves[0]}`);
    // Nobody else is offered it.
    await w.tap(other, '⋯');
    expect(labels(other).some((l) => l.includes(bySeat[wolves[0]! - 1]!.name))).toBe(false);
    await w.tap(other, said(other, '返回', 'Back'));
    const yes = await takeOut(wolves[0]!);
    // The question is gone from the card once it is answered, and its button has expired.
    expect(w.last(hostOf())).not.toMatch(/出局？|out\?/);
    expect(await w.pressData(hostOf(), yes)).toEqual({
      text: messages(hostOf().lang === 'en' ? 'en' : 'zh').buttonExpired(),
    });
    expect(w.logs).toContain(`[game] 4821 g${gameId} host -> SeatRemoved`);
    expect(w.runner.removable(table.id)).toEqual([]);
    await w.tap(hostOf(), '⋯');
    expect(labels(hostOf()).some((l) => /^🚪 (讓|Take)/.test(l))).toBe(false);
    // Out: the card says so for everyone, never what it was (the roles are told at the end).
    expect(w.last(other)).toContain(`💀 ${wolves[0]}`);
    expect(w.last(other)).not.toMatch(/狼人陣營|Werewolf team/);
    await w.tap(hostOf(), said(hostOf(), '返回', 'Back'));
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
    // The result tells every role, and so does its review.
    expect(w.last(owner)).toMatch(/^(🏆 好人|🐺 狼人)贏了！/);
    expect(w.last(owner)).toMatch(/\n預言家 \d /);
    await w.tap(owner, '復盤');
    expect(w.last(owner)).toMatch(/^📜 復盤｜狼人殺 4821\n[\s\S]*預言家/);
    // No role-revealing event follows a seat's move in the log, the whole game long.
    expect(w.logs.some((l) => /seat:\d+ -> .*(WolvesDecided|WitchActed)/.test(l))).toBe(false);
    await w.say(owner, '/stats 狼人殺');
    expect(w.texts(owner).at(-2)).toMatch(/狼人殺/);
    expect(w.texts(owner).at(-2)).toMatch(/1 局/);
  });
});

/** The seats a dawn killed, from the log (tests may look). */
function dawnDeaths(w: World, gameId: number): number[] {
  return w.store.games
    .events(gameId)
    .map((e) => JSON.parse(e.payload_json) as WerewolfEvent)
    .flatMap((e) => (e.type === 'DawnBroke' ? e.deaths.map((d) => d.seat) : []));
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
    const noted = (p: Person) => w.texts(p).find((t) => /這一下沒有作用|That didn't do/.test(t));
    if (wolf.lang !== 'en') expect(noted(wolf)).toBe(noted(villager));
    expect(noted(villager)).toMatch(/這一下沒有作用：按 👁 看為什麼/);
    expect((await peek(w, villager)).text).toMatch(/^⛔ 剛才那一下：現在不能自爆/);
    expect(w.store.games.events(gameId)).toHaveLength(before);
    expect(w.logs.slice(logged).some((l) => /rejected|boom/.test(l))).toBe(false);
    // A typo is pointed at the game's command while playing.
    await w.say(villager, '/bom');
    expect(w.texts(villager)).toContain('沒有 /bom 這個指令，你是要 /boom 嗎？');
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
    await w.say(boomer, '/boom');
    expect(w.store.games.events(gameId).map((e) => e.type)).toContain('SelfDestructed');
    expect(w.logs).toContainEqual(
      expect.stringMatching(new RegExp(` seat:${alive} -> SelfDestructed, StepBegan$`)),
    );
    // The live check found a shot or a duel edited far up the chat went unnoticed: the card is every chat's last message.
    const {name} = boomer;
    for (const p of bySeat) {
      const who = p === boomer ? said(p, '你', 'you') : name;
      expect(cardOf(w, p).message.text).toContain(
        said(p, `💥 ${alive} ${who} 自爆，是狼人`, `💥 ${alive} ${who} self-destructed: a wolf`),
      );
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
    expect(w.last(villager)).toContain('⚡ 你沒有白天能用的技能');
    // One event type for anyone who opens it: the log says nothing of a role.
    expect(w.logs).toContainEqual(
      expect.stringMatching(new RegExp(` seat:${villagerSeat} -> AbilityOpened$`)),
    );
    expect(w.store.games.events(gameId)).toHaveLength(before + 1);
    await w.tap(villager, '↩️ 返回');
    expect(w.store.games.events(gameId).at(-1)!.type).toBe('AbilityClosed');
    expect(w.last(villager)).not.toContain('⚡');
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
    // Everyone, the night's dead too, is asked the same question; no card tells the night yet.
    for (const p of SIX) {
      expect(w.last(p)).toMatch(/^⭐ (要競選警長嗎？|Run for sheriff\?)/);
      expect(w.last(p)).toMatch(/昨晚的死訊，選完警長再公布|Last night: told after the election/);
    }
    for (const p of bySeat) {
      const en = p.lang === 'en';
      await w.tap(p, p === ming ? (en ? '🙋 Run' : '🙋 上警') : en ? 'Don’t run' : '不上警');
      await w.tap(p, en ? '✅ Confirm' : '✅ 確定');
    }
    // 小明 ran alone: the sheriff — then the night is told.
    expect(types().indexOf('ElectionEnded')).toBeLessThan(types().indexOf('DawnBroke'));
    const zh = SIX.find((p) => p !== ming && p.lang !== 'en')!;
    expect(w.last(zh)).toMatch(/⭐ 1 小明/);
    expect(w.last(zh)).toContain('⭐ 只有 1 小明 競選，當選警長');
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
        await w.say(p, '/role'); // its ⋯, 🖼 there
        await w.tap(p, '🖼');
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
