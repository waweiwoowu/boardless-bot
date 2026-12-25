import type {UiMessage} from '@boardless/engine';
import {TransportError, type Transport, type TransportErrorKind} from './transport.js';

/** One message as the memory transport holds it. */
export interface MemoryMessage {
  id: number;
  chatId: number;
  message: UiMessage;
  pinned: boolean;
  deleted: boolean;
  /** How many times it was edited. */
  edits: number;
  /** What a person typed, not the bot. */
  typed?: true;
}

export type MemoryMethod = 'send' | 'edit' | 'delete' | 'pin' | 'unpin';

export interface MemoryCall {
  method: MemoryMethod;
  chatId: number;
  messageId: number;
  /** For send and edit. */
  message?: UiMessage;
}

/** What Telegram compares for "message is not modified": the text, its entities and the buttons. */
const visible = (m: UiMessage): string =>
  JSON.stringify({text: m.text, spoilers: m.spoilers ?? [], buttons: m.buttons ?? []});

/**
 * A transport that keeps every chat in memory, for the tests (03 §8). It behaves like Telegram where
 * the outbox cares: an edit that changes nothing is `not_modified`, a message that was deleted or never existed is
 * `not_found`, and `fail` can make any call fail the way Telegram would (a 403 from a user who blocked the bot…).
 */
export class MemoryTransport implements Transport {
  readonly calls: MemoryCall[] = [];
  private readonly chats = new Map<number, MemoryMessage[]>();
  private lastId = 0;
  /** What people type is numbered apart, so a line typed doesn't change the numbers of the bot's own messages. */
  private lastTyped = 1_000_000;
  /** Return an error kind to make a call fail; undefined lets it through. */
  fail:
    ((call: {method: MemoryMethod; chatId: number}) => TransportErrorKind | undefined) | undefined;
  /** Called after every successful call: the golden transcripts print the chats from it. */
  onCall: ((call: MemoryCall, message: MemoryMessage) => void) | undefined;

  send(chatId: number, message: UiMessage): Promise<number> {
    return this.attempt('send', chatId, () => {
      const msg: MemoryMessage = {
        id: ++this.lastId,
        chatId,
        message,
        pinned: false,
        deleted: false,
        edits: 0,
      };
      this.chat(chatId).push(msg);
      return {msg, result: msg.id};
    });
  }

  edit(chatId: number, messageId: number, message: UiMessage): Promise<void> {
    return this.attempt('edit', chatId, () => {
      const msg = this.find(chatId, messageId);
      if (visible(msg.message) === visible(message)) {
        throw new TransportError('not_modified', 'Bad Request: message is not modified');
      }
      msg.message = {...msg.message, text: message.text};
      if (message.spoilers) msg.message.spoilers = message.spoilers;
      else delete msg.message.spoilers;
      if (message.buttons?.length) msg.message.buttons = message.buttons;
      else delete msg.message.buttons;
      msg.edits += 1;
      return {msg, result: undefined, message};
    });
  }

  delete(chatId: number, messageId: number): Promise<void> {
    return this.attempt('delete', chatId, () => {
      const msg = this.find(chatId, messageId);
      msg.deleted = true;
      msg.pinned = false;
      return {msg, result: undefined};
    });
  }

  pin(chatId: number, messageId: number): Promise<void> {
    return this.attempt('pin', chatId, () => {
      const msg = this.find(chatId, messageId);
      msg.pinned = true;
      return {msg, result: undefined};
    });
  }

  unpin(chatId: number, messageId: number): Promise<void> {
    return this.attempt('unpin', chatId, () => {
      const msg = this.find(chatId, messageId);
      msg.pinned = false;
      return {msg, result: undefined};
    });
  }

  /** A person types something into their chat. Returns its id: the bot may delete it. */
  type(chatId: number, text: string): number {
    const id = ++this.lastTyped;
    this.chat(chatId).push({
      id,
      chatId,
      message: {text},
      pinned: false,
      deleted: false,
      edits: 0,
      typed: true,
    });
    return id;
  }

  /** The bot's messages in a chat, oldest first, without the deleted ones. */
  messages(chatId: number): MemoryMessage[] {
    return this.screen(chatId).filter((m) => !m.typed);
  }

  /** Everything a chat shows, oldest first: what was typed there too. */
  screen(chatId: number): MemoryMessage[] {
    return this.chat(chatId).filter((m) => !m.deleted);
  }

  /** The bot's newest message in a chat. */
  last(chatId: number): MemoryMessage | undefined {
    return this.messages(chatId).at(-1);
  }

  pinned(chatId: number): MemoryMessage[] {
    return this.messages(chatId).filter((m) => m.pinned);
  }

  /** Every chat that has received something. */
  chatIds(): number[] {
    return [...this.chats.keys()];
  }

  get(chatId: number, messageId: number): MemoryMessage | undefined {
    return this.chat(chatId).find((m) => m.id === messageId);
  }

  private chat(chatId: number): MemoryMessage[] {
    let list = this.chats.get(chatId);
    if (!list) {
      list = [];
      this.chats.set(chatId, list);
    }
    return list;
  }

  private find(chatId: number, messageId: number): MemoryMessage {
    const msg = this.chat(chatId).find((m) => m.id === messageId && !m.deleted);
    if (!msg) throw new TransportError('not_found', 'Bad Request: message to edit not found');
    return msg;
  }

  private async attempt<T>(
    method: MemoryMethod,
    chatId: number,
    fn: () => {msg: MemoryMessage; result: T; message?: UiMessage},
  ): Promise<T> {
    const kind = this.fail?.({method, chatId});
    if (kind) throw new TransportError(kind, `${method} failed (${kind})`);
    const {msg, result, message} = fn();
    const call: MemoryCall = {
      method,
      chatId,
      messageId: msg.id,
      ...(method === 'send' ? {message: msg.message} : message ? {message} : {}),
    };
    this.calls.push(call);
    this.onCall?.(call, msg);
    return result;
  }
}
