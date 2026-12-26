import {createRng, type GameDef} from '@boardless/engine';
import {avalonGame} from '@boardless/game-avalon';
import {describe, expect, it} from 'vitest';
import {dealtRoles, evil, FIVE, games, started, tick, voteAll} from './helpers/avalon.js';
import {
  drawMoves,
  fitsTheScreen,
  isCard,
  loseCards,
  optionsOf,
  peopleOf,
  rowsOf,
  staysStill,
  type CardGame,
  type CardSetup,
} from './helpers/card-games.js';
import {SCREEN} from './helpers/phone.js';
import {world, type Person, type World, withoutSeat} from './helpers/world.js';

/**
 * 阿瓦隆 on its card through the whole core (20261225's 03 §4), over random games of five to ten people who pick teams,
 * vote, play their cards, talk, open pages and let the time run out: whatever anybody else does while a question is open,
 * nothing moves under a finger, and no card is taller than a phone's screen. Then what the phones on one table must not
 * tell: a good player's refused Fail, and whom the assassination waits for.
 */

interface Setup extends CardSetup {
  lady: boolean;
  /** On at an online table unless drawn off, and now and then in person. */
  timers: boolean;
  fifthRejection: 'evil_wins' | 'auto_approve';
  voteChanges: 'until_last' | 'locked';
}

const avalon: CardGame<Setup> = {
  ns: ['t', 'v', 'q', 'ld', 'a'],
  setup(seed, over = {}) {
    const rng = createRng(seed);
    const online = rng.bool();
    return {
      players: 5 + rng.int(6),
      online,
      long: rng.bool(),
      lady: rng.bool(),
      timers: online ? rng.int(4) > 0 : rng.int(4) === 0,
      fifthRejection: rng.int(3) > 0 ? 'evil_wins' : 'auto_approve',
      voteChanges: rng.int(3) > 0 ? 'until_last' : 'locked',
      moves: drawMoves(rng, 250),
      ...over,
    };
  },
  async table(s) {
    const all = peopleOf(s);
    const w = world({codes: ['4821'], games: [avalonGame as GameDef]});
    await w.say(all[0]!, '/new 阿瓦隆');
    if (s.online) {
      await w.tap(all[0]!, '設定');
      await w.tap(all[0]!, '線上');
      await w.tap(all[0]!, '返回');
    }
    for (const p of all.slice(1)) await w.say(p, '/join 4821');
    const {id, settings_json} = w.tableOf(all[0]!)!;
    const {lady, timers, fifthRejection, voteChanges} = s;
    const settings = {...JSON.parse(settings_json), lady, timers, fifthRejection, voteChanges};
    w.store.tables.setSettings(id, JSON.stringify(settings), w.scheduler.now());
    await w.say(all[0]!, '/go');
    return {w, all};
  },
  // Mostly somebody the game waits for: anyone at all would hardly get it past the first quest.
  who(w, all, n) {
    const {id} = w.tableOf(all[0]!)!;
    const awaited = w.runner.awaited(w.runner.gameOf(id)!);
    if (n % 3 === 0 || awaited.length === 0) return all[n % all.length]!;
    const seat = awaited[n % awaited.length]!;
    const user = w.store.seats.list(id).find((x) => x.seat_no === seat)!.user_id;
    return all.find((p) => p.id === user)!;
  },
  async answer({message, options, n, press}) {
    const arg = (data: string) => data.split(':').at(-1)!;
    const find = (x: string) => options.find((o) => arg(o) === x);
    const roll = Math.floor(n / 320) % 20;
    const yes = find('y');
    if (yes) return press((roll < 14 ? yes : roll < 19 ? find('n') : find('w')) ?? yes);
    const ok = find('ok');
    if (!ok) return press(options[roll % options.length]!);
    // A pick: confirmed most times once it is whole (the button is coloured then), else a seat, mostly a new one.
    const buttons = rowsOf(message).flat();
    const ready = buttons.some((b) => 'data' in b && b.data === ok && b.style !== undefined);
    if (ready && roll < 15) return press(ok);
    const seats = options.filter((o) => o !== ok);
    const free = seats.filter((o) =>
      buttons.some((b) => 'data' in b && b.data === o && !b.label.startsWith('✓')),
    );
    const from = roll < 17 && free.length > 0 ? free : seats;
    return press(from[n % from.length]!);
  },
};

