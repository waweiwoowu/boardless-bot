import type {UiMessage} from '@boardless/engine';
import {errorText, type Log} from '../log.js';
import type {UiKind, UiMessageRepo, UiMessageRow} from '../store/ui-messages.js';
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
  /** For a fresh message: delete the slot's old one, or keep it (unpinned). Default: keep. */
  previous?: 'delete' | 'keep';
}

/** When a table closes for a chat: what each kind of live message is edited into (null = left as it is). */
export type SweepTexts = Partial<Record<UiKind, UiMessage | null>>;

type Op =
  | {type: 'send'; chatId: number; message: UiMessage}
  | {type: 'edit'; chatId: number; messageId: number; message: UiMessage}
  | {type: 'delete'; chatId: number; messageId: number}
  | {type: 'show'; chatId: number; slot: Slot; message: UiMessage; opts: Required<ShowOptions>}
  | {type: 'retire'; chatId: number; slot: Slot; message: UiMessage | null}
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
    const full: Required<ShowOptions> = {fresh: false, pin: false, previous: 'keep', ...opts};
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
      if (!busy && this.shown.get(slotKey(slot)) === JSON.stringify(message)) return;
    }
    this.enqueue({type: 'show', chatId: slot.chatId, slot, message, opts: full});
  }

  /** Edit a slot's live message into `message` without buttons (or leave its text, with null), unpin it, retire it. */
  retire(slot: Slot, message: UiMessage | null): void {
    this.enqueue({type: 'retire', chatId: slot.chatId, slot, message});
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
    const queue = this.queues.get(op.chatId);
    if (queue) {
      queue.push(op);
    } else {
      this.queues.set(op.chatId, [op]);
      if (!this.running.has(op.chatId)) this.ready.push(op.chatId);
    }
    this.pump();
  }

  private pump(): void {
    if (!this.transport) return;
    while (this.running.size < this.concurrency && this.ready.length > 0) {
      const chatId = this.ready.shift()!;
      const queue = this.queues.get(chatId);
      const op = queue?.shift();
      if (!op) continue;
      if (queue!.length === 0) this.queues.delete(chatId);
      this.running.set(chatId, op);
      void this.run(op).finally(() => {
        this.running.delete(chatId);
        if (this.queues.has(chatId)) this.ready.push(chatId);
        this.pump();
        this.settle();
      });
    }
    this.settle();
  }

  private idle(): boolean {
    return this.running.size === 0 && this.queues.size === 0;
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
    if (kind !== 'blocked') return;
    this.dropped += this.queues.get(op.chatId)?.length ?? 0;
    this.queues.delete(op.chatId);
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
        return;
      case 'edit':
        await this.tolerant((t) => t.edit(op.chatId, op.messageId, op.message));
        return;
      case 'delete':
        await this.tolerant((t) => t.delete(op.chatId, op.messageId));
        return;
      case 'show':
        return this.executeShow(op);
      case 'retire':
        return this.executeRetire(op.slot, op.message);
      case 'remove':
        return this.executeRemove(op.slot);
      case 'sweep':
        return this.executeSweep(op);
    }
  }

  private async executeShow(op: Extract<Op, {type: 'show'}>): Promise<void> {
    const {slot, message, opts} = op;
    const live = this.opts.ui.live(slot.chatId, slot.tableId, slot.kind, slot.key ?? null);
    if (live && !opts.fresh) {
      try {
        await this.call((t) => t.edit(slot.chatId, live.message_id, message));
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
      this.shown.set(slotKey(slot), JSON.stringify(message));
      return;
    }
    await this.sendFresh(op, live);
  }

  private async sendFresh(
    op: Extract<Op, {type: 'show'}>,
    previous: UiMessageRow | undefined,
  ): Promise<void> {
    const {slot, message, opts} = op;
    const id = await this.call((t) => t.send(slot.chatId, message));
    const now = this.now();
    this.opts.ui.record(
      {
        chatId: slot.chatId,
        messageId: id,
        tableId: slot.tableId,
        gameId: opts.track.gameId,
        seat: opts.track.seat,
        kind: slot.kind,
        key: slot.key ?? null,
        step: opts.track.step,
        pinned: false,
      },
      now,
    );
    this.shown.set(slotKey(slot), JSON.stringify(message));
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

  private async executeRetire(slot: Slot, message: UiMessage | null): Promise<void> {
    const live = this.opts.ui.live(slot.chatId, slot.tableId, slot.kind, slot.key ?? null);
    if (!live) return;
    await this.retireRow(live, message);
  }

  private async executeRemove(slot: Slot): Promise<void> {
    const live = this.opts.ui.live(slot.chatId, slot.tableId, slot.kind, slot.key ?? null);
    if (!live) return;
    this.opts.ui.retire(live.chat_id, live.message_id, this.now());
    this.shown.delete(slotKey(slot));
    await this.quietly('delete', slot.chatId, (t) => t.delete(live.chat_id, live.message_id));
    if (live.pinned) this.opts.ui.setPinned(live.chat_id, live.message_id, false, this.now());
  }

  private async executeSweep(op: Extract<Op, {type: 'sweep'}>): Promise<void> {
    for (const row of this.opts.ui.liveOfTable(op.tableId, op.chatId)) {
      if (op.kind !== undefined && row.kind !== op.kind) continue;
      await this.retireRow(row, op.texts[row.kind] ?? null);
    }
    if (!op.unpin) return;
    for (const row of this.opts.ui.pinnedOfTable(op.tableId, op.chatId)) {
      await this.quietly('unpin', op.chatId, (t) => t.unpin(row.chat_id, row.message_id));
      this.opts.ui.setPinned(row.chat_id, row.message_id, false, this.now());
    }
  }

  private async retireRow(row: UiMessageRow, message: UiMessage | null): Promise<void> {
    if (message) {
      await this.tolerant((t) => t.edit(row.chat_id, row.message_id, withoutButtons(message)));
    }
    if (row.pinned) {
      await this.quietly('unpin', row.chat_id, (t) => t.unpin(row.chat_id, row.message_id));
      this.opts.ui.setPinned(row.chat_id, row.message_id, false, this.now());
    }
    this.opts.ui.retire(row.chat_id, row.message_id, this.now());
    this.shown.delete(rowSlotKey(row));
  }
}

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
