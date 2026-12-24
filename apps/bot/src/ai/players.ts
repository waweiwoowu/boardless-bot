import {
  waits,
  type ActRequest,
  type ActResponse,
  type GameEnd,
  type News,
} from '@boardless/ai-protocol';
import {errorText, type Log} from '../log.js';
import type {GameRunner} from '../runtime/runner.js';
import type {Scheduler} from '../runtime/scheduler.js';
import type {Store} from '../store/database.js';
import {failureKind, type TrackedAiClient} from './client.js';
import type {AiProfiles} from './profiles.js';

/** Refusals in one turn before the fallback plays it (04 §7, §9). */
export const AI_REFUSALS = 3;
/** The fallback's moves in one go, at most: a policy that never finishes can't loop. */
const FALLBACK_MOVES = 8;
/** News kept for a seat between two requests; the oldest go first. */
const NEWS_MAX = 100;
/** The least time an answer is given, whatever the deadline. */
const MIN_ANSWER_MS = 1_000;
/** The bot stops waiting this long before a prompt's deadline (04 §9). */
const DEADLINE_MARGIN_MS = 5_000;

export interface AiPlayersOptions {
  store: Store;
  runner: GameRunner;
  /** The AI service, its calls' outcomes kept (`/health`, `/admin`). */
  client: TrackedAiClient;
  /** The AI profiles the service offers, cached: asked at boot, read by the lobby's 🤖 menu and `/health`. */
  profiles: AiProfiles;
  scheduler: Scheduler;
  log: Log;
  /** `AI_TIMEOUT_MS`: one answer's time at most. */
  timeoutMs: number;
  /** `AI_MAX_CONCURRENT`: requests in flight at once; the rest queue, prompts first. */
  maxConcurrent: number;
  /** `AI_THINK_MS`: a move lands this long after it was asked for, at the least, drawn per move. */
  thinkMs: [number, number];
  /** How long after a dispatch the bot asks: one request for a burst of moves. Default 250 ms; 0 in the tests. */
  debounceMs?: number;
  /** `AI_MAX_SEATS`: AI seats at open tables across the bot at most (what `/health` and `/admin` say). */
  maxSeats: number;
  /**
   * Relay an AI seat's words (its answer's `say`) on the channel its request named, like a person's table talk: the
   * table service's `aiSay`. False when they weren't relayed.
   */
  say?: (tableId: number, seat: number, text: string, channel: string) => boolean;
}

/** What `/health` and `/admin` say of AI players (04 §11). */
export interface AiStatus {
  /** The owner's switch (`/admin ai`). */
  enabled: boolean;
  /** The AI profiles offered here, as last heard. */
  profiles: number;
  /** AI seats at open tables, and the cap across the bot (`AI_MAX_SEATS`). */
  seats: number;
  maxSeats: number;
  /** When the AI service last answered a call. */
  lastAnswerAt: number | null;
  /** The last call's failure, while none has answered since. */
  failing: string | null;
}

/** One request on its way, until its answer, its error or its time. */
interface Flight {
  request: ActRequest;
  /** The game waited on the seat when it was asked: a decision, with its fallback. Else news (Q85). */
  decides: boolean;
  /** Its lines stay out of the log, whenever its answer comes: news, or asked while the seat was `hushed`. */
  quiet: boolean;
  askedAt: number;
  controller: AbortController;
  timer: unknown;
  /** Answered, failed or timed out: whatever comes later is dropped. */
  done: boolean;
  /** Its place among the requests in flight is given back (once). */
  released: boolean;
}

/** One AI seat of one game, in memory: a restart asks every waiting seat again, its news lost like table talk. */
interface SeatState {
  key: string;
  gameId: number;
  seat: number;
  tableId: number;
  /** What it was told since its last request, in order. */
  news: News[];
  /**
   * A person talked or the game announced something since the seat last spoke (Q85's limit): only then may it say
   * something unprompted. Another AI seat's words don't count, so two AI seats alone fall silent.
   */
  heard: boolean;
  /** The step its turn is at, and what happened at it: requests, refusals, the fallback. */
  step: number;
  attempt: number;
  refusals: number;
  /** A refusal at this step was a secret (04 §8): nothing more of the seat is logged at it, as for a person's. */
  secretRefused: boolean;
  /** The fallback plays the rest of this step (no answer in time, refused too often, the service down or off). */
  fallback: boolean;
  /** What the seat saw when it last answered (or its fallback last moved): asked again only once that changes. */
  idle: string | undefined;
  /** Where its turn is: waiting to ask, queued, asked, or an answer (or the fallback) waiting to land. */
  stage: 'debounce' | 'queued' | 'flight' | 'apply' | undefined;
  /** The debounce's timer, or the one an answer lands at. */
  timer: unknown;
  /** After an answer that left the seat waiting: its fallback at the answer's `respondBy`. */
  hold: unknown;
  flight: Flight | undefined;
}

