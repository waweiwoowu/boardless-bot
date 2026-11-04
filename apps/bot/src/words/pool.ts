import {readFileSync, writeFileSync} from 'node:fs';
import {isAborted, type EndpointHealth, type Llm} from '@boardless/llm';
import {
  CATEGORY_IDS,
  cellKey,
  DIFFICULTIES,
  EXAMPLES_MAX,
  generatePairs,
  lowWater,
  nextRefill,
  normalizeWord,
  PROMPT_VERSION,
  type CellStock,
  type Difficulty,
  type RefillPlan,
} from '@boardless/wordgen';
import {errorText, type Log} from '../log.js';
import type {Scheduler} from '../runtime/scheduler.js';
import type {Store} from '../store/database.js';
import {THEME_CATEGORY} from '../store/word-pairs.js';

/** After a failed call (a server down, an answer the bot can't read), how long the pool waits — longer each time. */
export const BACKOFF_MS: readonly number[] = [60_000, 5 * 60_000, 15 * 60_000, 60 * 60_000];
/** A cell whose batch added nothing waits this long: the model has run out of new pairs there for now. */
export const STALE_MS = 6 * 60 * 60_000;
/** Between two calls of one refill: room for the servers' other users (another bot's agent shares them). */
export const GAP_MS = 2_000;
/** How long after a kick (the boot, a deal) a refill starts: kicks close together make one run. */
export const KICK_DELAY_MS = 5_000;
/** A custom theme's batch: the table waits this long for it at most, then deals from the list (07 §5.4). */
export const THEME_WAIT_MS = 30_000;
/** Pairs one theme batch asks for: a few games' worth (the screening and the review keep about half). */
export const THEME_BATCH = 12;
/** How many batches a theme's wait asks for at most, while none of them kept a pair. */
export const THEME_TRIES = 2;

/** A custom theme: as the host typed it (the prompt's), and as compared (`word_pairs.theme`). */
export interface Theme {
  name: string;
  key: string;
}

/** What a theme's batch gives once the pool has stopped: nothing, ever — no start follows a shutdown. */
const NEVER = new Promise<number>(() => {});

/** The word generator's LLM as the bot uses it: wordgen's `FailoverLlm` in the process, a mock in the tests. */
export interface WordLlm extends Llm {
  /** The models that answer: the primary's, and the fallback's when there is one. */
  readonly models: {primary: string; fallback?: string};
  /** Whether requests skip the primary now (it failed less than a cooldown ago). */
  primaryDown(): boolean;
  /** What each server last did (`FailoverLlm.health`): `/admin` says it. */
  health?(): {primary?: EndpointHealth; fallback?: EndpointHealth};
  /** Ask each server whether it answers, and remember it (`FailoverLlm.probe`). Never throws. */
  probe?(): Promise<void>;
}

export interface WordPoolOptions {
  store: Store;
  /** The local LLMs (Q50: a primary and a fallback). */
  llm: WordLlm;
  log: Log;
  scheduler: Scheduler;
  /** `WORDGEN_POOL_TARGET`: pairs nobody has been dealt kept ready per category and difficulty. */
  target: number;
  /**
   * Where the cells waiting after a batch that added nothing are kept across restarts (`DATA_DIR/word-pool.json`; 18
   * O2: each boot asked them again). In memory only without it (the tests).
   */
  stateFile?: string;
}

/** What the pool is doing, for `/admin`. */
export interface PoolStatus {
  target: number;
  /** The cell being filled now (`produce/easy`). */
  filling: string | undefined;
  /** Until when the pool waits after failures; 0 when it doesn't. */
  pausedUntil: number;
  /** The last failure, until a batch succeeds. */
  lastError: string | undefined;
  /** Cells below the low-water mark, and those of them waiting after a batch that added nothing. */
  due: number;
  stale: number;
  /** Pairs added since the boot. */
  added: number;
}

/**
 * 誰是臥底's word pool (07 §5.4, 6b): keeps every category × difficulty cell stocked with pairs nobody has been dealt,
 * asking the local LLMs in the background — the smallest cells first (wordgen's `nextRefill`, Q49) — so a game's start
 * never waits on them: the deal draws from SQLite as in 6a, and with the LLMs down it draws what is there. One call at
 * a time, a short gap between calls, a longer wait after each failure; kicked at boot and after each deal. Logs cells
 * and counts, never a word: the owner reads the logs and plays.
 */
export class WordPool {
  private running = false;
  private stopped = false;
  private timer: unknown;
  private wake: (() => void) | undefined;
  private inFlight: AbortController | undefined;
  private failures = 0;
  private pausedUntil = 0;
  private lastError: string | undefined;
  private filling: string | undefined;
  private added = 0;
  /** Cells whose batch added nothing, and until when they wait. */
  private readonly stale = new Map<string, number>();
  /** The custom themes being written now, by key: a second table asking for one waits on the same call. */
  private readonly themes = new Map<string, Promise<number>>();
  private readonly themeCalls = new Set<AbortController>();

