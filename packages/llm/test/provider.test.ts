import {describe, expect, it} from 'vitest';
import {buildLlm, llmConfig, llmLine, type AppEnv} from '../src/index.js';

// 04 §11.1: the AI service names its LLM in its config; every environment refuses a server that isn't local, and
// staging and prod refuse the mock. Nothing here reaches a server: an `openai` config is read, never called.

const ENVS: AppEnv[] = ['dev', 'staging', 'prod'];
const LOCAL = {
  AI_LLM_PROVIDER: 'openai',
  AI_LLM_BASE_URL: 'http://192.168.1.10:8000/v1',
  AI_LLM_MODEL: 'local-chat',
};

describe('llmConfig: which LLM the keys name', () => {
  it('is none when the provider is unset', () => {
    for (const appEnv of ENVS) expect(llmConfig({}, 'AI_LLM', appEnv)).toBeUndefined();
    expect(llmConfig({AI_LLM_PROVIDER: '  '}, 'AI_LLM', 'prod')).toBeUndefined();
  });

  it('reads a local openai server, with its defaults', () => {
    expect(llmConfig(LOCAL, 'AI_LLM', 'prod')).toEqual({
      provider: 'openai',
      prefix: 'AI_LLM',
      primary: {
        baseUrl: 'http://192.168.1.10:8000/v1',
        model: 'local-chat',
        apiKey: 'not-needed',
        disableThinking: true,
      },
      timeoutMs: 30_000,
      cooldownMs: 60_000,
    });
  });

  it('reads a fallback and the limits', () => {
    const config = llmConfig(
      {
        ...LOCAL,
        AI_LLM_PROVIDER: 'OpenAI',
        AI_LLM_DISABLE_THINKING: 'false',
        AI_LLM_FALLBACK_BASE_URL: 'http://192.168.1.11:8000/v1',
        AI_LLM_FALLBACK_MODEL: 'local-chat',
        AI_LLM_FALLBACK_API_KEY: 'k',
        AI_LLM_TIMEOUT_MS: '45000',
        AI_LLM_FALLBACK_COOLDOWN_MS: '5000',
      },
      'AI_LLM',
      'staging',
    );
    expect(config).toMatchObject({
      provider: 'openai',
      primary: {disableThinking: false},
      fallback: {baseUrl: 'http://192.168.1.11:8000/v1', apiKey: 'k', disableThinking: true},
      timeoutMs: 45_000,
      cooldownMs: 5_000,
    });
  });

  it('refuses a server that is not local, in every environment (Q50, Q69)', () => {
    for (const appEnv of ENVS) {
      expect(() =>
        llmConfig({...LOCAL, AI_LLM_BASE_URL: 'https://api.openai.com/v1'}, 'AI_LLM', appEnv),
      ).toThrow(/Invalid AI_LLM_BASE_URL: api\.openai\.com is not a local address/);
      expect(() =>
        llmConfig(
          {
            ...LOCAL,
            AI_LLM_FALLBACK_BASE_URL: 'https://llm.example.com/v1',
            AI_LLM_FALLBACK_MODEL: 'm',
          },
          'AI_LLM',
          appEnv,
        ),
      ).toThrow(/Invalid AI_LLM_FALLBACK_BASE_URL: llm\.example\.com is not a local address/);
    }
  });

  it('takes the mock in dev and refuses it in staging and prod', () => {
    expect(llmConfig({AI_LLM_PROVIDER: 'mock'}, 'AI_LLM', 'dev')).toEqual({
      provider: 'mock',
      prefix: 'AI_LLM',
    });
    for (const appEnv of ['staging', 'prod'] as const) {
      expect(() => llmConfig({AI_LLM_PROVIDER: 'mock'}, 'AI_LLM', appEnv)).toThrow(
        `Invalid AI_LLM_PROVIDER=mock for APP_ENV=${appEnv}: the mock LLM is for dev and the tests only`,
      );
    }
  });

  it('lets the mock ignore the server keys, so dev switches with the provider alone', () => {
    expect(llmConfig({...LOCAL, AI_LLM_PROVIDER: 'mock'}, 'AI_LLM', 'dev')?.provider).toBe('mock');
  });

  it('fails loud on what it cannot run', () => {
    const cases: Array<[Record<string, string>, RegExp]> = [
      [{AI_LLM_PROVIDER: 'claude'}, /Invalid AI_LLM_PROVIDER: expected one of openai \| mock/],
      [{AI_LLM_PROVIDER: 'openai'}, /set AI_LLM_BASE_URL and AI_LLM_MODEL/],
      [{AI_LLM_BASE_URL: LOCAL.AI_LLM_BASE_URL}, /set AI_LLM_PROVIDER=openai too/],
      [{...LOCAL, AI_LLM_MODEL: ''}, /Invalid AI_LLM_BASE_URL: set AI_LLM_MODEL too/],
      [{AI_LLM_PROVIDER: 'openai', AI_LLM_MODEL: 'm'}, /Invalid AI_LLM_MODEL: set AI_LLM_BASE_URL/],
      [{...LOCAL, AI_LLM_BASE_URL: 'not a url'}, /is not a URL/],
      [{...LOCAL, AI_LLM_BASE_URL: 'ftp://localhost/v1'}, /expected an http/],
      [{...LOCAL, AI_LLM_DISABLE_THINKING: 'ture'}, /Invalid AI_LLM_DISABLE_THINKING/],
      [{...LOCAL, AI_LLM_TIMEOUT_MS: '30s'}, /Invalid AI_LLM_TIMEOUT_MS/],
      [{...LOCAL, AI_LLM_TIMEOUT_MS: '10'}, /from 1000 to 600000/],
      [
        {
          AI_LLM_PROVIDER: 'openai',
          AI_LLM_FALLBACK_BASE_URL: 'http://192.168.1.11:8000/v1',
          AI_LLM_FALLBACK_MODEL: 'm',
        },
        /a fallback needs a primary/,
      ],
    ];
    for (const [env, error] of cases) expect(() => llmConfig(env, 'AI_LLM', 'dev')).toThrow(error);
  });

  it('never repeats a key in its errors or its banner line', () => {
    const env = {...LOCAL, AI_LLM_API_KEY: 'sk-secret', AI_LLM_TIMEOUT_MS: 'x'};
    expect(() => llmConfig(env, 'AI_LLM', 'dev')).toThrow(/^(?!.*sk-secret)/);
    const config = llmConfig({...env, AI_LLM_TIMEOUT_MS: ''}, 'AI_LLM', 'dev');
    expect(llmLine(config)).not.toContain('sk-secret');
    expect(llmLine(config)).toBe(
      'openai local-chat @ http://192.168.1.10:8000/v1, no fallback; 30 s a call',
    );
    expect(llmLine(undefined)).toMatch(/^none/);
    expect(llmLine({provider: 'mock', prefix: 'AI_LLM'})).toMatch(/^mock/);
  });
});

