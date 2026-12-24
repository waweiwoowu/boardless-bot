import {
  ActRequest,
  actRequest,
  announced,
  PROTOCOL,
  type ActResponse,
  type ActSeat,
  type GameEnd,
  type Move,
  type News,
  type Profile,
} from '@boardless/ai-protocol';
import {
  deriveRng,
  isOpen,
  isRejection,
  type Actor,
  type AutoplayFor,
  type GameDef,
  type GameEvent,
  type Lang,
  type Outcome,
  type Rejection,
  type RenderContext,
  type Seat,
} from '@boardless/engine';
import {addUsage, type LlmProvider, type Usage} from '@boardless/llm';
import {STATIC_PAIRS} from '@boardless/wordgen';
import type {AiPlayer, CatalogEntry} from '../core/player.js';
import {waiting as promptWaiting} from '../core/policy.js';
import {errorName, type Log} from '../log.js';
import {Catalog} from '../profiles.js';
import {AiService, ServiceError} from '../service.js';

/**
 * The arena's table (0.2.0's 04 §12): whole games on the engine, in process — no bot, no Telegram, no HTTP — every
 * seat an AI profile or a fake player. An AI seat is asked through the service's own `act` when the game waits on it,
 * with the request the bot would send (`actRequest`: its view and prompts through the game's UI, and its news), and its
 * moves are applied as the bot applies them (`runtime/ai.ts`'s `move`): a press looked up in the seat's current prompt,
 * typed text through `parseText`, a command through `command`, the first refusal stopping the rest. A turn always ends,
 * as at a table: three refusals, a failure, or no move while nothing else can happen, and the game's `autoplay` plays it
 * (Q72). The clock is the game's own, so a seed plays the same game again.
 *
 * What it leaves out of the bot: think time, the debounce, and news-only requests (Q85) — news waits for the seat's
 * next turn, so an answer's `say` comes with a decision only.
 */

/** Who plays a seat: an AI profile, or the dev tools' fake player (the game's `autoplay`). */
export type ArenaSeat = {kind: 'ai'; profile: string; name: string} | {kind: 'fake'; name: string};

/** A request the service failed, and why: the player's error's name, `cancelled`, or the service's code. */
export class ArenaFailure extends Error {
  constructor(readonly reason: string) {
    super('failed: ' + reason);
    this.name = 'ArenaFailure';
  }
}

/** The AI seats' side: the service's `act` and `end`, and what each answer cost (a failure: an {@link ArenaFailure}). */
export interface ArenaPlayers {
  /** The profiles it offers. */
  readonly profiles: readonly Profile[];
  act(request: ActRequest): Promise<{answer: ActResponse; usage?: Usage; missed?: string}>;
  end(end: GameEnd): void;
}

export interface ArenaGame {
  def: GameDef;
  /** Seat 1 first; seat 1 hosts. */
  seats: readonly ArenaSeat[];
  /** The deal, the moves, the clock and every AI seat's draws: one seed, one game. One game a seed in a run. */
  seed: string;
  players: ArenaPlayers;
  settings?: Record<string, unknown>;
  lang?: Lang;
  /** The deal's content (誰是臥底's word pair); else drawn by the seed ({@link drawContent}). */
  content?: unknown;
  /** The time an answer is given: a request's `respondBy`. Default 60 s. */
  answerMs?: number;
  /** Commands accepted before the game counts as stalled. Default 5,000. */
  maxCommands?: number;
}

