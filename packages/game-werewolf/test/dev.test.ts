import {createRng, isRejection, type DevDeal, type DevStance} from '@boardless/engine';
import {deepEqual, playRandom, replay} from '@boardless/engine/testkit';
import fc from 'fast-check';
import {describe, expect, it} from 'vitest';
import {werewolfGame, werewolfRules, type RoleId} from '../src/index.js';
import type {WerewolfAction, WerewolfEvent, WerewolfState} from '../src/rules.js';
import {
  dawn,
  dealt,
  decide,
  endSpeeches,
  night,
  NINE,
  passSteps,
  pickAt,
  play,
  T0,
  TEN,
  witchAsks,
} from './helpers.js';

/**
 * The owner's dev tools in the game (16, 2026-10-12): a pinned role swapped into the deal, and 矛盾 — the shield (盾:
 * while on, nobody else's move can take the seat out: no kill, poison, exile ballot, shot, take or duel may pick it, and
 * a kill decided on it before it came on does nothing at dawn) or the spear (矛: the fake players aim at it, and never
 * protect it), one at a time. 🔮's roles too. The bot's tests cover the buttons and the commands.
 */

type Dealt = Extract<WerewolfEvent, {type: 'Dealt'}>;

/** The dev tools' 矛盾 on a seat, as the system dispatches it. */
const stance = (s: WerewolfState, seat: number, to: DevStance | null) =>
  play(s, 'system', {type: 'stance', seat, stance: to}).state;
/** The dev tools' shield on a seat, on or off. */
const shield = (s: WerewolfState, seat: number, on = true) => stance(s, seat, on ? 'shield' : null);

/** A fake player's move at a seat (the dev tools' `autoplay`), with a draw of its own. */
const fake = (s: WerewolfState, seat: number, seed = 'fake') =>
  werewolfRules.autoplay!(s, seat, createRng(seed));
/** The targets a fake's move names over forty draws (`target` of a night pick, a vote, an aim or a duel). */
const targets = (s: WerewolfState, seat: number): Set<number> =>
  new Set(
    Array.from({length: 40}, (_, i) => {
      const a = fake(s, seat, `draw${i}`);
      return a && 'target' in a ? a.target : -1;
    }),
  );

/** The night prompt's, the vote's or a death step's seat buttons for a seat, as their args. */
const args = (s: WerewolfState, seat: number, key: string) =>
  werewolfRules
    .prompts(s, seat)
    .filter((p) => p.key === key)
    .flatMap((p) => p.options.map((o) => o.arg));

describe('a pinned role (🎭)', () => {
  const settings = werewolfRules.settings.defaults(6, 'in_person');
  const deal = (dev?: DevDeal) =>
    werewolfRules.setup({
      players: 6,
      settings,
      mode: 'in_person',
      rng: createRng('pin'),
      now: T0,
      ...(dev ? {dev} : {}),
    });

  it('is dealt to its seat, the rest of the deal the same shuffle; a role not in play changes nothing', () => {
    const plain = (deal()[0] as Dealt).roles;
    for (const role of ['witch', 'seer', 'wolf', 'villager'] as const) {
      const pinned = (deal({pins: [{seat: 1, role}]})[0] as Dealt).roles;
      expect(pinned[0]).toBe(role);
      expect([...pinned].sort()).toEqual([...plain].sort());
      expect(pinned.filter((r, i) => r !== plain[i]).length).toBeLessThanOrEqual(2);
    }
    // The pin draws nothing: the night falls the same.
    expect(deal({pins: [{seat: 3, role: 'witch'}]}).at(-1)).toEqual(deal().at(-1));
    // No guard at six: the deal as it was shuffled.
    expect((deal({pins: [{seat: 1, role: 'guard'}]})[0] as Dealt).roles).toEqual(plain);
  });
});

