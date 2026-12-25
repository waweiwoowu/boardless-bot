import type {UiMessage} from '@boardless/engine';
import {errorText} from '../log.js';
import {tableCopy} from '../tables/copy.js';
import {encodeCallback, withoutButtons} from '../transport/callback.js';
import type {Slot} from '../transport/outbox.js';
import {renderContext, tableContext, type Audience, type TableContext} from './context.js';
import type {LiveGame, RunnerOptions, Runtime} from './live.js';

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

/**
 * A game's first and last screens (the owner's live run, 2026-10-03; the friends' game, 2026-10-04): the intro holds
 * each chat on its role card until ▶️ or {@link INTRO_MS}; the outro shows the result alone, then the review with 📜
 * (Q28), and only the reader's own ▶️ moves the chat on to the post-game card.
 */
export class IntroOutro {
  constructor(private readonly rt: Runtime) {}

  private get o(): RunnerOptions {
    return this.rt.o;
  }

  /** Games whose intro is still running (in memory: a restart lines every chat up anyway). */
  private readonly intros = new Map<number, Intro>();

  /** Tables whose last game's outro is still running (in memory). */
  private readonly outros = new Map<number, Map<number, OutroChat>>();

  /** Each chat's review with 📜, by `tableId:chatId`, until the table moves on (in memory). */
  private readonly reviews = new Map<string, ReviewShown>();

  /** Whether this chat is still on its role card, in the game's intro. */
  held(live: LiveGame, a: Audience): boolean {
    return this.intros.get(live.game.id)?.chats.has(a.chatId) ?? false;
  }

  /**
   * The intro ends for one chat (▶️, the timer, 🔔, `/table`…): its role card loses ▶️, then the board (pinned), the
   * sections, what was announced meanwhile and the prompts arrive, drawn from the state as it is now.
   */
  release(live: LiveGame, chatId: number): void {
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
      this.o.outbox.show(this.rt.slot(ctx, a, 'role'), this.rt.render.roleCard(live, ctx, a), {
        track: this.rt.track(live, a, ctx.table.step),
      });
    }
    if (this.rt.card.on(live)) return this.rt.card.begin(live, ctx, a, notes);
    // The last game's final board stays in the chat, unpinned, as at any start.
    this.rt.render.lineUp(live, ctx, a, {previous: 'keep', notes});
  }

  /** The intro's time is up: every chat still on its role card gets the rest. */
  endIntro(gameId: number): void {
    const live = this.rt.live.get(gameId);
    const intro = this.intros.get(gameId);
    if (!live || !intro) return;
    for (const chatId of [...intro.chats]) this.release(live, chatId);
  }

  /** The game was ended early during its intro: the held cards lose ▶️, no board follows. Returns the chats held. */
  closeIntro(live: LiveGame): Set<number> {
    const intro = this.intros.get(live.game.id);
    if (!intro) return new Set();
    this.o.scheduler.clearTimeout(intro.timer);
    this.intros.delete(live.game.id);
    const ctx = tableContext(this.o.store, live.game.table_id, this.o.defaultLang);
    for (const a of ctx.audience) {
      if (!intro.chats.has(a.chatId) || !live.def.ui.roleCard) continue;
      this.o.outbox.show(this.rt.slot(ctx, a, 'role'), this.rt.render.roleCard(live, ctx, a), {
        track: this.rt.track(live, a, ctx.table.step),
      });
    }
    return intro.chats;
  }

  /** The outro's messages are tracked slots, so their ▶️ can be taken off: the result (`outro`) and the review. */
  outroSlot(tableId: number, chatId: number, key: 'outro' | 'review' = 'outro'): Slot {
    return {chatId, tableId, kind: 'section', key};
  }

  /** The result, with what the button does and when the review comes anyway, and ▶️ (answered by state). */
  outroMessage(ctx: TableContext, a: Audience, end: UiMessage): UiMessage {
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

  startOutro(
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

  private reviewKey(tableId: number, chatId: number): string {
    return `${tableId}:${chatId}`;
  }

  /** No outro: the review's last message goes straight into its slot, with 📜. */
  showReview(tableId: number, chatId: number, last: UiMessage): void {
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
    const copy = tableCopy(this.rt.langOf(chatId));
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

  /** The last game's record (the omniscient view: it is over), as one message's text, for the review's 📜. */
  private lastRecord(tableId: number, chatId: number): string | undefined {
    const last = this.rt.recovery.lastFinished(tableId);
    if (!last?.def.ui.history) return undefined;
    const ctx = tableContext(this.o.store, tableId, this.o.defaultLang);
    const record = last.def.ui
      .history(last.def.module.view(last.state, 'omniscient'), {
        ...renderContext(ctx, this.rt.langOf(chatId)),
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
    if (this.rt.liveAt(tableId)) return false;
    if (!this.o.store.ui.live(chatId, tableId, 'section', 'review')) return false;
    const key = this.reviewKey(tableId, chatId);
    let shown = this.reviews.get(key);
    if (!shown) {
      const last = this.rt.recovery.lastFinished(tableId);
      if (!last?.def.ui.history) return false;
      const ctx = tableContext(this.o.store, tableId, this.o.defaultLang);
      const review = last.def.ui.summary(last.def.module.view(last.state, 'omniscient'), {
        ...renderContext(ctx, this.rt.langOf(chatId)),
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
      this.rt.images.dropImage(tableId, a.chatId);
    }
  }

  /** A new game's intro begins: these chats stay on their role card until ▶️ or `ms`. */
  begin(gameId: number, chats: readonly number[], ms: number): void {
    this.intros.set(gameId, {
      chats: new Set(chats),
      notes: new Map(),
      timer: this.o.scheduler.setTimeout(() => {
        try {
          this.endIntro(gameId);
        } catch (err) {
          this.o.log(`[game] g${gameId} intro failed: ${errorText(err)}`);
        }
      }, ms),
    });
  }

  /** What was announced to a chat still on its role card: it comes after the board, when its intro ends. */
  note(gameId: number, chatId: number, notes: readonly UiMessage[]): void {
    const intro = this.intros.get(gameId)!;
    intro.notes.set(chatId, [...(intro.notes.get(chatId) ?? []), ...notes]);
  }

  /** Every intro's timer stops and every outro is forgotten (shutdown, or a test's simulated restart). */
  stop(): void {
    for (const intro of this.intros.values()) this.o.scheduler.clearTimeout(intro.timer);
    this.intros.clear();
    this.outros.clear();
  }
}
