import {randomBytes} from 'node:crypto';
import {existsSync} from 'node:fs';
import {
  deriveRng,
  isOpen,
  isRejection,
  type Actor,
  type Deadline,
  type DevDeal,
  type DevStance,
  type GameDef,
  type GameEvent,
  type GameRegistry,
  type Lang,
  type Outcome,
  type Prompt,
  type Rejection,
  type RenderContext,
  type SeatInfo,
  type UiButton,
  type UiMessage,
} from '@boardless/engine';
import type {AssetCatalog} from '../assets.js';
import {errorText, type Log} from '../log.js';
import type {Store} from '../store/database.js';
import type {GameRow} from '../store/games.js';
import type {UiKind} from '../store/ui-messages.js';
import {displayName, type UserRow} from '../store/users.js';
import {tableCopy, type TableCopy} from '../tables/copy.js';
import {langFor} from '../telegram/i18n.js';
import {
  bindOptions,
  encodeCallback,
  RESERVED_NS,
  withoutButtons,
  type CallbackData,
} from '../transport/callback.js';
import type {Outbox, Slot, Track} from '../transport/outbox.js';
import {
  hostIdle,
  renderContext,
  tableContext,
  type Audience,
  type TableContext,
} from './context.js';
import type {Content, ContentPrepare, ContentRequest, ContentSources} from './content.js';
import {pickPicture} from './pictures.js';
import type {Scheduler} from './scheduler.js';

/** A game being played: its row, its rules and UI, and its state rebuilt from the log (03 §9: cached in memory). */
interface LiveGame {
  game: GameRow;
  def: GameDef;
  state: unknown;
  /** The last event's seq. */
  seq: number;
  phase: string;
}

export type DispatchResult =
  | {ok: true; events: readonly GameEvent[]; ended: boolean}
  | {ok: false; reason: 'stale' | 'no_game'}
  | {ok: false; reason: 'rejected'; rejection: Rejection};

/** What a button press on a game prompt came to, for the callback's answer. */
export type PressResult =
  {kind: 'ok'; toast: string} | {kind: 'rejected'; text: string} | {kind: 'stale'};

/** A game ended: finished (`aborted` null), or ended early for a reason (host_ended, idle, rules_changed…). */
export interface GameEnd {
  tableId: number;
  gameId: number;
  aborted: string | null;
}

export interface RunnerOptions {
  store: Store;
  /** Every game's images (the 🖼 role picture). Absent: no pictures (some tests). */
  assets?: AssetCatalog;
  games: GameRegistry;
  outbox: Outbox;
  scheduler: Scheduler;
  log: Log;
  defaultLang: Lang;
  /** The time zone a deadline's clock time is shown in (`TZ`). Default Asia/Taipei. */
  tz?: string;
  /** 128 crypto-random bits per game by default (03 §6); the console's scripted mode passes a fixed source. */
  seed?: () => string;
  /** After a game's end has been committed: the table service shows the post-game card. */
  onGameEnded?: (end: GameEnd) => void;
  /** After every accepted dispatch, a start and a recovery: the dev tools' fake players take their turn. */
  onAfterDispatch?: (gameId: number) => void;
  /** How long a new game shows each chat its role card alone ({@link INTRO_MS}); 0 = no intro (most tests). */
  introMs?: number;
  /** Whether a finished game shows each chat its result alone first (the outro); off in most tests. Default: on. */
  outro?: boolean;
  /** A chat's outro is over: the table service shows it the post-game card. */
  onOutroDone?: (tableId: number, chatId: number) => void;
  /**
   * The owner's chat when the dev tools are on (never in prod): their board carries the 矛盾 buttons while their seat
   * has one set (16), and — with {@link devSight} — the fake players' roles.
   */
  devOwner?: number;
  /** Whether the owner's 🔮 透視 is on (16, dev only): their board lists the fake players' roles. */
  devSight?: () => boolean;
  /**
   * The content a game's deal may need, by kind (P6: `wordPair`, 誰是臥底's word pair): asked in {@link start}
   * before the game's `setup`. A game whose kind has no source here can't start.
   */
  content?: ContentSources;
  /** What a kind of content needs before a start (6b: a custom theme's batch), by kind: {@link prepare}. */
  prepare?: Readonly<Record<string, ContentPrepare>>;
}

/**
 * A new game opens with each chat's role card alone, with ▶️ 看好了，繼續: the board, the sections and the prompts
 * come when the player presses it, or after this long — so nobody's role scrolls away under the rest (the owner's
 * live run, 2026-10-03). The first stage's clock starts when the intro ends.
 */
export const INTRO_MS = 20_000;

/** A game's intro: the chats still on their role card, what was announced to them meanwhile, and its timer. */
interface Intro {
  chats: Set<number>;
  notes: Map<number, UiMessage[]>;
  timer: unknown;
}

/**
 * The countdown in a timed prompt's last seconds (Q30, the two-account live check: five deadlines passed unnoticed in
 * one game): the deadline line is edited at each of these, silently — six edits, one a second from 5 (the owner's check,
 * 2026-10-09, added 4), within Telegram's one message a second per chat.
 */
export const COUNTDOWN_TICKS: readonly number[] = [10, 5, 4, 3, 2, 1];

/**
 * How long the 🖼 role picture stays in the chat. A photo spoiler, once tapped, stays open like a text one (the
 * friends' game), so the secret picture is deleted again after this long, or when the game ends.
 */
export const ROLE_IMAGE_MS = 15_000;

/** A finished game's outro, by table: the chats still on the result, and what each gets next. */
/**
 * One chat's outro (the friends' game, 2026-10-04: three long messages at once): on the result, then on the review,
 * each with ▶️ — and no timer since the owner's check of 2026-10-11: the table may want to talk the game over, and only
 * the reader's own ▶️ moves the chat on to the post-game card.
 */
interface OutroChat {
  stage: 'result' | 'review';
  /** The result as it reads without ▶️. */
  end: UiMessage;
  /** The review: its last message carries ▶️ while the chat is on it. */
  review: UiMessage[];
  /** Whether the game has a record (`GameUi.history`): the review's last message then carries 📜. */
  record: boolean;
}

/**
 * A finished game's review, kept in its chat with 📜 本局紀錄 (Q28: the button instead of `/history`): its last
 * message as drawn, and whether the chat has turned it into the record. In memory — after a restart it is rebuilt
 * from the log on the next press — until the table moves on (a new game, closing).
 */
interface ReviewShown {
  last: UiMessage;
  record: boolean;
}

const newSeed = (): string => randomBytes(16).toString('hex');

const actorName = (actor: Actor): string =>
  typeof actor === 'object' ? `seat:${actor.seat}` : actor;

/** A prompt after it closed, when its game's UI doesn't word it: its last text, marked ⌛, without buttons. */
function closedPrompt(rendered: UiMessage, copy: TableCopy): UiMessage {
  return {text: `${rendered.text}\n${copy.promptClosed()}`};
}

function assertNamespace(prompt: Prompt<unknown>): void {
  if (RESERVED_NS.includes(prompt.ns)) {
    throw new Error(`prompt "${prompt.key}" uses the bot's own callback namespace "${prompt.ns}"`);
  }
}

/**
 * The game runtime (03 §4, §6, §7). Every action goes through one **synchronous** {@link dispatch}: the step check,
 * the game's `decide`, the events appended in one transaction (a snapshot at each phase change), `evolve`, and only
 * then the effects — boards, prompts, announcements — handed to the outbox ("commit, then send"). No `await`
 * anywhere between reading the state and committing its events: grammY handles updates one at a time and Node runs
 * one thing at a time, so two presses can never interleave (03 §9).
 *
 * Renderers only ever see views (S1); the omniscient view is asked for only once the game has an outcome (S2). At
 * boot, {@link recover} rebuilds every open game from its snapshot and log, re-arms its deadlines and brings every
 * player's chat back in line, marking the boards "🔄".
 */
export class GameRunner {
  private readonly live = new Map<number, LiveGame>();
  private readonly byTable = new Map<number, number>();
  private readonly timers = new Map<number, unknown[]>();
  /** Games whose intro is still running (in memory: a restart lines every chat up anyway). */
  private readonly intros = new Map<number, Intro>();
  /** Chats showing the game's record in place of its last section (📜), by game and chat (in memory). */
  private readonly records = new Set<string>();
  /** The deletion timer of each chat's 🖼 role picture, while one is shown (in memory). */
  private readonly imageTimers = new Map<number, unknown>();
  /**
   * The role picture each seat was dealt, by game: seat → asset id (`roles/merlin`), folded from the start of the log
   * once per game and boot ({@link dealtOf}). The picking reads the deal, never the roles now (05 §5).
   */
  private readonly dealtArt = new Map<number, ReadonlyMap<number, string>>();
  /** Tables whose last game's outro is still running (in memory). */
  private readonly outros = new Map<number, Map<number, OutroChat>>();
  /**
   * A game's countdown, while a deadline is in its last seconds: which deadline (its key and time, at this step) and
   * how many seconds its prompts say are left. In memory; a restart picks up at the next tick.
   */
  private readonly countdowns = new Map<
    number,
    {step: number; key: string; at: number; left: number}
  >();
  /** Each chat's review with 📜, by `tableId:chatId`, until the table moves on (in memory). */
  private readonly reviews = new Map<string, ReviewShown>();
  /** The host's boards asking whether to end the game (🏁, by `gameId:chatId`), until answered or the game ends. */
  private readonly ending = new Set<string>();
  /**
   * In person, each seat's last secret refusal, by `gameId:seat` (in memory): its reason is said in the seat's next
   * 👁, not in the alert ({@link refusalText}). Gone with the phase, the seat's next accepted move, or once shown.
   */
  private readonly refusals = new Map<string, Rejection>();
  private readonly clock: Intl.DateTimeFormat;

  constructor(private readonly o: RunnerOptions) {
    this.clock = new Intl.DateTimeFormat('en-GB', {
      timeZone: o.tz ?? 'Asia/Taipei',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hourCycle: 'h23',
    });
  }

  /** The game being played at a table, if any. */
  gameOf(tableId: number): number | undefined {
    return this.byTable.get(tableId);
  }

  /** How many games are being played (for `/health`). */
  count(): number {
    return this.live.size;
  }

  /**
   * What a table's next deal needs before it can start (6b, 07 §5.4: a custom theme's pairs, written by the local
   * LLMs): a promise for the table service to wait on outside any handler — then it starts as usual — or undefined
   * when the start can deal now (no content, or none to prepare). Never rejects.
   */
  prepare(tableId: number, now: number): Promise<unknown> | undefined {
    const {table, seats} = tableContext(this.o.store, tableId, this.o.defaultLang);
    const def = this.o.games.get(table.game_type);
    const kind = def?.module.content;
    const prepare = kind === undefined ? undefined : this.o.prepare?.[kind];
    if (!def || !prepare) return undefined;
    return prepare({
      game: def.module.id,
      tableId: table.id,
      users: seats.flatMap((s) => (s.user_id === null ? [] : [s.user_id])),
      settings: def.module.settings.schema.parse(JSON.parse(table.settings_json)),
      players: seats.length,
      mode: table.mode,
      now,
    });
  }

