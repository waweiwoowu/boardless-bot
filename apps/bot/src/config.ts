import {existsSync} from 'node:fs';
import {isAbsolute, resolve} from 'node:path';
import {isLocalHost, type OpenAiServer} from '@boardless/llm';
import {findWorkspaceRoot} from './env.js';

/**
 * The environment profile. `dev` is what the tests run on, and the default outside a container (`./data`, the dev
 * tools); `staging` runs the prod image on the test bot (from P7); `prod` is the real container
 * (`.env.production`, the `/data` volume). Staging takes prod's paths and defaults.
 */
export type AppEnv = 'dev' | 'staging' | 'prod';

/** The languages the bot speaks: 繁體中文 first, English for English clients (03 §11). */
export type Lang = 'zh' | 'en';
export const LANGS: readonly Lang[] = ['zh', 'en'];

/**
 * One local LLM server for 誰是臥底's word generator (6b; Q50: a primary and a fallback, both local): its base URL a
 * local address only.
 */
export type WordLlmEndpoint = OpenAiServer;

/**
 * Process configuration (keys: 03 §12). Each phase adds the keys it reads, so nothing here is a setting that
 * does nothing yet: tables, games and the outbox brought theirs in P1, backups in P3, the word generator's in P6b.
 *
 * `loadConfig()` only reads `process.env` — it never loads a file. The entrypoints call `loadEnvFile()` (env.ts)
 * first, so importing this module has no side effects and the tests stay hermetic.
 */
export interface BotConfig {
  // --- profile ---
  appEnv: AppEnv;
  // --- Telegram + access (03 §10) ---
  /** Unset ⇒ the process runs without Telegram: only `/health` (CI's token-less image boot). */
  telegramBotToken: string | undefined;
  /** The owner (ops commands such as `/whitelist`); unset ⇒ nobody has them. */
  ownerTelegramId: number | undefined;
  /** Emergency deny-list: updates from these ids are dropped without a reply. */
  blockedTelegramIds: number[];
  /**
   * Invite-only gate, on unless `WHITELIST_ENABLED` says false: a forgotten line must not open a bot to strangers.
   * While on, everyone but the owner must be approved with the owner's `/whitelist <id>` before the bot does anything
   * for them. Approvals live in the database (`users.whitelisted_at`); this flag only switches the gate.
   */
  whitelistEnabled: boolean;
  // --- process ---
  /** Where the SQLite database lives (and, from P3, its backups). */
  dataDir: string;
  /** `GET /health`. Not 8080: another bot already uses it on the owner's PC. */
  healthPort: number;
  /** Timestamps shown to players (history, lists). */
  tz: string;
  /** The language for clients that are neither Chinese nor English (03 §11). */
  defaultLang: Lang;
  // --- tables and games (P1, 03 §12) ---
  /** Digits in a table code (4 = `4821`; 5 if the code space ever gets crowded, Q7). */
  tableCodeDigits: number;
  /** A lobby or finished table with no activity for this long is closed. */
  tableIdleCloseMinutes: number;
  /** A game with no activity for this long is ended (and its table closed). */
  gameIdleAbortHours: number;
  /**
   * The dev tools: fake players (`/dev fake`) and taking a seat (`/dev as`), for the owner. On by default in dev,
   * off elsewhere, and refused in prod — the second of two guards (core.ts doesn't build them in prod either).
   */
  devFakePlayers: boolean;
  /** Global outbox pacing: at most this many Bot API calls start per second (Telegram allows ~30). */
  outboxMaxCallsPerSec: number;
  // --- operations (P3, 03 §13) ---
  /** Nightly backups in `DATA_DIR/backups` are kept this many days (the newest always stays). */
  backupKeepDays: number;
  /**
   * Where the art styles beyond the default live (畫風, Q31): `<style>/style.json` and `<style>/<game>/manifest.json`.
   * Outside git and outside the image — dev `<root>/art`, the container `/art` (a read-only mount). Missing = none.
   */
  artDir: string;
  // --- 誰是臥底's word generator (P6b, 07 §5.3–§5.4) ---
  /** The primary local LLM; unset ⇒ the static list only (and the pairs written before). */
  wordgenLlm: WordLlmEndpoint | undefined;
  /** The second local LLM, which takes over while the primary fails (Q50: both on the owner's LAN). */
  wordgenLlmFallback: WordLlmEndpoint | undefined;
  /** One request's timeout, for both. */
  wordgenLlmTimeoutMs: number;
  /** After a primary failure, how long every request goes straight to the fallback. */
  wordgenLlmFallbackCooldownMs: number;
  /** Pairs nobody has been dealt yet, kept ready per category and difficulty (0: no refills; themes still work). */
  wordgenPoolTarget: number;
  // --- operations (P7) ---
  /**
   * The external heartbeat's ping URL (10 R-O4: healthchecks.io and the like); unset ⇒ none. Pinged every
   * {@link heartbeatIntervalSeconds} while the bot is healthy. Never logged but for its host: the URL lets anyone ping.
   */
  heartbeatUrl: string | undefined;
  heartbeatIntervalSeconds: number;
  // --- AI players (0.2.0's N6b, 04 §9, §11) ---
  /**
   * The AI service's root (`apps/ai`, N7), on this machine or network only (Q69); unset ⇒ no AI players. A compose
   * service's name (`http://boardless-ai:<port>`) counts as local.
   */
  aiServiceUrl: string | undefined;
  /** How long the bot waits for one answer at most (and never past 5 s before the prompt's deadline). */
  aiTimeoutMs: number;
  /** Requests in flight to the AI service at once, across the bot; the rest queue, prompts before news. */
  aiMaxConcurrent: number;
  /** An AI seat's think time, drawn per move from `[min, max]` ms (04 §8: never by role). `AI_THINK_MS=3000-9000`. */
  aiThinkMs: [number, number];
  /** AI seats at open tables across the bot at most (Q70: low at first); a host is told when it is reached. */
  aiMaxSeats: number;
}

