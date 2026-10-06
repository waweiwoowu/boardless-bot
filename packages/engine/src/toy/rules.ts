import {z} from 'zod';
import {
  reject,
  type Command,
  type Deadline,
  type GameModule,
  type Outcome,
  type Prompt,
  type Rejection,
  type SetupInput,
  type Viewer,
} from '../contract.js';
import type {Rng} from '../rng.js';
import type {Mode, Seat} from '../types.js';

/**
 * 多數決 (Majority) — the dev-only toy game (decision Q9): just enough rules to drive every part of the framework on
 * real phones before Avalon exists. It is registered only outside prod, so real players never see it.
 *
 * Each round, everyone secretly picks 1 or 2 (changeable until the last pick is in); then all picks are revealed,
 * and everyone on the majority side scores a point. A tie goes to the **lucky number**, drawn at setup and known
 * only to the **oracle** — one random seat, when the setting is on. After the last round the highest score wins.
 * That gives the framework a secret role (spoilered card, 👁 popup), secret parallel actions, a reveal, phases,
 * an optional deadline (missing picks count as no pick), a secret revealed only after the end (S2), and an outcome.
 */
export type ToyChoice = 1 | 2;

export interface ToySettings {
  rounds: 1 | 3 | 5;
  oracle: boolean;
  /** 0 = no timer (the in-person default). */
  voteSeconds: 0 | 30 | 60 | 120;
}

export interface ToyRound {
  round: number;
  /** Per seat (index = seat − 1); null = no pick when the timer ran out. Public once revealed. */
  votes: Array<ToyChoice | null>;
  winner: ToyChoice;
  tie: boolean;
}

export interface ToyState {
  players: number;
  settings: ToySettings;
  /** Secret until a tie reveals it, or the game ends. */
  lucky: ToyChoice;
  luckyRevealed: boolean;
  /** Who knows the lucky number; null when the oracle setting is off. Secret until the end. */
  oracle: Seat | null;
  /** 1…rounds; 0 before setup. */
  round: number;
  roundStartedAt: number;
  /** This round's picks (index = seat − 1): secret until the reveal. */
  votes: Array<ToyChoice | null>;
  history: ToyRound[];
  scores: number[];
  winners: Seat[] | null;
  over: boolean;
}

export type ToyAction = {type: 'vote'; choice: ToyChoice} | {type: 'timeout'; round: number};

export type ToyEvent =
  | {type: 'Dealt'; players: number; settings: ToySettings; lucky: ToyChoice; oracle: Seat | null}
  | {type: 'RoundStarted'; round: number; at: number}
  | {type: 'Voted'; seat: Seat; choice: ToyChoice}
  | {
      type: 'RoundRevealed';
      round: number;
      votes: Array<ToyChoice | null>;
      winner: ToyChoice;
      tie: boolean;
    }
  | {type: 'GameOver'; winners: Seat[]};

/** What one viewer may know (S1). */
export interface ToyView {
  players: number;
  rounds: number;
  /** The current round (the last one, once over). */
  round: number;
  over: boolean;
  oracleInPlay: boolean;
  voteSeconds: number;
  /** When this round's picks close (epoch ms); null without a timer or once over. */
  closesAt: number | null;
  /** Who has picked this round — public, so the board can show who is still thinking. */
  voted: Seat[];
  history: ToyRound[];
  scores: number[];
  /** The lucky number once this viewer may know it: the oracle, after a tie, after the game. */
  lucky: ToyChoice | null;
  /**
   * Whether everyone knows the lucky number (a tie, or the end). What's on the board must be public: the oracle's
   * board showing the number would tell a neighbour who the oracle is (S4).
   */
  luckyPublic: boolean;
  winners: Seat[] | null;
  /** The viewer's seat, and what only that seat knows. */
  me: Seat | null;
  myVote: ToyChoice | null;
  myRole: 'oracle' | 'villager' | null;
  /** Only in the omniscient view, after the game. */
  oracle: Seat | null;
}

const DEFAULT_SETTINGS: ToySettings = {rounds: 3, oracle: true, voteSeconds: 0};

// `.catch` makes a value an older or newer build stored (or a hand-edited one) fall back to its default instead of
// breaking the table.
const settingsSchema = z.object({
  rounds: z.union([z.literal(1), z.literal(3), z.literal(5)]).catch(DEFAULT_SETTINGS.rounds),
  oracle: z.boolean().catch(DEFAULT_SETTINGS.oracle),
  voteSeconds: z
    .union([z.literal(0), z.literal(30), z.literal(60), z.literal(120)])
    .catch(DEFAULT_SETTINGS.voteSeconds),
});

