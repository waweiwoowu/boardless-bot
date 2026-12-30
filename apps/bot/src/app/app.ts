import type {UiButton} from '@boardless/engine';
import {gatePress, whitelistCommand} from './access.js';
import type {Admin} from '../ops/admin.js';
import type {Answer, Caller} from './caller.js';
import type {BotConfig} from '../config.js';
import type {DevTools} from '../dev/tools.js';
import type {Log} from '../log.js';
import type {GameRunner} from '../runtime/runner.js';
import type {StatsService} from '../stats/stats.js';
import type {Store} from '../store/database.js';
import type {TableService} from '../tables/service.js';
import {langFor, messages} from '../copy/i18n.js';
import {isStartCommand, startButtons} from '../tables/entry.js';
import {decodeCallback, encodeCallback, type CallbackData} from '../transport/callback.js';
import type {Outbox} from '../transport/outbox.js';
import {typoDistance} from '../copy/typo.js';

export interface AppOptions {
  config: BotConfig;
  store: Store;
  outbox: Outbox;
  runner: GameRunner;
  tables: TableService;
  stats: StatsService;
  admin: Admin;
  /** Only outside prod (see dev/). */
  dev?: DevTools | undefined;
  log: Log;
  now: () => number;
}

/**
 * A command as typed: `/join 4821`, `/start@BoardlessTestBot join_4821` — and `/name志明`, an argument right after
 * the command when it can't be part of the command's name (the friends' game, 2026-10-04: no space, twice).
 */
const COMMAND =
  /^\/([A-Za-z0-9_]{1,32})(?:@[A-Za-z0-9_]+)?(?:\s+([\s\S]*)|(?=[^\sA-Za-z0-9_@])([\s\S]+))?$/;

/** The commands anyone may be pointed to when they mistype one; owner commands are never suggested to others. */
const PUBLIC_COMMANDS = [
  'start',
  'help',
  'new',
  'join',
  'table',
  'leave',
  'role',
  'name',
  'rules',
  'stats',
  'top',
  'lang',
  'go',
  'end',
  'kick',
] as const;
const OWNER_COMMANDS = ['whitelist', 'admin', 'dev'] as const;

/** Every command the bot itself reads, aliases included: anything else typed at a playing table is a game's. */
const BOT_COMMANDS: ReadonlySet<string> = new Set<string>([
  ...PUBLIC_COMMANDS,
  ...OWNER_COMMANDS,
  'create',
  'open',
  'language',
  // No 'history': hidden since the two-account live check (Q28) — 📜 on a game's card, its result and the lobby card
  // does it — and removed in P7, after P6's -alpha.6. Typed now, it is any unknown command.
]);

/** The command a message is (`/Join 4821` → `join`), or undefined when it isn't one. */
export function commandName(text: string): string | undefined {
  return COMMAND.exec(text.trim())?.[1]?.toLowerCase();
}

/** Whether the bot reads this command itself (its own, an alias, the owner's): never a game's move. */
export const isBotCommand = (name: string): boolean => BOT_COMMANDS.has(name);

export {typoDistance};

/**
 * The one command a mistyped name most likely meant: one edit away (two for longer names), and no tie. `game`: the
 * commands of the game the caller is playing (`/bom` → /boom).
 */
export function meantCommand(
  typed: string,
  owner: boolean,
  game: readonly string[] = [],
): string | undefined {
  const names: readonly string[] = [...PUBLIC_COMMANDS, ...(owner ? OWNER_COMMANDS : []), ...game];
  const limit = typed.length > 4 ? 2 : 1;
  // Distance 0 is a real command that isn't open to this caller here (`/dev` with the dev tools off): no hint.
  const scored = names
    .map((name) => ({name, d: typoDistance(typed, name)}))
    .filter((x) => x.d > 0 && x.d <= limit)
    .sort((x, y) => x.d - y.d);
  if (scored.length === 0) return undefined;
  const best = scored.filter((x) => x.d === scored[0]!.d);
  if (best.length === 1) return best[0]!.name;
  // A tie (`/stat`: /stats or /start) goes to the one the typed name begins: a word cut short.
  const cut = best.filter((x) => x.name.startsWith(typed));
  return cut.length === 1 ? cut[0]!.name : undefined;
}