describe('a card while a question is open (03 §4)', () => {
  it('stays the last message, and nobody else’s move changes its lines, its rows or its width', async () => {
    const {compared, reminded, asked} = await staysStill(avalon, 30);
    expect(compared).toBeGreaterThan(500);
    expect(reminded).toBeGreaterThan(2);
    // A vote and a quest are answered side by side; a leader, the Lady's holder and the Assassin choose alone.
    expect([...asked]).toEqual(expect.arrayContaining(['🗳', '⚔']));
  }, 60_000);

  it('is never taller than a phone’s screen, its record aside', async () => {
    const over = {players: 10, long: true, lady: true, timers: true};
    // The test sees big ones: ten seats to pick from under the last team, the Lady and the rules of the round.
    expect(await fitsTheScreen(avalon, 15, over)).toBeGreaterThan(SCREEN * 0.75);
  }, 60_000);
});

/**
 * Three quests won by a team everyone approves, seat 1 leading first: on to the assassination, in person. How many calls
 * the chats had got before the card that begins it.
 */
async function assassination(
  w: World,
  people: readonly Person[] = FIVE,
  /** How long everyone has been away when the last card is played. */
  away = 0,
): Promise<number> {
  let before = 0;
  const teams = [
    [1, 2],
    [1, 2, 3],
    [1, 2],
  ];
  for (const [i, team] of teams.entries()) {
    const leader = people[i]!;
    await w.say(leader, team.join(' '));
    await w.tap(leader, leader.lang === 'en' ? 'Confirm' : '確認隊伍');
    await voteAll(w, [true, true, true, true, true]);
    for (const seat of team) {
      const p = people[seat - 1]!;
      if (away > 0 && i === teams.length - 1 && seat === team.at(-1)) await tick(w, away);
      before = w.transport.calls.length;
      await w.tap(p, p.lang === 'en' ? 'Success' : '成功');
    }
  }
  return before;
}

/** What each chat was sent since a call, as a phone on the table shows it: messages that ring, and those that don't. */
const rang = (w: World, from: number, people: readonly Person[] = FIVE) =>
  people.map((p) =>
    w.transport.calls
      .slice(from)
      .filter((c) => c.chatId === p.id && c.method === 'send')
      .map((c) => (c.message!.silent ? 'silent' : 'buzz')),
  );

