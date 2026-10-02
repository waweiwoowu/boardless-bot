import {autoRetry} from '@grammyjs/auto-retry';
import {InlineKeyboard, type Api, type Bot, type Context} from 'grammy';
import {inviteOnlyReply, isBlocked, isOwner, needsApproval, whitelistCommand} from '../access.js';
import {LANGS, type BotConfig, type Lang} from '../config.js';
import {errorText, log as processLog, type Log} from '../log.js';
import type {Metrics} from '../metrics.js';
import type {Reply, ReplyButton} from '../reply.js';
import type {Store} from '../store/database.js';
import type {UserRow} from '../store/users.js';
import {langFor, messages} from './i18n.js';
import {splitMessageText} from './message-limit.js';

/** Who sent an update, worked out once by the middleware for every handler after it. */
export interface Caller {
  user: UserRow;
  lang: Lang;
  owner: boolean;
}

/** grammY's context plus the caller, which is set for every message and button press that gets past the gates. */
export type BotContext = Context & {caller?: Caller};

export interface BotDeps {
  config: BotConfig;
  store: Store;
  metrics: Metrics;
  /** The process logger by default; tests pass a recorder. */
  log?: Log;
  now?: () => number;
}

function callerOf(ctx: BotContext): Caller {
  if (!ctx.caller) throw new Error('no caller: the access middleware did not run for this update');
  return ctx.caller;
}

function argsOf(ctx: Context): string[] {
  const match = typeof ctx.match === 'string' ? ctx.match : '';
  return match.trim().split(/\s+/).filter(Boolean);
}

/** A message as one log line: newlines collapsed, cut at 200 characters. */
function oneLine(text: string): string {
  return text.replace(/\s+/g, ' ').trim().slice(0, 200);
}

function keyboard(rows: ReplyButton[][]): InlineKeyboard {
  const kb = new InlineKeyboard();
  rows.forEach((row, i) => {
    if (i > 0) kb.row();
    for (const b of row) {
      if ('copyText' in b) kb.copyText(b.label, b.copyText);
      else kb.url(b.label, b.url);
    }
  });
  return kb;
}

/**
 * Send a {@link Reply} to a chat: plain text split past Telegram's 4096-character limit, the buttons under the last
 * part, and only the first part allowed to buzz (none of them when the reply is silent).
 */
export async function sendReply(api: Api, chatId: number, reply: Reply): Promise<void> {
  const parts = splitMessageText(reply.text);
  const markup = reply.buttons?.length ? keyboard(reply.buttons) : undefined;
  for (const [i, part] of parts.entries()) {
    const last = i === parts.length - 1;
    await api.sendMessage(chatId, part, {
      ...(last && markup ? {reply_markup: markup} : {}),
      ...(reply.silent || i > 0 ? {disable_notification: true} : {}),
    });
  }
}

/**
 * The whole grammY surface (01 §4.3). The middleware, in order:
 * 1. **Reach:** an update needs a sender who isn't on the deny-list, in a private chat (D1). Anything else is dropped
 *    without a reply: channel posts, blocked ids, a group the bot was added to while "Allow Groups" was still on.
 * 2. **One log line** per message or button press — the first thing to check when "the bot didn't react".
 * 3. **The caller:** the user is recorded (first contact creates the row), their language picked, and the
 *    invite-only gate applied (`WHITELIST_ENABLED`).
 * Then thin handlers. No handler awaits slow work: grammY handles updates one at a time (01 L3), which from P1 is
 * what serializes every game action without locks.
 */
