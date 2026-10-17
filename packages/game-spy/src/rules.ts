import {
  aroundTable,
  nextAround,
  passTurn,
  pinRoles,
  reject,
  speakerOf,
  startTurns,
  turnDeadline,
  turnsDone,
  type Command,
  type Deadline,
  type GameModule,
  type Mode,
  type Outcome,
  type Prompt,
  type PromptOption,
  type Rejection,
  type Rng,
  type Seat,
  type SetupInput,
  type Turns,
  type Viewer,
} from '@boardless/engine';
import {TEAM_OF, winner, type EndReason, type RoleId, type Team} from './roles.js';
import {composition, spySettings, type SpySettings} from './settings.js';
import {mentions, normalize, sameWord} from './words.js';

/**
 * 誰是臥底 (Who's the Spy) as a pure decider (07). Each player is dealt a word — the civilians one, the spies a close
 * one, the 白板 none — and **nobody is told which side they are on** (only the 白板 knows it has no word). Each round
 * every living player describes their word in turn (spoken in person; typed online, refused when it says the word,
 * relayed and stored — Q26), then everyone votes, pick then ✅, as in 狼人殺; the most voted is out, a tie goes to one
 * PK. Out, a player's side is told (a table setting). The civilians win once the spies and the 白板 are out; the spies'
 * side once three are left (or as many of them as civilians) — or when a 白板 voted out guesses the civilians' word.
 *
 * The word pair comes from outside the engine (the content hook, 14 §7): the bot draws it before the deal and the
 * deal records it, so a replay never needs the pool.
 */

/** The stage being played. */
export type Stage = 'setup' | 'describe' | 'vote' | 'guess' | 'over';

/** A round of descriptions and its vote, or a tie's PK. */
export type Kind = 'round' | 'pk';

/** A ballot: a seat, 0 to abstain, null when there is none yet. */
export type Choice = number | null;

/** A round's speakers in turn (the engine's speech turns), and which round it is. */
export type Speeches = Turns & {round: number; kind: Kind};

/**
 * One turn of a round (07 §4): online, what the speaker typed — null when they passed or the turn lapsed; in person,
 * always null: they spoke out loud.
 */
export interface Description {
  round: number;
  kind: Kind;
  seat: Seat;
  text: string | null;
}

/** A vote being held: who may be voted for, who votes, and each ballot (secret until the reveal) and its ✅. */
export interface Vote {
  round: number;
  kind: Kind;
  candidates: Seat[];
  voters: Seat[];
  /** By seat (index = seat − 1). */
  ballots: Choice[];
  confirmed: boolean[];
}

/** A revealed vote: every ballot, the most voted, who is out (a tie: nobody), the voters a default overtook. */
export interface Reveal {
  round: number;
  kind: Kind;
  candidates: Seat[];
  voters: Seat[];
  ballots: Choice[];
  top: Seat[];
  out: Seat | null;
  late: Seat[];
}

/** A player out of the game: voted out, or gone from the table (07 §6: treated as out). */
export interface Out {
  seat: Seat;
  round: number;
  how: 'vote' | 'left';
}

/** The 白板's guess (07 §6): what it typed (null: no guess), and whether it was the civilians' word. */
export interface Guess {
  seat: Seat;
  round: number;
  text: string | null;
  right: boolean;
}

/** Defaults applied (03 §7): a deadline, the host's ⏭️, or a seat that left — said aloud. */
export interface Lapse {
  stage: 'describe' | 'vote' | 'guess';
  round: number;
  by: 'timeout' | 'host' | 'absent';
  seats: Seat[];
}

/** The pair's tags (its words are `words`): public at the end, and the bot rates it. */
export interface PairTags {
  id: number;
  category: string;
  difficulty: string;
  /** The custom theme it was written for (P6b), when the table asked for one and got it. */
  theme?: string;
  /** The custom theme the table asked for and got no pair of (P6b): this pair is the list's instead. */
  missedTheme?: string;
}

export interface SpyState {
  players: number;
  settings: SpySettings;
  mode: Mode;
  /** By seat: secret. */
  roles: RoleId[];
  /** Which word is the civilians': secret until the end. */
  words: {civilian: string; spy: string} | null;
  pair: PairTags | null;
  alive: boolean[];
  stage: Stage;
  round: number;
  /** When the current stage began: its deadline counts from here. */
  since: number;
  turns: Speeches | null;
  descriptions: Description[];
  vote: Vote | null;
  reveals: Reveal[];
  outs: Out[];
  /** The 白板 guessing now. */
  guessing: Seat | null;
  /** The 白板's guess, once made: one a game. */
  guess: Guess | null;
  lapses: Lapse[];
  /** Seats that left the table during the game (Q22): out, and no result in the statistics. */
  departed: Seat[];
  /** Each round's first speaker, for the `next` order. */
  starters: Seat[];
  winner: Team | null;
  reason: EndReason | null;
}

export type SpyAction =
  /** Online: the speaker's typed description. */
  | {type: 'describe'; text: string}
  /** The speaker is done (in person) or passes (online). */
  | {type: 'endTurn'}
  | {type: 'vote'; target: number}
  | {type: 'confirm'}
  /** The 白板's typed guess, or 🙅 (`pass`). */
  | {type: 'guess'; text: string}
  | {type: 'pass'}
  | {type: 'timeout'; phase: string}
  | {type: 'skip'; phase: string}
  /** The table says a seat left (the system, at once). */
  | {type: 'left'; seat: Seat};

