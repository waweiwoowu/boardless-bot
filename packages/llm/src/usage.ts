import type {LlmCompletion} from './failover.js';

/**
 * What a call cost, in tokens (Q83: `usage` on a completion): what was read, what was written and — when the server
 * reports them — how much of the input its prefix cache served and how much of the output was thinking. The owner's
 * vLLM servers report input and output; one of the two also the thinking (2026-12-05), neither the cache yet.
 */
export interface Usage {
  input: number;
  output: number;
  /** Input tokens the server's prefix cache served: only when it says. */
  cached?: number;
  /** Output tokens spent thinking (`think`): only when it says. */
  reasoning?: number;
}

const count = (n: number | null | undefined): number | undefined =>
  typeof n === 'number' && Number.isFinite(n) && n >= 0 ? n : undefined;

/** A completion's cost, or undefined when the server reported none. */
export function usageOf(completion: Pick<LlmCompletion, 'usage'>): Usage | undefined {
  const u = completion.usage;
  if (!u) return undefined;
  const input = count(u.prompt_tokens);
  const output = count(u.completion_tokens);
  if (input === undefined && output === undefined) return undefined;
  const cached = count(u.prompt_tokens_details?.cached_tokens);
  const reasoning = count(u.completion_tokens_details?.reasoning_tokens);
  return {
    input: input ?? 0,
    output: output ?? 0,
    ...(cached === undefined ? {} : {cached}),
    ...(reasoning === undefined ? {} : {reasoning}),
  };
}

/** Two costs added up; a part either one reported stays, summed. */
export function addUsage(a: Usage | undefined, b: Usage | undefined): Usage | undefined {
  if (!a) return b;
  if (!b) return a;
  const sum = (x: number | undefined, y: number | undefined) =>
    x === undefined && y === undefined ? undefined : (x ?? 0) + (y ?? 0);
  const cached = sum(a.cached, b.cached);
  const reasoning = sum(a.reasoning, b.reasoning);
  return {
    input: a.input + b.input,
    output: a.output + b.output,
    ...(cached === undefined ? {} : {cached}),
    ...(reasoning === undefined ? {} : {reasoning}),
  };
}
