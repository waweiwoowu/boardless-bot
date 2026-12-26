import type {UiMessage} from '@boardless/engine';
import {errorText, type Log} from '../log.js';
import type {NewUiMessage, UiKind, UiMessageRepo, UiMessageRow} from '../store/ui-messages.js';
import {withoutButtons} from './callback.js';
import {errorKind, type Transport, type TransportErrorKind} from './transport.js';

/** A tracked message: a chat's lobby card, board or role card at a table, or its prompt or section of one key (03 §8). */
export interface Slot {
  chatId: number;
  tableId: number;
  kind: UiKind;
  /** A prompt's or a section's key; omitted for the other kinds. */
  key?: string;
}

/** What a tracked message shows, recorded with it in `ui_messages`. */
export interface Track {
  gameId: number | null;
  /** Whose view it is. */
  seat: number | null;
  /** The step a prompt was issued at. */
  step: number | null;
}

export interface ShowOptions {
  track: Track;
  /** Send a new message (at the bottom of the chat) instead of editing the live one. */
  fresh?: boolean;
  /** Pin it once sent (an edited message keeps the pin it has). */
  pin?: boolean;
  /** For a fresh message: delete the slot's old one, or keep it (unpinned). Default: keep; a card's is always deleted. */
  previous?: 'delete' | 'keep';
  /** For an edit of the card or the talk: it may wait for its turn, one a second in a chat ({@link LIVE_EDIT_MS}). */
  pace?: boolean;
}

/** Edits of a chat's card and talk that nobody there is waiting for start at least this far apart. */
export const LIVE_EDIT_MS = 1000;

/** When a table closes for a chat: what each kind of live message is edited into (null = left as it is). */
export type SweepTexts = Partial<Record<UiKind, UiMessage | null>>;

interface ShowOp {
  type: 'show';
  chatId: number;
  slot: Slot;
  message: UiMessage;
  opts: Required<ShowOptions>;
  /**
   * The card, and an edit of the talk: only what they show in the end counts, so they wait behind everything else in
   * the chat's queue, and newer content replaces what waits.
   */
  latest?: boolean;
  /** A paced edit that has waited its second. */
  due?: boolean;
}

type Op =
  | {type: 'send'; chatId: number; message: UiMessage}
  | {type: 'edit'; chatId: number; messageId: number; message: UiMessage}
  | {type: 'delete'; chatId: number; messageId: number}
  | ShowOp
  | {type: 'retire'; chatId: number; slot: Slot; message: UiMessage | null; buttons: boolean}
  | {type: 'remove'; chatId: number; slot: Slot}
  | {
      type: 'sweep';
      chatId: number;
      tableId: number;
      texts: SweepTexts;
      unpin: boolean;
      /** Only the live messages of this kind (a game's sections when it ends); all of them without it. */
      kind?: UiKind;
    };

export interface OutboxOptions {
  /** The registry of tracked messages (`ui_messages`). */
  ui: UiMessageRepo;
  log: Log;
  /** Global pacing (OUTBOX_MAX_CALLS_PER_SEC): calls start at least 1/n s apart, below Telegram's ~30/s (02 §5). */
  maxCallsPerSec: number;
  /** How many chats may have a call in flight at once. Default 8. */
  concurrency?: number;
  /** Tries after a network error before an op is dropped, waiting 1, 2, 4, 8 s. Default 4. */
  networkRetries?: number;
  /** A chat answered 403: its user blocked the bot. Its queued messages are dropped. */
  onBlocked?: (chatId: number) => void;
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
}

export interface OutboxStats {
  /** Ops waiting, and ops in flight. */
  queued: number;
  inFlight: number;
  /** Bot API calls made, ops that failed, and ops dropped unsent (a chat that blocked the bot). */
  calls: number;
  failed: number;
  dropped: number;
}

const slotKey = (s: {chatId: number; tableId: number; kind: UiKind; key?: string | null}): string =>
  `${s.chatId}:${s.tableId}:${s.kind}:${s.key ?? ''}`;