export type SpyEvent =
  | {
      type: 'Dealt';
      players: number;
      settings: SpySettings;
      mode: Mode;
      roles: RoleId[];
      words: {civilian: string; spy: string};
      pair: PairTags;
    }
  | {type: 'RoundBegan'; round: number; kind: Kind; order: Seat[]; at: number}
  | {type: 'Described'; seat: Seat; text: string; at: number}
  | {type: 'TurnEnded'; seat: Seat; at: number}
  | {
      type: 'VoteBegan';
      round: number;
      kind: Kind;
      candidates: Seat[];
      voters: Seat[];
      at: number;
    }
  | {type: 'VoteCast'; seat: Seat; target: number}
  | {type: 'VoteConfirmed'; seat: Seat}
  | {
      type: 'VotesRevealed';
      round: number;
      kind: Kind;
      ballots: Choice[];
      top: Seat[];
      out: Seat | null;
    }
  | {type: 'GuessBegan'; seat: Seat; at: number}
  | {type: 'Guessed'; seat: Seat; text: string | null; right: boolean}
  | {type: 'SeatLeft'; seat: Seat; at: number}
  | {
      type: 'DefaultsApplied';
      stage: Lapse['stage'];
      round: number;
      by: Lapse['by'];
      seats: Seat[];
      at: number;
    }
  | {type: 'GameOver'; winner: Team; reason: EndReason};

/** A seat out of the game, as a view shows it: its role once told (the reveal setting) or at the end. */
export interface OutView extends Out {
  role: RoleId | null;
}

/** The rules a view shares: the table's settings, public. */
export type TableRules = Pick<
  SpySettings,
  'reveal' | 'endAt' | 'blankGuess' | 'exileTie' | 'order' | 'timers' | 'category' | 'difficulty'
>;

export interface SpyView {
  players: number;
  mode: Mode;
  stage: Stage;
  round: number;
  settings: TableRules;
  /** The composition (public, like the lobby's line): how many 臥底, and whether there is a 白板. */
  spies: number;
  blank: boolean;
  alive: boolean[];
  outs: OutView[];
  turns: {round: number; kind: Kind; order: Seat[]; at: number; speaker: Seat | null} | null;
  descriptions: Description[];
  vote: {round: number; kind: Kind; candidates: Seat[]; voters: Seat[]; voted: Seat[]} | null;
  reveals: Reveal[];
  guessing: Seat | null;
  guess: Guess | null;
  lapses: Lapse[];
  departed: Seat[];
  /** How many of the spies' side are still in — only while every one out has been told (the reveal setting). */
  spiesLeft: number | null;
  winner: Team | null;
  reason: EndReason | null;
  /** Every seat's role: at the end (S2). */
  roles: RoleId[] | null;
  /** Both words: at the end. */
  words: {civilian: string; spy: string} | null;
  /** The pair's tags: at the end. */
  pair: PairTags | null;
  /**
   * The custom theme the table asked for and got no pair of (P6b): public from the deal — the table asked for it, and
   * the words aren't of it — said on the board and in the review.
   */
  missedTheme: string | null;
  me: Seat | null;
  /** My word — null for the 白板 (and for the public view). Never my side (07 §1). */
  myWord: string | null;
  /** Whether I am the 白板: the only role a player knows. */
  amBlank: boolean;
  myVote: Choice;
  myVoteConfirmed: boolean;
}

/** A description is one sentence (07 §4): long enough for that, short enough to read on a phone. */
export const DESCRIBE_MAX = 100;

// --- helpers ------------------------------------------------------------------------------------------------------

const seatsOf = (players: number): Seat[] => Array.from({length: players}, (_, i) => i + 1);
const isSeat = (state: SpyState, seat: number): boolean =>
  Number.isInteger(seat) && seat >= 1 && seat <= state.players;
const livingSeats = (state: SpyState): Seat[] =>
  seatsOf(state.players).filter((s) => state.alive[s - 1]);
const sortSeats = (seats: readonly Seat[]): Seat[] => [...seats].sort((a, b) => a - b);
const fold = (state: SpyState, events: readonly SpyEvent[]): SpyState =>
  events.reduce((s, e) => evolve(s, e), state);

/** A seat's word: the civilians' or the spies' — none for the 白板. */
function wordOf(state: SpyState, seat: Seat): string | null {
  const role = state.roles[seat - 1];
  if (!state.words || role === undefined || role === 'blank') return null;
  return role === 'civilian' ? state.words.civilian : state.words.spy;
}

/** A seat's role is told once it is out, at a table that reveals (07 §1), and to everyone at the end. */
const told = (state: SpyState, seat: Seat): boolean =>
  state.stage === 'over' || (state.settings.reveal && !state.alive[seat - 1]);

function initial(): SpyState {
  return {
    players: 0,
    settings: spySettings.defaults(0, 'in_person'),
    mode: 'in_person',
    roles: [],
    words: null,
    pair: null,
    alive: [],
    stage: 'setup',
    round: 0,
    since: 0,
    turns: null,
    descriptions: [],
    vote: null,
    reveals: [],
    outs: [],
    guessing: null,
    guess: null,
    lapses: [],
    departed: [],
    starters: [],
    winner: null,
    reason: null,
  };
}