describe('the dev shield (🛡️)', () => {
  it('is on from the deal when the dev tools say so, public, and only the system turns it on or off', () => {
    const events = werewolfRules.setup({
      players: 6,
      settings: werewolfRules.settings.defaults(6, 'in_person'),
      mode: 'in_person',
      rng: createRng('shield'),
      now: T0,
      dev: {
        stances: [
          {seat: 1, stance: 'shield'},
          {seat: 9, stance: 'shield'},
        ],
      },
    });
    // Seat 9 isn't at a six-seat table.
    expect(events.map((e) => e.type)).toEqual(['Dealt', 'StanceSet', 'NightFell']);
    let s = events.reduce(werewolfRules.evolve, werewolfRules.initial());
    expect(werewolfRules.view(s, 'public').shielded).toEqual([1]);
    expect(werewolfRules.view(s, {seat: 4}).shielded).toEqual([1]);
    expect(werewolfRules.stances!(s)).toEqual([{seat: 1, stance: 'shield'}]);
    for (const actor of [{seat: 1}, {seat: 2}, 'host'] as const) {
      expect(decide(s, actor, {type: 'stance', seat: 1, stance: null})).toEqual({
        rejected: 'not_a_seat',
      });
    }
    expect(decide(s, 'system', {type: 'stance', seat: 1, stance: 'shield'})).toEqual([]);
    s = shield(s, 1, false);
    expect(werewolfRules.view(s, 'public').shielded).toEqual([]);
    // Off, it stays listed: the owner's board keeps its buttons.
    expect(werewolfRules.stances!(s)).toEqual([{seat: 1, stance: null}]);
    expect(werewolfRules.stance!(s, 1, 'shield')).toEqual({
      type: 'stance',
      seat: 1,
      stance: 'shield',
    });
    // A game without the dev tools has none.
    expect(werewolfRules.stances!(dealt(NINE))).toEqual([]);
  });

  it('keeps the wolves off the seat at night — a secret refusal — while anyone else may pick it', () => {
    let s = shield(dealt(NINE, {decoys: true}), 4);
    expect(decide(s, {seat: 7}, {type: 'night', target: 4})).toEqual({
      rejected: 'shielded',
      params: {seat: 4},
      secret: true,
    });
    // The night prompt is still the same for everyone: 4 is a button, its meaning the role's.
    expect(args(s, 7, 'night')).toContain('4');
    // A decoy's suspect and the seer's check harm nobody.
    expect(() => pickAt(s, 5, 4)).not.toThrow();
    expect(() => pickAt(s, 1, 4)).not.toThrow();
    // A wolf's own seat is the rules' business (the dev shield isn't asked).
    s = shield(s, 7);
    expect(decide(s, {seat: 7}, {type: 'night', target: 7})).not.toHaveProperty('rejected');
  });

  it('keeps the witch’s poison off the seat; she may still save it', () => {
    let s = shield(dealt(NINE), 4);
    for (const w of [7, 8, 9]) s = pickAt(s, w, 5).state;
    s = pickAt(s, 1, 7).state;
    expect(witchAsks(s, 2)).toBe('save');
    s = pickAt(s, 2, 0).state;
    expect(witchAsks(s, 2)).toBe('poison');
    expect(decide(s, {seat: 2}, {type: 'night', target: 4})).toMatchObject({
      rejected: 'shielded',
      secret: true,
    });
    s = dawn(pickAt(s, 2, 6).state).state;
    expect(s.deaths.map((d) => d.seat).sort()).toEqual([5, 6]);
  });

  it('spares the seat at dawn when the pack decided on it before the shield came on', () => {
    let s = dealt(NINE);
    for (const w of [7, 8, 9]) s = pickAt(s, w, 4).state;
    expect(s.tonight!.kill).toBe(4);
    s = shield(s, 4);
    s = pickAt(s, 1, 7).state;
    s = pickAt(pickAt(s, 2, 0).state, 2, 0).state;
    s = dawn(s).state;
    expect(s.alive[3]).toBe(true);
    expect(s.deaths).toEqual([]);
    expect(s.nights[0]).toMatchObject({kill: 4, deaths: []});
  });

  it('turned on, takes the seat out of what already aims at it: the wolves’ picks — confirmed too — and the poison', () => {
    let s = dealt(NINE);
    s = pickAt(s, 7, 4).state;
    s = play(s, {seat: 8}, {type: 'night', target: 4}).state;
    s = shield(s, 4);
    expect(s.tonight!.picks.slice(6, 8)).toEqual([null, null]);
    expect(s.tonight!.confirmed[6]).toBe(false);
    // The pack picks again — and decides — without a tie only the shielded seat could break.
    for (const w of [7, 8, 9]) s = pickAt(s, w, 5).state;
    expect(s.tonight!.kill).toBe(5);
    // The witch's poison, picked but not confirmed, goes too.
    s = pickAt(s, 2, 0).state;
    s = shield(play(s, {seat: 2}, {type: 'night', target: 6}).state, 6);
    expect(s.tonight!.picks[1]).toBeNull();
    expect(decide(s, {seat: 2}, {type: 'confirm'})).toEqual({rejected: 'no_pick'});
  });

  it('in a two-part night, sends a wolf through its first part back to it when its pick was the seat', () => {
    let s = dealt(NINE, {decoys: true, twoPart: true});
    s = pickAt(s, 7, 4).state;
    expect(s.tonight!.answered[6]).toBe(1);
    s = shield(s, 4);
    expect(s.tonight!.answered[6]).toBe(0);
    expect(s.tonight!.first[6]).toBeNull();
    expect(decide(s, {seat: 7}, {type: 'night', target: 4})).toMatchObject({
      rejected: 'shielded',
    });
  });

  it('keeps the seat out of the exile vote: no button, a ballot refused, one cast before voided', () => {
    let s = endSpeeches(passSteps(night(dealt(NINE), {kill: 5}).state));
    expect(s.stage).toBe('vote');
    s = play(s, {seat: 1}, {type: 'vote', target: 4}).state;
    s = play(s, {seat: 1}, {type: 'confirm'}).state;
    s = shield(s, 4);
    expect(s.vote!.ballots[0]).toBeNull();
    expect(s.vote!.confirmed[0]).toBe(false);
    for (const voter of s.vote!.voters) expect(args(s, voter, 'vote')).not.toContain('4');
    expect(decide(s, {seat: 1}, {type: 'vote', target: 4})).toEqual({
      rejected: 'shielded',
      params: {seat: 4},
    });
    // Off again: a candidate like anyone.
    s = shield(s, 4, false);
    expect(args(s, 1, 'vote')).toContain('4');
  });

  it('keeps a dying player’s aim off the seat — the same for every death — and undoes one taken before', () => {
    // The hunter (3) dies in the night: his step.
    let s = night(dealt(NINE), {kill: 3}).state;
    expect(s.stage).toBe('death');
    s = play(s, {seat: 3}, {type: 'aim', target: 4}).state;
    s = shield(s, 4);
    expect(s.step!.aim).toBeNull();
    // The step still shows every living seat (the screen draws them all): the press is refused in words, not stale.
    expect(args(s, 3, 'death')).toContain('4');
    expect(decide(s, {seat: 3}, {type: 'aim', target: 4})).toEqual({
      rejected: 'shielded',
      params: {seat: 4},
    });
    s = play(s, {seat: 3}, {type: 'aim', target: 7}).state;
    expect(play(s, {seat: 3}, {type: 'shoot'}).state.alive[6]).toBe(false);
  });

  it('keeps the knight’s duel off the seat, typed or on ⚡ — refused secretly, whatever the seat is', () => {
    const roles: RoleId[] = [
      'seer',
      'witch',
      'knight',
      'villager',
      'villager',
      'villager',
      'wolf',
      'wolf',
      'wolfKing',
    ];
    let s = shield(night(dealt(roles), {kill: 0}).state, 7);
    expect(s.stage).toBe('speech');
    expect(decide(s, {seat: 3}, {type: 'duel', target: 7})).toEqual({
      rejected: 'shielded',
      params: {seat: 7},
      secret: true,
    });
    s = play(s, {seat: 3}, {type: 'ability', open: true}).state;
    const screen = werewolfRules.prompts(s, 3).find((p) => p.key === 'ability')!;
    expect(screen.options.map((o) => o.arg)).not.toContain('d7');
    expect(screen.options.map((o) => o.arg)).toContain('d8');
  });

  it('turned off, lets the seat be picked and killed as usual', () => {
    let s = shield(shield(dealt(NINE), 4), 4, false);
    s = night(s, {kill: 4, check: 7}).state;
    expect(s.deaths.map((d) => d.seat)).toEqual([4]);
  });

  it('replays: a log with 矛盾 in it — and 16’s first build’s Shielded — rebuilds the same state', () => {
    let s = shield(dealt(NINE), 4);
    const events: WerewolfEvent[] = [];
    const log = (r: {state: WerewolfState; events: WerewolfEvent[]}) => {
      events.push(...r.events);
      return r.state;
    };
    s = log(night(s, {kill: 5, check: 7}));
    s = log(play(s, 'system', {type: 'stance', seat: 4, stance: 'spear'}));
    s = log(play(s, 'system', {type: 'stance', seat: 4, stance: null}));
    const start: WerewolfEvent[] = [
      {type: 'Dealt', players: 9, settings: dealt(NINE).settings, roles: NINE},
      {type: 'NightFell', night: 1, at: T0, minEnd: T0, endDelay: 0},
      {type: 'Shielded', seat: 4, on: true},
    ];
    expect(deepEqual(replay(werewolfGame, [...start, ...events]), s)).toBe(true);
  });

  it('fake players never take a shielded seat out, and every game still ends (random games)', () => {
    fc.assert(
      fc.property(
        fc.integer({min: 6, max: 12}),
        fc.string({minLength: 1, maxLength: 16}),
        fc.boolean(),
        fc.boolean(),
        fc.boolean(),
        (players, seed, inPerson, sheriff, custom) => {
          const mode = inPerson ? 'in_person' : 'online';
          const preset = {...werewolfRules.settings.defaults(players, mode), sheriff, timers: true};
          // With the knight and the white wolf king when 自訂 fits this count, for the duel and the take.
          const special = {...preset, roles: 'custom' as const, knight: true, whiteWolf: true};
          const settings =
            custom && werewolfRules.settings.validate(special, players, mode).length === 0
              ? special
              : preset;
          const result = playRandom(werewolfGame, {
            players,
            seed,
            mode,
            settings,
            timeouts: 0.15,
            dev: {pins: [{seat: 1, role: 'witch'}], stances: [{seat: 1, stance: 'shield'}]},
          });
          const state = result.state as WerewolfState;
          // 🎭: the witch at every count's preset or custom pick that has one.
          expect(state.roles[0]).toBe('witch');
          // 🛡️: out only by its own move — never a kill, a poison, a vote, a shot, a take or a duel aimed at it.
          const death = state.deaths.find((d) => d.seat === 1);
          if (death) expect(['boom', 'duel']).toContain(death.cause);
          for (const e of result.events as WerewolfEvent[]) {
            if (e.type === 'Shot' || e.type === 'Aimed') expect(e.target).not.toBe(1);
            if (e.type === 'Dueled') expect(e.target).not.toBe(1);
            if (e.type === 'Exiled') expect(e.seat).not.toBe(1);
          }
          expect(deepEqual(replay(werewolfGame, result.events), result.state)).toBe(true);
        },
      ),
      {numRuns: 150},
    );
  });
});