/** What `/lang` accepts (compared after NFKC and lower-casing): a language, or `auto` to follow Telegram again. */
const LANG_WORDS: Readonly<Record<string, 'zh' | 'en' | 'auto'>> = {
  zh: 'zh',
  'zh-tw': 'zh',
  'zh-hant': 'zh',
  tw: 'zh',
  中文: 'zh',
  繁中: 'zh',
  繁體: 'zh',
  繁體中文: 'zh',
  chinese: 'zh',
  en: 'en',
  eng: 'en',
  english: 'en',
  英文: 'en',
  auto: 'auto',
  telegram: 'auto',
  reset: 'auto',
  自動: 'auto',
};

/**
 * Everything a player can send, routed — grammY-free (01 §4.6), so the Telegram adapter and the tests drive the very
 * same paths. Text: a command, typed input the player's game reads (`1`, `1 3 4`), a bare table code, `開桌`;
 * buttons: the bot's own (`st:`, `h:`, `n:`, `pk:`) or a game prompt's. Every answer goes out through the outbox; a button
 * press also returns its popup. Owner-only commands answer exactly like an unknown command for anyone else.
 */
export class BoardlessApp {
  constructor(private readonly o: AppOptions) {}

  /** A text message (commands included). `messageId`: its own, which a game on a card deletes. */
  text(caller: Caller, text: string, messageId?: number): void {
    this.o.tables.userBack(caller.user);
    const m = COMMAND.exec(text.trim());
    const {runner, tables} = this.o;
    runner.typedAt(this.fresh(caller), messageId, m !== null);
    tables.typedAt(this.fresh(caller), messageId);
    if (m) {
      // A command ends a pending ✏️ rename: the next text is a command, not the name.
      tables.cancelRename(caller.user);
      return this.command(caller, m[1]!.toLowerCase(), (m[2] ?? m[3] ?? '').trim());
    }
    // After ✏️ 改名字, the next text is the name — ahead of a move, table talk or anything else; after a typed
    // setting's button (6b: 🎨 自訂主題), it is that setting.
    if (tables.renameTyped(caller, text)) return;
    if (tables.settingTyped(caller, text)) return;
    if (runner.typed(this.fresh(caller), text, caller.lang, this.o.now())) return;
    const user = this.fresh(caller);
    if (user.active_table_id === null) {
      if (tables.isCode(text)) return tables.join(caller, text);
      if (text.normalize('NFKC').trim() === '開桌') return tables.newTable(caller);
      return this.reply(
        caller,
        messages(caller.lang).textFallback(this.o.config.tableCodeDigits),
        startButtons(caller.lang),
      );
    }
    // At an online table, the rest is table talk (04 §8); in person, people talk out loud.
    if (tables.relay(caller, text)) return;
    // What nobody reads brings the table back to the bottom, its buttons included, as `/table` does (20261225's 04 §4).
    tables.table(caller);
  }

  /** Whether this user's next text is a typed setting's value (6b: 🎨 自訂主題), which the log masks. */
  typingSetting(userId: number): boolean {
    return this.o.tables.typingSetting(userId);
  }

  /** A sticker, a photo, a voice note…: the bot reads text and buttons only. */
  nonText(caller: Caller): void {
    const seated = this.fresh(caller).active_table_id !== null;
    this.reply(
      caller,
      messages(caller.lang).nonText(),
      seated ? undefined : startButtons(caller.lang),
    );
  }

