import {errorText, type Log} from '../log.js';

/** One ping's timeout: a monitor that doesn't answer in this long counts as a failed ping, not a stuck timer. */
export const HEARTBEAT_TIMEOUT_MS = 10_000;

/** What `/health` says about the heartbeat (P7): off, or when a ping last went through and how many failed since. */
export interface HeartbeatStatus {
  /** When the last ping was answered with a 2xx; null before the first. */
  lastOkAt: number | null;
  /** Pings that failed in a row (0 while it works). */
  failures: number;
  /** Pings skipped because the bot wasn't healthy — on purpose: the monitor's silence is the alert. */
  skipped: number;
}

export interface HeartbeatOptions {
  /** The monitor's ping URL (healthchecks.io and the like). A secret of sorts: never logged, only its host. */
  url: string;
  intervalMs: number;
  /** Whether the bot is well enough to say so — `/health`'s 200: long polling, a poll within 90 s. */
  healthy: () => boolean;
  log: Log;
  now?: () => number;
  /** For the tests; the process uses Node's. */
  fetch?: (
    url: string,
    init: {method: string; signal: AbortSignal},
  ) => Promise<{ok: boolean; status: number}>;
  timeoutMs?: number;
}

/**
 * The external heartbeat (10 R-O4, P7): while the bot is healthy it pings a monitoring URL every interval, and a
 * monitor that hears nothing for a while alerts the owner — a bot that is down can't message anyone, and a PC that
 * slept, lost power or lost its network can't either. An unhealthy bot **doesn't ping** (a deaf poller is down, as far
 * as the players are concerned), so the alert covers that too. The log says the first failure and the recovery, never
 * every minute, and names the monitor's host only: the URL's path is what lets anyone ping it.
 */
export class Heartbeat {
  private readonly now: () => number;
  private readonly fetch: NonNullable<HeartbeatOptions['fetch']>;
  private timer: NodeJS.Timeout | undefined;
  private inFlight = false;
  private readonly status: HeartbeatStatus = {lastOkAt: null, failures: 0, skipped: 0};

  constructor(private readonly o: HeartbeatOptions) {
    this.now = o.now ?? Date.now;
    this.fetch = o.fetch ?? ((url, init) => fetch(url, init));
  }

  /** The monitor's host, for the banner and the log (`hc-ping.com`). */
  get host(): string {
    return heartbeatHost(this.o.url);
  }

  snapshot(): HeartbeatStatus {
    return {...this.status};
  }

  /** Ping now, then every interval. */
  start(): void {
    if (this.timer) return;
    void this.beat();
    this.timer = setInterval(() => void this.beat(), this.o.intervalMs);
    this.timer.unref();
  }

  stop(): void {
    clearInterval(this.timer);
    this.timer = undefined;
  }

  /** One ping, if the bot is healthy and no ping is still out. Never throws. */
  async beat(): Promise<void> {
    if (this.inFlight) return;
    if (!this.o.healthy()) {
      this.status.skipped++;
      return;
    }
    this.inFlight = true;
    try {
      const res = await this.fetch(this.o.url, {
        method: 'GET',
        signal: AbortSignal.timeout(this.o.timeoutMs ?? HEARTBEAT_TIMEOUT_MS),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      if (this.status.failures > 0) {
        this.o.log(
          `[heartbeat] ${this.host} answers again (after ${this.status.failures} failed ping(s))`,
        );
      }
      this.status.failures = 0;
      this.status.lastOkAt = this.now();
    } catch (err) {
      this.status.failures++;
      if (this.status.failures === 1) {
        this.o.log(`[heartbeat] ping to ${this.host} failed: ${safeError(err, this.o.url)}`);
      }
    } finally {
      this.inFlight = false;
    }
  }
}

/** A URL's host, or "(the monitor)" when it can't be read. */
export function heartbeatHost(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    return '(the monitor)';
  }
}

/** An error's text without the URL in it (fetch's messages may quote it). */
function safeError(err: unknown, url: string): string {
  let text = err instanceof Error && err.name === 'TimeoutError' ? 'timed out' : errorText(err);
  // Node's fetch says only "fetch failed"; the reason (ENOTFOUND, ECONNREFUSED) is its cause.
  const cause = err instanceof Error ? err.cause : undefined;
  if (cause !== undefined && text === 'fetch failed') text += `: ${errorText(cause)}`;
  return text.split(url).join(heartbeatHost(url));
}
