import type {GameDef, UiMessage} from '@boardless/engine';
import {avalonGame} from '@boardless/game-avalon';
import {spyGame} from '@boardless/game-spy';
import {werewolfGame} from '@boardless/game-werewolf';
import type {Caller} from '../../src/app/caller.js';
import {buildCore} from '../../src/app/core.js';
import {ManualScheduler} from '../../src/runtime/scheduler.js';
import {openStore} from '../../src/store/database.js';
import {langFor} from '../../src/copy/i18n.js';
import {MemoryTransport} from '../../src/transport/memory.js';
import type {Transport} from '../../src/transport/transport.js';
import {testConfig} from './config.js';
import {T0} from './world.js';

/**
 * The load test's harness (P7.7, 14 C11): many tables at once, **every seat a person** — fake players have no chat,
 * so they make no traffic; people do — against a transport that behaves like Telegram's: each call takes a round
 * trip, and more than {@link TELEGRAM_PER_SEC} calls in a second get a 429 that costs a second, as auto-retry would
 * spend it. One clock for everything (the games' deadlines, the outbox's pacing, the round trips): a
 * {@link ManualScheduler} the driver moves straight to the next thing due, so a long evening runs in seconds.
 * People take their time: a seat the game waits for moves {@link thinkMs} after its prompt is due, then a second per
 * further move (a pick, then ✅).
 */

/** Telegram's overall limit for a bot, about 30 messages a second (02 §5). */
export const TELEGRAM_PER_SEC = 30;
/** A Bot API call's round trip from Taipei. */
export const ROUND_TRIP_MS = 80;

export interface LoadTable {
  /** The game's name as `/new` takes it. */
  game: string;
  players: number;
}

export interface LoadReport {
  tables: number;
  people: number;
  /** Games that reached an outcome (all of them, or the test fails). */
  finished: number;
  /** Bot API calls made, and how many hit the flood limit. */
  calls: number;
  flood429: number;
  /** The outbox's failed and dropped ops. */
  failed: number;
  dropped: number;
  /** Virtual time from the first start to the last delivery, in seconds. */
  seconds: number;
  /** Calls per second over the busiest second, and on average. */
  peakPerSec: number;
  meanPerSec: number;
  /** The most ops ever waiting in the outbox. */
  maxQueued: number;
  /** From a seat becoming awaited to the next message with buttons in its chat: the wait for one's buttons, in ms. */
  waitP50: number;
  waitP95: number;
  waitMax: number;
}

/** How long a person takes to act on a prompt, 3–11 s by default, fixed by the seat and the step (a deterministic run). */
export function thinkMs(
  gameId: number,
  seat: number,
  step: number,
  range: readonly [number, number] = [3000, 11_000],
): number {
  let h = 2166136261;
  for (const c of `${gameId}:${seat}:${step}`) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  return range[0] + ((h >>> 0) % (range[1] - range[0]));
}

/** A transport that answers after a round trip and charges a second for a call over Telegram's limit. */
class TelegramLike implements Transport {
  /** Every call's time, in order. */
  readonly calls: number[] = [];
  /** When a message with buttons (a prompt, a host's board) reached each chat: what a player waits for. */
  readonly withButtons = new Map<number, number[]>();
  flood429 = 0;
  /** Where the last second's calls begin in {@link calls}. */
  private windowStart = 0;

  constructor(
    private readonly inner: MemoryTransport,
    private readonly clock: ManualScheduler,
    private readonly sleep: (ms: number) => Promise<void>,
  ) {}

  private async gate(chatId: number, message?: UiMessage): Promise<void> {
    await this.sleep(ROUND_TRIP_MS);
    const late = () => {
      const now = this.clock.now();
      while (this.windowStart < this.calls.length && this.calls[this.windowStart]! <= now - 1000) {
        this.windowStart += 1;
      }
      return this.calls.length - this.windowStart >= TELEGRAM_PER_SEC;
    };
    while (late()) {
      this.flood429 += 1;
      await this.sleep(1000); // retry_after: 1, as auto-retry waits it out
    }
    const at = this.clock.now();
    this.calls.push(at);
    if (message?.buttons?.length) {
      const list = this.withButtons.get(chatId) ?? [];
      list.push(at);
      this.withButtons.set(chatId, list);
    }
  }

  async send(chatId: number, message: UiMessage): Promise<number> {
    await this.gate(chatId, message);
    return this.inner.send(chatId, message);
  }
  async edit(chatId: number, messageId: number, message: UiMessage): Promise<void> {
    await this.gate(chatId, message);
    return this.inner.edit(chatId, messageId, message);
  }
  async delete(chatId: number, messageId: number): Promise<void> {
    await this.gate(chatId);
    return this.inner.delete(chatId, messageId);
  }
  async pin(chatId: number, messageId: number): Promise<void> {
    await this.gate(chatId);
    return this.inner.pin(chatId, messageId);
  }
  async unpin(chatId: number, messageId: number): Promise<void> {
    await this.gate(chatId);
    return this.inner.unpin(chatId, messageId);
  }
}

/** Let every promise that can settle now settle (nothing here does real I/O: SQLite is synchronous). */
async function flush(): Promise<void> {
  for (let i = 0; i < 5; i++) await new Promise((resolve) => setImmediate(resolve));
}

const percentile = (sorted: number[], p: number): number =>
  sorted.length === 0 ? 0 : sorted[Math.min(sorted.length - 1, Math.floor(p * sorted.length))]!;

