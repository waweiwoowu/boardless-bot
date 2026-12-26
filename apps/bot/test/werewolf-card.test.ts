import {createRng, type GameDef} from '@boardless/engine';
import {werewolfGame} from '@boardless/game-werewolf';
import {describe, expect, it} from 'vitest';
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
import {
  autoplayAll,
  confirm,
  games,
  NO_SHERIFF,
  ONE_PART,
  said,
  seatButton,
  seatsOf,
  SIX,
  started,
  tick,
} from './helpers/werewolf.js';
import {PEOPLE, world, type Person, type World} from './helpers/world.js';

/**
 * 狼人殺 on its card through the whole core (20261225's 03 §4), over random games of six to twelve people who pick at
 * night, run for sheriff, speak, vote, open ⚡, talk, turn pages and let the time run out: whatever anybody else does while
 * a question is open, nothing moves under a finger, and no card is taller than a phone's screen. Then what the phones
 * on one table must not tell by night: who acts, who has done, and whom the game waits for.
 */

interface Setup extends CardSetup {
  /** What differs from the mode's own defaults. */
  settings: Record<string, unknown>;
}

const werewolf: CardGame<Setup> = {
  ns: ['nt', 'en', 'cp', 'dt', 'bd', 'dr', 'sp', 'v', 'ab'],
  setup(seed, over = {}) {
    const rng = createRng(seed);
    const online = rng.bool();
    const players = 6 + rng.int(7);
    return {
      players,
      online,
      long: rng.bool(),
      settings: {
        timers: online ? rng.int(4) > 0 : rng.int(3) > 0,
        sheriff: rng.int(3) > 0,
        decoys: online ? rng.int(3) === 0 : rng.int(4) > 0,
        twoPart: rng.bool(),
        nightMin: 0,
        lastWords: ['first_night', 'always', 'never'][rng.int(3)],
        ...(players >= 9 ? {roles: 'custom', knight: rng.bool(), whiteWolf: rng.bool()} : {}),
      },
      moves: drawMoves(rng, 300),
      ...over,
    };
  },
  async table(s) {
    const all = peopleOf(s);
    const w = world({codes: ['4821'], games: [werewolfGame as GameDef]});
    await w.say(all[0]!, '/new 狼人殺');
    if (s.online) {
      await w.tap(all[0]!, '設定');
      await w.tap(all[0]!, '線上');
      await w.tap(all[0]!, '返回');
    }
    for (const p of all.slice(1)) await w.say(p, '/join 4821');
    const {id, settings_json} = w.tableOf(all[0]!)!;
    const settings = {...JSON.parse(settings_json), ...s.settings};
    w.store.tables.setSettings(id, JSON.stringify(settings), w.scheduler.now());
    await w.say(all[0]!, '/go');
    return {w, all};
  },
  // The step, until the seat has answered it.
  asks: (m) =>
    rowsOf(m)
      .flat()
      .some((b) => /^✅ (已確定|Confirmed)/.test(b.label))
      ? null
      : m.text.split('\n')[0]!,
  // Mostly somebody the game waits for: twelve seats have a night to get through.
  who(w, all, n) {
    const {id} = w.tableOf(all[0]!)!;
    const awaited = w.runner.awaited(w.runner.gameOf(id)!);
    if (n % 4 === 0 || awaited.length === 0) return all[n % all.length]!;
    const seat = awaited[n % awaited.length]!;
    const user = w.store.seats.list(id).find((x) => x.seat_no === seat)!.user_id;
    return all.find((p) => p.id === user)!;
  },
  async answer({message, options, n, press}) {
    const arg = (data: string) => data.split(':').at(-1)!;
    const find = (x: string) => options.find((o) => arg(o) === x);
    const roll = Math.floor(n / 320) % 20;
    // ⚡ now and then; a self-destruct or a duel seldom, or no day would ever get to its vote.
    const ability = find('ab');
    if (ability && roll === 0) return press(ability);
    const calm = options.filter((o) => !['ab', 'b', 'w'].includes(arg(o)) && !/^d\d/.test(arg(o)));
    const from = calm.length === 0 || roll === 1 ? options : calm;
    // A pick is confirmed once ✅ is coloured, or stands above a 退水; a speech ends most times.
    const ok = find('ok');
    const ready = rowsOf(message)
      .flat()
      .some((b) => 'data' in b && b.data === ok && b.style !== undefined);
    if (ok && ready && roll < 16) return press(ok);
    const done = find('x');
    if (done && roll < 14) return press(done);
    return press(from[n % from.length]!);
  },
};

