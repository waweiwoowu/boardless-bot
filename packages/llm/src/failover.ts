/**
 * A primary LLM with a fallback (07 §5.3, 6b): `FailoverLlm`, `isAborted` and `modelNameWarnings`, ported from the
 * reference's `agent/llm.ts` (01 §4.9) with its behaviour kept — and the log and the clock handed in, so it reads no
 * clock of its own. Written for 誰是臥底's word generator, whose two endpoints are the owner's local servers (Q50:
 * "always using local llm with a primary llm and a fallback llm"); the AI service's providers (0.2.0's N7) sit behind
 * it too. Only the shapes it reads are typed here: `openai.ts` adapts the OpenAI SDK to them, and a test hands in a mock.
 */

/** A chat message as an OpenAI-compatible server takes it. */
export interface ChatMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

/** A JSON-schema answer format (`response_format`), which vLLM's and SGLang's structured outputs follow. */
export interface JsonSchemaFormat {
  type: 'json_schema';
  json_schema: {name: string; strict?: boolean; schema: Record<string, unknown>};
}

/** One chat-completion request, as a caller builds it (the word generator) — the model is chosen per endpoint. */
export interface LlmRequest {
  messages: ChatMessage[];
  temperature?: number;
  max_tokens?: number;
  response_format?: JsonSchemaFormat;
  /**
   * Let the model think before it answers, for this call only (Q83): sent as Qwen3's
   * `chat_template_kwargs.enable_thinking`, over the endpoint's own setting. Unset: the endpoint's setting (thinking
   * off for Qwen3: `OpenAiServer.disableThinking`). Never a field of the body itself.
   */
  think?: boolean;
}

/** What a server says a completion cost, in its own words (OpenAI's `usage`); each part only when it reports it. */
export interface CompletionUsage {
  prompt_tokens?: number | null;
  completion_tokens?: number | null;
  prompt_tokens_details?: {cached_tokens?: number | null} | null;
  completion_tokens_details?: {reasoning_tokens?: number | null} | null;
}

/** The part of a completion a caller reads. */
export interface LlmCompletion {
  /** The model the server says answered. */
  model?: string;
  choices: ReadonlyArray<{
    message: {content?: string | null};
    finish_reason?: string | null;
  }>;
  /** What it cost (`usageOf` reads it). */
  usage?: CompletionUsage | null;
}

/** Per-call options. `signal` cancels the HTTP request (a custom theme's wait, the bot shutting down). */
export interface LlmCallOptions {
  signal?: AbortSignal;
}

/** What a caller needs from a model: one non-streaming chat completion. */
export interface Llm {
  complete(request: LlmRequest, opts?: LlmCallOptions): Promise<LlmCompletion>;
}

/** The minimal shape of an OpenAI-compatible client, so tests can hand in a mock. */
export interface LlmClient {
  chat: {
    completions: {
      create(
        params: LlmRequest & {model: string},
        options?: LlmCallOptions,
      ): PromiseLike<LlmCompletion>;
    };
  };
  /** Only used to check whether a failed primary answers again, and at boot whether a model is served. */
  models: {
    list(): PromiseLike<unknown>;
  };
}

/** One endpoint: its client, the model it serves, and any server-specific body fields. */
export interface LlmEndpoint {
  client: LlmClient;
  model: string;
  /** Extra request-body fields, e.g. `{chat_template_kwargs: {enable_thinking: false}}` for Qwen3 (01 L18). */
  extraBody?: Record<string, unknown>;
}

/** What an endpoint last did: answered (`ok`) or failed (with why), and when. */
export interface EndpointHealth {
  ok: boolean;
  at: number;
  error?: string;
}

export interface FailoverLlmOptions {
  /** Who uses it, as its log lines say: `words` (the word generator's) → `[words] primary LLM … failed`. */
  label: string;
  primary: LlmEndpoint;
  /** The second local server, which takes over while the primary is failing. */
  fallback?: LlmEndpoint;
  /** After a primary failure, how long every request goes straight to the fallback. */
  cooldownMs: number;
  /** The clock (the bot's). */
  now: () => number;
  /** Where the switches are told: the bot's log. */
  log?: (line: string) => void;
}

/**
 * An LLM with a fallback. Requests go to the primary; when it fails — a connection error, a
 * timeout, a 5xx, anything — the same request is sent to the fallback, and for the next `cooldownMs` every request
 * skips the primary, so a dead server doesn't stall each call. Once the cooldown is over, requests keep using the
 * fallback while the primary is checked in the background; traffic switches back as soon as it answers. Without a
 * fallback this is a plain pass-through to the primary.
 */
export class FailoverLlm implements Llm {
  /** Epoch ms until which the primary is skipped; 0 while it is healthy. */
  private primaryDownUntil = 0;
  private checking = false;
  /** What each endpoint last did: answered or failed, and when (`health`). */
  private readonly seen: {primary?: EndpointHealth; fallback?: EndpointHealth} = {};