  /**
   * Deal a new game at a lobby (or finished) table: the setup events and a first snapshot, committed together with
   * the table's new status and step; then role cards, pinned boards and the first prompts. `dev`: the owner's dev
   * tools' part of the deal (16: a pinned role, a 矛盾) — the table service passes it outside prod only.
   */
  start(tableId: number, now: number, dev?: DevDeal): number {
    const {store} = this.o;
    const before = tableContext(store, tableId, this.o.defaultLang);
    const {table, seats} = before;
    if (table.status !== 'lobby' && table.status !== 'finished') {
      throw new Error(`table ${table.code} is ${table.status}: a game can't start`);
    }
    if (this.byTable.has(tableId)) throw new Error(`table ${table.code} already has a game`);
    const def = this.o.games.get(table.game_type);
    if (!def) throw new Error(`table ${table.code} plays an unknown game: ${table.game_type}`);
    const {module} = def;
    const settings = module.settings.schema.parse(JSON.parse(table.settings_json));
    const seed = (this.o.seed ?? newSeed)();
    const intro = def.ui.roleCard && before.audience.length > 0 ? (this.o.introMs ?? INTRO_MS) : 0;
    // What the deal needs from outside the engine (P6: 誰是臥底's word pair), drawn from the game's own seed.
    const content = this.contentFor(def, {
      game: module.id,
      tableId: table.id,
      users: seats.flatMap((s) => (s.user_id === null ? [] : [s.user_id])),
      settings,
      players: seats.length,
      mode: table.mode,
      rng: deriveRng(seed, 'content'),
      now,
    });
    // The first stage begins when every chat can see it, at the latest: its deadline counts from the intro's end.
    const events = module.setup({
      players: seats.length,
      settings,
      mode: table.mode,
      rng: deriveRng(seed, 'setup'),
      now: now + intro,
      ...(dev ? {dev} : {}),
      ...(content ? {content: content.value} : {}),
    });
    const state = events.reduce((s, e) => module.evolve(s, e), module.initial());
    const game = store.transaction(() => {
      const step = store.tables.bumpStep(table.id, now);
      store.tables.setStatus(table.id, 'playing', now);
      const created = store.games.create(
        {
          tableId: table.id,
          gameType: module.id,
          rulesVersion: module.rulesVersion,
          seed,
          settingsJson: JSON.stringify(settings),
          mode: table.mode,
          playerCount: seats.length,
          startStep: step,
        },
        now,
      );
      store.games.addPlayers(
        created.id,
        module.id,
        seats.map((s) => ({
          seat: s.seat_no,
          userId: s.user_id,
          kind: s.kind,
          fakeName: s.fake_name,
        })),
      );
      this.append(created.id, def, events, 0, 'system', now);
      store.games.snapshot(created.id, events.length, JSON.stringify(state));
      // What the content source dealt is recorded with the game (誰是臥底: the game ↔ pair link of schema v5).
      content?.record?.(created.id);
      return created;
    });
    const live: LiveGame = {game, def, state, seq: events.length, phase: module.phase(state)};
    this.live.set(game.id, live);
    this.byTable.set(tableId, game.id);
    this.o.log(`[game] ${table.code} g${game.id} started: ${module.id}, ${seats.length} players`);
    if (dev) {
      // Which seats the dev tools touched, never the role: the log stays as masked as a game's (S6).
      const what = [
        ...(dev.pins ?? []).map((p) => `seat ${p.seat}'s role pinned`),
        ...(dev.stances ?? []).map(
          (s) => `seat ${s.seat} ${s.stance === 'shield' ? 'shielded' : 'speared'}`,
        ),
      ];
      this.o.log(`[dev] ${table.code} g${game.id}: ${what.join(', ')}`);
    }
    if (intro > 0) {
      const gameId = game.id;
      this.intros.set(gameId, {
        chats: new Set(before.audience.map((a) => a.chatId)),
        notes: new Map(),
        timer: this.o.scheduler.setTimeout(() => {
          try {
            this.endIntro(gameId);
          } catch (err) {
            this.o.log(`[game] g${gameId} intro failed: ${errorText(err)}`);
          }
        }, intro),
      });
    }
    // The start is a dispatch from the initial state: what the opening says comes from that difference.
    const empty = module.initial();
    this.render(
      live,
      {state: empty, phase: module.phase(empty)},
      tableContext(store, tableId, this.o.defaultLang),
      {start: true},
    );
    this.arm(live);
    this.o.onAfterDispatch?.(game.id);
    return game.id;
  }

  /**
   * The pipeline (03 §4), synchronous from the step check to the commit. `step`, when given, must be the table's
   * current one (buttons and deadlines carry theirs); typed input and fake players act on "now".
   */
  dispatch(
    gameId: number,
    actor: Actor,
    action: unknown,
    opts: {
      now: number;
      step?: number;
      /** After the commit, before the effects: a reply that must come before the next prompts (typed input). */
      beforeEffects?: (ended: boolean) => void;
    },
  ): DispatchResult {
    const live = this.live.get(gameId);
    if (!live) return {ok: false, reason: 'no_game'};
    const {store} = this.o;
    const {module} = live.def;
    const table = store.tables.get(live.game.table_id)!;
    if (opts.step !== undefined && opts.step !== table.step) return {ok: false, reason: 'stale'};
    const who = actorName(actor);
    const decided = module.decide(
      live.state,
      {actor, now: opts.now, action},
      deriveRng(live.game.seed, `cmd:${live.seq + 1}`),
    );
    if (isRejection(decided)) {
      // A rejection can give a secret away ("good can only play Success"): then it isn't logged at all (S6). Its
      // seat would say who is good, and even without one it would follow the presser's own tap line; unlogged, a
      // refused secret press looks like any stale tap.
      if (!decided.secret) {
        this.o.log(`[game] ${table.code} g${gameId} ${who} rejected (${decided.rejected})`);
      }
      return {ok: false, reason: 'rejected', rejection: decided};
    }
    if (decided.length === 0) return {ok: true, events: [], ended: false};

    const before = {state: live.state, phase: live.phase};
    const state = decided.reduce((s, e) => module.evolve(s, e), live.state);
    const phase = module.phase(state);
    const outcome = module.outcome(state);
    const fromSeq = live.seq;
    store.transaction(() => {
      this.append(gameId, live.def, decided, fromSeq, who, opts.now);
      if (module.scrub) {
        const history = () =>
          store.games
            .events(gameId)
            .map((row) => ({seq: row.seq, event: JSON.parse(row.payload_json) as GameEvent}));
        for (const {seq, event} of module.scrub(decided, history)) {
          store.games.rewrite(gameId, seq, JSON.stringify(event));
        }
      }
      if (phase !== live.phase) {
        store.tables.bumpStep(table.id, opts.now);
        store.games.snapshot(gameId, fromSeq + decided.length, JSON.stringify(state));
      } else {
        store.tables.touch(table.id, opts.now);
      }
      if (outcome) this.finishInStore(live, state, outcome, opts.now);
    });
    // A refusal kept for 👁 is moot once its phase is over, or once its seat has moved since.
    if (phase !== live.phase) this.forgetRefusals(gameId);
    else if (typeof actor === 'object') this.refusals.delete(`${gameId}:${actor.seat}`);
    live.state = state;
    live.seq = fromSeq + decided.length;
    live.phase = phase;
    // One line per dispatch: who, and which event types — never a payload (S6).
    this.o.log(
      `[game] ${table.code} g${gameId} ${who} -> ${decided.map((e) => e.type).join(', ')}`,
    );
    if (outcome) {
      // Over before every card was read (a short game): those chats get their board first, so the end edits it.
      this.endIntro(gameId);
      this.drop(gameId);
    }
    opts.beforeEffects?.(Boolean(outcome));
    this.render(live, before, tableContext(store, table.id, this.o.defaultLang), {
      ended: Boolean(outcome),
    });
    if (outcome) {
      this.o.log(`[game] ${table.code} g${gameId} over: ${outcome.reason}`);
      this.o.onGameEnded?.({tableId: table.id, gameId, aborted: null});
    } else {
      this.arm(live);
      this.o.onAfterDispatch?.(gameId);
    }
    return {ok: true, events: decided, ended: Boolean(outcome)};
  }

  /**
   * A press on a game prompt (`<ns>:<code>:<step>:<arg>`): only the presser's own table, at its current step, and
   * only an option the presser's seat is offered right now — the action comes from the prompt, never the button.
   */
  press(user: UserRow, cb: CallbackData, lang: Lang, now: number): PressResult {
    const seated = this.seatOf(user, cb.code);
    if (!seated) return {kind: 'stale'};
    const {live, seat, step} = seated;
    if (cb.step !== step) return {kind: 'stale'};
    const option = live.def.module
      .prompts(live.state, seat)
      .filter((p) => p.ns === cb.ns)
      .flatMap((p) => p.options)
      .find((o) => o.arg === cb.arg);
    if (!option) return {kind: 'stale'};
    const result = this.dispatch(live.game.id, {seat}, option.action, {now, step: cb.step});
    if (result.ok) return {kind: 'ok', toast: live.def.ui.ack?.(option.action, lang) ?? '✅'};
    if (result.reason === 'rejected') {
      return {kind: 'rejected', text: this.refusalText(live, seat, result.rejection, lang)};
    }
    return {kind: 'stale'};
  }

  /**
   * A refusal's words for its seat. In person, one the game marks secret reads the same for everyone: its reason
   * would name a role on a phone a neighbour may glance at — the witch's "wait for the wolves", the guard's "not the
   * same player twice", Avalon's "good plays Success" — in an alert that stays until OK (the review before P6, F7).
   * The reason waits in the seat's next 👁, opened on purpose. Online, where nobody looks over a shoulder, the game's
   * own words.
   */
  private refusalText(live: LiveGame, seat: number, rejection: Rejection, lang: Lang): string {
    if (!rejection.secret || live.game.mode !== 'in_person') {
      return live.def.ui.rejection(rejection, lang);
    }
    this.refusals.set(`${live.game.id}:${seat}`, rejection);
    return tableCopy(lang).secretRefusal();
  }

  private forgetRefusals(gameId: number): void {
    for (const key of [...this.refusals.keys()]) {
      if (key.startsWith(`${gameId}:`)) this.refusals.delete(key);
    }
  }

  /**
   * Typed input from a seated player (seat numbers, a vote): handled when the game reads it, with a short silent
   * reply. False when the text isn't for the game (or the user isn't playing), so the router can try other things.
   */
  typed(user: UserRow, text: string, lang: Lang, now: number): boolean {
    const seated = this.seatOf(user);
    if (!seated) return false;
    const {live, seat} = seated;
    const action = live.def.module.parseText?.(live.state, seat, text);
    if (action === undefined) return false;
    this.typedMove(user, live, seat, action, lang, now);
    return true;
  }

  /**
   * A typed game command from a seated player (P5: Werewolf's `/boom`, `/duel 5`) — a move no button may show (06 §9):
   * handled like typed input when the player's game reads `name`; false otherwise, so the router answers as for an
   * unknown command.
   */
  command(user: UserRow, name: string, args: string, lang: Lang, now: number): boolean {
    const seated = this.seatOf(user);
    if (!seated) return false;
    const {live, seat} = seated;
    const {module} = live.def;
    if (!module.commands?.includes(name)) return false;
    const action = module.command?.(live.state, seat, name, args);
    if (action === undefined) return false;
    this.typedMove(user, live, seat, action, lang, now);
    return true;
  }

  /** The game commands a user may type now: their game's, while they are seated at it ("did you mean /boom?"). */
  commandsOf(user: UserRow): readonly string[] {
    return this.seatOf(user)?.live.def.module.commands ?? [];
  }

  /** A typed move (or the game's refusal of the text), dispatched with a short silent reply. */
  private typedMove(
    user: UserRow,
    live: LiveGame,
    seat: number,
    action: unknown,
    lang: Lang,
    now: number,
  ): void {
    // The reply lands below the sections, between them and the prompt: it says how to line them up again.
    const hint = tableCopy(lang).tableHint();
    if (isRejection(action)) {
      // The text was for the game but can't be used as it is (`12` at a ten-seat table): say why — in person, a
      // secret reason in 👁 only, since the reply stays in the chat.
      this.o.outbox.send(user.telegram_id, {
        text: `${this.refusalText(live, seat, action, lang)}\n${hint}`,
        silent: true,
      });
      return;
    }
    const say = (reply: string, ended: boolean) =>
      this.o.outbox.send(user.telegram_id, {
        text: ended ? reply : `${reply}\n${hint}`,
        silent: true,
      });
    const ack = live.def.ui.ack?.(action, lang) ?? '✅';
    // An accepted move is acknowledged before its effects: when it closes the phase (the last vote), the next
    // prompt then comes below the "✅ 已投票", not above it (P3's live checks).
    let acked = false;
    const result = this.dispatch(live.game.id, {seat}, action, {
      now,
      beforeEffects: (ended) => {
        acked = true;
        say(ack, ended);
      },
    });
    if (acked) return;
    const reply = result.ok
      ? ack
      : result.reason === 'rejected'
        ? this.refusalText(live, seat, result.rejection, lang)
        : tableCopy(lang).gameMissing();
    say(reply, !this.live.has(live.game.id));
  }

  /**
   * 🖼 on the role card (`pk:<code>:<step>:img`): the seat's role picture, blurred and protected, at the bottom of the
   * chat — deleted again after {@link ROLE_IMAGE_MS} (a tapped photo spoiler stays open) or when the game ends. A
   * second press replaces it. Returns the toast, or undefined for a stale press.
   */
  roleImage(user: UserRow, cb: CallbackData, lang: Lang): string | undefined {
    const seated = this.seatOf(user, cb.code);
    if (!seated) return this.roleImageFinished(user, cb, lang);
    if (cb.step < seated.live.game.start_step) return undefined;
    const {live, seat} = seated;
    const copy = tableCopy(lang);
    const found = this.roleImageFile(live, seat);
    if (!found) return copy.noRoleImage();
    const ctx = tableContext(this.o.store, live.game.table_id, this.o.defaultLang);
    const a = ctx.audience.find((x) => x.seat === seat);
    if (!a) return undefined;
    const seconds = Math.round(ROLE_IMAGE_MS / 1000);
    const slot = this.imageSlot(ctx.table.id, a.chatId);
    this.o.outbox.show(
      slot,
      {
        text: tableCopy(a.lang).roleImageCaption(seconds),
        photo: {asset: found.asset, file: found.file, spoiler: true},
        protect: true,
        silent: true,
      },
      {track: this.track(live, a, ctx.table.step), fresh: true, previous: 'delete'},
    );
    this.o.scheduler.clearTimeout(this.imageTimers.get(a.chatId));
    this.imageTimers.set(
      a.chatId,
      this.o.scheduler.setTimeout(() => {
        this.imageTimers.delete(a.chatId);
        this.o.outbox.remove(slot);
      }, ROLE_IMAGE_MS),
    );
    return copy.roleImageSent(seconds);
  }

