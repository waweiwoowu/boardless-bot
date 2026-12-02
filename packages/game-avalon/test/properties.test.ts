import {ActRequest} from '@boardless/ai-protocol';
import {sampleRequest} from '@boardless/ai-protocol/testkit';
import {createRng, type Viewer} from '@boardless/engine';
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
import {avalonGame, avalonRules, isEvil, type AvalonEvent, type RoleId} from '../src/index.js';
import type {AvalonState} from '../src/rules.js';
import {DEFAULT_SETTINGS, type AvalonSettings} from '../src/settings.js';

/**
 * Random legal play over many seeds, counts and settings (03 §14, 05 §11): every game ends, its log (as stored:
 * quest cards erased) replays to the same state, the same seed plays the same game, and no viewer can tell what it
 * may not know.
 */

const settingsArb: fc.Arbitrary<AvalonSettings> = fc.record({
  roles: fc.constantFrom<AvalonSettings['roles']>('preset', 'basic', 'custom'),
  merlin: fc.boolean(),
  percival: fc.boolean(),
  morgana: fc.boolean(),
  mordred: fc.boolean(),
  oberon: fc.boolean(),
  knowledge: fc.constantFrom<AvalonSettings['knowledge']>('bot', 'script'),
  fifthRejection: fc.constantFrom<AvalonSettings['fifthRejection']>('evil_wins', 'auto_approve'),
  firstLeader: fc.constantFrom<AvalonSettings['firstLeader']>('random', 'seat1'),
  voteChanges: fc.constantFrom<AvalonSettings['voteChanges']>('until_last', 'locked'),
  lady: fc.boolean(),
  timers: fc.boolean(),
  teamSeconds: fc.constantFrom(60, 120, 180, 300),
  voteSeconds: fc.constantFrom(45, 90, 120, 180),
  questSeconds: fc.constantFrom(30, 60, 90, 120),
  ladySeconds: fc.constantFrom(60, 90, 120, 180),
  assassinSeconds: fc.constantFrom(120, 180, 300, 600),
  withdraw: fc.boolean(),
});

/** A count and settings the game accepts: a custom pick that doesn't fit falls back to the preset. */
const gameArb = fc
  .record({
    players: fc.integer({min: 5, max: 10}),
    settings: settingsArb,
    seed: fc.string({minLength: 1, maxLength: 24}),
  })
  .map((g) =>
    avalonRules.settings.validate(g.settings, g.players, 'in_person').length > 0
      ? {...g, settings: {...g.settings, roles: 'preset' as const}}
      : g,
  );

/** A random game; with `timeouts`, deadlines pass now and then (the timers on), so the defaults get played too. */
const play = (g: {players: number; settings: AvalonSettings; seed: string}, timeouts = 0) =>
  playRandom(avalonGame, {
    players: g.players,
    settings: {...g.settings},
    seed: g.seed,
    timeouts,
  });

