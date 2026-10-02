import {whitelistCommand} from './access.js';
import type {Answer, Caller} from './caller.js';
import type {BotConfig} from './config.js';
import type {DevTools} from './dev/tools.js';
import type {Log} from './log.js';
import type {GameRunner} from './runtime/runner.js';
import type {Store} from './store/database.js';
import type {TableService} from './tables/service.js';
import {messages} from './telegram/i18n.js';
import {decodeCallback} from './transport/callback.js';
import type {Outbox} from './transport/outbox.js';

export interface AppOptions {
  config: BotConfig;
  store: Store;
  outbox: Outbox;
  runner: GameRunner;
  tables: TableService;
  /** Only outside prod (see dev/). */
  dev?: DevTools | undefined;
  log: Log;
  now: () => number;
}

/** A command as typed: `/join 4821`, `/start@BoardlessTestBot join_4821`. */
const COMMAND = /^\/([A-Za-z0-9_]{1,32})(?:@[A-Za-z0-9_]+)?(?:\s+([\s\S]*))?$/;

/**
 * Everything a player can send, routed — grammY-free (01 §4.6), so the Telegram adapter and the console drive the
 * very same paths. Text: a command, typed input the player's game reads (`1`, `1 3 4`), a bare table code, `開桌`;
 * buttons: the bot's own (`h:`, `n:`, `pk:`) or a game prompt's. Every answer goes out through the outbox; a button
 * press also returns its popup. Owner-only commands answer exactly like an unknown command for anyone else.
 */
export class BoardlessApp {
  constructor(private readonly o: AppOptions) {}

  /** A text message (commands included). */
  text(caller: Caller, text: string): void {
    this.o.tables.userBack(caller.user);
    const m = COMMAND.exec(text.trim());
    if (m) return this.command(caller, m[1]!.toLowerCase(), (m[2] ?? '').trim());
    const {runner, tables} = this.o;
    if (runner.typed(this.fresh(caller), text, caller.lang, this.o.now())) return;
    const user = this.fresh(caller);
    if (user.active_table_id === null) {
      if (tables.isCode(text)) return tables.join(caller, text);
      if (text.normalize('NFKC').trim() === '開桌') return tables.newTable(caller);
      return this.reply(caller, messages(caller.lang).textFallback());
    }
    this.reply(caller, messages(caller.lang).textAtTable());
  }

  /** A sticker, a photo, a voice note…: the bot reads text and buttons only. */
  nonText(caller: Caller): void {
    this.reply(caller, messages(caller.lang).nonText());
  }

  /** A button press. Never trusted: data the bot didn't make, or a stale step, gets the "expired" popup. */
  press(caller: Caller, data: string, messageId?: number): Answer {
    this.o.tables.userBack(caller.user);
    const expired: Answer = {text: messages(caller.lang).buttonExpired()};
    const cb = decodeCallback(data);
    if (!cb) return expired;
    if (cb.ns === 'h' || cb.ns === 'n') return this.o.tables.press(caller, cb, messageId);
    const user = this.fresh(caller);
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
        return this.reply(caller, m.welcome());
      }
      case 'help':
        return this.reply(caller, m.help());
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
      case 'history':
        return tables.history(caller);
      case 'name':
        return tables.name(caller, args);
      case 'rules':
        return tables.rules(caller, args || undefined);
      case 'go':
        return tables.go(caller);
      case 'end':
        return tables.end(caller);
      case 'kick':
        return tables.kick(caller, args);
      case 'whitelist':
        if (caller.owner) return this.whitelist(caller, args);
        break;
      case 'dev':
        if (caller.owner && this.o.dev)
          return this.o.dev.command(caller, args.split(/\s+/).filter(Boolean));
        break;
    }
    this.reply(caller, m.unknownCommand());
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
    // Best effort: someone who never started the bot can't be messaged (the outbox logs the 403).
    if (outcome.notify) this.o.outbox.send(outcome.notify.telegramId, outcome.notify.reply);
  }

  /** The caller's row as it is now (a handler may have changed their table). */
  private fresh(caller: Caller) {
    return this.o.store.users.get(caller.user.telegram_id) ?? caller.user;
  }

  private reply(caller: Caller, text: string): void {
    this.o.outbox.send(caller.user.telegram_id, {text});
  }
}
