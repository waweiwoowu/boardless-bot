import {existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {afterEach, beforeEach, describe, expect, it} from 'vitest';
import {findWorkspaceRoot, loadEnvFile} from '../src/env.js';

let tmp: string;

beforeEach(() => {
  tmp = mkdtempSync(join(tmpdir(), 'boardless-env-'));
});

afterEach(() => {
  rmSync(tmp, {recursive: true, force: true});
});

/** A fake workspace: `pnpm-workspace.yaml` at the top and the bot's folders below it. */
function workspace(): {root: string; nested: string} {
  const root = join(tmp, 'ws');
  const nested = join(root, 'apps', 'bot', 'src');
  mkdirSync(nested, {recursive: true});
  writeFileSync(join(root, 'pnpm-workspace.yaml'), "packages:\n  - 'apps/*'\n");
  return {root, nested};
}

describe('findWorkspaceRoot', () => {
  it('walks up to the folder holding pnpm-workspace.yaml', () => {
    const {root, nested} = workspace();
    expect(findWorkspaceRoot(nested)).toBe(root);
    expect(findWorkspaceRoot(root)).toBe(root);
  });

  it('returns undefined when no folder above has one', () => {
    expect(findWorkspaceRoot(tmp)).toBeUndefined();
  });

  it('finds this repo from the module itself, whatever the cwd', () => {
    const root = findWorkspaceRoot();
    expect(root).toBeDefined();
    expect(existsSync(join(root!, 'apps', 'bot', 'package.json'))).toBe(true);
  });
});

describe('loadEnvFile', () => {
  it('reads no file it wasn’t given: a .env at the root, with its token, stays unread', () => {
    const {root} = workspace();
    writeFileSync(join(root, '.env'), 'TELEGRAM_BOT_TOKEN=a-token\n');
    const env: NodeJS.ProcessEnv = {ENV_FILE: '  '};
    expect(loadEnvFile({root, env})).toEqual({root, file: undefined});
    expect(env).toEqual({ENV_FILE: '  '});
  });

  it('loads the file ENV_FILE names into the target, and never overrides a variable that is already set', () => {
    const {root} = workspace();
    writeFileSync(join(root, 'my.env'), 'FROM_FILE=file\nALREADY_SET=file\n');
    const env: NodeJS.ProcessEnv = {ENV_FILE: 'my.env', ALREADY_SET: 'shell'};
    expect(loadEnvFile({root, env})).toEqual({root, file: join(root, 'my.env')});
    expect(env.FROM_FILE).toBe('file');
    // compose `environment:` and the shell must win over the file.
    expect(env.ALREADY_SET).toBe('shell');
  });

  it('keeps that rule even when the shell sets DOTENV_OVERRIDE (dotenv ≥18 reads it as a default)', () => {
    const {root} = workspace();
    writeFileSync(join(root, 'my.env'), 'ALREADY_SET=file\n');
    const saved = process.env.DOTENV_OVERRIDE;
    process.env.DOTENV_OVERRIDE = 'true';
    try {
      const env: NodeJS.ProcessEnv = {ENV_FILE: 'my.env', ALREADY_SET: 'shell'};
      loadEnvFile({root, env});
      expect(env.ALREADY_SET).toBe('shell');
    } finally {
      if (saved === undefined) delete process.env.DOTENV_OVERRIDE;
      else process.env.DOTENV_OVERRIDE = saved;
    }
  });

  it('writes only into the target it is given (the tests never see a real env file)', () => {
    const {root} = workspace();
    writeFileSync(join(root, 'my.env'), 'BOARDLESS_ENV_TEST_ONLY=1\n');
    loadEnvFile({root, env: {ENV_FILE: 'my.env'}});
    expect(process.env.BOARDLESS_ENV_TEST_ONLY).toBeUndefined();
  });

  it('takes ENV_FILE relative to the root, or absolute', () => {
    const {root} = workspace();
    writeFileSync(join(root, '.env.staging'), 'WHICH=staging\n');
    const relative: NodeJS.ProcessEnv = {ENV_FILE: '.env.staging'};
    expect(loadEnvFile({root, env: relative}).file).toBe(join(root, '.env.staging'));
    expect(relative.WHICH).toBe('staging');

    const elsewhere = join(tmp, 'elsewhere.env');
    writeFileSync(elsewhere, 'WHICH=absolute\n');
    const absolute: NodeJS.ProcessEnv = {ENV_FILE: elsewhere};
    expect(loadEnvFile({root, env: absolute}).file).toBe(elsewhere);
    expect(absolute.WHICH).toBe('absolute');
  });

  it('fails loudly when the file ENV_FILE names is missing', () => {
    const {root} = workspace();
    expect(() => loadEnvFile({root, env: {ENV_FILE: '.env.nope'}})).toThrow(
      /ENV_FILE=\.env\.nope not found/,
    );
  });
});
