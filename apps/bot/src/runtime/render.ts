import {isOpen, type Prompt, type UiButton, type UiMessage} from '@boardless/engine';
import {tableCopy, type TableCopy} from '../tables/copy.js';
import {bindOptions, encodeCallback, RESERVED_NS, withoutButtons} from '../transport/callback.js';
import {hostIdle, tableContext, type Audience, type TableContext} from './context.js';
import {INTRO_MS} from './intro-outro.js';
import type {LiveGame, RunnerOptions, Runtime} from './live.js';

/** A prompt after it closed, when its game's UI doesn't word it: its last text, marked ⌛, without buttons. */
export function closedPrompt(rendered: UiMessage, copy: TableCopy): UiMessage {
  return {text: `${rendered.text}\n${copy.promptClosed()}`};
}

function assertNamespace(prompt: Prompt<unknown>): void {
  if (RESERVED_NS.includes(prompt.ns)) {
    throw new Error(`prompt "${prompt.key}" uses the bot's own callback namespace "${prompt.ns}"`);
  }
}

/**
 * What every chat shows of a game (03 §4): the pinned board (the host's with 🔔, ⏭️, 🚪 and 🏁), the role card with 👁
 * and 🖼, the prompts with their deadline line, the sections with 📜 — and the effects of a dispatch, per seat, from its
 * views before and after. Only ever from views (S1).
 */
export class Render {
  constructor(private readonly rt: Runtime) {}

  private get o(): RunnerOptions {
    return this.rt.o;
  }

  /** Chats showing the game's record in place of its last section (📜), by game and chat (in memory). */
  private readonly records = new Set<string>();

  /** The host's boards asking whether to end the game (🏁, by `gameId:chatId`), until answered or the game ends. */
  private readonly ending = new Set<string>();

  /**
   * 🏁 on the host's board: ask whether to end the game on the board itself, or take the question back (`ask`
   * false). False when the table has no game running, or the chat is still on its role card: the caller asks in a
   * message instead.
   */
  askEnd(tableId: number, chatId: number, ask: boolean): boolean {
    const gameId = this.rt.byTable.get(tableId);
    const live = gameId === undefined ? undefined : this.rt.live.get(gameId);
    if (!live) return false;
    const key = `${live.game.id}:${chatId}`;
    const ctx = tableContext(this.o.store, tableId, this.o.defaultLang);
    const a = ctx.audience.find((x) => x.chatId === chatId);
    if (!a || this.rt.intro.held(live, a)) return false;
    if (ask) this.ending.add(key);
    else this.ending.delete(key);
    this.o.outbox.show(this.rt.slot(ctx, a, 'board'), this.board(live, ctx, a, {}), {
      track: this.rt.track(live, a, ctx.table.step),
    });
    return true;
  }

