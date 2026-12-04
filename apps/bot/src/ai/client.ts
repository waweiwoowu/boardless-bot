import {
  ActResponse,
  ErrorResponse,
  GameEnd,
  Health,
  PATHS,
  Profiles,
  type ActRequest,
  type Profile,
} from '@boardless/ai-protocol';
import type {z} from 'zod';

/**
 * Why a call to the AI service failed, by kind, never by what was sent or answered (04 §8: the owner reads the logs
 * and plays): `timeout` (no answer by `respondBy`), `unreachable` (no connection), `refused` (an error answer, with
 * its code), `invalid` (an answer that isn't of the contract).
 */
export class AiError extends Error {
  constructor(
    readonly kind: 'timeout' | 'unreachable' | 'refused' | 'invalid',
    detail?: string,
  ) {
    super(detail ? `${kind} (${detail})` : kind);
    this.name = 'AiError';
  }
}

/** What went wrong with a call, for a log line: an {@link AiError}'s kind and detail, never a message from elsewhere. */
export function failureKind(err: unknown): string {
  return err instanceof AiError ? err.message : 'failed';
}

/** The AI service as the bot uses it (04 §5): `HttpAiClient` in the process, a stub in the tests. */
export interface AiClient {
  /** `GET /v1/profiles`: the AI profiles it offers. */
  profiles(signal?: AbortSignal): Promise<Profile[]>;
  /** `POST /v1/act`: one seat's answer, checked against the contract. Rejects with an {@link AiError}. */
  act(request: ActRequest, signal: AbortSignal): Promise<ActResponse>;
  /** `POST /v1/games/:id/end`: the service forgets the game. */
  end(end: GameEnd, signal?: AbortSignal): Promise<void>;
  /** `GET /health`. */
  health(signal?: AbortSignal): Promise<Health>;
}

/**
 * The AI service over HTTP (`AI_SERVICE_URL`, a local address only: Q69). Built by `index.ts` alone, so the tests never
 * reach a service. Every answer is checked against the contract, and an error never carries a body.
 */
export class HttpAiClient implements AiClient {
  constructor(
    private readonly baseUrl: string,
    private readonly fetchFn: typeof fetch = fetch,
  ) {}

  async profiles(signal?: AbortSignal): Promise<Profile[]> {
    return (await this.call(PATHS.profiles, Profiles, {method: 'GET', signal})).profiles;
  }

  act(request: ActRequest, signal: AbortSignal): Promise<ActResponse> {
    return this.call(PATHS.act, ActResponse, {
      method: 'POST',
      body: JSON.stringify(request),
      signal,
    });
  }

  async end(end: GameEnd, signal?: AbortSignal): Promise<void> {
    await this.call(PATHS.end(end.game.id), undefined, {
      method: 'POST',
      body: JSON.stringify(end),
      signal: signal ?? AbortSignal.timeout(10_000),
    });
  }

  health(signal?: AbortSignal): Promise<Health> {
    return this.call(PATHS.health, Health, {method: 'GET', signal});
  }

  private async call<S extends z.ZodType>(
    path: string,
    schema: S | undefined,
    init: {method: string; body?: string; signal?: AbortSignal | undefined},
  ): Promise<z.infer<S>> {
    let res: Response;
    try {
      res = await this.fetchFn(new URL(path, this.baseUrl), {
        method: init.method,
        headers: {
          accept: 'application/json',
          ...(init.body ? {'content-type': 'application/json'} : {}),
        },
        ...(init.body === undefined ? {} : {body: init.body}),
        ...(init.signal ? {signal: init.signal} : {}),
      });
    } catch (err) {
      throw init.signal?.aborted ? new AiError('timeout') : new AiError('unreachable', name(err));
    }
    let body: unknown;
    try {
      body = res.status === 204 ? undefined : await res.json();
    } catch (err) {
      if (init.signal?.aborted) throw new AiError('timeout');
      if (res.ok && schema === undefined) return undefined as z.infer<S>;
      throw new AiError(res.ok ? 'invalid' : 'refused', res.ok ? 'not JSON' : `HTTP ${res.status}`);
    }
    if (!res.ok) {
      const error = ErrorResponse.safeParse(body);
      throw new AiError('refused', error.success ? error.data.error : `HTTP ${res.status}`);
    }
    if (schema === undefined) return undefined as z.infer<S>;
    const parsed = schema.safeParse(body);
    if (!parsed.success) throw new AiError('invalid');
    return parsed.data;
  }
}

/** An error's name only: a message may quote what failed. */
const name = (err: unknown): string => (err instanceof Error ? err.name : 'error');