/** One seat's part in a game. */
export interface SeatRecord {
  /** Requests answered, and failed (refused by the service, or its player failed: the fallback played), by reason. */
  requests: number;
  failures: number;
  failedBy: Record<string, number>;
  /** Answers its player gave without the LLM it asked (`Decision.missed`), by why. */
  missedBy: Record<string, number>;
  /** Its moves applied, and refused (each one news for its next request). */
  moves: number;
  refused: number;
  /** Turns the fallback played: three refusals, a failure, or no move while nothing else could happen. */
  fallbacks: number;
  /** Moves the game's `autoplay` made for the seat: its fallback's, or a fake player's. */
  autoplayed: number;
  /** Its words relayed (`say`), and their characters in all: a speech's length (04 §12). */
  says: number;
  chars: number;
  /** Each answer's wall time, ms. */
  ms: number[];
  /** The same times by the key of the prompt each answer was for. */
  msByPrompt: Record<string, number[]>;
  /** Of those, the answers that asked the LLM, whether or not it came: the others are code, at once. */
  llmByPrompt: Record<string, number[]>;
  usage?: Usage;
}

export interface GameRecord {
  game: string;
  seed: string;
  seats: ArenaSeat[];
  outcome: Outcome;
  /** The omniscient view at the end: every role, for the report's numbers. */
  final: unknown;
  /** Commands accepted, the deadlines' among them. */
  commands: number;
  deadlines: number;
  /** Seat 1 first. */
  bySeat: SeatRecord[];
  /** The game's clock from the deal to the end. */
  gameMs: number;
}

/** When every arena game is dealt: a fixed clock, so a seed replays. */
export const ARENA_EPOCH = Date.UTC(2026, 0, 1);
/** The bot's limits (`src/ai/players.ts`): refusals in a turn before the fallback, its moves in one go. */
const REFUSALS = 3;
const FALLBACK_MOVES = 8;
const NEWS_MAX = 100;

/** The bot's words for a move it can't use (apps/bot's `tables/copy.ts`), so a seat reads the same news here. */
const WORDS = {
  zh: {
    notOffered: '這個選項現在不能選：只能選這次列出的選項。',
    noText: '現在不能打字行動。',
    noCommand: (name: string) => `現在沒有 /${name} 這個指令。`,
  },
  en: {
    notOffered: "That option isn't offered now: pick one listed this time.",
    noText: "Typed moves aren't read now.",
    noCommand: (name: string) => `There is no /${name} now.`,
  },
};

/** A deal's content when none is given: 誰是臥底's word pair, from the static list, by the seed. */
export function drawContent(kind: string, seed: string): unknown {
  if (kind !== 'wordPair') throw new Error(`the arena has no content of kind ${kind}`);
  const i = deriveRng(seed, 'content').int(STATIC_PAIRS.length);
  return {id: i + 1, ...STATIC_PAIRS[i]!};
}

/**
 * Seats for a mix, in order: an AI profile's named from its names, 🤖 first, the first the table doesn't use (then
 * again with a number), as the bot names them; fake players 🎲1, 🎲2…
 */
export function seatMix(
  mix: ReadonlyArray<{player: string; count: number}>,
  profiles: readonly Profile[],
): ArenaSeat[] {
  const used = new Set<string>();
  const seats: ArenaSeat[] = [];
  let fakes = 0;
  for (const {player, count} of mix) {
    for (let k = 0; k < count; k++) {
      if (player === 'fake') {
        fakes += 1;
        seats.push({kind: 'fake', name: `🎲${fakes}`});
        continue;
      }
      const profile = profiles.find((p) => p.id === player);
      if (!profile) throw new Error(`no AI profile ${player} here`);
      const names = profile.names.map((n) => `🤖${n}`);
      let name = names.find((n) => !used.has(n));
      for (let round = 2; name === undefined; round++) {
        name = names.map((n) => `${n}${round}`).find((n) => !used.has(n));
      }
      used.add(name);
      seats.push({kind: 'ai', profile: player, name});
    }
  }
  return seats;
}

/**
 * The service the arena asks, in process: every profile offered in dev (and those that need an LLM, with one), its
 * clock the request's own, so the time a request is given is its `respondBy`. Its log is the given one, or none.
 */