  /**
   * 🖼 after the end (the owner's live check of role pictures, 2026-10-13: it said "已過期" the moment the game ended,
   * while 👁 kept answering): the finished game's picture of the seat's role — the same draw as during the game — still
   * blurred and protected, but **kept**: the roles are out once the game is over, so it isn't deleted after
   * {@link ROLE_IMAGE_MS}, only when the table's next game starts or the table closes ({@link flushOutro}). Until then,
   * like 👁 ({@link peekFinished}); a game ended early has an expired 🖼, as its 👁.
   */
  private roleImageFinished(user: UserRow, cb: CallbackData, lang: Lang): string | undefined {
    if (user.active_table_id === null) return undefined;
    const table = this.o.store.tables.get(user.active_table_id);
    if (!table || table.code !== cb.code || this.byTable.has(table.id)) return undefined;
    const last = this.lastFinished(table.id);
    if (!last || cb.step < last.game.start_step) return undefined;
    const played = this.o.store.games
      .players(last.game.id)
      .find((p) => p.user_id === user.telegram_id);
    if (!played) return undefined;
    const ctx = tableContext(this.o.store, table.id, this.o.defaultLang);
    const a = ctx.audience.find((x) => x.chatId === user.telegram_id);
    if (!a) return undefined;
    const game: LiveGame = {
      game: last.game,
      def: last.def,
      state: last.state,
      seq: 0,
      phase: last.def.module.phase(last.state),
    };
    const found = this.roleImageFile(game, played.seat_no, false);
    if (!found) return tableCopy(lang).noRoleImage();
    this.o.scheduler.clearTimeout(this.imageTimers.get(a.chatId));
    this.imageTimers.delete(a.chatId);
    this.o.outbox.show(
      this.imageSlot(table.id, a.chatId),
      {
        text: tableCopy(a.lang).roleImageCaptionKept(),
        photo: {asset: found.asset, file: found.file, spoiler: true},
        protect: true,
        silent: true,
      },
      {
        track: {gameId: last.game.id, seat: played.seat_no, step: table.step},
        fresh: true,
        previous: 'delete',
      },
    );
    return tableCopy(lang).roleImageKept();
  }

  /**
   * The 👁 popup (`pk:<code>:<step>:`): valid for the whole game the role card was dealt in. Right after a secret
   * refusal in person, it says that refusal's reason once instead ({@link refusalText}).
   */
  peek(user: UserRow, cb: CallbackData, lang: Lang): string | undefined {
    const seated = this.seatOf(user, cb.code);
    if (!seated) return this.peekFinished(user, cb, lang);
    if (cb.step < seated.live.game.start_step) return undefined;
    const {live, seat} = seated;
    const key = `${live.game.id}:${seat}`;
    const refused = this.refusals.get(key);
    if (refused) {
      this.refusals.delete(key);
      return tableCopy(lang).secretRefusalPeek(live.def.ui.rejection(refused, lang));
    }
    const ctx = tableContext(this.o.store, live.game.table_id, this.o.defaultLang);
    return live.def.ui.peek?.(
      live.def.module.view(live.state, {seat}),
      renderContext(ctx, lang, seat),
    );
  }

  /**
   * 🏁 on the host's board: ask whether to end the game on the board itself, or take the question back (`ask`
   * false). False when the table has no game running, or the chat is still on its role card: the caller asks in a
   * message instead.
   */
  askEnd(tableId: number, chatId: number, ask: boolean): boolean {
    const gameId = this.byTable.get(tableId);
    const live = gameId === undefined ? undefined : this.live.get(gameId);
    if (!live) return false;
    const key = `${live.game.id}:${chatId}`;
    const ctx = tableContext(this.o.store, tableId, this.o.defaultLang);
    const a = ctx.audience.find((x) => x.chatId === chatId);
    if (!a || this.held(live, a)) return false;
    if (ask) this.ending.add(key);
    else this.ending.delete(key);
    this.o.outbox.show(this.slot(ctx, a, 'board'), this.board(live, ctx, a, {}), {
      track: this.track(live, a, ctx.table.step),
    });
    return true;
  }

  /**
   * 👁 on a finished game's role card (the owner's check, 2026-10-11: "看身分" had expired the moment the game ended,
   * while the table was still talking it over): the seat's 👁 at the end, from the game rebuilt from its log — until
   * the table's next game starts. A game ended early has no outcome: its card has expired, as before.
   */
  private peekFinished(user: UserRow, cb: CallbackData, lang: Lang): string | undefined {
    if (user.active_table_id === null) return undefined;
    const table = this.o.store.tables.get(user.active_table_id);
    if (!table || table.code !== cb.code || this.byTable.has(table.id)) return undefined;
    const last = this.lastFinished(table.id);
    if (!last || cb.step < last.game.start_step || !last.def.ui.peek) return undefined;
    const played = this.o.store.games
      .players(last.game.id)
      .find((p) => p.user_id === user.telegram_id);
    if (!played) return undefined;
    const ctx = tableContext(this.o.store, table.id, this.o.defaultLang);
    return last.def.ui.peek(last.def.module.view(last.state, {seat: played.seat_no}), {
      ...renderContext(ctx, lang, played.seat_no),
      seats: last.seats,
    });
  }

  /**
   * End a game early (the host's 🏁, an idle game, a closing table): committed with the table back to finished,
   * then every board and prompt is closed and every seat told why (unless the table itself is closing).
   */
  abort(gameId: number, reason: string, now: number): void {
    const live = this.live.get(gameId);
    if (!live) return;
    const {store} = this.o;
    store.transaction(() => {
      store.games.abort(gameId, reason, now);
      this.scrubEnded(live.def, gameId);
      store.tables.bumpStep(live.game.table_id, now);
      store.tables.setStatus(live.game.table_id, 'finished', now);
    });
    const held = this.closeIntro(live);
    this.drop(gameId);
    const ctx = tableContext(store, live.game.table_id, this.o.defaultLang);
    const {module, ui} = live.def;
    for (const a of ctx.audience) {
      const copy = tableCopy(a.lang);
      if (held.has(a.chatId)) {
        // Still on its role card: no board or prompt was ever sent, only the reason.
        if (reason !== 'table_closed') this.o.outbox.send(a.chatId, {text: copy.gameEnded(reason)});
        continue;
      }
      const rc = renderContext(ctx, a.lang, a.seat);
      const view = module.view(live.state, {seat: a.seat});
      const board = withoutButtons(ui.board(view, rc));
      this.o.outbox.show(
        this.slot(ctx, a, 'board'),
        {...board, text: `${board.text}\n${copy.gameEndedBoard()}`, silent: true},
        {track: this.track(live, a, ctx.table.step)},
      );
      for (const p of module.prompts(live.state, a.seat)) {
        this.o.outbox.retire(
          this.slot(ctx, a, 'prompt', p.key),
          closedPrompt(ui.prompt(p, view, rc), copy),
        );
      }
      // The sections as the game left them, without 📜 (and showing the result, not the record), then retired.
      this.sections(live, ctx, a, {ended: true});
      this.dropImage(ctx.table.id, a.chatId);
      this.o.outbox.retireKind(a.chatId, ctx.table.id, 'section');
      if (reason !== 'table_closed') this.o.outbox.send(a.chatId, {text: copy.gameEnded(reason)});
    }
    this.o.log(`[game] ${ctx.table.code} g${gameId} ended early: ${reason}`);
    this.o.onGameEnded?.({tableId: ctx.table.id, gameId, aborted: reason});
  }

  /** Redraw every board and section of a table (a name, the host or a seat's state changed). */
  refresh(tableId: number): void {
    const live = this.liveAt(tableId);
    if (!live) return;
    const ctx = tableContext(this.o.store, tableId, this.o.defaultLang);
    for (const a of ctx.audience) {
      // A chat still on its role card gets its board when the intro ends.
      if (this.held(live, a)) continue;
      this.o.outbox.show(this.slot(ctx, a, 'board'), this.board(live, ctx, a, {}), {
        track: this.track(live, a, ctx.table.step),
      });
      this.sections(live, ctx, a);
    }
  }

  /** `/table` during a game: the board (pinned), the sections and the open prompts again, at the bottom of the chat. */
  resend(tableId: number, chatId: number): void {
    const live = this.liveAt(tableId);
    if (!live) return;
    const ctx = tableContext(this.o.store, tableId, this.o.defaultLang);
    const a = ctx.audience.find((x) => x.chatId === chatId);
    if (!a) return;
    if (this.held(live, a)) return this.release(live, a.chatId);
    this.lineUp(live, ctx, a, {previous: 'delete'});
  }

  /**
   * ▶️ 看好了，繼續 on a new game's role card: this chat's intro ends — the board, the sections and the prompts
   * come. Answered by state, whatever the step (a fast leader may already have moved the phase on); a press after
   * the intro only tidies the card (a restart leaves its button behind).
   */
  ready(tableId: number, chatId: number): void {
    const live = this.liveAt(tableId);
    if (!live) return;
    const ctx = tableContext(this.o.store, tableId, this.o.defaultLang);
    const a = ctx.audience.find((x) => x.chatId === chatId);
    if (!a) return;
    if (this.held(live, a)) return this.release(live, a.chatId);
    if (live.def.ui.roleCard) {
      this.o.outbox.show(this.slot(ctx, a, 'role'), this.roleCard(live, ctx, a), {
        track: this.track(live, a, ctx.table.step),
      });
    }
  }

  /** `/role`: the role card again, at the bottom of the chat (the old one deleted). False when there is none. */
  role(tableId: number, chatId: number): boolean {
    const live = this.liveAt(tableId);
    if (!live?.def.ui.roleCard) return false;
    const ctx = tableContext(this.o.store, tableId, this.o.defaultLang);
    const a = ctx.audience.find((x) => x.chatId === chatId);
    if (!a) return false;
    // At the bottom of the chat, below the sections: the card says how to line them up again.
    const card = this.roleCard(live, ctx, a);
    this.o.outbox.show(
      this.slot(ctx, a, 'role'),
      {...card, text: `${card.text}\n${tableCopy(a.lang).tableHint()}`},
      {track: this.track(live, a, ctx.table.step), fresh: true, previous: 'delete'},
    );
    return true;
  }

  /**
   * `/history` and 📜 本局紀錄: the game being played, from this seat's view (only what it may know), or else the
   * table's last game, rebuilt from its log — from the omniscient view once it has an outcome (S2), the public one
   * if it was ended early. False when there is nothing to show.
   */
  history(tableId: number, chatId: number, lang: Lang): boolean {
    const ctx = tableContext(this.o.store, tableId, this.o.defaultLang);
    const a = ctx.audience.find((x) => x.chatId === chatId);
    if (!a) return false;
    let messages: UiMessage[] = [];
    const live = this.liveAt(tableId);
    if (live) {
      if (!live.def.ui.history) return false;
      const view = live.def.module.view(live.state, {seat: a.seat});
      messages = live.def.ui.history(view, renderContext(ctx, lang, a.seat));
      // During a game the record lands between the sections and the prompt: say how to line them up again.
      const last = messages.at(-1);
      if (last) {
        messages = [
          ...messages.slice(0, -1),
          {...last, text: `${last.text}\n\n${tableCopy(lang).tableHint()}`},
        ];
      }
    } else {
      const game = this.o.store.games.latestOfTable(tableId);
      const def = game && this.o.games.get(game.game_type);
      if (!game || !def?.ui.history || def.module.rulesVersion !== game.rules_version) return false;
      let state: unknown;
      try {
        state = this.rebuild(def, game).state;
      } catch (err) {
        this.o.log(`[game] g${game.id} does not replay for its history: ${errorText(err)}`);
        return false;
      }
      // A game ended early: nobody plays it on, so its record shows every role and night, like a finished one's —
      // through the game's `reveal` (the two-account live check: a self-save "that failed" nobody could check).
      const revealed =
        !def.module.outcome(state) && game.status === 'aborted' && def.module.reveal
          ? def.module.reveal(state)
          : undefined;
      const viewer = def.module.outcome(state) || revealed !== undefined ? 'omniscient' : 'public';
      // The seats as they were in that game: the table may have renumbered them since.
      messages = def.ui.history(def.module.view(revealed ?? state, viewer), {
        ...renderContext(ctx, lang),
        seats: this.playedSeats(game.id),
      });
    }
    for (const message of messages) this.o.outbox.send(chatId, message);
    return messages.length > 0;
  }

