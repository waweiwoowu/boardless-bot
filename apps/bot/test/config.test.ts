import type {PathLike} from 'node:fs';
import {resolve} from 'node:path';
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import {loadConfig} from '../src/config.js';
import {findWorkspaceRoot} from '../src/env.js';

// The container heuristic also looks for /.dockerenv, which exists whenever the suite itself runs in a container
// (`docker run node:24 pnpm -r test`, a devcontainer, a container CI job). Each test decides it instead.
const host = vi.hoisted(() => ({dockerenv: false}));
vi.mock('node:fs', async (importOriginal) => {
  const fs = await importOriginal<typeof import('node:fs')>();
  return {
    ...fs,
    existsSync: (p: PathLike) => (p === '/.dockerenv' ? host.dockerenv : fs.existsSync(p)),
  };
});

// loadConfig reads process.env at call time and never loads a file (the entrypoints call loadEnvFile first), so
// the developer's .env can't leak in. Snapshot + wipe the vars this suite touches so the shell's can't either.
const KEYS = [
  'APP_ENV',
  'DATA_DIR',
  'DEFAULT_LANG',
  'ENV_FILE',
  'HEALTH_PORT',
  'OWNER_TELEGRAM_ID',
  'TELEGRAM_BLOCKED_TELEGRAM_IDS',
  'TELEGRAM_BOT_TOKEN',
  'TZ',
  'WHITELIST_ENABLED',
  'TABLE_CODE_DIGITS',
  'TABLE_IDLE_CLOSE_MINUTES',
  'GAME_IDLE_ABORT_HOURS',
  'DEV_FAKE_PLAYERS',
  'OUTBOX_MAX_CALLS_PER_SEC',
  'BACKUP_KEEP_DAYS',
  'WORDGEN_LLM_BASE_URL',
  'WORDGEN_LLM_MODEL',
  'WORDGEN_LLM_API_KEY',
  'WORDGEN_LLM_DISABLE_THINKING',
  'WORDGEN_LLM_FALLBACK_BASE_URL',
  'WORDGEN_LLM_FALLBACK_MODEL',
  'WORDGEN_LLM_FALLBACK_API_KEY',
  'WORDGEN_LLM_FALLBACK_DISABLE_THINKING',
  'WORDGEN_LLM_TIMEOUT_MS',
  'WORDGEN_LLM_FALLBACK_COOLDOWN_MS',
  'WORDGEN_POOL_TARGET',
  'HEARTBEAT_URL',
  'HEARTBEAT_INTERVAL_SECONDS',
  'AI_SERVICE_URL',
  'AI_TIMEOUT_MS',
  'AI_MAX_CONCURRENT',
  'AI_THINK_MS',
  'AI_MAX_SEATS',
];

let saved: Record<string, string | undefined>;

beforeEach(() => {
  saved = Object.fromEntries(KEYS.map((k) => [k, process.env[k]]));
  for (const k of KEYS) delete process.env[k];
  // Neutralize the container heuristic so appEnv defaults to 'dev' on any host: no /.dockerenv, no DATA_DIR=/data.
  host.dockerenv = false;
  process.env.DATA_DIR = './data';
});

afterEach(() => {
  for (const k of KEYS) {
    if (saved[k] === undefined) delete process.env[k];
    else process.env[k] = saved[k];
  }
});

// A root that only exists as a string: loadConfig resolves paths against it but never touches the disk.
const ROOT = resolve('/tmp/boardless-config-root');

