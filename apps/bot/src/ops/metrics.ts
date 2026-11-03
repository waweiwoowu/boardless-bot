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
  /**
   * The same errors by kind (P7, 17 O9: 114 since a deploy said nothing of what they were) — `<method> <code>: <the
   * description>` or `<method> network: <the error>`, numbers folded to `#` — the most frequent first. At most
   * {@link MAX_ERROR_KINDS} kinds; the rest are counted as `other`.
   */
  telegramErrorKinds: Record<string, number>;
  /** When a `getUpdates` last succeeded (epoch ms), or null before the first one. */
  lastPollAt: number | null;
}

/** How many error kinds are told apart; a flood of distinct descriptions can't grow `/health` without bound. */
export const MAX_ERROR_KINDS = 30;

/** An error's description as counted: its numbers folded (`retry after 7` → `retry after #`), one line. */
export function errorKind(text: string): string {
  return text.replace(/\d+/g, '#').replace(/\s+/g, ' ').trim();
}

export class Metrics {
  private updates = 0;
  private handlerErrors = 0;
  private telegramCalls = 0;
  private telegramErrors = 0;
  private telegram429 = 0;
  private readonly errorKinds = new Map<string, number>();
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

  /** Count a failed call; true when its kind is new since the boot (`countApiCalls` logs it once). */
  telegramError(floodLimited: boolean, kind = 'unknown'): boolean {
    this.telegramErrors += 1;
    if (floodLimited) this.telegram429 += 1;
    const key = kind.length > 120 ? kind.slice(0, 119) + '…' : kind;
    const seen = this.errorKinds.get(key);
    if (seen !== undefined) {
      this.errorKinds.set(key, seen + 1);
      return false;
    }
    if (this.errorKinds.size >= MAX_ERROR_KINDS) {
      this.errorKinds.set('other', (this.errorKinds.get('other') ?? 0) + 1);
      return false;
    }
    this.errorKinds.set(key, 1);
    return true;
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
      telegramErrorKinds: Object.fromEntries(
        [...this.errorKinds].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)),
      ),
      lastPollAt: this.lastPollAt,
    };
  }
}