/** Why a fallback played a turn. */
type FallbackReason = 'off' | 'failed' | 'no answer' | 'refused' | 'no move' | 'error';

/** What a game's AI seats came to, whole: one log line at its end, when every role is public. */
interface GameTally {
  code: string;
  asked: number;
  /** News-only requests (Q85), and those that got no answer. */
  told: number;
  unheard: number;
  /** The slowest answer to a decision, and how many came after the seat's think time (R54). */
  slowestMs: number;
  late: number;
  /** Turns a fallback played, by reason. */
  fallbacks: Map<FallbackReason, number>;
}

/**
 * AI players (0.2.0's N6b, 04 §7–§9): after every dispatch, each AI seat the game waits on is asked for its move —
 * after a debounce, outside any handler, one request per seat at a time and at most `maxConcurrent` across the bot —
 * and its answer lands after its think time, through the runner's `aiMove` like a person's press. A seat with no move by
 * `respondBy`, refused three times, or whose service is down or switched off, is played that turn by the game's
 * `autoplay` (Q72). The log says that a seat the table can see is awaited was asked and answered, with timings: never
 * what it saw, picked or said, and nothing of a seat whose line would tell its role (`hushed`, 04 §8). A game's totals
 * come at its end.
 */
export class AiPlayers {
  private readonly seats = new Map<string, SeatState>();
  /** Seats waiting for a place among the requests in flight, in order. */
  private queue: SeatState[] = [];
  private inFlight = 0;
  private readonly tallies = new Map<number, GameTally>();
  /** The owner's switch (`/admin ai off`, Q70), in memory: a restart turns AI players on again. */
  private off = false;

  constructor(private readonly o: AiPlayersOptions) {}

  /** The AI profiles the service offers (cached). */
  get profiles(): AiProfiles {
    return this.o.profiles;
  }

  /** After every dispatch, a start and a recovery (the runner's `onAfterDispatch`): each AI seat's turn, if it has one. */
  afterDispatch(gameId: number): void {
    const where = this.o.runner.where(gameId);
    if (!where) return;
    for (const s of this.o.store.seats.list(where.tableId)) {
      if (s.kind !== 'ai' || s.status === 'left') continue;
      this.poke(this.state(gameId, s.seat_no, where.tableId));
    }
  }

  /**
   * What a dispatch announced to an AI seat (the runner's `onAiNews`): kept for its next request, asked after the
   * dispatch (`afterDispatch`).
   */
  news(gameId: number, seat: number, items: readonly News[]): void {
    const st = this.keep(gameId, seat, items);
    if (st && items.some((n) => n.kind === 'announce')) st.heard = true;
  }

  /**
   * Table talk an AI seat may hear (the table service's `onAiTalk`): news, asked at once — a person's lets it answer
   * unprompted (Q85); another AI seat's doesn't.
   */
  heard(gameId: number, seat: number, item: News, person: boolean): void {
    const st = this.keep(gameId, seat, [item]);
    if (!st) return;
    if (person) st.heard = true;
    this.poke(st);
  }

  /** A game with AI seats is over (the runner's `onAiEnded`): its seats are forgotten, and the service told. */
  ended(gameId: number, end: GameEnd): void {
    for (const st of [...this.seats.values()]) if (st.gameId === gameId) this.forget(st);
    this.sumUp(gameId);
    if (!this.enabled) return;
    void this.o.client.end(end).catch((err: unknown) => {
      this.o.log(
        `[ai] g${gameId}: the AI service wasn't told the game ended (${failureKind(err)})`,
      );
    });
  }

  /** Shutdown: every timer stops and every request in flight is cancelled. */
  stop(): void {
    for (const st of [...this.seats.values()]) this.forget(st);
  }

  // --- a seat's turn --------------------------------------------------------------------------------------------