function initial(): ToyState {
  return {
    players: 0,
    settings: DEFAULT_SETTINGS,
    lucky: 1,
    luckyRevealed: false,
    oracle: null,
    round: 0,
    roundStartedAt: 0,
    votes: [],
    history: [],
    scores: [],
    winners: null,
    over: false,
  };
}

const voting = (state: ToyState): boolean => state.round >= 1 && !state.over;
const isSeat = (state: ToyState, seat: number): boolean =>
  Number.isInteger(seat) && seat >= 1 && seat <= state.players;
const seatsOf = (players: number): Seat[] => Array.from({length: players}, (_, i) => i + 1);

/** The reveal that closes the current round, and what follows it: the next round or the end. */
function closeRound(state: ToyState, votes: Array<ToyChoice | null>, now: number): ToyEvent[] {
  const ones = votes.filter((v) => v === 1).length;
  const twos = votes.filter((v) => v === 2).length;
  const tie = ones === twos;
  const winner: ToyChoice = tie ? state.lucky : ones > twos ? 1 : 2;
  const events: ToyEvent[] = [{type: 'RoundRevealed', round: state.round, votes, winner, tie}];
  if (state.round < state.settings.rounds) {
    events.push({type: 'RoundStarted', round: state.round + 1, at: now});
    return events;
  }
  const scores = state.scores.map((s, i) => s + (votes[i] === winner ? 1 : 0));
  const best = Math.max(...scores);
  events.push({
    type: 'GameOver',
    winners: seatsOf(state.players).filter((seat) => scores[seat - 1] === best),
  });
  return events;
}

function decide(state: ToyState, command: Command<ToyAction>, _rng: Rng): ToyEvent[] | Rejection {
  if (state.over) return reject('game_over');
  if (!voting(state)) return reject('not_started');
  const {actor, action} = command;
  switch (action.type) {
    case 'vote': {
      if (typeof actor !== 'object' || !isSeat(state, actor.seat)) return reject('not_a_seat');
      if (action.choice !== 1 && action.choice !== 2) return reject('bad_choice');
      if (state.votes[actor.seat - 1] === action.choice) return [];
      const voted: ToyEvent = {type: 'Voted', seat: actor.seat, choice: action.choice};
      const votes = state.votes.with(actor.seat - 1, action.choice);
      return votes.includes(null) ? [voted] : [voted, ...closeRound(state, votes, command.now)];
    }
    case 'timeout':
      if (actor !== 'system') return reject('not_a_seat');
      if (action.round !== state.round) return reject('stale_timeout');
      return closeRound(state, state.votes, command.now);
    default:
      return reject('unknown_action');
  }
}

function evolve(state: ToyState, event: ToyEvent): ToyState {
  switch (event.type) {
    case 'Dealt':
      return {
        ...initial(),
        players: event.players,
        settings: event.settings,
        lucky: event.lucky,
        oracle: event.oracle,
        votes: Array<ToyChoice | null>(event.players).fill(null),
        scores: Array<number>(event.players).fill(0),
      };
    case 'RoundStarted':
      return {
        ...state,
        round: event.round,
        roundStartedAt: event.at,
        votes: Array<ToyChoice | null>(state.players).fill(null),
      };
    case 'Voted':
      return {...state, votes: state.votes.with(event.seat - 1, event.choice)};
    case 'RoundRevealed':
      return {
        ...state,
        history: [
          ...state.history,
          {round: event.round, votes: event.votes, winner: event.winner, tie: event.tie},
        ],
        scores: state.scores.map((s, i) => s + (event.votes[i] === event.winner ? 1 : 0)),
        luckyRevealed: state.luckyRevealed || event.tie,
        votes: Array<ToyChoice | null>(state.players).fill(null),
      };
    case 'GameOver':
      return {...state, over: true, winners: event.winners, luckyRevealed: true};
    default:
      // An event a newer build added: recovery ends the game instead of folding it to undefined.
      throw new Error(
        `the toy game can't fold an unknown event: ${(event as {type: string}).type}`,
      );
  }
}

