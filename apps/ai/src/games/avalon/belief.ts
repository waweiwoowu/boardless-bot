import type {Seat} from '@boardless/engine';
import {evilCount, failsNeeded, isEvil, type AvalonView} from '@boardless/game-avalon';

/**
 * Who may be evil at a 阿瓦隆 table, as one seat can work it out (0.2.0's N8, 04 §13): every evil team its knowledge
 * allows (at most 210, four of ten), each weighed by how well it explains what the table saw — a quest's Fails, who
 * voted for which team, who led it. What the seat knows for sure (its role, Merlin's evil players, Percival's two, a
 * partner, what the Lady showed it) only cuts the list. No model, no draw: the same view gives the same numbers.
 *
 * The same sums from another chair are a disguise's: {@link beliefOf} `as: 'servant'` is what a Loyal Servant in this
 * seat would believe, with nothing but the public record — what Merlin and an evil player try to look like.
 */

/** One evil team that could be, as a bit per seat (seat 1 is bit 0), and its share of the weight (they add up to 1). */
interface World {
  evil: number;
  p: number;
}

/** What a seat made of the table's talk (the LLM's answer): whom it most suspects, whom it trusts. */
export interface Read {
  suspect?: Seat;
  trust?: Seat;
}

export interface Belief {
  readonly worlds: readonly World[];
  /** The chance that this seat is evil. */
  evil(seat: Seat): number;
  /** The chance that fewer evil players than `fails` are on this team: a quest that can't be failed. */
  clean(team: readonly Seat[], fails?: number): number;
}

const bit = (seat: Seat): number => 1 << (seat - 1);
const maskOf = (seats: readonly Seat[]): number => seats.reduce((m, s) => m | bit(s), 0);

function count(mask: number): number {
  let n = 0;
  for (let m = mask; m !== 0; m &= m - 1) n += 1;
  return n;
}

/** Every way to choose `size` of the seats 1…`players`, as bits. */
export function choose(players: number, size: number): number[] {
  const out: number[] = [];
  const walk = (from: number, left: number, mask: number): void => {
    if (left === 0) {
      out.push(mask);
      return;
    }
    for (let seat = from; seat <= players - left + 1; seat++)
      walk(seat + 1, left - 1, mask | bit(seat));
  };
  walk(1, size, 0);
  return out;
}

export const seatsIn = (mask: number): Seat[] => {
  const out: Seat[] = [];
  for (let seat = 1; mask >> (seat - 1) !== 0; seat++) if (mask & bit(seat)) out.push(seat);
  return out;
};

/**
 * How players are taken to play, as chances: what turns the record into weights. Rough on purpose — a person, a
 * baseline and this player all sit at the same table — and kept near even, so one odd vote decides nothing.
 */
export const HABITS = {
  /** An evil player alone on a quest plays Fail, by round: the first one is often let through. */
  fail: [0.6, 0.75, 0.85, 0.85, 0.95],
  /** Two or more evil players on a quest: the chance that a second Fail comes too. */
  secondFail: 0.35,
  /** Approving a team, for an evil player: one with evil on it, and a clean one. */
  evilApproves: {dirty: 0.7, clean: 0.42},
  /** The same for a good player who isn't on it (they find out as they go), and for one who is. */
  goodApproves: {dirty: 0.48, clean: 0.58, on: 0.78},
  /** A round's fifth team: a good player approves it, or evil wins. */
  fifth: {good: 0.92, evilDirty: 0.92, evilClean: 0.4},
  /** A leader off their own team, who put evil on it: evil that sends a partner, more often than good that errs. */
  leaderOff: 1.5,
  /** What the talk says counts this much: a word is cheap. */
  suspect: 1.6,
  trust: 0.7,
} as const;

/** The chance of this many Fails from `evil` evil players on the quest of this round. */
function questWeight(evil: number, fails: number, round: number, needed: number): number {
  if (fails > evil) return 0;
  if (evil === 0) return 1;
  const p = HABITS.fail[round - 1] ?? 0.85;
  if (evil === 1) {
    // Alone where two Fails are needed, a Fail gives the player away and fails nothing.
    const alone = needed > 1 ? 0.3 : p;
    return fails === 1 ? alone : 1 - alone;
  }
  if (needed > 1) return fails >= 2 ? 0.6 : fails === 1 ? 0.25 : 0.15;
  const none = (1 - p) * 0.6;
  if (fails === 0) return none;
  return (1 - none) * (fails === 1 ? 1 - HABITS.secondFail : HABITS.secondFail);
}