  /**
   * Bring one chat (or every chat) of a table's game in line with the state: the role card if it shows another
   * game or seat, the board and the sections, and exactly the prompts the seat has now — used at boot, when a player
   * is back after being unreachable, when the owner takes another seat (`/dev as`), and after `/lang`.
   */
  resync(tableId: number, opts: {chatId?: number; recovered?: boolean} = {}): void {
    const live = this.liveAt(tableId);
    if (!live) return;
    const {store} = this.o;
    const {module, ui} = live.def;
    const ctx = tableContext(store, tableId, this.o.defaultLang);
    const step = ctx.table.step;
    for (const a of ctx.audience) {
      if (opts.chatId !== undefined && a.chatId !== opts.chatId) continue;
      // A chat still on its role card: lining it up is what the intro's end does.
      if (this.held(live, a)) {
        this.release(live, a.chatId);
        continue;
      }
      const track = this.track(live, a, step);
      const copy = tableCopy(a.lang);
      // A role picture a restart left behind (its timer is gone): deleted now.
      this.dropImage(tableId, a.chatId);
      const role = store.ui.live(a.chatId, tableId, 'role');
      if (ui.roleCard) {
        // Another game's or seat's card is replaced; this one is edited (a language, or ▶️ left by a restart).
        const same = role && role.game_id === live.game.id && role.seat_no === a.seat;
        this.o.outbox.show(this.slot(ctx, a, 'role'), this.roleCard(live, ctx, a), {
          track,
          fresh: !same,
        });
      }
      const board = store.ui.live(a.chatId, tableId, 'board');
      const freshBoard = !board || board.game_id !== live.game.id;
      this.o.outbox.show(
        this.slot(ctx, a, 'board'),
        this.board(live, ctx, a, {recovered: opts.recovered ?? false}),
        {track, fresh: freshBoard, pin: freshBoard},
      );
      this.sections(live, ctx, a);
      const want = module.prompts(live.state, a.seat);
      const view = module.view(live.state, {seat: a.seat});
      const rows = store.ui.liveOfTable(tableId, a.chatId).filter((r) => r.kind === 'prompt');
      const current = (key: string) =>
        rows.find(
          (r) =>
            r.prompt_key === key &&
            r.step === step &&
            r.game_id === live.game.id &&
            r.seat_no === a.seat,
        );
      for (const row of rows) {
        const key = row.prompt_key ?? '';
        if (want.some((p) => p.key === key) && current(key) === row) continue;
        this.o.outbox.retire(this.slot(ctx, a, 'prompt', key), {text: copy.promptClosed()});
      }
      for (const p of want) {
        this.o.outbox.show(this.slot(ctx, a, 'prompt', p.key), this.prompt(live, ctx, a, p, view), {
          track,
          fresh: current(p.key) === undefined,
        });
      }
    }
  }

  /**
   * Boot recovery (03 §6): every game still marked playing is rebuilt from its snapshot and the events after it,
   * its deadlines re-armed and every chat brought back in line ("🔄 已恢復"). A game whose rules this build doesn't
   * have, or whose log no longer replays — or whose rebuilt state can't be drawn — is ended gracefully instead of
   * guessed at. **Each game is recovered on its own** (the review before P6, F3): one that throws anywhere, from the
   * replay to its redrawn chats, ends as `replay_failed` and the boot goes on, instead of stopping the process and
   * leaving Docker to restart it into the same failure.
   */
  recover(now: number): {resumed: number; ended: number} {
    const {store} = this.o;
    let resumed = 0;
    let ended = 0;
    try {
      this.scrubEndedBefore();
    } catch (err) {
      this.o.log(`[game] the ended games' scrub failed: ${errorText(err)}`);
    }
    for (const game of store.games.playing()) {
      const def = this.o.games.get(game.game_type);
      let why: string;
      if (!def) why = 'game_unavailable';
      else if (def.module.rulesVersion !== game.rules_version) why = 'rules_changed';
      else {
        try {
          this.resume(def, game);
          resumed += 1;
          continue;
        } catch (err) {
          this.o.log(`[game] g${game.id} does not recover: ${errorText(err)}`);
          // Whatever got as far as memory (the cache, timers) goes again: the game is ended instead.
          this.drop(game.id);
          why = 'replay_failed';
        }
      }
      try {
        this.endUnloaded(game, why, now);
      } catch (err) {
        this.o.log(`[game] g${game.id} could not be ended at boot: ${errorText(err)}`);
      }
      ended += 1;
    }
    // A table left marked playing without a game (a crash between two commits) is finished.
    for (const table of store.tables.open()) {
      if (table.status === 'playing' && !this.byTable.has(table.id)) {
        store.tables.setStatus(table.id, 'finished', now);
      }
    }
    return {resumed, ended};
  }

  /**
   * A seat left during the game (04 §9): the game records it (its `leave`, dispatched as the system — Q22: no result
   * for the seat, and Avalon's call passes on from a departed Assassin), every board shows 🚪, and if the game now
   * waits only for seats that left, their defaults apply at once — nobody is coming back to act for them.
   */
  seatLeft(tableId: number, seat: number, now: number): void {
    const live = this.liveAt(tableId);
    if (!live) return;
    const action = live.def.module.leave?.(live.state, seat);
    if (action !== undefined) {
      try {
        const result = this.dispatch(live.game.id, 'system', action, {now});
        if (!result.ok) this.o.log(`[game] g${live.game.id} seat ${seat} left: ${result.reason}`);
      } catch (err) {
        this.o.log(`[game] g${live.game.id} seat ${seat} left: ${errorText(err)}`);
      }
      if (!this.live.has(live.game.id)) return; // it ended the game
    }
    this.refresh(tableId);
    this.arm(live);
  }

  /** The seats that left which the host may take out of the game now (Q22: 🚪 on the host's board). */
  removable(tableId: number): number[] {
    const live = this.liveAt(tableId);
    const remove = live?.def.module.remove;
    if (!live || !remove) return [];
    return this.o.store.seats
      .list(tableId)
      .filter((s) => s.status === 'left' && remove(live.state, s.seat_no) !== undefined)
      .map((s) => s.seat_no);
  }

  /**
   * The host's 🚪, confirmed (Q22): a seat that left is taken out of the game — the game's `remove`, dispatched as
   * the host (Werewolf: out, as a death). Answered by state: stale when the seat can't be taken out now.
   */
  removeSeat(tableId: number, seat: number, now: number): DispatchResult {
    const live = this.liveAt(tableId);
    if (!live || !this.removable(tableId).includes(seat)) return {ok: false, reason: 'stale'};
    const action = live.def.module.remove!(live.state, seat)!;
    return this.dispatch(live.game.id, 'host', action, {now});
  }

  /**
   * The 矛盾 on a seat (16): its stance, null when it is off — or undefined when it was never set there (or the table
   * has no game with one now).
   */
  stanceOf(tableId: number, seat: number): DevStance | null | undefined {
    const live = this.liveAt(tableId);
    return live?.def.module.stances?.(live.state).find((s) => s.seat === seat)?.stance;
  }

  /**
   * Set the 矛盾 on a seat (16): the game's `stance`, dispatched as the system — the dev tools' own move (no prompt
   * offers it). `no_game` when the table has no game with one now.
   */
  setStance(tableId: number, seat: number, stance: DevStance | null, now: number): DispatchResult {
    const live = this.liveAt(tableId);
    const action = live?.def.module.stance?.(live.state, seat, stance);
    if (!live || action === undefined) return {ok: false, reason: 'no_game'};
    return this.dispatch(live.game.id, 'system', action, {now});
  }

  /** Give the fake players their cue without a dispatch (a seat changed hands: `/dev as`). */
  nudge(tableId: number): void {
    const gameId = this.byTable.get(tableId);
    if (gameId !== undefined) this.o.onAfterDispatch?.(gameId);
  }

  /**
   * The seats the game is waiting for (public: the board shows them) — the game's `awaited`, else the seats with a
   * prompt that offers something. The host's 🔔 and a deadline's reminder go to them; ⏭️ applies their defaults.
   */
  awaited(gameId: number): number[] {
    const live = this.live.get(gameId);
    if (!live) return [];
    return live.def.module.awaited?.(live.state) ?? this.waiting(gameId);
  }

  /**
   * The host's 🔔 (04 §9): every awaited seat's open prompts again, at the bottom of its chat — a new message, so it
   * buzzes. Returns how many chats were reminded (fake players have none).
   */
  remind(tableId: number): number {
    const live = this.liveAt(tableId);
    if (!live) return 0;
    return this.sendAgain(live, this.awaited(live.game.id));
  }

  /**
   * Table talk during a game (04 §8): who hears this seat's typed text now, on which channel, and the channel's label
   * in each reader's language — the game's `talk`, else everyone else on `table`. Null: the seat can't talk now;
   * undefined: no game at this table.
   */
  talk(
    tableId: number,
    seat: number,
  ): {to: number[]; label: (lang: Lang) => string} | null | undefined {
    const live = this.liveAt(tableId);
    if (!live) return undefined;
    const {module, ui} = live.def;
    const route = module.talk
      ? module.talk(live.state, seat)
      : {
          channel: 'table',
          to: Array.from({length: live.game.player_count}, (_, i) => i + 1).filter(
            (s) => s !== seat,
          ),
        };
    if (!route) return null;
    return {
      to: route.to,
      label: (lang) => ui.channel?.(route.channel, lang) ?? tableCopy(lang).channelTable(),
    };
  }

  /** Whether whom the game awaits is a secret now (Werewolf's night): the host's controls mustn't follow it (F2). */
  waitSecret(tableId: number): boolean {
    const live = this.liveAt(tableId);
    return Boolean(live && live.def.module.waitSecret?.(live.state));
  }

  /** When the host's ⏭️ may apply the defaults now (the game's grace: Werewolf's night), if the phase has one. */
  skipAfter(tableId: number): number | undefined {
    const live = this.liveAt(tableId);
    return live?.def.module.skipAfter?.(live.state);
  }

  /**
   * What the host's ⏭️ would do now, for its confirmation (the host's own view: nothing it may not know). While
   * whom the game awaits is a secret, the question is asked even with nobody left to skip — its absence would say so.
   */
  skipText(tableId: number, chatId: number, lang: Lang): string | undefined {
    const live = this.liveAt(tableId);
    if (!live?.def.module.skip) return undefined;
    if (!live.def.module.skip(live.state) && !live.def.module.waitSecret?.(live.state)) {
      return undefined;
    }
    const ctx = tableContext(this.o.store, tableId, this.o.defaultLang);
    const a = ctx.audience.find((x) => x.chatId === chatId);
    if (!a) return undefined;
    const view = live.def.module.view(live.state, {seat: a.seat});
    return (
      live.def.ui.skipText?.(view, renderContext(ctx, lang, a.seat)) ??
      tableCopy(lang).skipGeneric()
    );
  }

  /**
   * The host's ⏭️, confirmed (04 §9): the game's defaults for every awaited seat, dispatched as the host at the step
   * the question was asked in — a phase that moved on meanwhile makes it stale. While whom the game awaits is a
   * secret, a skip with nobody left to skip does nothing and answers like one that did (F2).
   */
  skip(tableId: number, step: number, now: number): DispatchResult {
    const live = this.liveAt(tableId);
    if (!live) return {ok: false, reason: 'stale'};
    const action = live.def.module.skip?.(live.state);
    if (action !== undefined) return this.dispatch(live.game.id, 'host', action, {now, step});
    const table = this.o.store.tables.get(live.game.table_id);
    return live.def.module.waitSecret?.(live.state) && table?.step === step
      ? {ok: true, events: [], ended: false}
      : {ok: false, reason: 'stale'};
  }

  /** Seats with something to do now (the fake players' cue): a prompt without options is a part already done. */
  waiting(gameId: number): number[] {
    const live = this.live.get(gameId);
    if (!live) return [];
    const seats: number[] = [];
    for (let seat = 1; seat <= live.game.player_count; seat++) {
      const prompts = live.def.module.prompts(live.state, seat);
      if (prompts.some((p) => isOpen(p))) seats.push(seat);
    }
    return seats;
  }

  /** Whether the game has its own fake-player policy (`autoplay`). */
  hasAutoplay(gameId: number): boolean {
    return Boolean(this.live.get(gameId)?.def.module.autoplay);
  }

  /** The table a game is played at, and the step it is at now. */
  where(gameId: number): {tableId: number; step: number} | undefined {
    const live = this.live.get(gameId);
    if (!live) return undefined;
    return {tableId: live.game.table_id, step: this.o.store.tables.get(live.game.table_id)!.step};
  }

  /**
   * A fake player's move (dev): the game's `autoplay`, else a random option of a random open prompt, drawn from the
   * game's seed so a dev game replays — dispatched like any seat's move.
   */
  autoplay(
    gameId: number,
    seat: number,
    attempt: number,
    now: number,
  ): 'acted' | 'idle' | 'rejected' | 'stale' {
    const live = this.live.get(gameId);
    if (!live) return 'stale';
    const {module} = live.def;
    const rng = deriveRng(live.game.seed, `fake:${seat}:${live.seq}:${attempt}`);
    let action: unknown;
    if (module.autoplay) {
      action = module.autoplay(live.state, seat, rng);
    } else {
      const prompts = module.prompts(live.state, seat).filter(isOpen);
      if (prompts.length > 0)
        action = rng.pick(rng.pick(prompts).options.filter((o) => !o.aside)).action;
    }
    if (action === undefined) return 'idle';
    const result = this.dispatch(gameId, {seat}, action, {now});
    if (result.ok) return 'acted';
    return result.reason === 'rejected' ? 'rejected' : 'stale';
  }

