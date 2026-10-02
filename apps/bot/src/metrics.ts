/**
 * In-process counters for `/health` (03 §13). They reset on restart: a health signal, not a record — the database
 * is the record. P1 adds open tables and games, and the outbox depth.
 */
export interface MetricsSnapshot {
  /** Updates the bot received (every kind, before any filtering). */
  updates: number;
  /** Updates whose handler threw (logged by `bot.catch`). */
  handlerErrors: number;
  /** Bot API calls other than polling, each retry counted on its own. */
  telegramCalls: number;
  /** Of those, the ones that failed: an error response or a network error. */
  telegramErrors: number;
  /** Of those errors, the flood-limit ones (429); auto-retry usually absorbs them, so they cost time, not messages. */
  telegram429: number;
  /** When a `getUpdates` last succeeded (epoch ms), or null before the first one. */
  lastPollAt: number | null;
}

export class Metrics {
  private updates = 0;
  private handlerErrors = 0;
  private telegramCalls = 0;
  private telegramErrors = 0;
  private telegram429 = 0;
  private lastPollAt: number | null = null;

  update(): void {
    this.updates += 1;
  }

  handlerError(): void {
    this.handlerErrors += 1;
  }

  telegramCall(): void {
    this.telegramCalls += 1;
  }

  telegramError(floodLimited: boolean): void {
    this.telegramErrors += 1;
    if (floodLimited) this.telegram429 += 1;
  }

  polled(at: number): void {
    this.lastPollAt = at;
  }

  snapshot(): MetricsSnapshot {
    return {
      updates: this.updates,
      handlerErrors: this.handlerErrors,
      telegramCalls: this.telegramCalls,
      telegramErrors: this.telegramErrors,
      telegram429: this.telegram429,
      lastPollAt: this.lastPollAt,
    };
  }
}
