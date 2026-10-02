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
  it('loads <root>/.env into the target, and never overrides a variable that is already set', () => {
    const {root} = workspace();
    writeFileSync(join(root, '.env'), 'FROM_FILE=file\nALREADY_SET=file\n');
    const env: NodeJS.ProcessEnv = {ALREADY_SET: 'shell'};
    const result = loadEnvFile({root, env});
    expect(result).toEqual({root, file: join(root, '.env'), lookedFor: join(root, '.env')});
    expect(env.FROM_FILE).toBe('file');
    // compose `environment:`, a `set X=…` in a .bat and CI secrets must win over the file.
    expect(env.ALREADY_SET).toBe('shell');
  });

  it('keeps that rule even when the shell sets DOTENV_OVERRIDE (dotenv ≥18 reads it as a default)', () => {
    const {root} = workspace();
    writeFileSync(join(root, '.env'), 'ALREADY_SET=file\n');
    const saved = process.env.DOTENV_OVERRIDE;
    process.env.DOTENV_OVERRIDE = 'true';
    try {
      const env: NodeJS.ProcessEnv = {ALREADY_SET: 'shell'};
      loadEnvFile({root, env});
      expect(env.ALREADY_SET).toBe('shell');
    } finally {
      if (saved === undefined) delete process.env.DOTENV_OVERRIDE;
      else process.env.DOTENV_OVERRIDE = saved;
    }
  });

  it('writes only into the target it is given (the tests never see a real .env)', () => {
    const {root} = workspace();
    writeFileSync(join(root, '.env'), 'BOARDLESS_ENV_TEST_ONLY=1\n');
    loadEnvFile({root, env: {}});
    expect(process.env.BOARDLESS_ENV_TEST_ONLY).toBeUndefined();
  });

  it('treats a missing .env as normal (Docker has none) and says where it looked', () => {
    const {root} = workspace();
    const env: NodeJS.ProcessEnv = {};
    expect(loadEnvFile({root, env})).toEqual({
      root,
      file: undefined,
      lookedFor: join(root, '.env'),
    });
    expect(env).toEqual({});
  });

  it('honours ENV_FILE, relative to the root or absolute', () => {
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

  it('fails loudly when an ENV_FILE that was asked for is missing', () => {
    const {root} = workspace();
    expect(() => loadEnvFile({root, env: {ENV_FILE: '.env.nope'}})).toThrow(
      /ENV_FILE=\.env\.nope not found/,
    );
  });
});