  /** Every seat's board as text, fake players' included: the console's `:views`. */
  boards(tableId: number, lang: Lang): Array<{seat: number; text: string}> {
    const live = this.liveAt(tableId);
    if (!live) return [];
    const ctx = tableContext(this.o.store, tableId, this.o.defaultLang);
    return ctx.seats.map((s) => ({
      seat: s.seat_no,
      text: live.def.ui.board(
        live.def.module.view(live.state, {seat: s.seat_no}),
        renderContext(ctx, lang, s.seat_no),
      ).text,
    }));
  }

  /** Stop every timer (shutdown, or the console's simulated restart). The games stay in the database. */
  stop(): void {
    for (const id of [...this.live.keys()]) this.disarm(id);
    for (const intro of this.intros.values()) this.o.scheduler.clearTimeout(intro.timer);
    this.intros.clear();
    for (const timer of this.imageTimers.values()) this.o.scheduler.clearTimeout(timer);
    this.imageTimers.clear();
    this.outros.clear();
    this.live.clear();
    this.byTable.clear();
  }

  // --- internals -------------------------------------------------------------------------------------------------

  private liveAt(tableId: number): LiveGame | undefined {
    const gameId = this.byTable.get(tableId);
    return gameId === undefined ? undefined : this.live.get(gameId);
  }

  /**
   * The content a game's deal needs (P6), from the bot's source of its kind; undefined for a game that needs none.
   * A kind without a source is a wiring mistake (`buildCore` gives every game's), never a player's: it throws before
   * anything is committed.
   */
  private contentFor(def: GameDef, request: ContentRequest): Content | undefined {
    const kind = def.module.content;
    if (kind === undefined) return undefined;
    const source = this.o.content?.[kind];
    if (!source)
      throw new Error(`${def.module.id} needs ${kind} content, and this bot has no source`);
    return source(request);
  }

  /** The user's game and seat, if they are playing one — at the table `code` names, when given. */
  private seatOf(
    user: UserRow,
    code?: string,
  ): {live: LiveGame; seat: number; step: number} | undefined {
    if (user.active_table_id === null) return undefined;
    const live = this.liveAt(user.active_table_id);
    if (!live) return undefined;
    const table = this.o.store.tables.get(user.active_table_id);
    if (!table || (code !== undefined && table.code !== code)) return undefined;
    const seat = this.o.store.seats.ofUser(table.id, user.telegram_id);
    if (!seat || seat.status === 'left') return undefined;
    return {live, seat: seat.seat_no, step: table.step};
  }

  /** A past game's seats as they were played: the names from `game_players` (a fake player keeps its own). */
  private playedSeats(gameId: number): SeatInfo[] {
    const {store} = this.o;
    return store.games.players(gameId).map((p) => {
      const user = p.user_id === null ? undefined : store.users.get(p.user_id);
      const name =
        p.kind === 'fake'
          ? (p.fake_name ?? `🤖 ${p.seat_no}`)
          : user
            ? displayName(user)
            : String(p.user_id);
      return {seat: p.seat_no, name, host: false, fake: p.kind === 'fake', status: 'active'};
    });
  }

  /** One game back in play at boot: rebuilt, cached, its chats lined up and its deadlines re-armed. Throws as it can. */
  private resume(def: GameDef, game: GameRow): void {
    const rebuilt = this.rebuild(def, game);
    const live: LiveGame = {
      game,
      def,
      state: rebuilt.state,
      seq: rebuilt.seq,
      phase: def.module.phase(rebuilt.state),
    };
    this.live.set(game.id, live);
    this.byTable.set(game.table_id, game.id);
    this.resync(game.table_id, {recovered: true});
    this.arm(live);
    this.o.onAfterDispatch?.(game.id);
  }

  private rebuild(def: GameDef, game: GameRow): {state: unknown; seq: number} {
    const {module} = def;
    let state =
      game.snapshot_json === null ? module.initial() : (JSON.parse(game.snapshot_json) as unknown);
    let seq = game.snapshot_json === null ? 0 : game.snapshot_seq;
    for (const row of this.o.store.games.events(game.id, seq)) {
      state = module.evolve(state, JSON.parse(row.payload_json) as GameEvent);
      seq = row.seq;
    }
    return {state, seq};
  }

  /**
   * A game ended early: what its module's `scrubEnded` names is rewritten (P7, R26 — Avalon's unresolved quest
   * cards). Inside the caller's transaction. Returns how many events it rewrote.
   */
  private scrubEnded(def: GameDef, gameId: number): number {
    const {module} = def;
    if (!module.scrubEnded) return 0;
    const {store} = this.o;
    const history = () =>
      store.games
        .events(gameId)
        .map((row) => ({seq: row.seq, event: JSON.parse(row.payload_json) as GameEvent}));
    const rewrites = module.scrubEnded(history);
    for (const {seq, event} of rewrites) store.games.rewrite(gameId, seq, JSON.stringify(event));
    return rewrites.length;
  }

  /**
   * At boot: the games ended early **before** a build had `scrubEnded` still hold what it erases (R26), so each is
   * scrubbed once — a clean log rewrites nothing, so this costs a read per such game and changes nothing after the
   * first boot. Logs how many games it cleaned, never what.
   */
  private scrubEndedBefore(): void {
    const {store} = this.o;
    let cleaned = 0;
    for (const def of this.o.games.list()) {
      if (!def.module.scrubEnded) continue;
      for (const game of store.games.abortedOfType(def.module.id)) {
        store.transaction(() => {
          if (this.scrubEnded(def, game.id) > 0) cleaned += 1;
        });
      }
    }
    if (cleaned > 0)
      this.o.log(`[game] erased what ${cleaned} game(s) ended early still held (D10)`);
  }

  /** A game recovery can't load: ended in the database, its prompts closed, its players told. */
  private endUnloaded(game: GameRow, reason: string, now: number): void {
    const {store} = this.o;
    store.transaction(() => {
      store.games.abort(game.id, reason, now);
      const def = this.o.games.get(game.game_type);
      if (def) this.scrubEnded(def, game.id);
      store.tables.bumpStep(game.table_id, now);
      store.tables.setStatus(game.table_id, 'finished', now);
    });
    const ctx = tableContext(store, game.table_id, this.o.defaultLang);
    for (const a of ctx.audience) {
      const copy = tableCopy(a.lang);
      for (const row of store.ui.liveOfTable(game.table_id, a.chatId)) {
        if (row.kind === 'prompt') {
          this.o.outbox.retire(this.slot(ctx, a, 'prompt', row.prompt_key ?? ''), {
            text: copy.promptClosed(),
          });
        }
      }
      this.o.outbox.retireKind(a.chatId, ctx.table.id, 'section');
      this.o.outbox.send(a.chatId, {text: copy.gameEnded(reason)});
    }
    this.o.log(`[game] ${ctx.table.code} g${game.id} ended at boot: ${reason}`);
    this.o.onGameEnded?.({tableId: game.table_id, gameId: game.id, aborted: reason});
  }

  private append(
    gameId: number,
    def: GameDef,
    events: readonly GameEvent[],
    fromSeq: number,
    actor: string,
    now: number,
  ): void {
    this.o.store.games.append(
      gameId,
      events.map((e, i) => ({
        seq: fromSeq + i + 1,
        ts: now,
        actor,
        type: e.type,
        payloadJson: JSON.stringify(e),
        secret: def.module.secret?.(e) ?? false,
      })),
    );
  }

  private finishInStore(live: LiveGame, state: unknown, outcome: Outcome, now: number): void {
    const {store} = this.o;
    store.games.finish(live.game.id, JSON.stringify(outcome), now);
    const stats = new Map((live.def.module.stats?.(state) ?? []).map((s) => [s.seat, s.stats]));
    store.games.completePlayers(
      live.game.id,
      outcome.results.map((r) => ({...r, stats: stats.get(r.seat)})),
      now,
    );
    store.tables.setStatus(live.game.table_id, 'finished', now);
  }

  private drop(gameId: number): void {
    this.disarm(gameId);
    this.countdowns.delete(gameId);
    for (const key of [...this.ending]) if (key.startsWith(`${gameId}:`)) this.ending.delete(key);
    this.forgetRefusals(gameId);
    for (const key of [...this.records]) if (key.startsWith(`${gameId}:`)) this.records.delete(key);
    this.dealtArt.delete(gameId);
    const live = this.live.get(gameId);
    this.live.delete(gameId);
    if (live && this.byTable.get(live.game.table_id) === gameId)
      this.byTable.delete(live.game.table_id);
  }

  /**
   * One timer per open deadline (03 §7), each carrying the step it was set at: a late one is harmlessly stale. A
   * deadline that says when it started counting also gets a reminder halfway (04 §9) — only while halfway is still
   * ahead, so re-arming after every dispatch (or at boot) never reminds twice. And when every seat the game waits for
   * has left the table, their defaults are due at once.
   */
  private arm(live: LiveGame): void {
    this.disarm(live.game.id);
    const deadlines = live.def.module.deadlines?.(live.state) ?? [];
    const step = this.o.store.tables.get(live.game.table_id)!.step;
    const now = this.o.scheduler.now();
    const gameId = live.game.id;
    const handles: unknown[] = [];
    // Seats that left the table can't act (04 §9): when they are all the game waits for, their defaults are due now.
    if (this.onlyAbsent(live)) {
      handles.push(this.o.scheduler.setTimeout(() => this.absentees(gameId, step), 0));
    }
    for (const d of deadlines) {
      handles.push(
        this.o.scheduler.setTimeout(() => {
          try {
            const result = this.dispatch(gameId, 'system', d.action, {
              now: this.o.scheduler.now(),
              step,
            });
            if (!result.ok) this.o.log(`[game] g${gameId} deadline ${d.key}: ${result.reason}`);
          } catch (err) {
            this.o.log(`[game] g${gameId} deadline ${d.key} failed: ${errorText(err)}`);
          }
        }, d.at - now),
      );
      // The countdown's ticks still ahead (Q30): a re-arm after any move keeps them, a restart inside the last ten
      // seconds picks up at the next one.
      for (const left of COUNTDOWN_TICKS) {
        const tick = d.at - left * 1000;
        if (tick <= now) continue;
        handles.push(
          this.o.scheduler.setTimeout(() => {
            try {
              this.countdown(gameId, d.key, step, d.at, left);
            } catch (err) {
              this.o.log(`[game] g${gameId} countdown ${d.key} failed: ${errorText(err)}`);
            }
          }, tick - now),
        );
      }
      const halfway = d.from === undefined ? undefined : d.from + (d.at - d.from) / 2;
      if (halfway !== undefined && halfway > now) {
        handles.push(
          this.o.scheduler.setTimeout(() => {
            try {
              this.halfway(gameId, d.key, step);
            } catch (err) {
              this.o.log(`[game] g${gameId} reminder ${d.key} failed: ${errorText(err)}`);
            }
          }, halfway - now),
        );
      }
    }
    this.timers.set(gameId, handles);
  }

  /** Whether everyone the game waits for has left the table (and the game has defaults to give them). */
  private onlyAbsent(live: LiveGame): boolean {
    if (!live.def.module.skip) return false;
    const awaited = this.awaited(live.game.id);
    if (awaited.length === 0) return false;
    const seats = this.o.store.seats.list(live.game.table_id);
    return awaited.every((n) => seats.find((s) => s.seat_no === n)?.status === 'left');
  }

  /** The defaults for seats that left, dispatched as the system at the step they were due in. */
  private absentees(gameId: number, step: number): void {
    const live = this.live.get(gameId);
    if (!live || !this.onlyAbsent(live)) return;
    const action = live.def.module.skip?.(live.state);
    if (action === undefined) return;
    try {
      const result = this.dispatch(gameId, 'system', action, {now: this.o.scheduler.now(), step});
      if (!result.ok)
        this.o.log(`[game] g${gameId} defaults for seats that left: ${result.reason}`);
    } catch (err) {
      this.o.log(`[game] g${gameId} defaults for seats that left failed: ${errorText(err)}`);
    }
  }

  /** Halfway to a deadline: the awaited seats' prompts of that kind again, so their phones buzz (04 §9). */
  private halfway(gameId: number, key: string, step: number): void {
    const live = this.live.get(gameId);
    const table = live && this.o.store.tables.get(live.game.table_id);
    if (!live || table?.step !== step) return;
    const seats = this.awaited(gameId).filter((seat) =>
      live.def.module.prompts(live.state, seat).some((p) => p.key === key && isOpen(p)),
    );
    const reminded = this.sendAgain(live, seats);
    // How many, at night, would count the role-holders still to act (R20): not logged then.
    if (reminded > 0) {
      const count = live.def.module.waitSecret?.(live.state) ? '' : ` ${reminded}`;
      this.o.log(`[game] ${table.code} g${gameId} reminded${count} (${key})`);
    }
  }

