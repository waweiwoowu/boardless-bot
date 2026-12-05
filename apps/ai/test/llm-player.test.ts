import type {ActRequest} from '@boardless/ai-protocol';
import {deriveRng} from '@boardless/engine';
import {MockLlm, type MockScript} from '@boardless/llm';
import {describe, expect, it} from 'vitest';
import {LlmAnswerError, llmMessages, llmPlayer, readAnswer} from '../src/core/llm.js';
import {Memories} from '../src/core/memory.js';
import type {PlayerContext} from '../src/core/player.js';
import {toyRequest} from './helpers.js';

// The generic LLM player (core/llm.ts): what it asks the model and how it reads the answer. The mock LLM only: no
// test reaches a server.

const persona = {zh: '你是測試玩家。', en: 'You are a test player.'};

function context(llm: MockLlm | undefined, appEnv: PlayerContext['appEnv'] = 'dev'): PlayerContext {
  return {
    memory: new Memories(() => 0).of('g1', 2),
    rng: deriveRng('t', 'toy.llm'),
    ...(llm ? {llm} : {}),
    signal: new AbortController().signal,
    appEnv,
  };
}

const answering = (answer: MockScript) => new MockLlm({answer});

describe('the generic LLM player', () => {
  it('asks with the request’s own options as the answer’s schema, and reads the moves', async () => {
    const llm = new MockLlm({seed: 3});
    const request = toyRequest();
    const decision = await llmPlayer({persona}).act(request, context(llm));
    expect(llm.calls).toHaveLength(1);
    const schema = llm.calls[0]!.response_format!.json_schema.schema as {required: string[]};
    expect(schema.required).toEqual(['note', 'moves']);
    const [move] = decision.moves ?? [];
    const prompt = request.prompts.find((p) => move && 'prompt' in move && p.key === move.prompt);
    expect(prompt?.options.map((o) => o.arg)).toContain(move && 'option' in move && move.option);
    expect(decision.usage?.input).toBeGreaterThan(0);
  });

  it('asks for the reason in dev only, and thinks only when told', async () => {
    const llm = new MockLlm();
    await llmPlayer({persona}).act(toyRequest(), context(llm, 'staging'));
    await llmPlayer({persona, think: true}).act(toyRequest(), context(llm, 'staging'));
    const [plain, thinking] = llm.calls;
    expect((plain!.response_format!.json_schema.schema as {required: string[]}).required).toEqual([
      'moves',
    ]);
    expect(plain!.think).toBeUndefined();
    expect(plain!.max_tokens).toBe(400);
    expect(thinking!.think).toBe(true);
    expect(thinking!.max_tokens).toBe(2000);
  });

  it('asks nothing for news alone, and needs an LLM for a decision', async () => {
    const llm = new MockLlm();
    const news: ActRequest = {...toyRequest(), prompts: []};
    expect(await llmPlayer({persona}).act(news, context(llm))).toEqual({});
    expect(llm.calls).toHaveLength(0);
    await expect(llmPlayer({persona}).act(toyRequest(), context(undefined))).rejects.toThrow(
      'needs an LLM',
    );
  });

  it('fails on an answer that isn’t JSON, saying so without its words', async () => {
    const player = llmPlayer({persona});
    for (const content of ['', 'sure, I vote 2', '[1, 2]']) {
      const error = await Promise.resolve(
        player.act(toyRequest(), context(answering(() => content))),
      ).catch((e: unknown) => e);
      expect(error).toBeInstanceOf(LlmAnswerError);
      expect((error as Error).message).not.toContain('vote');
    }
  });

  it('reads moves, words and the reason; anything else is left out', () => {
    expect(
      readAnswer('{"note":"why","moves":[{"prompt":"pick","option":"1"}],"say":"hi","extra":1}'),
    ).toEqual({note: 'why', moves: [{prompt: 'pick', option: '1'}], say: 'hi'});
    expect(readAnswer('{"say":"  "}')).toEqual({moves: []});
    expect(() => readAnswer(null)).toThrow(LlmAnswerError);
  });
});

describe('what the model reads', () => {
  it('the persona and the rules, then what it was told, the screens and the buttons, in the table’s language', () => {
    const request = toyRequest();
    const ctx = context(undefined);
    ctx.memory.news.push(
      {kind: 'talk', from: 1, channel: 'table', text: '我投 1'},
      {kind: 'refused', text: '不行'},
    );
    const [system, user] = llmMessages(request, ctx, {persona});
    expect(system!.role).toBe('system');
    expect(system!.content).toContain('你是測試玩家。');
    expect(system!.content).toContain(request.rules);
    expect(system!.content).toContain('坐 2 號');
    expect(system!.content).toContain('note');
    expect(user!.content).toContain('1 號 P1：我投 1');
    expect(user!.content).toContain('（你上一步沒有被接受：不行）');
    expect(user!.content).toContain(request.rendered.board);
    for (const p of request.prompts) {
      for (const o of p.options) expect(user!.content).toContain(`option "${o.arg}": ${o.label}`);
    }
    const english = llmMessages({...request, game: {...request.game, lang: 'en'}}, ctx, {persona});
    expect(english[0]!.content).toContain('You are a test player.');
    expect(english[0]!.content).not.toContain('你是');
  });

  it('keeps the last news only, and asks for typed text only when the game reads it', () => {
    const request = toyRequest();
    const ctx = context(undefined, 'prod');
    for (let i = 0; i < 60; i++) ctx.memory.news.push({kind: 'announce', text: `n${i}`});
    const [system, user] = llmMessages(request, ctx, {persona, history: 5, text: () => true});
    expect(user!.content).toContain('n59');
    expect(user!.content).not.toContain('n54');
    expect(system!.content).toContain('用 text 打字');
    expect(system!.content).not.toContain('note');
    expect(llmMessages(request, ctx, {persona})[0]!.content).not.toContain('用 text 打字');
  });
});