  /**
   * Bring one chat (or every chat) of a table's game in line with the state: the role card if it shows another
   * game or seat, the board and the sections, and exactly the prompts the seat has now — used at boot, when a player
   * is back after being unreachable, when the owner takes another seat (`/dev as`), and after `/lang`.
   */
  resync(tableId: number, opts: {chatId?: number; recovered?: boolean} = {}): void {
    const live = this.rt.liveAt(tableId);
    if (!live) return;
    const {store} = this.o;
    const {module, ui} = live.def;
    const ctx = tableContext(store, tableId, this.o.defaultLang);
    const step = ctx.table.step;
    for (const a of ctx.audience) {
      if (opts.chatId !== undefined && a.chatId !== opts.chatId) continue;
      // A chat still on its role card: lining it up is what the intro's end does.
      if (this.rt.intro.held(live, a)) {
        this.rt.intro.release(live, a.chatId);
        continue;
      }
      const track = this.rt.track(live, a, step);
      const copy = tableCopy(a.lang);
      // A role picture a restart left behind (its timer is gone): deleted now.
      this.rt.images.dropImage(tableId, a.chatId);
      const role = store.ui.live(a.chatId, tableId, 'role');
      if (ui.roleCard) {
        // Another game's or seat's card is replaced; this one is edited (a language, or ▶️ left by a restart).
        const same = role && role.game_id === live.game.id && role.seat_no === a.seat;
        this.o.outbox.show(this.rt.slot(ctx, a, 'role'), this.roleCard(live, ctx, a), {
          track,
          fresh: !same,
        });
      }
      if (this.rt.card.on(live)) {
        this.rt.card.catchUp(live, ctx, a, opts.recovered ?? false);
        continue;
      }
      const board = store.ui.live(a.chatId, tableId, 'board');
      const freshBoard = !board || board.game_id !== live.game.id;
      this.o.outbox.show(
        this.rt.slot(ctx, a, 'board'),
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
        this.o.outbox.retire(this.rt.slot(ctx, a, 'prompt', key), {text: copy.promptClosed()});
      }
      for (const p of want) {
        this.o.outbox.show(
          this.rt.slot(ctx, a, 'prompt', p.key),
          this.prompt(live, ctx, a, p, view),
          {
            track,
            fresh: current(p.key) === undefined,
          },
        );
      }
    }
  }

  /**
   * 📜 / ⬅️ on the last section: this chat's section shows the game's record (the seat's view: public facts only)
   * or goes back to the section, edited in place. Answered by state; nothing happens without a live game.
   */
  showRecord(tableId: number, chatId: number, on: boolean): void {
    const live = this.rt.liveAt(tableId);
    if (!live?.def.ui.history) return;
    const ctx = tableContext(this.o.store, tableId, this.o.defaultLang);
    const a = ctx.audience.find((x) => x.chatId === chatId);
    if (!a || this.rt.intro.held(live, a)) return;
    const key = this.recordKey(live.game.id, chatId);
    if (on) this.records.add(key);
    else this.records.delete(key);
    this.sections(live, ctx, a);
  }

  /** The pinned board: the game's, silent; the host's also carries 🏁 while the game runs. */
  board(
    live: LiveGame,
    ctx: TableContext,
    a: Audience,
    opts: {recovered?: boolean; ended?: boolean},
  ): UiMessage {
    const copy = tableCopy(a.lang);
    const view = live.def.module.view(live.state, {seat: a.seat});
    const board = withoutButtons(live.def.ui.board(view, this.rt.rc(ctx, a)));
    const playing = !opts.ended && this.rt.live.has(live.game.id);
    // The owner's 🔮 (16, dev only) while the game runs: the fake players' roles under the board.
    const sight = playing ? this.rt.dev.sightLines(live, ctx, a) : '';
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
      const rows = [...claim, ...this.rt.dev.stanceRow(live, ctx, a)];
      return rows.length > 0
        ? {...board, text, silent: true, buttons: rows}
        : {...board, text, silent: true};
    }
    // The host's powers over a slow table (04 §9): 🔔 buzzes whoever the game waits for, ⏭️ gives them its defaults.
    // While whom it awaits is a secret (Werewolf's night) they stay all phase: their coming and going would tell
    // the host who still has a move to make (the review before P6, F2).
    const waiting =
      this.rt.runner.awaited(live.game.id).length > 0 ||
      Boolean(live.def.module.waitSecret?.(live.state));
    const nudge = waiting
      ? [
          [
            button(copy.remindButton(), 'remind'),
            ...(live.def.module.skip ? [button(copy.skipButton(), 'skip')] : []),
          ],
        ]
      : [];
    // A seat that left, which the game lets the host take out (Q22: Werewolf's departed living seat), one row each.
    const out = this.rt.runner.removable(ctx.table.id).map((seat) => {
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
        ...this.rt.dev.stanceRow(live, ctx, a),
      ],
    };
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