  constructor(private readonly opts: FailoverLlmOptions) {}

  /**
   * What each endpoint last did — a real request, the background check, or {@link probe} — for `/admin` (the owner's
   * live check, 2026-10-17: with both servers down it said 正常, since nothing had asked them yet). Undefined for one
   * never asked.
   */
  health(): {primary?: EndpointHealth; fallback?: EndpointHealth} {
    return {...this.seen};
  }

  /**
   * Ask each endpoint whether it answers (`GET /models`; any HTTP answer below 500 counts), and remember it: at boot and
   * when the owner opens `/admin`. A primary that answers again is used again at once. Never throws.
   */
  async probe(): Promise<void> {
    const ask = async (label: 'primary' | 'fallback', endpoint: LlmEndpoint) => {
      try {
        await endpoint.client.models.list();
        this.note(label, true);
      } catch (err) {
        this.note(label, answeredOverHttp(err), err);
      }
    };
    await Promise.all([
      ask('primary', this.opts.primary),
      ...(this.opts.fallback ? [ask('fallback', this.opts.fallback)] : []),
    ]);
    if (this.seen.primary?.ok && this.primaryDownUntil !== 0) this.markPrimaryUp();
  }

  private note(label: 'primary' | 'fallback', ok: boolean, err?: unknown): void {
    this.seen[label] = ok
      ? {ok: true, at: this.opts.now()}
      : {ok: false, at: this.opts.now(), error: errorMessage(err)};
  }

  /** The models that answer, for `/admin` and the boot log. */
  get models(): {primary: string; fallback?: string} {
    const {primary, fallback} = this.opts;
    return fallback ? {primary: primary.model, fallback: fallback.model} : {primary: primary.model};
  }

  /** Whether requests skip the primary now (it failed less than a cooldown ago, or hasn't answered since). */
  primaryDown(): boolean {
    return this.primaryDownUntil !== 0;
  }

  async complete(request: LlmRequest, opts?: LlmCallOptions): Promise<LlmCompletion> {
    const {primary, fallback, cooldownMs} = this.opts;
    if (!fallback) return this.tracked('primary', send(primary, request, opts), opts);

    if (this.primaryDownUntil !== 0) {
      if (this.opts.now() >= this.primaryDownUntil) void this.checkPrimary();
      return this.tracked('fallback', sendToFallback(fallback, request, opts), opts);
    }

    try {
      const answer = await send(primary, request, opts);
      this.note('primary', true);
      return answer;
    } catch (err) {
      // The call was cancelled (a theme's wait ran out, the bot is stopping): the primary is fine. Re-sending to the
      // fallback would run the very request that was cancelled, and marking the primary down would send every other
      // request to the fallback for a whole cooldown (01 L17).
      if (isAborted(err, opts?.signal)) throw err;
      // Several requests can fail at once; say the switch only once.
      if (this.primaryDownUntil === 0) {
        this.opts.log?.(
          `[${this.opts.label}] primary LLM ${primary.model} failed (${errorMessage(err)}); using the fallback ` +
            `${fallback.model} for ${Math.round(cooldownMs / 1000)} s`,
        );
      }
      this.primaryDownUntil = this.opts.now() + cooldownMs;
      this.note('primary', false, err);
      return this.tracked('fallback', sendToFallback(fallback, request, opts, err), opts);
    }
  }

  /** A call's outcome, noted against its endpoint — a cancel says nothing about the server. */
  private async tracked(
    label: 'primary' | 'fallback',
    call: Promise<LlmCompletion>,
    opts?: LlmCallOptions,
  ): Promise<LlmCompletion> {
    try {
      const answer = await call;
      this.note(label, true);
      return answer;
    } catch (err) {
      if (!isAborted(err, opts?.signal)) this.note(label, false, err);
      throw err;
    }
  }

  /**
   * Background reachability check of the primary, one at a time. Any HTTP answer below 500 counts as up (not every
   * OpenAI-compatible server implements /models); a connection error, a timeout, 408/429 or a 5xx keeps the fallback
   * for another cooldown.
   */
  private async checkPrimary(): Promise<void> {
    if (this.checking) return;
    this.checking = true;
    const {primary, cooldownMs} = this.opts;
    try {
      await primary.client.models.list();
      this.note('primary', true);
      this.markPrimaryUp();
    } catch (err) {
      if (answeredOverHttp(err)) {
        this.note('primary', true);
        this.markPrimaryUp();
      } else {
        this.note('primary', false, err);
        this.primaryDownUntil = this.opts.now() + cooldownMs;
        this.opts.log?.(
          `[${this.opts.label}] primary LLM ${primary.model} still down (${errorMessage(err)}); staying on the fallback`,
        );
      }
    } finally {
      this.checking = false;
    }
  }

