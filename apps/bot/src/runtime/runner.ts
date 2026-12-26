import {randomBytes} from 'node:crypto';
import type {ActRequest, Move} from '@boardless/ai-protocol';
import {
  clipText,
  deriveRng,
  isOpen,
  isRejection,
  type Actor,
  type AutoplayFor,
  type DevDeal,
  type DevStance,
  type GameDef,
  type GameEvent,
  type Lang,
  type Outcome,
  type Rejection,
  type UiMessage,
} from '@boardless/engine';
import {errorText} from '../log.js';
import {type UserRow} from '../store/users.js';
import {tableCopy} from '../tables/copy.js';
import {withoutButtons, type CallbackData} from '../transport/callback.js';
import {AiView, type AiAsk, type AiMoveResult} from './ai.js';
import {CardView, type CardPage} from './card.js';
import {renderContext, tableContext} from './context.js';
import type {Content, ContentRequest} from './content.js';
import {Deadlines} from './deadlines.js';
import {DevView} from './dev.js';
import {INTRO_MS, IntroOutro} from './intro-outro.js';
import {Recovery} from './recovery.js';
import {closedPrompt, Render} from './render.js';
import {RoleImages} from './role-image.js';
import {oneLine, TalkLog, type TalkRoute} from './talk.js';
import {
  Runtime,
  type DispatchResult,
  type GameEnd,
  type LiveGame,
  type PressResult,
  type RunnerOptions,
} from './live.js';

export type {DispatchResult, GameEnd, PressResult, RunnerOptions} from './live.js';
export type {AiAsk, AiMoveResult} from './ai.js';
export {INTRO_MS} from './intro-outro.js';

/** A refused text comes back to whoever typed it, up to this many full-width characters. */
const TYPED_MAX = 200;

const newSeed = (): string => randomBytes(16).toString('hex');

const actorName = (actor: Actor): string =>
  typeof actor === 'object' ? `seat:${actor.seat}` : actor;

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
 *
 * This class is the facade: the pipeline, the presses and typed moves, the host's controls and what the bot asks of a
 * game. What a chat shows is in its parts (05 §3, N4), built here around one shared context ({@link Runtime}):
 * `render.ts` (the screens and a dispatch's effects), `card.ts` and `talk.ts` (a game on one card, and the talk above
 * it), `intro-outro.ts`, `deadlines.ts`, `recovery.ts`, `role-image.ts`, `dev.ts` and `ai.ts` (what an AI seat reads,
 * and its moves).
 */
export class GameRunner {
  /**
   * In person, each seat's last secret refusal, by `gameId:seat` (in memory): its reason is said in the seat's next
   * 👁, not in the alert ({@link refusalText}). Gone with the phase, the seat's next accepted move, or once shown.
   */
  private readonly refusals = new Map<string, Rejection>();
  /** The shared context and the parts (05 §3): each part reaches the others through it. */
  private readonly rt: Runtime;

  constructor(private readonly o: RunnerOptions) {
    this.rt = new Runtime(o, this);
    this.rt.dev = new DevView(this.rt);
    this.rt.recovery = new Recovery(this.rt);
    this.rt.images = new RoleImages(this.rt);
    this.rt.deadlines = new Deadlines(this.rt);
    this.rt.intro = new IntroOutro(this.rt);
    this.rt.render = new Render(this.rt);
    this.rt.card = new CardView(this.rt);
    this.rt.talk = new TalkLog(this.rt);
    this.rt.ai = new AiView(this.rt);
  }

  /** The game being played at a table, if any. */
  gameOf(tableId: number): number | undefined {
    return this.rt.byTable.get(tableId);
  }