  roleCard(live: LiveGame, ctx: TableContext, a: Audience): UiMessage {
    const {ui, module} = live.def;
    const card = ui.roleCard!(module.view(live.state, {seat: a.seat}), this.rt.rc(ctx, a));
    // 👁, and 🖼 beside it when the game has a picture for this seat's role — every role has one, its placeholder at
    // least, so 🖼 is on every role card alike.
    const peek = this.peekRow(live, ctx, a);
    if (peek[0] && this.rt.images.hasRoleImage(live, a.seat)) {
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
    if (!this.rt.intro.held(live, a)) {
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
      text: `${card.text}\n\n${copy.introHint(seconds, this.rt.card.on(live))}`,
      protect: true,
      silent: true,
      buttons: [...peek, [ready]],
    };
  }

  prompt(
    live: LiveGame,
    ctx: TableContext,
    a: Audience,
    p: Prompt<unknown>,
    view: unknown,
  ): UiMessage {
    assertNamespace(p);
    const message = bindOptions(live.def.ui.prompt(p, view, this.rt.rc(ctx, a)), {
      ns: p.ns,
      code: ctx.table.code,
      step: ctx.table.step,
    });
    // A timed prompt says when it closes (03 §7), and counts down in its last seconds (Q30).
    const due = isOpen(p) ? this.rt.deadlines.shown(live, p.key, ctx.table.step) : undefined;
    const copy = tableCopy(a.lang);
    const line = due
      ? due.left === undefined
        ? copy.deadline(this.rt.clock(due.at), due.seconds)
        : copy.countdown(due.left, this.rt.clock(due.at))
      : undefined;
    const timed = line === undefined ? message : {...message, text: `${message.text}\n\n${line}`};
    // A prompt about a secret (Werewolf's night, where the same buttons mean something else for each role) gets the
    // 👁 row under its options: what this seat's choice means is in the popup, never in the text.
    return this.withPeek(live, ctx, a, timed);
  }

  /**
   * The open prompts of these seats again, at the bottom of their chats (the old ones deleted): new messages, so
   * they buzz — the host's 🔔 and a deadline's halfway reminder. On a card everyone's comes again where one phone
   * alone would tell whom the game waits for, but for a seat out of the game. Returns how many of the seats' chats got one.
   */
  sendAgain(live: LiveGame, seats: readonly number[]): number {
    const ctx = tableContext(this.o.store, live.game.table_id, this.o.defaultLang);
    let reminded = 0;
    const alike = seats.length > 0 && this.rt.card.on(live) && this.rt.card.alike(live, ctx);
    for (const a of ctx.audience) {
      if (!seats.includes(a.seat)) {
        const rings = alike && !this.rt.intro.held(live, a) && this.rt.card.rings(live, ctx, a);
        if (rings) this.rt.card.again(live, ctx, a, true);
        continue;
      }
      const open = live.def.module.prompts(live.state, a.seat).filter((p) => isOpen(p));
      if (this.rt.intro.held(live, a)) {
        // Still on its role card: the intro ends for it, and its prompts arrive as new messages anyway.
        this.rt.intro.release(live, a.chatId);
        if (open.length > 0) reminded += 1;
        continue;
      }
      if (this.rt.card.on(live)) {
        if (open.length > 0) {
          this.rt.card.again(live, ctx, a, true);
          reminded += 1;
        }
        continue;
      }
      const view = live.def.module.view(live.state, {seat: a.seat});
      for (const p of open) {
        this.o.outbox.show(
          this.rt.slot(ctx, a, 'prompt', p.key),
          this.prompt(live, ctx, a, p, view),
          {
            track: this.rt.track(live, a, ctx.table.step),
            fresh: true,
            previous: 'delete',
          },
        );
      }
      if (open.length > 0) reminded += 1;
    }
    return reminded;
  }

  /**
   * One chat's board (pinned), sections, any `notes` and open prompts, as new messages at the bottom: `/table`
   * (the old ones deleted) and the end of the intro. For a game without a card.
   */
  lineUp(
    live: LiveGame,
    ctx: TableContext,
    a: Audience,
    opts: {previous: 'delete' | 'keep'; notes?: readonly UiMessage[]},
  ): void {
    const track = this.rt.track(live, a, ctx.table.step);
    this.o.outbox.show(this.rt.slot(ctx, a, 'board'), this.board(live, ctx, a, {}), {
      track,
      fresh: true,
      pin: true,
      previous: opts.previous,
    });
    this.sections(live, ctx, a, {fresh: true});
    for (const message of opts.notes ?? []) this.o.outbox.send(a.chatId, message);
    const view = live.def.module.view(live.state, {seat: a.seat});
    for (const p of live.def.module.prompts(live.state, a.seat)) {
      this.o.outbox.show(
        this.rt.slot(ctx, a, 'prompt', p.key),
        this.prompt(live, ctx, a, p, view),
        {
          track,
          fresh: true,
          previous: opts.previous,
        },
      );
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
  sections(
    live: LiveGame,
    ctx: TableContext,
    a: Audience,
    opts: {fresh?: boolean; view?: unknown; prior?: unknown; ended?: boolean} = {},
  ): void {
    const {module, ui} = live.def;
    if (!ui.sections) return;
    const rc = this.rt.rc(ctx, a);
    const view = opts.view ?? module.view(live.state, {seat: a.seat});
    const before = opts.prior === undefined ? [] : ui.sections(opts.prior, rc);
    const shown = new Set(before.flatMap((s) => (s.message ? [s.key] : [])));
    const bumped = new Map(before.map((s) => [s.key, s.bump]));
    const track = this.rt.track(live, a, ctx.table.step);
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
        this.rt.slot(ctx, a, 'section', key),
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
    const record = live.def.ui.history!(view, this.rt.rc(ctx, a))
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
   * At the end the sections are retired as they are, so a rematch starts its own. An AI seat is told what was
   * announced to it, as news for its next request (`ai.ts`).
   *
   * A game with a card (`card.ts`) has that in place of the board, the prompts and the sections. `by`: the seat whose
   * move it was.
   */
  effects(
    live: LiveGame,
    before: {state: unknown; phase: string},
    ctx: TableContext,
    opts: {start?: boolean; ended?: boolean; by?: number},
  ): void {
    const {module, ui} = live.def;
    const phaseChanged = before.phase !== live.phase;
    const onCard = this.rt.card.on(live);
    const outro = this.o.outro ?? true;
    // The chats whose result is shown alone (the outro), and what each gets next.
    const held = new Map<number, {end: UiMessage; review: UiMessage[]; record: boolean}>();
    for (const a of ctx.audience) {
      const copy = tableCopy(a.lang);
      const rc = this.rt.rc(ctx, a);
      const track = this.rt.track(live, a, ctx.table.step);
      const after = module.view(live.state, {seat: a.seat});
      const prior = module.view(before.state, {seat: a.seat});
      if (opts.start && ui.roleCard) {
        this.o.outbox.show(this.rt.slot(ctx, a, 'role'), this.roleCard(live, ctx, a), {
          track,
          fresh: true,
        });
      } else if (ui.roleCard && !opts.ended) {
        // What a seat knows can grow (Avalon's Lady of the Lake): its card is edited in place, still protected.
        // Not at the end, where every secret comes out anyway.
        const card = (view: unknown) => JSON.stringify(ui.roleCard!(view, rc));
        if (card(prior) !== card(after)) {
          this.o.outbox.show(this.rt.slot(ctx, a, 'role'), this.roleCard(live, ctx, a), {track});
        }
      }
      if (this.rt.intro.held(live, a)) {
        // Still on its role card (the intro): what was announced waits for the board; the board, the sections and
        // the prompts are drawn from the state when the intro ends.
        const notes = ui
          .announce(prior, after, rc)
          .filter((m) => !(onCard && m.onCard))
          .map((m) => this.withPeek(live, ctx, a, m));
        if (notes.length > 0) this.rt.intro.note(live.game.id, a.chatId, notes);
        continue;
      }
      if (onCard) {
        if (opts.ended) this.rt.card.end(ctx, a);
        else if (opts.start) this.rt.card.begin(live, ctx, a);
      } else {
        this.o.outbox.show(
          this.rt.slot(ctx, a, 'board'),
          this.board(live, ctx, a, {ended: opts.ended}),
          {
            track,
            fresh: opts.start ?? false,
            pin: opts.start ?? false,
          },
        );
      }
      const open = opts.ended || onCard ? [] : module.prompts(live.state, a.seat);
      const closed = onCard ? [] : module.prompts(before.state, a.seat);
      for (const p of closed) {
        if (!phaseChanged && open.some((q) => q.key === p.key)) continue;
        const slot = this.rt.slot(ctx, a, 'prompt', p.key);
        const outcome = ui.retired
          ? ui.retired(p, after, rc)
          : closedPrompt(ui.prompt(p, prior, rc), copy);
        if (outcome === null) this.o.outbox.remove(slot);
        else this.o.outbox.retire(slot, outcome);
      }
      if (!onCard) this.sections(live, ctx, a, {view: after, prior, ended: opts.ended});
      const announced = ui.announce(prior, after, rc);
      const notes = announced
        .filter((m) => !(onCard && m.onCard))
        .map((m) => (opts.ended ? m : this.withPeek(live, ctx, a, m)));
      // S2: the omniscient view only now that the game has an outcome.
      const review =
        opts.ended && module.outcome(live.state)
          ? ui.summary(module.view(live.state, 'omniscient'), rc)
          : [];
      const end = review.length > 0 && outro ? notes.at(-1) : undefined;
      for (const message of end ? notes.slice(0, -1) : notes) this.o.outbox.send(a.chatId, message);
      // After what was announced: the card is the last message, and with a new question the one that buzzes.
      if (onCard && !opts.start && !opts.ended) {
        const called = announced.some((m) => m.onCard);
        if (phaseChanged) this.rt.talk.pass(live, ctx, a);
        this.rt.card.effects(live, before, ctx, a, {by: opts.by, called});
      }
      if (!end && review.length > 0) {
        // No outro: the review at once, its last message with 📜 when the game has a record.
        for (const message of ui.history ? review.slice(0, -1) : review) {
          this.o.outbox.send(a.chatId, message);
        }
        if (ui.history) this.rt.intro.showReview(ctx.table.id, a.chatId, review.at(-1)!);
      }
      if (opts.ended) {
        this.rt.images.dropImage(ctx.table.id, a.chatId);
        this.o.outbox.retireKind(a.chatId, ctx.table.id, 'section');
      }
      if (end) {
        // The outro: the result alone, with ▶️; the review and the post-game card wait for it (after the sections
        // were retired, so the result's slot isn't retired with them).
        held.set(a.chatId, {end, review, record: ui.history !== undefined});
        this.o.outbox.show(
          this.rt.intro.outroSlot(ctx.table.id, a.chatId),
          this.rt.intro.outroMessage(ctx, a, end),
          {
            track,
            fresh: true,
          },
        );
      }
      for (const p of open) {
        const isNew = phaseChanged || !closed.some((q) => q.key === p.key);
        this.o.outbox.show(
          this.rt.slot(ctx, a, 'prompt', p.key),
          this.prompt(live, ctx, a, p, after),
          {
            track,
            fresh: isNew,
          },
        );
      }
    }
    this.rt.ai.effects(live, before, ctx, opts);
    if (held.size > 0) this.rt.intro.startOutro(ctx.table.id, held);
  }

  /** A game is over: its 🏁 questions and 📜 toggles are forgotten. */
  forget(gameId: number): void {
    for (const key of [...this.ending]) if (key.startsWith(`${gameId}:`)) this.ending.delete(key);
    for (const key of [...this.records]) if (key.startsWith(`${gameId}:`)) this.records.delete(key);
  }
}