/** What a message shows: how it was sent (silent, protected) makes no difference to an edit. */
const face = (m: UiMessage): string => JSON.stringify([m.text, m.spoilers ?? [], m.buttons ?? []]);

const rowSlotKey = (row: UiMessageRow): string =>
  slotKey({chatId: row.chat_id, tableId: row.table_id, kind: row.kind, key: row.prompt_key});

const realSleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * The only way a message leaves the bot (03 §4, §8): **commit, then send**. Callers enqueue synchronously — from
 * inside a dispatch — and return at once; the outbox talks to the transport afterwards, asynchronously:
 * - one FIFO per chat, so a chat's messages arrive in the order they were meant;
 * - calls paced globally under the Bot API's limits, a few chats in flight at once;
 * - a tracked message (lobby card, board, prompt) is edited in place, and an edit still waiting in the queue is
 *   **coalesced**: the newer content replaces it, so a burst of board updates costs one call;
 * - **the card stays the chat's last message** (20261225's 03 §1): whatever else is sent under it, the card is deleted
 *   and sent again below, silently. No caller has to think of it;
 * - errors handled by kind: 403 drops the chat's queue and reports it, an edit of a vanished message sends a fresh
 *   one, "not modified" is fine, a network error is retried, anything else is logged and dropped.
 * Which message is a slot's live one is kept in `ui_messages`, so edits, retirements and pins survive a restart.
 */
export class Outbox {
  private transport: Transport | undefined;
  private readonly queues = new Map<number, Op[]>();
  /** Chats with queued ops and nothing in flight, in the order they became ready. */
  private readonly ready: number[] = [];
  /** The op in flight, per chat. */
  private readonly running = new Map<number, Op>();
  /** Chats where only paced edits wait: each has a wake-up coming, which counts while it is the one here. */
  private readonly waking = new Map<number, symbol>();
  /** Each chat's live card, as it was sent or edited last. */
  private readonly cards = new Map<number, ShowOp>();
  /** Chats where something landed under the card. */
  private readonly buried = new Set<number>();
  /** When a chat's next paced edit may start. */
  private readonly nextEditAt = new Map<number, number>();
  /** What each slot shows, as last sent successfully: an unchanged edit is skipped. */
  private readonly shown = new Map<string, string>();
  private readonly idleWaiters: Array<() => void> = [];
  private nextCallAt = 0;
  private calls = 0;
  private failed = 0;
  private dropped = 0;
  private readonly interval: number;
  private readonly concurrency: number;
  private readonly networkRetries: number;
  private readonly now: () => number;
  private readonly sleep: (ms: number) => Promise<void>;

  constructor(private readonly opts: OutboxOptions) {
    this.interval = 1000 / Math.max(1, opts.maxCallsPerSec);
    this.concurrency = opts.concurrency ?? 8;
    this.networkRetries = opts.networkRetries ?? 4;
    this.now = opts.now ?? Date.now;
    this.sleep = opts.sleep ?? realSleep;
  }

  /** Start delivering through `transport` (until then, ops wait in their queues). */
  attach(transport: Transport): void {
    this.transport = transport;
    this.pump();
  }

  /** A new message nobody edits later: an answer, an announcement, a notice. */
  send(chatId: number, message: UiMessage): void {
    this.enqueue({type: 'send', chatId, message});
  }

  /** Edit one known message (not a tracked slot), e.g. a confirmation the user just answered. */
  edit(chatId: number, messageId: number, message: UiMessage): void {
    this.enqueue({type: 'edit', chatId, messageId, message});
  }

  /** Delete one known message (not a tracked slot): Telegram's "pinned a message" notice after the bot pins. */
  delete(chatId: number, messageId: number): void {
    this.enqueue({type: 'delete', chatId, messageId});
  }

