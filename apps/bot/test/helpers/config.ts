import type {BotConfig} from '../../src/config.js';

/** The owner of every test bot. */
export const OWNER_ID = 999;

/** A dev config for tests (no file, no env): the owner set, the gate off, every P1 and P3 default. */
export function testConfig(overrides: Partial<BotConfig> = {}): BotConfig {
  return {
    appEnv: 'dev',
    telegramBotToken: 'TEST:TOKEN',
    ownerTelegramId: OWNER_ID,
    blockedTelegramIds: [],
    whitelistEnabled: false,
    dataDir: '/unused',
    healthPort: 0,
    tz: 'Asia/Taipei',
    defaultLang: 'zh',
    tableCodeDigits: 4,
    tableIdleCloseMinutes: 120,
    gameIdleAbortHours: 12,
    devFakePlayers: true,
    outboxMaxCallsPerSec: 1000,
    backupKeepDays: 14,
    artDir: '/unused-art',
    // No LLM: the static list only, as in the console (a test that wants one hands buildCore a mock).
    wordgenLlm: undefined,
    wordgenLlmFallback: undefined,
    wordgenLlmTimeoutMs: 60_000,
    wordgenLlmFallbackCooldownMs: 60_000,
    wordgenPoolTarget: 10,
    heartbeatUrl: undefined,
    heartbeatIntervalSeconds: 60,
    ...overrides,
  };
}
