import {ActRequest} from '@boardless/ai-protocol';
import {sampleRequest} from '@boardless/ai-protocol/testkit';
import {createRng, isRejection, type Command, type Viewer} from '@boardless/engine';
import {
  assertHidden,
  assertPlainJson,
  deepEqual,
  playRandom,
  replay,
  viewersOf,
} from '@boardless/engine/testkit';
import fc from 'fast-check';
import {describe, expect, it} from 'vitest';
import {
  isWolf,
  werewolfGame,
  werewolfRules,
  type RoleId,
  type WerewolfAction,
  type WerewolfState,
} from '../src/index.js';
import {ROLE_DEFS} from '../src/roles.js';
import {dayAbilities} from '../src/rules.js';
import {DEFAULT_SETTINGS, type WerewolfSettings} from '../src/settings.js';

/**
 * Random legal play over many seeds, counts and settings (03 §14, 06 §13): every game ends, its log replays to the
 * same state, the same seed plays the same game, and no viewer can tell what it may not know — a wolf's pick, the
 * guard's, a vote, the witch's potions, or roles it can't tell apart.
 */

const settingsArb: fc.Arbitrary<WerewolfSettings> = fc.record({
  roles: fc.constantFrom<WerewolfSettings['roles']>('preset', 'custom'),
  wolves: fc.constantFrom<WerewolfSettings['wolves']>(0, 1, 2, 3, 4),
  seer: fc.boolean(),
  witch: fc.boolean(),
  hunter: fc.boolean(),
  guard: fc.boolean(),
  idiot: fc.boolean(),
  win: fc.constantFrom<WerewolfSettings['win']>('sides', 'all'),
  witchSelfSave: fc.constantFrom<WerewolfSettings['witchSelfSave']>(
    'first_night',
    'never',
    'always',
  ),
  witchSeesAfterSave: fc.boolean(),
  guardSaveClash: fc.constantFrom<WerewolfSettings['guardSaveClash']>('dies', 'survives'),
  lastWords: fc.constantFrom<WerewolfSettings['lastWords']>('first_night', 'always', 'never'),
  wolfSplit: fc.constantFrom<WerewolfSettings['wolfSplit']>('plurality', 'agree'),
  exileTie: fc.constantFrom<WerewolfSettings['exileTie']>('pk', 'none'),
  idiotImmune: fc.boolean(),
  deadSeeAll: fc.boolean(),
  decoys: fc.boolean(),
  nightMin: fc.constantFrom(0, 20, 30, 45),
  timers: fc.boolean(),
  nightSeconds: fc.constantFrom(0, 30, 60, 90, 120),
  speechSeconds: fc.constantFrom(0, 60, 90, 120, 180),
  voteSeconds: fc.constantFrom(0, 30, 45, 60, 90),
  lastWordsSeconds: fc.constantFrom(30, 60, 90),
  sheriff: fc.boolean(),
  boom: fc.boolean(),
  campaignBoom: fc.constantFrom<WerewolfSettings['campaignBoom']>('lost', 'next_day'),
  knight: fc.boolean(),
  wolfKing: fc.boolean(),
  whiteWolf: fc.boolean(),
  selfVote: fc.boolean(),
  // The two-part night (Q27): played whenever decoys are on too.
  twoPart: fc.boolean(),
});

/** A count and settings the game accepts: a custom pick that can't be dealt falls back to the preset. */
const gameArb = fc
  .record({
    players: fc.integer({min: 6, max: 12}),
    settings: settingsArb,
    seed: fc.string({minLength: 1, maxLength: 24}),
  })
  .map((g) =>
    werewolfRules.settings.validate(g.settings, g.players, 'in_person').length > 0
      ? {...g, settings: {...g.settings, roles: 'preset' as const}}
      : g,
  );

/**
 * A random game. Deadlines pass now and then — always some: a night whose picks are all in waits for its shortest
 * length (the system's 'dawn' deadline) while the decoys' prompts stay open.
 */
const play = (g: {players: number; settings: WerewolfSettings; seed: string}, timeouts = 0.15) =>
  playRandom(werewolfGame, {
    players: g.players,
    settings: {...g.settings},
    seed: g.seed,
    timeouts,
  });

