import {describe, expect, it} from 'vitest';
import {MockLlm, isAborted, usageOf, type LlmRequest} from '../src/index.js';

// The `mock` provider (04 §11.1): answers without a server, fitted to the request's JSON schema, from a seed.

/** An answer schema shaped as `@boardless/ai-protocol`'s `answerSchema` builds one (a vote, typed text, a note). */
const schema = {
  type: 'object',
  properties: {
    note: {type: 'string', maxLength: 2000},
    say: {type: 'string', minLength: 1, maxLength: 500},
    moves: {
      type: 'array',
      items: {
        anyOf: [
          {
            type: 'object',
            properties: {prompt: {const: 'vote'}, option: {enum: ['2', '3', '4', '0']}},
            required: ['prompt', 'option'],
            additionalProperties: false,
          },
          {
            type: 'object',
            properties: {text: {type: 'string', minLength: 6, maxLength: 500}},
            required: ['text'],
            additionalProperties: false,
          },
        ],
      },
      maxItems: 16,
    },
  },
  required: ['note', 'moves'],
  additionalProperties: false,
};

const held = (): LlmRequest => ({
  messages: [
    {role: 'system', content: 'You play.'},
    {role: 'user', content: 'Vote.'},
  ],
  response_format: {type: 'json_schema', json_schema: {name: 'answer', schema}},
});

const contentOf = async (llm: MockLlm, request: LlmRequest) =>
  (await llm.complete(request)).choices[0]?.message.content ?? '';

describe('MockLlm', () => {
  it('answers JSON its schema accepts: required fields only, one move, an offered option', async () => {
    const llm = new MockLlm({seed: 7});
    for (let i = 0; i < 20; i += 1) {
      const answer = JSON.parse(await contentOf(llm, held())) as Record<string, unknown>;
      expect(Object.keys(answer).sort()).toEqual(['moves', 'note']);
      expect(answer.note).toBe('mock');
      const moves = answer.moves as Array<Record<string, unknown>>;
      expect(moves).toHaveLength(1);
      const move = moves[0]!;
      if ('text' in move) expect(move).toEqual({text: 'mock..'});
      else expect(['2', '3', '4', '0']).toContain(move.option);
    }
  });

  it('repeats itself for the same seed, and differs across seeds', async () => {
    const run = async (seed: number) => {
      const llm = new MockLlm({seed});
      const out: string[] = [];
      for (let i = 0; i < 12; i += 1) out.push(await contentOf(llm, held()));
      return out;
    };
    expect(await run(3)).toEqual(await run(3));
    expect(await run(3)).not.toEqual(await run(4));
  });

  it('answers text without a schema, and a script over both', async () => {
    expect(await contentOf(new MockLlm(), {messages: [{role: 'user', content: 'hi'}]})).toBe(
      'mock',
    );
    const llm = new MockLlm({answer: (_r, call) => (call === 2 ? undefined : `call ${call}`)});
    expect(await contentOf(llm, held())).toBe('call 1');
    expect(JSON.parse(await contentOf(llm, held()))).toHaveProperty('moves');
    expect(llm.calls).toHaveLength(2);
  });

  it('fails when its script throws, as a server would', async () => {
    const llm = new MockLlm({
      answer: () => {
        throw new Error('down');
      },
    });
    await expect(llm.complete(held())).rejects.toThrow('down');
  });

  it('reports what it cost, about four characters a token', async () => {
    const llm = new MockLlm({answer: () => '12345678'});
    expect(usageOf(await llm.complete({messages: [{role: 'user', content: 'abcd'}]}))).toEqual({
      input: 1,
      output: 2,
    });
  });

  it('honours a cancel while it waits', async () => {
    const llm = new MockLlm({delayMs: 10_000});
    const ctl = new AbortController();
    const call = llm.complete(held(), {signal: ctl.signal});
    ctl.abort();
    const err = await call.catch((e: unknown) => e);
    expect(isAborted(err)).toBe(true);
    await expect(llm.complete(held(), {signal: ctl.signal})).rejects.toThrow('aborted');
  });
});