describe('loadConfig — profile', () => {
  it('defaults to dev when APP_ENV is unset and not containerized', () => {
    expect(loadConfig().appEnv).toBe('dev');
  });

  it('honours an explicit APP_ENV=prod, and staging', () => {
    process.env.APP_ENV = 'prod';
    expect(loadConfig().appEnv).toBe('prod');
    process.env.APP_ENV = 'Staging ';
    expect(loadConfig().appEnv).toBe('staging');
  });

  it('rejects an APP_ENV typo instead of guessing a profile', () => {
    process.env.APP_ENV = 'production';
    expect(() => loadConfig()).toThrow(/Invalid APP_ENV: expected one of dev \| staging \| prod/);
  });

  it('infers prod from DATA_DIR=/data when APP_ENV is unset (in a Linux container)', () => {
    process.env.DATA_DIR = '/data';
    expect(loadConfig({platform: 'linux'}).appEnv).toBe('prod');
  });

  it('infers prod from /.dockerenv when APP_ENV is unset, but never on Windows', () => {
    host.dockerenv = true;
    expect(loadConfig({platform: 'linux'}).appEnv).toBe('prod');
    expect(loadConfig({platform: 'win32'}).appEnv).toBe('dev');
  });

  it('never infers prod on Windows, where /data is C:\\data and not the volume', () => {
    process.env.DATA_DIR = '/data';
    // Not prod, so it is dev, so the Windows guard below refuses the path.
    expect(() => loadConfig({platform: 'win32'})).toThrow(/DATA_DIR=\/data/);
  });
});

describe('loadConfig — paths', () => {
  beforeEach(() => {
    delete process.env.DATA_DIR;
  });

  it('dev: <root>/data', () => {
    const c = loadConfig({root: ROOT, platform: 'linux'});
    expect(c.appEnv).toBe('dev');
    expect(c.dataDir).toBe(resolve(ROOT, 'data'));
  });

  it('staging and prod: the /data volume', () => {
    for (const env of ['staging', 'prod']) {
      process.env.APP_ENV = env;
      expect(loadConfig({root: ROOT, platform: 'linux'}).dataDir).toBe('/data');
    }
  });

  it('with no root given, anchors to the workspace root (where this repo is), not the cwd', () => {
    const repo = findWorkspaceRoot()!;
    expect(loadConfig({platform: 'linux'}).dataDir).toBe(resolve(repo, 'data'));
  });

  it('ART_DIR (Q31): <root>/art in dev, /art in the container, a relative one against the root', () => {
    try {
      expect(loadConfig({root: ROOT, platform: 'linux'}).artDir).toBe(resolve(ROOT, 'art'));
      process.env.APP_ENV = 'prod';
      expect(loadConfig({root: ROOT, platform: 'linux'}).artDir).toBe('/art');
      delete process.env.APP_ENV;
      process.env.ART_DIR = './pictures';
      expect(loadConfig({root: ROOT, platform: 'linux'}).artDir).toBe(resolve(ROOT, 'pictures'));
    } finally {
      delete process.env.APP_ENV;
      delete process.env.ART_DIR;
    }
  });

  it('resolves a relative DATA_DIR against the root, and keeps an absolute one', () => {
    process.env.DATA_DIR = './somewhere/data';
    expect(loadConfig({root: ROOT}).dataDir).toBe(resolve(ROOT, 'somewhere', 'data'));
    process.env.DATA_DIR = resolve('/srv/boardless');
    expect(loadConfig({root: ROOT}).dataDir).toBe(resolve('/srv/boardless'));
  });
});

describe('loadConfig — the Windows /data guard (dev only)', () => {
  it('refuses a drive-less rooted DATA_DIR in dev on Windows, and says why', () => {
    process.env.APP_ENV = 'dev';
    for (const bad of ['/data', '\\data']) {
      process.env.DATA_DIR = bad;
      expect(() => loadConfig({platform: 'win32'})).toThrow(/root of the current drive/);
    }
  });

  it('accepts a drive path, a UNC share and a relative path on Windows', () => {
    process.env.APP_ENV = 'dev';
    for (const ok of ['C:\\boardless\\data', '\\\\server\\share\\data', './data']) {
      process.env.DATA_DIR = ok;
      expect(() => loadConfig({platform: 'win32'})).not.toThrow();
    }
  });

  it('leaves /data alone elsewhere: a Linux dev host has a real /data (index.ts warns)', () => {
    process.env.APP_ENV = 'dev';
    process.env.DATA_DIR = '/data';
    expect(loadConfig({platform: 'linux'}).dataDir).toBe('/data');
  });
});