  constructor(private readonly o: WordPoolOptions) {
    if (!o.stateFile) return;
    try {
      const saved = JSON.parse(readFileSync(o.stateFile, 'utf8')) as {
        stale?: Record<string, unknown>;
      };
      for (const [cell, until] of Object.entries(saved.stale ?? {})) {
        if (typeof until === 'number') this.stale.set(cell, until);
      }
    } catch {
      // None yet, or unreadable: every cell may be asked.
    }
  }

  /** The stale cells into the state file (a full disk or a locked file just loses them: they are asked again). */
  private saveState(): void {
    if (!this.o.stateFile) return;
    const now = this.o.scheduler.now();
    const stale = Object.fromEntries([...this.stale].filter(([, until]) => until > now));
    try {
      writeFileSync(
        this.o.stateFile,
        `${JSON.stringify({stale}, null, 2)}
`,
      );
    } catch {
      // Not worth stopping for: the cells wait in memory until the next boot.
    }
  }

  /**
   * A batch for a custom theme (07 §5.4, the one call a start waits for): written, screened, reviewed and stored as
   * the theme's, within {@link THEME_WAIT_MS}. Resolves with how many pairs it added — 0 when the LLMs failed or took
   * too long, and the table deals from the list. Never rejects; outside the pool's queue, so a refill doesn't hold it.
   * Once the pool has stopped (the process is exiting) it never settles, so no game starts during a shutdown. Logs
   * neither the theme nor a word: the host typed one, the LLM wrote the others.
   */
  writeTheme(theme: Theme, difficulty: Difficulty): Promise<number> {
    if (this.stopped) return NEVER;
    const running = this.themes.get(theme.key);
    if (running) return running;
    const job = this.themeBatch(theme, difficulty).finally(() => this.themes.delete(theme.key));
    this.themes.set(theme.key, job);
    return job;
  }

  private async themeBatch(theme: Theme, difficulty: Difficulty): Promise<number> {
    const {store, llm, log, scheduler} = this.o;
    const call = new AbortController();
    this.themeCalls.add(call);
    const timer = scheduler.setTimeout(() => call.abort(), THEME_WAIT_MS);
    const started = scheduler.now();
    try {
      // A batch that keeps nothing (the owner's 量子力學 at 簡單, 2026-10-17: one of ten kept) is asked again once,
      // within the same wait: a few seconds a batch, thirty for both.
      let added = 0;
      for (let attempt = 1; attempt <= THEME_TRIES && added === 0; attempt++) {
        const used = store.wordPairs.themeWords(theme.key);
        const out = await generatePairs(
          llm,
          {theme: theme.name, difficulty, count: THEME_BATCH, examples: [], used},
          {keys: store.wordPairs.keys(), words: new Set(used.map(normalizeWord))},
          {signal: call.signal},
        );
        if (this.stopped) return NEVER;
        const now = scheduler.now();
        added = store.wordPairs.addGenerated(
          out.pairs,
          {
            category: THEME_CATEGORY,
            difficulty,
            model: out.model ?? llm.models.primary,
            promptVersion: PROMPT_VERSION,
            theme: theme.key,
          },
          now,
        );
        const dropped = Object.entries(out.rejected)
          .map(([why, n]) => `${n} ${why}`)
          .join(', ');
        log(
          `[words] theme: +${added} (asked ${THEME_BATCH}, got ${out.offered}` +
            `${dropped ? `; dropped ${dropped}` : ''}${attempt > 1 ? `; try ${attempt}` : ''}) — ` +
            `${out.model ?? llm.models.primary}, ${((now - started) / 1000).toFixed(1)} s`,
        );
      }
      if (added === 0) log('[words] theme: nothing usable; the table deals from the list');
      return added;
    } catch (err) {
      if (this.stopped) return NEVER;
      log(
        isAborted(err, call.signal)
          ? `[words] theme: no answer within ${THEME_WAIT_MS / 1000} s; the table deals from the list`
          : `[words] theme: failed (${errorText(err)}); the table deals from the list`,
      );
      return 0;
    } finally {
      scheduler.clearTimeout(timer);
      this.themeCalls.delete(call);
    }
  }

  /** A refill soon (the boot, a deal): one run for kicks close together; nothing while one runs or the pool waits. */
  kick(): void {
    if (this.stopped || this.running || this.timer !== undefined || this.o.target <= 0) return;
    this.timer = this.o.scheduler.setTimeout(() => {
      this.timer = undefined;
      void this.run();
    }, KICK_DELAY_MS);
  }

  /** The process is stopping: no more calls, the one in flight cancelled, nothing written after it. */
  stop(): void {
    this.stopped = true;
    if (this.timer !== undefined) this.o.scheduler.clearTimeout(this.timer);
    this.timer = undefined;
    this.inFlight?.abort();
    for (const call of this.themeCalls) call.abort();
    this.wake?.();
  }

