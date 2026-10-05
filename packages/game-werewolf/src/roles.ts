import type {Seat} from '@boardless/engine';

/**
 * 狼人殺's roles, its presets and its win checks (06 §1, §2, §6): pure data and arithmetic. The core game (P4) has the
 * werewolves, the villagers and five gods; the sheriff and the advanced roles come with P5.
 */

export type RoleId = 'wolf' | 'villager' | 'seer' | 'witch' | 'hunter' | 'guard' | 'idiot';

/** The 神職 (gods): one of each at most. */
export type GodId = 'seer' | 'witch' | 'hunter' | 'guard' | 'idiot';

/** 好人陣營 (the gods and the villagers) or 狼人陣營. */
export type Team = 'good' | 'wolves';

/** Every role, in the order lists show them: the gods, the villagers, then the wolves. */
export const ROLES: readonly RoleId[] = [
  'seer',
  'witch',
  'hunter',
  'guard',
  'idiot',
  'villager',
  'wolf',
];

export const GODS: readonly GodId[] = ['seer', 'witch', 'hunter', 'guard', 'idiot'];

export const TEAM_OF: Readonly<Record<RoleId, Team>> = {
  wolf: 'wolves',
  villager: 'good',
  seer: 'good',
  witch: 'good',
  hunter: 'good',
  guard: 'good',
  idiot: 'good',
};

export const isWolf = (role: RoleId | undefined): boolean => role === 'wolf';
export const isGod = (role: RoleId | undefined): role is GodId =>
  role !== undefined && (GODS as readonly string[]).includes(role);

export const MIN_PLAYERS = 6;
export const MAX_PLAYERS = 12;

/** Whether the presets cover this many players (6–12). */
export const supported = (players: number): boolean =>
  Number.isInteger(players) && players >= MIN_PLAYERS && players <= MAX_PLAYERS;

/**
 * The presets (06 §2): the wolves and the gods per count, the rest villagers. 9 (預女獵) and 12 (預女獵白) are the
 * standard games; the others are reasonable starters that the per-preset win rates will tune (08 §4.5).
 */
export const PRESETS: Readonly<Record<number, {wolves: number; gods: readonly GodId[]}>> = {
  6: {wolves: 2, gods: ['seer', 'witch']},
  7: {wolves: 2, gods: ['seer', 'witch', 'hunter']},
  8: {wolves: 2, gods: ['seer', 'witch', 'hunter']},
  9: {wolves: 3, gods: ['seer', 'witch', 'hunter']},
  10: {wolves: 3, gods: ['seer', 'witch', 'hunter', 'guard']},
  11: {wolves: 3, gods: ['seer', 'witch', 'hunter', 'idiot']},
  12: {wolves: 4, gods: ['seer', 'witch', 'hunter', 'idiot']},
};

/** How many wolves the preset deals at this count (the nearest preset outside 6–12). */
export function presetWolves(players: number): number {
  const count = Math.min(MAX_PLAYERS, Math.max(MIN_PLAYERS, players));
  return PRESETS[count]!.wolves;
}

/** 屠邊 (the wolves win when every god or every villager is dead) or 屠城 (only when every good player is). */
export type Win = 'sides' | 'all';

/** Why a game ended (06 §6). */
export type EndReason = 'wolves_dead' | 'gods_dead' | 'villagers_dead' | 'good_dead';

/**
 * The win check (06 §6), run after every single death in action order: no wolf alive and good wins; under 屠邊 no god
 * or no villager alive and the wolves win; under 屠城 no good player alive. Null while the game goes on.
 */
export function winner(
  roles: readonly RoleId[],
  alive: readonly boolean[],
  win: Win,
): {winner: Team; reason: EndReason} | null {
  const living = roles.filter((_, i) => alive[i]);
  if (!living.some((r) => isWolf(r))) return {winner: 'good', reason: 'wolves_dead'};
  if (win === 'sides') {
    if (!living.some((r) => isGod(r))) return {winner: 'wolves', reason: 'gods_dead'};
    if (!living.includes('villager')) return {winner: 'wolves', reason: 'villagers_dead'};
    return null;
  }
  return living.some((r) => TEAM_OF[r] === 'good') ? null : {winner: 'wolves', reason: 'good_dead'};
}

/** Every seat holding `role` (index = seat − 1). */
export function seatsWith(roles: readonly RoleId[], role: RoleId): Seat[] {
  return roles.flatMap((r, i) => (r === role ? [i + 1] : []));
}
