import type {Deadline} from './contract.js';
import type {Seat} from './types.js';

/**
 * Speech turns (06 §5, 07 §4): a round in which players speak one at a time — Werewolf's day speeches and its PK,
 * Who's the Spy's descriptions. The round is plain JSON, kept in the game's own state and moved on by the game's own
 * events (so a replay rebuilds it); these helpers keep the bookkeeping the same in every game: the order around the
 * table, whose turn it is, when the turn began (its deadline counts from there), and who is heard at an online table.
 * What ends a turn — the speaker's ⏭️, a deadline, the host's ⏭️ — is the game's to decide.
 */
export interface Turns {
  /** The speakers, in speaking order. */
  order: Seat[];
  /** The index of the current speaker in `order`; `order.length` once everyone has spoken. */
  at: number;
  /** When the current turn began (epoch ms): its deadline counts from here. */
  since: number;
}

/**
 * The seats of a table of `players`, going round from `start` (included): seats are numbered clockwise (04 §5), so
 * clockwise counts up and wraps after the last. `keep` leaves out the seats that don't speak (the dead).
 */
export function aroundTable(
  players: number,
  start: Seat,
  keep: (seat: Seat) => boolean = () => true,
  direction: 'clockwise' | 'counterclockwise' = 'clockwise',
): Seat[] {
  const out: Seat[] = [];
  for (let i = 0; i < players; i++) {
    const step = direction === 'clockwise' ? i : -i;
    const seat = ((((start - 1 + step) % players) + players) % players) + 1;
    if (keep(seat)) out.push(seat);
  }
  return out;
}

/** The first seat after `seat`, going clockwise, that `keep` accepts; undefined when there is none. */
export function nextAround(
  players: number,
  seat: Seat,
  keep: (seat: Seat) => boolean = () => true,
): Seat | undefined {
  return aroundTable(players, (seat % players) + 1, keep).find((s) => s !== seat);
}

/** A new round of speeches, its first speaker's turn beginning `now`. */
export function startTurns(order: readonly Seat[], now: number): Turns {
  return {order: [...order], at: 0, since: now};
}

/** Whose turn it is; null once everyone has spoken. */
export function speakerOf(turns: Turns): Seat | null {
  return turns.order[turns.at] ?? null;
}

/** The next speaker's turn, beginning `now` (past the last one, the round is over). */
export function passTurn(turns: Turns, now: number): Turns {
  return {...turns, at: Math.min(turns.at + 1, turns.order.length), since: now};
}

/** Whether everyone has spoken. */
export function turnsDone(turns: Turns): boolean {
  return turns.at >= turns.order.length;
}

/** The speakers still to come after the current one. */
export function upcoming(turns: Turns): Seat[] {
  return turns.order.slice(turns.at + 1);
}

/**
 * Table talk during a round (04 §8): only the speaker is heard, by everyone in `audience` but themselves (labelled
 * as their speech: `channel`); anyone else can't talk now (null).
 */
export function speechTalk(
  turns: Turns,
  seat: Seat,
  audience: readonly Seat[],
  channel = 'speech',
): {channel: string; to: Seat[]} | null {
  return speakerOf(turns) === seat ? {channel, to: audience.filter((s) => s !== seat)} : null;
}

/**
 * The current turn's deadline (03 §7): `seconds` after it began, closed by `action`; none once everyone has spoken.
 * Without `remind` the deadline has no `from`, so the speaker isn't buzzed halfway through their speech.
 */
export function turnDeadline<A>(
  turns: Turns,
  key: string,
  seconds: number,
  action: A,
  opts: {remind?: boolean} = {},
): Deadline<A> | undefined {
  if (turnsDone(turns)) return undefined;
  return {
    key,
    at: turns.since + seconds * 1000,
    action,
    ...(opts.remind ? {from: turns.since} : {}),
  };
}
