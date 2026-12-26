import {usageOf, type ChatMessage, type Llm, type Usage} from '@boardless/llm';
import {LlmAnswerError} from './llm.js';

/**
 * How a game's own LLM player asks the model one thing (0.2.0's N8): an answer held to a schema, its `thinking` first
 * and then the task's fields, every one required (the local model skips the rest); and what its words are cut with.
 */

/**
 * One field of a task's schema. A seat is an integer: asked for as a string enum (`"3"`), the fallback server wrote
 * whitespace after `"vote":` until it ran out of tokens, 4 votes in 46 (the model wants a bare number, and the grammar
 * allows it only whitespace).
 */
export type Field =
  | {type: 'string'; maxLength?: number}
  | {type: 'string'; enum: string[]}
  | {type: 'integer'; enum: number[]};

/** The model's answer to one task, its thinking first, and what it cost. */
export interface Asked {
  answer: Record<string, unknown>;
  thinking: string;
  usage?: Usage;
}

/** A task's schema: the thinking, at most this many characters, then the fields. */
export function taskSchema(
  fields: Readonly<Record<string, Field>>,
  thinking: number,
): Record<string, unknown> {
  return {
    type: 'object',
    properties: {thinking: {type: 'string', maxLength: thinking}, ...fields},
    required: ['thinking', ...Object.keys(fields)],
    additionalProperties: false,
  };
}

export interface Task {
  /** The schema's name: letters and underscores. */
  name: string;
  messages: ChatMessage[];
  schema: Record<string, unknown>;
  temperature: number;
  /** Let the model think first too (Q83), with the schema as always; undefined: the server's default. */
  think?: boolean | undefined;
}

/** Asks the model a task and reads its answer; throws a {@link LlmAnswerError} for one that can't be read. */
export async function askTask(
  ctx: {readonly llm?: Llm; readonly signal: AbortSignal},
  task: Task,
): Promise<Asked> {
  if (!ctx.llm) throw new Error('this player needs an LLM');
  const completion = await ctx.llm.complete(
    {
      messages: task.messages,
      response_format: {
        type: 'json_schema',
        json_schema: {name: task.name, strict: true, schema: task.schema},
      },
      temperature: task.temperature,
      max_tokens: task.think ? 3000 : 800,
      ...(task.think === undefined ? {} : {think: task.think}),
    },
    {signal: ctx.signal},
  );
  const content = completion.choices[0]?.message.content;
  if (!content?.trim()) throw new LlmAnswerError('the model answered nothing');
  let answer: unknown;
  try {
    answer = JSON.parse(content);
  } catch {
    throw new LlmAnswerError('the model’s answer is not JSON');
  }
  if (typeof answer !== 'object' || answer === null || Array.isArray(answer)) {
    throw new LlmAnswerError('the model’s answer is not an object');
  }
  const record = answer as Record<string, unknown>;
  const thinking = typeof record.thinking === 'string' ? record.thinking.trim() : '';
  const usage = usageOf(completion);
  return {answer: record, thinking, ...(usage ? {usage} : {})};
}

/** A field's text, trimmed and cut to `max`; '' for anything else. */
export function clip(value: unknown, max: number): string {
  return typeof value === 'string' ? value.trim().slice(0, max).trim() : '';
}

/** Where a sentence ends, in either language. */
const SENTENCE_END = /[。！？!?…]|\.(?=\s|$)/g;

/**
 * Words the table hears, trimmed: within `max`, and when they reach it (the model wrote on until the schema stopped
 * it), cut back to the last sentence that ends past a third of them; else as they are.
 */
export function sentences(value: unknown, max: number): string {
  const text = clip(value, max);
  if (text.length < max - 1) return text;
  let end = -1;
  for (const m of text.matchAll(SENTENCE_END)) end = m.index + m[0].length;
  return end > max / 3 ? text.slice(0, end).trim() : text;
}

/** Words the table hears without the sentences that mustn't be said; '' when none is left. */
export function without(text: string, mustNot: (sentence: string) => boolean): string {
  const parts: string[] = [];
  let from = 0;
  for (const m of text.matchAll(SENTENCE_END)) {
    const end = m.index + m[0].length;
    parts.push(text.slice(from, end));
    from = end;
  }
  parts.push(text.slice(from));
  return parts
    .filter((part) => !mustNot(part))
    .join('')
    .trim();
}
