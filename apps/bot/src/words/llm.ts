import {
  FailoverLlm,
  modelNameWarnings,
  openAiEndpoint,
  openAiModels,
  type ModelCheckTarget,
} from '@boardless/llm';
import type {BotConfig} from '../config.js';
import type {Log} from '../log.js';

/**
 * 誰是臥底's word generator's LLMs (6b, Q50: local only, a primary and a fallback): `@boardless/llm`'s OpenAI SDK
 * clients pointed at each server, behind the reference's `FailoverLlm`. Built by `index.ts` only — the tests never
 * reach an LLM: `buildCore` gets this, or nothing.
 */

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
    label: 'words',
    primary: openAiEndpoint(primary, config.wordgenLlmTimeoutMs),
    ...(fallback ? {fallback: openAiEndpoint(fallback, config.wordgenLlmTimeoutMs)} : {}),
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
  const targets: ModelCheckTarget[] = [];
  const {wordgenLlm: primary, wordgenLlmFallback: fallback} = config;
  if (primary) {
    targets.push({
      label: 'primary',
      baseURL: primary.baseUrl,
      model: primary.model,
      setting: 'WORDGEN_LLM_MODEL',
      client: openAiModels(primary),
    });
  }
  if (fallback) {
    targets.push({
      label: 'fallback',
      baseURL: fallback.baseUrl,
      model: fallback.model,
      setting: 'WORDGEN_LLM_FALLBACK_MODEL',
      client: openAiModels(fallback),
    });
  }
  return modelNameWarnings(targets);
}
