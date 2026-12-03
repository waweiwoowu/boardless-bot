import {ActRequest} from '@boardless/ai-protocol';
import {sampleRequest} from '@boardless/ai-protocol/testkit';
import {
  createRng,
  isRejection,
  type Command,
  type GameEvent,
  type Rejection,
  type Viewer,
} from '@boardless/engine';
import {
  assertHidden,
  assertPlainJson,
  deepEqual,
  playRandom,
  replay,
} from '@boardless/engine/testkit';
import fc from 'fast-check';
import {describe, expect, it} from 'vitest';
import {
  ROLES,
  spyGame,
  spyRules,
  type RoleId,
  type SpyAction,
  type SpyState,
} from '../src/index.js';
import {CATEGORIES, DEFAULT_SETTINGS, type SpySettings} from '../src/settings.js';

/**
 * Random legal play over many seeds, counts and settings (03 §14, 07 §7): every game ends, its log replays to the
 * same state, the same seed plays the same game, and no viewer can tell what it may not know — a ballot before the
 * reveal, or which of two seats it can't tell apart holds which role (and so which word).
 */

const settingsArb: fc.Arbitrary<SpySettings> = fc.record({
  spies: fc.constantFrom<SpySettings['spies']>(0, 1, 2, 3),
  blank: fc.boolean(),
  reveal: fc.boolean(),
  endAt: fc.constantFrom<SpySettings['endAt']>('three', 'parity'),
  blankGuess: fc.boolean(),
  exileTie: fc.constantFrom<SpySettings['exileTie']>('pk', 'none'),
  order: fc.constantFrom<SpySettings['order']>('random', 'next'),
  category: fc.constantFrom<SpySettings['category']>('any', ...CATEGORIES),
  difficulty: fc.constantFrom<SpySettings['difficulty']>('any', 'easy', 'medium', 'hard'),
  timers: fc.boolean(),
  describeSeconds: fc.constantFrom(0, 30, 60, 90),
  voteSeconds: fc.constantFrom(0, 15, 45, 90),
  guessSeconds: fc.constantFrom(0, 30, 60),
  theme: fc.constantFrom<SpySettings['theme']>(null, '京都旅行'),
});

const PAIRS = [
  {id: 1, a: '牛奶', b: '豆漿', category: 'drink', difficulty: 'easy'},
  {id: 2, a: '水餃', b: '鍋貼', category: 'food', difficulty: 'medium'},
  {id: 3, a: '眉毛', b: '睫毛', category: 'body', difficulty: 'hard'},
  // A custom theme's (P6b): its category is the theme's.
  {id: 4, a: '金閣寺', b: '銀閣寺', category: 'theme', difficulty: 'medium', theme: '京都旅行'},
];

/** A count and settings the game accepts: a deal that can't be made falls back to the count's own. */
const gameArb = fc
  .record({
    players: fc.integer({min: 4, max: 12}),
    settings: settingsArb,
    seed: fc.string({minLength: 1, maxLength: 24}),
    pair: fc.constantFrom(...PAIRS),
    mode: fc.constantFrom<'in_person' | 'online'>('in_person', 'online'),
  })
  .map((g) => {
    let settings = g.settings;
    if (spyRules.settings.validate(settings, g.players, g.mode).length > 0) {
      settings = {...settings, spies: 0, blank: g.players >= 6 && settings.blank};
    }
    if (spyRules.settings.validate(settings, g.players, g.mode).length > 0) {
      settings = {...settings, blankGuess: false};
    }
    return {...g, settings};
  });

type Game = {
  players: number;
  settings: SpySettings;
  seed: string;
  pair: (typeof PAIRS)[number];
  mode: 'in_person' | 'online';
};

const play = (
  g: Game,
  timeouts = 0.1,
  hooks: {
    onEvent?: (state: unknown, event: GameEvent, index: number) => void;
    onCommand?: (
      state: unknown,
      command: Command<unknown>,
      result: GameEvent[] | Rejection,
    ) => void;
  } = {},
) =>
  playRandom(spyRules, {
    players: g.players,
    settings: {...g.settings},
    seed: g.seed,
    mode: g.mode,
    content: g.pair,
    timeouts,
    ...hooks,
  });

