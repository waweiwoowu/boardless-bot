import {isOpen, type GameEvent} from '@boardless/engine';
import {tableContext, type TableContext} from './context.js';
import type {LiveGame, RunnerOptions, Runtime} from './live.js';

/**
 * What a dispatch does to every chat of a game (03 §4), per seat, from its views before and after: what is announced, then
 * the card (`card.ts`) — and every chat brought in line with the state again. Only ever from views (S1).
 */
export class Render {
  constructor(private readonly rt: Runtime) {}

  private get o(): RunnerOptions {
    return this.rt.o;
  }

  /**
   * Bring one chat (or every chat) of a table's game in line with the state: its card — used at boot, when a player is
   * back after being unreachable, when the owner takes another seat (`/dev as`), and after `/lang`.
   */
  resync(tableId: number, opts: {chatId?: number; recovered?: boolean} = {}): void {
    const live = this.rt.liveAt(tableId);
    if (!live) return;
    const ctx = tableContext(this.o.store, tableId, this.o.defaultLang);
    for (const a of ctx.audience) {
      if (opts.chatId !== undefined && a.chatId !== opts.chatId) continue;
      // A role picture a restart left behind (its timer is gone): deleted now.
      this.rt.images.dropImage(tableId, a.chatId);
      this.rt.card.catchUp(live, ctx, a, opts.recovered ?? false);
    }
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
      if (!seats.includes(a.seat)) {
        if (alike && this.rt.card.rings(live, ctx, a)) this.rt.card.again(live, ctx, a, true);
        continue;
      }
      const open = live.def.module.prompts(live.state, a.seat).some((p) => isOpen(p));
      if (!open) continue;
      this.rt.card.again(live, ctx, a, true);
      reminded += 1;
    }
    return reminded;
  }

  /**
   * The effects of one dispatch (or a start), per seat, from its views before and after (03 §4): what happened
   * (announcements), then the card. An AI seat is told what was announced to it, as news
   * for its next request (`ai.ts`). `by`: the seat whose move it was; `events`: what it came to.
   */
  effects(
    live: LiveGame,
    before: {state: unknown; phase: string},
    ctx: TableContext,
    opts: {start?: boolean; ended?: boolean; by?: number; events?: readonly GameEvent[]},
  ): void {
    const {module, ui} = live.def;
    const phaseChanged = before.phase !== live.phase;
    if (phaseChanged || opts.start) this.rt.talk.begin(live);
    for (const a of ctx.audience) {
      const rc = this.rt.rc(ctx, a);
      const after = module.view(live.state, {seat: a.seat});
      const prior = module.view(before.state, {seat: a.seat});
      const announced = ui.announce(prior, after, rc);
      // What the card says too isn't sent beside it.
      for (const message of announced) if (!message.onCard) this.o.outbox.send(a.chatId, message);
      if (phaseChanged && !opts.start) this.rt.talk.pass(live.game, ctx, a);
      // After what was announced: the card is the last message, and with a new question the one that buzzes. At the end the
      // table service turns it into the result (`onGameEnded`).
      if (opts.start) this.rt.card.begin(live, ctx, a);
      else if (opts.ended) this.rt.images.dropImage(ctx.table.id, a.chatId);
      else {
        const called = announced.some((m) => m.onCard);
        this.rt.card.effects(live, before, ctx, a, {by: opts.by, called});
      }
    }
    // After the cards: a chat gets one unasked edit a second, and who speaks now comes before who said nothing.
    if (opts.events) this.rt.talk.silent(live, before, opts.events, ctx);
    this.rt.ai.effects(live, before, ctx, opts);
  }
}