  private markPrimaryUp(): void {
    this.primaryDownUntil = 0;
    this.opts.log?.(
      `[${this.opts.label}] primary LLM ${this.opts.primary.model} answers again; switching back`,
    );
  }
}

function send(
  endpoint: LlmEndpoint,
  request: LlmRequest,
  opts?: LlmCallOptions,
): Promise<LlmCompletion> {
  // `think` is ours, not the server's: it becomes the template's switch, over the endpoint's own.
  const {think, ...body} = request;
  const extraBody = think === undefined ? endpoint.extraBody : thinking(endpoint.extraBody, think);
  return Promise.resolve(
    endpoint.client.chat.completions.create(
      {...body, model: endpoint.model, ...extraBody},
      opts?.signal ? {signal: opts.signal} : undefined,
    ),
  );
}

/** An endpoint's extra body fields with Qwen3's thinking switched for one call (01 L18; Q83's `think`). */
function thinking(
  extraBody: Record<string, unknown> | undefined,
  on: boolean,
): Record<string, unknown> {
  const kwargs = extraBody?.chat_template_kwargs;
  return {
    ...extraBody,
    chat_template_kwargs: {
      ...(typeof kwargs === 'object' && kwargs !== null ? kwargs : {}),
      enable_thinking: on,
    },
  };
}

/** The fallback is the last resort: if it fails too, report both endpoints so the log shows the whole story. */
async function sendToFallback(
  fallback: LlmEndpoint,
  request: LlmRequest,
  opts?: LlmCallOptions,
  primaryErr?: unknown,
): Promise<LlmCompletion> {
  try {
    return await send(fallback, request, opts);
  } catch (err) {
    if (isAborted(err, opts?.signal)) throw err;
    const primaryNote =
      primaryErr === undefined ? 'primary down' : `primary: ${errorMessage(primaryErr)}`;
    throw new Error(`fallback failed: ${errorMessage(err)} (${primaryNote})`, {cause: err});
  }
}

/**
 * Did this call fail because it was cancelled? The signal we were given is the authority — a cancelled call is a fact,
 * whatever the client wrapped the failure in. The error name is a backstop for a signal we don't own (the OpenAI SDK
 * throws `APIUserAbortError`, `fetch` an `AbortError`).
 */
export function isAborted(err: unknown, signal?: AbortSignal): boolean {
  if (signal?.aborted) return true;
  const name = (err as {name?: unknown} | null)?.name;
  return name === 'AbortError' || name === 'APIUserAbortError';
}

/** True when the error carries an HTTP status meaning the server is up (not a timeout, rate limit or 5xx). */
function answeredOverHttp(err: unknown): boolean {
  const status = (err as {status?: unknown} | null)?.status;
  return typeof status === 'number' && status < 500 && status !== 408 && status !== 429;
}

function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

/** One configured endpoint for {@link modelNameWarnings}. */
export interface ModelCheckTarget {
  label: 'primary' | 'fallback';
  baseURL: string;
  model: string;
  /** The setting that names the model (`WORDGEN_LLM_MODEL`), for the warning's advice. */
  setting: string;
  client: Pick<LlmClient, 'models'>;
}

/** The model ids a `GET /models` answer lists (the OpenAI page shape: `{data: [{id}]}`); `[]` if it has none. */
async function servedModelIds(client: Pick<LlmClient, 'models'>): Promise<string[]> {
  const page = (await client.models.list()) as {data?: unknown} | null;
  const data = page?.data;
  if (!Array.isArray(data)) return [];
  return data
    .map((m) => (m as {id?: unknown} | null)?.id)
    .filter((id): id is string => typeof id === 'string');
}

/**
 * A best-effort boot check: ask each endpoint which models it serves and describe any configured model it doesn't
 * list. Some servers (SGLang, which served the owner's `local-chat` until it moved to vLLM) ignore the requested
 * name and answer with whatever is loaded, so a wrong name works — until the server enforces it, as vLLM does with a
 * 404. Never throws; an endpoint that can't be reached gets a line of its own, one that lists nothing gets none.
 */
export async function modelNameWarnings(targets: readonly ModelCheckTarget[]): Promise<string[]> {
  const out: string[] = [];
  for (const t of targets) {
    try {
      const ids = await servedModelIds(t.client);
      if (ids.length > 0 && !ids.includes(t.model)) {
        out.push(
          `the ${t.label} model "${t.model}" is not served by ${t.baseURL} (it lists ${ids.join(', ')}); ` +
            `set ${t.setting} to one of those`,
        );
      }
    } catch (err) {
      out.push(`could not list the ${t.label} models at ${t.baseURL} (${errorMessage(err)})`);
    }
  }
  return out;
}
