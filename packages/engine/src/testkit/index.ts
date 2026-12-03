import {
  isRejection,
  type Command,
  type DevDeal,
  type GameDef,
  type GameEvent,
  type GameModule,
  type Outcome,
  type Rejection,
  type Viewer,
} from '../contract.js';
import {deriveRng} from '../rng.js';
import type {Mode, Seat} from '../types.js';

/**
 * The engine's test kit (03 §14): random legal play, replay, and the secrecy and plain-JSON checks every game's
 * tests use. It needs no Telegram, no database and no clock. fast-check drives it from the outside: a property test
 * generates seeds and player counts, and calls {@link playRandom}.
 */

/** Any game module, whatever its types: the kit is generic over all of them. */
type AnyModule = GameModule<any, any, any, any, any>;

const moduleOf = (game: AnyModule | GameDef): AnyModule => ('module' in game ? game.module : game);

/**
 * A seat's prompts that wait on it: one without options is a finished part, shown until the phase ends, and one
 * with only `aside` options (Werewolf's ⚡) waits on nobody. Only those options are played.
 */
const open = (module: AnyModule, state: unknown, seat: Seat) =>
  module
    .prompts(state, seat)
    .map((p) => ({...p, options: p.options.filter((o) => !o.aside)}))
    .filter((p) => p.options.length > 0);

/** 2026-10-02 12:00 in Taipei: the default start of a test game's clock. */
export const TEST_EPOCH = Date.UTC(2026, 9, 2, 4, 0);

export interface PlayOptions {
  players: number;
  /** The game's seed: the same seed plays the same game. */
  seed: string;
  /** Merged over `defaults(players, mode)`. */
  settings?: Record<string, unknown>;
  mode?: Mode;
  /** Fail when the game hasn't ended after this many accepted commands. Default 10 000. */
  maxCommands?: number;
  /** The clock at setup (epoch ms). Default {@link TEST_EPOCH}. */
  start?: number;
  /**
   * How often (0…1) to let the earliest deadline pass instead of acting, so timeouts get played too. A deadline is
   * always used when no seat has anything to do. Default 0.1.
   */
  timeouts?: number;
  /** The owner's dev tools' part of the deal (16): pinned roles, a shield from the start. */
  dev?: DevDeal;
  /** What a game's `content` hook would get from the bot (P6: 誰是臥底's word pair), handed to `setup`. */
  content?: unknown;
  /** Called after every event: invariant checks. */
  onEvent?(state: unknown, event: GameEvent, index: number): void;
  /**
   * Called for every command `decide` answered, with the state it was decided in and the answer: checks on what a
   * command's dispatch would log — its actor and the event types it appends (S6, the review before P6's C3).
   */
  onCommand?(state: unknown, command: Command<unknown>, result: GameEvent[] | Rejection): void;
}

export interface PlayResult<State = unknown, Event extends GameEvent = GameEvent> {
  state: State;
  /** The log as the store would hold it: a game's `scrub` has rewritten what it erases (D10). */
  events: Event[];
  /** Accepted commands, deadlines included. */
  commands: number;
  /** Commands `decide` refused (random options can be illegal for a seat, e.g. a good player's Fail). */
  rejections: number;
  outcome: Outcome;
}

/**
 * Play one game to the end with random legal moves: each step, a random seat with an open prompt plays the game's
 * `autoplay` move or a random option, or the earliest deadline passes. Every event is checked to be plain JSON, and
 * so are the state after every command (they are stored and snapshotted as JSON) and every viewer's view of it (they
 * cross the wire to the AI service); a game's `scrub` rewrites the log
 * after every command, as the store does in the commit; `evolve` must refuse an unknown event type
 * ({@link assertStrictEvolve}). Throws when the game gets stuck (nothing to do and no
 * deadline, or only refusals) or doesn't end within `maxCommands`.
 */