  private keep(gameId: number, seat: number, items: readonly News[]): SeatState | undefined {
    const where = this.o.runner.where(gameId);
    if (!where) return undefined;
    const st = this.state(gameId, seat, where.tableId);
    st.news.push(...items);
    if (st.news.length > NEWS_MAX) st.news.splice(0, st.news.length - NEWS_MAX);
    return st;
  }

  /** Whether AI players are on (the owner's `/admin ai`): off, nothing is sent and every AI seat falls back. */
  get enabled(): boolean {
    return !this.off;
  }

  /**
   * The owner's `/admin ai on|off` (Q70). Off, no request is sent: a seat the game waits on falls back now, after its
   * think time, and no host can seat one more. On again, each seat is asked at its next turn.
   */
  setEnabled(on: boolean): void {
    if (this.off === !on) return;
    this.off = !on;
    for (const st of [...this.seats.values()]) {
      if (on) st.fallback = false;
      else st.idle = undefined;
      this.poke(st);
    }
  }

  /** What `/health` and `/admin` say of AI players (04 §11): the switch, the service, its profiles, the seats. */
  status(): AiStatus {
    const {client} = this.o;
    return {
      enabled: this.enabled,
      profiles: this.o.profiles.count,
      seats: this.o.store.seats.countAi(),
      maxSeats: this.o.maxSeats,
      lastAnswerAt: client.lastAnswerAt ?? null,
      failing: client.failing ?? null,
    };
  }

  private state(gameId: number, seat: number, tableId: number): SeatState {
    const key = `${gameId}:${seat}`;
    let st = this.seats.get(key);
    if (!st) {
      st = {
        key,
        gameId,
        seat,
        tableId,
        news: [],
        heard: false,
        step: -1,
        attempt: 0,
        refusals: 0,
        secretRefused: false,
        fallback: false,
        idle: undefined,
        stage: undefined,
        timer: undefined,
        hold: undefined,
        flight: undefined,
      };
      this.seats.set(key, st);
    }
    return st;
  }

  /** A new step is a new turn: its requests, refusals and fallback start over. */
  private atStep(st: SeatState, step: number): void {
    if (st.step === step) return;
    st.step = step;
    st.attempt = 0;
    st.refusals = 0;
    st.secretRefused = false;
    st.fallback = false;
    st.idle = undefined;
    this.clearHold(st);
  }

  /** Whether the game waits on the seat now: its own `awaited` (a vote that may still change waits on nobody). */
  private due(st: SeatState): boolean {
    return this.o.runner.awaited(st.gameId).includes(st.seat);
  }

  /** What the seat would read now, without the news: the same means nothing changed for it. */
  private sees(st: SeatState): string | undefined {
    const request = this.o.runner.aiRequest(st.gameId, st.seat, {
      attempt: 0,
      news: [],
      now: 0,
      respondBy: 0,
    });
    return request && seen(request);
  }

  /** Decide what the seat needs now: nothing, a request (a decision, or news), or its fallback's move. */
  private poke(st: SeatState): void {
    if (st.stage !== undefined) return;
    const where = this.o.runner.where(st.gameId);
    if (!where) return this.forget(st);
    this.atStep(st, where.step);
    if (!this.due(st)) {
      this.clearHold(st);
      // A refusal alone waits for the next request: a move the seat tried with nothing to decide (an aside option,
      // a vote it may still change) must not start a loop of refusals.
      if (!st.news.some((n) => n.kind !== 'refused')) return;
      // Switched off, news goes nowhere; else it is a request of its own, after the decisions (Q85).
      if (!this.enabled) st.news = [];
      else this.ask(st);
      return;
    }
    if (!this.enabled && !st.fallback) this.toFallback(st, 'off', 'AI players are off');
    // Nothing changed since it answered (a wolf waiting for its pack): its hold, if any, still runs.
    if (st.idle !== undefined && st.news.length === 0 && this.sees(st) === st.idle) return;
    this.clearHold(st);
    if (st.fallback) {
      const think = this.o.runner.aiThink(st.gameId, st.seat, st.step, st.attempt, this.o.thinkMs);
      this.later(st, think, () => this.fallback(st));
      return;
    }
    this.ask(st);
  }

  /** After the debounce, a place among the requests in flight. */
  private ask(st: SeatState): void {
    st.stage = 'debounce';
    st.timer = this.o.scheduler.setTimeout(() => {
      st.timer = undefined;
      st.stage = 'queued';
      this.queue.push(st);
      this.pump();
    }, this.o.debounceMs ?? 250);
  }