/** How well one evil team explains the public record. `me`: whose own votes say nothing to themselves. */
function recordWeight(view: AvalonView, evil: number, me: Seat | null): number {
  let w = 1;
  for (const q of view.quests) {
    const on = count(maskOf(q.team) & evil);
    w *= questWeight(on, q.fails, q.round, failsNeeded(view.players, q.round));
    if (w === 0) return 0;
  }
  for (const p of view.proposals) {
    const team = maskOf(p.team);
    const dirty = (team & evil) !== 0;
    if (p.leader !== me && !(team & bit(p.leader)) && evil & bit(p.leader) && dirty) {
      w *= HABITS.leaderOff;
    }
    if (!p.votes) continue;
    for (let seat = 1; seat <= view.players; seat++) {
      const vote = p.votes[seat - 1];
      if (vote === null || vote === undefined || seat === me) continue;
      const isBad = (evil & bit(seat)) !== 0;
      const yes =
        p.attempt >= 5
          ? isBad
            ? dirty
              ? HABITS.fifth.evilDirty
              : HABITS.fifth.evilClean
            : HABITS.fifth.good
          : isBad
            ? dirty
              ? HABITS.evilApproves.dirty
              : HABITS.evilApproves.clean
            : team & bit(seat)
              ? HABITS.goodApproves.on
              : dirty
                ? HABITS.goodApproves.dirty
                : HABITS.goodApproves.clean;
      w *= vote ? yes : 1 - yes;
    }
  }
  return w;
}

/** Whether the seat's own knowledge allows this evil team. */
function allowed(view: AvalonView, me: Seat, evil: number): boolean {
  const role = view.myRole;
  if (role === null) return true;
  if (((evil & bit(me)) !== 0) !== isEvil(role)) return false;
  const seen = view.evilTeam ?? view.seenEvil;
  if (seen && (evil & maskOf(seen)) !== maskOf(seen)) return false;
  if (view.evilTeam && evil !== maskOf(view.evilTeam)) return false;
  // Merlin's evil players are all but Mordred; an evil role's partners all but Oberon: whoever is left is hidden.
  // Percival's two are Merlin and Morgana, or Merlin alone.
  if (view.merlinCandidates) {
    const evilOnes = count(evil & maskOf(view.merlinCandidates));
    if (evilOnes !== (view.merlinCandidates.length > 1 ? 1 : 0)) return false;
  }
  for (const f of view.lady?.findings ?? []) {
    if (f.holder === me && ((evil & bit(f.target)) !== 0) !== (f.team === 'evil')) return false;
  }
  return true;
}

export interface BeliefOptions {
  /** `servant`: as if this seat were a Loyal Servant, who knows only that they are good. Default: what it knows. */
  as?: 'servant';
  /** What the seat made of the talk. */
  read?: Read;
}

export function beliefOf(view: AvalonView, me: Seat, opts: BeliefOptions = {}): Belief {
  const {as, read = {}} = opts;
  const suspect = read.suspect === undefined ? 0 : bit(read.suspect);
  const trust = read.trust === undefined ? 0 : bit(read.trust);
  const possible = choose(view.players, evilCount(view.players)).filter((evil) =>
    as === 'servant' ? (evil & bit(me)) === 0 : allowed(view, me, evil),
  );
  const talk = (evil: number): number =>
    (evil & suspect ? HABITS.suspect : 1) * (evil & trust ? HABITS.trust : 1);
  let worlds = possible.map((evil) => ({evil, p: recordWeight(view, evil, me) * talk(evil)}));
  let sum = worlds.reduce((a, w) => a + w.p, 0);
  if (sum <= 0) {
    // Nothing explains the record (a disguise's chair, when its own Fail is the only answer): every team alike.
    worlds = possible.map((evil) => ({evil, p: 1}));
    sum = worlds.length;
  }
  worlds = worlds.flatMap((w) => (w.p > 0 ? [{evil: w.evil, p: w.p / sum}] : []));
  const total = (test: (evil: number) => boolean): number =>
    worlds.reduce((a, w) => (test(w.evil) ? a + w.p : a), 0);
  return {
    worlds,
    evil: (seat) => total((evil) => (evil & bit(seat)) !== 0),
    clean: (team, fails = 1) => {
      const on = maskOf(team);
      return total((evil) => count(evil & on) < fails);
    },
  };
}

/**
 * How much each good seat played like Merlin, for the evil team, which knows by the assassination who was evil: whose
 * votes and teams knew it all along. A chance per seat, adding up to 1; an evil seat isn't in it.
 */
export function merlinOdds(view: AvalonView, evilTeam: readonly Seat[]): Map<Seat, number> {
  const evil = maskOf(evilTeam);
  const odds = new Map<Seat, number>();
  for (let seat = 1; seat <= view.players; seat++) {
    if (evil & bit(seat)) continue;
    let w = 1;
    for (const p of view.proposals) {
      const team = maskOf(p.team);
      const dirty = (team & evil) !== 0;
      if (p.leader === seat) w *= dirty ? 0.45 : 1.4;
      const vote = p.votes?.[seat - 1];
      // A round's fifth team is approved by anyone good: it tells nothing.
      if (vote === null || vote === undefined || p.attempt >= 5) continue;
      const on = (team & bit(seat)) !== 0;
      // Turning down a team with evil on it while standing on it: few but Merlin do.
      if (dirty) w *= vote ? (on ? 0.8 : 0.6) : on ? 2 : 1.35;
      else w *= vote ? (on ? 1.05 : 1.25) : 0.8;
    }
    odds.set(seat, w);
  }
  const sum = [...odds.values()].reduce((a, b) => a + b, 0) || 1;
  for (const [seat, w] of odds) odds.set(seat, w / sum);
  return odds;
}