describe('a card while a question is open (03 §4)', () => {
  it('stays the last message, and nobody else’s move changes its lines, its rows or its width', async () => {
    const {compared, reminded, asked} = await staysStill(werewolf, 30);
    expect(compared).toBeGreaterThan(2000);
    expect(reminded).toBeGreaterThan(20);
    // Every question of the game was asked: the night, the election, a speech, a vote, a PK, a dead player's step.
    expect([...asked].sort()).toEqual(['🌙', '⭐', '🗣', '🗳', '⚖', '💀'].sort());
  }, 120_000);

  it('is never taller than a phone’s screen, its record aside', async () => {
    const over = {players: 12, long: true};
    // The test sees big ones: twelve seats to pick from under a day's news.
    expect(await fitsTheScreen(werewolf, 15, over)).toBeGreaterThan(SCREEN * 0.75);
  }, 120_000);
});

/** What each chat was sent since a call: messages that ring, and those that don't. */
const rang = (w: World, from: number, people: readonly Person[]) =>
  people.map((p) =>
    w.transport.calls
      .slice(from)
      .filter((c) => c.chatId === p.id && c.method === 'send')
      .map((c) => (c.message!.silent ? 'silent' : 'buzz')),
  );
const labels = (w: World, p: Person) => w.buttonsOf(w.transport.last(p.id)!).map((b) => b.label);

/** The game played on by whoever it waits for, as fakes would, until a night falls; how many calls before it did. */
async function untilNight(w: World, gameId: number): Promise<number> {
  const nights = () => w.store.games.events(gameId).filter((e) => e.type === 'NightFell').length;
  const now = nights();
  for (let i = 0; i < 300; i++) {
    const from = w.transport.calls.length;
    // A wolf waits for its pack's picks: whoever can move does, else time passes.
    const moved = w.runner
      .awaited(gameId)
      .some((seat) => w.runner.autoplay(gameId, seat, i, w.scheduler.now()) === 'acted');
    if (!moved) w.scheduler.advance(31_000);
    await w.settle();
    if (nights() > now) return from;
  }
  throw new Error('no night came');
}

const {ming} = PEOPLE;
/** Who is still in, and who is out, as the cards themselves say it: a dead player has nothing to press at night. */
const byLife = (w: World) => {
  const alive = SIX.filter(
    (p) => optionsOf(w.transport.last(p.id)!.message, werewolf.ns).length > 0,
  );
  return {alive, dead: SIX.filter((p) => !alive.includes(p))};
};