/** The pair the bot drew (SetupInput.content): checked, since a bad one would deal nonsense. */
function pairOf(content: unknown): PairTags & {a: string; b: string} {
  const c = content as Record<string, unknown> | undefined;
  if (
    !c ||
    typeof c.a !== 'string' ||
    typeof c.b !== 'string' ||
    c.a.trim() === '' ||
    c.b.trim() === '' ||
    normalize(c.a) === normalize(c.b)
  ) {
    throw new Error(
      '誰是臥底 needs a word pair to deal (SetupInput.content: {id, a, b, category, difficulty})',
    );
  }
  return {
    id: typeof c.id === 'number' ? c.id : 0,
    a: c.a,
    b: c.b,
    category: typeof c.category === 'string' ? c.category : '',
    difficulty: typeof c.difficulty === 'string' ? c.difficulty : '',
    ...(typeof c.theme === 'string' && c.theme !== '' ? {theme: c.theme} : {}),
    ...(typeof c.missedTheme === 'string' && c.missedTheme !== ''
      ? {missedTheme: c.missedTheme}
      : {}),
  };
}

/**
 * Who starts a round (07 §3): the one after last round's first (`next`), or a living player at random — in round 1
 * never the 白板, who would have nothing to go on (a common table rule; everyone knows it, so it says only that).
 */
function starterOf(state: SpyState, rng: Rng): Seat {
  const living = livingSeats(state);
  const last = state.starters.at(-1);
  if (state.settings.order === 'next' && last !== undefined) {
    const next = nextAround(state.players, last, (s) => state.alive[s - 1] === true);
    if (next !== undefined) return next;
  }
  const first = state.round === 0 ? living.filter((s) => state.roles[s - 1] !== 'blank') : living;
  return rng.pick(first.length > 0 ? first : living);
}

/** A new round of descriptions, clockwise from its starter. */
function nextRound(state: SpyState, now: number, rng: Rng): SpyEvent {
  const start = starterOf(state, rng);
  return {
    type: 'RoundBegan',
    round: state.round + 1,
    kind: 'round',
    order: aroundTable(state.players, start, (s) => state.alive[s - 1] === true),
    at: now,
  };
}

/** After someone is out: the game is over, or the next round begins. */
function afterOut(state: SpyState, now: number, rng: Rng): SpyEvent[] {
  const won = winner(state.roles, state.alive, state.settings.endAt);
  return won ? [{type: 'GameOver', ...won}] : [nextRound(state, now, rng)];
}

/**
 * The vote after a round (07 §1): every living player votes for another (never themselves), or abstains; in a PK
 * only the tied are candidates, and the others vote. With nobody to vote, nobody is out.
 */
function beginVote(state: SpyState, now: number, rng: Rng): SpyEvent[] {
  const turns = state.turns!;
  const living = livingSeats(state);
  const candidates =
    turns.kind === 'pk' ? sortSeats(turns.order).filter((s) => state.alive[s - 1]) : living;
  const voters = turns.kind === 'pk' ? living.filter((s) => !candidates.includes(s)) : living;
  const began: SpyEvent = {
    type: 'VoteBegan',
    round: turns.round,
    kind: turns.kind,
    candidates,
    voters,
    at: now,
  };
  return voters.length === 0 ? [began, ...reveal(fold(state, [began]), now, rng)] : [began];
}

/** A turn ended: the next speaker, or the vote once everyone has spoken. */
function afterTurn(state: SpyState, now: number, rng: Rng): SpyEvent[] {
  return state.turns && turnsDone(state.turns) ? beginVote(state, now, rng) : [];
}

/**
 * The reveal (07 §1): one vote a ballot; the most voted is out — the 白板, with the guess variant, guesses first; a
 * tie in a round's vote goes to one PK (the house rule), and a tie there, or no votes, puts nobody out: the next
 * round.
 */
function reveal(state: SpyState, now: number, rng: Rng): SpyEvent[] {
  const vote = state.vote!;
  const counts = vote.candidates.map((c) => vote.ballots.filter((b) => b === c).length);
  const best = Math.max(0, ...counts);
  const top = best > 0 ? vote.candidates.filter((_, i) => counts[i] === best) : [];
  const out = top.length === 1 ? top[0]! : null;
  const events: SpyEvent[] = [
    {type: 'VotesRevealed', round: vote.round, kind: vote.kind, ballots: vote.ballots, top, out},
  ];
  const after = fold(state, events);
  if (out !== null) {
    if (state.roles[out - 1] === 'blank' && state.settings.blankGuess && state.guess === null) {
      return [...events, {type: 'GuessBegan', seat: out, at: now}];
    }
    return [...events, ...afterOut(after, now, rng)];
  }
  if (top.length > 1 && vote.kind === 'round' && state.settings.exileTie === 'pk') {
    return [
      ...events,
      {type: 'RoundBegan', round: vote.round, kind: 'pk', order: sortSeats(top), at: now},
    ];
  }
  return [...events, nextRound(after, now, rng)];
}

/** The 白板's guess, or none: right, and the spies' side wins; else the game goes on as after anyone's exit. */
function guessed(state: SpyState, text: string | null, now: number, rng: Rng): SpyEvent[] {
  const seat = state.guessing!;
  const right = text !== null && state.words !== null && sameWord(text, state.words.civilian);
  const events: SpyEvent[] = [{type: 'Guessed', seat, text, right}];
  if (right) return [...events, {type: 'GameOver', winner: 'spies', reason: 'blank_guessed'}];
  return [...events, ...afterOut(fold(state, events), now, rng)];
}