describe('buildLlm', () => {
  it('builds the mock with its seed and script, and says it answers', async () => {
    const provider = buildLlm(
      {provider: 'mock', prefix: 'AI_LLM'},
      {label: 'ai', now: () => 42, mock: {answer: () => 'scripted'}},
    );
    expect(provider.name).toBe('mock');
    expect(provider.models).toEqual({primary: 'mock'});
    expect(provider.health()).toEqual({primary: {ok: true, at: 42}});
    await expect(provider.modelWarnings()).resolves.toEqual([]);
    const answer = await provider.llm.complete({messages: [{role: 'user', content: 'hi'}]});
    expect(answer.choices[0]?.message.content).toBe('scripted');
  });

  it('builds openai behind FailoverLlm without reaching a server', () => {
    const config = llmConfig(
      {
        ...LOCAL,
        AI_LLM_FALLBACK_BASE_URL: 'http://192.168.1.11:8000/v1',
        AI_LLM_FALLBACK_MODEL: 'other',
      },
      'AI_LLM',
      'prod',
    )!;
    const provider = buildLlm(config, {label: 'ai', now: () => 0});
    expect(provider.name).toBe('openai');
    expect(provider.models).toEqual({primary: 'local-chat', fallback: 'other'});
    expect(provider.health()).toEqual({});
  });
});