  /**
   * A countdown tick (Q30): every prompt that shows this deadline's line gets it edited to the seconds left — every
   * one, awaited or not, so a phone never says more than the line does (whom a Werewolf night awaits is a secret).
   * Silent edits; nothing if the phase moved on or the deadline did (the witch's window).
   */
  private countdown(gameId: number, key: string, step: number, at: number, left: number): void {
    const live = this.live.get(gameId);
    const table = live && this.o.store.tables.get(live.game.table_id);
    if (!live || table?.step !== step || this.deadlineOf(live, key)?.at !== at) return;
    this.countdowns.set(gameId, {step, key, at, left});
    const ctx = tableContext(this.o.store, live.game.table_id, this.o.defaultLang);
    for (const a of ctx.audience) {
      if (this.held(live, a)) continue;
      const view = live.def.module.view(live.state, {seat: a.seat});
      for (const p of live.def.module.prompts(live.state, a.seat)) {
        if (p.key !== key || !isOpen(p)) continue;
        this.o.outbox.show(this.slot(ctx, a, 'prompt', p.key), this.prompt(live, ctx, a, p, view), {
          track: this.track(live, a, step),
        });
      }
    }
  }

  private disarm(gameId: number): void {
    for (const handle of this.timers.get(gameId) ?? []) this.o.scheduler.clearTimeout(handle);
    this.timers.delete(gameId);
  }

  private slot(ctx: TableContext, a: Audience, kind: UiKind, key?: string): Slot {
    return {chatId: a.chatId, tableId: ctx.table.id, kind, ...(key === undefined ? {} : {key})};
  }

  private track(live: LiveGame, a: Audience, step: number): Track {
    return {gameId: live.game.id, seat: a.seat, step};
  }

  private rc(ctx: TableContext, a: Audience): RenderContext {
    return renderContext(ctx, a.lang, a.seat);
  }

  /** The pinned board: the game's, silent; the host's also carries 🏁 while the game runs. */
  private board(
    live: LiveGame,
    ctx: TableContext,
    a: Audience,
    opts: {recovered?: boolean; ended?: boolean},
  ): UiMessage {
    const copy = tableCopy(a.lang);
    const view = live.def.module.view(live.state, {seat: a.seat});
    const board = withoutButtons(live.def.ui.board(view, this.rc(ctx, a)));
    const playing = !opts.ended && this.live.has(live.game.id);
    // The owner's 🔮 (16, dev only) while the game runs: the fake players' roles under the board.
    const sight = playing ? this.sightLines(live, ctx, a) : '';
    const text = opts.recovered
      ? `${board.text}${sight}\n${copy.recovered()}`
      : `${board.text}${sight}`;
    const button = (label: string, arg: string) => ({
      label,
      data: encodeCallback({ns: 'h', code: ctx.table.code, step: ctx.table.step, arg}),
    });
    if (!playing) return {...board, text, silent: true};
    if (!a.host) {
      // The host has gone quiet (04 §9): anyone at the table may take over, to move the game on or end it.
      const claim = hostIdle(ctx.hostSeenAt, this.o.scheduler.now())
        ? [[button(copy.claimButton(), 'claim')]]
        : [];
      const rows = [...claim, ...this.stanceRow(live, ctx, a)];
      return rows.length > 0
        ? {...board, text, silent: true, buttons: rows}
        : {...board, text, silent: true};
    }
    // The host's powers over a slow table (04 §9): 🔔 buzzes whoever the game waits for, ⏭️ gives them its defaults.
    // While whom it awaits is a secret (Werewolf's night) they stay all phase: their coming and going would tell
    // the host who still has a move to make (the review before P6, F2).
    const waiting =
      this.awaited(live.game.id).length > 0 || Boolean(live.def.module.waitSecret?.(live.state));
    const nudge = waiting
      ? [
          [
            button(copy.remindButton(), 'remind'),
            ...(live.def.module.skip ? [button(copy.skipButton(), 'skip')] : []),
          ],
        ]
      : [];
    // A seat that left, which the game lets the host take out (Q22: Werewolf's departed living seat), one row each.
    const out = this.removable(ctx.table.id).map((seat) => {
      const name = ctx.infos.find((i) => i.seat === seat)?.name ?? '';
      return [button(copy.removeSeatButton(copy.seat(seat, name)), `out${seat}`)];
    });
    if (this.ending.has(`${live.game.id}:${a.chatId}`)) {
      // 🏁's question, on the board it was pressed on (the owner's check, 2026-10-11): answered by state.
      return {
        ...board,
        text: `${text}\n\n${copy.confirmEndGame()}`,
        silent: true,
        buttons: [
          [
            {...button(copy.confirmEndButton(), 'endyes'), style: 'danger'},
            button(copy.cancelButton(), 'endno'),
          ],
        ],
      };
    }
    return {
      ...board,
      text,
      silent: true,
      buttons: [
        ...nudge,
        ...out,
        [button(copy.endGameButton(), 'end')],
        ...this.stanceRow(live, ctx, a),
      ],
    };
  }

  /**
   * The owner's 矛盾 (16), on their own board once their seat has one set (from the deal, `/dev shield` or
   * `/dev spear`): 🔱 矛, 🛡️ 盾 and 關, ✓ on the one on now; a tap sets it. Answered by state (the step is the game's
   * first), like 👁.
   */
  private stanceRow(live: LiveGame, ctx: TableContext, a: Audience): UiButton[][] {
    if (this.o.devOwner === undefined || a.chatId !== this.o.devOwner) return [];
    const entry = live.def.module.stances?.(live.state).find((s) => s.seat === a.seat);
    if (!entry) return [];
    const copy = tableCopy(a.lang);
    const button = (stance: DevStance | null, arg: string): UiButton => ({
      label: `${copy.devStanceButton(stance)}${entry.stance === stance ? ' ✓' : ''}`,
      data: encodeCallback({ns: 'dv', code: ctx.table.code, step: live.game.start_step, arg}),
    });
    // 矛 before 盾, as the word reads (the owner's check, 2026-10-12).
    return [[button('spear', 'gp'), button('shield', 'gs'), button(null, 'gn')]];
  }

  /**
   * 🔮 透視 (16, dev only): with the owner's on, their board ends with the fake players' roles — a line per role, in the
   * order the seats hold them, 💀 on a seat out of the game. Never a person's seat (a friend in a two-account check),
   * never the owner's own; nothing once the game is over (the board shows every role then).
   */
  private sightLines(live: LiveGame, ctx: TableContext, a: Audience): string {
    if (this.o.devOwner === undefined || a.chatId !== this.o.devOwner) return '';
    if (!this.o.devSight?.()) return '';
    const name = live.def.ui.roleName;
    const held = live.def.module.seatRoles?.(live.state);
    if (!name || !held) return '';
    const fakes = new Set(ctx.infos.filter((i) => i.fake && i.seat !== a.seat).map((i) => i.seat));
    const byRole = new Map<string, string[]>();
    for (const {seat, role, out} of held) {
      if (!fakes.has(seat)) continue;
      byRole.set(role, [...(byRole.get(role) ?? []), `${seat}${out ? '💀' : ''}`]);
    }
    if (byRole.size === 0) return '';
    const copy = tableCopy(a.lang);
    const lines = [...byRole].map(([role, seats]) => copy.devSightLine(name(role, a.lang), seats));
    return `\n\n${copy.devSightTitle()}\n${lines.join('\n')}`;
  }

  /** The role card: spoilered and protected by the game's UI, plus the 👁 button when it can show a popup (S5). */
  /** The 👁 row: the seat's popup, valid for the whole game (S5). None when the game's UI has no popup. */
  private peekRow(live: LiveGame, ctx: TableContext, a: Audience): UiButton[][] {
    if (!live.def.ui.peek) return [];
    const data = encodeCallback({
      ns: 'pk',
      code: ctx.table.code,
      step: live.game.start_step,
      arg: '',
    });
    return [[{label: tableCopy(a.lang).peekButton(), data}]];
  }

  /** A message the game marked `peek` gets the 👁 row under it: its secret is in the popup, not the text. */
  private withPeek(live: LiveGame, ctx: TableContext, a: Audience, m: UiMessage): UiMessage {
    if (!m.peek) return m;
    const {peek: _, ...rest} = m;
    const row = this.peekRow(live, ctx, a);
    return row.length > 0 ? {...rest, buttons: [...(m.buttons ?? []), ...row]} : rest;
  }

  private roleCard(live: LiveGame, ctx: TableContext, a: Audience): UiMessage {
    const {ui, module} = live.def;
    const card = ui.roleCard!(module.view(live.state, {seat: a.seat}), this.rc(ctx, a));
    // 👁, and 🖼 beside it when the game has a picture for this seat's role — every role has one, its placeholder at
    // least, so 🖼 is on every role card alike.
    const peek = this.peekRow(live, ctx, a);
    if (peek[0] && this.hasRoleImage(live, a.seat)) {
      peek[0].push({
        label: tableCopy(a.lang).roleImageButton(),
        data: encodeCallback({
          ns: 'pk',
          code: ctx.table.code,
          step: live.game.start_step,
          arg: 'img',
        }),
      });
    }
    if (!this.held(live, a)) {
      return {
        ...withoutButtons(card),
        protect: true,
        silent: true,
        ...(peek.length ? {buttons: peek} : {}),
      };
    }
    // During the intro: what the button does, and when the board comes anyway (appended: the spoilers' offsets stay).
    const copy = tableCopy(a.lang);
    const ready = {
      label: copy.introButton(),
      data: encodeCallback({
        ns: 'h',
        code: ctx.table.code,
        step: live.game.start_step,
        arg: 'ready',
      }),
    };
    const seconds = Math.round((this.o.introMs ?? INTRO_MS) / 1000);
    return {
      ...withoutButtons(card),
      text: `${card.text}\n\n${copy.introHint(seconds)}`,
      protect: true,
      silent: true,
      buttons: [...peek, [ready]],
    };
  }

  private prompt(
    live: LiveGame,
    ctx: TableContext,
    a: Audience,
    p: Prompt<unknown>,
    view: unknown,
  ): UiMessage {
    assertNamespace(p);
    const message = bindOptions(live.def.ui.prompt(p, view, this.rc(ctx, a)), {
      ns: p.ns,
      code: ctx.table.code,
      step: ctx.table.step,
    });
    // A timed prompt says when it closes (03 §7): a clock time and the time allowed, both fixed for the phase, so
    // a later edit of the prompt doesn't change them.
    const deadline = isOpen(p) ? this.deadlineOf(live, p.key) : undefined;
    const seconds =
      deadline?.from === undefined ? undefined : Math.round((deadline.at - deadline.from) / 1000);
    // In its last seconds the line counts down (Q30), as long as the tick was for this very deadline.
    const c = this.countdowns.get(live.game.id);
    const left =
      deadline && c && c.key === p.key && c.at === deadline.at && c.step === ctx.table.step
        ? c.left
        : undefined;
    const copy = tableCopy(a.lang);
    const line = deadline
      ? left === undefined
        ? copy.deadline(this.clock.format(deadline.at), seconds)
        : copy.countdown(left, this.clock.format(deadline.at))
      : undefined;
    const timed = line === undefined ? message : {...message, text: `${message.text}\n\n${line}`};
    // A prompt about a secret (Werewolf's night, where the same buttons mean something else for each role) gets the
    // 👁 row under its options: what this seat's choice means is in the popup, never in the text.
    return this.withPeek(live, ctx, a, timed);
  }

  private deadlineOf(live: LiveGame, key: string): Deadline<unknown> | undefined {
    return live.def.module.deadlines?.(live.state).find((d) => d.key === key);
  }

  /**
   * The open prompts of these seats again, at the bottom of their chats (the old ones deleted): new messages, so
   * they buzz — the host's 🔔 and a deadline's halfway reminder. Returns how many chats got one.
   */
  private sendAgain(live: LiveGame, seats: readonly number[]): number {
    const ctx = tableContext(this.o.store, live.game.table_id, this.o.defaultLang);
    let reminded = 0;
    for (const a of ctx.audience) {
      if (!seats.includes(a.seat)) continue;
      const open = live.def.module.prompts(live.state, a.seat).filter((p) => isOpen(p));
      if (this.held(live, a)) {
        // Still on its role card: the intro ends for it, and its prompts arrive as new messages anyway.
        this.release(live, a.chatId);
        if (open.length > 0) reminded += 1;
        continue;
      }
      const view = live.def.module.view(live.state, {seat: a.seat});
      for (const p of open) {
        this.o.outbox.show(this.slot(ctx, a, 'prompt', p.key), this.prompt(live, ctx, a, p, view), {
          track: this.track(live, a, ctx.table.step),
          fresh: true,
          previous: 'delete',
        });
      }
      if (open.length > 0) reminded += 1;
    }
    return reminded;
  }

  /** Whether this chat is still on its role card, in the game's intro. */
  private held(live: LiveGame, a: Audience): boolean {
    return this.intros.get(live.game.id)?.chats.has(a.chatId) ?? false;
  }