  /** A button press. Never trusted: data the bot didn't make, or a stale step, gets the "expired" popup. */
  press(caller: Caller, data: string, messageId?: number): Answer {
    this.o.tables.userBack(caller.user);
    const expired: Answer = {text: messages(caller.lang).buttonExpired()};
    const cb = decodeCallback(data);
    if (!cb) return expired;
    if (
      cb.ns === 'h' ||
      cb.ns === 'n' ||
      cb.ns === 'j' ||
      cb.ns === 'r' ||
      cb.ns === 'nm' ||
      cb.ns === 'wp' ||
      cb.ns === 'ai' ||
      cb.ns === 'rs'
    ) {
      return this.o.tables.press(caller, cb, messageId);
    }
    if (cb.ns === 'st') {
      // 🎲 開新桌, 🌐 公開牌桌, 📖 怎麼玩: the command of that name, as if typed.
      if (!isStartCommand(cb.arg)) return expired;
      this.o.tables.cancelRename(caller.user);
      this.command(caller, cb.arg, '');
      return {};
    }
    if (cb.ns === 'ad') return this.o.admin.press(caller, cb, messageId);
    if (cb.ns === 'wl') return this.atGate(caller, cb, messageId) ?? expired;
    if (cb.ns === 'dv') {
      // The owner's dev buttons (16): expired for anyone else, and wherever the dev tools are off (prod).
      return caller.owner && this.o.dev ? this.o.dev.press(caller, cb) : expired;
    }
    if (cb.ns === 'l') {
      const choice = LANG_WORDS[cb.arg];
      if (!choice) return expired;
      // The picker is settled into the choice.
      if (messageId !== undefined) {
        this.o.outbox.edit(caller.user.telegram_id, messageId, {text: `🌐 ${langLabel(choice)}`});
      }
      this.setLanguage(caller, choice);
      return {};
    }
    const user = this.fresh(caller);
    if (cb.ns === 'pk' && cb.arg === 'img') {
      // 🖼 on the role card: the picture goes to the chat (deleted again soon); the toast says where.
      const text = this.o.runner.roleImage(user, cb, caller.lang);
      return text ? {text} : expired;
    }
    if (cb.ns === 'pk') {
      const text = this.o.runner.peek(user, cb, caller.lang);
      return text ? {text: text.slice(0, 200), alert: true} : expired;
    }
    const result = this.o.runner.press(user, cb, caller.lang, this.o.now());
    if (result.kind === 'ok') return {text: result.toast};
    if (result.kind === 'rejected') return {text: result.text.slice(0, 200), alert: true};
    return expired;
  }

  private command(caller: Caller, name: string, args: string): void {
    const m = messages(caller.lang);
    const {tables} = this.o;
    switch (name) {
      case 'start': {
        // A deep link (`t.me/<bot>?start=join_4821`) joins that table (04 §3).
        const join = /^join_(\d{1,8})$/.exec(args);
        if (join) return tables.join(caller, join[1]!);
        if (args)
          this.o.log(
            `[bot] ${caller.user.telegram_id} started with payload "${args.slice(0, 64)}"`,
          );
        // At a table, the way in is that table.
        if (this.fresh(caller).active_table_id !== null) return tables.table(caller);
        return this.reply(
          caller,
          m.welcome(this.o.config.tableCodeDigits),
          startButtons(caller.lang),
        );
      }
      case 'help':
        return tables.howTo(caller);
      case 'new':
      case 'create':
      case 'open':
        return tables.newTable(caller, args || undefined);
      case 'join':
        return tables.join(caller, args);
      case 'table':
        return tables.table(caller);
      case 'leave':
        return tables.leave(caller);
      case 'role':
        return tables.role(caller);
      case 'name':
        tables.name(caller, args);
        return;
      case 'rules':
        return tables.rules(caller, args || undefined);
      case 'stats':
        return this.o.stats.stats(caller, args || undefined);
      case 'top':
        return this.o.stats.top(caller, args || undefined);
      case 'lang':
      case 'language':
        return this.language(caller, args);
      case 'go':
        return tables.go(caller);
      case 'end':
        return tables.end(caller);
      case 'kick':
        return tables.kick(caller, args);
      case 'whitelist':
        if (caller.owner) return this.whitelist(caller, args);
        break;
      case 'admin':
        if (caller.owner) return this.o.admin.command(caller, args.split(/\s+/).filter(Boolean));
        break;
      case 'dev':
        if (caller.owner && this.o.dev)
          return this.o.dev.command(caller, args.split(/\s+/).filter(Boolean));
        break;
    }
    // A command of the game the caller is playing (Werewolf's `/boom`, `/duel 5`): a move, typed.
    const user = this.fresh(caller);
    if (!isBotCommand(name) && this.o.runner.command(user, name, args, caller.lang, this.o.now())) {
      return;
    }
    // A mistyped command close to one this caller may use: say which (owner commands only to the owner, so
    // they still answer like an unknown command for anyone else).
    const meant = meantCommand(name, caller.owner, this.o.runner.commandsOf(user));
    this.reply(caller, meant ? m.didYouMean(name, meant) : m.unknownCommand());
  }

