import type {Llm, LlmCallOptions, LlmCompletion, LlmRequest} from './failover.js';

/**
 * The `mock` provider (04 §11.1, Q83): an {@link Llm} that answers without a server — for the tests, the arena's smoke
 * run in CI and dev without one; staging and prod refuse it at boot (`llmConfig`). Held to a JSON schema
 * (`response_format`, as an AI player asks: `answerSchema`), it answers JSON the schema accepts, its choices drawn from
 * a seeded generator, so a run repeats; without one, a line of text. A test may script the answers instead.
 */

/** What a mock answers for one call: the content, or undefined for one fitted to the request. It may throw: a failure. */
export type MockScript = (request: LlmRequest, call: number) => string | undefined;

export interface MockLlmOptions {
  /** The generator's seed: the same seed and requests give the same answers. Default 1. */
  seed?: number;
  /** Scripted answers, call by call (counted from 1). */
  answer?: MockScript;
  /** How long each call takes, in ms (a timeout's test); a cancel ends the wait. Default 0: at once. */
  delayMs?: number;
}

/** What the mock calls itself, as a server names its model. */
export const MOCK_MODEL = 'mock';

export class MockLlm implements Llm {
  /** Every request, in order: what a test reads. */
  readonly calls: LlmRequest[] = [];
  private random: () => number;

  constructor(private readonly opts: MockLlmOptions = {}) {
    this.random = mulberry32(opts.seed ?? 1);
  }

  async complete(request: LlmRequest, opts?: LlmCallOptions): Promise<LlmCompletion> {
    this.calls.push(request);
    const call = this.calls.length;
    await wait(this.opts.delayMs ?? 0, opts?.signal);
    const scripted = this.opts.answer?.(request, call);
    const schema = request.response_format?.json_schema.schema;
    const content = scripted ?? (schema ? JSON.stringify(fit(schema, this.random)) : 'mock');
    return {
      model: MOCK_MODEL,
      choices: [{message: {content}, finish_reason: 'stop'}],
      // A token is about four characters: enough for the arena's columns to add up.
      usage: {
        prompt_tokens: tokens(request.messages.map((m) => m.content).join('\n')),
        completion_tokens: tokens(content),
      },
    };
  }
}

const tokens = (text: string) => Math.ceil(text.length / 4);

function wait(ms: number, signal?: AbortSignal): Promise<void> {
  if (signal?.aborted) return Promise.reject(abortError());
  if (ms <= 0) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(abortError());
    };
    signal?.addEventListener('abort', onAbort, {once: true});
  });
}

/** What `fetch` throws when its call is cancelled, which `isAborted` knows. */
function abortError(): Error {
  const err = new Error('The operation was aborted');
  err.name = 'AbortError';
  return err;
}

type Schema = Record<string, unknown>;

/**
 * A value the schema accepts, for the shapes a structured answer uses: `const`, `enum`, `anyOf`/`oneOf` (one of them),
 * objects (their required properties), arrays (their least length, one at least), strings fitted to their lengths,
 * numbers, booleans. Anything else is null.
 */
function fit(schema: Schema, random: () => number): unknown {
  if ('const' in schema) return schema.const;
  if (Array.isArray(schema.enum)) return pick(schema.enum, random);
  const choices = Array.isArray(schema.anyOf) ? schema.anyOf : schema.oneOf;
  if (Array.isArray(choices) && choices.length > 0)
    return fit(pick(choices, random) as Schema, random);
  switch (schema.type) {
    case 'object': {
      const properties = (schema.properties ?? {}) as Record<string, Schema>;
      const required = Array.isArray(schema.required) ? (schema.required as string[]) : [];
      return Object.fromEntries(
        required.filter((k) => k in properties).map((k) => [k, fit(properties[k]!, random)]),
      );
    }
    case 'array': {
      const min = num(schema.minItems) ?? 0;
      const max = num(schema.maxItems) ?? Number.POSITIVE_INFINITY;
      const length = Math.min(Math.max(min, 1), max);
      const items = (schema.items ?? {}) as Schema;
      return Array.from({length}, () => fit(items, random));
    }
    case 'string': {
      const min = num(schema.minLength) ?? 0;
      const max = num(schema.maxLength) ?? Number.POSITIVE_INFINITY;
      return 'mock'.padEnd(min, '.').slice(0, max);
    }
    case 'integer':
      return num(schema.minimum) ?? 0;
    case 'number':
      return num(schema.minimum) ?? 0;
    case 'boolean':
      return random() < 0.5;
    default:
      return null;
  }
}

const num = (v: unknown): number | undefined => (typeof v === 'number' ? v : undefined);

function pick<T>(list: readonly T[], random: () => number): T {
  return list[Math.floor(random() * list.length)]!;
}

/** A small seeded generator (mulberry32): no dependency, the same numbers on every machine. */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