  /** Send what the places in flight allow: the seats a game waits on first. */
  private pump(): void {
    while (this.inFlight < this.o.maxConcurrent && this.queue.length > 0) {
      const at = Math.max(
        0,
        this.queue.findIndex((s) => this.due(s)),
      );
      const [st] = this.queue.splice(at, 1);
      this.send(st!);
    }
  }

  private send(st: SeatState): void {
    st.stage = undefined;
    const where = this.o.runner.where(st.gameId);
    if (!where) return this.forget(st);
    this.atStep(st, where.step);
    if (!this.enabled) return this.poke(st);
    const now = this.o.scheduler.now();
    const request = this.o.runner.aiRequest(st.gameId, st.seat, {
      attempt: st.attempt,
      news: st.news,
      now,
      respondBy: now + this.o.timeoutMs,
    });
    if (!request) return this.forget(st);
    const decides = this.due(st) && waits(request);
    // Nothing to decide and nothing to tell (the news went with an earlier request).
    if (!decides && request.news.length === 0) return;
    // The earlier of the timeout and 5 s before a deadline the seat is timed by (04 §9), and at least a second.
    const deadlines = request.prompts.flatMap((p) =>
      p.deadline !== undefined && p.options.some((x) => !x.aside) ? [p.deadline] : [],
    );
    request.respondBy = Math.max(
      now + MIN_ANSWER_MS,
      Math.min(now + this.o.timeoutMs, ...deadlines.map((d) => d - DEADLINE_MARGIN_MS)),
    );
    st.news = [];
    st.attempt += 1;
    if (decides) st.idle = undefined;
    const flight: Flight = {
      request,
      decides,
      quiet: !decides || this.hushed(st),
      askedAt: now,
      controller: new AbortController(),
      timer: undefined,
      done: false,
      released: false,
    };
    st.flight = flight;
    st.stage = 'flight';
    this.inFlight += 1;
    flight.timer = this.o.scheduler.setTimeout(
      () => this.timedOut(st, flight),
      request.respondBy - now,
    );
    const tally = this.tally(st);
    if (decides) tally.asked += 1;
    else tally.told += 1;
    this.line(st, `asked (step ${request.step})`, flight);
    void this.o.client
      .act(request, flight.controller.signal)
      .then(
        (answer) => this.answered(st, flight, answer),
        (err: unknown) => this.failed(st, flight, err),
      )
      .finally(() => this.release(flight));
  }

  private answered(st: SeatState, flight: Flight, answer: ActResponse): void {
    if (flight.done) return;
    this.settle(st, flight);
    const now = this.o.scheduler.now();
    const took = now - flight.askedAt;
    this.line(st, `answered in ${took} ms`, flight);
    const {request} = flight;
    const think = this.o.runner.aiThink(
      st.gameId,
      st.seat,
      request.step,
      st.attempt - 1,
      this.o.thinkMs,
    );
    if (flight.decides) {
      const tally = this.tally(st);
      tally.slowestMs = Math.max(tally.slowestMs, took);
      if (took > think) tally.late += 1;
    }
    const at = Math.max(now, Math.min(flight.askedAt + think, request.respondBy));
    this.later(st, at - now, () => this.apply(st, flight, answer));
  }

  private failed(st: SeatState, flight: Flight, err: unknown): void {
    if (flight.done) return;
    this.settle(st, flight);
    if (!flight.decides) {
      this.tally(st).unheard += 1;
      return this.poke(st);
    }
    this.toFallback(st, 'failed', `the AI service failed (${failureKind(err)})`, flight);
    const think = this.o.runner.aiThink(
      st.gameId,
      st.seat,
      flight.request.step,
      st.attempt - 1,
      this.o.thinkMs,
    );
    const wait = Math.max(0, flight.askedAt + think - this.o.scheduler.now());
    this.later(st, wait, () => this.fallback(st));
  }

  private timedOut(st: SeatState, flight: Flight): void {
    if (flight.done) return;
    flight.timer = undefined;
    this.settle(st, flight);
    flight.controller.abort();
    this.release(flight);
    const waited = this.o.scheduler.now() - flight.askedAt;
    if (!flight.decides) {
      this.tally(st).unheard += 1;
      return this.poke(st);
    }
    this.toFallback(st, 'no answer', `no answer in ${waited} ms`, flight);
    this.fallback(st);
  }