describe('what the phones on one table must not tell', () => {
  it('a refused Fail: nobody’s card changes, no phone rings, and the words are anyone’s', async () => {
    const {w, roles} = await started();
    // Two good players of the five go on the first quest.
    const good = roles.flatMap((role, i) => (evil(role) ? [] : [i + 1])).slice(0, 2);
    await w.say(FIVE[0]!, good.join(' '));
    await w.tap(FIVE[0]!, '確認隊伍');
    await voteAll(w, [true, true, true, true, true]);
    const who = FIVE[good[0]! - 1]!;
    const before = FIVE.map((p) => w.transport.last(p.id)!.message);
    const from = w.transport.calls.length;
    const answer = await w.tap(who, who.lang === 'en' ? 'Fail' : '失敗');
    expect(answer?.text).toBe(
      who.lang === 'en'
        ? "That didn't do anything: tap 👁 to see why"
        : '這一下沒有作用：按 👁 看為什麼',
    );
    expect(w.transport.calls.slice(from)).toEqual([]);
    expect(FIVE.map((p) => w.transport.last(p.id)!.message)).toEqual(before);
  });

  it('the assassination: every phone rings once, with the same card but for the Assassin’s own buttons', async () => {
    const {w, gameId} = await started();
    const from = await assassination(w);
    expect(rang(w, from)).toEqual(FIVE.map(() => ['buzz']));
    const assassin = FIVE[dealtRoles(w, gameId).indexOf('assassin')]!;
    const cards = FIVE.map((p) => w.transport.last(p.id)!.message);
    for (const lang of ['zh-hant', 'en']) {
      const read = FIVE.flatMap((p, i) =>
        p.lang === lang ? [{p, text: withoutSeat(cards[i]!.text)}] : [],
      );
      expect(new Set(read.map(({text}) => text.split('\n')[0])).size).toBe(1);
      // Whoever has nothing to answer reads the same, good or evil.
      expect(new Set(read.flatMap(({p, text}) => (p === assassin ? [] : [text]))).size).toBe(1);
    }
    // Nobody is named as waited for, on any card.
    for (const card of cards) expect(card.text).not.toMatch(/等 \d|waiting for/);
  });

  it('online the assassination calls everyone too, but whoever was there a moment ago', async () => {
    const {w} = await started({online: true});
    const bySeat = [...FIVE].reverse();
    const from = await assassination(w, bySeat, 31_000);
    // Seat 2 played the last card.
    expect(rang(w, from, bySeat)).toEqual(bySeat.map((_, i) => (i === 1 ? [] : ['buzz'])));
  });

  it('🔔 in the assassination: every phone rings again, and the host learns no number', async () => {
    const {w} = await started();
    await assassination(w);
    await tick(w, 60_000);
    await w.tap(FIVE[0]!, '⋯');
    const from = w.transport.calls.length;
    const answer = await w.tap(FIVE[0]!, '提醒');
    expect(answer?.text).toBe('🔔 已提醒還沒確定的玩家');
    expect(rang(w, from)).toEqual(FIVE.map(() => ['buzz']));
    for (const p of FIVE) expect(isCard(w.transport.last(p.id)!.message)).toBe(true);
  });

  it('an Assassin who leaves: whoever stands in is asked without a sound', async () => {
    const {w, gameId} = await started();
    await assassination(w);
    const roles = dealtRoles(w, gameId);
    const assassin = FIVE[roles.indexOf('assassin')]!;
    const standIn = FIVE[roles.findIndex((r) => evil(r) && r !== 'assassin')]!;
    const buttons = (p: Person) => rowsOf(w.transport.last(p.id)!.message).length;
    expect(buttons(standIn)).toBe(1);
    const from = w.transport.calls.length;
    await w.say(assassin, '/leave');
    await w.tap(assassin, assassin.lang === 'en' ? 'Leave' : '確定離開');
    expect(buttons(standIn)).toBeGreaterThan(1);
    // Everyone hears that a seat left, and the card comes back below that without a sound. (The new host, who is told so,
    // hears one more.)
    const host = w.tableOf(standIn)!.host_user_id;
    const others = FIVE.filter((p) => p !== assassin && p.id !== host);
    expect(others).toContain(standIn);
    expect(rang(w, from, others)).toEqual(others.map(() => ['buzz', 'silent']));
  });

  it('a restart that finds no card there: each chat gets one, and no phone rings', async () => {
    const {w} = await started();
    await assassination(w);
    w.runner.stop();
    await loseCards(w, FIVE);
    const from = w.transport.calls.length;
    const again = world({store: w.store, scheduler: w.scheduler, transport: w.transport, games});
    again.runner.recover(again.scheduler.now());
    await again.settle();
    expect(rang(again, from)).toEqual(FIVE.map(() => ['silent']));
    for (const p of FIVE) {
      const cards = again.transport.screen(p.id).filter((m) => isCard(m.message));
      expect(cards).toEqual([again.transport.last(p.id)]);
      expect(again.pinned(p)).toEqual([]);
      // Nothing else in the chat can still be answered: the role card's 👁 and 🖼 are not the game's.
      const others = again.transport.screen(p.id).slice(0, -1);
      expect(others.flatMap((m) => optionsOf(m.message, avalon.ns))).toEqual([]);
    }
  });
});
