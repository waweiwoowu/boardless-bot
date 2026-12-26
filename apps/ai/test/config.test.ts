import {mkdtempSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {describe, expect, it} from 'vitest';
import {loadConfig} from '../src/config.js';
import {ARENA_ENV_FILE, loadEnvFile} from '../src/env.js';

// The service's own config (04 §11, §11.1): fail loud on what no environment may run.

describe('loadConfig', () => {
  it('defaults to dev on 8091 with no LLM', () => {
    expect(loadConfig({})).toEqual({appEnv: 'dev', port: 8091, llm: undefined});
  });

  it('reads the environment, the port and the LLM', () => {
    const config = loadConfig({
      APP_ENV: 'prod',
      AI_PORT: '9000',
      AI_LLM_PROVIDER: 'openai',
      AI_LLM_BASE_URL: 'http://192.168.1.10:8000/v1',
      AI_LLM_MODEL: 'local-chat',
    });
    expect(config).toMatchObject({appEnv: 'prod', port: 9000, llm: {provider: 'openai'}});
  });

  it('refuses a non-local openai at boot in every environment, and the mock in staging and prod (04 §11.1)', () => {
    for (const APP_ENV of ['dev', 'staging', 'prod']) {
      expect(() =>
        loadConfig({
          APP_ENV,
          AI_LLM_PROVIDER: 'openai',
          AI_LLM_BASE_URL: 'https://api.anthropic.com/v1',
          AI_LLM_MODEL: 'any',
        }),
      ).toThrow(/Invalid AI_LLM_BASE_URL: api\.anthropic\.com is not a local address/);
      const mock = () => loadConfig({APP_ENV, AI_LLM_PROVIDER: 'mock'});
      if (APP_ENV === 'dev') expect(mock().llm).toEqual({provider: 'mock', prefix: 'AI_LLM'});
      else expect(mock).toThrow(`Invalid AI_LLM_PROVIDER=mock for APP_ENV=${APP_ENV}`);
    }
  });

  it('fails loud on a value it can’t read', () => {
    expect(() => loadConfig({APP_ENV: 'production'})).toThrow(/Invalid APP_ENV/);
    expect(() => loadConfig({AI_PORT: '80x'})).toThrow(/Invalid AI_PORT/);
    expect(() => loadConfig({AI_PORT: '0'})).toThrow(/Invalid AI_PORT/);
  });
});

describe('loadEnvFile: only a file it is given', () => {
  const root = () => {
    const dir = mkdtempSync(join(tmpdir(), 'ai-env-'));
    writeFileSync(join(dir, '.env.staging'), 'TELEGRAM_BOT_TOKEN=the-bots-token\n');
    writeFileSync(join(dir, '.env.ai.staging'), 'AI_LLM_PROVIDER=openai\n');
    writeFileSync(join(dir, 'other.env'), 'AI_PORT=9200\n');
    return dir;
  };

  it('reads none for the service, whose env compose gives', () => {
    const env: NodeJS.ProcessEnv = {};
    expect(loadEnvFile({root: root(), env}).file).toBeUndefined();
    expect(env).toEqual({});
  });

  it('reads staging’s for the arena, unless AI_ENV_FILE names another', () => {
    const dir = root();
    const env: NodeJS.ProcessEnv = {};
    expect(loadEnvFile({root: dir, env, file: ARENA_ENV_FILE}).file).toBe(
      join(dir, '.env.ai.staging'),
    );
    expect(env).toEqual({AI_LLM_PROVIDER: 'openai'});
    const named = {AI_ENV_FILE: 'other.env'};
    expect(loadEnvFile({root: dir, env: named, file: ARENA_ENV_FILE}).file).toBe(
      join(dir, 'other.env'),
    );
  });

  it('reads AI_ENV_FILE instead, never overriding what is set, and fails on a file it names that is missing', () => {
    const dir = root();
    const env: NodeJS.ProcessEnv = {AI_ENV_FILE: 'other.env', APP_ENV: 'staging'};
    loadEnvFile({root: dir, env});
    expect(env).toMatchObject({AI_PORT: '9200', APP_ENV: 'staging'});
    expect(() => loadEnvFile({root: dir, env: {AI_ENV_FILE: 'nope.env'}})).toThrow(
      /AI_ENV_FILE=nope\.env not found/,
    );
  });

  it('says where it looked when the arena’s file is missing, which is no error', () => {
    const empty = mkdtempSync(join(tmpdir(), 'ai-env-'));
    expect(loadEnvFile({root: empty, env: {}, file: ARENA_ENV_FILE})).toEqual({
      root: empty,
      file: undefined,
      lookedFor: join(empty, '.env.ai.staging'),
    });
  });
});
