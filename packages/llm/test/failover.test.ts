import {describe, expect, it} from 'vitest';
import {
  FailoverLlm,
  isAborted,
  modelNameWarnings,
  type LlmClient,
  type LlmCompletion,
  type LlmRequest,
  type ModelCheckTarget,
} from '../src/index.js';

// Ported from the reference's llm.test.ts (01 §4.9) with the clock and the log handed in.

const request: LlmRequest = {messages: [{role: 'user', content: 'hi'}], temperature: 0.9};

const reply = (text: string, model: string): LlmCompletion => ({
  model,
  choices: [{message: {content: text}, finish_reason: 'stop'}],
});

const textOf = (c: LlmCompletion) => c.choices[0]?.message.content;

/**
 * A scriptable OpenAI-compatible endpoint. `down` makes completions AND the /models check fail like an unreachable
 * server; `checkError` overrides what the /models check throws (e.g. an HTTP status).
 */
function fakeEndpoint(model: string, extraBody?: Record<string, unknown>) {
  const state = {
    down: false,
    checkError: undefined as unknown,
    calls: [] as Record<string, unknown>[],
    /** The AbortSignal each call was given, to check a theme's wait reaches the HTTP request. */
    signals: [] as Array<AbortSignal | undefined>,
    checks: 0,
  };
  const client: LlmClient = {
    chat: {
      completions: {
        create: async (params, options) => {
          state.calls.push(params as unknown as Record<string, unknown>);
          state.signals.push(options?.signal);
          // Like a real client: a cancelled request fails with an abort error, whatever the server is doing.
          if (options?.signal?.aborted) throw abortError();
          if (state.down) throw new Error(`${model} unreachable`);
          return reply(`from ${model}`, model);
        },
      },
    },
    models: {
      list: async () => {
        state.checks += 1;
        if (state.checkError !== undefined) throw state.checkError;
        if (state.down) throw new Error(`${model} unreachable`);
        return {data: []};
      },
    },
  };
  return {endpoint: {client, model, ...(extraBody ? {extraBody} : {})}, state};
}

/** What the OpenAI SDK throws when a request is cancelled through its signal. */
function abortError(): Error {
  const err = new Error('Request was aborted.');
  err.name = 'APIUserAbortError';
  return err;
}

/** Let a fire-and-forget background check settle. */
const settle = () => new Promise((resolve) => setImmediate(resolve));

/** A primary + fallback pair on a controllable clock, with the primary already failed over once. */
async function failedOver() {
  const clock = {now: 0};
  const lines: string[] = [];
  const primary = fakeEndpoint('local-a');
  const fallback = fakeEndpoint('local-b');
  const llm = new FailoverLlm({
    label: 'words',
    primary: primary.endpoint,
    fallback: fallback.endpoint,
    cooldownMs: 60_000,
    now: () => clock.now,
    log: (line) => lines.push(line),
  });
  primary.state.down = true;
  expect(textOf(await llm.complete(request))).toBe('from local-b');
  return {clock, primary, fallback, llm, lines};
}

