import type {BotConfig} from 'bot/lib';
import {ConsoleSession} from '../src/session.js';

/** 2026-10-02 12:00 in Taipei: a scripted run's clock. */
export const T0 = Date.UTC(2026, 9, 2, 4, 0);

/** A dev config, as `.env` would give it (no token: the console never talks to Telegram). */
export const CONFIG: BotConfig = {
  appEnv: 'dev',
  telegramBotToken: undefined,
  ownerTelegramId: undefined,
  blockedTelegramIds: [],
  whitelistEnabled: true,
  dataDir: '/unused',
  healthPort: 0,
  tz: 'Asia/Taipei',
  defaultLang: 'zh',
  tableCodeDigits: 4,
  tableIdleCloseMinutes: 120,
  gameIdleAbortHours: 12,
  devFakePlayers: true,
  outboxMaxCallsPerSec: 25,
  backupKeepDays: 14,
  artDir: '/unused-art',
  // The console never reaches an LLM: its core gets none, whatever `.env` names (the static list only).
  wordgenLlm: undefined,
  wordgenLlmFallback: undefined,
  wordgenLlmTimeoutMs: 60_000,
  wordgenLlmFallbackCooldownMs: 60_000,
  wordgenPoolTarget: 10,
  heartbeatUrl: undefined,
  heartbeatIntervalSeconds: 60,
};

/**
 * Run a script the way `pnpm console < script.txt` does — each non-empty line echoed after the prompt, fixed seeds,
 * table codes and clock — and return the transcript.
 */
export async function runScript(script: string): Promise<string> {
  const out: string[] = [];
  const session = new ConsoleSession({
    config: CONFIG,
    print: (line) => out.push(line),
    start: T0,
    seeded: true,
  });
  for (const line of script.split(/\r?\n/)) {
    if (line.trim()) out.push(`${session.prompt()}${line}`);
    if ((await session.line(line)) === 'quit') break;
  }
  session.close();
  return `${out.join('\n')}\n`;
}