export function playRandom(game: AnyModule | GameDef, opts: PlayOptions): PlayResult {
  const module = moduleOf(game);
  const mode = opts.mode ?? 'in_person';
  const rng = deriveRng(opts.seed, 'testkit');
  let now = opts.start ?? TEST_EPOCH;
  const settings = module.settings.schema.parse({
    ...module.settings.defaults(opts.players, mode),
    ...opts.settings,
  });
  const issues = module.settings.validate(settings, opts.players, mode);
  if (issues.length > 0) {
    throw new Error(`invalid settings for ${opts.players} players: ${JSON.stringify(issues)}`);
  }
  const events: GameEvent[] = [];
  let state: unknown = module.initial();
  const apply = (list: readonly GameEvent[]): void => {
    for (const event of list) {
      assertPlainJson(event, `event ${events.length + 1} (${event.type})`);
      state = module.evolve(state, event);
      events.push(event);
      opts.onEvent?.(state, event, events.length - 1);
    }
    assertPlainJson(state, `the state after event ${events.length}`);
    // Views cross the wire to the AI service (0.2.0's 04 §6): a Set or an undefined fails here, not there.
    for (const viewer of viewersOf(module, state, opts.players)) {
      assertPlainJson(
        module.view(state, viewer),
        `the ${viewerName(viewer)} view after event ${events.length}`,
      );
    }
    const history = () => events.map((event, i) => ({seq: i + 1, event}));
    for (const {seq, event} of module.scrub?.(list, history) ?? []) {
      assertPlainJson(event, `rewritten event ${seq} (${event.type})`);
      events[seq - 1] = event;
    }
  };
  apply(
    module.setup({
      players: opts.players,
      settings,
      mode,
      rng: deriveRng(opts.seed, 'setup'),
      now,
      ...(opts.dev ? {dev: opts.dev} : {}),
      ...(opts.content === undefined ? {} : {content: opts.content}),
    }),
  );
  assertStrictEvolve(module, state);

  const max = opts.maxCommands ?? 10_000;
  const timeouts = opts.timeouts ?? 0.1;
  let commands = 0;
  let rejections = 0;
  let refusedInARow = 0;
  while (commands < max) {
    const outcome = module.outcome(state);
    if (outcome) return {state, events, commands, rejections, outcome};
    const seats: Seat[] = [];
    for (let seat = 1; seat <= opts.players; seat++) {
      if (open(module, state, seat).length > 0) seats.push(seat);
    }
    const deadlines = [...(module.deadlines?.(state) ?? [])].sort((a, b) => a.at - b.at);
    let command: Command<unknown>;
    const [first] = deadlines;
    if (first && (seats.length === 0 || rng.int(1_000_000) < timeouts * 1_000_000)) {
      now = Math.max(now, first.at);
      command = {actor: 'system', now, action: first.action};
    } else if (seats.length > 0) {
      const seat = rng.pick(seats);
      const action =
        module.autoplay?.(state, seat, rng) ??
        rng.pick(rng.pick(open(module, state, seat)).options).action;
      command = {actor: {seat}, now, action};
    } else {
      throw new Error(`stuck after ${commands} commands: no seat can act and no deadline is open`);
    }
    const result = module.decide(state, command, deriveRng(opts.seed, `cmd:${events.length + 1}`));
    opts.onCommand?.(state, command, result);
    now += 1000 + rng.int(4000);
    if (isRejection(result)) {
      rejections += 1;
      refusedInARow += 1;
      if (refusedInARow > 500) {
        throw new Error(
          `stuck after ${commands} commands: 500 refusals in a row (${result.rejected})`,
        );
      }
      continue;
    }
    refusedInARow = 0;
    commands += 1;
    apply(result);
  }
  throw new Error(`the game did not end within ${max} commands`);
}

/** The state a log rebuilds to: `initial()` folded through `evolve` — what recovery does at boot. */
export function replay(game: AnyModule | GameDef, events: readonly GameEvent[]): unknown {
  const module = moduleOf(game);
  return events.reduce<unknown>((s, e) => module.evolve(s, e), module.initial());
}

/**
 * Throws unless the game's `evolve` refuses an event type it doesn't know (the review before P6, F3): a log from a
 * newer build — a rollback with a game in flight — must fail inside recovery's per-game `try`, which ends that game,
 * not fold to `undefined` and break whatever draws the state next. {@link playRandom} checks it once per game.
 */
export function assertStrictEvolve(game: AnyModule | GameDef, state?: unknown): void {
  const module = moduleOf(game);
  let folded: unknown;
  try {
    folded = module.evolve(state ?? module.initial(), {type: '__unknown__'});
  } catch {
    return;
  }
  throw new Error(
    `${module.id}: evolve folded an unknown event type to ${JSON.stringify(folded)} instead of throwing`,
  );
}

/** Every viewer a game has: each seat, the public view, and the omniscient one once the game is over. */
export function viewersOf(game: AnyModule | GameDef, state: unknown, players: number): Viewer[] {
  const module = moduleOf(game);
  const viewers: Viewer[] = ['public'];
  for (let seat = 1; seat <= players; seat++) viewers.push({seat});
  if (module.outcome(state)) viewers.push('omniscient');
  return viewers;
}