describe('FailoverLlm (the reference’s, ported)', () => {
  it('without a fallback, passes the model + extra body through and surfaces the error', async () => {
    const primary = fakeEndpoint('local-a', {chat_template_kwargs: {enable_thinking: false}});
    const llm = new FailoverLlm({
      label: 'words',
      primary: primary.endpoint,
      cooldownMs: 60_000,
      now: () => 0,
    });

    expect(textOf(await llm.complete(request))).toBe('from local-a');
    expect(primary.state.calls[0]).toMatchObject({
      model: 'local-a',
      messages: request.messages,
      temperature: 0.9,
      chat_template_kwargs: {enable_thinking: false},
    });

    primary.state.down = true;
    await expect(llm.complete(request)).rejects.toThrow('local-a unreachable');
    await expect(llm.complete(request)).rejects.toThrow('local-a unreachable'); // no cooldown to skip it
    expect(llm.models).toEqual({primary: 'local-a'});
  });

  it('never touches the fallback while the primary answers', async () => {
    const primary = fakeEndpoint('local-a');
    const fallback = fakeEndpoint('local-b');
    const llm = new FailoverLlm({
      label: 'words',
      primary: primary.endpoint,
      fallback: fallback.endpoint,
      cooldownMs: 60_000,
      now: () => 0,
    });
    expect(textOf(await llm.complete(request))).toBe('from local-a');
    expect(textOf(await llm.complete(request))).toBe('from local-a');
    expect(fallback.state.calls).toHaveLength(0);
    expect(llm.primaryDown()).toBe(false);
    expect(llm.models).toEqual({primary: 'local-a', fallback: 'local-b'});
  });

  it('re-sends a failed request to the fallback with its own model and body, and says so once', async () => {
    const primary = fakeEndpoint('local-a', {chat_template_kwargs: {enable_thinking: false}});
    const fallback = fakeEndpoint('local-b');
    primary.state.down = true;
    const lines: string[] = [];
    const llm = new FailoverLlm({
      label: 'words',
      primary: primary.endpoint,
      fallback: fallback.endpoint,
      cooldownMs: 60_000,
      now: () => 0,
      log: (line) => lines.push(line),
    });

    expect(textOf(await llm.complete(request))).toBe('from local-b');
    expect(fallback.state.calls[0]).toMatchObject({model: 'local-b', messages: request.messages});
    expect(fallback.state.calls[0]).not.toHaveProperty('chat_template_kwargs');
    expect(llm.primaryDown()).toBe(true);
    expect(lines).toEqual([
      '[words] primary LLM local-a failed (local-a unreachable); using the fallback local-b for 60 s',
    ]);
  });

  it('skips the failed primary during the cooldown (no stall on every call)', async () => {
    const {clock, primary, llm} = await failedOver();
    clock.now = 59_000;
    expect(textOf(await llm.complete(request))).toBe('from local-b');
    expect(textOf(await llm.complete(request))).toBe('from local-b');
    await settle();
    expect(primary.state.calls).toHaveLength(1); // only the original failure
    expect(primary.state.checks).toBe(0); // not re-checked before the cooldown ends
  });

  it('after the cooldown, keeps serving from the fallback while it checks the primary, then switches back', async () => {
    const {clock, primary, llm, lines} = await failedOver();
    primary.state.down = false; // the server comes back
    clock.now = 60_000;

    // This request doesn't wait on the primary — the check runs in the background.
    expect(textOf(await llm.complete(request))).toBe('from local-b');
    await settle();
    expect(primary.state.checks).toBe(1);
    expect(textOf(await llm.complete(request))).toBe('from local-a');
    expect(llm.primaryDown()).toBe(false);
    expect(lines.at(-1)).toBe('[words] primary LLM local-a answers again; switching back');
  });

  it('stays on the fallback and re-arms the cooldown when the primary is still down', async () => {
    const {clock, primary, llm, lines} = await failedOver();
    clock.now = 61_000;
    await llm.complete(request); // triggers a check, which fails
    await settle();
    expect(primary.state.checks).toBe(1);
    expect(lines.at(-1)).toBe(
      '[words] primary LLM local-a still down (local-a unreachable); staying on the fallback',
    );

    clock.now = 120_000; // inside the new cooldown (61 s + 60 s): no second check yet
    expect(textOf(await llm.complete(request))).toBe('from local-b');
    await settle();
    expect(primary.state.checks).toBe(1);
    expect(primary.state.calls).toHaveLength(1); // the dead primary never got another real request
  });

  it('runs one background check at a time', async () => {
    const {clock, primary, llm} = await failedOver();
    clock.now = 60_000;
    await Promise.all([llm.complete(request), llm.complete(request), llm.complete(request)]);
    await settle();
    expect(primary.state.checks).toBe(1);
  });

  it.each([
    [404, 'from local-a'], // the server answered (it just has no /models) → it's up
    [401, 'from local-a'],
    [503, 'from local-b'], // a 5xx means it's still unhealthy
    [429, 'from local-b'],
  ])('a check answered with HTTP %i routes the next request %s', async (status, expected) => {
    const {clock, primary, llm} = await failedOver();
    primary.state.down = false;
    primary.state.checkError = Object.assign(new Error(`${status}`), {status});
    clock.now = 60_000;
    await llm.complete(request);
    await settle();
    expect(textOf(await llm.complete(request))).toBe(expected);
  });

  it('passes the call’s abort signal down to the request', async () => {
    const primary = fakeEndpoint('local-a');
    const llm = new FailoverLlm({
      label: 'words',
      primary: primary.endpoint,
      cooldownMs: 60_000,
      now: () => 0,
    });
    const aborter = new AbortController();
    await llm.complete(request, {signal: aborter.signal});
    expect(primary.state.signals[0]).toBe(aborter.signal);
  });

  it('a cancelled call does NOT fail over: the primary is fine, and the call was stopped on purpose', async () => {
    const primary = fakeEndpoint('local-a');
    const fallback = fakeEndpoint('local-b');
    const llm = new FailoverLlm({
      label: 'words',
      primary: primary.endpoint,
      fallback: fallback.endpoint,
      cooldownMs: 60_000,
      now: () => 0,
    });
    const aborter = new AbortController();
    aborter.abort();

    await expect(llm.complete(request, {signal: aborter.signal})).rejects.toThrow(
      'Request was aborted.',
    );
    // Re-sending it would run the very request that was cancelled.
    expect(fallback.state.calls).toHaveLength(0);
    // And no cooldown was armed (01 L17).
    expect(textOf(await llm.complete(request))).toBe('from local-a');
  });

  it('a cancel during a fallback call surfaces the abort, not a "fallback failed" error', async () => {
    const {fallback, llm} = await failedOver();
    const aborter = new AbortController();
    aborter.abort();
    await expect(llm.complete(request, {signal: aborter.signal})).rejects.toThrow(
      'Request was aborted.',
    );
    expect(fallback.state.calls).toHaveLength(2); // the first (failover) call, then the cancelled one
  });

  it('reports both endpoints when the fallback fails too', async () => {
    const primary = fakeEndpoint('local-a');
    const fallback = fakeEndpoint('local-b');
    primary.state.down = true;
    fallback.state.down = true;
    const llm = new FailoverLlm({
      label: 'words',
      primary: primary.endpoint,
      fallback: fallback.endpoint,
      cooldownMs: 60_000,
      now: () => 0,
    });

    await expect(llm.complete(request)).rejects.toThrow(
      'fallback failed: local-b unreachable (primary: local-a unreachable)',
    );
    // During the cooldown the primary is skipped, and the error says so.
    await expect(llm.complete(request)).rejects.toThrow(
      'fallback failed: local-b unreachable (primary down)',
    );
  });

  it('remembers what each server last did — calls, a probe — so /admin can say it (the owner’s check, 2026-10-17)', async () => {
    const clock = {now: 1000};
    const primary = fakeEndpoint('local-a');
    const fallback = fakeEndpoint('local-b');
    const llm = new FailoverLlm({
      label: 'words',
      primary: primary.endpoint,
      fallback: fallback.endpoint,
      cooldownMs: 60_000,
      now: () => clock.now,
    });
    expect(llm.health()).toEqual({}); // never asked
    primary.state.down = true;
    fallback.state.down = true;
    await llm.probe();
    expect(llm.health()).toEqual({
      primary: {ok: false, at: 1000, error: 'local-a unreachable'},
      fallback: {ok: false, at: 1000, error: 'local-b unreachable'},
    });
    // A call that fails over: the primary failed, the fallback answered.
    fallback.state.down = false;
    clock.now = 2000;
    await llm.complete(request);
    expect(llm.health()).toMatchObject({
      primary: {ok: false, at: 2000},
      fallback: {ok: true, at: 2000},
    });
    expect(llm.primaryDown()).toBe(true);
    // The primary is back: a probe sees it and uses it again at once.
    primary.state.down = false;
    clock.now = 3000;
    await llm.probe();
    expect(llm.health().primary).toEqual({ok: true, at: 3000});
    expect(llm.primaryDown()).toBe(false);
    // A cancelled call says nothing about the server.
    const aborter = new AbortController();
    aborter.abort();
    clock.now = 4000;
    await expect(llm.complete(request, {signal: aborter.signal})).rejects.toThrow();
    expect(llm.health().primary).toEqual({ok: true, at: 3000});
  });

  it('knows a cancelled call by its signal, or by the error’s name', () => {
    const aborter = new AbortController();
    aborter.abort();
    expect(isAborted(new Error('anything'), aborter.signal)).toBe(true);
    expect(isAborted(abortError())).toBe(true);
    expect(isAborted(Object.assign(new Error('x'), {name: 'AbortError'}))).toBe(true);
    expect(isAborted(new Error('timeout'))).toBe(false);
  });
});

