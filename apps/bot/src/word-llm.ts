import {
  FailoverLlm,
  modelNameWarnings,
  type LlmClient,
  type LlmEndpoint,
  type ModelCheckTarget,
} from '@boardless/wordgen';
import OpenAI from 'openai';
import type {BotConfig, WordLlmEndpoint} from './config.js';
import type {Log} from './log.js';

type CompletionParams = OpenAI.Chat.Completions.ChatCompletionCreateParamsNonStreaming;

/**
 * 誰是臥底's word generator's LLMs (6b, Q50: local only, a primary and a fallback): the OpenAI SDK pointed at each
 * server, as wordgen's minimal client, behind the reference's `FailoverLlm`. Built by `index.ts` only — the console and
 * the tests never reach an LLM: `buildCore` gets this, or nothing.
 */

/** The SDK as wordgen's client: the request is wordgen's subset of the SDK's, plus the server's extra body fields. */
function clientOf(openai: OpenAI): LlmClient {
  return {
    chat: {
      completions: {
        create: (params, options) =>
          openai.chat.completions.create(params as unknown as CompletionParams, options),
      },
    },
    models: {list: () => openai.models.list()},
  };
}

function endpointOf(e: WordLlmEndpoint, timeoutMs: number): LlmEndpoint {
  return {
    // No retries of its own: a failed primary goes to the fallback at once, and the pool tries again later.
    client: clientOf(
      new OpenAI({baseURL: e.baseUrl, apiKey: e.apiKey, timeout: timeoutMs, maxRetries: 0}),
    ),
    model: e.model,
    // Qwen3 answers nothing unless thinking is disabled (01 L18).
    ...(e.disableThinking ? {extraBody: {chat_template_kwargs: {enable_thinking: false}}} : {}),
  };
}

/** The word generator's LLM, from the config; undefined without `WORDGEN_LLM_BASE_URL` (the static list only). */
export function wordLlmFrom(
  config: Pick<
    BotConfig,
    'wordgenLlm' | 'wordgenLlmFallback' | 'wordgenLlmTimeoutMs' | 'wordgenLlmFallbackCooldownMs'
  >,
  log: Log,
): FailoverLlm | undefined {
  const {wordgenLlm: primary, wordgenLlmFallback: fallback} = config;
  if (!primary) return undefined;
  return new FailoverLlm({
    primary: endpointOf(primary, config.wordgenLlmTimeoutMs),
    ...(fallback ? {fallback: endpointOf(fallback, config.wordgenLlmTimeoutMs)} : {}),
    cooldownMs: config.wordgenLlmFallbackCooldownMs,
    now: Date.now,
    log,
  });
}

/** The boot banner's line: the servers and the pool, or why there are none. Never a key. */
export function wordLlmLine(
  config: Pick<BotConfig, 'wordgenLlm' | 'wordgenLlmFallback' | 'wordgenPoolTarget'>,
): string {
  const {wordgenLlm: primary, wordgenLlmFallback: fallback} = config;
  if (!primary) return 'the static list only (WORDGEN_LLM_BASE_URL unset)';
  return (
    `LLM ${primary.model} @ ${primary.baseUrl}` +
    (fallback ? `, fallback ${fallback.model} @ ${fallback.baseUrl}` : ', no fallback') +
    `; pool ${config.wordgenPoolTarget} per category and difficulty`
  );
}

/**
 * The boot's model check for every configured server, with its own short-lived probe clients (5 s, no retries), so a
 * slow or dead server holds nothing up; the caller fires and forgets it.
 */
export function checkWordModels(
  config: Pick<BotConfig, 'wordgenLlm' | 'wordgenLlmFallback'>,
): Promise<string[]> {
  const probe = (e: WordLlmEndpoint): Pick<LlmClient, 'models'> => {
    const openai = new OpenAI({baseURL: e.baseUrl, apiKey: e.apiKey, timeout: 5000, maxRetries: 0});
    return {models: {list: () => openai.models.list()}};
  };
  const targets: ModelCheckTarget[] = [];
  const {wordgenLlm: primary, wordgenLlmFallback: fallback} = config;
  if (primary) {
    targets.push({
      label: 'primary',
      baseURL: primary.baseUrl,
      model: primary.model,
      setting: 'WORDGEN_LLM_MODEL',
      client: probe(primary),
    });
  }
  if (fallback) {
    targets.push({
      label: 'fallback',
      baseURL: fallback.baseUrl,
      model: fallback.model,
      setting: 'WORDGEN_LLM_FALLBACK_MODEL',
      client: probe(fallback),
    });
  }
  return modelNameWarnings(targets);
}
