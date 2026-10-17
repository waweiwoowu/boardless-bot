/**
 * `@boardless/wordgen` — 誰是臥底's word pairs (07 §5): the static list (6a), the rules a pair must pass, its key, and
 * the choice of a pair against what a table and its players have seen; and (6b) the local LLMs that write more — the
 * reference's `FailoverLlm`, ported. The bot keeps the pairs in SQLite (`word_pairs`) and builds the LLMs' clients;
 * the game gets the pair through the engine's content hook.
 */
export {
  AnswerError,
  CATEGORY_PROMPTS,
  EXAMPLES_MAX,
  generatePairs,
  PAIRS_FORMAT,
  pairsRequest,
  parsePairs,
  parseReview,
  PROMPT_VERSION,
  REVIEW_FORMAT,
  reviewRequest,
  screenPairs,
  USED_MAX,
  type Generated,
  type Known,
  type PairAsk,
  type RawPair,
  type Screened,
  type ScreenReason,
} from './generate.js';
export {
  FailoverLlm,
  isAborted,
  modelNameWarnings,
  type ChatMessage,
  type EndpointHealth,
  type FailoverLlmOptions,
  type JsonSchemaFormat,
  type Llm,
  type LlmCallOptions,
  type LlmClient,
  type LlmCompletion,
  type LlmEndpoint,
  type LlmRequest,
  type ModelCheckTarget,
} from './llm.js';
export {CATEGORY_IDS, STATIC_PAIRS} from './pairs.js';
export {
  BATCH_MAX,
  BATCH_MIN,
  cellKey,
  lowWater,
  nextRefill,
  type Cell,
  type CellStock,
  type RefillPlan,
} from './pool.js';
export {
  pickPair,
  pickWidening,
  type Avoid,
  type Draw,
  type PairChoice,
  type PickedBy,
} from './pick.js';
export {TAIWAN_WORDS, toTaiwan} from './taiwan.js';
export {
  BLOCKED_PARTS,
  BLOCKED_WORDS,
  blockedWord,
  DIFFICULTIES,
  foldVariants,
  normalizeWord,
  pairKey,
  pairProblem,
  VARIANTS,
  WORD_MAX,
  WORD_MIN,
  type Difficulty,
  type PairProblem,
  type WordPair,
} from './words.js';