export function wireBot(bot: Bot<BotContext>, deps: BotDeps): void {
  const {config, store, metrics} = deps;
  const log = deps.log ?? processLog;
  const now = deps.now ?? Date.now;

  bot.use(async (ctx, next) => {
    metrics.update();
    const id = ctx.from?.id;
    if (id === undefined) return;
    if (isBlocked(config, id)) {
      log(`[bot] ignored an update from blocked id ${id}`);
      return;
    }
    if (ctx.chat?.type !== 'private') return;
    await next();
  });

  bot.use(async (ctx, next) => {
    const id = ctx.from!.id;
    const text = ctx.message?.text;
    const tapped = ctx.callbackQuery?.data;
    if (text !== undefined) log(`[bot] ${id} -> ${oneLine(text)}`);
    else if (tapped !== undefined) log(`[bot] ${id} tapped ${tapped}`);
    else if (ctx.message) log(`[bot] ${id} -> (non-text message)`);
    await next();
  });

  bot.on(['message', 'callback_query'], async (ctx, next) => {
    const from = ctx.from!;
    const {user, created} = store.users.seen(
      {
        telegramId: from.id,
        firstName: from.first_name,
        username: from.username,
        languageCode: from.language_code,
      },
      now(),
    );
    if (created) log(`[bot] first contact from ${from.id}`);
    const lang = langFor(user.lang, user.language_code, config.defaultLang);
    ctx.caller = {user, lang, owner: isOwner(config, from.id)};
    if (needsApproval(config, user)) {
      if (ctx.callbackQuery) {
        await ctx.answerCallbackQuery({text: messages(lang).inviteOnlyPopup(), show_alert: true});
      } else {
        await sendReply(ctx.api, from.id, inviteOnlyReply(from.id, lang));
      }
      return;
    }
    await next();
  });

  const reply = (ctx: BotContext, r: Reply): Promise<void> => sendReply(ctx.api, ctx.chat!.id, r);
  const m = (ctx: BotContext) => messages(callerOf(ctx).lang);

  // `/start <payload>` arrives from a deep link; P1 makes `start=join_4821` join that table.
  bot.command('start', async (ctx) => {
    const payload = typeof ctx.match === 'string' ? ctx.match.trim() : '';
    if (payload) log(`[bot] ${ctx.from!.id} started with payload "${oneLine(payload)}"`);
    await reply(ctx, {text: m(ctx).welcome()});
  });

  bot.command('help', (ctx) => reply(ctx, {text: m(ctx).help()}));

  // The owner's. Anyone else gets exactly the unknown-command reply, so the command can't be discovered (01 §4.6).
  bot.command('whitelist', async (ctx) => {
    const caller = callerOf(ctx);
    if (!caller.owner) return reply(ctx, {text: m(ctx).unknownCommand()});
    const outcome = whitelistCommand(
      {config, store},
      ctx.from!.id,
      argsOf(ctx),
      caller.lang,
      now(),
    );
    await reply(ctx, outcome.reply);
    if (outcome.notify) {
      const {telegramId, reply: note} = outcome.notify;
      await sendReply(ctx.api, telegramId, note).catch((err: unknown) =>
        log(`[bot] could not tell ${telegramId} they were approved: ${errorText(err)}`),
      );
    }
  });

  // Anything else typed: an unknown command, or text the bot can't act on yet (P1 reads table codes and seats).
  bot.on('message:text', (ctx) =>
    reply(ctx, {
      text: ctx.message.text.startsWith('/') ? m(ctx).unknownCommand() : m(ctx).textFallback(),
    }),
  );

  // A sticker, photo or voice note used to look like a dead bot when it got no answer at all. Only what a user sends
  // on purpose is matched: service messages (pins, auto-delete timers…) stay unanswered.
  bot.on(
    [
      'message:file', // photo, animation, audio, document, video, video note, voice, sticker
      'message:location', // venues too
      'message:contact',
      'message:poll',
      'message:dice',
      'message:story',
      'message:checklist',
    ],
    (ctx) => reply(ctx, {text: m(ctx).nonText()}),
  );

  // No button sends a callback yet, so any press is a leftover: stop the client's spinner with a popup, never an
  // action. From P1, step tokens refuse stale presses the same way (03 §8).
  bot.on('callback_query:data', (ctx) => ctx.answerCallbackQuery({text: m(ctx).buttonExpired()}));

  bot.catch((err) => {
    metrics.handlerError();
    const e = err.error;
    log(
      `[bot] handler error (update ${err.ctx.update.update_id}): ` +
        (e instanceof Error ? (e.stack ?? e.message) : String(e)),
    );
  });
}

/** `DEFAULT_LANG` first (Telegram's no-language default), then the other languages by their own code. */
function byLanguage(defaultLang: Lang): Array<{lang: Lang; other: {language_code?: Lang}}> {
  return [
    {lang: defaultLang, other: {}},
    ...LANGS.filter((l) => l !== defaultLang).map((lang) => ({lang, other: {language_code: lang}})),
  ];
}

