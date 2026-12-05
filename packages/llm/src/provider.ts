import {
  FailoverLlm,
  modelNameWarnings,
  type EndpointHealth,
  type Llm,
  type ModelCheckTarget,
} from './failover.js';
import {isLocalHost} from './local.js';
import {MOCK_MODEL, MockLlm, type MockLlmOptions} from './mock.js';
import {openAiEndpoint, openAiModels, type OpenAiServer} from './openai.js';

/**
 * A process's LLM, named by its config (04 §11.1; Q81 as Q83 (D) narrows it): `openai`, an OpenAI-compatible server on
 * this network with an optional fallback, or `mock`, which answers without one. `llmConfig` reads the keys of one
 * prefix (the AI service's `AI_LLM_*`) and refuses at boot what no environment may run — a server that isn't local,
 * in every environment (Q50, Q69), and the mock in staging and prod; `buildLlm` makes the provider, where a process
 * starts. The bot, the contract and the profiles never know which one answers.
 */

/** A process's environment, as its `APP_ENV` says. */
export type AppEnv = 'dev' | 'staging' | 'prod';

export const PROVIDERS = ['openai', 'mock'] as const;
export type ProviderName = (typeof PROVIDERS)[number];

export type LlmConfig =
  | {
      provider: 'openai';
      /** The keys' prefix (`AI_LLM`), for the boot's advice. */
      prefix: string;
      primary: OpenAiServer;
      /** The second local server, which takes over while the primary fails. */
      fallback?: OpenAiServer;
      /** One request's time, in ms. */
      timeoutMs: number;
      /** After a primary failure, how long every request goes to the fallback. */
      cooldownMs: number;
    }
  | {provider: 'mock'; prefix: string};

type Env = Readonly<Record<string, string | undefined>>;

/**
 * The LLM the keys under `prefix` name, or undefined when `<prefix>_PROVIDER` is unset (no LLM: the process offers
 * what needs none). Throws one line naming the key on anything it can't run: an unknown provider, a URL without its
 * model, a server that isn't local, a fallback without a primary, the mock in staging or prod. Reads `env` only.
 *
 * Keys: `_PROVIDER` (`openai` | `mock`); for `openai` `_BASE_URL`, `_MODEL`, `_API_KEY` (default `not-needed`),
 * `_DISABLE_THINKING` (default true), the same four under `_FALLBACK_`, `_TIMEOUT_MS` (30 s) and
 * `_FALLBACK_COOLDOWN_MS` (60 s). The mock reads none of them, so dev switches with `_PROVIDER` alone.
 */
export function llmConfig(env: Env, prefix: string, appEnv: AppEnv): LlmConfig | undefined {
  const read = reader(env);
  const key = `${prefix}_PROVIDER`;
  const raw = read(key)?.toLowerCase();
  if (raw === undefined) {
    if (read(`${prefix}_BASE_URL`)) {
      throw new Error(`Invalid ${prefix}_BASE_URL: set ${key}=openai too, or leave both empty`);
    }
    return undefined;
  }
  if (!(PROVIDERS as readonly string[]).includes(raw)) {
    throw new Error(`Invalid ${key}: expected one of ${PROVIDERS.join(' | ')}, got "${raw}"`);
  }
  if (raw === 'mock') {
    // A mock answers games with made-up moves: never where people play for real (04 §11.1).
    if (appEnv !== 'dev') {
      throw new Error(
        `Invalid ${key}=mock for APP_ENV=${appEnv}: the mock LLM is for dev and the tests only`,
      );
    }
    return {provider: 'mock', prefix};
  }
  const primary = server(read, prefix);
  const fallback = server(read, `${prefix}_FALLBACK`);
  if (!primary) {
    if (fallback) {
      throw new Error(
        `Invalid ${prefix}_FALLBACK_BASE_URL: a fallback needs a primary (set ${prefix}_BASE_URL)`,
      );
    }
    throw new Error(
      `Invalid ${key}=openai: set ${prefix}_BASE_URL and ${prefix}_MODEL (a local server, Q50)`,
    );
  }
  return {
    provider: 'openai',
    prefix,
    primary,
    ...(fallback ? {fallback} : {}),
    timeoutMs: int(read, `${prefix}_TIMEOUT_MS`, 30_000, 1_000, 600_000),
    cooldownMs: int(read, `${prefix}_FALLBACK_COOLDOWN_MS`, 60_000, 1_000, 3_600_000),
  };
}

/** A trimmed value, or undefined when unset or empty. */
const reader =
  (env: Env) =>
  (key: string): string | undefined => {
    const v = env[key]?.trim();
    return v ? v : undefined;
  };

type Read = ReturnType<typeof reader>;

/** One server from `<p>_BASE_URL` and `<p>_MODEL` (each needs the other), or undefined when neither is set. */
function server(read: Read, p: string): OpenAiServer | undefined {
  const baseUrl = localUrl(read, `${p}_BASE_URL`);
  const model = read(`${p}_MODEL`);
  if (!baseUrl) {
    if (model) throw new Error(`Invalid ${p}_MODEL: set ${p}_BASE_URL too, or leave both empty`);
    return undefined;
  }
  if (!model) {
    throw new Error(
      `Invalid ${p}_BASE_URL: set ${p}_MODEL too (the served model, e.g. local-chat)`,
    );
  }
  return {
    baseUrl,
    model,
    apiKey: read(`${p}_API_KEY`) ?? 'not-needed',
    disableThinking: bool(read, `${p}_DISABLE_THINKING`, true),
  };
}