describe('loadConfig — Telegram and access', () => {
  it('has no token, no owner, nobody blocked and no gate by default', () => {
    const c = loadConfig();
    expect(c.telegramBotToken).toBeUndefined();
    expect(c.ownerTelegramId).toBeUndefined();
    expect(c.blockedTelegramIds).toEqual([]);
    expect(c.whitelistEnabled).toBe(false);
  });

  it('trims the token and treats a blank one as unset', () => {
    process.env.TELEGRAM_BOT_TOKEN = ' 123:abc ';
    expect(loadConfig().telegramBotToken).toBe('123:abc');
    process.env.TELEGRAM_BOT_TOKEN = '   ';
    expect(loadConfig().telegramBotToken).toBeUndefined();
  });

  it('reads the owner id, and refuses one that is not a positive whole number', () => {
    process.env.OWNER_TELEGRAM_ID = ' 999 ';
    expect(loadConfig().ownerTelegramId).toBe(999);
    for (const bad of ['abc', '12x', '-5', '0', '1.5']) {
      process.env.OWNER_TELEGRAM_ID = bad;
      expect(() => loadConfig()).toThrow(/Invalid id in OWNER_TELEGRAM_ID/);
    }
  });

  it('parses TELEGRAM_BLOCKED_TELEGRAM_IDS into unique ids (comma/space separated)', () => {
    process.env.TELEGRAM_BLOCKED_TELEGRAM_IDS = '111, 222 333 111';
    expect(loadConfig().blockedTelegramIds).toEqual([111, 222, 333]);
    process.env.TELEGRAM_BLOCKED_TELEGRAM_IDS = '111, @spammer';
    expect(() => loadConfig()).toThrow(/Invalid id in TELEGRAM_BLOCKED_TELEGRAM_IDS: "@spammer"/);
  });

  it('switches the whitelist gate on and off, and fails on a typo instead of leaving it open', () => {
    for (const v of ['true', '1', 'yes', 'on', 'TRUE']) {
      process.env.WHITELIST_ENABLED = v;
      expect(loadConfig().whitelistEnabled).toBe(true);
    }
    for (const v of ['false', '0', 'no', 'off']) {
      process.env.WHITELIST_ENABLED = v;
      expect(loadConfig().whitelistEnabled).toBe(false);
    }
    process.env.WHITELIST_ENABLED = 'ture';
    expect(() => loadConfig()).toThrow(/Invalid WHITELIST_ENABLED: expected true or false/);
  });
});

describe('loadConfig — process settings', () => {
  it('defaults to /health on 8090, Taipei time and 繁體中文', () => {
    const c = loadConfig();
    // Not 8080: another bot's dev instance already listens there on the owner's PC.
    expect(c.healthPort).toBe(8090);
    expect(c.tz).toBe('Asia/Taipei');
    expect(c.defaultLang).toBe('zh');
  });

  it('takes a HEALTH_PORT, and refuses one that is not a port number', () => {
    process.env.HEALTH_PORT = '18090';
    expect(loadConfig().healthPort).toBe(18090);
    for (const bad of ['80x', '8.5', '-1', '70000', 'auto']) {
      process.env.HEALTH_PORT = bad;
      expect(() => loadConfig()).toThrow(/Invalid HEALTH_PORT/);
    }
  });

  it('takes a TZ the runtime knows, and refuses one it does not', () => {
    process.env.TZ = 'Europe/Berlin';
    expect(loadConfig().tz).toBe('Europe/Berlin');
    process.env.TZ = 'Asia/Taipie';
    expect(() => loadConfig()).toThrow(/Invalid TZ: "Asia\/Taipie" is not a time zone/);
  });

  it('takes DEFAULT_LANG=en, and refuses a language the bot does not speak', () => {
    process.env.DEFAULT_LANG = 'EN';
    expect(loadConfig().defaultLang).toBe('en');
    process.env.DEFAULT_LANG = 'ja';
    expect(() => loadConfig()).toThrow(/Invalid DEFAULT_LANG: expected one of zh \| en/);
  });
});