  /**
   * An answer lands: its words first, then its moves in order, at the step it was asked at, the first refusal stopping
   * the rest. A step gone by drops all of it (its words too: the channel may have changed); to news, only words count.
   */
  private apply(st: SeatState, flight: Flight, answer: ActResponse): void {
    const {request} = flight;
    const where = this.o.runner.where(st.gameId);
    if (!where) return this.forget(st);
    if (where.step !== request.step) return this.poke(st);
    if (answer.say !== undefined) this.say(st, flight, answer.say);
    if (!waits(request)) return this.poke(st);
    st.stage = 'apply';
    let refused: {text: string; secret: boolean} | undefined;
    try {
      for (const move of answer.moves) {
        const result = this.o.runner.aiMove(
          st.gameId,
          st.seat,
          request.step,
          move,
          this.o.scheduler.now(),
        );
        if (result.kind === 'ok') continue;
        if (result.kind === 'refused') refused = result;
        break;
      }
    } catch (err) {
      // A game's own failure (a bug): the turn goes to the fallback, and the timer that called this survives.
      this.bug(st, `move failed: ${errorText(err)}`);
      this.count(st, 'error');
      st.fallback = true;
    }
    st.stage = undefined;
    if (!this.seats.has(st.key)) return; // the move ended the game
    if (refused && !flight.decides) {
      this.news(st.gameId, st.seat, [{kind: 'refused', text: refused.text}]);
    } else if (refused) {
      st.refusals += 1;
      st.secretRefused ||= refused.secret;
      this.news(st.gameId, st.seat, [{kind: 'refused', text: refused.text}]);
      // A secret refusal isn't logged for a person either: its seat would say who is good (S6; `hushed`).
      if (st.refusals >= AI_REFUSALS) {
        this.toFallback(st, 'refused', `refused ${AI_REFUSALS} times`);
      }
    } else if (flight.decides) {
      // "Nothing yet", or moves that left it waiting: asked again once what it sees changes, else its fallback.
      st.idle = seen(request);
      this.hold(st, request.respondBy);
    }
    this.poke(st);
  }

  /**
   * An answer's words, on the channel its request named (none: nobody would have heard). Unprompted — the game didn't
   * wait on the seat — they go only if a person talked or the game announced something since it last spoke (Q85).
   */
  private say(st: SeatState, flight: Flight, text: string): void {
    const channel = flight.request.talk?.channel;
    if (channel === undefined || (!flight.decides && !st.heard)) return;
    if (this.o.say?.(st.tableId, st.seat, text, channel)) st.heard = false;
  }

  /**
   * The game's `autoplay` plays the seat's turn as a fallback (Q72): what a fake player would do, but for a move a
   * player makes only of their own accord (Werewolf's self-destruct; the engine's `AutoplayFor`).
   */
  private fallback(st: SeatState): void {
    const where = this.o.runner.where(st.gameId);
    if (!where) return this.forget(st);
    if (where.step !== st.step) return this.poke(st);
    st.stage = 'apply';
    try {
      for (let n = 0; n < FALLBACK_MOVES && this.due(st); n++) {
        const now = this.o.scheduler.now();
        const result = this.o.runner.autoplay(st.gameId, st.seat, n, now, 'fallback');
        if (result === 'idle' || result === 'stale') break;
        if (this.o.runner.where(st.gameId)?.step !== st.step) break;
      }
    } catch (err) {
      this.bug(st, `fallback failed: ${errorText(err)}`);
    }
    st.stage = undefined;
    if (!this.seats.has(st.key)) return;
    st.idle = this.sees(st);
    this.poke(st);
  }

  /** After an answer that left the seat waiting: its fallback at `respondBy`, unless something changes first. */
  private hold(st: SeatState, at: number): void {
    this.clearHold(st);
    st.hold = this.o.scheduler.setTimeout(
      () => {
        st.hold = undefined;
        if (st.stage !== undefined || !this.due(st)) return;
        this.toFallback(st, 'no move', 'made no move in time');
        st.idle = undefined;
        this.poke(st);
      },
      Math.max(0, at - this.o.scheduler.now()),
    );
  }

  private clearHold(st: SeatState): void {
    if (st.hold === undefined) return;
    this.o.scheduler.clearTimeout(st.hold);
    st.hold = undefined;
  }

