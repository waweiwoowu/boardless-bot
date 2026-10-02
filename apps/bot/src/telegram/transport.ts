import type {UiButton, UiMessage} from '@boardless/engine';
import {GrammyError, HttpError, type Api} from 'grammy';
import type {InlineKeyboardButton, InlineKeyboardMarkup, MessageEntity} from 'grammy/types';
import {TransportError, type Transport, type TransportErrorKind} from '../transport/transport.js';
import {splitMessageText, TELEGRAM_TEXT_LIMIT} from './message-limit.js';

/** One button as the Bot API takes it: coloured (9.4), disabled (10.3), copying (`copy_text`) or a link. */
function button(b: UiButton): InlineKeyboardButton {
  const base = {text: b.label, ...(b.style ? {style: b.style} : {})};
  if ('data' in b) return {...base, callback_data: b.data};
  if ('copyText' in b) return {...base, copy_text: {text: b.copyText}};
  if ('url' in b) return {...base, url: b.url};
  if ('disabled' in b) return {...base, disabled: {}};
  // A game prompt's option must have been bound to step-checked callback data before it got here.
  throw new Error(`an unbound option button reached Telegram: "${b.label}"`);
}

/** A message's buttons as an inline keyboard; no rows = an empty keyboard, which removes the buttons on an edit. */
export function inlineKeyboard(rows: readonly UiButton[][]): InlineKeyboardMarkup {
  return {inline_keyboard: rows.map((row) => row.map(button))};
}

/** Spoilers as entities: no parse mode needed, so a nickname never needs escaping (03 §11). */
export function spoilerEntities(message: UiMessage): MessageEntity[] | undefined {
  if (!message.spoilers?.length) return undefined;
  return message.spoilers.map((s) => ({type: 'spoiler', offset: s.offset, length: s.length}));
}

/** What a failed Bot API call means to the outbox (03 §8). */
export function telegramErrorKind(err: unknown): TransportErrorKind {
  if (err instanceof HttpError) return 'network';
  if (!(err instanceof GrammyError)) return 'failed';
  const description = err.description.toLowerCase();
  if (err.error_code === 403) return 'blocked'; // blocked by the user, deactivated, can't initiate
  if (err.error_code === 429) return 'rate_limited';
  if (err.error_code === 400) {
    if (description.includes('message is not modified')) return 'not_modified';
    if (
      /message to (edit|delete|pin|unpin) not found|message can't be edited|message_id_invalid/.test(
        description,
      )
    ) {
      return 'not_found';
    }
    // A user who deleted their account, or never started the bot.
    if (description.includes('chat not found')) return 'blocked';
  }
  return 'failed';
}

const LIMIT = TELEGRAM_TEXT_LIMIT;

/**
 * The outbox's {@link Transport} over the Bot API (grammY), with auto-retry already installed on `api` (429s and
 * 5xx are retried there). Plain text, no parse mode; link previews off; a long text is split and only its first
 * part may buzz. A message with spoilers is kept whole (its offsets are the first part's).
 */
export class TelegramTransport implements Transport {
  constructor(private readonly api: Api) {}

  async send(chatId: number, message: UiMessage): Promise<number> {
    const entities = spoilerEntities(message);
    const parts = entities ? [message.text.slice(0, LIMIT)] : splitMessageText(message.text);
    let messageId = 0;
    for (const [i, part] of parts.entries()) {
      const last = i === parts.length - 1;
      const sent = await this.call(() =>
        this.api.sendMessage(chatId, part, {
          ...(entities ? {entities} : {}),
          ...(last && message.buttons?.length
            ? {reply_markup: inlineKeyboard(message.buttons)}
            : {}),
          ...(message.silent || i > 0 ? {disable_notification: true} : {}),
          ...(message.protect ? {protect_content: true} : {}),
          link_preview_options: {is_disabled: true},
        }),
      );
      messageId = sent.message_id;
    }
    return messageId;
  }

  async edit(chatId: number, messageId: number, message: UiMessage): Promise<void> {
    const entities = spoilerEntities(message);
    const text =
      message.text.length > LIMIT ? `${message.text.slice(0, LIMIT - 1)}…` : message.text;
    await this.call(() =>
      this.api.editMessageText(chatId, messageId, text, {
        ...(entities ? {entities} : {}),
        reply_markup: inlineKeyboard(message.buttons ?? []),
        link_preview_options: {is_disabled: true},
      }),
    );
  }

  async delete(chatId: number, messageId: number): Promise<void> {
    await this.call(() => this.api.deleteMessage(chatId, messageId));
  }

  async pin(chatId: number, messageId: number): Promise<void> {
    await this.call(() => this.api.pinChatMessage(chatId, messageId, {disable_notification: true}));
  }

  async unpin(chatId: number, messageId: number): Promise<void> {
    await this.call(() => this.api.unpinChatMessage(chatId, messageId));
  }

  private async call<T>(fn: () => Promise<T>): Promise<T> {
    try {
      return await fn();
    } catch (err) {
      throw new TransportError(
        telegramErrorKind(err),
        err instanceof Error ? err.message : String(err),
      );
    }
  }
}