export function arenaPlayers(
  entries: readonly CatalogEntry[],
  opts: {llm?: LlmProvider; log?: Log} = {},
): ArenaPlayers {
  const usage = new Map<string, Usage>();
  const missed = new Map<string, string>();
  const reasons = new Map<string, string>();
  const counted = entries.map((entry): CatalogEntry => {
    const player: AiPlayer = {
      async act(request, ctx) {
        try {
          const decision = await entry.player.act(request, ctx);
          if (decision.usage) usage.set(request.id, decision.usage);
          if (decision.missed !== undefined) missed.set(request.id, decision.missed);
          return decision;
        } catch (err) {
          // Its name only, as the service logs it: never what the error says.
          reasons.set(request.id, ctx.signal?.aborted ? 'cancelled' : errorName(err));
          throw err;
        }
      },
    };
    return {...entry, player};
  });
  let clock = ARENA_EPOCH;
  const service = new AiService({
    appEnv: 'dev',
    catalog: new Catalog(counted, 'dev', opts.llm !== undefined),
    ...(opts.llm ? {llm: opts.llm} : {}),
    build: {version: 'arena', revision: undefined},
    now: () => clock,
    log: opts.log ?? (() => {}),
  });
  return {
    profiles: service.profiles().profiles,
    async act(request) {
      clock = request.now;
      try {
        const answer = await service.act(request);
        const cost = usage.get(request.id);
        const why = missed.get(request.id);
        return {
          answer,
          ...(cost ? {usage: cost} : {}),
          ...(why === undefined ? {} : {missed: why}),
        };
      } catch (err) {
        const code = err instanceof ServiceError ? err.code : errorName(err);
        throw new ArenaFailure(
          reasons.get(request.id) ?? (code === 'failed' ? 'not of the contract' : code),
        );
      } finally {
        usage.delete(request.id);
        missed.delete(request.id);
        reasons.delete(request.id);
      }
    },
    end: (end) => service.end(end),
  };
}

export interface ArenaRun extends Omit<ArenaGame, 'seats' | 'seed'> {
  /** Who sits, in order before each game's shuffle ({@link seatMix}). */
  seats: readonly ArenaSeat[];
  games: number;
  /** Game `n` (from 1) plays seed `<seed>-<n>`, its seats shuffled by it. */
  seed: string;
  /**
   * Games played at once (default 1): a real LLM answers several seats at a time. Each game is still one seat at a
   * time, and the records come in game order; the mock's draws interleave, so a mock run repeats at the same number.
   */
  parallel?: number;
  /** After each game, as it ends: its record, or why it failed. */
  onGame?: (n: number, done: GameRecord | Error) => void;
}

/** A run of games; a game that fails is named, and the run goes on. */
export async function runArena(
  run: ArenaRun,
): Promise<{records: GameRecord[]; failed: Array<{seed: string; error: string}>}> {
  const {games, seed: base, onGame, seats: order, parallel = 1, ...table} = run;
  const done: Array<GameRecord | {seed: string; error: string}> = [];
  let next = 1;
  const play = async (): Promise<void> => {
    for (let n = next++; n <= games; n = next++) {
      const seed = `${base}-${n}`;
      const seats = deriveRng(seed, 'seats').shuffle(order);
      try {
        const record = await playGame({...table, seats, seed});
        done[n - 1] = record;
        onGame?.(n, record);
      } catch (err) {
        const error = err instanceof Error ? err : new Error(String(err));
        done[n - 1] = {seed, error: error.message};
        onGame?.(n, error);
      }
    }
  };
  await Promise.all(Array.from({length: Math.max(1, Math.min(parallel, games))}, play));
  return {
    records: done.filter((d): d is GameRecord => 'outcome' in d),
    failed: done.filter((d): d is {seed: string; error: string} => 'error' in d),
  };
}

interface Turn {
  step: number;
  attempt: number;
  refusals: number;
  /** The fallback plays the rest of this step. */
  fallback: boolean;
  /** What the seat saw when it last made no move: it waits until that changes. */
  idle?: string;
}