/** Whom the game waits for now: the speaker, the voters who haven't confirmed, the 白板 guessing. Public. */
function awaited(state: SpyState): Seat[] {
  switch (state.stage) {
    case 'describe': {
      const speaker = state.turns ? speakerOf(state.turns) : null;
      return speaker === null ? [] : [speaker];
    }
    case 'vote':
      return state.vote ? state.vote.voters.filter((s) => !state.vote!.confirmed[s - 1]) : [];
    case 'guess':
      return state.guessing === null ? [] : [state.guessing];
    default:
      return [];
  }
}

/**
 * The documented defaults (03 §7) for whoever the game waits for: a turn ends without a description (07 §6:
 * "（未發言）", still voted for like anyone), a pick made counts and a missing vote is an abstention (as in 狼人殺),
 * and the 白板 guesses nothing.
 */
function defaults(state: SpyState, by: Lapse['by'], now: number, rng: Rng): SpyEvent[] | Rejection {
  const seats = awaited(state);
  if (seats.length === 0) return reject('stale');
  const lapse = (stage: Lapse['stage']): SpyEvent => ({
    type: 'DefaultsApplied',
    stage,
    round: state.round,
    by,
    seats,
    at: now,
  });
  switch (state.stage) {
    case 'describe': {
      const events: SpyEvent[] = [lapse('describe'), {type: 'TurnEnded', seat: seats[0]!, at: now}];
      return [...events, ...afterTurn(fold(state, events), now, rng)];
    }
    case 'vote': {
      const events = [lapse('vote')];
      return [...events, ...reveal(fold(state, events), now, rng)];
    }
    case 'guess': {
      const events = [lapse('guess')];
      return [...events, ...guessed(fold(state, events), null, now, rng)];
    }
    default:
      return reject('wrong_stage');
  }
}

/**
 * A seat left the table (Q22, 07 §6): out at once, its side told as for anyone out, and the game goes on without it —
 * the speeches pass its turn, the vote drops it as voter and candidate (a ballot for it is cast again), a guess it
 * was making is lost — after the win check.
 */
function seatLeft(state: SpyState, seat: Seat, now: number, rng: Rng): SpyEvent[] {
  if (!isSeat(state, seat) || state.departed.includes(seat)) return [];
  const living = state.alive[seat - 1] === true;
  const events: SpyEvent[] = [{type: 'SeatLeft', seat, at: now}];
  const after = fold(state, events);
  // The 白板 guessing is already out: its guess is lost, and the game goes on as after a wrong one.
  if (state.stage === 'guess' && state.guessing === seat) {
    return [...events, ...guessed(after, null, now, rng)];
  }
  if (!living) return events;
  const won = winner(after.roles, after.alive, after.settings.endAt);
  if (won) return [...events, {type: 'GameOver', ...won}];
  switch (after.stage) {
    case 'describe':
      return [...events, ...afterTurn(after, now, rng)];
    case 'vote': {
      const vote = after.vote!;
      const done = vote.voters.every((s) => vote.confirmed[s - 1]);
      return done ? [...events, ...reveal(after, now, rng)] : events;
    }
    default:
      return events;
  }
}

/** The phase (the step moves when it changes): each speaker's turn, each vote, the guess. */
function phaseOf(state: SpyState): string {
  switch (state.stage) {
    case 'describe': {
      const t = state.turns;
      return `describe:${state.round}:${t?.kind ?? 'round'}:${t ? (speakerOf(t) ?? 0) : 0}`;
    }
    case 'vote':
      return `vote:${state.round}:${state.vote?.kind ?? 'round'}`;
    case 'guess':
      return `guess:${state.guessing ?? 0}`;
    default:
      return state.stage;
  }
}

// --- decide -------------------------------------------------------------------------------------------------------

/** Why a seat can't vote in the vote being held. */
function voterRejection(state: SpyState, me: Seat): Rejection | undefined {
  const vote = state.vote!;
  if (vote.voters.includes(me)) return undefined;
  return reject(state.alive[me - 1] ? 'not_voter' : 'out');
}

function describe(
  state: SpyState,
  me: Seat,
  text: string,
  now: number,
  rng: Rng,
): SpyEvent[] | Rejection {
  if (state.stage !== 'describe' || !state.turns) return reject('wrong_stage');
  if (speakerOf(state.turns) !== me) return reject('not_speaker');
  // In person the description is spoken (07 §4): nothing typed is one.
  if (state.mode !== 'online') return reject('wrong_stage');
  const said = text.trim().replace(/\s+/g, ' ');
  if (normalize(said) === '') return reject('empty');
  if ([...said].length > DESCRIBE_MAX) return reject('too_long', {max: DESCRIBE_MAX});
  // The word itself (07 §4) — the speaker's own only: a check against the other word would tell which side they are
  // on. Secret: it would say who has a word (the 白板 never gets it).
  const word = wordOf(state, me);
  if (word !== null && mentions(said, word)) return reject('has_word', undefined, true);
  const events: SpyEvent[] = [{type: 'Described', seat: me, text: said, at: now}];
  return [...events, ...afterTurn(fold(state, events), now, rng)];
}

