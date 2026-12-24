import {failsNeeded, isEvil, type AvalonView} from '@boardless/game-avalon';
import {TEAM_OF, type SpyView} from '@boardless/game-spy';
import {isWolf, ROLE_DEFS, type WerewolfView} from '@boardless/game-werewolf';
import type {GameRecord} from './run.js';

/**
 * A game's own numbers in the arena's report (0.2.0's 04 §12), read from each game's record — its omniscient view at
 * the end, every role told — per seat and per game. 誰是臥底's first (N8), then 狼人殺's and 阿瓦隆's.
 */

/** A count out of a whole: `n` of `of` (a rate), or a sum over `of` games (a mean, `mean: true`). */
export interface Measure {
  n: number;
  of: number;
  mean?: true;
}

export interface GameMeasures {
  /** The game's own: the same keys in every game of a kind. */
  game: Record<string, Measure>;
  /** Seat 1 first. */
  seats: Array<Record<string, Measure>>;
}

const rate = (n: number, of: number): Measure => ({n, of});

/**
 * 誰是臥底: how well a seat's votes find the other side — a civilian's on the spies' side, a spy's (or the 白板's) on
 * a civilian — and how often it abstained; per game, how many rounds it lasted, whether the first seat voted out was a
 * spy's, and the 白板's guesses.
 */
export function spyMeasures(record: GameRecord): GameMeasures {
  const view = record.final as SpyView;
  const roles = view.roles ?? [];
  const team = (seat: number) => {
    const role = roles[seat - 1];
    return role === undefined ? undefined : TEAM_OF[role];
  };
  const seats = record.seats.map(() => ({
    'civilian votes on the spies': rate(0, 0),
    'spy votes on a civilian': rate(0, 0),
    abstained: rate(0, 0),
  }));
  for (const r of view.reveals) {
    for (const voter of r.voters) {
      const choice = r.ballots[voter - 1];
      const m = seats[voter - 1];
      if (choice === null || choice === undefined || !m) continue;
      m.abstained.of += 1;
      if (choice === 0) {
        m.abstained.n += 1;
        continue;
      }
      const mine = team(voter);
      const theirs = team(choice);
      const key = mine === 'civilians' ? 'civilian votes on the spies' : 'spy votes on a civilian';
      m[key].of += 1;
      if ((mine === 'civilians') === (theirs === 'spies')) m[key].n += 1;
    }
  }
  const firstOut = view.reveals.find((r) => r.out !== null)?.out ?? null;
  return {
    game: {
      rounds: {n: view.round, of: 1, mean: true},
      'first voted out was a spy': rate(
        firstOut !== null && team(firstOut) === 'spies' ? 1 : 0,
        firstOut === null ? 0 : 1,
      ),
      'the blank guessed right': rate(view.guess?.right ? 1 : 0, view.guess ? 1 : 0),
    },
    seats,
  };
}

/**
 * 狼人殺 (N8): how well a seat's exile votes find the other side — a good seat's on a werewolf, a wolf's on a good
 * player — and how often it abstained; how often a wolf was exiled (the wolf's own measure: it lasts by passing as
 * good); the seer's checks that found a werewolf; a good shooter's shots on one; the witch's poisons on one; a god's
 * death, by night or exiled (the second round: the 屠邊 the good side loses by). Per game: the days it lasted, whether
 * the first seat exiled was a werewolf, whether the sheriff elected was good, and whether the seer was killed by night,
 * and which night.
 */