  /**
   * The intro ends for one chat (▶️, the timer, 🔔, `/table`…): its role card loses ▶️, then the board (pinned), the
   * sections, what was announced meanwhile and the prompts arrive, drawn from the state as it is now.
   */
  private release(live: LiveGame, chatId: number): void {
    const intro = this.intros.get(live.game.id);
    if (!intro?.chats.delete(chatId)) return;
    const notes = intro.notes.get(chatId) ?? [];
    intro.notes.delete(chatId);
    if (intro.chats.size === 0) {
      this.o.scheduler.clearTimeout(intro.timer);
      this.intros.delete(live.game.id);
    }
    const ctx = tableContext(this.o.store, live.game.table_id, this.o.defaultLang);
    const a = ctx.audience.find((x) => x.chatId === chatId);
    if (!a) return;
    if (live.def.ui.roleCard) {
      this.o.outbox.show(this.slot(ctx, a, 'role'), this.roleCard(live, ctx, a), {
        track: this.track(live, a, ctx.table.step),
      });
    }
    // The last game's final board stays in the chat, unpinned, as at any start.
    this.lineUp(live, ctx, a, {previous: 'keep', notes});
  }

  /** The intro's time is up: every chat still on its role card gets the rest. */
  private endIntro(gameId: number): void {
    const live = this.live.get(gameId);
    const intro = this.intros.get(gameId);
    if (!live || !intro) return;
    for (const chatId of [...intro.chats]) this.release(live, chatId);
  }

  /** The game was ended early during its intro: the held cards lose ▶️, no board follows. Returns the chats held. */
  private closeIntro(live: LiveGame): Set<number> {
    const intro = this.intros.get(live.game.id);
    if (!intro) return new Set();
    this.o.scheduler.clearTimeout(intro.timer);
    this.intros.delete(live.game.id);
    const ctx = tableContext(this.o.store, live.game.table_id, this.o.defaultLang);
    for (const a of ctx.audience) {
      if (!intro.chats.has(a.chatId) || !live.def.ui.roleCard) continue;
      this.o.outbox.show(this.slot(ctx, a, 'role'), this.roleCard(live, ctx, a), {
        track: this.track(live, a, ctx.table.step),
      });
    }
    return intro.chats;
  }

  /**
   * One chat's board (pinned), sections, any `notes` and open prompts, as new messages at the bottom: `/table`
   * (the old ones deleted) and the end of the intro.
   */
  private lineUp(
    live: LiveGame,
    ctx: TableContext,
    a: Audience,
    opts: {previous: 'delete' | 'keep'; notes?: readonly UiMessage[]},
  ): void {
    const track = this.track(live, a, ctx.table.step);
    this.o.outbox.show(this.slot(ctx, a, 'board'), this.board(live, ctx, a, {}), {
      track,
      fresh: true,
      pin: true,
      previous: opts.previous,
    });
    this.sections(live, ctx, a, {fresh: true});
    for (const message of opts.notes ?? []) this.o.outbox.send(a.chatId, message);
    const view = live.def.module.view(live.state, {seat: a.seat});
    for (const p of live.def.module.prompts(live.state, a.seat)) {
      this.o.outbox.show(this.slot(ctx, a, 'prompt', p.key), this.prompt(live, ctx, a, p, view), {
        track,
        fresh: true,
        previous: opts.previous,
      });
    }
  }

  /**
   * The game's status sections for one seat, from its view: each edited in place, or sent once it first has
   * something to show — or, `fresh`, sent again at the bottom of the chat with the old one deleted (`/table`).
   * The game's order is the chat's: a section that first appears (nothing in `prior`, something now) lands at the
   * bottom, so the ones after it are sent again below it — and so does one whose `bump` changed (news: Werewolf's
   * shots, duels, self-destructs), sent again at the bottom with the old one deleted. Silent and without buttons,
   * whatever the game's UI returns.
   */
  private sections(
    live: LiveGame,
    ctx: TableContext,
    a: Audience,
    opts: {fresh?: boolean; view?: unknown; prior?: unknown; ended?: boolean} = {},
  ): void {
    const {module, ui} = live.def;
    if (!ui.sections) return;
    const rc = this.rc(ctx, a);
    const view = opts.view ?? module.view(live.state, {seat: a.seat});
    const before = opts.prior === undefined ? [] : ui.sections(opts.prior, rc);
    const shown = new Set(before.flatMap((s) => (s.message ? [s.key] : [])));
    const bumped = new Map(before.map((s) => [s.key, s.bump]));
    const track = this.track(live, a, ctx.table.step);
    const list = ui.sections(view, rc);
    // The last section carries 📜: it turns into the game's record and back, in place (the owner's ask after the
    // friends' game: /history sent a new message every time). Not once the game is over.
    const toggle =
      !opts.ended && ui.history ? list.filter((x) => x.message).at(-1)?.key : undefined;
    let below = opts.fresh ?? false;
    for (const {key, message, bump} of list) {
      if (!message) continue;
      if (opts.prior !== undefined && shown.has(key) && bump !== bumped.get(key)) below = true;
      const shownAs =
        key === toggle ? this.recordToggle(live, ctx, a, view, message) : withoutButtons(message);
      this.o.outbox.show(
        this.slot(ctx, a, 'section', key),
        {...shownAs, silent: true},
        below ? {track, fresh: true, previous: 'delete'} : {track},
      );
      if (opts.prior !== undefined && !shown.has(key)) below = true;
    }
  }

  /** The toggling section as this chat wants it: the section with 📜, or the record with ⬅️. */
  private recordToggle(
    live: LiveGame,
    ctx: TableContext,
    a: Audience,
    view: unknown,
    message: UiMessage,
  ): UiMessage {
    const copy = tableCopy(a.lang);
    const button = (label: string, arg: string) => ({
      label,
      data: encodeCallback({ns: 'h', code: ctx.table.code, step: live.game.start_step, arg}),
    });
    if (!this.records.has(this.recordKey(live.game.id, a.chatId))) {
      return {...withoutButtons(message), buttons: [[button(copy.recordButton(), 'rec')]]};
    }
    const record = live.def.ui.history!(view, this.rc(ctx, a))
      .map((m) => m.text)
      .join('\n\n');
    // One message can't grow past Telegram's 4096 characters: a very long record keeps its latest part.
    const text = record.length > 4000 ? `…\n${record.slice(-3990)}` : record;
    return {text, buttons: [[button(copy.recordBackButton(), 'sec')]]};
  }

  private recordKey(gameId: number, chatId: number): string {
    return `${gameId}:${chatId}`;
  }

  /**
   * The effects of one dispatch (or a start), per seat, from its views before and after (03 §4): the board, the
   * prompts that closed (edited into their outcome, or deleted when the game says so), the sections, what happened
   * (announcements, then the review at the end), and the prompts that opened — new ones as new messages (they
   * buzz), changed ones edited in place. A phase change renews every prompt: the old buttons carry the old step.
   * At the end the sections are retired as they are, so a rematch starts its own.
   */
  private render(
    live: LiveGame,
    before: {state: unknown; phase: string} | undefined,
    ctx: TableContext,
    opts: {start?: boolean; ended?: boolean},
  ): void {
    const {module, ui} = live.def;
    const phaseChanged = !before || before.phase !== live.phase;
    const outro = this.o.outro ?? true;
    // The chats whose result is shown alone (the outro), and what each gets next.
    const held = new Map<number, {end: UiMessage; review: UiMessage[]; record: boolean}>();
    for (const a of ctx.audience) {
      const copy = tableCopy(a.lang);
      const rc = this.rc(ctx, a);
      const track = this.track(live, a, ctx.table.step);
      const after = module.view(live.state, {seat: a.seat});
      const prior = before ? module.view(before.state, {seat: a.seat}) : undefined;
      if (opts.start && ui.roleCard) {
        this.o.outbox.show(this.slot(ctx, a, 'role'), this.roleCard(live, ctx, a), {
          track,
          fresh: true,
        });
      } else if (ui.roleCard && prior !== undefined && !opts.ended) {
        // What a seat knows can grow (Avalon's Lady of the Lake): its card is edited in place, still protected.
        // Not at the end, where every secret comes out anyway.
        const card = (view: unknown) => JSON.stringify(ui.roleCard!(view, rc));
        if (card(prior) !== card(after)) {
          this.o.outbox.show(this.slot(ctx, a, 'role'), this.roleCard(live, ctx, a), {track});
        }
      }
      if (this.held(live, a)) {
        // Still on its role card (the intro): what was announced waits for the board; the board, the sections and
        // the prompts are drawn from the state when the intro ends.
        if (prior !== undefined) {
          const notes = ui.announce(prior, after, rc).map((m) => this.withPeek(live, ctx, a, m));
          if (notes.length > 0) {
            const intro = this.intros.get(live.game.id)!;
            intro.notes.set(a.chatId, [...(intro.notes.get(a.chatId) ?? []), ...notes]);
          }
        }
        continue;
      }
      this.o.outbox.show(
        this.slot(ctx, a, 'board'),
        this.board(live, ctx, a, {ended: opts.ended}),
        {
          track,
          fresh: opts.start ?? false,
          pin: opts.start ?? false,
        },
      );
      const open = opts.ended ? [] : module.prompts(live.state, a.seat);
      const closed = before && prior !== undefined ? module.prompts(before.state, a.seat) : [];
      for (const p of closed) {
        if (!phaseChanged && open.some((q) => q.key === p.key)) continue;
        const slot = this.slot(ctx, a, 'prompt', p.key);
        const outcome = ui.retired
          ? ui.retired(p, after, rc)
          : closedPrompt(ui.prompt(p, prior, rc), copy);
        if (outcome === null) this.o.outbox.remove(slot);
        else this.o.outbox.retire(slot, outcome);
      }
      this.sections(live, ctx, a, {view: after, prior, ended: opts.ended});
      const notes =
        prior === undefined
          ? []
          : ui
              .announce(prior, after, rc)
              .map((m) => (opts.ended ? m : this.withPeek(live, ctx, a, m)));
      // S2: the omniscient view only now that the game has an outcome.
      const review =
        opts.ended && module.outcome(live.state)
          ? ui.summary(module.view(live.state, 'omniscient'), rc)
          : [];
      const end = review.length > 0 && outro ? notes.at(-1) : undefined;
      for (const message of end ? notes.slice(0, -1) : notes) this.o.outbox.send(a.chatId, message);
      if (!end && review.length > 0) {
        // No outro: the review at once, its last message with 📜 when the game has a record.
        for (const message of ui.history ? review.slice(0, -1) : review) {
          this.o.outbox.send(a.chatId, message);
        }
        if (ui.history) this.showReview(ctx.table.id, a.chatId, review.at(-1)!);
      }
      if (opts.ended) {
        this.dropImage(ctx.table.id, a.chatId);
        this.o.outbox.retireKind(a.chatId, ctx.table.id, 'section');
      }
      if (end) {
        // The outro: the result alone, with ▶️; the review and the post-game card wait for it (after the sections
        // were retired, so the result's slot isn't retired with them).
        held.set(a.chatId, {end, review, record: ui.history !== undefined});
        this.o.outbox.show(this.outroSlot(ctx.table.id, a.chatId), this.outroMessage(ctx, a, end), {
          track,
          fresh: true,
        });
      }
      for (const p of open) {
        const isNew = phaseChanged || !closed.some((q) => q.key === p.key);
        this.o.outbox.show(
          this.slot(ctx, a, 'prompt', p.key),
          this.prompt(live, ctx, a, p, after),
          {
            track,
            fresh: isNew,
          },
        );
      }
    }
    if (held.size > 0) this.startOutro(ctx.table.id, held);
  }

  // --- the outro ---------------------------------------------------------------------------------------------------

  /** The outro's messages are tracked slots, so their ▶️ can be taken off: the result (`outro`) and the review. */
  private outroSlot(tableId: number, chatId: number, key: 'outro' | 'review' = 'outro'): Slot {
    return {chatId, tableId, kind: 'section', key};
  }

  /** The result, with what the button does and when the review comes anyway, and ▶️ (answered by state). */
  private outroMessage(ctx: TableContext, a: Audience, end: UiMessage): UiMessage {
    const copy = tableCopy(a.lang);
    const data = encodeCallback({
      ns: 'h',
      code: ctx.table.code,
      step: ctx.table.step,
      arg: 'outro',
    });
    return {
      ...end,
      text: `${end.text}\n\n${copy.outroHint()}`,
      buttons: [...(end.buttons ?? []), [{label: copy.outroButton(), data}]],
    };
  }

  private startOutro(
    tableId: number,
    held: Map<number, {end: UiMessage; review: UiMessage[]; record: boolean}>,
  ): void {
    this.flushOutro(tableId); // a game ended right after another (never in practice): the last one's goes first
    const chats = new Map<number, OutroChat>();
    for (const [chatId, {end, review, record}] of held) {
      chats.set(chatId, {stage: 'result', end, review, record});
    }
    this.outros.set(tableId, chats);
  }