function decide(state: SpyState, command: Command<SpyAction>, rng: Rng): SpyEvent[] | Rejection {
  if (state.stage === 'over') return reject('game_over');
  if (state.stage === 'setup') return reject('not_started');
  const {actor, action, now} = command;
  if (action.type === 'timeout' || action.type === 'skip') {
    const allowed =
      action.type === 'skip' ? actor === 'host' || actor === 'system' : actor === 'system';
    if (!allowed) return reject('not_a_seat');
    if (action.phase !== phaseOf(state)) return reject('stale');
    const by = action.type === 'timeout' ? 'timeout' : actor === 'host' ? 'host' : 'absent';
    return defaults(state, by, now, rng);
  }
  if (action.type === 'left') {
    if (actor !== 'system') return reject('not_a_seat');
    return seatLeft(state, action.seat, now, rng);
  }
  if (typeof actor !== 'object' || !isSeat(state, actor.seat)) return reject('not_a_seat');
  const me = actor.seat;
  switch (action.type) {
    case 'describe':
      return describe(state, me, action.text, now, rng);
    case 'endTurn': {
      if (state.stage !== 'describe' || !state.turns) return reject('wrong_stage');
      if (speakerOf(state.turns) !== me) return reject('not_speaker');
      const events: SpyEvent[] = [{type: 'TurnEnded', seat: me, at: now}];
      return [...events, ...afterTurn(fold(state, events), now, rng)];
    }
    case 'vote': {
      // A pick, changeable until ✅ (as in 狼人殺).
      const vote = state.vote;
      if (state.stage !== 'vote' || !vote) return reject('wrong_stage');
      const refused = voterRejection(state, me);
      if (refused) return refused;
      if (vote.confirmed[me - 1]) return reject('vote_confirmed');
      if (action.target === me) return reject('vote_self');
      if (action.target !== 0 && !vote.candidates.includes(action.target)) {
        return reject('vote_target', {seat: action.target});
      }
      if (vote.ballots[me - 1] === action.target) return [];
      return [{type: 'VoteCast', seat: me, target: action.target}];
    }
    case 'confirm': {
      // ✅ 確定: the ballot is final, and the last confirmation reveals the vote.
      const vote = state.vote;
      if (state.stage !== 'vote' || !vote) return reject('wrong_stage');
      const refused = voterRejection(state, me);
      if (refused) return refused;
      if (vote.confirmed[me - 1]) return reject('vote_confirmed');
      if (vote.ballots[me - 1] === null) return reject('no_pick');
      const done: SpyEvent = {type: 'VoteConfirmed', seat: me};
      const after = fold(state, [done]);
      const last = after.vote!.voters.every((s) => after.vote!.confirmed[s - 1]);
      return last ? [done, ...reveal(after, now, rng)] : [done];
    }
    case 'guess': {
      if (state.stage !== 'guess' || state.guessing !== me) return reject('not_your_turn');
      const text = action.text.trim();
      if (normalize(text) === '') return reject('empty');
      if ([...text].length > DESCRIBE_MAX) return reject('too_long', {max: DESCRIBE_MAX});
      return guessed(state, text, now, rng);
    }
    case 'pass':
      if (state.stage !== 'guess' || state.guessing !== me) return reject('not_your_turn');
      return guessed(state, null, now, rng);
    default:
      return reject('unknown_action');
  }
}

// --- evolve -------------------------------------------------------------------------------------------------------

/** A seat gone from a round of speeches: its turn passes if it was speaking, it is skipped if it was still to come. */
function withoutSpeaker(turns: Speeches, seat: Seat, now: number): Speeches {
  const i = turns.order.indexOf(seat);
  if (i < turns.at) return turns;
  const order = turns.order.filter((s) => s !== seat);
  return i === turns.at ? {...turns, order, since: now} : {...turns, order};
}

/** A seat gone from the vote being held: neither voter nor candidate; a ballot for it is cast again. */
function withoutVoter(vote: Vote, seat: Seat): Vote {
  const voided = (i: number) => i === seat - 1 || vote.ballots[i] === seat;
  return {
    ...vote,
    candidates: vote.candidates.filter((s) => s !== seat),
    voters: vote.voters.filter((s) => s !== seat),
    ballots: vote.ballots.map((b, i) => (voided(i) ? null : b)),
    confirmed: vote.confirmed.map((c, i) => (voided(i) ? false : c)),
  };
}

