import {describe, expect, it} from 'vitest';
import {wordLlmFrom, wordLlmLine} from '../src/words/llm.js';
import {testConfig} from './helpers/config.js';

const primary = {
  baseUrl: 'http://192.168.1.10:8000/v1',
  model: 'local-chat',
  apiKey: 'not-needed',
  disableThinking: true,
};
const fallback = {...primary, baseUrl: 'http://192.168.1.11:8000/v1'};

describe('the word generator’s LLMs from the config (6b, Q50)', () => {
  it('is nothing without a primary: the static list only', () => {
    expect(wordLlmFrom(testConfig(), () => {})).toBeUndefined();
    expect(wordLlmLine(testConfig())).toBe('the static list only (WORDGEN_LLM_BASE_URL unset)');
  });

  it('is the primary with the fallback behind it, and says so on the banner — never a key', () => {
    const config = testConfig({
      wordgenLlm: {...primary, apiKey: 'secret-key'},
      wordgenLlmFallback: fallback,
    });
    const llm = wordLlmFrom(config, () => {})!;
    expect(llm.models).toEqual({primary: 'local-chat', fallback: 'local-chat'});
    expect(llm.primaryDown()).toBe(false);
    const line = wordLlmLine(config);
    expect(line).toBe(
      'LLM local-chat @ http://192.168.1.10:8000/v1, fallback local-chat @ ' +
        'http://192.168.1.11:8000/v1; pool 10 per category and difficulty',
    );
    expect(line).not.toContain('secret-key');
    expect(wordLlmLine(testConfig({wordgenLlm: primary}))).toContain(', no fallback;');
  });
});