/**
 * Every fake move in seat order, round after round — and the system's dawn once a night's picks are in — until `done`
 * or nobody has a move: a table of fake players, as the dev tools run one.
 */
function fakesUntil(state: WerewolfState, done: (s: WerewolfState) => boolean): WerewolfState {
  let s = state;
  for (let round = 0; round < 100 && !done(s); round++) {
    let moved = false;
    for (let seat = 1; seat <= s.players && !done(s); seat++) {
      const action = fake(s, seat, `round${round}:${seat}`);
      if (!action) continue;
      const result = decide(s, {seat}, action);
      if (isRejection(result)) continue;
      s = result.reduce(werewolfRules.evolve, s);
      moved = true;
    }
    if (!moved && s.stage === 'night' && s.tonight?.dawnAt != null) s = dawn(s).state;
    else if (!moved) break;
  }
  return s;
}

describe('the dev spear (🔱)', () => {
  it('is set from the deal or by the system, one at a time with the shield, and public', () => {
    const events = werewolfRules.setup({
      players: 6,
      settings: werewolfRules.settings.defaults(6, 'in_person'),
      mode: 'in_person',
      rng: createRng('spear'),
      now: T0,
      dev: {stances: [{seat: 2, stance: 'spear'}]},
    });
    expect(events.map((e) => e.type)).toEqual(['Dealt', 'StanceSet', 'NightFell']);
    let s = events.reduce(werewolfRules.evolve, werewolfRules.initial());
    expect(werewolfRules.view(s, {seat: 5})).toMatchObject({speared: [2], shielded: []});
    // The shield in its place: one at a time.
    s = stance(s, 2, 'shield');
    expect(werewolfRules.view(s, 'public')).toMatchObject({speared: [], shielded: [2]});
    s = stance(s, 2, 'spear');
    expect(werewolfRules.view(s, 'public')).toMatchObject({speared: [2], shielded: []});
    expect(werewolfRules.stances!(s)).toEqual([{seat: 2, stance: 'spear'}]);
    expect(decide(s, {seat: 2}, {type: 'stance', seat: 2, stance: null})).toEqual({
      rejected: 'not_a_seat',
    });
    // The spear decides nothing: a person may pick whom they like, the seat itself included.
    expect(decide(s, {seat: 2}, {type: 'night', target: 5})).not.toHaveProperty('rejected');
  });

  it('draws the fake wolves’ kill — a wolf’s own seat too — unless a packmate confirmed another', () => {
    const s = stance(dealt(NINE), 4, 'spear');
    for (const w of [7, 8, 9]) expect(targets(s, w)).toEqual(new Set([4]));
    // The owner a wolf: the pack goes for them.
    expect(targets(stance(dealt(NINE), 7, 'spear'), 8)).toEqual(new Set([7]));
    // A confirmed pick comes first, so a fake's ✅ never leaves the pack split (wolf_tie).
    let led = play(s, {seat: 7}, {type: 'night', target: 5}).state;
    led = play(led, {seat: 7}, {type: 'confirm'}).state;
    expect(targets(led, 8)).toEqual(new Set([5]));
    // The spear's own seat plays as it likes: its moves are its own.
    expect(targets(stance(dealt(NINE), 7, 'spear'), 7)).not.toEqual(new Set([7]));
  });

  it('draws the seer’s check and the poison, never the guard or the antidote', () => {
    // Ten seats: 1 seer, 2 witch, 3 hunter, 4 guard, 8–10 wolves; the spear on 5.
    const s = stance(dealt(TEN), 5, 'spear');
    expect(targets(s, 1)).toEqual(new Set([5]));
    expect(targets(s, 4).has(5)).toBe(false);
    // The pack takes 5: the witch doesn't save it.
    let w = s;
    for (const wolf of [8, 9, 10]) w = pickAt(w, wolf, 5).state;
    expect(witchAsks(w, 2)).toBe('save');
    expect(targets(w, 2)).toEqual(new Set([0]));
    // The pack takes 6 and she lets it: her poison, when she uses it, goes to 5.
    let p = s;
    for (const wolf of [8, 9, 10]) p = pickAt(p, wolf, 6).state;
    p = pickAt(p, 2, 0).state;
    expect(witchAsks(p, 2)).toBe('poison');
    expect(targets(p, 2)).toEqual(new Set([0, 5]));
  });

  it('a night of fake players kills the spear’s hunter by the pack — so he may shoot', () => {
    let s = stance(dealt(TEN), 3, 'spear');
    s = fakesUntil(s, (x) => x.stage !== 'night');
    expect(s.deaths.find((d) => d.seat === 3)).toMatchObject({cause: 'wolves'});
    expect(s.stage).toBe('death');
  });

  it('draws a dying player’s shot, the exile votes and the knight’s duel', () => {
    // The hunter (3) dies in the night: his shot goes to the spear.
    const shot = stance(night(dealt(NINE), {kill: 3}).state, 5, 'spear');
    expect(fake(shot, 3)).toEqual({type: 'aim', target: 5});
    // The day's vote: every fake ballot is for 4, or none (an abstention now and then).
    const vote = stance(endSpeeches(passSteps(night(dealt(NINE), {kill: 6}).state)), 4, 'spear');
    expect(vote.stage).toBe('vote');
    for (const voter of vote.vote!.voters.filter((v) => v !== 4)) {
      expect(targets(vote, voter)).toEqual(new Set([0, 4]));
    }
    // The knight, when he duels, duels the spear.
    const roles: RoleId[] = [
      'seer',
      'witch',
      'knight',
      'villager',
      'villager',
      'villager',
      'wolf',
      'wolf',
      'wolfKing',
    ];
    let day = stance(night(dealt(roles), {kill: 0}).state, 5, 'spear');
    while (day.speeches!.order[day.speeches!.at] !== 3) {
      day = play(day, {seat: day.speeches!.order[day.speeches!.at]!}, {type: 'endSpeech'}).state;
    }
    const duels = Array.from({length: 40}, (_, i) => fake(day, 3, `duel${i}`)).filter(
      (a): a is Extract<WerewolfAction, {type: 'duel'}> => a?.type === 'duel',
    );
    expect(duels.length).toBeGreaterThan(0);
    expect(new Set(duels.map((d) => d.target))).toEqual(new Set([5]));
  });

  it('every fake aim, duel, vote and badge it can draw goes to it (random games)', () => {
    let runs = 0;
    let fell = 0;
    fc.assert(
      fc.property(
        fc.integer({min: 6, max: 12}),
        fc.string({minLength: 1, maxLength: 16}),
        fc.boolean(),
        fc.boolean(),
        fc.boolean(),
        (players, seed, inPerson, sheriff, custom) => {
          const mode = inPerson ? 'in_person' : 'online';
          const preset = {...werewolfRules.settings.defaults(players, mode), sheriff, timers: true};
          const special = {...preset, roles: 'custom' as const, knight: true, whiteWolf: true};
          const settings =
            custom && werewolfRules.settings.validate(special, players, mode).length === 0
              ? special
              : preset;
          const missed: string[] = [];
          const result = playRandom(werewolfGame, {
            players,
            seed,
            mode,
            settings,
            timeouts: 0.15,
            dev: {stances: [{seat: 1, stance: 'spear'}]},
            onCommand: (before, command, decided) => {
              const s = before as WerewolfState;
              const a = command.action as WerewolfAction;
              const actor = command.actor;
              if (isRejection(decided) || typeof actor !== 'object' || actor.seat === 1) return;
              if (!s.alive[0]) return;
              const off = (target: number) => target !== 0 && target !== 1;
              if ((a.type === 'aim' || a.type === 'duel') && a.target !== 1) missed.push(a.type);
              if (a.type === 'vote' && off(a.target) && s.vote?.candidates.includes(1)) {
                missed.push('vote');
              }
              if (a.type === 'badge' && off(a.target) && s.idiot !== 1) missed.push('badge');
            },
          });
          expect(missed).toEqual([]);
          runs += 1;
          if (!(result.state as WerewolfState).alive[0]) fell += 1;
          expect(deepEqual(replay(werewolfGame, result.events), result.state)).toBe(true);
        },
      ),
      {numRuns: 120},
    );
    // The point of it: the seat rarely lives to the end.
    expect(fell / runs).toBeGreaterThan(0.9);
  });
});

describe('🔮 透視: who holds what', () => {
  it('lists every seat’s role, out once dead — for the dev tools’ board only', () => {
    const s = night(dealt(NINE), {kill: 4}).state;
    expect(werewolfRules.seatRoles!(s)).toEqual(
      NINE.map((role, i) => ({seat: i + 1, role, out: i === 3})),
    );
  });
});