describe('properties', () => {
  it('every random game ends, and its log replays to the same state', () => {
    fc.assert(
      fc.property(gameArb, (g) => {
        const result = play(g);
        expect(result.outcome.winners.length).toBeGreaterThan(0);
        expect(deepEqual(replay(werewolfGame, result.events), result.state)).toBe(true);
      }),
      {numRuns: 300},
    );
  });

  it('with the timers on and deadlines passing often, every game still ends, replays, and records its defaults', () => {
    fc.assert(
      fc.property(gameArb, (g) => {
        const result = play({...g, settings: {...g.settings, timers: true}}, 0.4);
        expect(deepEqual(replay(werewolfGame, result.events), result.state)).toBe(true);
        for (const lapse of (result.state as WerewolfState).lapses) {
          expect(lapse.seats.length).toBeGreaterThan(0);
        }
      }),
      {numRuns: 150},
    );
  });

  it('the same seed plays the same game', () => {
    fc.assert(
      fc.property(gameArb, (g) => {
        expect(play(g).events).toEqual(play(g).events);
      }),
      {numRuns: 50},
    );
  });

  it('keeps the counts consistent: the dead stay dead, and the game ends exactly when a side has won', () => {
    fc.assert(
      fc.property(gameArb, (g) => {
        playRandom(werewolfGame, {
          players: g.players,
          settings: {...g.settings},
          seed: g.seed,
          timeouts: 0.15,
          onEvent: (state) => {
            const s = state as WerewolfState;
            expect(s.deaths.length).toBe(s.alive.filter((a) => !a).length);
            expect(new Set(s.deaths.map((d) => d.seat)).size).toBe(s.deaths.length);
            if (s.stage === 'over') expect(s.winner).not.toBeNull();
          },
        });
      }),
      {numRuns: 60},
    );
  });
});

// --- secrecy (S1, S4, S5) -------------------------------------------------------------------------------------------

/**
 * Which roles one viewer can tell apart: two seats in the same class look alike to it, so swapping their roles must
 * change nothing it sees. A wolf knows the pack (not which packmate is a special wolf); the seer knows the side of
 * everyone it checked; a dead viewer at a 上帝視角 table knows everything; everyone knows a shooter, an idiot who
 * showed the card and a knight who duelled — and the side of a werewolf that self-destructed or lost a duel (P5).
 */
function classOf(state: WerewolfState, viewer: number | null, seat: number): string {
  const role = state.roles[seat - 1]!;
  const shown =
    state.shots.some((s) => s.seat === seat) ||
    state.idiot === seat ||
    state.duels.some((d) => d.seat === seat);
  if (shown) return `public:${seat}`;
  // The dead at a 上帝視角 table see every role: two werewolves that self-destructed are told apart there — once their
  // own badge and step are over, never during them (the two-account live check, 15 L1: this model used to say "dead",
  // like the code, so it couldn't catch every role shown during a hunter's aim).
  const stepsAhead =
    viewer !== null &&
    (state.queue.includes(viewer) || state.step?.seat === viewer || state.badge?.seat === viewer);
  if (viewer !== null && !state.alive[viewer - 1] && state.settings.deadSeeAll && !stepsAhead) {
    return `role:${role}`;
  }
  const wolfShown =
    state.deaths.some((d) => d.seat === seat && d.cause === 'boom') ||
    state.duels.some((d) => d.target === seat && d.wolf);
  if (wolfShown) return 'shown-wolf';
  if (viewer === null) return 'any';
  const mine = state.roles[viewer - 1];
  if (isWolf(mine)) return isWolf(role) ? 'wolf' : 'other';
  if (mine === 'seer') {
    const checked = state.checks.some((c) => c.seer === viewer && c.target === seat);
    return checked ? (isWolf(role) ? 'wolf' : 'good') : 'any';
  }
  return 'any';
}

const withRoles = (s: WerewolfState, a: number, b: number): WerewolfState => {
  const roles = [...s.roles];
  [roles[a - 1], roles[b - 1]] = [roles[b - 1]!, roles[a - 1]!];
  return {...s, roles};
};

/** What a seat's dispatch may name the moment it happens: the card is shown (a shot, a self-destruct, a duel). */
const PUBLIC_ON_SIGHT = new Set(['Shot', 'SelfDestructed', 'Dueled']);

