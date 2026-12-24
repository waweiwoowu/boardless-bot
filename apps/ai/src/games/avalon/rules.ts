import type {Rng, Seat} from '@boardless/engine';
import {failsNeeded, type AvalonView, type Card} from '@boardless/game-avalon';
import {beliefOf, choose, merlinOdds, seatsIn, type Belief, type Read} from './belief.js';

/**
 * 阿瓦隆 by rules (0.2.0's N8; 04 §13: *"rules for votes and cards"*): the team, the vote, the card and the Lady's
 * pick, from the seat's view, what it made of the talk and {@link beliefOf}'s chances. What it is worth being, by
 * side: a good player sends and approves the teams likeliest to be clean; Merlin, who knows, votes as a Loyal Servant
 * would until it matters, or the Assassin finds him; an evil player gets one of its own on the quest and looks, for
 * the rest, like the servant it isn't.
 */

/** The numbers the rules turn on, tuned on arena games without an LLM (the plan's N8, 阿瓦隆). */
export const TUNING = {
  /** A good player approves a team this close to the best they could think of, by the round's proposal: 1 to 4. */
  approve: [0.8, 0.7, 0.55, 0.35],
  /** How often Merlin votes as a servant would, by round, while a lost quest doesn't end the game. */
  merlinHides: [1, 0.9, 0.7, 0.5, 0],
  /** How often an evil player votes as a servant would rather than for its side, by round. */
  evilHides: [0.6, 0.4, 0.25, 0.1, 0],
  /** How often an evil player lets the first quest through. */
  firstPass: 0.35,
} as const;

export type Tuning = {
  readonly [K in keyof typeof TUNING]: (typeof TUNING)[K] extends readonly number[]
    ? readonly number[]
    : number;
};

/** What a seat decides from: its view, its number, what it made of the talk, its draws. */
export interface Mind {
  view: AvalonView;
  me: Seat;
  read: Read;
  rng: Rng;
  tuning?: Tuning;
}

const at = (list: readonly number[], n: number): number => list[Math.min(n, list.length) - 1] ?? 0;
const often = (rng: Rng, share: number): boolean => rng.int(1000) < share * 1000;

/** What this seat believes: a good one adds its read of the talk; who knows better doesn't. */
export function mindOf({view, me, read}: Mind): Belief {
  const knows = view.myTeam === 'evil' || view.myRole === 'merlin';
  return beliefOf(view, me, knows ? {} : {read});
}

/** The evil seats an evil player knows, itself included. */
export function knownEvil(view: AvalonView, me: Seat): Seat[] {
  if (view.myTeam !== 'evil') return [];
  return [...new Set([me, ...(view.evilTeam ?? view.seenEvil ?? [])])].sort((a, b) => a - b);
}

const successes = (view: AvalonView): number => view.quests.filter((q) => q.success).length;
const failures = (view: AvalonView): number => view.quests.length - successes(view);

/** The best of the teams by a score, drawn among those as good. */
function best(rng: Rng, teams: readonly Seat[][], score: (team: Seat[]) => number): Seat[] {
  let top = -Infinity;
  let found: Seat[][] = [];
  for (const team of teams) {
    const s = score(team);
    if (s > top + 1e-9) {
      top = s;
      found = [team];
    } else if (s > top - 1e-9) {
      found.push(team);
    }
  }
  return rng.pick(found);
}

