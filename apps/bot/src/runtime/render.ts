import {isOpen, type UiButton, type UiMessage} from '@boardless/engine';
import {tableCopy} from '../tables/copy.js';
import {encodeCallback, withoutButtons} from '../transport/callback.js';
import {tableContext, type Audience, type TableContext} from './context.js';
import {INTRO_MS} from './intro-outro.js';
import type {LiveGame, RunnerOptions, Runtime} from './live.js';

/**
 * What a dispatch does to every chat of a game (03 §4), per seat, from its views before and after: the role card with 👁
 * and 🖼, what is announced, then the card (`card.ts`) — and every chat brought in line with the state again. Only ever
 * from views (S1).
 */
export class Render {
  constructor(private readonly rt: Runtime) {}

  private get o(): RunnerOptions {
    return this.rt.o;
  }

  /**
   * Bring one chat (or every chat) of a table's game in line with the state: the role card if it shows another
   * game or seat, and the card — used at boot, when a player is back after being unreachable, when the owner takes
   * another seat (`/dev as`), and after `/lang`.
   */
  resync(tableId: number, opts: {chatId?: number; recovered?: boolean} = {}): void {
    const live = this.rt.liveAt(tableId);
    if (!live) return;
    const {store} = this.o;
    const ctx = tableContext(store, tableId, this.o.defaultLang);
    for (const a of ctx.audience) {
      if (opts.chatId !== undefined && a.chatId !== opts.chatId) continue;
      // A chat still on its role card: lining it up is what the intro's end does.
      if (this.rt.intro.held(live, a)) {
        this.rt.intro.release(live, a.chatId);
        continue;
      }
      // A role picture a restart left behind (its timer is gone): deleted now.
      this.rt.images.dropImage(tableId, a.chatId);
      const role = store.ui.live(a.chatId, tableId, 'role');
      if (live.def.ui.roleCard) {
        // Another game's or seat's card is replaced; this one is edited (a language, or ▶️ left by a restart).
        const same = role && role.game_id === live.game.id && role.seat_no === a.seat;
        this.o.outbox.show(this.rt.slot(ctx, a, 'role'), this.roleCard(live, ctx, a), {
          track: this.rt.track(live, a, ctx.table.step),
          fresh: !same,
        });
      }
      this.rt.card.catchUp(live, ctx, a, opts.recovered ?? false);
    }
  }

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

  /** The role card: spoilered and protected by the game's UI, plus the 👁 button when it can show a popup (S5). */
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
    // During the intro: what the button does, and when the game comes anyway (appended: the spoilers' offsets stay).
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

  /**
   * The cards of these seats again, at the bottom of their chats: new messages, so they buzz — the host's 🔔 and a
   * deadline's halfway reminder. Everyone's comes again where one phone alone would tell whom the game waits for, but
   * for a seat out of the game. Returns how many of the seats' chats got one.
   */
  sendAgain(live: LiveGame, seats: readonly number[]): number {
    const ctx = tableContext(this.o.store, live.game.table_id, this.o.defaultLang);
    let reminded = 0;
    const alike = seats.length > 0 && this.rt.card.alike(live, ctx);
    for (const a of ctx.audience) {
      const held = this.rt.intro.held(live, a);
      if (!seats.includes(a.seat)) {
        if (alike && !held && this.rt.card.rings(live, ctx, a)) {
          this.rt.card.again(live, ctx, a, true);
        }
        continue;
      }
      const open = live.def.module.prompts(live.state, a.seat).some((p) => isOpen(p));
      // Still on its role card: the intro ends for it, and its card arrives as a new message anyway.
      if (held) this.rt.intro.release(live, a.chatId);
      else if (open) this.rt.card.again(live, ctx, a, true);
      if (open) reminded += 1;
    }
    return reminded;
  }

  /**
   * The effects of one dispatch (or a start), per seat, from its views before and after (03 §4): what happened
   * (announcements, then the review at the end), then the card. An AI seat is told what was announced to it, as news
   * for its next request (`ai.ts`). `by`: the seat whose move it was.
   */
  effects(
    live: LiveGame,
    before: {state: unknown; phase: string},
    ctx: TableContext,
    opts: {start?: boolean; ended?: boolean; by?: number},
  ): void {
    const {module, ui} = live.def;
    const phaseChanged = before.phase !== live.phase;
    const outro = this.o.outro ?? true;
    // The chats whose result is shown alone (the outro), and what each gets next.
    const held = new Map<number, {end: UiMessage; review: UiMessage[]; record: boolean}>();
    for (const a of ctx.audience) {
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
      const announced = ui.announce(prior, after, rc);
      // What the card says too isn't sent beside it.
      const notes = announced.filter((m) => !m.onCard);
      if (this.rt.intro.held(live, a)) {
        // Still on its role card (the intro): what was announced waits for the card, drawn when the intro ends.
        if (notes.length > 0) this.rt.intro.note(live.game.id, a.chatId, notes);
        continue;
      }
      if (opts.ended) this.rt.card.end(ctx, a);
      else if (opts.start) this.rt.card.begin(live, ctx, a);
      // S2: the omniscient view only now that the game has an outcome.
      const review =
        opts.ended && module.outcome(live.state)
          ? ui.summary(module.view(live.state, 'omniscient'), rc)
          : [];
      const end = review.length > 0 && outro ? notes.at(-1) : undefined;
      for (const message of end ? notes.slice(0, -1) : notes) this.o.outbox.send(a.chatId, message);
      // After what was announced: the card is the last message, and with a new question the one that buzzes.
      if (!opts.start && !opts.ended) {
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
      if (opts.ended) this.rt.images.dropImage(ctx.table.id, a.chatId);
      if (end) {
        // The outro: the result alone, with ▶️; the review and the post-game card wait for it.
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
    }
    this.rt.ai.effects(live, before, ctx, opts);
    if (held.size > 0) this.rt.intro.startOutro(ctx.table.id, held);
  }
}
