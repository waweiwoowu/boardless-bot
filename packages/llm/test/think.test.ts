import {describe, expect, it} from 'vitest';
import {FailoverLlm, type LlmClient, type LlmEndpoint, type LlmRequest} from '../src/index.js';

// Q83's `think`: per call, over the endpoint's own switch, sent as Qwen3's `chat_template_kwargs.enable_thinking`
// (01 L18) and never as a field of the body. Tried on the owner's servers in N7 (09 §2): with a JSON schema both
// answered whole, thinking on or off.

function endpoint(extraBody?: Record<string, unknown>) {
  const calls: Record<string, unknown>[] = [];
  const client: LlmClient = {
    chat: {
      completions: {
        create: async (params) => {
          calls.push(params as unknown as Record<string, unknown>);
          return {choices: [{message: {content: 'ok'}}]};
        },
      },
    },
    models: {list: async () => ({data: []})},
  };
  const e: LlmEndpoint = {client, model: 'm', ...(extraBody ? {extraBody} : {})};
  return {endpoint: e, calls};
}

const ask = (think?: boolean): LlmRequest => ({
  messages: [{role: 'user', content: 'hi'}],
  ...(think === undefined ? {} : {think}),
});

describe('think: per call (Q83)', () => {
  it('leaves the endpoint’s switch alone when unset', async () => {
    const off = endpoint({chat_template_kwargs: {enable_thinking: false}});
    await new FailoverLlm({
      label: 't',
      primary: off.endpoint,
      cooldownMs: 1,
      now: () => 0,
    }).complete(ask());
    expect(off.calls[0]).toEqual({
      messages: ask().messages,
      model: 'm',
      chat_template_kwargs: {enable_thinking: false},
    });
  });

  it('turns thinking on for one call, over the endpoint’s off, and keeps its other kwargs', async () => {
    const off = endpoint({chat_template_kwargs: {enable_thinking: false, other: 1}, top_k: 20});
    const llm = new FailoverLlm({label: 't', primary: off.endpoint, cooldownMs: 1, now: () => 0});
    await llm.complete(ask(true));
    await llm.complete(ask());
    expect(off.calls[0]).toMatchObject({
      chat_template_kwargs: {enable_thinking: true, other: 1},
      top_k: 20,
    });
    expect(off.calls[0]).not.toHaveProperty('think');
    // The next call is the endpoint's again: `think` never sticks.
    expect(off.calls[1]).toMatchObject({chat_template_kwargs: {enable_thinking: false, other: 1}});
  });

  it('turns it off on an endpoint without a switch of its own', async () => {
    const primary = endpoint();
    const llm = new FailoverLlm({
      label: 't',
      primary: primary.endpoint,
      cooldownMs: 1,
      now: () => 0,
    });
    await llm.complete(ask(false));
    expect(primary.calls[0]).toEqual({
      messages: ask().messages,
      model: 'm',
      chat_template_kwargs: {enable_thinking: false},
    });
  });
});