describe('loadConfig — operations (P3)', () => {
  it('keeps nightly backups 14 days by default, takes 1–365, and refuses the rest', () => {
    expect(loadConfig().backupKeepDays).toBe(14);
    process.env.BACKUP_KEEP_DAYS = '30';
    expect(loadConfig().backupKeepDays).toBe(30);
    for (const value of ['0', '366', '7d', '-1']) {
      process.env.BACKUP_KEEP_DAYS = value;
      expect(() => loadConfig(), value).toThrow(/Invalid BACKUP_KEEP_DAYS/);
    }
  });
});

describe('loadConfig — tables and games (P1)', () => {
  it('defaults: 4-digit codes, idle tables close after 120 min, idle games end after 12 h, 25 calls/s', () => {
    const c = loadConfig();
    expect(c.tableCodeDigits).toBe(4);
    expect(c.tableIdleCloseMinutes).toBe(120);
    expect(c.gameIdleAbortHours).toBe(12);
    expect(c.outboxMaxCallsPerSec).toBe(25);
  });

  it('takes values in range, and refuses the rest instead of guessing', () => {
    process.env.TABLE_CODE_DIGITS = '5';
    process.env.TABLE_IDLE_CLOSE_MINUTES = '30';
    process.env.GAME_IDLE_ABORT_HOURS = '24';
    process.env.OUTBOX_MAX_CALLS_PER_SEC = '10';
    expect(loadConfig()).toMatchObject({
      tableCodeDigits: 5,
      tableIdleCloseMinutes: 30,
      gameIdleAbortHours: 24,
      outboxMaxCallsPerSec: 10,
    });
    const bad: Array<[string, string]> = [
      ['TABLE_CODE_DIGITS', '3'],
      ['TABLE_CODE_DIGITS', '7'],
      ['TABLE_IDLE_CLOSE_MINUTES', '4'],
      ['GAME_IDLE_ABORT_HOURS', '0'],
      ['GAME_IDLE_ABORT_HOURS', '12h'],
      ['OUTBOX_MAX_CALLS_PER_SEC', '31'],
    ];
    for (const [key, value] of bad) {
      const saved = process.env[key];
      process.env[key] = value;
      expect(() => loadConfig(), `${key}=${value}`).toThrow(new RegExp(`Invalid ${key}`));
      process.env[key] = saved;
    }
  });

  it('turns the dev tools on in dev and off elsewhere by default', () => {
    expect(loadConfig().devFakePlayers).toBe(true);
    process.env.APP_ENV = 'staging';
    expect(loadConfig().devFakePlayers).toBe(false);
    process.env.DEV_FAKE_PLAYERS = 'true';
    expect(loadConfig().devFakePlayers).toBe(true);
    process.env.APP_ENV = 'prod';
    process.env.DEV_FAKE_PLAYERS = '';
    expect(loadConfig().devFakePlayers).toBe(false);
  });

  it('refuses DEV_FAKE_PLAYERS=true in prod: the dev tools never run there (01 L16)', () => {
    process.env.APP_ENV = 'prod';
    process.env.DEV_FAKE_PLAYERS = 'true';
    expect(() => loadConfig()).toThrow(/Invalid DEV_FAKE_PLAYERS=true for APP_ENV=prod/);
    process.env.DEV_FAKE_PLAYERS = 'ture';
    expect(() => loadConfig()).toThrow(/Invalid DEV_FAKE_PLAYERS/);
  });
});

