import {
  ActResponse,
  PROTOCOL,
  type ActRequest,
  type ErrorResponse,
  type GameEnd,
  type Health,
  type Profiles,
} from '@boardless/ai-protocol';
import {deriveRng} from '@boardless/engine';
import type {AppEnv, LlmProvider} from '@boardless/llm';
import type {BuildInfo} from './build-info.js';
import {Memories} from './core/memory.js';
import type {AiPlayer} from './core/player.js';
import {Tally, tokensOf} from './core/tally.js';
import {errorName, type Log} from './log.js';
import type {Catalog} from './profiles.js';

/** A refused call, by the contract's code: never what was sent (04 §5). */
export class ServiceError extends Error {
  constructor(readonly code: ErrorResponse['error']) {
    super(code);
    this.name = 'ServiceError';
  }
}

export interface AiServiceOptions {
  appEnv: AppEnv;
  catalog: Catalog;
  /** The LLM the config names; undefined: none. */
  llm?: LlmProvider;
  build: BuildInfo;
  now: () => number;
  log: Log;
  /** The longest a request may run, whatever its `respondBy` says. Default 2 minutes. */
  maxWaitMs?: number;
}

/** How long an answer is kept for a request sent again with the same id. */
const ANSWER_KEPT_MS = 10 * 60 * 1000;
/** The least time a request is given, even past its `respondBy` (the clocks of two processes). */
const MIN_WAIT_MS = 1000;

/**
 * The AI service's work, behind its HTTP server (0.2.0's 04 §5–§9): the profiles offered here, one seat's answer, a
 * game's end, `/health`. Each request goes to the player of its profile with that seat's memory alone (04 §8); an
 * answer is checked against the contract and its `note` dropped outside dev (Q73). A request sent again with the same
 * id gets the same answer; a newer one for the same seat cancels the one before (the bot stopped waiting for it).
 *
 * Its log says what a game's profiles answered once the game is over ({@link Tally}): never a view, a move, a word or a
 * role, and outside dev nothing of a single answer, whose time, tokens or failure can name its seat's role.
 */
export class AiService {
  readonly memories: Memories;
  private readonly answers = new Map<string, {at: number; answer: Promise<ActResponse>}>();
  /** What each profile answered, per game it plays: logged and forgotten at the game's end. */
  private readonly tallies = new Map<string, Map<string, Tally>>();
  /** The request in flight per seat (`game:seat`). */
  private readonly inFlight = new Map<string, {id: string; controller: AbortController}>();
  private readonly stopping = new AbortController();

  constructor(private readonly opts: AiServiceOptions) {
    this.memories = new Memories(opts.now);
  }

  profiles(): Profiles {
    return {protocol: PROTOCOL, profiles: this.opts.catalog.profiles};
  }

  /**
   * Alive, its build and its LLMs: `degraded` while a configured LLM has no endpoint that answered last time asked
   * (the profiles that need none still play). Names and states only.
   */
  health(): Health {
    const {llm, build, appEnv} = this.opts;
    const llms: Health['llms'] = [];
    if (llm) {
      const seen = llm.health();
      llms.push({model: llm.models.primary, ok: seen.primary?.ok === true});
      if (llm.models.fallback !== undefined) {
        llms.push({model: llm.models.fallback, ok: seen.fallback?.ok === true});
      }
    }
    return {
      protocol: PROTOCOL,
      status: llms.length > 0 && !llms.some((l) => l.ok) ? 'degraded' : 'ok',
      version: build.version,
      ...(build.revision ? {revision: build.revision} : {}),
      node: process.versions.node,
      appEnv,
      games: this.memories.size,
      ...(llm ? {provider: llm.name} : {}),
      llms,
    };
  }

  /** One seat's answer. Rejects with a {@link ServiceError}. */
  act(request: ActRequest, signal?: AbortSignal): Promise<ActResponse> {
    const entry = this.opts.catalog.get(request.profile);
    if (!entry) return Promise.reject(new ServiceError('unknown_profile'));
    if (entry.profile.game !== request.game.type) {
      return Promise.reject(new ServiceError('invalid'));
    }
    this.prune();
    const kept = this.answers.get(request.id);
    if (kept) return kept.answer;
    const answer = this.answer(request, entry.player, signal);
    this.answers.set(request.id, {at: this.opts.now(), answer});
    // A failure isn't kept: the bot asks again under another id anyway.
    answer.catch(() => this.answers.delete(request.id));
    return answer;
  }

