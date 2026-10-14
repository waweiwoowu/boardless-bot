/**
 * `@boardless/game-spy` — 誰是臥底 (07): words dealt — the civilians', the spies', none for the 白板 — nobody told their
 * side; descriptions round the table through the engine's speech turns (spoken in person, typed and stored online);
 * the vote, pick then ✅, with one PK; a side told on the way out; the 白板's guess; the win checks. The word pair
 * comes in through the engine's content hook (`wordPair`), drawn by the bot. The rules (a pure decider), the settings
 * and house rules, and the screens in 繁體中文 and English.
 */
export {spyRules};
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
export {mentions, normalize, sameWord} from './words.js';
export type {
  Choice,
  Description,
  Guess,
  Kind,
  Lapse,
  Out,
  OutView,
  PairTags,
  Reveal,
  Speeches,
  SpyAction,
  SpyEvent,
  SpyState,
  SpyView,
  Stage,
  TableRules,
  Vote,
} from './rules.js';
import {spyRules} from './rules.js';
