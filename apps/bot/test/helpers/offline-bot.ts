import {Bot} from 'grammy';
import type {Update, User, UserFromGetMe} from 'grammy/types';
import type {BotContext} from '../../src/telegram/bot.js';

/** getMe's answer, so a Bot never has to ask (`new Bot(token, {botInfo})` skips the call). */
export const botInfo = {
  id: 42,
  is_bot: true,
  first_name: '🧪 免帶桌遊（測試）',
  username: 'BoardlessTestBot',
  can_join_groups: false,
  can_read_all_group_messages: false,
  supports_inline_queries: false,
} as UserFromGetMe;

/** One Bot API call the bot made. */
export interface ApiCall {
  method: string;
  payload: Record<string, unknown>;
}

/** What the fake Bot API answers a call with: a result, or an error response like Telegram's. */
export type FakeAnswer =
  | {ok: true; result: unknown}
  | {ok: false; error_code: number; description: string; parameters?: {retry_after?: number}};

export const ok = (result: unknown = true): FakeAnswer => ({ok: true, result});

let lastMessageId = 0;

/** A sent message as Telegram returns it, with a new message id each time (tracked messages need distinct ids). */
export function sentMessage(call: ApiCall): FakeAnswer {
  return ok({
    message_id: ++lastMessageId,
    date: 0,
    chat: {id: call.payload.chat_id, type: 'private'},
    text: call.payload.text,
  });
}

function defaultAnswer(call: ApiCall): FakeAnswer {
  if (call.method === 'sendMessage') return sentMessage(call);
  return ok(true);
}

/**
 * A grammY Bot that never touches the network (ported from the reference's `bot-dispatch.test.ts`, 01 §4.15): the
 * botInfo skips getMe, and a transformer answers every API call and records it in `calls`. Handlers' `ctx.api`
 * inherits the transformer. Drive it with `bot.handleUpdate(update)`.
 */
export function offlineBot(answer: (call: ApiCall) => FakeAnswer = defaultAnswer) {
  const bot = new Bot<BotContext>('TEST:TOKEN', {botInfo});
  const calls: ApiCall[] = [];
  bot.api.config.use((_prev, method, payload) => {
    const call = {method, payload: payload as Record<string, unknown>};
    calls.push(call);
    // The fake answers are shaped like the Bot API's; grammY's generic response type can't be named here.
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    return Promise.resolve(answer(call) as any);
  });
  return Object.assign(bot, {calls});
}

/** A sent message's payload, without `link_preview_options` (the transport turns previews off on every send). */
export interface SentPayload {
  chat_id: number;
  text: string;
  reply_markup?: {inline_keyboard: Array<Array<Record<string, unknown>>>};
  disable_notification?: boolean;
  protect_content?: boolean;
  entities?: unknown[];
}

/** The messages the bot sent, in order. */
export function sentMessages(calls: readonly ApiCall[]): SentPayload[] {
  return calls
    .filter((c) => c.method === 'sendMessage')
    .map((c) => {
      const {link_preview_options: _previews, ...rest} = c.payload;
      return rest as unknown as SentPayload;
    });
}

/** A Chinese-speaking player, the default sender. */
export const AMY: User = {
  id: 100,
  is_bot: false,
  first_name: 'Amy',
  username: 'amy',
  language_code: 'zh-hant',
};

let updateId = 1;

function privateChat(from: User) {
  return {id: from.id, type: 'private', first_name: from.first_name};
}

/** A message update from `from`, in their private chat unless `chat` says otherwise. */
export function messageUpdate(
  message: Record<string, unknown>,
  from: User = AMY,
  chat: Record<string, unknown> = privateChat(from),
): Update {
  const id = updateId++;
  return {
    update_id: id,
    message: {message_id: id, date: 0, chat, from, ...message},
  } as unknown as Update;
}

/**
 * A text message. A command gets its `bot_command` entity, as Telegram sends it: without one, `bot.command()` never
 * matches (01 L19).
 */
export function textUpdate(text: string, from: User = AMY, chat?: Record<string, unknown>): Update {
  const command = /^\/\S+/.exec(text);
  const entities = command
    ? [{type: 'bot_command', offset: 0, length: command[0].length}]
    : undefined;
  return messageUpdate({text, ...(entities ? {entities} : {})}, from, chat);
}

/** A button press on a message in the sender's private chat. */
export function callbackUpdate(data: string, from: User = AMY): Update {
  const id = updateId++;
  return {
    update_id: id,
    callback_query: {
      id: `cq${id}`,
      from,
      chat_instance: 'ci',
      data,
      message: {message_id: 5, date: 0, chat: privateChat(from)},
    },
  } as unknown as Update;
}
