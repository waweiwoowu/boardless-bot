import {createRng, type GameDef} from '@boardless/engine';
import {spyGame, type SpyEvent} from '@boardless/game-spy';
import {describe, expect, it} from 'vitest';
import {
  drawMoves,
  fitsTheScreen,
  isCard,
  optionsOf,
  peopleOf,
  rowsOf,
  staysStill,
  type CardGame,
  type CardSetup,
} from './helpers/card-games.js';
import {height, SCREEN} from './helpers/phone.js';
import {world, type Person, type World} from './helpers/world.js';

/**
 * 誰是臥底 on its card through the whole core (20261225's 03 §4), over random games of up to twelve people who describe,
 * talk, vote, open pages and let the time run out: whatever anybody else does while a question is open, four things stay
 * still in a chat — the card is the last message, and its lines, its rows of buttons and its longest line don't change —
 * so no button moves under a finger. And no card is taller than a phone's screen.
 */

interface Setup extends CardSetup {
  blank: boolean;
}

const NS = ['ds', 'v', 'gs'];

const spy: CardGame<Setup> = {
  ns: NS,
  setup(seed, over = {}) {
    const rng = createRng(seed);
    return {
      players: 4 + rng.int(9),
      online: rng.bool(),
      blank: rng.bool(),
      long: rng.bool(),
      moves: drawMoves(rng, 60),
      ...over,
    };
  },
  table,
  // A description is typed online (any length, never a word), the rest is a tap.
  async answer({w, who, options, n, i, press}, s) {
    if (options[0]!.startsWith('ds:') && s.online && Math.floor(n / 16) % 20 < 8) {
      await w.say(who, `${i}${'說得很長的一句話'.repeat(12)}`.slice(0, 1 + (n % 100)));
    } else await press(options[Math.floor(n / 320) % options.length]!);
  },
};

async function table(s: Setup): Promise<{w: World; all: Person[]}> {
  const all = peopleOf(s);
  const w = world({codes: ['4821'], games: [spyGame as GameDef]});
  await w.say(all[0]!, '/new 誰是臥底');
  if (s.online) {
    await w.tap(all[0]!, '設定');
    await w.tap(all[0]!, '線上');
    await w.tap(all[0]!, '返回');
  }
  for (const p of all.slice(1)) await w.say(p, '/join 4821');
  const {id, settings_json} = w.tableOf(all[0]!)!;
  const blank = s.blank && s.players >= 6;
  w.store.tables.setSettings(
    id,
    JSON.stringify({...JSON.parse(settings_json), blank, blankGuess: blank}),
    w.scheduler.now(),
  );
  await w.say(all[0]!, '/go');
  return {w, all};
}

describe('a card while a question is open (03 §4)', () => {
  it('stays the last message, and nobody else’s move changes its lines, its rows or its width', async () => {
    const {compared, reminded} = await staysStill(spy, 40);
    expect(compared).toBeGreaterThan(200);
    expect(reminded).toBeGreaterThan(2);
  }, 60_000);

  it('is never taller than a phone’s screen, its record aside', async () => {
    // The test sees big ones: twelve long descriptions over the vote's buttons.
    expect(await fitsTheScreen(spy, 25, {players: 12})).toBeGreaterThan(SCREEN * 0.9);
  }, 60_000);

  it('has the vote’s buttons two to a row at a usual table, the same on 📜 (the owner’s check, 2026-12-25)', async () => {
    const s: Setup = {players: 6, online: true, blank: false, long: false, moves: []};
    const {w, all} = await table(s);
    const id = w.tableOf(all[0]!)!.id;
    const order = w.store.games
      .events(w.runner.gameOf(id)!)
      .map((e) => JSON.parse(e.payload_json) as SpyEvent)
      .flatMap((e) => (e.type === 'RoundBegan' ? e.order : []));
    // As the start shuffled them, by the numbers their own cards say.
    const seats = w.store.seats.list(id);
    for (const seat of order) {
      const who = all.find((p) => p.id === seats.find((x) => x.seat_no === seat)!.user_id)!;
      await w.say(who, '下雨天特別想要，冬天的時候更想要來一杯');
    }
    const rows = () => rowsOf(w.transport.last(all[0]!.id)!.message);
    expect(rows().map((r) => r.length)).toEqual([2, 2, 2, 1, 3]);
    const options = rows().slice(0, -1);
    await w.tap(all[0]!, '📜');
    expect(rows().slice(0, -1)).toEqual(options);
  });

  it('puts the longest table on one screen: twelve seats, every description a hundred characters', async () => {
    const s: Setup = {players: 12, online: true, blank: true, long: true, moves: []};
    const {w, all} = await table(s);
    const events = () =>
      w.store.games
        .events(w.runner.gameOf(w.tableOf(all[0]!)!.id)!)
        .map((e) => JSON.parse(e.payload_json) as SpyEvent);
    const bySeat = [...all].reverse();
    const order = events().flatMap((e) => (e.type === 'RoundBegan' ? e.order : []));
    for (const seat of order) await w.say(bySeat[seat - 1]!, '長'.repeat(100));
    expect(events().some((e) => e.type === 'VoteBegan')).toBe(true);
    for (const p of all) {
      const {message} = w.transport.last(p.id)!;
      expect(isCard(message)).toBe(true);
      expect(height(message)).toBeLessThanOrEqual(SCREEN);
      // Everyone's line is there, cut alike.
      expect(message.text.split('\n').filter((l) => /^\d+ .*[：:].*長/.test(l))).toHaveLength(12);
      expect(optionsOf(message, NS).filter((d) => d.startsWith('v:'))).toHaveLength(13);
    }
  });
});
