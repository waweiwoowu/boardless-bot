import {fileURLToPath} from 'node:url';
import type {GameDef} from '@boardless/engine';
import {
  werewolfRules,
  type WerewolfAction,
  type WerewolfEvent,
  type WerewolfState,
  type WerewolfView,
} from './rules.js';
import type {WerewolfSettings} from './settings.js';
import {werewolfUi} from './ui.js';

/**
 * `@boardless/game-werewolf` — 狼人殺 (06), the core game (P4): the bot as 主持人, the night in parallel, dawn, last
 * words and the hunter, speeches, the exile vote with one PK, the idiot, and the 屠邊/屠城 win checks — the rules (a
 * pure decider over the engine's contract), the settings and house rules, and the screens in 繁體中文 and English.
 * The bot registers {@link werewolfGame} in every profile.
 */
export {werewolfRules, werewolfUi};
export {
  GODS,
  isGod,
  isWolf,
  MAX_PLAYERS,
  MIN_PLAYERS,
  presetWolves,
  PRESETS,
  ROLES,
  seatsWith,
  TEAM_OF,
  winner,
  type EndReason,
  type GodId,
  type RoleId,
  type Team,
  type Win,
} from './roles.js';
export {
  composition,
  DEFAULT_SETTINGS,
  godsOf,
  werewolfSettings,
  wolvesOf,
  type WerewolfSettings,
} from './settings.js';
export {roleName, rolesLine, teamName} from './copy.js';
export type {
  Choice,
  Death,
  DeathCause,
  DeathStep,
  DeathView,
  Kind,
  Lapse,
  Night,
  NightRecord,
  NightTask,
  Reveal,
  Shot,
  Speeches,
  Stage,
  TableRules,
  Vote,
  WerewolfAction,
  WerewolfEvent,
  WerewolfState,
  WerewolfView,
} from './rules.js';

export const werewolfGame: GameDef<
  WerewolfState,
  WerewolfAction,
  WerewolfEvent,
  WerewolfSettings,
  WerewolfView
> = {
  module: werewolfRules,
  ui: werewolfUi,
  // packages/game-werewolf/assets, beside dist/: the role pictures and their manifest (copied into the image too).
  assets: fileURLToPath(new URL('../assets/', import.meta.url)),
};
