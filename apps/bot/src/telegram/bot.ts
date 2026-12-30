import {autoRetry} from '@grammyjs/auto-retry';
import {GrammyError, type Api, type Bot, type Context} from 'grammy';
import {isBlocked, isOwner, needsApproval, turnAway} from '../app/access.js';
import {commandName, isBotCommand, type BoardlessApp} from '../app/app.js';
import type {Caller} from '../app/caller.js';
import {LANGS, type BotConfig, type Lang} from '../config.js';
import {errorText, log as processLog, type Log} from '../log.js';
import {errorKind, type Metrics} from '../ops/metrics.js';
import type {Store} from '../store/database.js';
import {decodeCallback, RESERVED_NS} from '../transport/callback.js';
import type {Outbox} from '../transport/outbox.js';
import {langFor, messages} from '../copy/i18n.js';

export type {Caller} from '../app/caller.js';

/** grammY's context plus the caller, which is set for every message and button press that gets past the gates. */
export type BotContext = Context & {caller?: Caller};

export interface BotDeps {
  config: BotConfig;
  store: Store;
  metrics: Metrics;
  app: BoardlessApp;
  outbox: Outbox;
  /** The process logger by default; tests pass a recorder. */
  log?: Log;
  now?: () => number;
  /**
   * The owner wrote for the first time: their chat menu can be set now (it failed with "chat not found" at boot if
   * the owner had never started the bot).
   */
  onOwnerFirstContact?: () => void;
}

function callerOf(ctx: BotContext): Caller {
  if (!ctx.caller) throw new Error('no caller: the access middleware did not run for this update');
  return ctx.caller;
}

/** Telegram's 400 for a press answered too late: "query is too old and response timeout expired or query ID is invalid". */
export function isExpiredQuery(err: unknown): boolean {
  return (
    err instanceof GrammyError &&
    err.error_code === 400 &&
    /query is too old|query id is invalid/i.test(err.description)
  );
}

/** A message as one log line: newlines collapsed, cut at 200 characters. */
function oneLine(text: string): string {
  return text.replace(/\s+/g, ' ').trim().slice(0, 200);
}

/**
 * A button press as the log shows it. A game prompt's argument is the choice itself (a vote, a quest card) and the
 * owner plays too, so it is masked: `v:4821:37:*` (S6). The bot's own buttons are logged whole.
 */
export function maskedTap(data: string): string {
  const cb = decodeCallback(data);
  if (!cb || RESERVED_NS.includes(cb.ns)) return oneLine(data);
  return `${cb.ns}:${cb.code}:${cb.step}:*`;
}

/**
 * The whole grammY surface (01 §4.3), a thin shell over the grammY-free {@link BoardlessApp}. The middleware, in
 * order:
 * 1. **Reach:** an update needs a sender who isn't on the deny-list and isn't a bot, in a private chat (D1).
 *    Anything else is dropped without a reply: channel posts, blocked ids, other bots, a group the bot was added to
 *    while "Allow Groups" was still on. The bot's own "pinned a message" notice is deleted, unlogged.
 * 2. **One log line** per message or button press — the first thing to check when "the bot didn't react". What a
 *    player types at a playing table, and a game button's choice, are masked (S6).
 * 3. **The caller:** the user is recorded (first contact creates the row), their language picked, and the
 *    invite-only gate applied (`WHITELIST_ENABLED`), which asks the owner about somebody new.
 * Then the app. Nothing awaits slow work: the app dispatches synchronously and the outbox sends afterwards, so
 * grammY's one-update-at-a-time loop serializes every game action without locks (03 §9).
 */