describe('the log (S6; the review before P6, C3)', () => {
  it('logs a seat’s own move alike whatever its role: one NightMove at night, by day the same event type', () => {
    // The runner logs a dispatch as `seat:N -> <event types>`, and the owner plays (R20). A move only some role could
    // make, logged under a name of its own, would say who that seat is — a hunter's aim was one (14 F10).
    fc.assert(
      fc.property(gameArb, (g) => {
        playRandom(werewolfGame, {
          players: g.players,
          settings: {...g.settings, decoys: true},
          seed: g.seed,
          timeouts: 0.15,
          onCommand: (before, command, result) => {
            const s = before as WerewolfState;
            if (typeof command.actor !== 'object' || isRejection(result) || result.length === 0) {
              return;
            }
            const me = command.actor.seat;
            if (s.stage === 'night') {
              expect(result.map((e) => e.type)).toEqual(['NightMove']);
              return;
            }
            const first = result[0]!.type;
            if (PUBLIC_ON_SIGHT.has(first)) return;
            // The same move from the same seat holding any other role in play: logged the same.
            for (let other = 1; other <= s.players; other++) {
              if (s.roles[other - 1] === s.roles[me - 1]) continue;
              const swapped = werewolfRules.decide(
                withRoles(s, me, other),
                command as Command<WerewolfAction>,
                createRng('swap'),
              );
              const logged = isRejection(swapped)
                ? `refused: ${swapped.rejected}`
                : (swapped[0]?.type ?? 'nothing');
              expect(logged, `${first} as ${s.roles[other - 1]}`).toBe(first);
            }
          },
        });
      }),
      {numRuns: 60},
    );
  });
});

