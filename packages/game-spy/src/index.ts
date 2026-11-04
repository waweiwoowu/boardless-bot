import type {GameDef} from '@boardless/engine';
import {spyRules, type SpyAction, type SpyEvent, type SpyState} from './rules.js';
import type {SpySettings} from './settings.js';
import {spyUi} from './ui.js';
import type {SpyView} from './view.js';

/**
 * `@boardless/game-spy` — 誰是臥底 (07): words dealt — the civilians', the spies', none for the 白板 — nobody told their
 * side; descriptions round the table through the engine's speech turns (spoken in person, typed and stored online);
 * the vote, pick then ✅, with one PK; a side told on the way out; the 白板's guess; the win checks. The word pair
 * comes in through the engine's content hook (`wordPair`), drawn by the bot. The rules (a pure decider), the settings
 * and house rules, and the screens in 繁體中文 and English. The bot registers {@link spyGame} in every profile.
 */
export {spyRules, spyUi};
export {
  MAX_PLAYERS,
  MIN_PLAYERS,
  ROLES,
  seatsWith,
  spiesFor,
  TEAM_OF,
  winner,
  type EndReason,
  type RoleId,
  type Team,
} from './roles.js';
export {
  CATEGORIES,
  composition,
  DEFAULT_SETTINGS,
  DIFFICULTIES,
  spiesOf,
  spySettings,
  type CategoryId,
  type Difficulty,
  type SpySettings,
} from './settings.js';
export {categoryName, compositionLine, difficultyName, roleName, teamName} from './copy.js';
export {mentions, normalize, sameWord} from './words.js';
export {DESCRIBE_MAX} from './rules.js';
export type {
  Choice,
  Description,
  Guess,
  Kind,
  Lapse,
  Out,
  PairTags,
  Reveal,
  Speeches,
  SpyAction,
  SpyEvent,
  SpyState,
  Stage,
  Vote,
} from './rules.js';
export type {OutView, SpyView, TableRules} from './view.js';

/**
 * The game as the bot registers it. No `assets` and no `art`: 誰是臥底 has no role pictures — a picture of 平民 or 臥底
 * would tell a player the side the game keeps from them (07 §1).
 */
export const spyGame: GameDef<SpyState, SpyAction, SpyEvent, SpySettings, SpyView> = {
  module: spyRules,
  ui: spyUi,
};
