import {llmConfig, type AppEnv, type LlmConfig} from '@boardless/llm';

/**
 * The AI service's config (0.2.0's 04 §11): its own env, never the bot's (the bot's token never reaches it). It reads
 * `process.env` (or the object a test passes) and nothing else, and fails loud on a value it can't run: a non-local
 * LLM in any environment, the mock LLM in staging or prod (`@boardless/llm`'s `llmConfig`, 04 §11.1).
 */
export interface AiConfig {
  appEnv: AppEnv;
  /** Where `/v1/*` and `/health` listen (`AI_PORT`): 8091, beside the bot's 8090. */
  port: number;
  /** The LLM its config names (`AI_LLM_*`), or none: the profiles that need none still play. */
  llm: LlmConfig | undefined;
}

const APP_ENVS = ['dev', 'staging', 'prod'] as const;

type Env = Readonly<Record<string, string | undefined>>;

export function loadConfig(env: Env = process.env): AiConfig {
  const raw = env.APP_ENV?.trim().toLowerCase() || 'dev';
  if (!(APP_ENVS as readonly string[]).includes(raw)) {
    throw new Error(`Invalid APP_ENV: expected one of ${APP_ENVS.join(' | ')}, got "${raw}"`);
  }
  const appEnv = raw as AppEnv;
  return {
    appEnv,
    port: intEnv(env, 'AI_PORT', 8091, 1, 65535),
    llm: llmConfig(env, 'AI_LLM', appEnv),
  };
}

/** A whole number, written as one, within `[min, max]`. */
function intEnv(env: Env, name: string, fallback: number, min: number, max: number): number {
  const raw = env[name]?.trim();
  if (raw === undefined || raw === '') return fallback;
  const n = /^-?\d+$/.test(raw) ? Number(raw) : Number.NaN;
  if (!Number.isSafeInteger(n) || n < min || n > max) {
    throw new Error(`Invalid ${name}: expected a whole number from ${min} to ${max}, got "${raw}"`);
  }
  return n;
}