/** Read one of a fixed set of values, failing loudly on a typo rather than silently picking a default. */
function enumEnv<T extends string>(name: string, allowed: readonly T[], fallback: T): T {
  const raw = process.env[name]?.trim().toLowerCase();
  if (raw === undefined || raw === '') return fallback;
  if ((allowed as readonly string[]).includes(raw)) return raw as T;
  throw new Error(`Invalid ${name}: expected one of ${allowed.join(' | ')}, got "${raw}"`);
}

const TRUE = ['true', '1', 'yes', 'on'];
const FALSE = ['false', '0', 'no', 'off'];

/**
 * A yes/no switch. Unlike the reference's, a value that is neither fails the boot: `WHITELIST_ENABLED=ture` must
 * not quietly open an invite-only bot to everyone.
 */
function boolEnv(name: string, fallback: boolean): boolean {
  const raw = process.env[name]?.trim().toLowerCase();
  if (raw === undefined || raw === '') return fallback;
  if (TRUE.includes(raw)) return true;
  if (FALSE.includes(raw)) return false;
  throw new Error(`Invalid ${name}: expected true or false, got "${raw}"`);
}

/** A whole number, written as one (`8090`, not `8090x` or `80.5`), within `[min, max]`. */
function intEnv(name: string, fallback: number, min: number, max: number): number {
  const raw = process.env[name]?.trim();
  if (raw === undefined || raw === '') return fallback;
  const n = /^-?\d+$/.test(raw) ? Number(raw) : Number.NaN;
  if (!Number.isSafeInteger(n) || n < min || n > max) {
    throw new Error(`Invalid ${name}: expected a whole number from ${min} to ${max}, got "${raw}"`);
  }
  return n;
}

/** A Telegram user id: a positive whole number. */
function parseId(name: string, raw: string): number {
  const n = /^\d+$/.test(raw) ? Number(raw) : Number.NaN;
  if (!Number.isSafeInteger(n) || n <= 0) throw new Error(`Invalid id in ${name}: "${raw}"`);
  return n;
}

function optionalIdEnv(name: string): number | undefined {
  const raw = process.env[name]?.trim();
  if (raw === undefined || raw === '') return undefined;
  return parseId(name, raw);
}

/** Parse a comma/space-separated list of Telegram ids into unique positive integers. */
function idListEnv(name: string): number[] {
  const raw = process.env[name];
  if (!raw) return [];
  const ids = raw
    .split(/[,\s]+/)
    .map((s) => s.trim())
    .filter(Boolean)
    .map((s) => parseId(name, s));
  return [...new Set(ids)];
}

/** An IANA time zone the runtime knows (`Asia/Taipei`); a typo would otherwise surface only in a formatted date. */
function timeZoneEnv(name: string, fallback: string): string {
  const raw = process.env[name]?.trim() || fallback;
  try {
    new Intl.DateTimeFormat('en', {timeZone: raw});
  } catch {
    throw new Error(`Invalid ${name}: "${raw}" is not a time zone (e.g. Asia/Taipei)`);
  }
  return raw;
}

/**
 * Best-effort "are we inside the Docker image?" — the prod default when `APP_ENV` is unset. Our image is Linux, so
 * a Windows process never is: there, `DATA_DIR=/data` means `C:\data`, not the volume.
 */
function isContainer(platform: NodeJS.Platform): boolean {
  if (platform === 'win32') return false;
  if (process.env.DATA_DIR?.trim() === '/data') return true;
  try {
    return existsSync('/.dockerenv');
  } catch {
    return false;
  }
}

