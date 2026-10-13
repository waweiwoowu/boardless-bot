import type {ArtName, Seat} from '@boardless/engine';

/**
 * 狼人殺's roles, its presets and its win checks (06 §1, §2, §5, §6): pure data and arithmetic. **The role registry**
 * ({@link ROLE_DEFS}, P5) says what each role is — its side, its night task, what it may do when it dies, by day —
 * so the rules ask the registry instead of naming roles: the core game (P4) has the werewolves, the villagers and five
 * gods; P5 adds the first advanced roles, 狼王, 白狼王 and 騎士.
 */

export type RoleId =
  | 'wolf'
  | 'wolfKing'
  | 'whiteWolf'
  | 'villager'
  | 'seer'
  | 'witch'
  | 'hunter'
  | 'guard'
  | 'idiot'
  | 'knight';

/** The 神職 (gods): one of each at most. */
export type GodId = 'seer' | 'witch' | 'hunter' | 'guard' | 'idiot' | 'knight';

/** The special werewolves (P5): one of each at most, each in place of a plain werewolf. */
export type SpecialWolfId = 'wolfKing' | 'whiteWolf';

/** 好人陣營 (the gods and the villagers) or 狼人陣營. */
export type Team = 'good' | 'wolves';

/**
 * How a player can leave the game. The night's causes stay secret until the end (06 §4); the day's are public:
 * `exile` (the vote), `shot` (the hunter's or the wolf king's), `boom` (a werewolf's self-destruct), `take` (whom the
 * white wolf king takes with him), `duel` (the knight's duel, whichever of the two dies), `left` (a seat that left the
 * table, taken out by the host: Q22 — no ability, no last words).
 */
export type DeathCause = 'wolves' | 'poison' | 'exile' | 'shot' | 'boom' | 'take' | 'duel' | 'left';

/** What a role's night pick does (06 §4); a role without one gets a decoy "suspect" pick in person. */
export type NightPower = 'kill' | 'guard' | 'check' | 'witch';

/** One role, as the rules see it (the words are in copy.ts). */
export interface RoleDef {
  team: Team;
  /** What the 屠邊 win check counts it as: a god, a villager, or a werewolf (every wolf-team role). */
  side: 'god' | 'villager' | 'wolf';
  /** Its night task: the pack kills together (every werewolf, the special ones too). */
  night: NightPower | null;
  /**
   * The deaths after which it may shoot one player, at its death step (06 §1): the hunter after any but the poison;
   * the wolf king only when exiled or killed by the wolves — never after a skill (the poison, a shot, a duel, the
   * white wolf king) nor his own self-destruct (the 黑狼王 rule).
   */
  shoots: readonly DeathCause[];
  /** May self-destruct by day (`/boom`); `take`: and take one player along (the white wolf king). */
  boom: 'plain' | 'take' | null;
  /** May duel one player once a game by day (`/duel <seat>`: the knight). */
  duel: boolean;
}

export const ROLE_DEFS: Readonly<Record<RoleId, RoleDef>> = {
  wolf: {team: 'wolves', side: 'wolf', night: 'kill', shoots: [], boom: 'plain', duel: false},
  wolfKing: {
    team: 'wolves',
    side: 'wolf',
    night: 'kill',
    shoots: ['wolves', 'exile'],
    boom: 'plain',
    duel: false,
  },
  whiteWolf: {team: 'wolves', side: 'wolf', night: 'kill', shoots: [], boom: 'take', duel: false},
  villager: {team: 'good', side: 'villager', night: null, shoots: [], boom: null, duel: false},
  seer: {team: 'good', side: 'god', night: 'check', shoots: [], boom: null, duel: false},
  witch: {team: 'good', side: 'god', night: 'witch', shoots: [], boom: null, duel: false},
  hunter: {
    team: 'good',
    side: 'god',
    night: null,
    shoots: ['wolves', 'exile', 'shot', 'take'],
    boom: null,
    duel: false,
  },
  guard: {team: 'good', side: 'god', night: 'guard', shoots: [], boom: null, duel: false},
  idiot: {team: 'good', side: 'god', night: null, shoots: [], boom: null, duel: false},
  knight: {team: 'good', side: 'god', night: null, shoots: [], boom: null, duel: true},
};

/** Every role, in the order lists show them: the gods, the villagers, then the wolves. */
export const ROLES: readonly RoleId[] = [
  'seer',
  'witch',
  'hunter',
  'guard',
  'idiot',
  'knight',
  'villager',
  'wolf',
  'wolfKing',
  'whiteWolf',
];

/**
 * Roles not built yet whose ids are fixed (20261012_role-images 06 §3: the friend's card page — the Chinese apps'
 * 擴充, then the 經典桌遊 of *The Werewolves of Miller's Hollow*): their pictures may wait in
 * `art/werewolf/roles/<id>/` until the role is built — under this id, moved into {@link ROLES} and {@link ROLE_DEFS}.
 */