  /** Make a slot show `message`: edit its live message in place, or send a fresh one (`fresh`, or none yet). */
  show(slot: Slot, message: UiMessage, opts: ShowOptions): void {
    const full: Required<ShowOptions> = {
      fresh: false,
      pin: false,
      previous: 'keep',
      pace: false,
      ...opts,
    };
    if (slot.kind === 'card' || slot.kind === 'talk') return this.showLatest(slot, message, full);
    if (!full.fresh) {
      const pending = this.lastPending(slot);
      if (pending?.type === 'show') {
        pending.message = message;
        pending.opts.track = full.track;
        return;
      }
      // Already showing exactly this, and nothing queued or in flight is about to change it.
      const running = this.running.get(slot.chatId);
      const busy = pending !== undefined || (running !== undefined && touches(running, slot));
      if (!busy && this.shown.get(slotKey(slot)) === face(message)) return;
    }
    this.enqueue({type: 'show', chatId: slot.chatId, slot, message, opts: full});
  }

  /** The card or the talk: what waits is replaced, whatever was asked for in between. */
  private showLatest(slot: Slot, message: UiMessage, opts: Required<ShowOptions>): void {
    const {chatId} = slot;
    const pending = this.lastPending(slot);
    const another = slot.kind === 'talk' && opts.fresh;
    if (pending?.type === 'show' && !another) {
      // A question that was to buzz still does, whatever the card says by the time it goes out.
      const buzz = pending.opts.fresh && !pending.message.silent;
      const {silent, ...rest} = message;
      pending.message = silent && !buzz ? message : rest;
      pending.opts = {
        ...pending.opts,
        track: opts.track,
        fresh: pending.opts.fresh || opts.fresh,
        pace: pending.opts.pace && opts.pace,
      };
      if (!pending.opts.pace) this.wake(chatId);
      return;
    }
    // Another message of talk: what the one before still had to say goes first.
    if (another) this.settleLatest({type: 'retire', chatId, slot, message: null, buttons: false});
    if (!opts.fresh) {
      const running = this.running.get(chatId);
      const busy = pending !== undefined || (running !== undefined && touches(running, slot));
      if (!busy && this.shown.get(slotKey(slot)) === face(message)) return;
    }
    this.enqueue({type: 'show', chatId, slot, message, opts, latest: !another});
  }

  /**
   * An op is about to end these slots: a card still waiting is moot — unless it stays in the chat, retired — and a
   * talk's last lines go before it.
   */
  private settleLatest(op: Op): void {
    const queue = this.queues.get(op.chatId);
    if (!queue) return;
    for (const waiting of [...queue]) {
      if (waiting.type !== 'show' || !waiting.latest || !touches(op, waiting.slot)) continue;
      const moot = waiting.slot.kind === 'card' && op.type !== 'retire';
      if (moot) queue.splice(queue.indexOf(waiting), 1);
      else waiting.latest = false;
    }
  }

  /**
   * Edit a slot's live message into `message` (or leave it as it is, with null), unpin it, retire it. Its buttons go,
   * unless they are asked for: those of a message that stays useful in the chat's history (a result's 📜).
   */
  retire(slot: Slot, message: UiMessage | null, opts: {buttons?: boolean} = {}): void {
    const {buttons = false} = opts;
    this.enqueue({type: 'retire', chatId: slot.chatId, slot, message, buttons});
  }

  /** Delete a slot's live message and retire it (a closed prompt whose outcome the game's sections show). */
  remove(slot: Slot): void {
    this.enqueue({type: 'remove', chatId: slot.chatId, slot});
  }

  /** Retire every live message of a table in one chat (the table closed, or this seat left it), unpinning them. */
  sweep(chatId: number, tableId: number, texts: SweepTexts): void {
    this.enqueue({type: 'sweep', chatId, tableId, texts, unpin: true});
  }

  /**
   * Retire a chat's live messages of one kind at a table, leaving them as they are: a game's sections when it ends,
   * so the next game's start new ones at the bottom instead of editing these.
   */
  retireKind(chatId: number, tableId: number, kind: UiKind): void {
    this.enqueue({type: 'sweep', chatId, tableId, texts: {}, unpin: false, kind});
  }

  /** Resolves once every queue is empty and nothing is in flight. */
  drain(): Promise<void> {
    if (this.idle()) return Promise.resolve();
    return new Promise((resolve) => this.idleWaiters.push(resolve));
  }

