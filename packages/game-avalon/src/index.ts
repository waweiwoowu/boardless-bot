import {fileURLToPath} from 'node:url';
import type {GameDef} from '@boardless/engine';
import {
  avalonRules,
  type AvalonAction,
  type AvalonEvent,
  type AvalonState,
  type AvalonView,
} from './rules.js';
import type {AvalonSettings} from './settings.js';
import {avalonUi} from './ui.js';

/**
 * `@boardless/game-avalon` — 阿瓦隆 (05): the rules (a pure decider over the engine's contract), the settings, and
 * the screens in 繁體中文 and English. The bot registers {@link avalonGame} in every profile.
 */
export {avalonRules, avalonUi};
export {
  evilCount,
  evilSeats,
  failsNeeded,
  goodCount,
  isEvil,
  knowledgeOf,
  MAX_PLAYERS,
  MIN_PLAYERS,
  nextLeader,
  ROLES,
  TEAM_OF,
  teamSize,
  teamSizes,
  twoFailQuest,
  type Knowledge,
  type RoleId,
  type Team,
} from './roles.js';
export {avalonSettings, composition, DEFAULT_SETTINGS, type AvalonSettings} from './settings.js';
export {roleName, rolesLine, scriptText, shortRoleName, teamName} from './copy.js';
export {rightOf} from './rules.js';
export type {
  Assassination,
  AvalonAction,
  AvalonEvent,
  AvalonState,
  AvalonView,
  Card,
  EndReason,
  Lady,
  LadyFinding,
  LadyUse,
  LadyView,
  Proposal,
  QuestResult,
  Stage,
  Withdrawal,
} from './rules.js';

export const avalonGame: GameDef<
  AvalonState,
  AvalonAction,
  AvalonEvent,
  AvalonSettings,
  AvalonView
> = {
  module: avalonRules,
  ui: avalonUi,
  // packages/game-avalon/assets, beside dist/: the role pictures and their manifest (copied into the image too).
  assets: fileURLToPath(new URL('../assets/', import.meta.url)),
};
