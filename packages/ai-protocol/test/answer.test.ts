import {describe, expect, it} from 'vitest';
import {z} from 'zod';
import {
  ActResponse,
  answerSchema,
  MOVES_MAX,
  PROTOCOL,
  type ActPrompt,
  type AnswerOptions,
  type Talk,
} from '../src/index.js';
import {toyRequest} from './toy.js';

const prompt = (key: string, ...args: string[]): ActPrompt => ({
  key,
  text: key,
  options: args.map((arg) => ({arg, label: arg})),
});
const talk: Talk = {channel: 'table', label: '💬'};

/** Whether the schema takes an answer; whatever it takes must be one the bot reads. */
function takes(
  prompts: ActPrompt[],
  answer: object,
  opts: AnswerOptions = {},
  to: Talk | null = talk,
): boolean {
  const schema = answerSchema({prompts, talk: to}, opts);
  const {success} = z
    .fromJSONSchema(schema as Parameters<typeof z.fromJSONSchema>[0])
    .safeParse(answer);
  if (success) ActResponse.parse({protocol: PROTOCOL, ...answer});
  return success;
}

describe('the answer asked of an LLM (12 §5)', () => {
  it('names the request’s options, and no other', () => {
    const prompts = [prompt('night', '2', '3', 'ok'), prompt('ability', 'b', 'c')];
    const moves = (...picked: [string, string][]) => ({
      moves: picked.map(([key, option]) => ({prompt: key, option})),
    });
    expect(takes(prompts, moves(['night', '3']))).toBe(true);
    expect(takes(prompts, moves(['night', '3'], ['night', 'ok']))).toBe(true);
    expect(takes(prompts, moves(['ability', 'b']))).toBe(true);
    expect(takes(prompts, moves(['night', '4']))).toBe(false);
    expect(takes(prompts, moves(['night', 'b']))).toBe(false);
    expect(takes(prompts, moves(['vote', '2']))).toBe(false);
  });

  it('asks for the moves, which may be none yet, and never too many', () => {
    const prompts = [prompt('night', '2')];
    const many = Array.from({length: MOVES_MAX + 1}, () => ({prompt: 'night', option: '2'}));
    expect(takes(prompts, {moves: []})).toBe(true);
    expect(takes(prompts, {say: 'hi'})).toBe(false);
    expect(takes(prompts, {moves: many})).toBe(false);
  });

  it('takes a typed move only for a player that asks for one', () => {
    const typed = {moves: [{text: '它是白色的'}]};
    expect(takes([prompt('speech', 'done')], typed)).toBe(false);
    expect(takes([prompt('speech', 'done')], typed, {text: true})).toBe(true);
    expect(takes([], typed, {text: true})).toBe(true);
    expect(takes([], {moves: [{text: ''}]}, {text: true})).toBe(false);
  });

  it('has a say only where somebody would hear it', () => {
    expect(takes([prompt('vote', '1')], {moves: [], say: 'hi'})).toBe(true);
    expect(takes([prompt('vote', '1')], {moves: [], say: 'hi'}, {}, null)).toBe(false);
  });

  it('asks for the reason first, and only in dev', () => {
    const prompts = [prompt('vote', '1')];
    expect(takes(prompts, {note: 'why', moves: []})).toBe(false);
    expect(takes(prompts, {note: 'why', moves: []}, {note: true})).toBe(true);
    expect(takes(prompts, {moves: []}, {note: true})).toBe(false);
    const {properties} = answerSchema({prompts, talk}, {note: true});
    expect(Object.keys(properties as object)).toEqual(['note', 'say', 'moves']);
  });

  it('to news there is something to say, or nothing (Q85)', () => {
    expect(takes([], {})).toBe(true);
    expect(takes([], {say: 'hi'})).toBe(true);
    expect(takes([], {moves: []})).toBe(false);
    expect(takes([], {}, {}, null)).toBe(true);
  });

  it('is plain JSON Schema of the answer’s fields only', () => {
    const schema = answerSchema(toyRequest());
    expect(JSON.parse(JSON.stringify(schema))).toEqual(schema);
    expect(schema).toEqual({
      type: 'object',
      properties: {
        say: {type: 'string', minLength: 1, maxLength: 500},
        moves: {
          type: 'array',
          items: {
            type: 'object',
            properties: {prompt: {const: 'vote'}, option: {enum: ['1', '2']}},
            required: ['prompt', 'option'],
            additionalProperties: false,
          },
          maxItems: MOVES_MAX,
        },
      },
      required: ['moves'],
      additionalProperties: false,
    });
  });
});