describe('properties', () => {
  it('every random game ends, and its log replays to the same state', () => {
    fc.assert(
      fc.property(gameArb, (g) => {
        const result = play(g);
        expect(result.outcome.winners.length).toBeGreaterThan(0);
        expect(deepEqual(replay(spyRules, result.events), result.state)).toBe(true);
      }),
      {numRuns: 300},
    );
  });

  it('with the timers on and deadlines passing often, every game still ends and records its defaults', () => {
    fc.assert(
      fc.property(gameArb, (g) => {
        const result = play({...g, settings: {...g.settings, timers: true}}, 0.4);
        expect(deepEqual(replay(spyRules, result.events), result.state)).toBe(true);
        for (const lapse of (result.state as SpyState).lapses) {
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

  it('the spies’ side wins or the civilians do, as the roles left say', () => {
    fc.assert(
      fc.property(gameArb, (g) => {
        const {state} = play(g);
        const s = state as SpyState;
        const spiesIn = s.roles.some((r, i) => r !== 'civilian' && s.alive[i]);
        if (s.reason === 'spies_out') expect(spiesIn).toBe(false);
        if (s.reason === 'three_left')
          expect(s.alive.filter(Boolean).length).toBeLessThanOrEqual(3);
        if (s.reason === 'blank_guessed') expect(s.guess?.right).toBe(true);
        if (s.winner === 'civilians') expect(s.reason).toBe('spies_out');
      }),
      {numRuns: 200},
    );
  });
});

describe('secrecy (S1, 07 §7)', () => {
  /** Two states differing in one secret, checked at every event of random games. */
  const everywhere = (
    check: (state: SpyState, hidden: (other: SpyState, viewers: readonly Viewer[]) => void) => void,
  ) =>
    fc.assert(
      fc.property(gameArb, (g) => {
        // What an AI seat would be sent hides the same secrets (0.2.0's 04 §8): at every tenth event, as it is slow.
        const see = sampleRequest(spyGame, {players: g.players, mode: g.mode});
        play(g, 0.1, {
          onEvent: (state, _e, i) =>
            check(state as SpyState, (other, viewers) =>
              assertHidden(spyRules, state, other, viewers, i % 10 === 0 ? see : undefined),
            ),
        });
      }),
      {numRuns: 150},
    );

  it('a ballot before the reveal: only its voter can tell', () => {
    everywhere((s, hidden) => {
      const vote = s.vote;
      if (s.stage !== 'vote' || !vote) return;
      for (const voter of vote.voters) {
        const mine = vote.ballots[voter - 1];
        const other =
          mine === null ? 0 : mine === 0 ? (vote.candidates.find((c) => c !== voter) ?? 0) : 0;
        if (other === mine) continue;
        const flipped: SpyState = {
          ...s,
          vote: {...vote, ballots: vote.ballots.map((b, i) => (i === voter - 1 ? other : b))},
        };
        const viewers = [
          'public' as const,
          ...vote.voters.filter((x) => x !== voter).map((seat) => ({seat})),
        ];
        hidden(flipped, viewers);
      }
    });
  });

  it('which of two seats still in holds which role (and so which word): nobody else can tell', () => {
    everywhere((s, hidden) => {
      if (s.stage === 'over' || s.stage === 'setup' || s.stage === 'guess') return;
      const living = s.roles.flatMap((_, i) => (s.alive[i] ? [i + 1] : []));
      for (const a of living) {
        for (const b of living) {
          if (b <= a || s.roles[a - 1] === s.roles[b - 1]) continue;
          const roles = [...s.roles];
          [roles[a - 1], roles[b - 1]] = [roles[b - 1]!, roles[a - 1]!];
          const viewers = [
            'public' as const,
            ...Array.from({length: s.players}, (_, i) => i + 1)
              .filter((seat) => seat !== a && seat !== b)
              .map((seat) => ({seat})),
          ];
          hidden({...s, roles}, viewers);
        }
      }
    });
  });

  it('asks an AI seat with a request of the contract, offering what the seat may do', () => {
    fc.assert(
      fc.property(gameArb, (g) => {
        const see = sampleRequest(spyGame, {players: g.players, mode: g.mode});
        play(g, 0.1, {
          onEvent: (state, _e, i) => {
            const s = state as SpyState;
            if (i % 5 !== 0 || s.stage === 'setup') return;
            for (let seat = 1; seat <= g.players; seat++) {
              const request = see(s, seat);
              assertPlainJson(request);
              expect(ActRequest.parse(request)).toEqual(request);
              expect(request.prompts.map((p) => [p.key, p.options.map((o) => o.arg)])).toEqual(
                spyRules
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

  it('a seat’s move logs the same event type whatever its role (S6, the review’s C3)', () => {
    const typeOf = (r: GameEvent[] | Rejection): string =>
      isRejection(r) ? (r.secret ? 'secret' : `rejected:${r.rejected}`) : (r[0]?.type ?? 'none');
    fc.assert(
      fc.property(gameArb, (g) => {
        play(g, 0.1, {
          onCommand: (state, command, result) => {
            const s = state as SpyState;
            const actor = command.actor;
            if (typeof actor !== 'object' || s.stage === 'guess') return;
            const mine = typeOf(result);
            for (const role of ROLES) {
              const holder = s.roles.findIndex((r, i) => r === role && i !== actor.seat - 1);
              if (holder < 0 || s.roles[actor.seat - 1] === role) continue;
              const roles: RoleId[] = [...s.roles];
              [roles[actor.seat - 1], roles[holder]] = [roles[holder]!, roles[actor.seat - 1]!];
              const other = typeOf(
                spyRules.decide({...s, roles}, command as Command<SpyAction>, createRng('c3')),
              );
              // A refusal that would say a role is secret (never logged); anything else reads alike.
              if (mine === 'secret' || other === 'secret') continue;
              expect(other).toBe(mine);
            }
          },
        });
      }),
      {numRuns: 150},
    );
  });
});

describe('the deal’s defaults', () => {
  it('starts every count from 4 to 12 with the default settings, in person and online', () => {
    for (let players = 4; players <= 12; players++) {
      for (const mode of ['in_person', 'online'] as const) {
        const result = playRandom(spyRules, {
          players,
          seed: `d${players}`,
          mode,
          content: PAIRS[0],
          settings: {...spyRules.settings.defaults(players, mode)},
        });
        expect(result.outcome.results).toHaveLength(players);
      }
    }
    expect(DEFAULT_SETTINGS.timers).toBe(false);
    expect(spyRules.settings.defaults(6, 'online').timers).toBe(true);
  });
});
