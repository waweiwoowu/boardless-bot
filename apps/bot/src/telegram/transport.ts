import {existsSync} from 'node:fs';
import {extname} from 'node:path';
import type {UiButton, UiMessage} from '@boardless/engine';
import {GrammyError, HttpError, InputFile, type Api} from 'grammy';
import type {InlineKeyboardButton, InlineKeyboardMarkup, MessageEntity} from 'grammy/types';
import {imageFormat} from '../art/catalog.js';
import {TransportError, type Transport, type TransportErrorKind} from '../transport/transport.js';
import {splitMessageText, TELEGRAM_TEXT_LIMIT} from './message-limit.js';
import {widen} from './widen.js';

/**
 * One button as the Bot API takes it: coloured (9.4), copying (`copy_text`) or a link. Never disabled (Bot API 10.3):
 * Telegram Web can't show a message with a grey button (Q20).
 */
function button(b: UiButton): InlineKeyboardButton {
  const base = {text: b.label, ...(b.style ? {style: b.style} : {})};
  if ('data' in b) return {...base, callback_data: b.data};
  if ('copyText' in b) return {...base, copy_text: {text: b.copyText}};
  if ('url' in b) return {...base, url: b.url};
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

/**
 * The name a picture is uploaded under (Q40, 20261012_role-images 04 §4): its asset id's last part and its content's
 * extension — the friend's `style3_梅林.jfif` goes as `merlin.jpg` — so Telegram never gets `.jfif` (whether it takes one
 * as a photo is unknown) nor a file's own name, whatever the artist called it.
 */
export function uploadName(asset: string, file: string): string {
  const format = imageFormat(file);
  const ext = format === 'png' ? '.png' : format === 'jpeg' ? '.jpg' : extname(file).toLowerCase();
  return `${asset.split('/').at(-1) ?? 'picture'}${ext}`;
}

const LIMIT = TELEGRAM_TEXT_LIMIT;
/** A photo's caption is shorter than a message (Bot API: 1024 characters). */
const CAPTION_LIMIT = 1024;

/**
 * The outbox's {@link Transport} over the Bot API (grammY), with auto-retry already installed on `api` (429s and
 * 5xx are retried there). Plain text, no parse mode; link previews off; a long text is split and only its first
 * part may buzz. A message with spoilers is kept whole (its offsets are the first part's). One with buttons is made as
 * wide as a phone lets it be ({@link widen}), and its buttons with it.
 */
export class TelegramTransport implements Transport {
  /** Telegram's id for each picture once uploaded (by file on disk): sent again by id, not uploaded again. */
  private readonly photoIds = new Map<string, string>();

  constructor(private readonly api: Api) {}

  async send(chatId: number, said: UiMessage): Promise<number> {
    if (said.photo?.file) return this.sendPhoto(chatId, said, said.photo.file);
    const message = widen(said);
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

  /**
   * A picture with the text as its caption (≤ 1024 characters), blurred with `has_spoiler` when asked. Uploaded from
   * disk the first time (PNG or JPEG, named by its content: {@link uploadName}), by Telegram's file id after that — in
   * memory: a restart uploads once more. A file gone from disk fails without its path in the error: the outbox logs
   * the error, and a role picture's path holds its role.
   */
  private async sendPhoto(chatId: number, message: UiMessage, file: string): Promise<number> {
    const entities = spoilerEntities(message);
    const known = this.photoIds.get(file);
    if (!known && !existsSync(file)) {
      throw new TransportError('failed', 'the picture is no longer on disk');
    }
    const upload = () => new InputFile(file, uploadName(message.photo?.asset ?? 'picture', file));
    const sent = await this.call(() =>
      this.api.sendPhoto(chatId, known ?? upload(), {
        caption: message.text.slice(0, CAPTION_LIMIT),
        ...(entities ? {caption_entities: entities} : {}),
        ...(message.photo?.spoiler ? {has_spoiler: true} : {}),
        ...(message.buttons?.length ? {reply_markup: inlineKeyboard(message.buttons)} : {}),
        ...(message.silent ? {disable_notification: true} : {}),
        ...(message.protect ? {protect_content: true} : {}),
      }),
    );
    const id = sent.photo?.at(-1)?.file_id;
    if (id && !known) this.photoIds.set(file, id);
    return sent.message_id;
  }

  async edit(chatId: number, messageId: number, said: UiMessage): Promise<void> {
    const message = widen(said);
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
