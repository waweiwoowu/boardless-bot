import type {Seat} from '@boardless/engine';

/**
 * 誰是臥底's roles (07 §1): most players are **平民** with the civilians' word, a few are **臥底** with a word close to
 * it, and an optional **白板** has none. Nobody is told which they are — only the 白板 knows it has no word.
 */
export const ROLES = ['civilian', 'spy', 'blank'] as const;
export type RoleId = (typeof ROLES)[number];

/** The two sides (07 §1): the civilians, and the spies with the 白板, who wins with them by surviving. */
export type Team = 'civilians' | 'spies';

export const TEAM_OF: Readonly<Record<RoleId, Team>> = {
  civilian: 'civilians',
  spy: 'spies',
  blank: 'spies',
};

/** 07 §1: four at least (one wrong elimination leaves three), twelve at most at first. */
export const MIN_PLAYERS = 4;
export const MAX_PLAYERS = 12;

/** How many 臥底 a table of this size plays with (07 §2): one at 4–6, two at 7–10, three at 11–12. */
export function spiesFor(players: number): number {
  return players <= 6 ? 1 : players <= 10 ? 2 : 3;
}

/**
 * How a game ends (07 §1): every spy and the 白板 out (the civilians win); three players left with one of them
 * still in, or — the other end condition — as many of them as civilians (the spies' side wins); or the 白板, voted
 * out, guessed the civilians' word (the spies' side wins: the 白板 is on it).
 */
export type EndReason = 'spies_out' | 'three_left' | 'parity' | 'blank_guessed';

/** The seats holding a role. */
export function seatsWith(roles: readonly RoleId[], role: RoleId): Seat[] {
  return roles.flatMap((r, i) => (r === role ? [i + 1] : []));
}

/**
 * The winner now, checked after every elimination (07 §1): none of the spies' side left and the civilians win; else,
 * with the end condition reached — three or fewer players left (`three`), or the spies' side as many as the civilians
 * (`parity`) — the spies' side wins.
 */
export function winner(
  roles: readonly RoleId[],
  alive: readonly boolean[],
  endAt: 'three' | 'parity',
): {winner: Team; reason: EndReason} | null {
  const living = roles.filter((_, i) => alive[i]);
  const spies = living.filter((r) => TEAM_OF[r] === 'spies').length;
  const civilians = living.length - spies;
  if (spies === 0) return {winner: 'civilians', reason: 'spies_out'};
  if (endAt === 'three' && living.length <= 3) return {winner: 'spies', reason: 'three_left'};
  if (endAt === 'parity' && spies >= civilians) return {winner: 'spies', reason: 'parity'};
  return null;
}