describe('loadConfig — the word generator (P6b): local LLMs only (Q50)', () => {
  const both = () => {
    process.env.WORDGEN_LLM_BASE_URL = 'http://192.168.1.10:8000/v1';
    process.env.WORDGEN_LLM_MODEL = 'local-chat';
    process.env.WORDGEN_LLM_FALLBACK_BASE_URL = 'http://192.168.1.11:8000/v1';
    process.env.WORDGEN_LLM_FALLBACK_MODEL = 'local-chat';
  };

  it('is off without a base URL: the static list only, with its defaults', () => {
    expect(loadConfig()).toMatchObject({
      wordgenLlm: undefined,
      wordgenLlmFallback: undefined,
      wordgenLlmTimeoutMs: 60_000,
      wordgenLlmFallbackCooldownMs: 60_000,
      wordgenPoolTarget: 10,
    });
  });

  it('reads the owner’s primary and fallback, thinking off for both by default (Qwen3, 01 L18)', () => {
    both();
    expect(loadConfig()).toMatchObject({
      wordgenLlm: {
        baseUrl: 'http://192.168.1.10:8000/v1',
        model: 'local-chat',
        apiKey: 'not-needed',
        disableThinking: true,
      },
      wordgenLlmFallback: {
        baseUrl: 'http://192.168.1.11:8000/v1',
        model: 'local-chat',
        apiKey: 'not-needed',
        disableThinking: true,
      },
    });
    process.env.WORDGEN_LLM_FALLBACK_DISABLE_THINKING = 'false';
    process.env.WORDGEN_LLM_TIMEOUT_MS = '30000';
    process.env.WORDGEN_POOL_TARGET = '0';
    expect(loadConfig()).toMatchObject({
      wordgenLlmFallback: {disableThinking: false},
      wordgenLlmTimeoutMs: 30_000,
      wordgenPoolTarget: 0,
    });
  });

  it('refuses an address that isn’t local: no prompt leaves the network', () => {
    for (const url of [
      'https://api.openai.com/v1',
      'http://8.8.8.8:8000/v1',
      'http://172.32.0.1/v1',
      'http://gpu.example.com/v1',
    ]) {
      process.env.WORDGEN_LLM_BASE_URL = url;
      process.env.WORDGEN_LLM_MODEL = 'm';
      expect(() => loadConfig(), url).toThrow(
        /Invalid WORDGEN_LLM_BASE_URL: .* is not a local address/,
      );
    }
    both();
    process.env.WORDGEN_LLM_FALLBACK_BASE_URL = 'https://api.example.ai/v1';
    expect(() => loadConfig()).toThrow(/Invalid WORDGEN_LLM_FALLBACK_BASE_URL: api\.example\.ai/);
  });

  it('refuses a URL without its model, a model without its URL, a fallback without a primary, and a bad URL', () => {
    process.env.WORDGEN_LLM_BASE_URL = 'http://192.168.1.10:8000/v1';
    expect(() => loadConfig()).toThrow(/Invalid WORDGEN_LLM_BASE_URL: set WORDGEN_LLM_MODEL too/);
    delete process.env.WORDGEN_LLM_BASE_URL;
    process.env.WORDGEN_LLM_MODEL = 'local-chat';
    expect(() => loadConfig()).toThrow(/Invalid WORDGEN_LLM_MODEL: set WORDGEN_LLM_BASE_URL too/);
    delete process.env.WORDGEN_LLM_MODEL;
    process.env.WORDGEN_LLM_FALLBACK_BASE_URL = 'http://192.168.1.11:8000/v1';
    process.env.WORDGEN_LLM_FALLBACK_MODEL = 'local-chat';
    expect(() => loadConfig()).toThrow(/a fallback needs a primary/);
    delete process.env.WORDGEN_LLM_FALLBACK_BASE_URL;
    delete process.env.WORDGEN_LLM_FALLBACK_MODEL;
    process.env.WORDGEN_LLM_BASE_URL = '192.168.1.10:8000';
    process.env.WORDGEN_LLM_MODEL = 'm';
    expect(() => loadConfig()).toThrow(/Invalid WORDGEN_LLM_BASE_URL/);
    process.env.WORDGEN_LLM_BASE_URL = 'ftp://192.168.1.10/v1';
    expect(() => loadConfig()).toThrow(/expected an http:\/\/ or https:\/\/ URL/);
  });

  it('refuses a pool target or a timeout out of range', () => {
    for (const [key, value] of [
      ['WORDGEN_POOL_TARGET', '101'],
      ['WORDGEN_POOL_TARGET', 'ten'],
      ['WORDGEN_LLM_TIMEOUT_MS', '100'],
      ['WORDGEN_LLM_FALLBACK_COOLDOWN_MS', '0'],
    ] as const) {
      process.env[key] = value;
      expect(() => loadConfig(), `${key}=${value}`).toThrow(new RegExp(`Invalid ${key}`));
      delete process.env[key];
    }
  });

  it('has no heartbeat by default; reads its URL and interval, and refuses a bad one without repeating it', () => {
    expect(loadConfig()).toMatchObject({heartbeatUrl: undefined, heartbeatIntervalSeconds: 60});
    process.env.HEARTBEAT_URL = ' https://hc-ping.com/0f3c-secret ';
    process.env.HEARTBEAT_INTERVAL_SECONDS = '120';
    expect(loadConfig()).toMatchObject({
      heartbeatUrl: 'https://hc-ping.com/0f3c-secret',
      heartbeatIntervalSeconds: 120,
    });
    for (const [key, value] of [
      ['HEARTBEAT_URL', 'hc-ping.com/0f3c-secret'],
      ['HEARTBEAT_URL', 'ftp://hc-ping.com/0f3c-secret'],
      // Plain http: a response anyone on the path could write, decoded by Node's fetch (the runtime CVEs).
      ['HEARTBEAT_URL', 'http://hc-ping.com/0f3c-secret'],
      ['HEARTBEAT_INTERVAL_SECONDS', '10'],
    ] as const) {
      process.env[key] = value;
      expect(() => loadConfig(), `${key}=${value}`).toThrow(new RegExp(`Invalid ${key}`));
      try {
        loadConfig();
      } catch (err) {
        expect(String(err)).not.toContain('0f3c-secret');
      }
      process.env.HEARTBEAT_URL = 'https://hc-ping.com/0f3c-secret';
      process.env.HEARTBEAT_INTERVAL_SECONDS = '120';
    }
  });
});