  private async answer(
    request: ActRequest,
    player: AiPlayer,
    signal: AbortSignal | undefined,
  ): Promise<ActResponse> {
    const {now, appEnv} = this.opts;
    const seatKey = `${request.game.id}:${request.seat}`;
    // The bot asks one request per seat at a time: a newer one means it stopped waiting for the one before.
    this.inFlight.get(seatKey)?.controller.abort();
    const controller = new AbortController();
    this.inFlight.set(seatKey, {id: request.id, controller});
    const wait = Math.min(
      Math.max(request.respondBy - now(), MIN_WAIT_MS),
      this.opts.maxWaitMs ?? 120_000,
    );
    const done = AbortSignal.any([
      controller.signal,
      this.stopping.signal,
      AbortSignal.timeout(wait),
      ...(signal ? [signal] : []),
    ]);
    const memory = this.memories.of(request.game.id, request.seat);
    this.memories.hear(memory, request.news);
    // Held until the answer is in: a game that ends meanwhile has had its line.
    const tally = this.tallyOf(request.game.id, request.profile);
    const started = now();
    // One answer's line, in dev only: the owner reads staging's and prod's log, and plays there.
    const line = (what: string): void => {
      if (appEnv === 'dev') this.opts.log(`[act] ${request.id} ${request.profile}: ${what}`);
    };
    try {
      const decision = await player.act(request, {
        memory,
        rng: deriveRng(request.id, request.profile),
        ...(this.opts.llm ? {llm: this.opts.llm.llm} : {}),
        signal: done,
        appEnv,
      });
      const parsed = ActResponse.safeParse({
        protocol: PROTOCOL,
        moves: decision.moves ?? [],
        ...(decision.say === undefined ? {} : {say: decision.say}),
        // Q73: the reason reaches the bot in dev only, and is never logged.
        ...(decision.note === undefined || appEnv !== 'dev' ? {} : {note: decision.note}),
      });
      if (!parsed.success) {
        tally.failed('not of the contract');
        line(`the player's answer is not of the contract (${now() - started} ms)`);
        throw new ServiceError('failed');
      }
      const {usage, missed} = decision;
      const ms = now() - started;
      tally.answered(ms, usage, missed);
      line(
        `answered in ${ms} ms${usage ? `, ${tokensOf(usage)}` : ''}` +
          (missed === undefined ? '' : `, without the LLM (${missed})`),
      );
      return parsed.data;
    } catch (err) {
      if (err instanceof ServiceError) throw err;
      if (done.aborted) {
        tally.cancelled();
        line(`cancelled after ${now() - started} ms`);
      } else {
        tally.failed(errorName(err));
        line(`failed (${errorName(err)}) after ${now() - started} ms`);
      }
      throw new ServiceError('failed');
    } finally {
      if (this.inFlight.get(seatKey)?.id === request.id) this.inFlight.delete(seatKey);
    }
  }

  /**
   * A game is over: what its profiles answered is logged, every seat's memory of it goes, and a request still running
   * for it is cancelled.
   */
  end(end: GameEnd): void {
    const game = end.game.id;
    for (const [key, flight] of this.inFlight) {
      if (key.startsWith(`${game}:`)) flight.controller.abort();
    }
    for (const [profile, tally] of this.tallies.get(game) ?? []) {
      this.opts.log(`[end] ${game} ${profile}: ${tally.toString()}`);
    }
    this.tallies.delete(game);
    if (this.memories.forget(game)) this.opts.log(`[end] ${game}: forgotten`);
  }

  /** The process is stopping: cancel everything in flight. */
  stop(): void {
    this.stopping.abort();
  }

  /** This profile's tally in this game. One whose game the memories dropped (quiet for a day) goes too, unlogged. */
  private tallyOf(game: string, profile: string): Tally {
    let byProfile = this.tallies.get(game);
    if (!byProfile) {
      for (const id of this.tallies.keys()) if (!this.memories.has(id)) this.tallies.delete(id);
      byProfile = new Map();
      this.tallies.set(game, byProfile);
    }
    let tally = byProfile.get(profile);
    if (!tally) {
      tally = new Tally();
      byProfile.set(profile, tally);
    }
    return tally;
  }

  private prune(): void {
    const cutoff = this.opts.now() - ANSWER_KEPT_MS;
    for (const [id, kept] of this.answers) if (kept.at < cutoff) this.answers.delete(id);
  }
}