  stats(): OutboxStats {
    let queued = 0;
    for (const q of this.queues.values()) queued += q.length;
    return {
      queued,
      inFlight: this.running.size,
      calls: this.calls,
      failed: this.failed,
      dropped: this.dropped,
    };
  }

  /** The last queued op that touches `slot` (none has started yet). */
  private lastPending(slot: Slot): Op | undefined {
    const queue = this.queues.get(slot.chatId);
    if (!queue) return undefined;
    for (let i = queue.length - 1; i >= 0; i--) {
      if (touches(queue[i]!, slot)) return queue[i];
    }
    return undefined;
  }

  private enqueue(op: Op): void {
    if (op.type === 'retire' || op.type === 'remove' || op.type === 'sweep') this.settleLatest(op);
    const queue = this.queues.get(op.chatId);
    if (queue) {
      queue.push(op);
      this.wake(op.chatId);
    } else {
      this.queues.set(op.chatId, [op]);
      if (!this.running.has(op.chatId)) this.ready.push(op.chatId);
    }
    this.pump();
  }

  /** A chat that waits for a paced edit has something else to look at now. */
  private wake(chatId: number): void {
    if (!this.waking.delete(chatId)) return;
    this.ready.push(chatId);
    this.pump();
  }

  /** What a chat's next call is for: its queue in order, then the card, then the talk. Undefined: nothing yet. */
  private take(chatId: number): Op | undefined {
    const queue = this.queues.get(chatId) ?? [];
    const latest = queue.filter((op): op is ShowOp => op.type === 'show' && Boolean(op.latest));
    const card = latest.find((op) => op.slot.kind === 'card');
    const under = this.buried.has(chatId) ? this.cards.get(chatId) : undefined;
    const op =
      queue.find((x) => x.type !== 'show' || !x.latest) ??
      (card && (under || !card.opts.pace) ? card : undefined) ??
      // Something landed under the card: the same card again, below it.
      (under && !card ? under : undefined) ??
      latest.find((x) => !x.opts.pace || x.due || this.now() >= (this.nextEditAt.get(chatId) ?? 0));
    if (op) {
      const at = queue.indexOf(op);
      if (at >= 0) queue.splice(at, 1);
      if (queue.length === 0) this.queues.delete(chatId);
      return op;
    }
    if (latest.length === 0) {
      this.queues.delete(chatId);
      return undefined;
    }
    const token = Symbol('wake');
    this.waking.set(chatId, token);
    void this.sleep(this.nextEditAt.get(chatId)! - this.now()).then(() => {
      if (this.waking.get(chatId) !== token) return;
      latest[0]!.due = true;
      this.wake(chatId);
    });
    return undefined;
  }

  private pump(): void {
    if (!this.transport) return;
    while (this.running.size < this.concurrency && this.ready.length > 0) {
      const chatId = this.ready.shift()!;
      if (this.running.has(chatId)) continue; // it is ready again once that call is over
      const op = this.take(chatId);
      if (!op) continue;
      this.running.set(chatId, op);
      void this.run(op).finally(() => {
        this.running.delete(chatId);
        if (this.queues.has(chatId) || this.buried.has(chatId)) this.ready.push(chatId);
        this.pump();
        this.settle();
      });
    }
    this.settle();
  }

  private idle(): boolean {
    return this.running.size === 0 && this.queues.size === 0 && this.ready.length === 0;
  }

  private settle(): void {
    if (!this.idle()) return;
    for (const resolve of this.idleWaiters.splice(0)) resolve();
  }

  /** One op, with retries for network errors. Never rejects. */
  private async run(op: Op): Promise<void> {
    for (let attempt = 0; ; attempt++) {
      try {
        await this.execute(op);
        return;
      } catch (err) {
        const kind = errorKind(err);
        if (kind === 'network' && attempt < this.networkRetries) {
          await this.sleep(1000 * 2 ** attempt);
          continue;
        }
        this.fail(op, kind, err);
        return;
      }
    }
  }