function evolve(state: SpyState, event: SpyEvent): SpyState {
  switch (event.type) {
    case 'Dealt':
      return {
        ...initial(),
        players: event.players,
        settings: event.settings,
        mode: event.mode,
        roles: event.roles,
        words: event.words,
        pair: event.pair,
        alive: event.roles.map(() => true),
      };
    case 'RoundBegan':
      return {
        ...state,
        stage: 'describe',
        round: event.round,
        since: event.at,
        turns: {...startTurns(event.order, event.at), round: event.round, kind: event.kind},
        vote: null,
        starters:
          event.kind === 'round' && event.order[0] !== undefined
            ? [...state.starters, event.order[0]]
            : state.starters,
      };
    case 'Described':
    case 'TurnEnded': {
      const turns = state.turns!;
      // The next turn begins now — never before this one did: a move made during the intro (a fake speaker's, a
      // speaker typing ahead), before the round's first turn began at the intro's end, leaves the next speaker the
      // whole time from then.
      const at = Math.max(event.at, turns.since);
      return {
        ...state,
        since: at,
        turns: {...turns, ...passTurn(turns, at)},
        descriptions: [
          ...state.descriptions,
          {
            round: turns.round,
            kind: turns.kind,
            seat: event.seat,
            text: event.type === 'Described' ? event.text : null,
          },
        ],
      };
    }
    case 'VoteBegan':
      return {
        ...state,
        stage: 'vote',
        since: event.at,
        vote: {
          round: event.round,
          kind: event.kind,
          candidates: event.candidates,
          voters: event.voters,
          ballots: Array<Choice>(state.players).fill(null),
          confirmed: Array<boolean>(state.players).fill(false),
        },
      };
    case 'VoteCast': {
      const vote = state.vote!;
      return {
        ...state,
        vote: {
          ...vote,
          ballots: vote.ballots.map((b, i) => (i === event.seat - 1 ? event.target : b)),
        },
      };
    }
    case 'VoteConfirmed': {
      const vote = state.vote!;
      return {
        ...state,
        vote: {...vote, confirmed: vote.confirmed.map((c, i) => c || i === event.seat - 1)},
      };
    }
    case 'VotesRevealed': {
      const vote = state.vote!;
      const late = vote.voters.filter((s) => !vote.confirmed[s - 1]);
      const out = event.out;
      return {
        ...state,
        vote: null,
        turns: null,
        reveals: [
          ...state.reveals,
          {
            round: event.round,
            kind: event.kind,
            candidates: vote.candidates,
            voters: vote.voters,
            ballots: event.ballots,
            top: event.top,
            out,
            late,
          },
        ],
        alive: out === null ? state.alive : state.alive.map((a, i) => a && i !== out - 1),
        outs:
          out === null ? state.outs : [...state.outs, {seat: out, round: event.round, how: 'vote'}],
      };
    }
    case 'GuessBegan':
      return {...state, stage: 'guess', since: event.at, guessing: event.seat};
    case 'Guessed':
      return {
        ...state,
        guessing: null,
        guess: {seat: event.seat, round: state.round, text: event.text, right: event.right},
      };
    case 'SeatLeft': {
      const living = state.alive[event.seat - 1] === true;
      return {
        ...state,
        departed: [...state.departed, event.seat],
        alive: state.alive.map((a, i) => a && i !== event.seat - 1),
        outs: living
          ? [...state.outs, {seat: event.seat, round: state.round, how: 'left'}]
          : state.outs,
        turns:
          state.turns && living ? withoutSpeaker(state.turns, event.seat, event.at) : state.turns,
        vote: state.vote && living ? withoutVoter(state.vote, event.seat) : state.vote,
      };
    }
    case 'DefaultsApplied':
      return {
        ...state,
        lapses: [
          ...state.lapses,
          {stage: event.stage, round: event.round, by: event.by, seats: event.seats},
        ],
      };
    case 'GameOver':
      return {
        ...state,
        stage: 'over',
        turns: null,
        vote: null,
        guessing: null,
        winner: event.winner,
        reason: event.reason,
      };
    default:
      // An event type this build doesn't know (a rollback across a newer one): refused, so recovery ends the game
      // instead of folding it to nothing (the review before P6, F3).
      throw new Error(`誰是臥底: unknown event type ${(event as {type: string}).type}`);
  }
}

// --- views and prompts ----------------------------------------------------------------------------------------------

function view(state: SpyState, viewer: Viewer): SpyView {
  const over = state.stage === 'over';
  if (viewer === 'omniscient' && !over) {
    throw new Error('the omniscient view exists only once the game is over (S2)');
  }
  const all = viewer === 'omniscient' || over;
  const me = typeof viewer === 'object' && isSeat(state, viewer.seat) ? viewer.seat : null;
  const vote = state.vote;
  const turns = state.turns;
  // How many of the spies' side are left can be told only while every exit so far was told (the reveal): the
  // composition is public, so the count would say what a hidden exit was.
  const hidden = state.outs.some((o) => !told(state, o.seat));
  const spiesLeft = hidden
    ? null
    : state.roles.filter((r, i) => TEAM_OF[r] === 'spies' && state.alive[i]).length;
  const s = state.settings;
  return {
    players: state.players,
    mode: state.mode,
    stage: state.stage,
    round: state.round,
    settings: {
      reveal: s.reveal,
      endAt: s.endAt,
      blankGuess: s.blankGuess,
      exileTie: s.exileTie,
      order: s.order,
      timers: s.timers,
      category: s.category,
      difficulty: s.difficulty,
    },
    spies: state.roles.filter((r) => r === 'spy').length,
    blank: state.roles.includes('blank'),
    alive: state.alive,
    outs: state.outs.map((o) => ({
      ...o,
      role: all || told(state, o.seat) ? (state.roles[o.seat - 1] ?? null) : null,
    })),
    turns: turns
      ? {
          round: turns.round,
          kind: turns.kind,
          order: turns.order,
          at: turns.at,
          speaker: speakerOf(turns),
        }
      : null,
    descriptions: state.descriptions,
    vote: vote
      ? {
          round: vote.round,
          kind: vote.kind,
          candidates: vote.candidates,
          voters: vote.voters,
          voted: vote.voters.filter((v) => vote.confirmed[v - 1]),
        }
      : null,
    reveals: state.reveals,
    guessing: state.guessing,
    guess: state.guess,
    lapses: state.lapses,
    departed: state.departed,
    spiesLeft,
    winner: state.winner,
    reason: state.reason,
    roles: all ? state.roles : null,
    words: all ? state.words : null,
    pair: all ? state.pair : null,
    missedTheme: state.pair?.missedTheme ?? null,
    me,
    myWord: me === null ? null : wordOf(state, me),
    amBlank: me !== null && state.roles[me - 1] === 'blank',
    myVote: me !== null && vote ? (vote.ballots[me - 1] ?? null) : null,
    myVoteConfirmed: me !== null && vote ? vote.confirmed[me - 1] === true : false,
  };
}