/** A rooted path with no drive letter (`/data`, `\data`) — on Windows that is the current drive's root. */
function isDriveRootedPath(p: string): boolean {
  return /^[\\/](?![\\/])/.test(p);
}

/**
 * A local server's URL (http or https, an `isLocalHost` host: `@boardless/llm`), or undefined when unset: the local
 * LLMs' (Q50) and the AI service's (Q69). `why` ends the refusal of an address that isn't local.
 */
function localUrlEnv(
  name: string,
  why = 'the word generator uses local LLMs only (a primary and a fallback on this network, Q50)',
): string | undefined {
  const raw = process.env[name]?.trim();
  if (!raw) return undefined;
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new Error(`Invalid ${name}: "${raw}" is not a URL (e.g. http://192.168.1.10:8000/v1)`);
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new Error(`Invalid ${name}: expected an http:// or https:// URL, got "${raw}"`);
  }
  if (!isLocalHost(url.hostname)) {
    throw new Error(`Invalid ${name}: ${url.hostname} is not a local address — ${why}`);
  }
  return raw;
}

/** Two whole numbers `min-max` (or one, for both) within `[lo, hi]`, the first no greater than the second. */
function rangeEnv(
  name: string,
  fallback: [number, number],
  lo: number,
  hi: number,
): [number, number] {
  const raw = process.env[name]?.trim();
  if (raw === undefined || raw === '') return fallback;
  const m = /^(\d+)(?:\s*-\s*(\d+))?$/.exec(raw);
  const min = m ? Number(m[1]) : Number.NaN;
  const max = m ? Number(m[2] ?? m[1]) : Number.NaN;
  if (!(min >= lo && max <= hi && min <= max)) {
    throw new Error(
      `Invalid ${name}: expected min-max, whole numbers from ${lo} to ${hi}, got "${raw}"`,
    );
  }
  return [min, max];
}

/** One word-generator endpoint from its keys (`WORDGEN_LLM` or `WORDGEN_LLM_FALLBACK`): a URL needs its model. */
function wordLlmEnv(prefix: string, thinkingKey: string): WordLlmEndpoint | undefined {
  const baseUrl = localUrlEnv(`${prefix}_BASE_URL`);
  const model = process.env[`${prefix}_MODEL`]?.trim() || undefined;
  if (!baseUrl) {
    if (model) {
      throw new Error(`Invalid ${prefix}_MODEL: set ${prefix}_BASE_URL too, or leave both empty`);
    }
    return undefined;
  }
  if (!model) {
    throw new Error(
      `Invalid ${prefix}_BASE_URL: set ${prefix}_MODEL too (the served model, e.g. local-chat)`,
    );
  }
  return {
    baseUrl,
    model,
    apiKey: process.env[`${prefix}_API_KEY`]?.trim() || 'not-needed',
    disableThinking: boolEnv(thinkingKey, true),
  };
}

/**
 * An https:// URL, or undefined when unset: a monitor on the internet over plain http would be a response anyone on
 * the path could write, and Node's fetch decodes whatever it is sent (the runtime CVEs, 2026-10-30). The error never
 * repeats the URL (it may hold a key).
 */
function httpsUrlEnv(name: string): string | undefined {
  const raw = process.env[name]?.trim();
  if (!raw) return undefined;
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new Error(`Invalid ${name}: not a URL (e.g. https://hc-ping.com/<your check's id>)`);
  }
  if (url.protocol !== 'https:') {
    throw new Error(`Invalid ${name}: expected an https:// URL, got ${url.protocol}//…`);
  }
  return raw;
}

/** Options for {@link loadConfig}. Both exist for the tests; the entrypoints pass the root `loadEnvFile` found. */
export interface LoadConfigOptions {
  /** Where a relative `DATA_DIR` resolves and dev defaults point. Default: the workspace root. */
  root?: string;
  /** The OS, for the Windows `/data` guard and the container heuristic. Default: `process.platform`. */
  platform?: NodeJS.Platform;
}