/** The team this seat would send on the current quest. */
export function teamFor(mind: Mind): Seat[] {
  const {view, me, rng} = mind;
  const size = view.sizes[view.round - 1] ?? 0;
  const needed = failsNeeded(view.players, view.round);
  const all = choose(view.players, size).map(seatsIn);
  const mine = all.filter((team) => team.includes(me));
  const cover = beliefOf(view, me, {as: 'servant'});
  const looks = (team: Seat[]): number => cover.clean(team, needed);
  if (view.myTeam === 'evil') {
    // Enough of its own to fail it and no more, on the team a servant would most believe in.
    const known = knownEvil(view, me);
    const evilOn = (team: Seat[]): number => team.filter((s) => known.includes(s)).length;
    const want = Math.min(needed, known.length, size);
    return best(rng, mine, (team) => looks(team) - Math.abs(evilOn(team) - want));
  }
  const belief = mindOf(mind);
  // Merlin's teams are clean, and of those the one a servant would have named.
  const knows = view.myRole === 'merlin';
  return best(rng, mine, (team) => belief.clean(team, needed) + (knows ? looks(team) / 100 : 0));
}

/** Whether a player who believes this approves the team: one close enough to the best they could think of. */
function believes(mind: Mind, belief: Belief): boolean {
  const {view, me, tuning = TUNING} = mind;
  if (view.attempt >= 5) return true;
  const needed = failsNeeded(view.players, view.round);
  const size = view.team.length;
  const top = Math.max(
    ...choose(view.players, size)
      .map(seatsIn)
      .filter((team) => team.includes(me))
      .map((team) => belief.clean(team, needed)),
  );
  return belief.clean(view.team, needed) >= at(tuning.approve, view.attempt) * top;
}

/** The seat's vote on the current team. */
export function voteFor(mind: Mind): boolean {
  const {view, me, rng, tuning = TUNING} = mind;
  const servant = (): boolean => believes(mind, beliefOf(view, me, {as: 'servant'}));
  const needed = failsNeeded(view.players, view.round);
  if (view.myTeam === 'evil') {
    const known = knownEvil(view, me);
    const enough = view.team.filter((s) => known.includes(s)).length >= needed;
    // The fifth team rejected ends the game for evil: against a clean one, for one of its own.
    if (view.attempt >= 5) return enough;
    if (view.team.includes(me)) return true;
    const decisive = failures(view) === 2 || successes(view) === 2;
    if (!decisive && often(rng, at(tuning.evilHides, view.round))) return servant();
    return enough;
  }
  if (view.myRole === 'merlin' && view.attempt < 5) {
    const decisive = failures(view) === 2;
    if (!decisive && often(rng, at(tuning.merlinHides, view.round))) return servant();
  }
  return believes(mind, mindOf(mind));
}

/** The seat's quest card: Success from good, always; Fail from evil when it is worth being seen. */
export function cardFor(mind: Mind): Card {
  const {view, me, rng, tuning = TUNING} = mind;
  if (view.myTeam !== 'evil') return 'success';
  const known = knownEvil(view, me).filter((s) => view.team.includes(s));
  if (known.length < failsNeeded(view.players, view.round)) return 'success';
  if (failsNeeded(view.players, view.round) > 1) return 'fail';
  // The game turns on this quest: every one of them.
  if (failures(view) === 2 || successes(view) === 2) return 'fail';
  // One Fail is enough, and two say more: the first of them plays it.
  if (known[0] !== me) return 'success';
  return view.round === 1 && often(rng, tuning.firstPass) ? 'success' : 'fail';
}

/** Whom the Lady's holder examines: a good one the seat it is least sure of; an evil one a good player, or a partner. */
export function ladyFor(mind: Mind, choices: readonly Seat[]): Seat {
  const {view, me, rng} = mind;
  if (view.myTeam === 'evil') return rng.pick(choices);
  const belief = beliefOf(view, me, {as: 'servant', read: mind.read});
  return best(
    rng,
    choices.map((s) => [s]),
    ([s]) => -Math.abs(belief.evil(s!) - 0.5),
  )[0]!;
}

/** The good seat that played most like Merlin, by the record alone. */
export function merlinGuess(view: AvalonView, evilTeam: readonly Seat[], rng: Rng): Seat {
  const odds = merlinOdds(view, evilTeam);
  return best(
    rng,
    [...odds.keys()].map((s) => [s]),
    ([s]) => odds.get(s!) ?? 0,
  )[0]!;
}