describe('what the phones on one table must not tell', () => {
  it.each([
    ['one part', [NO_SHERIFF, ONE_PART]],
    ['two parts', [NO_SHERIFF]],
  ])(
    'a night in %s: whoever moves, every other card changes as often as the next',
    async (_, settings) => {
      const {w, gameId, roles} = await started({settings});
      const wolves = seatsOf(roles, (r) => r === 'wolf');
      const witch = roles.indexOf('witch') + 1;
      const order = [witch, 1, 2, 3, 4, 5, 6].filter(
        (s, i) => i === 0 || (s !== witch && !wolves.includes(s)),
      );
      let moves = 0;
      let changes = 0;
      for (let round = 0; round < 8; round++) {
        for (const seat of [...order, ...wolves]) {
          const from = w.transport.calls.length;
          if (w.runner.autoplay(gameId, seat, round, w.scheduler.now()) !== 'acted') continue;
          await w.settle();
          moves += 1;
          const calls = w.transport.calls.slice(from);
          // No phone rings all night, and what one person's move changes, it changes on everyone's.
          expect(calls.filter((c) => c.method !== 'edit')).toEqual([]);
          const others = SIX.filter((_p, i) => i + 1 !== seat);
          const counts = new Set(others.map((p) => calls.filter((c) => c.chatId === p.id).length));
          expect([...counts], `seat ${seat}, round ${round}`).toHaveLength(1);
          changes += Math.max(...counts);
        }
      }
      expect(w.runner.awaited(gameId)).toEqual([]);
      expect(moves).toBeGreaterThanOrEqual(settings.includes(ONE_PART) ? 12 : 36);
      expect(changes).toBe(1);
    },
  );

  it('nightfall in person rings every living player’s phone once, and no dead one’s; 🔔 the same, whoever is done', async () => {
    const {w, gameId} = await started({settings: [NO_SHERIFF]});
    const from = await untilNight(w, gameId);
    const {alive, dead} = byLife(w);
    expect(dead.length).toBeGreaterThan(0);
    expect(rang(w, from, alive)).toEqual(alive.map(() => ['buzz']));
    expect(rang(w, from, dead).flat()).not.toContain('buzz');
    // Two of them are done with the first step; the host's 🔔 rings alike, and says no number.
    const host = SIX.find((p) => p.id === w.tableOf(ming)!.host_user_id)!;
    for (const p of alive.slice(0, 2)) {
      await w.tap(p, said(p, '🙅 不選', '🙅 Nobody'));
      await confirm(w, p);
    }
    await tick(w, 60_000);
    await w.tap(host, '⋯');
    const bell = w.transport.calls.length;
    expect((await w.tap(host, said(host, '提醒', 'Remind')))?.text).toMatch(/^🔔 [^\d]+$/);
    expect(rang(w, bell, alive)).toEqual(alive.map(() => ['buzz']));
    expect(rang(w, bell, dead).flat()).not.toContain('buzz');
    for (const p of SIX) expect(isCard(w.transport.last(p.id)!.message)).toBe(true);
  });

  it('a pick a role may not make: no card changes and no phone rings', async () => {
    const {w, roles} = await started({settings: [ONE_PART]});
    const seer = SIX[roles.indexOf('seer')]!;
    const from = w.transport.calls.length;
    await w.tap(seer, seatButton(seer, SIX, SIX.indexOf(seer) + 1));
    expect(w.transport.calls.slice(from)).toEqual([]);
  });

  it('⚡ by day is on every living player’s card, and on no dead one’s', async () => {
    const {w, gameId} = await started({settings: [NO_SHERIFF]});
    await autoplayAll(w, gameId, [1, 2, 3, 4, 5, 6]);
    await tick(w, 31_000);
    let seen = 0;
    for (let i = 0; i < 40 && seen < 4; i++) {
      const [seat] = w.runner.awaited(gameId);
      if (seat === undefined) break;
      if (w.last(SIX[seat - 1]!).startsWith('🗣️')) {
        seen += 1;
        const events = w.store.games.events(gameId);
        const deaths = JSON.parse(events.find((e) => e.type === 'DawnBroke')!.payload_json).deaths;
        const out: number[] = deaths.map((d: {seat: number}) => d.seat);
        expect(SIX.map((p) => labels(w, p).some((l) => l.startsWith('⚡')))).toEqual(
          SIX.map((_, n) => !out.includes(n + 1)),
        );
        await w.tap(SIX[seat - 1]!, said(SIX[seat - 1]!, '⏭️ 說完了', '⏭️ Done'));
      } else {
        w.runner.autoplay(gameId, seat, i, w.scheduler.now());
        await w.settle();
      }
    }
    expect(seen).toBeGreaterThan(3);
  });

  it('a restart that finds no card there: each chat gets one, and no phone rings', async () => {
    const {w} = await started();
    w.runner.stop();
    await loseCards(w, SIX);
    const from = w.transport.calls.length;
    const again = world({store: w.store, scheduler: w.scheduler, transport: w.transport, games});
    again.runner.recover(again.scheduler.now());
    await again.settle();
    expect(rang(again, from, SIX)).toEqual(SIX.map(() => ['silent']));
    for (const p of SIX) {
      const cards = again.transport.screen(p.id).filter((m) => isCard(m.message));
      expect(cards).toEqual([again.transport.last(p.id)]);
      expect(again.pinned(p)).toEqual([]);
      const others = again.transport.screen(p.id).slice(0, -1);
      expect(others.flatMap((m) => optionsOf(m.message, werewolf.ns))).toEqual([]);
    }
  });
});

