/**
 * `@boardless/llm` — the LLM plumbing every process shares (0.2.0's 05 §6, F13): `FailoverLlm` (a primary and a
 * fallback, the reference's, ported), the OpenAI SDK's clients for an OpenAI-compatible server, the boot's model check,
 * `isLocalHost` (Q50, Q69: the LLMs are local only), and since N7 the providers a config names (Q81 as Q83 narrows it:
 * `openai` and `mock`), with `think` per call and `usage` per completion. 誰是臥底's word generator
 * (`@boardless/wordgen`), the bot and the AI service (`apps/ai`) use it.
 */
export {
  FailoverLlm,
  isAborted,
  modelNameWarnings,
  type ChatMessage,
  type CompletionUsage,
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
export {MOCK_MODEL, MockLlm, type MockLlmOptions, type MockScript} from './mock.js';
export {openAiEndpoint, openAiModels, type OpenAiServer} from './openai.js';
export {
  PROVIDERS,
  buildLlm,
  llmConfig,
  llmLine,
  type AppEnv,
  type BuildLlmOptions,
  type LlmConfig,
  type LlmProvider,
  type ProviderName,
} from './provider.js';
export {addUsage, usageOf, type Usage} from './usage.js';