  /**
   * One chat's outro moves on from `from` (its ▶️): from the result to the review — the result loses
   * ▶️, the review comes with a ▶️ of its own — and from the review to the table: the review loses ▶️ and the table
   * service shows the post-game card. A press for a stage already past does nothing.
   */
  private advanceOutro(tableId: number, chatId: number, from: OutroChat['stage']): void {
    try {
      const chats = this.outros.get(tableId);
      const o = chats?.get(chatId);
      if (!chats || !o || o.stage !== from) return;
      if (from === 'result') {
        this.o.outbox.retire(this.outroSlot(tableId, chatId, 'outro'), withoutButtons(o.end));
        const last = o.review.at(-1);
        for (const message of o.review.slice(0, -1)) this.o.outbox.send(chatId, message);
        if (last) {
          o.stage = 'review';
          if (o.record) this.reviews.set(this.reviewKey(tableId, chatId), {last, record: false});
          this.drawReview(tableId, chatId, last, true);
          return;
        }
      }
      chats.delete(chatId);
      if (chats.size === 0) this.outros.delete(tableId);
      // The review loses ▶️; with a record it keeps 📜 (as the chat has it: the record or the review).
      const last = o.review.at(-1);
      if (from === 'review' && last) {
        if (o.record) this.drawReview(tableId, chatId, last, false);
        else this.o.outbox.retire(this.outroSlot(tableId, chatId, 'review'), withoutButtons(last));
      }
      this.o.onOutroDone?.(tableId, chatId);
    } catch (err) {
      this.o.log(`[game] table ${tableId} outro failed: ${errorText(err)}`);
    }
  }

  /** A chat's language outside an update: the user's own choice, else their client's (the fan-out's rule). */
  private langOf(chatId: number): Lang {
    const user = this.o.store.users.get(chatId);
    return user ? langFor(user.lang, user.language_code, this.o.defaultLang) : this.o.defaultLang;
  }

  private reviewKey(tableId: number, chatId: number): string {
    return `${tableId}:${chatId}`;
  }

  /** No outro: the review's last message goes straight into its slot, with 📜. */
  private showReview(tableId: number, chatId: number, last: UiMessage): void {
    this.reviews.set(this.reviewKey(tableId, chatId), {last, record: false});
    this.drawReview(tableId, chatId, last, true);
  }

  /**
   * The review's last message as this chat has it: the review with 📜 本局紀錄, or the record with ⬅️ 回到復盤 (Q28: the
   * button instead of `/history`, toggled in place like the sections' 📜) — and, while the outro is on it, the hint and
   * ▶️ 繼續 (the friends' notes). Without a record (no `GameUi.history`), the review with ▶️ only.
   */
  private drawReview(tableId: number, chatId: number, last: UiMessage, fresh: boolean): void {
    const table = this.o.store.tables.get(tableId)!;
    const copy = tableCopy(this.langOf(chatId));
    const button = (label: string, arg: string) => ({
      label,
      data: encodeCallback({ns: 'h', code: table.code, step: table.step, arg}),
    });
    const shown = this.reviews.get(this.reviewKey(tableId, chatId));
    const record = shown?.record ? this.lastRecord(tableId, chatId) : undefined;
    let message: UiMessage =
      record !== undefined
        ? {text: record, buttons: [[button(copy.reviewBackButton(), 'rvback')]]}
        : {
            ...last,
            buttons: [
              ...(last.buttons ?? []),
              ...(shown ? [[button(copy.recordButton(), 'rvrec')]] : []),
            ],
          };
    if (this.outros.get(tableId)?.get(chatId)?.stage === 'review') {
      message = {
        ...message,
        text: `${message.text}\n\n${copy.reviewHint()}`,
        buttons: [...(message.buttons ?? []), [button(copy.reviewButton(), 'outro2')]],
      };
    }
    this.o.outbox.show(this.outroSlot(tableId, chatId, 'review'), message, {
      track: {gameId: null, seat: null, step: null},
      fresh,
    });
  }

  /**
   * The table's last game, finished, rebuilt from its log — for its review and record after the game (and after a
   * restart). Undefined when it can't be: no outcome, another rules version, or a log that doesn't replay.
   */
  private lastFinished(
    tableId: number,
  ): {def: GameDef; game: GameRow; state: unknown; seats: SeatInfo[]} | undefined {
    const game = this.o.store.games.latestOfTable(tableId);
    const def = game && this.o.games.get(game.game_type);
    if (!game || !def || def.module.rulesVersion !== game.rules_version) return undefined;
    try {
      const {state} = this.rebuild(def, game);
      if (!def.module.outcome(state)) return undefined;
      return {def, game, state, seats: this.playedSeats(game.id)};
    } catch (err) {
      this.o.log(`[game] g${game.id} does not replay for its review: ${errorText(err)}`);
      return undefined;
    }
  }

  /** The last game's record (the omniscient view: it is over), as one message's text, for the review's 📜. */
  private lastRecord(tableId: number, chatId: number): string | undefined {
    const last = this.lastFinished(tableId);
    if (!last?.def.ui.history) return undefined;
    const ctx = tableContext(this.o.store, tableId, this.o.defaultLang);
    const record = last.def.ui
      .history(last.def.module.view(last.state, 'omniscient'), {
        ...renderContext(ctx, this.langOf(chatId)),
        seats: last.seats,
      })
      .map((m) => m.text)
      .join('\n\n');
    // One message can't grow past Telegram's 4096 characters: a very long record keeps its latest part.
    return record.length > 4000 ? `…\n${record.slice(-3990)}` : record;
  }

  /**
   * 📜 / ⬅️ on a finished game's review: the record or the review, edited in place, whatever the step (a record
   * doesn't go stale). False when that review no longer carries the button — the table moved on, or it isn't the
   * last game's — so the press gets the expired popup. After a restart the review is rebuilt from the log.
   */
  showReviewRecord(tableId: number, chatId: number, on: boolean): boolean {
    if (this.liveAt(tableId)) return false;
    if (!this.o.store.ui.live(chatId, tableId, 'section', 'review')) return false;
    const key = this.reviewKey(tableId, chatId);
    let shown = this.reviews.get(key);
    if (!shown) {
      const last = this.lastFinished(tableId);
      if (!last?.def.ui.history) return false;
      const ctx = tableContext(this.o.store, tableId, this.o.defaultLang);
      const review = last.def.ui.summary(last.def.module.view(last.state, 'omniscient'), {
        ...renderContext(ctx, this.langOf(chatId)),
        seats: last.seats,
      });
      const message = review.at(-1);
      if (!message) return false;
      shown = {last: message, record: false};
      this.reviews.set(key, shown);
    }
    shown.record = on;
    this.drawReview(tableId, chatId, shown.last, false);
    return true;
  }

  /**
   * The table moves on (a new game, closing): every review keeps its text and loses 📜. One a restart forgot keeps
   * its button, which then gets the expired popup.
   */
  private retireReviews(tableId: number): void {
    const ctx = tableContext(this.o.store, tableId, this.o.defaultLang);
    for (const a of ctx.audience) {
      const slot = this.outroSlot(tableId, a.chatId, 'review');
      const key = this.reviewKey(tableId, a.chatId);
      const shown = this.reviews.get(key);
      this.reviews.delete(key);
      if (this.o.store.ui.live(a.chatId, tableId, 'section', 'review')) {
        this.o.outbox.retire(slot, shown ? withoutButtons(shown.last) : null);
      }
    }
  }

  /**
   * 📜 / ⬅️ on the last section: this chat's section shows the game's record (the seat's view: public facts only)
   * or goes back to the section, edited in place. Answered by state; nothing happens without a live game.
   */
  showRecord(tableId: number, chatId: number, on: boolean): void {
    const live = this.liveAt(tableId);
    if (!live?.def.ui.history) return;
    const ctx = tableContext(this.o.store, tableId, this.o.defaultLang);
    const a = ctx.audience.find((x) => x.chatId === chatId);
    if (!a || this.held(live, a)) return;
    const key = this.recordKey(live.game.id, chatId);
    if (on) this.records.add(key);
    else this.records.delete(key);
    this.sections(live, ctx, a);
  }

  /** The asset id of the picture for this seat's role now (`roles/merlin`), if the game names one. */
  private roleAsset(live: LiveGame, seat: number): string | undefined {
    return live.def.ui.roleImage?.(live.def.module.view(live.state, {seat}));
  }

  /** Whether this seat's role has a picture: one under `ART_DIR`, or its placeholder. */
  private hasRoleImage(live: LiveGame, seat: number): boolean {
    const asset = this.roleAsset(live, seat);
    return asset !== undefined && (this.o.assets?.has(live.def.module.id, asset) ?? false);
  }

  /**
   * The seat's role picture (20261012_role-images 05): one of its role's pictures under `ART_DIR`, drawn from the
   * game's seed over the roles dealt ({@link pickPicture}) — the same at every press and after a restart, different for
   * seats that share a role while the pool lasts — else the role's placeholder. **Never logged:** a picture's path
   * holds its role. A picture gone from disk since the boot gives the placeholder (a failed upload's log line would
   * name its path).
   */
  private roleImageFile(
    live: LiveGame,
    seat: number,
    keep = true,
  ): {asset: string; file: string} | undefined {
    const asset = this.roleAsset(live, seat);
    const {assets} = this.o;
    if (asset === undefined || !assets) return undefined;
    const game = live.def.module.id;
    const drawn = pickPicture({
      seed: live.game.seed,
      game,
      seat,
      dealt: this.dealtOf(live, keep),
      now: asset,
      pool: assets.pool(game, asset),
    });
    const file = drawn !== undefined && existsSync(drawn) ? drawn : assets.file(game, asset);
    return file === undefined ? undefined : {asset, file};
  }

  /**
   * The picture each seat was dealt: the first role its view named, folded from the start of the log until every seat
   * has one (the deal is the log's first event) — so a role that changes later moves nobody else's picture (05 §5).
   * Once per game and boot; a finished game's (`keep` false: 🖼 after the end) isn't kept.
   */
  private dealtOf(live: LiveGame, keep = true): ReadonlyMap<number, string> {
    const known = this.dealtArt.get(live.game.id);
    if (known) return known;
    const {module, ui} = live.def;
    const dealt = new Map<number, string>();
    let state = module.initial();
    for (const row of this.o.store.games.events(live.game.id)) {
      state = module.evolve(state, JSON.parse(row.payload_json) as GameEvent);
      for (let seat = 1; seat <= live.game.player_count; seat++) {
        if (dealt.has(seat)) continue;
        let asset: string | undefined;
        try {
          asset = ui.roleImage?.(module.view(state, {seat}));
        } catch {
          // A state between two of the deal's events may not have a view yet: no role shown so far.
        }
        if (asset !== undefined) dealt.set(seat, asset);
      }
      if (dealt.size === live.game.player_count) break;
    }
    if (keep) this.dealtArt.set(live.game.id, dealt);
    return dealt;
  }

  /** The role picture's slot: tracked, so it can be deleted (a section slot nothing else draws into). */
  private imageSlot(tableId: number, chatId: number): Slot {
    return {chatId, tableId, kind: 'section', key: 'role-image'};
  }

  /** A shown role picture goes now (the game ended, a restart left one behind). */
  private dropImage(tableId: number, chatId: number): void {
    this.o.scheduler.clearTimeout(this.imageTimers.get(chatId));
    this.imageTimers.delete(chatId);
    this.o.outbox.remove(this.imageSlot(tableId, chatId));
  }

  /** Whether this chat is still on its last game's result (the table service holds its post-game card back). */
  outroHeld(tableId: number, chatId: number): boolean {
    return this.outros.get(tableId)?.has(chatId) ?? false;
  }

  /**
   * ▶️ on the result (`result`: 看復盤) or on the review (`review`: 繼續): this chat's outro moves on. Answered by
   * state; a press for a stage already past (a double tap) does nothing.
   */
  outroReady(tableId: number, chatId: number, from: OutroChat['stage']): void {
    this.advanceOutro(tableId, chatId, from);
  }

  /**
   * The table moves on (a rematch, closing): every outro ends at once — the review, no buttons, no post-game card —
   * and every review there loses its 📜.
   */
  flushOutro(tableId: number): void {
    const chats = this.outros.get(tableId);
    this.outros.delete(tableId);
    for (const [chatId, o] of chats ?? []) {
      if (o.stage === 'result') {
        this.o.outbox.retire(this.outroSlot(tableId, chatId, 'outro'), withoutButtons(o.end));
        for (const message of o.review) this.o.outbox.send(chatId, message);
      } else if (!o.record) {
        // A review with ▶️ only (no record): retireReviews below doesn't know it.
        const last = o.review.at(-1);
        if (last) {
          this.o.outbox.retire(this.outroSlot(tableId, chatId, 'review'), withoutButtons(last));
        }
      }
    }
    this.retireReviews(tableId);
    // A role picture kept after the end goes with the game it showed (roleImageFinished).
    for (const a of tableContext(this.o.store, tableId, this.o.defaultLang).audience) {
      this.dropImage(tableId, a.chatId);
    }
  }
}