  /**
   * `/lang` (03 §11): with no argument, the language in use and three buttons — 繁體中文, English, follow Telegram;
   * with one (`/lang en`, `/lang 中文`, `/lang auto`), the switch at once.
   */
  private language(caller: Caller, args: string): void {
    const m = messages(caller.lang);
    if (!args) {
      const data = (arg: string) => encodeCallback({ns: 'l', code: '0', step: 0, arg});
      this.o.outbox.send(caller.user.telegram_id, {
        text: m.langNow(caller.user.lang === 'zh' || caller.user.lang === 'en'),
        buttons: [
          [
            {label: langLabel('zh'), data: data('zh')},
            {label: langLabel('en'), data: data('en')},
          ],
          [{label: m.langAutoButton(), data: data('auto')}],
        ],
      });
      return;
    }
    const choice = LANG_WORDS[args.normalize('NFKC').trim().toLowerCase()];
    if (!choice) return this.reply(caller, m.langUsage());
    this.setLanguage(caller, choice);
  }

  /**
   * Store the choice (`users.lang`, which wins over the client's language; null follows it again), confirm in the
   * new language, and redraw the user's table — the lobby card, or the game's — in it.
   */
  private setLanguage(caller: Caller, choice: 'zh' | 'en' | 'auto'): void {
    const {store, config} = this.o;
    const id = caller.user.telegram_id;
    const lang = choice === 'auto' ? null : choice;
    store.users.setLang(id, lang, this.o.now());
    const now = langFor(lang, caller.user.language_code, config.defaultLang);
    this.o.log(`[bot] ${id} language: ${choice}`);
    this.o.outbox.send(id, {text: messages(now).langSet(lang !== null)});
    this.o.tables.languageChanged(this.fresh(caller));
  }

  /** The owner's `/whitelist` (P0, access.ts). The approved user is told too, best effort. */
  private whitelist(caller: Caller, args: string): void {
    const outcome = whitelistCommand(
      {config: this.o.config, store: this.o.store},
      caller.user.telegram_id,
      args.split(/\s+/).filter(Boolean),
      caller.lang,
      this.o.now(),
    );
    this.o.outbox.send(caller.user.telegram_id, outcome.reply);
    if (outcome.waiting) this.o.outbox.send(caller.user.telegram_id, outcome.waiting);
    // Best effort: someone who never started the bot can't be messaged (the outbox logs the 403).
    if (outcome.notify) this.o.outbox.send(outcome.notify.telegramId, outcome.notify.reply);
  }

  /** ✅ or ✖️ under somebody who isn't let in: the owner's only, expired for anyone else. */
  private atGate(caller: Caller, cb: CallbackData, messageId?: number): Answer | undefined {
    if (!caller.owner) return undefined;
    const ownerId = caller.user.telegram_id;
    const done = gatePress(
      {config: this.o.config, store: this.o.store},
      ownerId,
      cb,
      caller.lang,
      this.o.now(),
    );
    if (!done) return undefined;
    if (messageId !== undefined) this.o.outbox.edit(ownerId, messageId, done.message);
    if (done.notify) this.o.outbox.send(done.notify.telegramId, done.notify.reply);
    return done.answer;
  }

  /** The caller's row as it is now (a handler may have changed their table). */
  private fresh(caller: Caller) {
    return this.o.store.users.get(caller.user.telegram_id) ?? caller.user;
  }

  private reply(caller: Caller, text: string, buttons?: UiButton[][]): void {
    this.o.outbox.send(caller.user.telegram_id, {text, ...(buttons ? {buttons} : {})});
  }
}

/** A language's name in that language: a reader who can't read the current one still finds theirs. */
function langLabel(choice: 'zh' | 'en' | 'auto'): string {
  if (choice === 'zh') return '繁體中文';
  if (choice === 'en') return 'English';
  return 'Telegram';
}