const confirmOption: PromptOption<SpyAction> = {arg: 'ok', action: {type: 'confirm'}};

function prompts(state: SpyState, seat: Seat): Prompt<SpyAction>[] {
  if (!isSeat(state, seat)) return [];
  switch (state.stage) {
    case 'describe': {
      const turns = state.turns;
      if (!turns || speakerOf(turns) !== seat) return [];
      // In person: ✅ 說完了 once said; online: the typed text is the description, ⏭️ passes.
      return [
        {
          key: 'describe',
          ns: 'ds',
          options: [{arg: 'x', action: {type: 'endTurn'}}],
          context: {round: turns.round, kind: turns.kind},
        },
      ];
    }
    case 'vote': {
      // Another living player or 🙅, then ✅ — always there (Q20: no grey button); a confirmed ballot is done.
      const vote = state.vote;
      if (!vote || !vote.voters.includes(seat)) return [];
      const options: Array<PromptOption<SpyAction>> = vote.confirmed[seat - 1]
        ? []
        : [
            ...vote.candidates
              .filter((c) => c !== seat)
              .map((c) => ({arg: String(c), action: {type: 'vote', target: c} as const})),
            {arg: '0', action: {type: 'vote', target: 0}},
            confirmOption,
          ];
      return [{key: 'vote', ns: 'v', options, context: {round: vote.round, kind: vote.kind}}];
    }
    case 'guess':
      if (state.guessing !== seat) return [];
      // The guess is typed (a button can't offer a word); 🙅 doesn't guess.
      return [{key: 'guess', ns: 'gs', options: [{arg: '0', action: {type: 'pass'}}]}];
    default:
      return [];
  }
}

function outcome(state: SpyState): Outcome | undefined {
  if (state.stage !== 'over' || state.winner === null || state.reason === null) return undefined;
  const won = state.winner;
  const results = seatsOf(state.players).map((seat) => {
    const role = state.roles[seat - 1]!;
    return {
      seat,
      won: TEAM_OF[role] === won,
      role,
      team: TEAM_OF[role],
      survived: state.alive[seat - 1] === true,
      // A seat that left isn't credited with the result, nor charged with it (Q22).
      ...(state.departed.includes(seat) ? {left: true} : {}),
    };
  });
  return {winners: results.filter((r) => r.won).map((r) => r.seat), reason: state.reason, results};
}

/**
 * The stage's deadline, with the timers on (Q14): a description's from its speaker's turn (no halfway reminder — a
 * speaker isn't buzzed mid-sentence), a vote's and the guess's from their start, with the reminder.
 */
function deadlines(state: SpyState): Deadline<SpyAction>[] {
  const s = state.settings;
  const timeout: SpyAction = {type: 'timeout', phase: phaseOf(state)};
  const timed = (key: string, seconds: number): Deadline<SpyAction>[] =>
    s.timers && seconds > 0
      ? [{key, at: state.since + seconds * 1000, from: state.since, action: timeout}]
      : [];
  switch (state.stage) {
    case 'describe': {
      const d =
        s.timers && s.describeSeconds > 0 && state.turns
          ? turnDeadline(state.turns, 'describe', s.describeSeconds, timeout)
          : undefined;
      return d ? [d] : [];
    }
    case 'vote':
      return timed('vote', s.voteSeconds);
    case 'guess':
      return timed('guess', s.guessSeconds);
    default:
      return [];
  }
}

/**
 * Table talk at an online table (04 §8): the description is the speaker's typed move, and nobody else talks while
 * the round goes on or the 白板 guesses; the vote is the table's to discuss; those out talk only among themselves.
 */
function talk(state: SpyState, seat: Seat): {channel: string; to: Seat[]} | null {
  if (!isSeat(state, seat)) return null;
  const others = seatsOf(state.players).filter((s) => s !== seat);
  if (state.stage === 'over') return {channel: 'table', to: others};
  if (!state.alive[seat - 1])
    return {channel: 'out', to: others.filter((s) => !state.alive[s - 1])};
  return state.stage === 'vote' ? {channel: 'table', to: others} : null;
}

/**
 * Typed input (Q26): online, the speaker's text is their description; the 白板 guessing types its guess (in person
 * too — a word can't be a button). Anything else isn't the game's: table talk online.
 */
function parseText(state: SpyState, seat: Seat, text: string): SpyAction | undefined {
  if (state.stage === 'describe' && state.mode === 'online' && state.turns) {
    return speakerOf(state.turns) === seat ? {type: 'describe', text} : undefined;
  }
  if (state.stage === 'guess' && state.guessing === seat) return {type: 'guess', text};
  return undefined;
}

/** What a fake player says online (dev): a line that fits any word, so the round moves on. */
const FAKE_LINES = [
  '這個很常見',
  '大家應該都看過',
  '跟生活很有關係',
  '有很多種',
  '很多人喜歡',
  '小時候就知道了',
];