  /** Every cell (the list's categories × the three difficulties) and its pairs nobody has been dealt. */
  stock(): CellStock[] {
    const counts = new Map(
      this.o.store.wordPairs.unusedByCell().map((c) => [`${c.category}/${c.difficulty}`, c.unused]),
    );
    return CATEGORY_IDS.flatMap((category) =>
      DIFFICULTIES.map((difficulty) => ({
        category,
        difficulty,
        unused: counts.get(`${category}/${difficulty}`) ?? 0,
      })),
    );
  }

  status(): PoolStatus {
    const now = this.o.scheduler.now();
    const low = lowWater(this.o.target);
    const due = this.o.target > 0 ? this.stock().filter((c) => c.unused < low) : [];
    return {
      target: this.o.target,
      filling: this.filling,
      pausedUntil: this.pausedUntil > now ? this.pausedUntil : 0,
      lastError: this.lastError,
      due: due.length,
      stale: due.filter((c) => (this.stale.get(cellKey(c)) ?? 0) > now).length,
      added: this.added,
    };
  }

  /** Refill cell after cell until none needs it, the pool must wait, or the process stops. */
  private async run(): Promise<void> {
    if (this.running || this.stopped) return;
    this.running = true;
    try {
      for (;;) {
        if (this.stopped) return;
        const now = this.o.scheduler.now();
        if (this.pausedUntil > now) {
          // After a failure: try again when the wait is over (a kick meanwhile changes nothing).
          this.timer = this.o.scheduler.setTimeout(() => {
            this.timer = undefined;
            void this.run();
          }, this.pausedUntil - now);
          return;
        }
        const skip = new Set([...this.stale].filter(([, until]) => until > now).map(([k]) => k));
        const plan = nextRefill(this.stock(), {target: this.o.target, skip});
        if (!plan) return;
        await this.refill(plan);
        if (this.stopped) return;
        if (this.pausedUntil <= this.o.scheduler.now()) await this.sleep(GAP_MS);
      }
    } finally {
      this.running = false;
      this.filling = undefined;
    }
  }

  /** One batch for one cell: generated, screened, reviewed, stored. Never throws: a failure makes the pool wait. */
  private async refill(plan: RefillPlan): Promise<void> {
    const {store, llm, log, scheduler} = this.o;
    const key = cellKey(plan);
    this.filling = key;
    const used = store.wordPairs.categoryWords(plan.category);
    const started = scheduler.now();
    const call = (this.inFlight = new AbortController());
    try {
      const out = await generatePairs(
        llm,
        {
          category: plan.category,
          difficulty: plan.difficulty,
          count: plan.ask,
          examples: store.wordPairs.examples(plan.category, plan.difficulty, EXAMPLES_MAX),
          used,
        },
        {keys: store.wordPairs.keys(), words: new Set(used.map(normalizeWord))},
        {signal: call.signal},
      );
      if (this.stopped) return;
      const now = scheduler.now();
      const added = store.wordPairs.addGenerated(
        out.pairs,
        {
          category: plan.category,
          difficulty: plan.difficulty,
          model: out.model ?? llm.models.primary,
          promptVersion: PROMPT_VERSION,
        },
        now,
      );
      this.added += added;
      this.failures = 0;
      this.lastError = undefined;
      const dropped = Object.entries(out.rejected)
        .map(([why, n]) => `${n} ${why}`)
        .join(', ');
      log(
        `[words] pool: ${key} +${added} (had ${plan.unused}; asked ${plan.ask}, got ${out.offered}` +
          `${dropped ? `; dropped ${dropped}` : ''}${out.truncated ? '; cut off' : ''}) — ` +
          `${out.model ?? llm.models.primary}, ${((now - started) / 1000).toFixed(1)} s`,
      );
      if (added === 0) {
        this.stale.set(key, now + STALE_MS);
        this.saveState();
        log(`[words] pool: ${key} gave nothing new; it waits ${STALE_MS / 3_600_000} h`);
      }
    } catch (err) {
      if (this.stopped || isAborted(err, call.signal)) return;
      this.failures += 1;
      const wait = BACKOFF_MS[Math.min(this.failures, BACKOFF_MS.length) - 1]!;
      this.pausedUntil = scheduler.now() + wait;
      this.lastError = errorText(err);
      log(
        `[words] pool: ${key} failed (${errorText(err)}); trying again in ${Math.round(wait / 60_000)} min`,
      );
    } finally {
      this.inFlight = undefined;
    }
  }

  /** Wait on the scheduler, or until the process stops. */
  private sleep(ms: number): Promise<void> {
    if (this.stopped) return Promise.resolve();
    return new Promise((resolve) => {
      const done = () => {
        this.wake = undefined;
        if (this.timer !== undefined) this.o.scheduler.clearTimeout(this.timer);
        this.timer = undefined;
        resolve();
      };
      this.wake = done;
      this.timer = this.o.scheduler.setTimeout(done, ms);
    });
  }
}
