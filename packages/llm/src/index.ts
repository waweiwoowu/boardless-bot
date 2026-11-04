/**
 * `@boardless/llm` — the LLM plumbing every process shares (0.2.0's 05 §6, F13): `FailoverLlm` (a primary and a
 * fallback, the reference's, ported), the OpenAI SDK's clients for an OpenAI-compatible server, the boot's model check,
 * and `isLocalHost` (Q50, Q69: the LLMs are local only). 誰是臥底's word generator (`@boardless/wordgen`) and the bot
 * use it today; the AI service (`apps/ai`) and its providers (Q81: `openai`, `command`, `mock`) arrive in N7.
 */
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
} from './failover.js';
export {isLocalHost} from './local.js';
export {openAiEndpoint, openAiModels, type OpenAiServer} from './openai.js';