export function wireBot(bot: Bot<BotContext>, deps: BotDeps): void {
  const {config, store, metrics, app, outbox} = deps;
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
    // The bot itself: Telegram's "pinned a message" notice after it pins a lobby card or a board (P3's live checks
    // showed every "update from bot" line came a second after a pin). Deleted, so a chat doesn't grow a line per
    // pin; the pin stays.
    if (id === ctx.me.id) {
      const notice = ctx.message?.pinned_message ? ctx.message.message_id : undefined;
      if (notice !== undefined && ctx.chat?.type === 'private') outbox.delete(ctx.chat.id, notice);
      return;
    }
    // Another bot can't play, and a reply to it only fails with 403 (P1's live run): no row, no answer.
    if (ctx.from?.is_bot) {
      log(`[bot] ignored an update from bot ${id}`);
      return;
    }
    if (ctx.chat?.type !== 'private') return;
    await next();
  });

  bot.use(async (ctx, next) => {
    const id = ctx.from!.id;
    const text = ctx.message?.text;
    const tapped = ctx.callbackQuery?.data;
    if (text !== undefined) {
      // What a player types at a playing table may be a move or table talk, and at an online table it is talk
      // relayed to the others (Avalon's evil channel included): masked (S6). So is a command the bot doesn't read
      // itself at a playing table: a game's move (Werewolf's `/boom`, `/duel 5`) — and a host's typed setting (6b:
      // 誰是臥底's custom theme, words a group wrote about itself) — named as one at an online table too (the friends'
      // games of 2026-10-18 logged it as table talk: masked all the same, but the log said the wrong thing).
      const command = commandName(text);
      const own = command !== undefined && isBotCommand(command);
      const tableId = own ? null : store.users.get(id)?.active_table_id;
      const table = tableId == null ? undefined : store.tables.get(tableId);
      const masked =
        table?.status === 'playing'
          ? command !== undefined
            ? '(command at a playing table)'
            : '(text at a playing table)'
          : command === undefined && app.typingSetting(id)
            ? '(a typed setting)'
            : command === undefined && table && table.status !== 'closed' && table.mode === 'online'
              ? '(text at an online table)'
              : undefined;
      log(`[bot] ${id} -> ${masked ?? oneLine(text)}`);
    } else if (tapped !== undefined) {
      log(`[bot] ${id} tapped ${maskedTap(tapped)}`);
    } else if (ctx.message) {
      log(`[bot] ${id} -> (non-text message)`);
    }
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
    const owner = isOwner(config, from.id);
    if (created) {
      log(`[bot] first contact from ${from.id}`);
      if (owner) deps.onOwnerFirstContact?.();
    }
    const lang = langFor(user.lang, user.language_code, config.defaultLang);
    ctx.caller = {user, lang, owner};
    if (needsApproval(config, user)) {
      const away = turnAway({config, store}, user, lang, now());
      if (away.ask) {
        log(`[bot] asked the owner about ${from.id}`);
        outbox.send(away.ask.telegramId, away.ask.reply);
      }
      if (ctx.callbackQuery) {
        await ctx.answerCallbackQuery({text: away.popup, show_alert: true});
      } else {
        outbox.send(from.id, away.reply);
      }
      return;
    }
    await next();
  });

  bot.on('message:text', (ctx) =>
    app.text(callerOf(ctx), ctx.message.text, ctx.message.message_id),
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
    (ctx) => app.nonText(callerOf(ctx)),
  );

  // Every press is answered at once from the synchronous result (03 §4): a toast, a popup, or "expired".
  bot.on('callback_query:data', async (ctx) => {
    const answer = app.press(
      callerOf(ctx),
      ctx.callbackQuery.data,
      ctx.callbackQuery.message?.message_id,
    );
    try {
      await ctx.answerCallbackQuery(
        answer.text ? {text: answer.text, ...(answer.alert ? {show_alert: true} : {})} : {},
      );
    } catch (err) {
      // Telegram takes a press's answer for a short while only: a press sent while the bot was down, handled after
      // the restart, can't be answered any more (P2's live run). The press itself was applied; only its toast is
      // lost — expected, so one line, not a handler error.
      if (!isExpiredQuery(err)) throw err;
      log(`[bot] ${ctx.from.id} press answered too late (the query expired)`);
    }
  });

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
 * chat also lists the owner's commands (see {@link registerOwnerMenu}).
 */
export async function registerCommandMenu(
  api: Api,
  config: Pick<BotConfig, 'ownerTelegramId' | 'defaultLang'>,
  opts: {dev?: boolean} = {},
): Promise<void> {
  for (const {lang, other} of byLanguage(config.defaultLang)) {
    await api.setMyCommands(messages(lang).menu(), other);
  }
  await registerOwnerMenu(api, config, opts);
}

/**
 * The owner's own chat menu: everyone's commands plus `/whitelist` (and `/dev` where the dev tools run). A chat
 * scope outranks the language defaults, so it needs both languages of its own. It fails with "chat not found" until
 * the owner has started the bot — so it is set again on the owner's first contact.
 */
export async function registerOwnerMenu(
  api: Api,
  config: Pick<BotConfig, 'ownerTelegramId' | 'defaultLang'>,
  opts: {dev?: boolean} = {},
): Promise<void> {
  if (config.ownerTelegramId === undefined) return;
  const scope = {type: 'chat' as const, chat_id: config.ownerTelegramId};
  for (const {lang, other} of byLanguage(config.defaultLang)) {
    await api.setMyCommands(messages(lang).ownerMenu(opts.dev ?? false), {scope, ...other});
  }
}

/**
 * The bot's name, description (shown in an empty chat before /start) and short description (its profile and share
 * card), from 09 §3, per language. Each is compared before it is set: the setters are rate-limited, and staging's bot
 * starts again for every change tried. Outside prod the bot gets the 🧪 texts, so the test bot can't be mistaken for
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
export function countApiCalls(
  api: Api,
  metrics: Metrics,
  now: () => number = Date.now,
  log?: Log,
): void {
  // Each kind once per boot (P7, 17 O9): enough to tell a quirk from a fault, without a line per edit.
  const failed = (floodLimited: boolean, kind: string): void => {
    if (metrics.telegramError(floodLimited, kind)) log?.(`[telegram] first ${kind} since the boot`);
  };
  api.config.use(async (prev, method, payload, signal) => {
    if (method === 'getUpdates') {
      const res = await prev(method, payload, signal);
      if (res.ok) metrics.polled(now());
      return res;
    }
    metrics.telegramCall();
    try {
      const res = await prev(method, payload, signal);
      if (!res.ok) {
        failed(
          res.error_code === 429,
          `${method} ${res.error_code}: ${errorKind(res.description)}`,
        );
      }
      return res;
    } catch (err) {
      failed(false, `${method} network: ${errorKind(errorText(err))}`);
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
 *   grammY's own loop retries every 3 s. (The outbox retries its own sends a few times.)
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