describe('online, where nobody hears a phone', () => {
  it('nightfall rings only who is asked, and nobody’s card says who that is', async () => {
    const {w, gameId, bySeat} = await started({online: true, settings: [NO_SHERIFF]});
    // Whoever typed or tapped a moment ago gets their question in place (Q8): nobody here.
    await tick(w, 31_000);
    const from = await untilNight(w, gameId);
    const asked = bySeat.filter((_, i) => w.runner.awaited(gameId).includes(i + 1));
    expect(asked.length).toBeGreaterThan(0);
    for (const p of bySeat) {
      expect(rang(w, from, [p])[0]!.includes('buzz'), p.name).toBe(asked.includes(p));
      expect(w.last(p)).not.toMatch(/等 \d|waiting for/);
    }
  });

  it('what is said in the election, the day and at a death stands under a heading each', async () => {
    const {w, gameId} = await started({online: true});
    const talkOf = (p: Person) =>
      w.transport.screen(p.id).find((m) => m.message.text.startsWith('💬'))!.message.text;
    const said = new Map<string, string>();
    const kinds: Array<[RegExp, string]> = [
      [/^⭐ (輪到你競選發言|Your campaign speech)/, '⭐ 競選警長'],
      [/^🗣️ (輪到你發言|Your turn to speak)/, '🗣️ 白天發言'],
      [/^💀 (你出局了，說遺言吧|You are out: last words)/, '💀 遺言'],
    ];
    // Everybody plays as fakes would, and says a line whenever they have the floor.
    for (let i = 0; i < 60 && w.tableOf(ming)!.status === 'playing'; i++) {
      for (const p of SIX) {
        const title = w.last(p).split('\n')[0]!;
        const kind = kinds.find(([re]) => re.test(title))?.[1];
        const day = /第 (\d+) 天|Day (\d+)/.exec(title);
        const line = `line ${kind} ${p.id} ${day?.[1] ?? day?.[2]}`;
        if (!kind || said.has(line)) continue;
        said.set(line, `第 ${day![1] ?? day![2]} 天・${kind}`);
        await w.advance(2_000);
        await w.say(p, line);
      }
      const moved = w.runner
        .awaited(gameId)
        .some((seat) => w.runner.autoplay(gameId, seat, i, w.scheduler.now()) === 'acted');
      if (!moved) w.scheduler.advance(31_000);
      await w.settle();
    }
    const text = talkOf(ming);
    expect(new Set([...said.values()].map((x) => x.slice(6)))).toEqual(
      new Set(kinds.map(([, kind]) => kind)),
    );
    // Each block: a blank line, its heading, then what was said in that phase and nothing else.
    const blocks = text.split('\n\n').slice(1);
    for (const block of blocks) {
      const [heading, ...lines] = block.split('\n');
      expect(heading).toMatch(/^— .+ —$/);
      for (const line of lines.filter((x) => !x.startsWith('👻'))) {
        expect(`— ${said.get(line.split('：')[1]!)} —`).toBe(heading);
      }
    }
    expect(blocks.join('\n').match(/line /g)).toHaveLength(said.size);
  });

  describe('a turn to speak that ends without a word', () => {
    const talkOf = (w: World) =>
      w.transport.screen(ming.id).find((m) => m.message.text.startsWith('💬'))!.message.text;
    const silent = (w: World) =>
      [...talkOf(w).matchAll(/^(\d+) .+：（未發言）$/gm)].map((m) => Number(m[1]));
    /** The seats whose speech or last words are over, from the log, in order. */
    const turns = (w: World, gameId: number): number[] => {
      let words = false;
      return w.store.games.events(gameId).flatMap(({payload_json}) => {
        const e = JSON.parse(payload_json) as {type: string; seat: number; lastWords?: boolean};
        if (e.type === 'StepBegan') words = e.lastWords!;
        const over = e.type === 'SpeechEnded' || (words && /^(StepPassed|Shot)$/.test(e.type));
        return over ? [e.seat] : [];
      });
    };
    /** One move of a fake, or time passing where nobody has one. */
    async function step(w: World, gameId: number, i: number): Promise<void> {
      const moved = w.runner
        .awaited(gameId)
        .some((seat) => w.runner.autoplay(gameId, seat, i, w.scheduler.now()) === 'acted');
      if (!moved) w.scheduler.advance(31_000);
      await w.settle();
    }
    const speaking = (w: World) =>
      SIX.find((p) => /^(🗣️|⭐) (輪到你|Your (turn to|campaign) )/u.test(w.last(p)));

    it('says so in the talk, under the phase it was in, but not of whoever typed something', async () => {
      const {w, gameId} = await started({online: true});
      const spoke: number[] = [];
      for (let i = 0; i < 60 && w.tableOf(ming)!.status === 'playing'; i++) {
        const p = speaking(w);
        // Every other speaker says something; the rest press ⏭️ or let their time run out.
        if (p && turns(w, gameId).length % 2 === 0) {
          await w.advance(2_000);
          await w.say(p, 'a word');
          spoke.push(turns(w, gameId).length);
        }
        await step(w, gameId, i);
      }
      const over = turns(w, gameId);
      expect(spoke.length).toBeGreaterThan(2);
      expect(silent(w).length).toBeGreaterThan(2);
      expect(silent(w)).toEqual(over.filter((_, n) => !spoke.includes(n)));
      // The last speaker's silence belongs to the speeches, not to the vote that follows.
      const headings = talkOf(w).match(/^— .+ —$/gm)!;
      for (const h of headings) expect(h).toMatch(/競選警長|警長 PK|白天發言|放逐 PK|遺言/);
    });

    it('claims nothing of a turn that a restart fell into', async () => {
      const {w, gameId} = await started({online: true, settings: [NO_SHERIFF]});
      for (let i = 0; i < 60 && !speaking(w); i++) await step(w, gameId, i);
      const before = silent(w);
      await w.say(speaking(w)!, 'a word');
      w.runner.stop();
      const again = world({store: w.store, scheduler: w.scheduler, transport: w.transport, games});
      expect(again.runner.recover(again.scheduler.now())).toEqual({resumed: 1, ended: 0});
      await again.settle();
      const over = turns(again, gameId).length;
      for (let i = 0; turns(again, gameId).length === over; i++) await step(again, gameId, i);
      expect(silent(again)).toEqual(before);
      for (let i = 0; turns(again, gameId).length === over + 1; i++) await step(again, gameId, i);
      const last = again.transport.screen(ming.id).filter((m) => m.message.text.startsWith('💬'));
      expect(last.at(-1)!.message.text).toMatch(
        new RegExp(`^${turns(again, gameId).at(-1)} .+：（未發言）$`, 'm'),
      );
    });

    it('is not told in person, where people talk out loud', async () => {
      const {w, gameId} = await started({settings: [NO_SHERIFF]});
      for (let i = 0; i < 200 && turns(w, gameId).length < 3; i++) await step(w, gameId, i);
      expect(turns(w, gameId).length).toBeGreaterThanOrEqual(3);
      for (const p of SIX) {
        const sent = w.transport.calls.filter((c) => c.chatId === p.id);
        expect(JSON.stringify(sent)).not.toMatch(/（未發言）|said nothing/);
      }
    });
  });

  it('what the wolves said in a later night goes at dawn with its heading', async () => {
    const {w, gameId, roles, bySeat} = await started({online: true, settings: [NO_SHERIFF]});
    await untilNight(w, gameId);
    const talkOf = (p: Person) =>
      w.transport.screen(p.id).find((m) => m.message.text.startsWith('💬'))!.message.text;
    const wolf = bySeat.find((p, i) => roles[i] === 'wolf' && labels(w, p).length > 3)!;
    const before = talkOf(wolf);
    await w.say(wolf, 'number 3');
    expect(talkOf(wolf)).toMatch(/— (第 2 夜|Night 2) —\n🐺 .+number 3$/);
    for (let i = 0; i < 8 && /^🌙/.test(w.last(wolf)); i++) await tick(w, 31_000);
    expect(w.last(wolf)).not.toMatch(/^🌙/);
    expect(talkOf(wolf)).toBe(before);
  });
});
