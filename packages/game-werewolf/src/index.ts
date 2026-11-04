import {fileURLToPath} from 'node:url';
import type {GameDef} from '@boardless/engine';
import {
  werewolfRules,
  type WerewolfAction,
  type WerewolfEvent,
  type WerewolfState,
} from './rules.js';
import {EXTRAS, RESERVED_ROLES, ROLES} from './roles.js';
import type {WerewolfSettings} from './settings.js';
import {werewolfUi} from './ui.js';
import type {WerewolfView} from './view.js';

/**
 * `@boardless/game-werewolf` — 狼人殺 (06): the bot as 主持人, the night in parallel, dawn, last words and the
 * hunter, speeches, the exile vote with one PK, the idiot, and the 屠邊/屠城 win checks (P4); the sheriff, the
 * self-destruct and the first advanced roles — 狼王, 白狼王, 騎士 — from the role registry (P5). The rules (a pure
 * decider over the engine's contract), the settings and house rules, and the screens in 繁體中文 and English. The bot
 * registers {@link werewolfGame} in every profile.
 */
export {werewolfRules, werewolfUi};
export {
  EXTRAS,
  GODS,
  isGod,
  isWolf,
  MAX_PLAYERS,
  MIN_PLAYERS,
  presetWolves,
  PRESETS,
  RESERVED_ROLES,
  ROLE_DEFS,
  ROLES,
  seatsWith,
  SPECIAL_WOLVES,
  TEAM_OF,
  winner,
  wolfSeats,
  type DeathCause,
  type EndReason,
  type GodId,
  type NightPower,
  type RoleDef,
  type RoleId,
  type SpecialWolfId,
  type Team,
  type Win,
} from './roles.js';
export {
  composition,
  DEFAULT_SETTINGS,
  godsOf,
  specialsOf,
  werewolfSettings,
  wolvesOf,
  type WerewolfSettings,
} from './settings.js';
export {roleName, rolesLine, teamName} from './copy.js';
export type {
  Choice,
  Death,
  DeathStep,
  Direction,
  Duel,
  Election,
  ElectionEnd,
  ElectionRecord,
  Kind,
  Lapse,
  Moment,
  Night,
  NightRecord,
  NightTask,
  Reveal,
  Shot,
  Speeches,
  Stage,
  Stance,
  Vote,
  WerewolfAction,
  WerewolfEvent,
  WerewolfState,
} from './rules.js';
export type {DeathView, TableRules, WerewolfView} from './view.js';

export const werewolfGame: GameDef<
  WerewolfState,
  WerewolfAction,
  WerewolfEvent,
  WerewolfSettings,
  WerewolfView
> = {
  module: werewolfRules,
  ui: werewolfUi,
  // packages/game-werewolf/assets, beside dist/: the placeholder role pictures and their manifest (in the image too).
  assets: fileURLToPath(new URL('../assets/', import.meta.url)),
  // The role pictures' folders under ART_DIR (20261012_role-images): art/werewolf/roles/<id>/, …/extras/<id>/.
  art: {roles: ROLES, reserved: RESERVED_ROLES, extras: EXTRAS},
};
