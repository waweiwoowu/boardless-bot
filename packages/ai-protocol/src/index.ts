/**
 * `@boardless/ai-protocol` — the contract between the bot and the AI service (0.2.0's 04 §5): the requests and the
 * answers as zod schemas, what an AI seat sees ({@link observe}), and the answer's JSON Schema. It imports zod and the
 * engine's types only, so both sides can depend on it. The test kit is `@boardless/ai-protocol/testkit`.
 */
export {answerSchema, type AnswerOptions} from './answer.js';
export {
  ActOption,
  ActPrompt,
  ActRequest,
  ActResponse,
  ActSeat,
  ErrorResponse,
  GameEnd,
  GameInfo,
  Health,
  MESSAGES,
  Move,
  MOVES_MAX,
  News,
  NOTE_MAX,
  PATHS,
  Profile,
  Profiles,
  PROTOCOL,
  Rendered,
  SAY_MAX,
  Talk,
  TEXT_MAX,
} from './contract.js';
export {
  actRequest,
  announced,
  observe,
  waits,
  type Observation,
  type RequestInput,
} from './observe.js';
export {jsonSchema} from './schema.js';