const viewerName = (viewer: Viewer): string =>
  typeof viewer === 'object' ? `seat ${viewer.seat}` : viewer;

/**
 * The secrecy check (03 §5): two states that differ only in something `viewers` may not know must look the same
 * to each of them — the same view, and for a seat the same prompts. Build `other` by changing one seat's secret
 * (its vote, its card, the lucky number…), and pass every viewer who mustn't know it. `see` is what else a seat gets
 * of a state (the request an AI seat is sent: `@boardless/ai-protocol/testkit`), which must be the same too.
 */
export function assertHidden(
  game: AnyModule | GameDef,
  state: unknown,
  other: unknown,
  viewers: readonly Viewer[],
  see?: (state: unknown, seat: Seat) => unknown,
): void {
  const module = moduleOf(game);
  for (const viewer of viewers) {
    const a = module.view(state, viewer);
    const b = module.view(other, viewer);
    if (!deepEqual(a, b)) {
      throw new Error(
        `${viewerName(viewer)} can tell the two states apart: ${JSON.stringify(a)} vs ${JSON.stringify(b)}`,
      );
    }
    if (typeof viewer === 'object') {
      const pa = module.prompts(state, viewer.seat);
      const pb = module.prompts(other, viewer.seat);
      if (!deepEqual(pa, pb)) {
        throw new Error(
          `${viewerName(viewer)}'s prompts differ: ${JSON.stringify(pa)} vs ${JSON.stringify(pb)}`,
        );
      }
      const sa = see?.(state, viewer.seat);
      const sb = see?.(other, viewer.seat);
      if (!deepEqual(sa, sb)) {
        throw new Error(
          `${viewerName(viewer)} is sent different things: ${JSON.stringify(sa)} vs ${JSON.stringify(sb)}`,
        );
      }
    }
  }
}

/**
 * Throws unless `value` is plain JSON that survives a round trip unchanged: objects, arrays, strings, finite
 * numbers, booleans and null — no `undefined`, `Map`, `Set`, `Date`, class instance or NaN.
 */
export function assertPlainJson(value: unknown, where = 'value', path = '$'): void {
  if (path === '$' && isPlainJson(value)) return;
  if (value === null || typeof value === 'string' || typeof value === 'boolean') return;
  if (typeof value === 'number') {
    if (!Number.isFinite(value))
      throw new Error(`${where}: ${path} is ${value}, not a finite number`);
    return;
  }
  if (Array.isArray(value)) {
    value.forEach((item, i) => assertPlainJson(item, where, `${path}[${i}]`));
    return;
  }
  if (typeof value === 'object') {
    const proto = Object.getPrototypeOf(value) as unknown;
    if (proto !== Object.prototype && proto !== null) {
      throw new Error(`${where}: ${path} is a ${value.constructor.name}, not a plain object`);
    }
    for (const [key, item] of Object.entries(value)) {
      assertPlainJson(item, where, `${path}.${key}`);
    }
    return;
  }
  throw new Error(`${where}: ${path} is ${typeof value}, which JSON can't hold`);
}

/** {@link assertPlainJson}'s question without the path it names: the kit asks it of every view after every command. */
function isPlainJson(value: unknown): boolean {
  if (value === null || typeof value === 'string' || typeof value === 'boolean') return true;
  if (typeof value === 'number') return Number.isFinite(value);
  // `every` skips an array's holes, as assertPlainJson's `forEach` does.
  if (Array.isArray(value)) return value.every((item) => isPlainJson(item));
  if (typeof value !== 'object') return false;
  const proto = Object.getPrototypeOf(value) as unknown;
  if (proto !== Object.prototype && proto !== null) return false;
  for (const key in value) {
    if (Object.hasOwn(value, key) && !isPlainJson((value as Record<string, unknown>)[key])) {
      return false;
    }
  }
  return true;
}

/** Structural equality of plain data (key order doesn't matter). */
export function deepEqual(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  if (Array.isArray(a) && Array.isArray(b)) {
    return a.length === b.length && a.every((item, i) => deepEqual(item, b[i]));
  }
  const ka = Object.keys(a);
  const kb = Object.keys(b);
  if (ka.length !== kb.length) return false;
  return ka.every(
    (k) =>
      Object.hasOwn(b, k) &&
      deepEqual((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k]),
  );
}