  private fail(op: Op, kind: TransportErrorKind, err: unknown): void {
    this.failed += 1;
    this.opts.log(`[outbox] ${op.chatId} ${describe(op)} failed (${kind}): ${errorText(err)}`);
    // What should have gone is still there, under the card.
    if (op.type === 'delete') this.bury(op.chatId);
    // A card that can't be sent again now waits for its next change, instead of trying on and on.
    if (op.type === 'show' && op.slot.kind === 'card') this.buried.delete(op.chatId);
    if (kind !== 'blocked') return;
    this.dropped += this.queues.get(op.chatId)?.length ?? 0;
    this.queues.delete(op.chatId);
    this.dropCard(op.chatId);
    this.waking.delete(op.chatId);
    const at = this.ready.indexOf(op.chatId);
    if (at >= 0) this.ready.splice(at, 1);
    this.opts.onBlocked?.(op.chatId);
  }

  /** One paced Bot API call. */
  private async call<T>(fn: (t: Transport) => Promise<T>): Promise<T> {
    const now = this.now();
    const at = Math.max(now, this.nextCallAt);
    this.nextCallAt = at + this.interval;
    if (at > now) await this.sleep(at - now);
    this.calls += 1;
    return fn(this.transport!);
  }

  /** A call whose failure must not repeat the op (it already sent something): only a 403 still counts. */
  private async quietly(
    what: string,
    chatId: number,
    fn: (t: Transport) => Promise<void>,
  ): Promise<void> {
    try {
      await this.call(fn);
    } catch (err) {
      const kind = errorKind(err);
      if (kind === 'blocked') throw err;
      if (kind !== 'not_found' && kind !== 'not_modified') {
        this.opts.log(`[outbox] ${chatId} ${what} failed (${kind}): ${errorText(err)}`);
      }
    }
  }

  /** A call where "not modified" and "not found" are both fine. */
  private async tolerant(fn: (t: Transport) => Promise<void>): Promise<void> {
    try {
      await this.call(fn);
    } catch (err) {
      const kind = errorKind(err);
      if (kind !== 'not_found' && kind !== 'not_modified') throw err;
    }
  }

  private async execute(op: Op): Promise<void> {
    switch (op.type) {
      case 'send':
        await this.call((t) => t.send(op.chatId, op.message));
        this.bury(op.chatId);
        return;
      case 'edit':
        await this.tolerant((t) => t.edit(op.chatId, op.messageId, op.message));
        return;
      case 'delete':
        await this.tolerant((t) => t.delete(op.chatId, op.messageId));
        return;
      case 'show':
        return op.slot.kind === 'card' ? this.executeCard(op) : this.executeShow(op);
      case 'retire':
        return this.executeRetire(op.slot, op.message, op.buttons);
      case 'remove':
        return this.executeRemove(op.slot);
      case 'sweep':
        return this.executeSweep(op);
    }
  }

  /** Something was sent in this chat: with a card there, it is under it. */
  private bury(chatId: number): void {
    if (this.cards.has(chatId)) this.buried.add(chatId);
  }

  private dropCard(chatId: number): void {
    this.cards.delete(chatId);
    this.buried.delete(chatId);
  }

  /** The chat's card or talk is being called for: its next paced edit counts from here. */
  private paced(chatId: number): void {
    this.nextEditAt.set(chatId, this.now() + LIVE_EDIT_MS);
  }

