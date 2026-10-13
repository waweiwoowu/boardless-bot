import type {ArtName, Seat} from '@boardless/engine';

/**
 * Avalon's roles and its two official tables (05 §2–§3): the good/evil split and the team size of each quest, per
 * player count. Everything here is pure data and arithmetic.
 */

export type RoleId =
  'merlin' | 'percival' | 'servant' | 'assassin' | 'morgana' | 'mordred' | 'oberon' | 'minion';

/** 正義方 (Arthur's loyal servants) or 邪惡方 (Mordred's minions). */
export type Team = 'good' | 'evil';

/** Every role, good first, in the order lists show them. */
export const ROLES: readonly RoleId[] = [
  'merlin',
  'percival',
  'servant',
  'assassin',
  'morgana',
  'mordred',
  'oberon',
  'minion',
];

/**
 * Roles not built yet whose ids are fixed (20261012_role-images 06 §3: the friend's card page, 阿瓦隆擴充): their
 * pictures may wait in `art/avalon/roles/<id>/` until the role is built — under this id, moved into {@link ROLES}.
 */
export const RESERVED_ROLES: readonly ArtName[] = [
  {id: 'goodLancelot', zh: '善良蘭斯洛特', en: 'Good Lancelot'},
  {id: 'evilLancelot', zh: '邪惡蘭斯洛特', en: 'Evil Lancelot'},
];

/** Pictures that aren't roles (06 §4), in `art/avalon/extras/<id>/`: none is shown yet. */
export const EXTRAS: readonly ArtName[] = [
  {id: 'back', zh: '牌背', en: 'Card back'},
  {id: 'lady', zh: '湖中女神', en: 'Lady of the Lake'},
  {id: 'excalibur', zh: '王者之劍', en: 'Excalibur'},
];

export const TEAM_OF: Readonly<Record<RoleId, Team>> = {
  merlin: 'good',
  percival: 'good',
  servant: 'good',
  assassin: 'evil',
  morgana: 'evil',
  mordred: 'evil',
  oberon: 'evil',
  minion: 'evil',
};

export const isEvil = (role: RoleId): boolean => TEAM_OF[role] === 'evil';

export const MIN_PLAYERS = 5;
export const MAX_PLAYERS = 10;

/** Whether the official tables cover this many players (5–10). */
export const supported = (players: number): boolean =>
  Number.isInteger(players) && players >= MIN_PLAYERS && players <= MAX_PLAYERS;

/** 邪惡方 per player count (05 §2); the rest are 正義方. */
const EVIL: Readonly<Record<number, number>> = {5: 2, 6: 2, 7: 3, 8: 3, 9: 3, 10: 4};

/** Team size of quests 1–5 per player count (05 §2). */
const SIZES: Readonly<Record<number, readonly number[]>> = {
  5: [2, 3, 2, 3, 3],
  6: [2, 3, 4, 3, 4],
  7: [2, 3, 3, 4, 4],
  8: [3, 4, 4, 5, 5],
  9: [3, 4, 4, 5, 5],
  10: [3, 4, 4, 5, 5],
};

export function evilCount(players: number): number {
  return EVIL[players] ?? 0;
}

export function goodCount(players: number): number {
  return supported(players) ? players - evilCount(players) : 0;
}

/** The five team sizes for this many players; empty outside 5–10. */
export function teamSizes(players: number): readonly number[] {
  return SIZES[players] ?? [];
}

/** How many players go on quest `round` (1–5). */
export function teamSize(players: number, round: number): number {
  return teamSizes(players)[round - 1] ?? 0;
}

/** The quest that needs two Fail cards to fail: quest 4 with 7 or more players (05 §1), else none. */
export function twoFailQuest(players: number): number | null {
  return players >= 7 ? 4 : null;
}

/** How many Fail cards make quest `round` fail. */
export function failsNeeded(players: number, round: number): number {
  return twoFailQuest(players) === round ? 2 : 1;
}

/** The seat that leads after `leader`: leadership passes clockwise, and seats are numbered clockwise (04 §5). */
export function nextLeader(leader: Seat, players: number): Seat {
  return (leader % players) + 1;
}

/** What one role sees at the start (05 §3), as seat numbers; null where the role sees nothing of that kind. */
export interface Knowledge {
  /**
   * Merlin: every evil player except Mordred (Oberon included). An evil role other than Oberon: the fellow evil
   * players except Oberon.
   */
  evil: Seat[] | null;
  /** Percival: Merlin and Morgana, without telling which is which (only Merlin when Morgana isn't in play). */
  merlinCandidates: Seat[] | null;
}

/** What the role at `seat` knows, from the dealt roles (index = seat − 1). */
export function knowledgeOf(roles: readonly RoleId[], seat: Seat): Knowledge {
  const role = roles[seat - 1];
  const seatsWhere = (test: (r: RoleId) => boolean): Seat[] =>
    roles.flatMap((r, i) => (i + 1 !== seat && test(r) ? [i + 1] : []));
  switch (role) {
    case 'merlin':
      return {evil: seatsWhere((r) => isEvil(r) && r !== 'mordred'), merlinCandidates: null};
    case 'percival':
      return {evil: null, merlinCandidates: seatsWhere((r) => r === 'merlin' || r === 'morgana')};
    case 'assassin':
    case 'morgana':
    case 'mordred':
    case 'minion':
      return {evil: seatsWhere((r) => isEvil(r) && r !== 'oberon'), merlinCandidates: null};
    default:
      return {evil: null, merlinCandidates: null};
  }
}

/** Every evil seat, Oberon included: what the evil team shares when the assassination starts (05 §8). */
export function evilSeats(roles: readonly RoleId[]): Seat[] {
  return roles.flatMap((r, i) => (isEvil(r) ? [i + 1] : []));
}