  /** Run `fn` after `ms`, the seat busy meanwhile. */
  private later(st: SeatState, ms: number, fn: () => void): void {
    st.stage = 'apply';
    st.timer = this.o.scheduler.setTimeout(() => {
      st.timer = undefined;
      st.stage = undefined;
      fn();
    }, ms);
  }

  /** A request is over, one way or another: whatever else comes for it is dropped. */
  private settle(st: SeatState, flight: Flight): void {
    flight.done = true;
    if (flight.timer !== undefined) this.o.scheduler.clearTimeout(flight.timer);
    flight.timer = undefined;
    if (st.flight === flight) st.flight = undefined;
    st.stage = undefined;
  }

  private release(flight: Flight): void {
    if (flight.released) return;
    flight.released = true;
    this.inFlight -= 1;
    this.pump();
  }

  private forget(st: SeatState): void {
    if (st.timer !== undefined) this.o.scheduler.clearTimeout(st.timer);
    st.timer = undefined;
    this.clearHold(st);
    const flight = st.flight;
    if (flight && !flight.done) {
      this.settle(st, flight);
      flight.controller.abort();
      this.release(flight);
    }
    st.stage = undefined;
    this.queue = this.queue.filter((s) => s !== st);
    this.seats.delete(st.key);
  }

  // --- the log (04 §8) -------------------------------------------------------------------------------------------

  /**
   * Whether a line about the seat would tell its role now: while whom the game waits on is a secret (Werewolf's
   * night), when being asked, how often and how long the answer takes each name one; and for the rest of a step at
   * which a move of its was refused secretly, when asking it again would say so.
   */
  private hushed(st: SeatState): boolean {
    return st.secretRefused || this.o.runner.waitSecret(st.tableId);
  }

  /**
   * One log line: who and what, never what the seat saw, picked or said; none while the seat is `hushed`, nor for a
   * `quiet` request, whose answer may come once the secret stage is over.
   */
  private line(st: SeatState, what: string, flight?: Flight): void {
    if (flight?.quiet || this.hushed(st)) return;
    this.o.log(`[ai] ${this.code(st)} g${st.gameId} seat ${st.seat} ${what}`);
  }

  /** The seat's fallback plays the rest of this step: counted, and logged unless the line would tell a role. */
  private toFallback(st: SeatState, reason: FallbackReason, what: string, flight?: Flight): void {
    st.fallback = true;
    this.count(st, reason);
    this.line(st, `${what}: its fallback plays this turn`, flight);
  }

  /** A game's own failure: always logged, without the seat while it is `hushed`. */
  private bug(st: SeatState, what: string): void {
    const who = this.hushed(st) ? "an AI seat's" : `seat ${st.seat} its`;
    this.o.log(`[ai] ${this.code(st)} g${st.gameId} ${who} ${what}`);
  }

  private code(st: SeatState): string {
    return this.o.store.tables.get(st.tableId)?.code ?? '?';
  }

  private count(st: SeatState, reason: FallbackReason): void {
    const {fallbacks} = this.tally(st);
    fallbacks.set(reason, (fallbacks.get(reason) ?? 0) + 1);
  }

  private tally(st: SeatState): GameTally {
    let tally = this.tallies.get(st.gameId);
    if (!tally) {
      tally = {
        code: this.code(st),
        asked: 0,
        told: 0,
        unheard: 0,
        slowestMs: 0,
        late: 0,
        fallbacks: new Map(),
      };
      this.tallies.set(st.gameId, tally);
    }
    return tally;
  }

  /** The game's one line about all its AI seats, now that it is over: what the log left out while it ran is in it. */
  private sumUp(gameId: number): void {
    const t = this.tallies.get(gameId);
    if (!t) return;
    this.tallies.delete(gameId);
    const turns = [...t.fallbacks.values()].reduce((a, b) => a + b, 0);
    const why = [...t.fallbacks].map(([reason, n]) => `${reason} ${n}`).join(', ');
    this.o.log(
      `[ai] ${t.code} g${gameId} AI seats: ${t.asked} asked, the slowest answer in ${t.slowestMs} ms, ` +
        `${t.late} past the think time; fallback turns: ${turns}${turns > 0 ? ` (${why})` : ''}; ` +
        `${t.told} told the news, ${t.unheard} without an answer`,
    );
  }
}

/** What a request shows the seat, without the news, the ids and the clock. */
function seen(request: ActRequest): string {
  return JSON.stringify([request.view, request.prompts, request.rendered, request.talk]);
}
