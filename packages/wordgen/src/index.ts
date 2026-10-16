/**
 * `@boardless/wordgen` — 誰是臥底's word pairs (07 §5): the static list (6a), the rules a pair must pass, its key, and
 * the choice of a pair against what a table and its players have seen; and (6b) the local LLMs that write more — the
 * reference's `FailoverLlm`, ported. The bot keeps the pairs in SQLite (`word_pairs`) and builds the LLMs' clients;
 * the game gets the pair through the engine's content hook.
 */
export {
  FailoverLlm,
  isAborted,
  modelNameWarnings,
  type ChatMessage,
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