  /** How many games are being played (for `/health`). */
  count(): number {
    return this.rt.live.size;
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
    if (this.rt.byTable.has(tableId)) throw new Error(`table ${table.code} already has a game`);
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
          aiProfile: s.ai_profile,
        })),
      );
      this.append(created.id, def, events, 0, 'system', now);
      store.games.snapshot(created.id, events.length, JSON.stringify(state));
      // What the content source dealt is recorded with the game (誰是臥底: the game ↔ pair link of schema v5).
      content?.record?.(created.id);
      return created;
    });
    const live: LiveGame = {game, def, state, seq: events.length, phase: module.phase(state)};
    this.rt.live.set(game.id, live);
    this.rt.byTable.set(tableId, game.id);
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
      this.rt.intro.begin(
        game.id,
        before.audience.map((a) => a.chatId),
        intro,
      );
    }
    // The start is a dispatch from the initial state: what the opening says comes from that difference.
    const empty = module.initial();
    this.rt.render.effects(
      live,
      {state: empty, phase: module.phase(empty)},
      tableContext(store, tableId, this.o.defaultLang),
      {start: true},
    );
    this.rt.deadlines.arm(live);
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
    const live = this.rt.live.get(gameId);
    if (!live) return {ok: false, reason: 'no_game'};
    const {store} = this.o;
    const {module} = live.def;
    const table = store.tables.get(live.game.table_id)!;
    if (opts.step !== undefined && opts.step !== table.step) return {ok: false, reason: 'stale'};
    const who = actorName(actor);
    // An AI seat's own move while whom the game awaits is a secret (Werewolf's night) has no line: the seats move on
    // the bot's clock, so who moves, when and how often tells a wolf or the witch, even with decoys on (04 §8).
    const hushed =
      typeof actor === 'object' &&
      Boolean(module.waitSecret?.(live.state)) &&
      store.seats.get(table.id, actor.seat)?.kind === 'ai';
    const decided = module.decide(
      live.state,
      {actor, now: opts.now, action},
      deriveRng(live.game.seed, `cmd:${live.seq + 1}`),
    );
    if (isRejection(decided)) {
      // A rejection can give a secret away ("good can only play Success"): then it isn't logged at all (S6). Its
      // seat would say who is good, and even without one it would follow the presser's own tap line; unlogged, a
      // refused secret press looks like any stale tap.
      if (!decided.secret && !hushed) {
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
    if (!hushed) {
      this.o.log(
        `[game] ${table.code} g${gameId} ${who} -> ${decided.map((e) => e.type).join(', ')}`,
      );
    }
    if (outcome) {
      // Over before every card was read (a short game): those chats get their board first, so the end edits it.
      this.rt.intro.endIntro(gameId);
      this.drop(gameId);
    }
    opts.beforeEffects?.(Boolean(outcome));
    this.rt.render.effects(live, before, tableContext(store, table.id, this.o.defaultLang), {
      ended: Boolean(outcome),
      ...(typeof actor === 'object' ? {by: actor.seat} : {}),
    });
    if (outcome) {
      this.o.log(`[game] ${table.code} g${gameId} over: ${outcome.reason}`);
      this.rt.ai.ended(live, outcome);
      this.o.onGameEnded?.({tableId: table.id, gameId, aborted: null});
    } else {
      this.rt.deadlines.arm(live);
      this.o.onAfterDispatch?.(gameId);
    }
    return {ok: true, events: decided, ended: Boolean(outcome)};
  }

  /**
   * A press on a game prompt (`<ns>:<code>:<step>:<arg>`): only the presser's own table, at its current step, and
   * only an option the presser's seat is offered right now — the action comes from the prompt, never the button.
   */
  press(user: UserRow, cb: CallbackData, lang: Lang, now: number): PressResult {
    const seated = this.rt.seatOf(user, cb.code);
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
    const seated = this.rt.seatOf(user);
    if (!seated) return false;
    const {live, seat} = seated;
    const action = live.def.module.parseText?.(live.state, seat, text);
    if (action === undefined) return false;
    if (this.rt.card.on(live)) this.typedOnCard(user, live, seat, action, lang, now, text);
    else this.typedMove(user, live, seat, action, lang, now);
    return true;
  }

  /**
   * A typed game command from a seated player (P5: Werewolf's `/boom`, `/duel 5`) — a move no button may show (06 §9):
   * handled like typed input when the player's game reads `name`; false otherwise, so the router answers as for an
   * unknown command.
   */
  command(user: UserRow, name: string, args: string, lang: Lang, now: number): boolean {
    const seated = this.rt.seatOf(user);
    if (!seated) return false;
    const {live, seat} = seated;
    const {module} = live.def;
    if (!module.commands?.includes(name)) return false;
    const action = module.command?.(live.state, seat, name, args);
    if (action === undefined) return false;
    if (this.rt.card.on(live)) this.typedOnCard(user, live, seat, action, lang, now);
    else this.typedMove(user, live, seat, action, lang, now);
    return true;
  }

  /** The game commands a user may type now: their game's, while they are seated at it ("did you mean /boom?"). */
  commandsOf(user: UserRow): readonly string[] {
    return this.rt.seatOf(user)?.live.def.module.commands ?? [];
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
    say(reply, !this.rt.live.has(live.game.id));
  }

  /**
   * A typed move in a game with a card: accepted, the card says it all; refused, why is said once, with what was typed —
   * the bot deleted it, and it may be worth sending again — but for a refusal that is a secret: what it was about stays
   * out of every text (誰是臥底's word).
   */
  private typedOnCard(
    user: UserRow,
    live: LiveGame,
    seat: number,
    action: unknown,
    lang: Lang,
    now: number,
    typed?: string,
  ): void {
    const tableId = live.game.table_id;
    let refused: Rejection | undefined;
    if (isRejection(action)) {
      refused = action;
    } else {
      const result = this.dispatch(live.game.id, {seat}, action, {now});
      if (!result.ok && result.reason === 'rejected') refused = result.rejection;
      else if (result.ok) return this.takeAnswerBack(tableId, user.telegram_id);
    }
    this.answer(
      tableId,
      user.telegram_id,
      refused ? this.refusalText(live, seat, refused, lang) : tableCopy(lang).gameMissing(),
      refused?.secret ? undefined : typed,
    );
  }

  /**
   * 🖼 on the role card (`pk:<code>:<step>:img`): the seat's role picture, blurred and protected, deleted
   * again after a while — or kept, after the game's end. Returns the toast, or undefined for a stale press.
   */
  roleImage(user: UserRow, cb: CallbackData, lang: Lang): string | undefined {
    return this.rt.images.roleImage(user, cb, lang);
  }

  /**
   * The 👁 popup (`pk:<code>:<step>:`): valid for the whole game the role card was dealt in. Right after a secret
   * refusal in person, it says that refusal's reason once instead ({@link refusalText}).
   */
  peek(user: UserRow, cb: CallbackData, lang: Lang): string | undefined {
    const seated = this.rt.seatOf(user, cb.code);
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
   * 👁 on a finished game's role card (the owner's check, 2026-10-11: "看身分" had expired the moment the game ended,
   * while the table was still talking it over): the seat's 👁 at the end, from the game rebuilt from its log — until
   * the table's next game starts. A game ended early has no outcome: its card has expired, as before.
   */
  private peekFinished(user: UserRow, cb: CallbackData, lang: Lang): string | undefined {
    if (user.active_table_id === null) return undefined;
    const table = this.o.store.tables.get(user.active_table_id);
    if (!table || table.code !== cb.code || this.rt.byTable.has(table.id)) return undefined;
    const last = this.rt.recovery.lastFinished(table.id);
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
   * 🏁 on the host's board: ask whether to end the game on the board itself, or take the question back. False
   * when the table has no game running, or the chat is still on its role card.
   */
  askEnd(tableId: number, chatId: number, ask: boolean): boolean {
    return (
      this.turnCard(tableId, chatId, ask ? 'end' : null) ||
      this.rt.render.askEnd(tableId, chatId, ask)
    );
  }

  // --- a game with a card (card.ts, talk.ts) -----------------------------------------------------------------------

  /** Whether the table is playing a game on a card now. */
  onCard(tableId: number): boolean {
    const live = this.rt.liveAt(tableId);
    return live !== undefined && this.rt.card.on(live);
  }

  /** Open a page of a chat's card (📜, ⋯, a question), or go back to the game (null). False: that chat has no card. */
  turnCard(tableId: number, chatId: number, page: CardPage | null): boolean {
    return this.rt.card.turn(tableId, chatId, page);
  }

  /**
   * Somebody typed something while playing a game on a card: it is deleted, so that the card stays the last message and
   * nothing they typed scrolls it away; what it said shows up in the talk or on the card. Words, unlike a command, also
   * end their intro: they are past their role card.
   */
  typedAt(user: UserRow, messageId: number | undefined, command: boolean): void {
    const seated = this.rt.seatOf(user);
    if (!seated || !this.rt.card.on(seated.live)) return;
    const chatId = user.telegram_id;
    if (messageId !== undefined) this.o.outbox.delete(chatId, messageId);
    if (!command) this.rt.intro.release(seated.live, chatId);
  }

  /** Table talk in a game on a card: a line in the talk of whoever may hear it. False: the caller relays it. */
  hear(tableId: number, from: number, text: string, route: TalkRoute): boolean {
    const live = this.rt.liveAt(tableId);
    if (!live || !this.rt.card.on(live)) return false;
    const ctx = tableContext(this.o.store, tableId, this.o.defaultLang);
    this.rt.talk.hear(live, ctx, from, text, route);
    return true;
  }

  /**
   * A short answer to something typed in a game on a card, with what was `typed` when it may be said again: the last line
   * of the talk, or in person a silent message. False: the table plays no such game.
   */
  answer(tableId: number, chatId: number, text: string, typed?: string): boolean {
    const live = this.rt.liveAt(tableId);
    if (!live || !this.rt.card.on(live)) return false;
    const ctx = tableContext(this.o.store, tableId, this.o.defaultLang);
    const a = ctx.audience.find((x) => x.chatId === chatId);
    if (!a) return false;
    const words =
      typed === undefined
        ? text
        : `${text}\n${tableCopy(a.lang).youTyped(clipText(oneLine(typed), TYPED_MAX))}`;
    if (!this.rt.talk.answer(live, ctx, a, words)) {
      this.o.outbox.send(chatId, {text: words, silent: true});
    }
    return true;
  }

  /** An answer that no longer holds, since the chat's next move was fine. */
  private takeAnswerBack(tableId: number, chatId: number): void {
    const live = this.rt.liveAt(tableId);
    if (!live) return;
    const ctx = tableContext(this.o.store, tableId, this.o.defaultLang);
    const a = ctx.audience.find((x) => x.chatId === chatId);
    if (a) this.rt.talk.answer(live, ctx, a, undefined);
  }

  /**
   * End a game early (the host's 🏁, an idle game, a closing table): committed with the table back to finished,
   * then every board and prompt is closed and every seat told why (unless the table itself is closing).
   */
  abort(gameId: number, reason: string, now: number): void {
    const live = this.rt.live.get(gameId);
    if (!live) return;
    const {store} = this.o;
    store.transaction(() => {
      store.games.abort(gameId, reason, now);
      this.rt.recovery.scrubEnded(live.def, gameId);
      store.tables.bumpStep(live.game.table_id, now);
      store.tables.setStatus(live.game.table_id, 'finished', now);
    });
    const held = this.rt.intro.closeIntro(live);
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
      if (this.rt.card.on(live)) {
        this.rt.card.end(ctx, a);
        this.rt.images.dropImage(ctx.table.id, a.chatId);
        if (reason !== 'table_closed') this.o.outbox.send(a.chatId, {text: copy.gameEnded(reason)});
        continue;
      }
      const rc = renderContext(ctx, a.lang, a.seat);
      const view = module.view(live.state, {seat: a.seat});
      const board = withoutButtons(ui.board(view, rc));
      this.o.outbox.show(
        this.rt.slot(ctx, a, 'board'),
        {...board, text: `${board.text}\n${copy.gameEndedBoard()}`, silent: true},
        {track: this.rt.track(live, a, ctx.table.step)},
      );
      for (const p of module.prompts(live.state, a.seat)) {
        this.o.outbox.retire(
          this.rt.slot(ctx, a, 'prompt', p.key),
          closedPrompt(ui.prompt(p, view, rc), copy),
        );
      }
      // The sections as the game left them, without 📜 (and showing the result, not the record), then retired.
      this.rt.render.sections(live, ctx, a, {ended: true});
      this.rt.images.dropImage(ctx.table.id, a.chatId);
      this.o.outbox.retireKind(a.chatId, ctx.table.id, 'section');
      if (reason !== 'table_closed') this.o.outbox.send(a.chatId, {text: copy.gameEnded(reason)});
    }
    this.o.log(`[game] ${ctx.table.code} g${gameId} ended early: ${reason}`);
    this.rt.ai.ended(live, null);
    this.o.onGameEnded?.({tableId: ctx.table.id, gameId, aborted: reason});
  }

  /** Redraw every board and section of a table (a name, the host or a seat's state changed). */
  refresh(tableId: number): void {
    const live = this.rt.liveAt(tableId);
    if (!live) return;
    const ctx = tableContext(this.o.store, tableId, this.o.defaultLang);
    for (const a of ctx.audience) {
      // A chat still on its role card gets its board when the intro ends.
      if (this.rt.intro.held(live, a)) continue;
      if (this.rt.card.on(live)) {
        this.rt.card.show(live, ctx, a, {pace: true});
        continue;
      }
      this.o.outbox.show(this.rt.slot(ctx, a, 'board'), this.rt.render.board(live, ctx, a, {}), {
        track: this.rt.track(live, a, ctx.table.step),
      });
      this.rt.render.sections(live, ctx, a);
    }
  }

  /** `/table` during a game: the card, or the board (pinned), the sections and the open prompts, at the bottom again. */
  resend(tableId: number, chatId: number): void {
    const live = this.rt.liveAt(tableId);
    if (!live) return;
    const ctx = tableContext(this.o.store, tableId, this.o.defaultLang);
    const a = ctx.audience.find((x) => x.chatId === chatId);
    if (!a) return;
    if (this.rt.intro.held(live, a)) return this.rt.intro.release(live, a.chatId);
    if (this.rt.card.on(live)) return this.rt.card.again(live, ctx, a, false);
    this.rt.render.lineUp(live, ctx, a, {previous: 'delete'});
  }

  /**
   * ▶️ 看好了，繼續 on a new game's role card: this chat's intro ends — the board, the sections and the prompts
   * come. Answered by state, whatever the step (a fast leader may already have moved the phase on); a press after
   * the intro only tidies the card (a restart leaves its button behind).
   */
  ready(tableId: number, chatId: number): void {
    const live = this.rt.liveAt(tableId);
    if (!live) return;
    const ctx = tableContext(this.o.store, tableId, this.o.defaultLang);
    const a = ctx.audience.find((x) => x.chatId === chatId);
    if (!a) return;
    if (this.rt.intro.held(live, a)) return this.rt.intro.release(live, a.chatId);
    if (live.def.ui.roleCard) {
      this.o.outbox.show(this.rt.slot(ctx, a, 'role'), this.rt.render.roleCard(live, ctx, a), {
        track: this.rt.track(live, a, ctx.table.step),
      });
    }
  }

  /** `/role`: the role card again, at the bottom of the chat (the old one deleted). False when there is none. */
  role(tableId: number, chatId: number): boolean {
    const live = this.rt.liveAt(tableId);
    if (!live?.def.ui.roleCard) return false;
    const ctx = tableContext(this.o.store, tableId, this.o.defaultLang);
    const a = ctx.audience.find((x) => x.chatId === chatId);
    if (!a) return false;
    // At the bottom of the chat, below the sections: it says how to line them up again. A game's card needs no hint.
    const card = this.rt.render.roleCard(live, ctx, a);
    this.o.outbox.show(
      this.rt.slot(ctx, a, 'role'),
      this.rt.card.on(live)
        ? card
        : {...card, text: `${card.text}\n${tableCopy(a.lang).tableHint()}`},
      {track: this.rt.track(live, a, ctx.table.step), fresh: true, previous: 'delete'},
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
    const live = this.rt.liveAt(tableId);
    if (live) {
      if (!live.def.ui.history) return false;
      // On a card, the record is a page of it.
      if (this.turnCard(tableId, chatId, 'record')) return true;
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
        state = this.rt.recovery.rebuild(def, game).state;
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
        seats: this.rt.recovery.playedSeats(game.id),
      });
    }
    for (const message of messages) this.o.outbox.send(chatId, message);
    return messages.length > 0;
  }

  /**
   * Bring one chat (or every chat) of a table's game in line with the state: at boot, when a player is back, after
   * `/dev as` and `/lang`.
   */
  resync(tableId: number, opts: {chatId?: number; recovered?: boolean} = {}): void {
    this.rt.render.resync(tableId, opts);
  }

  /** 📜 / ⬅️ on the last section: the game's record (the seat's view) or the section again, in place. */
  showRecord(tableId: number, chatId: number, on: boolean): void {
    if (this.turnCard(tableId, chatId, on ? 'record' : null)) return;
    this.rt.render.showRecord(tableId, chatId, on);
  }

  /**
   * Boot recovery (03 §6): every game still marked playing rebuilt from its snapshot and log, each on its own
   * (one that fails ends as `replay_failed`), its deadlines re-armed and its chats lined up.
   */
  recover(now: number): {resumed: number; ended: number} {
    return this.rt.recovery.recover(now);
  }

  /**
   * A seat left during the game (04 §9): the game records it (its `leave`, dispatched as the system — Q22: no result
   * for the seat, and Avalon's call passes on from a departed Assassin), every board shows 🚪, and if the game now
   * waits only for seats that left, their defaults apply at once — nobody is coming back to act for them.
   */
  seatLeft(tableId: number, seat: number, now: number): void {
    const live = this.rt.liveAt(tableId);
    if (!live) return;
    const action = live.def.module.leave?.(live.state, seat);
    if (action !== undefined) {
      try {
        const result = this.dispatch(live.game.id, 'system', action, {now});
        if (!result.ok) this.o.log(`[game] g${live.game.id} seat ${seat} left: ${result.reason}`);
      } catch (err) {
        this.o.log(`[game] g${live.game.id} seat ${seat} left: ${errorText(err)}`);
      }
      if (!this.rt.live.has(live.game.id)) return; // it ended the game
    }
    this.refresh(tableId);
    this.rt.deadlines.arm(live);
  }

  /** The seats that left which the host may take out of the game now (Q22: 🚪 on the host's board). */
  removable(tableId: number): number[] {
    const live = this.rt.liveAt(tableId);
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
    const live = this.rt.liveAt(tableId);
    if (!live || !this.removable(tableId).includes(seat)) return {ok: false, reason: 'stale'};
    const action = live.def.module.remove!(live.state, seat)!;
    return this.dispatch(live.game.id, 'host', action, {now});
  }

  /** The 矛盾 on a seat (16): its stance, null when off, undefined when never set (or no game). */
  stanceOf(tableId: number, seat: number): DevStance | null | undefined {
    return this.rt.dev.stanceOf(tableId, seat);
  }

  /** Set the 矛盾 on a seat (16), dispatched as the system. `no_game` when the table has no game with one. */
  setStance(tableId: number, seat: number, stance: DevStance | null, now: number): DispatchResult {
    return this.rt.dev.setStance(tableId, seat, stance, now);
  }

  /** Give the fake players their cue without a dispatch (a seat changed hands: `/dev as`). */
  nudge(tableId: number): void {
    const gameId = this.rt.byTable.get(tableId);
    if (gameId !== undefined) this.o.onAfterDispatch?.(gameId);
  }

  /**
   * The seats the game is waiting for (public: the board shows them) — the game's `awaited`, else the seats with a
   * prompt that offers something. The host's 🔔 and a deadline's reminder go to them; ⏭️ applies their defaults.
   */
  awaited(gameId: number): number[] {
    const live = this.rt.live.get(gameId);
    if (!live) return [];
    return live.def.module.awaited?.(live.state) ?? this.waiting(gameId);
  }

  /**
   * The host's 🔔 (04 §9): every awaited seat's open prompts again, at the bottom of its chat — a new message, so it
   * buzzes. Returns how many chats were reminded (fake players have none).
   */
  remind(tableId: number): number {
    const live = this.rt.liveAt(tableId);
    if (!live) return 0;
    return this.rt.render.sendAgain(live, this.awaited(live.game.id));
  }

  /**
   * Table talk during a game (04 §8): who hears this seat's typed text now, on which channel, and the channel's label
   * in each reader's language — the game's `talk`, else everyone else on `table`. Null: the seat can't talk now;
   * undefined: no game at this table.
   */
  talk(tableId: number, seat: number): (TalkRoute & {to: number[]}) | null | undefined {
    const live = this.rt.liveAt(tableId);
    if (!live) return undefined;
    const {module, ui} = live.def;
    const route: {channel: string; to: number[]; passing?: true} | null = module.talk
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
      channel: route.channel,
      ...(route.passing ? {passing: true} : {}),
      label: (lang) => ui.channel?.(route.channel, lang) ?? tableCopy(lang).channelTable(),
    };
  }

  /** Whether whom the game awaits is a secret now (Werewolf's night): the host's controls mustn't follow it (F2). */
  waitSecret(tableId: number): boolean {
    const live = this.rt.liveAt(tableId);
    return Boolean(live && live.def.module.waitSecret?.(live.state));
  }

  /** When the host's ⏭️ may apply the defaults now (the game's grace: Werewolf's night), if the phase has one. */
  skipAfter(tableId: number): number | undefined {
    const live = this.rt.liveAt(tableId);
    return live?.def.module.skipAfter?.(live.state);
  }

  /**
   * What the host's ⏭️ would do now, for its confirmation (the host's own view: nothing it may not know). While
   * whom the game awaits is a secret, the question is asked even with nobody left to skip — its absence would say so.
   */
  skipText(tableId: number, chatId: number, lang: Lang): string | undefined {
    const live = this.rt.liveAt(tableId);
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
    const live = this.rt.liveAt(tableId);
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
    const live = this.rt.live.get(gameId);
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
    return Boolean(this.rt.live.get(gameId)?.def.module.autoplay);
  }

  /** The table a game is played at, and the step it is at now. */
  where(gameId: number): {tableId: number; step: number} | undefined {
    const live = this.rt.live.get(gameId);
    if (!live) return undefined;
    return {tableId: live.game.table_id, step: this.o.store.tables.get(live.game.table_id)!.step};
  }

  /**
   * A fake player's move (dev), or an AI seat's fallback (`playsFor`, the engine's `AutoplayFor`): the game's
   * `autoplay`, else a random option of a random open prompt, drawn from the game's seed so a dev game replays —
   * dispatched like any seat's move.
   */
  autoplay(
    gameId: number,
    seat: number,
    attempt: number,
    now: number,
    playsFor: AutoplayFor = 'fake',
  ): 'acted' | 'idle' | 'rejected' | 'stale' {
    const live = this.rt.live.get(gameId);
    if (!live) return 'stale';
    const {module} = live.def;
    const rng = deriveRng(live.game.seed, `fake:${seat}:${live.seq}:${attempt}`);
    let action: unknown;
    if (module.autoplay) {
      action = module.autoplay(live.state, seat, rng, playsFor);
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

  /**
   * The request for an AI seat now (N6b, 04 §5–§6): what a person in that seat would read, and the news since its last
   * one. Undefined when the game is over or the seat isn't an AI seat.
   */
  aiRequest(gameId: number, seat: number, ask: AiAsk): ActRequest | undefined {
    return this.rt.ai.request(gameId, seat, ask);
  }

  /** One move of an AI seat's answer, applied as a person's would be, at the step it was asked at (04 §7). */
  aiMove(gameId: number, seat: number, step: number, move: Move, now: number): AiMoveResult {
    return this.rt.ai.move(gameId, seat, step, move, now);
  }

  /** How long an AI seat thinks before its move lands: from the game's seed, never its role (04 §8). */
  aiThink(
    gameId: number,
    seat: number,
    step: number,
    attempt: number,
    range: [number, number],
  ): number {
    return this.rt.ai.think(gameId, seat, step, attempt, range);
  }

  /** Every seat's board as text, fake players' included: the golden transcripts' `:views`. */
  boards(tableId: number, lang: Lang): Array<{seat: number; text: string}> {
    const live = this.rt.liveAt(tableId);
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

  /** 📜 / ⬅️ on a finished game's review: the record or the review, in place. False when it has expired. */
  showReviewRecord(tableId: number, chatId: number, on: boolean): boolean {
    return this.rt.intro.showReviewRecord(tableId, chatId, on);
  }

  /** Whether this chat is still on its last game's result (the table service holds its post-game card back). */
  outroHeld(tableId: number, chatId: number): boolean {
    return this.rt.intro.outroHeld(tableId, chatId);
  }

  /** ▶️ on the result (`result`) or on the review (`review`): this chat's outro moves on, answered by state. */
  outroReady(tableId: number, chatId: number, from: 'result' | 'review'): void {
    this.rt.intro.outroReady(tableId, chatId, from);
  }

  /** The table moves on (a rematch, closing): every outro ends at once, every review loses its 📜. */
  flushOutro(tableId: number): void {
    this.rt.intro.flushOutro(tableId);
  }

  /** Stop every timer (shutdown, or a test's simulated restart). The games stay in the database. */
  stop(): void {
    this.rt.deadlines.stop();
    this.rt.intro.stop();
    this.rt.images.stop();
    this.rt.live.clear();
    this.rt.byTable.clear();
  }

  // --- internals -------------------------------------------------------------------------------------------------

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

  /**
   * A game leaves memory (it ended, or recovery couldn't load it): its timers stop and every part forgets it. Public
   * for the parts (recovery), not for the bot.
   */
  drop(gameId: number): void {
    this.rt.deadlines.forget(gameId);
    this.rt.render.forget(gameId);
    this.rt.card.forget(gameId);
    this.rt.talk.forget(gameId);
    this.forgetRefusals(gameId);
    this.rt.images.forget(gameId);
    const live = this.rt.live.get(gameId);
    this.rt.live.delete(gameId);
    if (live && this.rt.byTable.get(live.game.table_id) === gameId)
      this.rt.byTable.delete(live.game.table_id);
  }
}
