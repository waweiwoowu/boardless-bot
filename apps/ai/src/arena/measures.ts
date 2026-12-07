import {TEAM_OF, type SpyView} from '@boardless/game-spy';
import type {GameRecord} from './run.js';

/**
 * A game's own numbers in the arena's report (0.2.0's 04 §12), read from each game's record — its omniscient view at
 * the end, every role told — per seat and per game. 誰是臥底's first (N8); Avalon's and Werewolf's come with their
 * players.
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

/** Each game's own numbers, by its id. */
export const MEASURES: Readonly<Record<string, (record: GameRecord) => GameMeasures>> = {
  spy: spyMeasures,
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