describe('secrecy', () => {
  it('no viewer can tell a pick, a vote, the potions, last night’s guard, or roles it doesn’t know', () => {
    fc.assert(
      fc.property(gameArb, (g) => {
        const states: WerewolfState[] = [];
        playRandom(werewolfGame, {
          players: g.players,
          settings: {...g.settings},
          seed: g.seed,
          timeouts: 0.15,
          onEvent: (state, _e, i) => {
            if (i % 4 === 0) states.push(state as WerewolfState);
          },
        });
        const rng = createRng(`pairs/${g.seed}`);
        // What an AI seat would be sent hides the same secrets (0.2.0's 04 §8).
        const see = sampleRequest(werewolfGame, {players: g.players});
        // Its deadline is the game's only where the state is one a game rests in: a flipped last ✅ would have set dawn.
        const rests = (s: WerewolfState) =>
          s.stage !== 'night' || s.tonight?.dawnAt !== null || werewolfRules.awaited!(s).length > 0;
        const hidden = (a: WerewolfState, b: WerewolfState, from: readonly Viewer[]) =>
          assertHidden(werewolfGame, a, b, from, rests(a) && rests(b) ? see : undefined);
        for (const state of states) {
          if (state.stage === 'setup' || state.stage === 'over') continue;
          const viewers = viewersOf(werewolfGame, state, g.players);
          const except = (...seats: number[]): Viewer[] =>
            viewers.filter((v) => typeof v !== 'object' || !seats.includes(v.seat));
          const wolves = state.roles.flatMap((r, i) => (isWolf(r) ? [i + 1] : []));
          const night = state.stage === 'night' ? state.tonight : null;
          if (night) {
            // A pick is its maker's — a wolf's is the pack's too (the live picks, until they decide).
            night.picks.forEach((pick, i) => {
              const seat = i + 1;
              const flipped = pick === null ? 0 : pick === 0 ? null : 0;
              const other = {...state, tonight: {...night, picks: night.picks.with(i, flipped)}};
              const knows = night.tasks[i] === 'kill' && night.kill === null ? wolves : [seat];
              hidden(state, other, except(...knows));
              // Whether a seat has confirmed (✅) is as private as the pick: its own prompt, the pack's 👁.
              const unsure = {
                ...state,
                tonight: {...night, confirmed: night.confirmed.with(i, !night.confirmed[i])},
              };
              hidden(state, unsure, except(...knows));
            });
            // A two-part night (Q27): how far a seat is through its night is its own, and so is the witch's yes to
            // the antidote.
            if (state.settings.twoPart && state.settings.decoys) {
              night.answered.forEach((n, i) => {
                const other = {
                  ...state,
                  tonight: {...night, answered: night.answered.with(i, n === 2 ? 1 : 2)},
                };
                hidden(state, other, except(i + 1));
              });
              const witch = night.tasks.indexOf('witch') + 1;
              if (witch > 0) {
                const other = {...state, tonight: {...night, saving: !night.saving}};
                hidden(state, other, except(witch));
              }
            }
            // The witch's decision is hers alone.
            if (night.witch) {
              const witch = night.tasks.indexOf('witch') + 1;
              const other = {
                ...state,
                tonight: {...night, witch: {save: !night.witch.save, poison: 0}},
              };
              hidden(state, other, except(witch));
            }
          }
          // A vote is its voter's until the reveal.
          const vote = state.stage === 'vote' ? state.vote : null;
          vote?.ballots.forEach((ballot, i) => {
            if (ballot === null) return;
            const flipped = ballot === 0 ? (vote.candidates[0] ?? 0) : 0;
            if (flipped === ballot) return;
            hidden(
              state,
              {...state, vote: {...vote, ballots: vote.ballots.with(i, flipped)}},
              except(i + 1),
            );
          });
          // P5: a 上警 choice is its maker's until everyone has decided; a 退水 not confirmed and the badge's pick
          // before ✅ too.
          const e = state.election;
          if (e && !e.revealed) {
            e.runs.forEach((run, i) => {
              const flipped = run === null ? true : run ? false : null;
              const other = {...state, election: {...e, runs: e.runs.with(i, flipped)}};
              hidden(state, other, except(i + 1));
            });
          }
          if (e) {
            e.leaving.forEach((on, i) => {
              const other = {...state, election: {...e, leaving: e.leaving.with(i, !on)}};
              hidden(state, other, except(i + 1));
            });
          }
          if (state.badge) {
            const pick = state.badge.pick === null ? 0 : null;
            const other = {...state, badge: {...state.badge, pick}};
            hidden(state, other, except(state.badge.seat));
          }
          // The potions are the witch's; last night's guard is the guard's.
          const witch = state.roles.indexOf('witch') + 1;
          hidden(
            state,
            {...state, antidote: !state.antidote, poison: !state.poison},
            except(witch),
          );
          const guard = state.roles.indexOf('guard') + 1;
          hidden(state, {...state, guardLast: state.guardLast === null ? 1 : null}, except(guard));
          // Roles: swapping two seats a viewer can't tell apart changes nothing it sees.
          for (const viewer of viewers) {
            const me = typeof viewer === 'object' ? viewer.seat : null;
            if (viewer === 'omniscient') continue;
            const seats = Array.from({length: g.players}, (_, i) => i + 1).filter((s) => s !== me);
            for (let n = 0; n < 4; n++) {
              const a = rng.pick(seats);
              const b = rng.pick(seats);
              if (a === b) continue;
              if (classOf(state, me, a) !== classOf(state, me, b)) continue;
              // A role that came with a night task tonight is the state's (the tasks were fixed at nightfall):
              // swap only seats whose task tonight is the same, as a deal would have made them.
              if (night && night.tasks[a - 1] !== night.tasks[b - 1]) continue;
              hidden(state, withRoles(state, a, b), [viewer]);
            }
          }
        }
      }),
      {numRuns: 80},
    );
  });

  it('asks an AI seat with a request of the contract, offering what the seat may do', () => {
    fc.assert(
      fc.property(gameArb, (g) => {
        const see = sampleRequest(werewolfGame, {players: g.players});
        playRandom(werewolfGame, {
          players: g.players,
          settings: {...g.settings},
          seed: g.seed,
          timeouts: 0.15,
          onEvent: (state, _e, i) => {
            const s = state as WerewolfState;
            if (i % 5 !== 0 || s.stage === 'setup') return;
            for (let seat = 1; seat <= g.players; seat++) {
              const request = see(s, seat);
              assertPlainJson(request);
              expect(ActRequest.parse(request)).toEqual(request);
              expect(request.prompts.map((p) => [p.key, p.options.map((o) => o.arg)])).toEqual(
                werewolfRules
                  .prompts(s, seat)
                  .filter((p) => p.options.length > 0)
                  .map((p) => [p.key, p.options.map((o) => o.arg)]),
              );
            }
          },
        });
      }),
      {numRuns: 30},
    );
  });

  it('gives every living player the same night prompt in person (S4), ✅ on every one', () => {
    fc.assert(
      fc.property(gameArb, (g) => {
        playRandom(werewolfGame, {
          players: g.players,
          settings: {...g.settings, decoys: true},
          seed: g.seed,
          timeouts: 0.15,
          onEvent: (state) => {
            const s = state as WerewolfState;
            if (s.stage !== 'night') return;
            const living = s.alive.flatMap((a, i) => (a ? [i + 1] : []));
            for (const seat of living) {
              const prompts = werewolfRules.prompts(s, seat);
              expect(prompts).toHaveLength(1);
              const [p] = prompts;
              expect([p!.key, p!.ns, p!.context]).toEqual(['night', 'nt', {night: s.night}]);
              // ✅ is always there (Q20: no grey button) — whatever the role behind it.
              expect(p!.options.map((o) => o.arg)).toEqual([...living.map(String), '0', 'ok']);
            }
          },
        });
      }),
      {numRuns: 50},
    );
  });

  it('gives every living player ⚡ alike by day, and once opened their own role’s abilities only', () => {
    fc.assert(
      fc.property(gameArb, (g) => {
        playRandom(werewolfGame, {
          players: g.players,
          settings: {...g.settings},
          seed: g.seed,
          timeouts: 0.15,
          onEvent: (state) => {
            const s = state as WerewolfState;
            const living = s.alive.flatMap((a, i) => (a ? [i + 1] : []));
            const can = dayAbilities(s);
            for (const seat of living) {
              const aside = werewolfRules
                .prompts(s, seat)
                .flatMap((p) => p.options.filter((o) => o.aside).map((o) => o.arg));
              expect(aside).toEqual(can.boom || can.duel ? ['ab'] : []);
              if (aside.length === 0) continue;
              // Opened: a ⚔️ per other living player for the knight while the duel may be used, 💥 for a werewolf
              // while the self-destruct may — and nothing for anyone else.
              const opened = werewolfRules.evolve(s, {type: 'AbilityOpened', seat});
              const screen = werewolfRules.prompts(opened, seat).find((p) => p.key === 'ability')!;
              const def = ROLE_DEFS[s.roles[seat - 1]!];
              expect(screen.options.map((o) => o.arg)).toEqual([
                ...(can.duel && def.duel
                  ? living.filter((x) => x !== seat).map((x) => `d${x}`)
                  : []),
                ...(can.boom && def.boom !== null ? ['b'] : []),
                'c',
              ]);
            }
          },
        });
      }),
      {numRuns: 50},
    );
  });

  it('gives every dying player the same step, whatever their role, until a hunter aims', () => {
    fc.assert(
      fc.property(gameArb, (g) => {
        playRandom(werewolfGame, {
          players: g.players,
          settings: {...g.settings},
          seed: g.seed,
          timeouts: 0.15,
          onEvent: (state) => {
            const s = state as WerewolfState;
            if (s.stage !== 'death' || !s.step || s.step.aim !== null) return;
            const [prompt] = werewolfRules.prompts(s, s.step.seat);
            expect(prompt!.options.map((o) => o.arg)).toEqual([
              ...s.alive.flatMap((a, i) => (a ? [String(i + 1)] : [])),
              'x',
            ]);
          },
        });
      }),
      {numRuns: 50},
    );
  });
});

describe('the defaults', () => {
  it('play a whole game at every count, in person and online', () => {
    for (let players = 6; players <= 12; players++) {
      for (const mode of ['in_person', 'online'] as const) {
        const settings = werewolfRules.settings.defaults(players, mode);
        const result = play({players, settings, seed: `count-${players}-${mode}`});
        expect(['good', 'wolves']).toContain((result.state as WerewolfState).winner);
      }
    }
    expect(DEFAULT_SETTINGS.win).toBe('sides');
  });

  it('never deal a seat two roles, and keep the setup in every view', () => {
    const result = play({players: 12, settings: DEFAULT_SETTINGS, seed: 'twelve'});
    const s = result.state as WerewolfState;
    const sorted = (roles: RoleId[]) => [...roles].sort();
    expect(sorted(s.roles)).toEqual(sorted(werewolfRules.view(s, 'public').inPlay));
  });
});