/**
 * A fake player's move (dev): a speaker ends the turn — online with a line that fits any word — a voter picks
 * another living player at random (an abstention now and then), then ✅; a 白板 never guesses.
 */
function autoplay(state: SpyState, seat: Seat, rng: Rng): SpyAction | undefined {
  switch (state.stage) {
    case 'describe':
      if (!state.turns || speakerOf(state.turns) !== seat) return undefined;
      return state.mode === 'online'
        ? {type: 'describe', text: rng.pick(FAKE_LINES)}
        : {type: 'endTurn'};
    case 'vote': {
      const vote = state.vote;
      if (!vote || !vote.voters.includes(seat) || vote.confirmed[seat - 1]) return undefined;
      if (vote.ballots[seat - 1] !== null) return {type: 'confirm'};
      const others = vote.candidates.filter((c) => c !== seat);
      if (others.length === 0 || rng.int(100) < 10) return {type: 'vote', target: 0};
      return {type: 'vote', target: rng.pick(others)};
    }
    case 'guess':
      return state.guessing === seat ? {type: 'pass'} : undefined;
    default:
      return undefined;
  }
}

/**
 * Per-seat numbers for statistics (08 §4.4), from the final state: the rounds lived through (a spy's "rounds
 * survived"), being voted out in round 1 (caught at once), the votes cast and those on the spies' side, the
 * descriptions typed, and the 白板's guess.
 */
function stats(state: SpyState): Array<{seat: Seat; stats: Record<string, number>}> {
  const spySide = (seat: Seat) => TEAM_OF[state.roles[seat - 1]!] === 'spies';
  return seatsOf(state.players).map((seat) => {
    const out = state.outs.find((o) => o.seat === seat);
    const ballots = state.reveals.flatMap((r) => {
      const b = r.ballots[seat - 1];
      return b !== null && b !== undefined && b > 0 ? [b] : [];
    });
    const result: Record<string, number> = {
      // The rounds whose vote the seat came through: out in round r, r − 1; still in at the end, every round.
      rounds: out ? out.round - 1 : state.round,
      votes: ballots.length,
      votesOnSpies: ballots.filter(spySide).length,
      votedOut: out?.how === 'vote' ? 1 : 0,
      outRound1: out?.how === 'vote' && out.round === 1 ? 1 : 0,
      described: state.descriptions.filter((d) => d.seat === seat && d.text !== null).length,
    };
    if (state.guess?.seat === seat) {
      result.guesses = state.guess.text === null ? 0 : 1;
      result.guessesRight = state.guess.right ? 1 : 0;
    }
    return {seat, stats: result};
  });
}

export const spyRules: GameModule<SpyState, SpyAction, SpyEvent, SpySettings, SpyView> = {
  id: 'spy',
  rulesVersion: 1,
  players: {min: 4, max: 12},
  // 09: the names `/new` and `/rules` accept.
  aliases: ['誰是臥底', '谁是卧底', '臥底', '卧底', 'undercover', 'whosthespy'],
  // The word pair (07 §5): the bot's content source draws it, the deal records it (14 §7).
  content: 'wordPair',
  settings: spySettings,
  initial,
  setup({players, settings, mode, rng, now, dev, content}: SetupInput<SpySettings>): SpyEvent[] {
    const pair = pairOf(content);
    const roles = composition(settings, players);
    if (!roles) throw new Error(`no 誰是臥底 deal for ${players} players with these settings`);
    // Which of the pair's words is the civilians' is a draw (07 §4); the owner's 🎭 (16) swaps a pin in after it.
    const civilianFirst = rng.bool();
    const dealt: SpyEvent = {
      type: 'Dealt',
      players,
      settings,
      mode,
      roles: pinRoles(rng.shuffle(roles), dev?.pins),
      words: civilianFirst ? {civilian: pair.a, spy: pair.b} : {civilian: pair.b, spy: pair.a},
      pair: {
        id: pair.id,
        category: pair.category,
        difficulty: pair.difficulty,
        ...(pair.theme ? {theme: pair.theme} : {}),
        ...(pair.missedTheme ? {missedTheme: pair.missedTheme} : {}),
      },
    };
    return [dealt, nextRound(evolve(initial(), dealt), now, rng)];
  },
  decide,
  evolve,
  phase: phaseOf,
  view,
  prompts,
  outcome,
  deadlines,
  skip: (state) => (awaited(state).length > 0 ? {type: 'skip', phase: phaseOf(state)} : undefined),
  awaited,
  // A game ended early: its record shows every word and role, as at the end (no winner: no outcome).
  reveal: (state) => ({...state, stage: 'over', turns: null, vote: null, guessing: null}),
  leave: (state, seat) => (state.stage === 'over' ? undefined : {type: 'left', seat}),
  talk,
  parseText,
  autoplay,
  // The roles a deal hands out at this count: the dev tools' 🎭 offers them (16).
  composition: (settings, players) => composition(settings, players) ?? undefined,
  // 🔮 透視 (16): who holds what, for the owner's board in dev only.
  seatRoles: (state) =>
    state.roles.map((role, i) => ({seat: i + 1, role, out: state.alive[i] !== true})),
  secret: (event) => event.type === 'Dealt' || event.type === 'VoteCast',
  stats,
};