export function loadConfig(opts: LoadConfigOptions = {}): BotConfig {
  const platform = opts.platform ?? process.platform;
  const root = resolve(opts.root ?? findWorkspaceRoot() ?? process.cwd());
  // A relative path means "in this repo", whichever folder the process was started from (not the cwd).
  const fromRoot = (p: string): string => (isAbsolute(p) ? p : resolve(root, p));
  const appEnv = enumEnv(
    'APP_ENV',
    ['dev', 'staging', 'prod'] as const,
    isContainer(platform) ? 'prod' : 'dev',
  );
  // Staging runs the prod image, so it takes the container's paths and defaults.
  const inContainer = appEnv !== 'dev';
  const rawDataDir = process.env.DATA_DIR?.trim() || undefined;
  if (appEnv === 'dev' && platform === 'win32' && rawDataDir && isDriveRootedPath(rawDataDir)) {
    throw new Error(
      `Invalid DATA_DIR=${rawDataDir} for APP_ENV=dev: on Windows it means the root of the current drive ` +
        `(e.g. C:\\data), not this repo's data folder — a production value on the host? Use DATA_DIR=./data.`,
    );
  }
  const rawArtDir = process.env.ART_DIR?.trim() || undefined;
  if (appEnv === 'dev' && platform === 'win32' && rawArtDir && isDriveRootedPath(rawArtDir)) {
    throw new Error(
      `Invalid ART_DIR=${rawArtDir} for APP_ENV=dev: on Windows it means the root of the current drive, not this ` +
        "repo's art folder. Use ART_DIR=./art.",
    );
  }
  // A dev-only feature is structurally absent in prod (01 L16): asking for it there is a misconfiguration.
  const devFakePlayers = boolEnv('DEV_FAKE_PLAYERS', appEnv === 'dev');
  if (devFakePlayers && appEnv === 'prod') {
    throw new Error(
      'Invalid DEV_FAKE_PLAYERS=true for APP_ENV=prod: the dev tools never run in prod',
    );
  }
  // 誰是臥底's word generator (6b): local LLMs only, a primary and a fallback (Q50).
  const wordgenLlm = wordLlmEnv('WORDGEN_LLM', 'WORDGEN_LLM_DISABLE_THINKING');
  const wordgenLlmFallback = wordLlmEnv(
    'WORDGEN_LLM_FALLBACK',
    'WORDGEN_LLM_FALLBACK_DISABLE_THINKING',
  );
  if (wordgenLlmFallback && !wordgenLlm) {
    throw new Error(
      'Invalid WORDGEN_LLM_FALLBACK_BASE_URL: a fallback needs a primary (set WORDGEN_LLM_BASE_URL)',
    );
  }
  return {
    appEnv,
    telegramBotToken: process.env.TELEGRAM_BOT_TOKEN?.trim() || undefined,
    ownerTelegramId: optionalIdEnv('OWNER_TELEGRAM_ID'),
    blockedTelegramIds: idListEnv('TELEGRAM_BLOCKED_TELEGRAM_IDS'),
    whitelistEnabled: boolEnv('WHITELIST_ENABLED', true),
    dataDir: rawDataDir ? fromRoot(rawDataDir) : inContainer ? '/data' : resolve(root, 'data'),
    healthPort: intEnv('HEALTH_PORT', 8090, 0, 65535),
    tz: timeZoneEnv('TZ', 'Asia/Taipei'),
    defaultLang: enumEnv('DEFAULT_LANG', LANGS, 'zh'),
    tableCodeDigits: intEnv('TABLE_CODE_DIGITS', 4, 4, 6),
    tableIdleCloseMinutes: intEnv('TABLE_IDLE_CLOSE_MINUTES', 120, 5, 10_080),
    gameIdleAbortHours: intEnv('GAME_IDLE_ABORT_HOURS', 12, 1, 168),
    devFakePlayers,
    outboxMaxCallsPerSec: intEnv('OUTBOX_MAX_CALLS_PER_SEC', 25, 1, 30),
    backupKeepDays: intEnv('BACKUP_KEEP_DAYS', 14, 1, 365),
    artDir: rawArtDir ? fromRoot(rawArtDir) : inContainer ? '/art' : resolve(root, 'art'),
    wordgenLlm,
    wordgenLlmFallback,
    wordgenLlmTimeoutMs: intEnv('WORDGEN_LLM_TIMEOUT_MS', 60_000, 5_000, 600_000),
    wordgenLlmFallbackCooldownMs: intEnv(
      'WORDGEN_LLM_FALLBACK_COOLDOWN_MS',
      60_000,
      1_000,
      3_600_000,
    ),
    wordgenPoolTarget: intEnv('WORDGEN_POOL_TARGET', 10, 0, 100),
    heartbeatUrl: httpsUrlEnv('HEARTBEAT_URL'),
    heartbeatIntervalSeconds: intEnv('HEARTBEAT_INTERVAL_SECONDS', 60, 30, 3600),
    aiServiceUrl: localUrlEnv(
      'AI_SERVICE_URL',
      'the AI service runs on this machine or network only (Q69)',
    ),
    aiTimeoutMs: intEnv('AI_TIMEOUT_MS', 30_000, 1_000, 300_000),
    aiMaxConcurrent: intEnv('AI_MAX_CONCURRENT', 4, 1, 64),
    aiThinkMs: rangeEnv('AI_THINK_MS', [3_000, 9_000], 0, 60_000),
    aiMaxSeats: intEnv('AI_MAX_SEATS', 12, 1, 500),
  };
}