type Moved = 'ok' | 'stale' | {refused: string};

/** Plays one game to its end; throws when it stalls. */
export async function playGame(game: ArenaGame): Promise<GameRecord> {
  const {def, seed, players} = game;
  const {module, ui} = def;
  const count = game.seats.length;
  const lang = game.lang ?? 'zh';
  const words = WORDS[lang];
  const answerMs = game.answerMs ?? 60_000;
  const maxCommands = game.maxCommands ?? 5_000;
  const rng = deriveRng(seed, 'arena');
  const settings = module.settings.schema.parse({
    ...module.settings.defaults(count, 'online'),
    ...game.settings,
  }) as Record<string, unknown>;
  const issues = module.settings.validate(settings, count, 'online');
  if (issues.length > 0) {
    throw new Error(
      `${module.id} doesn't start with ${count} players: ${issues.map((i) => i.code).join(', ')}`,
    );
  }
  const numbers = Array.from({length: count}, (_, i) => i + 1);
  const seatOf = (seat: Seat): ArenaSeat => game.seats[seat - 1]!;
  const table: RenderContext = {
    lang,
    code: '0000',
    mode: 'online',
    seats: numbers.map((seat) => ({
      seat,
      name: seatOf(seat).name,
      host: seat === 1,
      fake: seatOf(seat).kind === 'fake',
      status: 'active',
    })),
  };
  const actSeats: ActSeat[] = numbers.map((seat) => ({
    seat,
    name: seatOf(seat).name,
    kind: seatOf(seat).kind,
    status: 'active',
  }));
  const aiSeats = numbers.filter((seat) => seatOf(seat).kind === 'ai');
  const gameId = `arena-${seed}`;

  let now = ARENA_EPOCH;
  let state: unknown = module.initial();
  let events = 0;
  const apply = (list: readonly GameEvent[]): void => {
    for (const event of list) {
      state = module.evolve(state, event);
      events += 1;
    }
  };
  apply(
    module.setup({
      players: count,
      settings,
      mode: 'online',
      rng: deriveRng(seed, 'setup'),
      now,
      ...(module.content ? {content: game.content ?? drawContent(module.content, seed)} : {}),
    }),
  );

  const records: SeatRecord[] = numbers.map(() => ({
    requests: 0,
    failures: 0,
    failedBy: {},
    missedBy: {},
    moves: 0,
    refused: 0,
    fallbacks: 0,
    autoplayed: 0,
    says: 0,
    chars: 0,
    ms: [],
    msByPrompt: {},
    llmByPrompt: {},
  }));
  const news = new Map<Seat, News[]>();
  const turns = new Map<Seat, Turn>();
  let phase = module.phase(state);
  let step = 1;
  let commands = 0;
  let deadlines = 0;

  const tell = (seat: Seat, items: readonly News[]): void => {
    if (items.length > 0) news.set(seat, [...(news.get(seat) ?? []), ...items].slice(-NEWS_MAX));
  };
  const turnOf = (seat: Seat): Turn => {
    const turn = turns.get(seat);
    if (turn?.step === step) return turn;
    const fresh: Turn = {step, attempt: 0, refusals: 0, fallback: false};
    turns.set(seat, fresh);
    return fresh;
  };
  const seen = (seat: Seat): string =>
    JSON.stringify([module.view(state, {seat}), module.prompts(state, seat)]);
  const holds = (seat: Seat): boolean => {
    const {idle} = turnOf(seat);
    return idle !== undefined && idle === seen(seat);
  };
  /** The seats the game waits on (its `awaited`, else every seat) that have a prompt to answer. */
  const waiting = (): Seat[] =>
    (module.awaited ? module.awaited(state) : numbers).filter((seat) =>
      module.prompts(state, seat).some(isOpen),
    );

  /** One command, as the runner dispatches it: decided, folded, the step moved at a phase change, its news told. */
  const dispatch = (actor: Actor, action: unknown): Rejection | undefined => {
    const before = state;
    const result = module.decide(state, {actor, now, action}, deriveRng(seed, `cmd:${events + 1}`));
    if (isRejection(result)) return result;
    apply(result);
    commands += 1;
    now += 1000 + rng.int(4000);
    for (const seat of aiSeats) tell(seat, announced(def, before, state, seat, table));
    const next = module.phase(state);
    if (next !== phase) {
      phase = next;
      step += 1;
    }
    return undefined;
  };

  /** A move of an AI seat, as the bot's `move` applies it. */
  const move = (seat: Seat, at: number, m: Move): Moved => {
    if (at !== step || module.outcome(state)) return 'stale';
    let action: unknown;
    if ('prompt' in m) {
      const option = module
        .prompts(state, seat)
        .find((p) => p.key === m.prompt)
        ?.options.find((o) => o.arg === m.option);
      if (!option) return {refused: words.notOffered};
      action = option.action;
    } else if ('text' in m) {
      action = module.parseText?.(state, seat, m.text);
      if (action === undefined) return {refused: words.noText};
    } else {
      if (module.commands?.includes(m.command)) {
        action = module.command?.(state, seat, m.command, m.args ?? '');
      }
      if (action === undefined) return {refused: words.noCommand(m.command)};
    }
    const refusal = isRejection(action) ? action : dispatch({seat}, action);
    return refusal ? {refused: ui.rejection(refusal, lang)} : 'ok';
  };

  /**
   * The game's `autoplay` plays the seat's turn — a fake player's, or an AI seat's fallback, as the bot's does (never a
   * self-destruct) — at most 8 moves in one go.
   */
  const autoplay = (seat: Seat): number => {
    const at = step;
    const playsFor: AutoplayFor = seatOf(seat).kind === 'ai' ? 'fallback' : 'fake';
    let applied = 0;
    while (applied < FALLBACK_MOVES && step === at && waiting().includes(seat)) {
      const action = module.autoplay
        ? module.autoplay(state, seat, rng, playsFor)
        : rng.pick(
            rng.pick(module.prompts(state, seat).filter(isOpen)).options.filter((o) => !o.aside),
          ).action;
      if (action === undefined || dispatch({seat}, action) !== undefined) break;
      applied += 1;
    }
    records[seat - 1]!.autoplayed += applied;
    return applied;
  };

  /** Words an AI seat says go where the game routes them now, if that is still the channel its request named. */
  const relay = (seat: Seat, channel: string, text: string): boolean => {
    const others = numbers.filter((s) => s !== seat);
    const talk = module.talk ? module.talk(state, seat) : {channel: 'table', to: others};
    if (!talk || talk.channel !== channel) return false;
    for (const to of talk.to) {
      if (seatOf(to).kind === 'ai') tell(to, [{kind: 'talk', from: seat, channel, text}]);
    }
    return true;
  };

  /** Asks an AI seat the game waits on, and applies its answer. */
  const ask = async (seat: Seat): Promise<void> => {
    const turn = turnOf(seat);
    const record = records[seat - 1]!;
    const me = seatOf(seat);
    if (me.kind !== 'ai') return;
    turn.attempt += 1;
    const asked = seen(seat);
    const request = ActRequest.parse(
      actRequest({
        def,
        state,
        seat,
        table,
        seats: actSeats,
        settings,
        profile: me.profile,
        gameId,
        step,
        attempt: turn.attempt,
        now,
        respondBy: now + answerMs,
        news: news.get(seat) ?? [],
      }),
    );
    news.delete(seat);
    const started = performance.now();
    let answer: ActResponse;
    let asksLlm: boolean;
    try {
      const got = await players.act(request);
      answer = got.answer;
      asksLlm = got.usage !== undefined || got.missed !== undefined;
      record.usage = addUsage(record.usage, got.usage);
      if (got.missed !== undefined) {
        record.missedBy[got.missed] = (record.missedBy[got.missed] ?? 0) + 1;
      }
    } catch (err) {
      const reason = err instanceof ArenaFailure ? err.reason : errorName(err);
      record.failures += 1;
      record.failedBy[reason] = (record.failedBy[reason] ?? 0) + 1;
      record.fallbacks += 1;
      turn.fallback = true;
      return;
    }
    record.requests += 1;
    const took = performance.now() - started;
    record.ms.push(took);
    // The arena asks a seat only when the game waits on it: a prompt is always there.
    const key = promptWaiting(request)?.key ?? 'news';
    (record.msByPrompt[key] ??= []).push(took);
    if (asksLlm) (record.llmByPrompt[key] ??= []).push(took);
    if (answer.say !== undefined && request.talk && relay(seat, request.talk.channel, answer.say)) {
      record.says += 1;
      record.chars += [...answer.say].length;
    }
    for (const m of answer.moves) {
      const moved = move(seat, request.step, m);
      if (moved === 'stale') return;
      if (moved !== 'ok') {
        record.refused += 1;
        turn.refusals += 1;
        tell(seat, [{kind: 'refused', text: moved.refused}]);
        if (turn.refusals >= REFUSALS) {
          record.fallbacks += 1;
          turn.fallback = true;
        }
        return;
      }
      record.moves += 1;
    }
    // "Nothing yet", or moves that left it waiting: asked again once it sees something else than it was asked with.
    if (step === request.step) turn.idle = asked;
  };

  for (;;) {
    const outcome = module.outcome(state);
    if (outcome) {
      const end: GameEnd = {
        protocol: PROTOCOL,
        game: {
          id: gameId,
          type: module.id,
          rulesVersion: module.rulesVersion,
          mode: 'online',
          lang,
        },
        outcome: {
          winners: outcome.winners,
          reason: outcome.reason,
          results: outcome.results.map((r) => ({
            seat: r.seat,
            won: r.won,
            ...(r.role === undefined ? {} : {role: r.role}),
            ...(r.team === undefined ? {} : {team: r.team}),
            ...(r.survived === undefined ? {} : {survived: r.survived}),
          })),
        },
      };
      players.end(end);
      return {
        game: module.id,
        seed,
        seats: [...game.seats],
        outcome,
        final: module.view(state, 'omniscient'),
        commands,
        deadlines,
        bySeat: records,
        gameMs: now - ARENA_EPOCH,
      };
    }
    if (commands >= maxCommands) {
      throw new Error(`${module.id} ${seed}: no end after ${commands} commands`);
    }
    const awaited = waiting();
    const ready = awaited.filter((seat) => !holds(seat));
    if (ready.length > 0) {
      const seat = rng.pick(ready);
      const turn = turnOf(seat);
      turn.idle = undefined;
      if (seatOf(seat).kind === 'ai' && !turn.fallback) {
        await ask(seat);
      } else if (autoplay(seat) === 0) {
        turn.idle = seen(seat);
      }
      continue;
    }
    // Every seat the game waits on holds: an AI seat's `respondBy` passes, and its fallback plays.
    const late = awaited.find((seat) => seatOf(seat).kind === 'ai' && !turnOf(seat).fallback);
    if (late !== undefined) {
      const turn = turnOf(late);
      turn.fallback = true;
      turn.idle = undefined;
      records[late - 1]!.fallbacks += 1;
      continue;
    }
    const [first] = [...(module.deadlines?.(state) ?? [])].sort((a, b) => a.at - b.at);
    if (!first) {
      throw new Error(
        `${module.id} ${seed}: stalled after ${commands} commands: nobody can move and no deadline is open`,
      );
    }
    now = Math.max(now, first.at);
    const refused = dispatch('system', first.action);
    if (refused) {
      throw new Error(`${module.id} ${seed}: its deadline was refused (${refused.rejected})`);
    }
    deadlines += 1;
  }
}