describe('loadConfig — AI players (0.2.0’s N6b): a local service only (Q69)', () => {
  it('has no AI service by default, and the defaults of 04 §9', () => {
    expect(loadConfig()).toMatchObject({
      aiServiceUrl: undefined,
      aiTimeoutMs: 30_000,
      aiMaxConcurrent: 4,
      aiThinkMs: [3_000, 9_000],
      aiMaxSeats: 12,
    });
  });

  it('reads the service’s address on this machine or network — a compose service’s name too — and its limits', () => {
    for (const url of [
      'http://127.0.0.1:18100',
      'http://localhost:8100',
      'http://192.168.1.10:8100',
      'http://boardless-ai:8100',
    ]) {
      process.env.AI_SERVICE_URL = url;
      expect(loadConfig().aiServiceUrl, url).toBe(url);
    }
    process.env.AI_TIMEOUT_MS = '20000';
    process.env.AI_MAX_CONCURRENT = '2';
    process.env.AI_THINK_MS = '1000 - 4000';
    process.env.AI_MAX_SEATS = '30';
    expect(loadConfig()).toMatchObject({
      aiTimeoutMs: 20_000,
      aiMaxConcurrent: 2,
      aiThinkMs: [1_000, 4_000],
      aiMaxSeats: 30,
    });
    process.env.AI_THINK_MS = '0';
    expect(loadConfig().aiThinkMs).toEqual([0, 0]);
  });

  it('refuses an address that isn’t local, a think time backwards, and limits out of range', () => {
    for (const url of ['https://ai.example.com', 'http://8.8.8.8:8100']) {
      process.env.AI_SERVICE_URL = url;
      expect(() => loadConfig(), url).toThrow(
        /Invalid AI_SERVICE_URL: .* is not a local address — the AI service runs on this machine/,
      );
    }
    delete process.env.AI_SERVICE_URL;
    for (const [key, value] of [
      ['AI_THINK_MS', '9000-3000'],
      ['AI_THINK_MS', '3s-9s'],
      ['AI_THINK_MS', '0-90000'],
      ['AI_TIMEOUT_MS', '500'],
      ['AI_MAX_CONCURRENT', '0'],
      ['AI_MAX_SEATS', '0'],
    ] as const) {
      process.env[key] = value;
      expect(() => loadConfig(), `${key}=${value}`).toThrow(new RegExp(`Invalid ${key}`));
      delete process.env[key];
    }
  });
});