/** An http(s) URL on this machine or its network (`isLocalHost`), in every environment (Q50, Q69). */
function localUrl(read: Read, key: string): string | undefined {
  const raw = read(key);
  if (!raw) return undefined;
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new Error(`Invalid ${key}: "${raw}" is not a URL (e.g. http://192.168.1.10:8000/v1)`);
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new Error(`Invalid ${key}: expected an http:// or https:// URL, got "${raw}"`);
  }
  if (!isLocalHost(url.hostname)) {
    throw new Error(
      `Invalid ${key}: ${url.hostname} is not a local address — the LLMs are local only, in every environment (Q50, Q69)`,
    );
  }
  return raw;
}

const TRUE = ['true', '1', 'yes', 'on'];
const FALSE = ['false', '0', 'no', 'off'];

function bool(read: Read, key: string, fallback: boolean): boolean {
  const raw = read(key)?.toLowerCase();
  if (raw === undefined) return fallback;
  if (TRUE.includes(raw)) return true;
  if (FALSE.includes(raw)) return false;
  throw new Error(`Invalid ${key}: expected true or false, got "${raw}"`);
}

function int(read: Read, key: string, fallback: number, min: number, max: number): number {
  const raw = read(key);
  if (raw === undefined) return fallback;
  const n = /^-?\d+$/.test(raw) ? Number(raw) : Number.NaN;
  if (!Number.isSafeInteger(n) || n < min || n > max) {
    throw new Error(`Invalid ${key}: expected a whole number from ${min} to ${max}, got "${raw}"`);
  }
  return n;
}

/** A provider built: the LLM to call and what `/health` and the boot say of it. */
export interface LlmProvider {
  readonly name: ProviderName;
  readonly llm: Llm;
  /** The models that answer: the primary's and the fallback's. */
  readonly models: {primary: string; fallback?: string};
  /** What each endpoint last did (`FailoverLlm.health`); the mock always answers. */
  health(): {primary?: EndpointHealth; fallback?: EndpointHealth};
  /** Ask each endpoint whether it answers, and remember it. Never throws. */
  probe(): Promise<void>;
  /** The boot's model check: a line per model a server doesn't serve. Never throws. */
  modelWarnings(): Promise<string[]>;
}

export interface BuildLlmOptions {
  /** Who uses it, as `FailoverLlm`'s log lines say (`ai`). */
  label: string;
  now: () => number;
  log?: (line: string) => void;
  /** The mock's seed and script (the tests, the arena). */
  mock?: MockLlmOptions;
}

/**
 * The provider a config names. `openai` builds the OpenAI SDK's clients (no connection until a call): only where a
 * process starts, so no test reaches a server.
 */
export function buildLlm(config: LlmConfig, opts: BuildLlmOptions): LlmProvider {
  if (config.provider === 'mock') {
    const llm = new MockLlm(opts.mock);
    return {
      name: 'mock',
      llm,
      models: {primary: MOCK_MODEL},
      health: () => ({primary: {ok: true, at: opts.now()}}),
      probe: () => Promise.resolve(),
      modelWarnings: () => Promise.resolve([]),
    };
  }
  const {primary, fallback, prefix} = config;
  const llm = new FailoverLlm({
    label: opts.label,
    primary: openAiEndpoint(primary, config.timeoutMs),
    ...(fallback ? {fallback: openAiEndpoint(fallback, config.timeoutMs)} : {}),
    cooldownMs: config.cooldownMs,
    now: opts.now,
    ...(opts.log ? {log: opts.log} : {}),
  });
  return {
    name: 'openai',
    llm,
    models: llm.models,
    health: () => llm.health(),
    probe: () => llm.probe(),
    modelWarnings: () => {
      const target = (label: 'primary' | 'fallback', s: OpenAiServer, setting: string) =>
        ({
          label,
          baseURL: s.baseUrl,
          model: s.model,
          setting,
          client: openAiModels(s),
        }) satisfies ModelCheckTarget;
      return modelNameWarnings([
        target('primary', primary, `${prefix}_MODEL`),
        ...(fallback ? [target('fallback', fallback, `${prefix}_FALLBACK_MODEL`)] : []),
      ]);
    },
  };
}

/** The boot banner's line for a config: the provider, its models and servers. Never a key. */
export function llmLine(config: LlmConfig | undefined): string {
  if (!config) return 'none (no LLM: only the profiles that need none)';
  if (config.provider === 'mock') return 'mock (made-up answers: dev only)';
  const {primary, fallback} = config;
  return (
    `openai ${primary.model} @ ${primary.baseUrl}` +
    (fallback ? `, fallback ${fallback.model} @ ${fallback.baseUrl}` : ', no fallback') +
    `; ${Math.round(config.timeoutMs / 1000)} s a call`
  );
}