describe('properties', () => {
  it('every random game ends, and its stored log replays to the same state', () => {
    fc.assert(
      fc.property(gameArb, (g) => {
        const result = play(g);
        expect(result.outcome.winners.length).toBeGreaterThan(0);
        expect(deepEqual(replay(avalonGame, result.events), result.state)).toBe(true);
      }),
      {numRuns: 300},
    );
  });

  it('with deadlines passing, every game still ends, replays, and applies only documented defaults', () => {
    fc.assert(
      fc.property(gameArb, (g) => {
        const timed = {...g, settings: {...g.settings, timers: true}};
        const result = play(timed, 0.3);
        expect(deepEqual(replay(avalonGame, result.events), result.state)).toBe(true);
        const s = result.state as AvalonState;
        for (const lapse of s.lapses ?? []) {
          expect(lapse.seats.length).toBeGreaterThan(0);
          expect(lapse.by).toBe('timeout');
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

  it('no stored event, state or view holds a quest card once its quest resolved (D10)', () => {
    fc.assert(
      fc.property(gameArb, (g) => {
        const {events, state} = play(g, g.settings.timers ? 0.2 : 0);
        const cards = events.filter(
          (e): e is Extract<AvalonEvent, {type: 'QuestCardPlayed'}> => e.type === 'QuestCardPlayed',
        );
        const s = state as AvalonState;
        // One card per member per quest — a second card from a seat could only come from evil — and no value left.
        // A member whose time ran out played none: their card counted as Success (05 §4).
        const defaulted = (s.lapses ?? [])
          .filter((l) => l.stage === 'quest')
          .reduce((n, l) => n + l.seats.length, 0);
        expect(cards).toHaveLength(s.quests.reduce((n, q) => n + q.team.length, 0) - defaulted);
        expect(cards.every((e) => e.card === null)).toBe(true);
        expect(s.cards.every((c) => c === null)).toBe(true);
        // No card value anywhere in the review's view (a key named "success" is a quest's result, not a card).
        expect(JSON.stringify(avalonRules.view(s, 'omniscient'))).not.toMatch(
          /[:[,]"(success|fail)"[,\]}]/,
        );
      }),
      {numRuns: 100},
    );
  });
});

// --- secrecy (S1, S4, D10) --------------------------------------------------------------------------------------

/**
 * Which roles one viewer can tell apart (05 §3): two seats whose roles fall in the same class look alike to it, so
 * swapping their roles must change nothing it sees. `null` is the public view.
 */
function classOf(viewer: RoleId | null, role: RoleId, stage: AvalonState['stage']): string {
  if (viewer === null) return 'any';
  if (isEvil(viewer) && stage === 'assassin') {
    // The whole evil team shows itself; the partners an evil role knew from the start stay marked.
    if (!isEvil(role)) return 'good';
    return viewer !== 'oberon' && role !== 'oberon' ? 'partner' : 'evil';
  }
  switch (viewer) {
    case 'merlin':
      return isEvil(role) && role !== 'mordred' ? 'seen' : 'unseen';
    case 'percival':
      return role === 'merlin' || role === 'morgana' ? 'candidate' : 'other';
    case 'assassin':
    case 'morgana':
    case 'mordred':
    case 'minion':
      return isEvil(role) && role !== 'oberon' ? 'partner' : 'other';
    default:
      return 'any';
  }
}

const withRoles = (s: AvalonState, a: number, b: number): AvalonState => {
  const roles = [...s.roles];
  [roles[a - 1], roles[b - 1]] = [roles[b - 1]!, roles[a - 1]!];
  return {...s, roles};
};

describe('secrecy', () => {
  it('no viewer can tell a vote, a quest card, a draft, a target, or roles it doesn’t know', () => {
    fc.assert(
      fc.property(gameArb, (g) => {
        const states: AvalonState[] = [];
        playRandom(avalonGame, {
          players: g.players,
          settings: {...g.settings},
          seed: g.seed,
          timeouts: 0,
          onEvent: (state, _e, i) => {
            if (i % 5 === 0) states.push(state as AvalonState);
          },
        });
        const rng = createRng(`pairs/${g.seed}`);
        // What an AI seat would be sent hides the same secrets (0.2.0's 04 §8).
        const see = sampleRequest(avalonGame, {players: g.players});
        const hidden = (a: AvalonState, b: AvalonState, from: readonly Viewer[]) =>
          assertHidden(avalonGame, a, b, from, see);
        for (const state of states) {
          if (state.stage === 'setup' || state.stage === 'over') continue;
          const viewers = viewersOf(avalonGame, state, g.players);
          const except = (...seats: number[]): Viewer[] =>
            viewers.filter((v) => typeof v !== 'object' || !seats.includes(v.seat));
          // A vote, flipped, is hidden from everyone but the voter.
          state.votes.forEach((vote, i) => {
            if (vote === null) return;
            hidden(state, {...state, votes: state.votes.with(i, !vote)}, except(i + 1));
          });
          // A quest card, flipped, is hidden from everyone — the one who played it too (D10).
          state.cards.forEach((card, i) => {
            if (card === null) return;
            const flipped = card === 'success' ? 'fail' : 'success';
            hidden(state, {...state, cards: state.cards.with(i, flipped)}, viewers);
          });
          // The leader's draft and the Assassin's pick are theirs alone.
          if (state.stage === 'team') {
            const other = state.draft.length > 0 ? [] : [state.leader];
            hidden(state, {...state, draft: other}, except(state.leader));
          }
          // So is the Lady's holder's pick before confirming.
          if (state.stage === 'lady' && state.lady) {
            const lady = state.lady;
            hidden(
              state,
              {...state, lady: {...lady, pick: lady.pick === null ? 1 : null}},
              except(lady.holder),
            );
          }
          if (state.stage === 'assassin') {
            const assassin = state.roles.indexOf('assassin') + 1;
            hidden(state, {...state, target: state.target === null ? 1 : null}, except(assassin));
          }
          // Roles: swapping two seats a viewer can't tell apart changes nothing it sees.
          for (const viewer of viewers) {
            const me = typeof viewer === 'object' ? viewer.seat : null;
            const mine = me === null ? null : state.roles[me - 1]!;
            const seats = Array.from({length: g.players}, (_, i) => i + 1).filter((s) => s !== me);
            for (let n = 0; n < 4; n++) {
              const a = rng.pick(seats);
              const b = rng.pick(seats);
              if (a === b) continue;
              const ra = state.roles[a - 1]!;
              const rb = state.roles[b - 1]!;
              if (classOf(mine, ra, state.stage) !== classOf(mine, rb, state.stage)) continue;
              // A seat the viewer examined with the Lady is known good or evil.
              const examined = (state.lady?.uses ?? []).filter((u) => u.holder === me);
              if (
                examined.some((u) => u.target === a || u.target === b) &&
                isEvil(ra) !== isEvil(rb)
              )
                continue;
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
        const see = sampleRequest(avalonGame, {players: g.players});
        playRandom(avalonGame, {
          players: g.players,
          settings: {...g.settings},
          seed: g.seed,
          timeouts: 0,
          onEvent: (state, _e, i) => {
            const s = state as AvalonState;
            if (i % 5 !== 0 || s.stage === 'setup') return;
            for (let seat = 1; seat <= g.players; seat++) {
              const request = see(s, seat);
              assertPlainJson(request);
              expect(ActRequest.parse(request)).toEqual(request);
              expect(request.prompts.map((p) => [p.key, p.options.map((o) => o.arg)])).toEqual(
                avalonRules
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

  it('shows good and evil team members the same quest prompt (S4)', () => {
    fc.assert(
      fc.property(gameArb, (g) => {
        playRandom(avalonGame, {
          players: g.players,
          settings: {...g.settings},
          seed: g.seed,
          timeouts: 0,
          onEvent: (state) => {
            const s = state as AvalonState;
            if (s.stage !== 'quest') return;
            const open = (s.proposals.at(-1)?.team ?? []).filter(
              (seat) => !s.played.includes(seat),
            );
            const prompts = open.map((seat) => avalonRules.prompts(s, seat));
            for (const p of prompts) expect(p).toEqual(prompts[0]);
          },
        });
      }),
      {numRuns: 50},
    );
  });
});

describe('the defaults', () => {
  it('play a whole game at every count', () => {
    for (let players = 5; players <= 10; players++) {
      const result = play({players, settings: DEFAULT_SETTINGS, seed: `count-${players}`});
      expect(['good', 'evil']).toContain((result.state as AvalonState).winner);
    }
  });
});