  /**
   * The card (20261225's 03 §3): edited where it is, or — a new question, or something landed under it — the old one
   * deleted **and then** a new one sent at the bottom, the calmer order on a phone (its phone check). A card that is
   * sent again without a question makes no sound.
   */
  private async executeCard(op: ShowOp): Promise<void> {
    const {slot, message, opts} = op;
    const {chatId} = slot;
    const live = this.opts.ui.live(chatId, slot.tableId, slot.kind, null);
    if (live && !opts.fresh && !this.buried.has(chatId)) {
      try {
        await this.call((t) => {
          this.paced(chatId);
          return t.edit(chatId, live.message_id, message);
        });
        this.opts.ui.update(chatId, live.message_id, opts.track, this.now());
        this.shown.set(slotKey(slot), face(message));
        this.cards.set(chatId, op);
        return;
      } catch (err) {
        const kind = errorKind(err);
        if (kind === 'not_modified') {
          this.cards.set(chatId, op);
          return;
        }
        if (kind !== 'not_found') throw err;
        this.opts.ui.retire(chatId, live.message_id, this.now());
      }
    } else if (live) {
      await this.deleteCard(live, message);
    }
    // From here on there is no card: a retry of this op, or a bot that stopped here, only has to send it.
    this.dropCard(chatId);
    this.shown.delete(slotKey(slot));
    const id = await this.call((t) => {
      this.paced(chatId);
      return t.send(chatId, opts.fresh ? message : {...message, silent: true});
    });
    this.opts.ui.record(newRow(slot, id, opts.track), this.now());
    this.shown.set(slotKey(slot), face(message));
    // Sent again later, it is this card without a sound.
    this.cards.set(chatId, {...op, latest: true, opts: {...opts, fresh: false}});
  }

  /** The old card goes; one that Telegram won't delete any more (after 48 hours) loses its buttons. */
  private async deleteCard(row: UiMessageRow, message: UiMessage): Promise<void> {
    try {
      await this.call((t) => t.delete(row.chat_id, row.message_id));
    } catch (err) {
      const kind = errorKind(err);
      if (kind === 'failed') {
        const last = this.cards.get(row.chat_id)?.message ?? message;
        await this.quietly('edit', row.chat_id, (t) =>
          t.edit(row.chat_id, row.message_id, withoutButtons(last)),
        );
      } else if (kind !== 'not_found') {
        throw err;
      }
    }
    this.opts.ui.retire(row.chat_id, row.message_id, this.now());
  }

  private async executeShow(op: ShowOp): Promise<void> {
    const {slot, message, opts} = op;
    const live = this.opts.ui.live(slot.chatId, slot.tableId, slot.kind, slot.key ?? null);
    if (live && !opts.fresh) {
      try {
        await this.call((t) => {
          if (slot.kind === 'talk') this.paced(slot.chatId);
          return t.edit(slot.chatId, live.message_id, message);
        });
      } catch (err) {
        const kind = errorKind(err);
        if (kind === 'not_found') {
          // The message is gone (deleted by the user, or too old): a fresh one takes its place.
          this.opts.ui.retire(live.chat_id, live.message_id, this.now());
          return this.sendFresh(op, undefined);
        }
        if (kind !== 'not_modified') throw err;
      }
      this.opts.ui.update(live.chat_id, live.message_id, opts.track, this.now());
      this.shown.set(slotKey(slot), face(message));
      return;
    }
    await this.sendFresh(op, live);
  }

  private async sendFresh(op: ShowOp, previous: UiMessageRow | undefined): Promise<void> {
    const {slot, message, opts} = op;
    const id = await this.call((t) => t.send(slot.chatId, message));
    this.bury(slot.chatId);
    const now = this.now();
    this.opts.ui.record(newRow(slot, id, opts.track), now);
    this.shown.set(slotKey(slot), face(message));
    if (previous) {
      this.opts.ui.retire(previous.chat_id, previous.message_id, now);
      if (opts.previous === 'delete') {
        await this.quietly('delete', slot.chatId, (t) =>
          t.delete(previous.chat_id, previous.message_id),
        );
        this.opts.ui.setPinned(previous.chat_id, previous.message_id, false, this.now());
      } else if (previous.pinned) {
        await this.quietly('unpin', slot.chatId, (t) =>
          t.unpin(previous.chat_id, previous.message_id),
        );
        this.opts.ui.setPinned(previous.chat_id, previous.message_id, false, this.now());
      }
    }
    if (opts.pin) {
      await this.quietly('pin', slot.chatId, (t) => t.pin(slot.chatId, id));
      this.opts.ui.setPinned(slot.chatId, id, true, this.now());
    }
  }

