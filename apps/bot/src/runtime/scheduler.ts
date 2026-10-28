/**
 * Time for the runtime: deadlines, fake players' moves and the idle sweeps all go through this, so the tests and the
 * console can drive time by hand ({@link ManualScheduler}) while the bot uses the real clock.
 */
export interface Scheduler {
  now(): number;
  /** Run `fn` after `ms`; returns a handle for {@link clearTimeout}. */
  setTimeout(fn: () => void, ms: number): unknown;
  clearTimeout(handle: unknown): void;
}

/** Node's timers cap a delay at 2³¹ − 1 ms (~24.8 days); longer ones fire at once. */
const MAX_DELAY = 2_147_483_647;

/** The real clock. Timers are unref'd: they never keep a stopping process alive. */
export const realScheduler: Scheduler = {
  now: () => Date.now(),
  setTimeout: (fn, ms) => setTimeout(fn, Math.min(Math.max(0, ms), MAX_DELAY)).unref(),
  clearTimeout: (handle) => clearTimeout(handle as NodeJS.Timeout),
};

interface ManualTimer {
  id: number;
  at: number;
  fn: () => void;
}

/**
 * A clock that only moves when told: `advance(ms)` runs every timer that falls due on the way, in time order (a
 * timer a timer sets runs too, if it falls due in the window). Used by the tests and the console's scripted mode.
 */
export class ManualScheduler implements Scheduler {
  private clock: number;
  private timers: ManualTimer[] = [];
  private lastId = 0;

  constructor(start: number) {
    this.clock = start;
  }

  now(): number {
    return this.clock;
  }

  setTimeout(fn: () => void, ms: number): unknown {
    const timer = {id: ++this.lastId, at: this.clock + Math.max(0, ms), fn};
    this.timers.push(timer);
    return timer.id;
  }

  clearTimeout(handle: unknown): void {
    this.timers = this.timers.filter((t) => t.id !== handle);
  }

  /** Move the clock forward, running what falls due; returns how many timers ran. */
  advance(ms: number): number {
    const until = this.clock + Math.max(0, ms);
    let ran = 0;
    for (;;) {
      const next = this.nextDue(until);
      if (!next) break;
      this.timers = this.timers.filter((t) => t !== next);
      this.clock = Math.max(this.clock, next.at);
      next.fn();
      ran += 1;
    }
    this.clock = until;
    return ran;
  }

  /** Run the timers due now (zero-delay ones included), without moving the clock. */
  runDue(): number {
    return this.advance(0);
  }

  /** When the next timer falls due, or undefined with none (the load test advances straight to it). */
  nextAt(): number | undefined {
    let at: number | undefined;
    for (const t of this.timers) if (at === undefined || t.at < at) at = t.at;
    return at;
  }

  /** Timers waiting. */
  pending(): number {
    return this.timers.length;
  }

  /** When the next timer falls due, if any. */
  nextAt(): number | undefined {
    return this.timers.reduce<number | undefined>(
      (min, t) => (min === undefined || t.at < min ? t.at : min),
      undefined,
    );
  }

  private nextDue(until: number): ManualTimer | undefined {
    let best: ManualTimer | undefined;
    for (const t of this.timers) {
      if (t.at <= until && (!best || t.at < best.at || (t.at === best.at && t.id < best.id)))
        best = t;
    }
    return best;
  }
}
