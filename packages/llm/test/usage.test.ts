import {describe, expect, it} from 'vitest';
import {addUsage, usageOf} from '../src/index.js';

// Q83's `usage`: what a completion cost, in the server's own words. The owner's vLLM servers reported, on 2026-12-05,
// `prompt_tokens` and `completion_tokens`, `prompt_tokens_details: null`, and one of the two `reasoning_tokens`.

describe('usageOf', () => {
  it('reads input and output, and the cache and the thinking when they are reported', () => {
    expect(usageOf({usage: {prompt_tokens: 120, completion_tokens: 30}})).toEqual({
      input: 120,
      output: 30,
    });
    expect(
      usageOf({
        usage: {
          prompt_tokens: 120,
          completion_tokens: 250,
          prompt_tokens_details: {cached_tokens: 96},
          completion_tokens_details: {reasoning_tokens: 212},
        },
      }),
    ).toEqual({input: 120, output: 250, cached: 96, reasoning: 212});
  });

  it('is undefined when the server reports nothing', () => {
    expect(usageOf({})).toBeUndefined();
    expect(usageOf({usage: null})).toBeUndefined();
    expect(usageOf({usage: {prompt_tokens: null, prompt_tokens_details: null}})).toBeUndefined();
  });

  it('ignores what isn’t a count', () => {
    expect(
      usageOf({
        usage: {
          prompt_tokens: 10,
          completion_tokens: -1,
          prompt_tokens_details: {cached_tokens: Number.NaN},
        },
      }),
    ).toEqual({input: 10, output: 0});
  });
});

describe('addUsage', () => {
  it('adds two costs, keeping a part either one reported', () => {
    expect(addUsage({input: 1, output: 2}, {input: 10, output: 20, cached: 5})).toEqual({
      input: 11,
      output: 22,
      cached: 5,
    });
    expect(addUsage(undefined, {input: 1, output: 1})).toEqual({input: 1, output: 1});
    expect(addUsage({input: 1, output: 1}, undefined)).toEqual({input: 1, output: 1});
    expect(addUsage(undefined, undefined)).toBeUndefined();
  });
});