function view(state: ToyState, viewer: Viewer): ToyView {
  if (viewer === 'omniscient' && !state.over) {
    throw new Error('the omniscient view exists only once the game is over (S2)');
  }
  const seat = typeof viewer === 'object' ? viewer.seat : null;
  const knowsLucky =
    viewer === 'omniscient' || state.luckyRevealed || (seat !== null && state.oracle === seat);
  return {
    players: state.players,
    rounds: state.settings.rounds,
    round: state.round,
    over: state.over,
    oracleInPlay: state.settings.oracle,
    voteSeconds: state.settings.voteSeconds,
    closesAt:
      voting(state) && state.settings.voteSeconds > 0
        ? state.roundStartedAt + state.settings.voteSeconds * 1000
        : null,
    voted: voting(state) ? seatsOf(state.players).filter((s) => state.votes[s - 1] !== null) : [],
    history: state.history,
    scores: state.scores,
    lucky: knowsLucky ? state.lucky : null,
    luckyPublic: state.luckyRevealed,
    winners: state.winners,
    me: seat,
    myVote: seat !== null && voting(state) ? (state.votes[seat - 1] ?? null) : null,
    myRole: seat === null ? null : state.oracle === seat ? 'oracle' : 'villager',
    oracle: viewer === 'omniscient' ? state.oracle : null,
  };
}

const VOTE_OPTIONS = [
  {arg: '1', action: {type: 'vote', choice: 1}},
  {arg: '2', action: {type: 'vote', choice: 2}},
] as const satisfies ReadonlyArray<{arg: string; action: ToyAction}>;

function prompts(state: ToyState, seat: Seat): Prompt<ToyAction>[] {
  if (!voting(state) || !isSeat(state, seat)) return [];
  return [{key: 'vote', ns: 'v', options: VOTE_OPTIONS, context: {round: state.round}}];
}

function deadlines(state: ToyState): Deadline<ToyAction>[] {
  if (!voting(state) || state.settings.voteSeconds === 0) return [];
  return [
    {
      key: 'vote',
      at: state.roundStartedAt + state.settings.voteSeconds * 1000,
      from: state.roundStartedAt,
      action: {type: 'timeout', round: state.round},
    },
  ];
}

/** Who the round waits for: the seats that haven't picked (a pick may still change, but nobody waits on it). */
function awaited(state: ToyState): Seat[] {
  return voting(state) ? seatsOf(state.players).filter((s) => state.votes[s - 1] === null) : [];
}

function outcome(state: ToyState): Outcome | undefined {
  if (!state.over || !state.winners) return undefined;
  const winners = state.winners;
  return {
    winners,
    reason: 'most_points',
    results: seatsOf(state.players).map((seat) => ({
      seat,
      won: winners.includes(seat),
      role: state.oracle === seat ? 'oracle' : 'villager',
    })),
  };
}

export const toyRules: GameModule<ToyState, ToyAction, ToyEvent, ToySettings, ToyView> = {
  id: 'toy',
  rulesVersion: 1,
  players: {min: 2, max: 10},
  aliases: ['多數決', 'majority', 'toy game'],
  devOnly: true,
  settings: {
    schema: settingsSchema,
    defaults: (_players: number, mode: Mode): ToySettings => ({
      ...DEFAULT_SETTINGS,
      voteSeconds: mode === 'online' ? 60 : 0,
    }),
    validate: (settings, players) =>
      settings.oracle && players < 3 ? [{code: 'oracle_needs_3', params: {min: 3}}] : [],
    fields: [
      {key: 'rounds', values: [1, 3, 5]},
      {key: 'oracle', values: [true, false]},
      {key: 'voteSeconds', values: [0, 30, 60, 120]},
    ],
  },
  initial,
  setup({players, settings, rng, now}: SetupInput<ToySettings>): ToyEvent[] {
    const lucky: ToyChoice = rng.bool() ? 1 : 2;
    const oracle = settings.oracle ? 1 + rng.int(players) : null;
    return [
      {type: 'Dealt', players, settings, lucky, oracle},
      {type: 'RoundStarted', round: 1, at: now},
    ];
  },
  decide,
  evolve,
  phase: (state) => (state.over ? 'over' : `round:${state.round}`),
  view,
  prompts,
  outcome,
  deadlines,
  awaited,
  parseText(state, seat, text) {
    const typed = text.normalize('NFKC').trim();
    if (!voting(state) || !isSeat(state, seat) || (typed !== '1' && typed !== '2'))
      return undefined;
    return {type: 'vote', choice: typed === '1' ? 1 : 2};
  },
  // A fake player picks once a round, then waits (a pick could change, but a fake has no reason to).
  autoplay: (state, seat, rng) =>
    voting(state) && state.votes[seat - 1] === null
      ? {type: 'vote', choice: rng.bool() ? 1 : 2}
      : undefined,
  secret: (event) => event.type === 'Dealt' || event.type === 'Voted',
  stats: (state) =>
    seatsOf(state.players).map((seat) => ({seat, stats: {points: state.scores[seat - 1] ?? 0}})),
};