  private async executeRetire(
    slot: Slot,
    message: UiMessage | null,
    buttons: boolean,
  ): Promise<void> {
    const live = this.opts.ui.live(slot.chatId, slot.tableId, slot.kind, slot.key ?? null);
    if (!live) return;
    // A retired card stays where it is, whatever comes under it.
    if (slot.kind === 'card') this.dropCard(slot.chatId);
    await this.retireRow(live, message && !buttons ? withoutButtons(message) : message);
  }

  private async executeRemove(slot: Slot): Promise<void> {
    const live = this.opts.ui.live(slot.chatId, slot.tableId, slot.kind, slot.key ?? null);
    if (!live) return;
    this.opts.ui.retire(live.chat_id, live.message_id, this.now());
    this.shown.delete(slotKey(slot));
    if (slot.kind === 'card') this.dropCard(slot.chatId);
    await this.quietly('delete', slot.chatId, (t) => t.delete(live.chat_id, live.message_id));
    if (live.pinned) this.opts.ui.setPinned(live.chat_id, live.message_id, false, this.now());
  }

  private async executeSweep(op: Extract<Op, {type: 'sweep'}>): Promise<void> {
    for (const row of this.opts.ui.liveOfTable(op.tableId, op.chatId)) {
      if (op.kind !== undefined && row.kind !== op.kind) continue;
      // A card without its game says nothing: it goes, whatever ends.
      if (row.kind === 'card') {
        await this.executeRemove({chatId: row.chat_id, tableId: row.table_id, kind: 'card'});
        continue;
      }
      const text = op.texts[row.kind];
      await this.retireRow(row, text ? withoutButtons(text) : null);
    }
    if (!op.unpin) return;
    for (const row of this.opts.ui.pinnedOfTable(op.tableId, op.chatId)) {
      await this.quietly('unpin', op.chatId, (t) => t.unpin(row.chat_id, row.message_id));
      this.opts.ui.setPinned(row.chat_id, row.message_id, false, this.now());
    }
  }

  private async retireRow(row: UiMessageRow, message: UiMessage | null): Promise<void> {
    if (message) {
      await this.tolerant((t) => t.edit(row.chat_id, row.message_id, message));
    }
    if (row.pinned) {
      await this.quietly('unpin', row.chat_id, (t) => t.unpin(row.chat_id, row.message_id));
      this.opts.ui.setPinned(row.chat_id, row.message_id, false, this.now());
    }
    this.opts.ui.retire(row.chat_id, row.message_id, this.now());
    this.shown.delete(rowSlotKey(row));
  }
}

/** A message just sent into a slot, as `ui_messages` records it. */
const newRow = (slot: Slot, messageId: number, track: Track): NewUiMessage => ({
  chatId: slot.chatId,
  messageId,
  tableId: slot.tableId,
  gameId: track.gameId,
  seat: track.seat,
  kind: slot.kind,
  key: slot.key ?? null,
  step: track.step,
  pinned: false,
});

/** Whether an op changes what `slot` shows. */
function touches(op: Op, slot: Slot): boolean {
  if (op.type === 'show' || op.type === 'retire' || op.type === 'remove') {
    return slotKey(op.slot) === slotKey(slot);
  }
  if (op.type === 'sweep') {
    return (
      op.chatId === slot.chatId &&
      op.tableId === slot.tableId &&
      (op.kind === undefined || op.kind === slot.kind)
    );
  }
  return false;
}

/**
 * What a failure line says the op was. A **prompt's** key stays out (the log-masking audit, P7.6): some prompts go to
 * one role only — Avalon's `assassin`, a night prompt online — so "chat 123 show prompt:assassin failed" would name
 * the Assassin's chat. A section's key is the same in every chat.
 */
function describe(op: Op): string {
  switch (op.type) {
    case 'send':
    case 'edit':
    case 'delete':
      return op.type;
    case 'show':
    case 'retire':
    case 'remove':
      return `${op.type} ${op.slot.kind}${op.slot.key && op.slot.kind !== 'prompt' ? `:${op.slot.key}` : ''}`;
    case 'sweep':
      return `sweep table ${op.tableId}${op.kind ? ` (${op.kind})` : ''}`;
  }
}