export function werewolfMeasures(record: GameRecord): GameMeasures {
  const view = record.final as WerewolfView;
  const roles = view.roles ?? [];
  const wolf = (seat: number): boolean => isWolf(roles[seat - 1]);
  const seats = record.seats.map(() => ({
    'good votes on a wolf': rate(0, 0),
    'wolf votes on a good player': rate(0, 0),
    abstained: rate(0, 0),
  })) as Array<Record<string, Measure>>;
  for (const r of view.reveals) {
    if (r.kind !== 'day' && r.kind !== 'pk') continue;
    for (const voter of r.voters) {
      const choice = r.ballots[voter - 1];
      const m = seats[voter - 1];
      if (choice === null || choice === undefined || !m) continue;
      m.abstained!.of += 1;
      if (choice === 0) {
        m.abstained!.n += 1;
        continue;
      }
      const key = wolf(voter) ? 'wolf votes on a good player' : 'good votes on a wolf';
      m[key]!.of += 1;
      if (wolf(voter) !== wolf(choice)) m[key]!.n += 1;
    }
  }
  const deathOf = (seat: number) => view.deaths.find((d) => d.seat === seat);
  const byNight = (seat: number): boolean => {
    const d = deathOf(seat);
    return d !== undefined && (d.cause === 'wolves' || d.cause === 'poison');
  };
  roles.forEach((role, i) => {
    const m = seats[i];
    if (!m || role === undefined) return;
    if (isWolf(role)) {
      m['a wolf exiled'] = rate(deathOf(i + 1)?.cause === 'exile' ? 1 : 0, 1);
    } else if (ROLE_DEFS[role].side === 'god') {
      m['a god killed by night'] = rate(byNight(i + 1) ? 1 : 0, 1);
      m['a god exiled'] = rate(deathOf(i + 1)?.cause === 'exile' ? 1 : 0, 1);
    }
  });
  const witch = roles.indexOf('witch') + 1;
  for (const n of view.nights ?? []) {
    const poisoned = n.poison > 0 ? seats[witch - 1] : undefined;
    if (poisoned) {
      const hit = (poisoned['witch poisons on a wolf'] ??= rate(0, 0));
      hit.of += 1;
      if (wolf(n.poison)) hit.n += 1;
    }
    const m = n.check ? seats[n.check.seer - 1] : undefined;
    if (!n.check || !m) continue;
    const found = (m['seer checks on a wolf'] ??= rate(0, 0));
    found.of += 1;
    if (wolf(n.check.target)) found.n += 1;
  }
  const seer = roles.indexOf('seer') + 1;
  const seerDeath = seer > 0 && byNight(seer) ? deathOf(seer) : undefined;
  for (const shot of view.shots) {
    const m = seats[shot.seat - 1];
    if (!m || wolf(shot.seat)) continue;
    const hit = (m['good shots on a wolf'] ??= rate(0, 0));
    hit.of += 1;
    if (wolf(shot.target)) hit.n += 1;
  }
  const firstExiled = view.reveals.find((r) => r.exiled !== null)?.exiled ?? null;
  const sheriff = view.elections.find((e) => e.sheriff !== null)?.sheriff ?? null;
  return {
    game: {
      days: {n: view.day, of: 1, mean: true},
      'first exiled was a wolf': rate(
        firstExiled !== null && wolf(firstExiled) ? 1 : 0,
        firstExiled === null ? 0 : 1,
      ),
      'the sheriff was good': rate(
        sheriff !== null && !wolf(sheriff) ? 1 : 0,
        sheriff === null ? 0 : 1,
      ),
      'the seer killed by night': rate(seerDeath ? 1 : 0, seer > 0 ? 1 : 0),
      'the night the seer died': {n: seerDeath?.night ?? 0, of: seerDeath ? 1 : 0, mean: true},
    },
    seats,
  };
}

/**
 * 阿瓦隆 (N8): how often a good seat's vote was right — for a team that couldn't fail, against one that could — and an
 * evil one's for its side; how often a good leader's team couldn't fail; whether the Assassin found Merlin, counted
 * for both seats. A team can fail with as many evil players on it as the quest needs Fails. A quest's fifth proposal
 * isn't counted among the votes: good approves whatever it is, or evil wins. Per game: the quests good won, the
 * teams sent that could fail, and the proposals.
 */
export function avalonMeasures(record: GameRecord): GameMeasures {
  const view = record.final as AvalonView;
  const roles = view.roles ?? [];
  const evil = (seat: number): boolean => {
    const role = roles[seat - 1];
    return role !== undefined && isEvil(role);
  };
  const canFail = (team: readonly number[], round: number): boolean =>
    team.filter(evil).length >= failsNeeded(view.players, round);
  const seats = record.seats.map(() => ({})) as Array<Record<string, Measure>>;
  const add = (seat: number, key: string, hit: boolean): void => {
    const m = seats[seat - 1];
    if (!m) return;
    const sum = (m[key] ??= rate(0, 0));
    sum.of += 1;
    if (hit) sum.n += 1;
  };
  for (const p of view.proposals) {
    const bad = canFail(p.team, p.round);
    if (!evil(p.leader)) add(p.leader, 'good leaders’ teams that couldn’t fail', !bad);
    if (p.attempt >= 5) continue;
    (p.votes ?? []).forEach((vote, i) => {
      if (vote === null) return;
      if (evil(i + 1)) add(i + 1, 'evil votes for its side', vote === bad);
      else add(i + 1, 'good votes that were right', vote !== bad);
    });
  }
  const call = view.assassination;
  if (call) {
    add(roles.indexOf('merlin') + 1, 'Merlin found by the Assassin', call.hit);
    add(call.assassin, 'the Assassin’s hits on Merlin', call.hit);
  }
  return {
    game: {
      'quests won by good': rate(view.quests.filter((q) => q.success).length, view.quests.length),
      'teams sent that could fail': rate(
        view.quests.filter((q) => canFail(q.team, q.round)).length,
        view.quests.length,
      ),
      proposals: {n: view.proposals.length, of: 1, mean: true},
      'the Assassin’s hits on Merlin': rate(call?.hit ? 1 : 0, call ? 1 : 0),
    },
    seats,
  };
}

/** Each game's own numbers, by its id. */
export const MEASURES: Readonly<Record<string, (record: GameRecord) => GameMeasures>> = {
  spy: spyMeasures,
  avalon: avalonMeasures,
  werewolf: werewolfMeasures,
};

/** Adds one measure's counts into another's. */
export function addMeasures(
  into: Record<string, Measure>,
  from: Readonly<Record<string, Measure>>,
): void {
  for (const [key, m] of Object.entries(from)) {
    const sum = (into[key] ??= {n: 0, of: 0, ...(m.mean ? {mean: true as const} : {})});
    sum.n += m.n;
    sum.of += m.of;
  }
}