/** Play `tables` at once, every seat a person, to the end; returns what it cost. */
export async function runLoad(
  tables: readonly LoadTable[],
  opts: {maxCallsPerSec?: number; think?: readonly [number, number]} = {},
): Promise<LoadReport> {
  const scheduler = new ManualScheduler(T0);
  const sleep = (ms: number) => new Promise<void>((resolve) => scheduler.setTimeout(resolve, ms));
  const config = testConfig({
    outboxMaxCallsPerSec: opts.maxCallsPerSec ?? 25,
    devFakePlayers: false,
  });
  const store = openStore(':memory:');
  let seeds = 0;
  let code = 1000;
  const core = buildCore(config, {
    store,
    log: () => {},
    scheduler,
    seed: () => `load-${++seeds}`,
    code: () => String(code++),
    shuffle: (items) => [...items],
    introMs: 0,
    outro: false,
    games: [avalonGame as GameDef, werewolfGame as GameDef, spyGame as GameDef],
    outbox: {now: () => scheduler.now(), sleep},
  });
  const transport = new TelegramLike(new MemoryTransport(), scheduler, sleep);
  core.outbox.attach(transport);

  const caller = (id: number): Caller => {
    const {user} = store.users.seen(
      {telegramId: id, firstName: `P${id}`, languageCode: 'zh-hant'},
      scheduler.now(),
    );
    return {user, lang: langFor(user.lang, user.language_code, config.defaultLang), owner: false};
  };

  // The tables: a host's /new, everyone's /join, the host's /go — the lobby traffic counts too.
  let nextId = 10_000;
  let people = 0;
  for (const [i, t] of tables.entries()) {
    const host = nextId++;
    core.app.text(caller(host), `/new ${t.game}`);
    await flush();
    for (let s = 1; s < t.players; s++) core.app.text(caller(nextId++), `/join ${1000 + i}`);
    people += t.players;
    await flush();
  }
  for (const [i] of tables.entries()) {
    const table = store.tables.openByCode(String(1000 + i));
    const host = store.seats.list(table!.id)[0]!.user_id!;
    core.app.text(caller(host), '/go');
  }
  const started = scheduler.now();

  const seen = new Map<string, number>(); // gameId:seat:step → when the seat was first awaited, or its next move is due
  const waits: number[] = [];
  const waitFor: Array<{chat: number; since: number}> = [];
  let maxQueued = 0;
  const gameIds = tables.map((_, i) =>
    core.runner.gameOf(store.tables.openByCode(String(1000 + i))!.id)!,
  );

  for (let round = 0; round < 2_000_000; round++) {
    await flush();
    scheduler.runDue();
    await flush();
    const stats = core.outbox.stats();
    maxQueued = Math.max(maxQueued, stats.queued);
    // People who are due act.
    const now = scheduler.now();
    let moved = 0;
    let nextThink: number | undefined;
    for (const gameId of gameIds) {
      const where = core.runner.where(gameId);
      if (!where) continue;
      for (const seat of core.runner.waiting(gameId)) {
        const key = `${gameId}:${seat}:${where.step}`;
        let due = seen.get(key);
        if (due === undefined) {
          due = now + thinkMs(gameId, seat, where.step, opts.think);
          seen.set(key, due);
          const chat = store.seats.get(where.tableId, seat)?.user_id;
          if (chat) waitFor.push({chat, since: now});
        }
        if (due <= now) {
          if (core.runner.autoplay(gameId, seat, 0, now) === 'acted') moved += 1;
          seen.set(key, now + 1000);
        } else if (nextThink === undefined || due < nextThink) nextThink = due;
      }
    }
    if (moved > 0) continue;
    const playing = gameIds.filter((id) => core.runner.where(id) !== undefined).length;
    const timer = scheduler.nextAt();
    if (playing === 0 && stats.queued === 0 && stats.inFlight === 0 && timer === undefined) break;
    const next = Math.min(timer ?? Infinity, nextThink ?? Infinity);
    if (next === Infinity)
      throw new Error('the load test is stuck: nothing due and games still playing');
    scheduler.advance(Math.max(0, next - scheduler.now()));
  }

  // What each player waited for their buttons: the first delivery to their chat after they were awaited.
  for (const {chat, since} of waitFor) {
    const at = transport.withButtons.get(chat)?.find((t) => t >= since);
    if (at !== undefined) waits.push(at - since);
  }
  waits.sort((a, b) => a - b);
  const all = transport.calls;
  const end = all[all.length - 1] ?? started;
  let peak = 0;
  for (let i = 0, j = 0; i < all.length; i++) {
    while (all[j]! <= all[i]! - 1000) j++;
    peak = Math.max(peak, i - j + 1);
  }
  const stats = core.outbox.stats();
  const finished = gameIds.filter((id) => store.games.get(id)?.status === 'finished').length;
  core.runner.stop();
  const seconds = (end - started) / 1000;
  return {
    tables: tables.length,
    people,
    finished,
    calls: all.length,
    flood429: transport.flood429,
    failed: stats.failed,
    dropped: stats.dropped,
    seconds: Math.round(seconds),
    peakPerSec: peak,
    meanPerSec: Math.round((all.length / Math.max(1, seconds)) * 10) / 10,
    maxQueued,
    waitP50: percentile(waits, 0.5),
    waitP95: percentile(waits, 0.95),
    waitMax: waits[waits.length - 1] ?? 0,
  };
}