/**
 * The command menus (04 §2): `DEFAULT_LANG` (繁體中文) for every client, English for English ones, and the owner's
 * chat also lists the owner's commands. A chat scope outranks the language defaults, so the owner's needs both
 * languages of its own. It fails with "chat not found" until the owner has started the bot; the defaults are set
 * first either way.
 */
export async function registerCommandMenu(
  api: Api,
  config: Pick<BotConfig, 'ownerTelegramId' | 'defaultLang'>,
): Promise<void> {
  for (const {lang, other} of byLanguage(config.defaultLang)) {
    await api.setMyCommands(messages(lang).menu(), other);
  }
  if (config.ownerTelegramId === undefined) return;
  const scope = {type: 'chat' as const, chat_id: config.ownerTelegramId};
  for (const {lang, other} of byLanguage(config.defaultLang)) {
    await api.setMyCommands(messages(lang).ownerMenu(), {scope, ...other});
  }
}

/**
 * The bot's name, description (shown in an empty chat before /start) and short description (its profile and share
 * card), from 09 §3, per language. Each is compared before it is set: the setters are rate-limited, and `tsx watch`
 * restarts the dev bot on every save. A dev or staging bot gets the 🧪 texts, so the test bot can't be mistaken for
 * the real one before anyone types. Returns what changed, for the log.
 */
export async function registerBotProfile(
  api: Api,
  config: Pick<BotConfig, 'appEnv' | 'defaultLang'>,
): Promise<string[]> {
  const testBot = config.appEnv !== 'prod';
  const changed: string[] = [];
  for (const {lang, other} of byLanguage(config.defaultLang)) {
    const m = messages(lang);
    const name = m.botName(testBot);
    if ((await api.getMyName(other)).name !== name) {
      await api.setMyName(name, other);
      changed.push(`name (${lang})`);
    }
    const description = (testBot ? m.testBotDescriptionPrefix() : '') + m.botDescription();
    if ((await api.getMyDescription(other)).description !== description) {
      await api.setMyDescription(description, other);
      changed.push(`description (${lang})`);
    }
    const short = (testBot ? m.testBotShortDescriptionPrefix() : '') + m.botShortDescription();
    if ((await api.getMyShortDescription(other)).short_description !== short) {
      await api.setMyShortDescription(short, other);
      changed.push(`short description (${lang})`);
    }
  }
  return changed;
}

/**
 * Count Bot API calls for `/health` (03 §13): calls, failures and flood limits, and stamp every successful poll so
 * a deaf bot shows up. Install it **before** {@link installAutoRetry}: a transformer installed later wraps the
 * earlier ones, so this one sits under auto-retry and sees each retried attempt, 429s included.
 */
export function countApiCalls(api: Api, metrics: Metrics, now: () => number = Date.now): void {
  api.config.use(async (prev, method, payload, signal) => {
    if (method === 'getUpdates') {
      const res = await prev(method, payload, signal);
      if (res.ok) metrics.polled(now());
      return res;
    }
    metrics.telegramCall();
    try {
      const res = await prev(method, payload, signal);
      if (!res.ok) metrics.telegramError(res.error_code === 429);
      return res;
    } catch (err) {
      metrics.telegramError(false);
      throw err;
    }
  });
}

/**
 * Retry Bot API calls that hit a flood limit (429 with `retry_after` ≤ 10 s) or a Telegram 5xx, a few times each,
 * so a burst of sends isn't silently dropped (ported from the reference, 01 L1). Two deliberate exceptions to the
 * plugin's defaults:
 * - Network errors are rethrown, not retried. The plugin would retry them without limit, with a backoff that doubles
 *   up to an hour, and that includes long polling: after an outage the bot could stay deaf for up to an hour, where
 *   grammY's own loop retries every 3 s.
 * - `sendChatAction` is never retried: "typing…" is only worth showing now.
 */
export function installAutoRetry(api: Api): void {
  const retry = autoRetry({maxRetryAttempts: 3, maxDelaySeconds: 10, rethrowHttpErrors: true});
  api.config.use((prev, method, payload, signal) =>
    method === 'sendChatAction'
      ? prev(method, payload, signal)
      : retry(prev, method, payload, signal),
  );
}
