import type {UiMessage} from '@boardless/engine';

/**
 * Why a call failed, in the terms the outbox acts on (03 §8). Each transport maps its own errors to these.
 * - `blocked`: the user blocked the bot (403): the seat becomes unreachable, the host is told.
 * - `not_modified`: an edit that changes nothing (400): fine.
 * - `not_found`: the message to edit, delete or pin is gone (400): a fresh one is sent instead.
 * - `rate_limited`: still 429 after auto-retry gave up.
 * - `network`: no answer at all; retried a few times.
 * - `failed`: anything else, usually a bug: logged and dropped.
 */
export type TransportErrorKind =
  'blocked' | 'not_modified' | 'not_found' | 'rate_limited' | 'network' | 'failed';

export class TransportError extends Error {
  constructor(
    readonly kind: TransportErrorKind,
    message: string,
  ) {
    super(message);
    this.name = 'TransportError';
  }
}

/** The kind of a thrown error: a {@link TransportError}'s own, `failed` for anything else. */
export function errorKind(err: unknown): TransportErrorKind {
  return err instanceof TransportError ? err.kind : 'failed';
}

/**
 * Where messages go (03 §8), grammY-free: Telegram in production, the console in dev, memory in tests. The outbox is
 * its only caller. Buttons arrive resolved — `data`, `copyText`, `url` or `disabled`, never a prompt `option`.
 * Every method rejects with a {@link TransportError}.
 */
export interface Transport {
  /** Send a message; resolves to its id (for a message split in parts: the last part's, which has the buttons). */
  send(chatId: number, message: UiMessage): Promise<number>;
  /** Replace a message's text and buttons (no buttons = remove them). */
  edit(chatId: number, messageId: number, message: UiMessage): Promise<void>;
  delete(chatId: number, messageId: number): Promise<void>;
  /** Pin silently (a private chat gets no notification for a pin anyway). */
  pin(chatId: number, messageId: number): Promise<void>;
  unpin(chatId: number, messageId: number): Promise<void>;
}
