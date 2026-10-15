/**
 * `@boardless/wordgen` — 誰是臥底's word pairs (07 §5): the static list (6a), the rules a pair must pass, its key, and
 * the choice of a pair against what a table and its players have seen. Pure: the bot keeps the pairs in SQLite
 * (`word_pairs`, schema v5) and hands the picker its candidates; the game gets the pair through the engine's content
 * hook. 6b adds the LLM source and the pool.
 */
export {CATEGORY_IDS, STATIC_PAIRS} from './pairs.js';
export {
  pickPair,
  pickWidening,
  type Avoid,
  type Draw,
  type PairChoice,
  type PickedBy,
} from './pick.js';
export {
  DIFFICULTIES,
  normalizeWord,
  pairKey,
  pairProblem,
  WORD_MAX,
  WORD_MIN,
  type Difficulty,
  type PairProblem,
  type WordPair,
} from './words.js';