export const RESERVED_ROLES: readonly ArtName[] = [
  {id: 'gravekeeper', zh: '守墓人', en: 'Gravekeeper'},
  {id: 'demonHunter', zh: '獵魔人', en: 'Demon Hunter'},
  {id: 'medium', zh: '通靈師', en: 'Medium'},
  {id: 'dreamer', zh: '攝夢人', en: 'Dreamer'},
  {id: 'magician', zh: '魔術師', en: 'Magician'},
  {id: 'silentElder', zh: '禁言長老', en: 'Silent Elder'},
  {id: 'wolfBeauty', zh: '狼美人', en: 'Wolf Beauty'},
  {id: 'hiddenWolf', zh: '隱狼', en: 'Hidden Wolf'},
  {id: 'evilKnight', zh: '惡靈騎士', en: 'Evil Spirit Knight'},
  {id: 'nightmare', zh: '夢魘', en: 'Nightmare'},
  {id: 'gargoyle', zh: '石像鬼', en: 'Gargoyle'},
  {id: 'mechanicalWolf', zh: '機械狼', en: 'Mechanical Wolf'},
  {id: 'bloodMoon', zh: '血月使徒', en: 'Blood Moon Apostle'},
  {id: 'raven', zh: '烏鴉', en: 'Raven'},
  {id: 'littleGirl', zh: '小女孩', en: 'Little Girl'},
  {id: 'elder', zh: '長老', en: 'Elder'},
  {id: 'scapegoat', zh: '替罪羊', en: 'Scapegoat'},
  {id: 'wildChild', zh: '野孩子', en: 'Wild Child'},
  {id: 'thief', zh: '盜賊', en: 'Thief'},
  {id: 'fox', zh: '狐狸', en: 'Fox'},
  {id: 'bear', zh: '熊', en: 'Bear Tamer'},
  {id: 'bigBadWolf', zh: '大野狼', en: 'Big Bad Wolf'},
  {id: 'cupid', zh: '丘比特', en: 'Cupid'},
  {id: 'piper', zh: '吹笛人', en: 'Pied Piper'},
  {id: 'sister', zh: '兩姐妹', en: 'Two Sisters'},
  {id: 'brother', zh: '三兄弟', en: 'Three Brothers'},
];

/** Pictures that aren't roles (06 §4), in `art/werewolf/extras/<id>/`: none is shown yet. */
export const EXTRAS: readonly ArtName[] = [
  {id: 'back', zh: '牌背', en: 'Card back'},
  {id: 'badge', zh: '警徽', en: "Sheriff's badge"},
];

export const GODS: readonly GodId[] = ['seer', 'witch', 'hunter', 'guard', 'idiot', 'knight'];

export const SPECIAL_WOLVES: readonly SpecialWolfId[] = ['wolfKing', 'whiteWolf'];

export const TEAM_OF: Readonly<Record<RoleId, Team>> = Object.fromEntries(
  Object.entries(ROLE_DEFS).map(([role, def]) => [role, def.team]),
) as Record<RoleId, Team>;

/** A werewolf of any kind: the pack, which kills together at night and wins together. */
export const isWolf = (role: RoleId | undefined): boolean =>
  role !== undefined && ROLE_DEFS[role].side === 'wolf';
export const isGod = (role: RoleId | undefined): role is GodId =>
  role !== undefined && ROLE_DEFS[role].side === 'god';

export const MIN_PLAYERS = 6;
export const MAX_PLAYERS = 12;

/** Whether the presets cover this many players (6–12). */
export const supported = (players: number): boolean =>
  Number.isInteger(players) && players >= MIN_PLAYERS && players <= MAX_PLAYERS;

/**
 * The presets (06 §2): the wolves and the gods per count, the rest villagers. 9 (預女獵) and 12 (預女獵白) are the
 * standard games; the others are reasonable starters that the per-preset win rates will tune (08 §4.5). The advanced
 * roles are dealt under 自訂.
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
    if (!living.some((r) => ROLE_DEFS[r].side === 'villager')) {
      return {winner: 'wolves', reason: 'villagers_dead'};
    }
    return null;
  }
  return living.some((r) => TEAM_OF[r] === 'good') ? null : {winner: 'wolves', reason: 'good_dead'};
}

/** Every seat holding `role` (index = seat − 1). */
export function seatsWith(roles: readonly RoleId[], role: RoleId): Seat[] {
  return roles.flatMap((r, i) => (r === role ? [i + 1] : []));
}

/** Every werewolf's seat, the special ones too: the pack. */
export function wolfSeats(roles: readonly RoleId[]): Seat[] {
  return roles.flatMap((r, i) => (isWolf(r) ? [i + 1] : []));
}
