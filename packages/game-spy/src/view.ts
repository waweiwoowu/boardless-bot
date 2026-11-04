import {speakerOf, type Mode, type Seat, type Viewer} from '@boardless/engine';
import {TEAM_OF, type EndReason, type RoleId, type Team} from './roles.js';
import {
  isSeat,
  told,
  wordOf,
  type Choice,
  type Description,
  type Guess,
  type Kind,
  type Lapse,
  type Out,
  type PairTags,
  type Reveal,
  type SpyState,
  type Stage,
} from './rules.js';
import type {SpySettings} from './settings.js';

/**
 * What one viewer of 誰是臥底 may know (S1): {@link SpyView}, and {@link view}, which builds it from the
 * state for a seat, for the public, or — once the game is over — for the omniscient viewer. The screens draw from
 * it and nothing else, and an AI seat gets exactly what its person would (0.2.0's 04 §6): plain JSON, which the
 * test kit checks after every command. The helpers it shares with the rules are `rules.ts`'s.
 */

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

export function view(state: SpyState, viewer: Viewer): SpyView {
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