describe('modelNameWarnings — the boot’s model check', () => {
  /** A /models endpoint that lists `ids`, or fails like an unreachable server. */
  const target = (
    label: ModelCheckTarget['label'],
    model: string,
    listing: string[] | Error,
  ): ModelCheckTarget => ({
    label,
    baseURL: `http://${label}.lan/v1`,
    model,
    setting: label === 'fallback' ? 'WORDGEN_LLM_FALLBACK_MODEL' : 'WORDGEN_LLM_MODEL',
    client: {
      models: {
        list: async () => {
          if (listing instanceof Error) throw listing;
          return {data: listing.map((id) => ({id, object: 'model'}))};
        },
      },
    },
  });

  it('is quiet when every configured model is listed', async () => {
    expect(
      await modelNameWarnings([
        target('primary', 'local-chat', ['local-chat']),
        target('fallback', 'local-chat', ['other', 'local-chat']),
      ]),
    ).toEqual([]);
  });

  it('names the model, what the server does serve, and the setting to change', async () => {
    const [w] = await modelNameWarnings([
      target('fallback', 'Qwen3.8-flash-next', ['local-chat']),
    ]);
    expect(w).toContain(
      'the fallback model "Qwen3.8-flash-next" is not served by http://fallback.lan/v1',
    );
    expect(w).toContain('it lists local-chat');
    expect(w).toContain('WORDGEN_LLM_FALLBACK_MODEL');
  });

  it('never throws: an unreachable server becomes a line of its own', async () => {
    expect(
      await modelNameWarnings([target('primary', 'm', new Error('connect ECONNREFUSED'))]),
    ).toEqual([
      'could not list the primary models at http://primary.lan/v1 (connect ECONNREFUSED)',
    ]);
  });

  it('says nothing when the server lists no models at all (it can’t tell)', async () => {
    const empty: ModelCheckTarget = {
      label: 'primary',
      baseURL: 'http://x/v1',
      model: 'm',
      setting: 'WORDGEN_LLM_MODEL',
      client: {models: {list: async () => ({})}},
    };
    expect(await modelNameWarnings([empty])).toEqual([]);
  });
});
