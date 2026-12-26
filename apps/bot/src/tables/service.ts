import {randomInt} from 'node:crypto';
import type {News} from '@boardless/ai-protocol';
import type {DevStance, GameDef, GameRegistry, Lang, Mode} from '@boardless/engine';
import {AiLobby} from '../ai/lobby.js';
import type {AiProfiles} from '../ai/profiles.js';
import type {Answer, Caller} from '../app/caller.js';
import type {BotConfig} from '../config.js';
import {messages} from '../copy/i18n.js';
import {DevLobby} from '../dev/lobby.js';
import type {DevPrefs} from '../dev/prefs.js';
import {errorText, type Log} from '../log.js';
import {hostIdle, nameless, tableContext, type TableContext} from '../runtime/context.js';
import type {GameEnd, GameRunner} from '../runtime/runner.js';
import type {Scheduler} from '../runtime/scheduler.js';
import type {Store} from '../store/database.js';
import type {TableRow} from '../store/tables.js';
import {displayName, type UserRow} from '../store/users.js';
import type {CallbackData} from '../transport/callback.js';
import type {Outbox} from '../transport/outbox.js';
import type {WordPairs} from '../words/pairs.js';
import {Ratings} from '../words/ratings.js';
import {GameChange} from './change.js';
import {tableCopy} from './copy.js';
import {newTableButtons, pickedMode} from './entry.js';
import {HostPowers} from './host.js';
import {lobbyCard, settingsIssues, settingsSummary} from './lobby.js';
import {Menus} from './menus.js';
import {Names} from './names.js';
import {TableParts, type Seated} from './shared.js';
import {Talk} from './talk.js';

export {carrySettings} from './menus.js';

export interface TableServiceOptions {
  config: Pick<
    BotConfig,
    'tableCodeDigits' | 'tableIdleCloseMinutes' | 'gameIdleAbortHours' | 'defaultLang'
  >;
  store: Store;
  games: GameRegistry;
  outbox: Outbox;
  runner: GameRunner;
  scheduler: Scheduler;
  log: Log;
  /** A random table code of `digits` digits; crypto-random by default (the tests pass their own). */
  code?: (digits: number) => string;
  /** The order an online table's seats are shuffled into; crypto-random by default. */
  shuffle?: <T>(items: readonly T[]) => T[];
  /**
   * The owner's dev tools (16): their preferences — a pinned role per game, Werewolf's 矛盾, 🔮 透視 — which their own
   * lobby card shows (🧪) and every new deal takes. Given only with the dev tools on (never in prod).
   */
  dev?: {owner: number; prefs: DevPrefs};
  /** 誰是臥底's word pairs (P6): a finished game's pair, rated 👍 / 👎 on the post-game card by those who played it. */
  words?: WordPairs;
  /**
   * What this bot offers that a setting may need (a `SettingField`'s `needs`; 6b: `llm`, the local LLMs, for
   * 誰是臥底's custom theme). A field whose need is missing is left out and read as its default.
   */
  capabilities?: ReadonlySet<string>;
  /**
   * Table talk an AI seat may hear (N6b): news for its next request — `person` when a person spoke, which lets an AI
   * seat's answer say something unprompted (Q85).
   */
  onAiTalk?: (gameId: number, seat: number, news: News, person: boolean) => void;
  /**
   * AI players (N6b), with an AI service: the AI profiles it offers (cached), the cap on AI seats across the bot
   * (`AI_MAX_SEATS`) and the owner's switch (`/admin ai`). Absent: no AI players, and no 🤖 on any card.
   */
  ai?: {profiles: AiProfiles; maxSeats: number; enabled: () => boolean};
}

/**
 * Tables and the lobby (04): codes, joining (by `/join`, a bare code or a deep link), leaving, the host's powers
 * (settings, clockwise seats, lock, kick, host transfer, start, end, rematch, close), the live lobby card, idle
 * closing, and **one active table per user** (`users.active_table_id`, set and cleared in the same transaction as
 * the seat, 03 §9). Games themselves run in the {@link GameRunner}. Everything here is synchronous; messages go out
 * through the outbox afterwards.
 *
 * This class is the facade: tables, joins, leaving, the start and its preparation, the end, closing, the sweep, the
 * presses and the runner's hooks. The rest is in its parts (05 §4, N4), built here around one shared context
 * ({@link TableParts}): `menus.ts` (the host's menus and the pickers), `change.ts` (🎮: another game at the same
 * table), `host.ts` (kick, transfer, claim, 🔔, ⏭️), `talk.ts`, `names.ts`, and outside `tables/` `dev/lobby.ts` and
 * `words/ratings.ts`.
 */
export class TableService {
  /** Tables whose start waits for its content (6b: a custom theme's batch from the LLMs), in memory. */
  private readonly preparing = new Set<number>();
  /**
   * The game each table's host has had their one buzz for (20261225's Q6): enough friends joined to start it. In memory;
   * a start or a close forgets it.
   */
  private readonly toldEnough = new Map<number, string>();
  /** The owner's maintenance mode (/admin pause): no new tables, no new games. In memory: a restart ends it. */
  private paused = false;
  private botUsername: string | undefined;
  private readonly code: (digits: number) => string;
  /** The shared context and the parts (05 §4): each part reaches the others through it. */
  private readonly rt: TableParts;

  constructor(private readonly o: TableServiceOptions) {
    this.rt = new TableParts(o, this);
    this.rt.names = new Names(this.rt);
    this.rt.talk = new Talk(this.rt);
    this.rt.ratings = new Ratings(this.rt);
    this.rt.host = new HostPowers(this.rt);
    this.rt.menus = new Menus(this.rt);
    this.rt.change = new GameChange(this.rt);
    this.rt.devLobby = new DevLobby(this.rt);
    this.rt.aiLobby = new AiLobby(this.rt);
    this.code = o.code ?? ((digits) => String(randomInt(10 ** (digits - 1), 10 ** digits)));
  }

  /** The bot's username (from getMe), for invite links. */
  setBotUsername(username: string | undefined): void {
    this.botUsername = username;
  }

  /** Whether a typed text is a table code (a bare `4821` joins, 04 §2). */
  isCode(text: string): boolean {
    return new RegExp(`^\\d{${this.o.config.tableCodeDigits}}$`).test(
      text.normalize('NFKC').trim(),
    );
  }

  /** The invite deep link (`start=join_4821`, 04 §3), once the bot knows its username. */
  inviteLink(code: string): string | undefined {
    return this.botUsername ? `https://t.me/${this.botUsername}?start=join_${code}` : undefined;
  }

  // --- commands ------------------------------------------------------------------------------------------------

  /** Maintenance mode (the owner's /admin pause): no new tables or games, while those in progress go on. */
  setPaused(on: boolean): void {
    this.paused = on;
  }

  isPaused(): boolean {
    return this.paused;
  }

  /** Whether a table's start waits for its content (6b: a custom theme's batch): the game is about to begin. */
  isPreparing(tableId: number): boolean {
    return this.preparing.has(tableId);
  }

  /** The owner's /admin end: close a table by its code (its game ends), audited. False when there is none. */
  adminClose(code: string, by: number): boolean {
    const table = this.o.store.tables.openByCode(code);
    if (!table) return false;
    this.o.store.audit.record({action: 'admin_close', telegramId: by, detail: code}, this.rt.now());
    this.close(table, 'admin_closed');
    return true;
  }

  /**
   * `/new [game]`: 🎲 開新桌's page without a name; otherwise a new lobby with the caller as host. The host of an open table
   * is asked instead, between games: another game at that table, or that one closed and another opened (20261225's
   * 04 §1). One table per user holds either way.
   */
  newTable(caller: Caller, name?: string): void {
    const copy = tableCopy(caller.lang);
    const seated = this.rt.seated(caller.user);
    if (seated && !this.hostsBetweenGames(caller, seated)) {
      return this.rt.reply(caller, copy.alreadySeated(seated.table.code));
    }
    if (this.paused) return this.rt.reply(caller, copy.maintenance());
    if (this.o.games.list().length === 0) return this.rt.reply(caller, copy.noGames());
    const game = name ? this.o.games.resolve(name) : undefined;
    if (name && !game) this.rt.reply(caller, copy.unknownGame(name));
    if (seated) return this.rt.change.ask(caller, seated.table, game);
    if (game) this.create(caller, game);
    else this.rt.menus.picker(caller);
  }

  /** Whether this is the host's own table with no game on: they may change its game, or close it for another. */
  private hostsBetweenGames(caller: Caller, {table}: Seated): boolean {
    return this.rt.isHost(caller, table) && table.status !== 'playing';
  }

  /** `/join <code>`, a bare code, or a deep link's `join_<code>`; `/join` alone lists the public tables. */
  join(caller: Caller, raw: string): void {
    const copy = tableCopy(caller.lang);
    const code = raw.normalize('NFKC').trim();
    if (code === '') return this.rt.menus.publicTables(caller);
    if (!/^\d{1,8}$/.test(code)) return this.rt.reply(caller, copy.joinUsage());
    const id = caller.user.telegram_id;
    const seated = this.rt.seated(caller.user);
    if (seated) {
      if (seated.table.code === code) return this.table(caller);
      return this.rt.reply(caller, copy.alreadySeated(seated.table.code));
    }
    const table = this.o.store.tables.openByCode(code);
    const game = table && this.o.games.get(table.game_type);
    if (!table || !game) return this.rt.reply(caller, copy.tableNotFound(code));
    if (table.status === 'playing') return this.rt.reply(caller, copy.tablePlaying(code));
    if (table.locked) return this.rt.reply(caller, copy.tableLocked(code));
    const count = this.o.store.seats.list(table.id).length;
    if (count >= game.module.players.max) {
      return this.rt.reply(caller, copy.tableFull(code, game.module.players.max));
    }
    const now = this.rt.now();
    const {store} = this.o;
    store.transaction(() => {
      store.seats.addHuman(table.id, id, now);
      store.users.setActiveTable(id, table.id);
      store.tables.bumpStep(table.id, now);
    });
    this.o.log(`[table] ${code} ${id} joined (${count + 1})`);
    this.rt.menus.seatsChanged(table.id);
    this.refreshLobby(table.id, {fresh: id});
    // Every card shows who joined. The host's phone buzzes once, for the friend who makes them enough to start (Q6).
    const {min} = game.module.players;
    if (count + 1 === min && this.toldEnough.get(table.id) !== table.game_type) {
      this.toldEnough.set(table.id, table.game_type);
      this.tellHost(table.id, id, (c) => c.enoughPlayers(min));
    }
  }

  /** Table talk at an online table (04 §8): relayed, never stored or logged. False when not at an online table. */
  relay(caller: Caller, text: string): boolean {
    return this.rt.talk.relay(caller, text);
  }

  /** An AI seat's words (N6b), relayed like a person's on the channel its request named. False when not relayed. */
  aiSay(tableId: number, seat: number, text: string, channel: string): boolean {
    return this.rt.talk.aiSay(tableId, seat, text, channel);
  }

  /** `/table`: the lobby card again, or during a game the board and the open prompts, at the bottom. */
  table(caller: Caller): void {
    const seated = this.rt.seated(caller.user);
    if (!seated) return this.rt.notSeated(caller);
    if (seated.table.status === 'playing') {
      this.o.runner.resend(seated.table.id, caller.user.telegram_id);
      return;
    }
    this.bringCard(seated.table.id, caller.user.telegram_id);
  }

  /** 📖 怎麼玩 (`/help`). */
  howTo(caller: Caller): void {
    this.rt.menus.howTo(caller);
  }

  /** `/leave`: straight away in a lobby; during a game, after a confirmation (04 §9). */
  leave(caller: Caller): void {
    const copy = tableCopy(caller.lang);
    const seated = this.rt.seated(caller.user);
    if (!seated) return this.rt.notSeated(caller);
    if (seated.table.status === 'playing') {
      // Asked on the game's card, where there is one.
      if (this.o.runner.turnCard(seated.table.id, caller.user.telegram_id, 'leave')) return;
      return this.rt.confirm(
        caller,
        seated.table,
        copy.confirmLeave(),
        copy.confirmLeaveButton(),
        'leaveok',
      );
    }
    this.remove(seated, 'left');
  }

  /** Text after ✏️ 改名字: the name, if the press is recent. True when the text was taken (as a name, or refused). */
  renameTyped(caller: Caller, text: string): boolean {
    return this.rt.names.renameTyped(caller, text);
  }

  /** A command was sent instead of a name: the ✏️ press is forgotten — and a typed setting's button too (6b). */
  cancelRename(user: UserRow): void {
    this.rt.names.forget(user.telegram_id);
    this.rt.menus.forgetTyping(user.telegram_id);
  }

  /** `/name <nickname>`: the name shown at tables; `/name` alone shows the current one with ✏️ 改名字. */
  name(caller: Caller, text: string): 'set' | 'invalid' | 'usage' {
    return this.rt.names.name(caller, text);
  }

  /** Whether this user's next text is a typed setting's value (6b): the log masks it, like table talk. */
  typingSetting(userId: number): boolean {
    return this.rt.menus.typingSetting(userId);
  }

  /** Text after a typed setting's button (6b: 🎨 自訂主題): its value, if recent. True when the text was taken. */
  settingTyped(caller: Caller, text: string): boolean {
    return this.rt.menus.settingTyped(caller, text);
  }

  /**
   * `/rules [game]`: a game's rules (with the table's settings when seated at one); without a name away from a
   * table, a button per game, like `/new`'s picker.
   */
  rules(caller: Caller, name?: string): void {
    const copy = tableCopy(caller.lang);
    const seated = this.rt.seated(caller.user);
    const atTable = seated ? this.o.games.get(seated.table.game_type) : undefined;
    const game = name ? this.o.games.resolve(name) : atTable;
    if (name && !game) {
      this.rt.reply(caller, copy.unknownGame(name));
    }
    if (!game) return this.rt.menus.rulesPicker(caller);
    this.showRules(caller, game);
  }

  /** A game's rules, with the table's settings and what they come to when the caller sits at a table of it. */
  private showRules(caller: Caller, game: GameDef): void {
    const copy = tableCopy(caller.lang);
    const seated = this.rt.seated(caller.user);
    const atTable = seated ? this.o.games.get(seated.table.game_type) : undefined;
    let text = game.ui.rules(caller.lang);
    if (seated && atTable === game) {
      const settings = this.rt.settingsOf(seated.table, game);
      const players = this.o.store.seats.list(seated.table.id).length;
      text += copy.tableSettings(
        [
          settingsSummary(game, settings, caller.lang, this.o.capabilities),
          ...(game.ui.lobby?.(settings, players, caller.lang, true) ?? []),
        ].join('\n'),
      );
    }
    this.rt.reply(caller, text);
  }

  /** `/role`: the role card again (spoilered, protected), at the bottom of the chat. */
  role(caller: Caller): void {
    const copy = tableCopy(caller.lang);
    const seated = this.rt.seated(caller.user);
    if (!seated) return this.rt.notSeated(caller);
    if (!this.o.runner.role(seated.table.id, caller.user.telegram_id)) {
      this.rt.reply(caller, copy.noGameNow());
    }
  }

  /** The post-game card's 📜: the record of the table's last game (04 §11; `/history` until P7). */
  history(caller: Caller): void {
    const copy = tableCopy(caller.lang);
    const seated = this.rt.seated(caller.user);
    if (!seated) return this.rt.notSeated(caller);
    if (!this.o.runner.history(seated.table.id, caller.user.telegram_id, caller.lang)) {
      this.rt.reply(caller, copy.noHistory());
    }
  }

  /** `/go`: the typed fallback for ▶️ (start, or rematch at a finished table). */
  go(caller: Caller): void {
    const seated = this.rt.seated(caller.user);
    if (!seated) return this.rt.notSeated(caller);
    const problem = this.start(caller, seated);
    if (problem) this.rt.reply(caller, problem);
  }

  /** `/end`: the typed fallback for the board's 🏁 (with the same confirmation). */
  end(caller: Caller): void {
    const copy = tableCopy(caller.lang);
    const seated = this.rt.seated(caller.user);
    if (!seated) return this.rt.notSeated(caller);
    if (!this.rt.isHost(caller, seated.table)) return this.rt.reply(caller, copy.hostOnly());
    if (seated.table.status === 'playing') {
      if (this.o.runner.turnCard(seated.table.id, caller.user.telegram_id, 'end')) return;
      return this.rt.confirm(
        caller,
        seated.table,
        copy.confirmEndGame(),
        copy.confirmEndButton(),
        'endok',
      );
    }
    this.rt.confirm(
      caller,
      seated.table,
      copy.confirmCloseTable(),
      copy.confirmCloseButton(),
      'closeok',
    );
  }

  /** `/kick <seat>`: the typed fallback for 👥 → 👢 (lobby only). */
  kick(caller: Caller, arg: string): void {
    const copy = tableCopy(caller.lang);
    const seated = this.rt.seated(caller.user);
    if (!seated) return this.rt.notSeated(caller);
    const problem = this.rt.host.kickSeat(caller, seated, Number(arg.normalize('NFKC').trim()));
    if (problem) this.rt.reply(caller, problem);
  }

  // --- buttons ---------------------------------------------------------------------------------------------------

  /**
   * A press on one of the bot's own buttons: 🎲 開新桌's page (`n:`), the rules picker (`r:`), a public table from
   * `/join`'s list (`j:`), or a table/host action (`h:`).
   */
  press(caller: Caller, cb: CallbackData, messageId?: number): Answer {
    const copy = tableCopy(caller.lang);
    const expired: Answer = {text: messages(caller.lang).buttonExpired()};
    if (cb.ns === 'nm') {
      // ✏️ 改名字: the next text this player sends is the name (a command cancels it).
      if (cb.arg !== 'edit') return expired;
      this.rt.names.ask(caller);
      return {};
    }
    if (cb.ns === 'wp') return this.rt.ratings.ratePair(caller, cb);
    if (cb.ns === 'ai') return this.rt.aiLobby.press(caller, cb);
    if (cb.ns === 'r') {
      // The picker stays: another game's rules are one tap away.
      const game = this.o.games.get(cb.arg);
      if (!game) return expired;
      this.showRules(caller, game);
      return {};
    }
    if (cb.ns === 'j') {
      // The table the list showed — its id rides in the step, since a code is reused once a table closes — and
      // still public: one made private since needs its code again.
      const listed = this.o.store.tables.openByCode(cb.code);
      if (!listed || listed.id !== cb.step) return expired;
      if (!listed.public) return {text: copy.tableNotPublic(), alert: true};
      this.join(caller, cb.code);
      return {};
    }
    if (cb.ns === 'n') {
      const mode = pickedMode(cb.step);
      if (cb.arg === '' && mode && messageId !== undefined) {
        this.rt.menus.pickerMode(caller, mode, messageId);
        return {};
      }
      const game = this.o.games.get(cb.arg);
      if (!game) return expired;
      const seated = this.rt.seated(caller.user);
      if (seated && this.hostsBetweenGames(caller, seated)) {
        // A page from before this table: `/new` with that game.
        this.newTable(caller, game.module.id);
        return {};
      }
      if (seated) return {text: copy.alreadySeated(seated.table.code), alert: true};
      if (this.create(caller, game, mode) && messageId !== undefined) {
        // The table's card says it all: the page it came from goes.
        this.o.outbox.delete(caller.user.telegram_id, messageId);
      }
      return {};
    }
    const seated = this.rt.seated(caller.user);
    if (!seated || seated.table.code !== cb.code) return expired;
    const {table} = seated;
    const chatId = caller.user.telegram_id;
    // An answered question goes: what it did shows on the board, the card or a message of its own, and a "好的。"
    // left behind for every ⏭️ was one more message per phase (the owner's live check, 2026-10-05). A cancel says so
    // in a popup.
    const settle = (toast?: string): Answer => {
      if (messageId !== undefined) this.o.outbox.delete(chatId, messageId);
      return toast === undefined ? {} : {text: toast};
    };
    // Confirmations answer a question the bot asked: they check the table's state, not the step (a game's phase
    // may well have moved on while the player was reading).
    switch (cb.arg) {
      case 'no':
        return settle(copy.cancelled());
      case 'leaveok':
        this.remove(seated, 'left');
        return settle();
      case 'leaveyes':
        // Asked on the game's card, which goes with the seat.
        this.remove(seated, 'left');
        return {};
      case 'cm':
      case 'cb':
        // ⋯ on a game's card, and the way back from it or from a question asked there: whatever the step.
        this.o.runner.turnCard(table.id, chatId, cb.arg === 'cm' ? 'more' : null);
        return {};
      case 'endok':
        if (!this.rt.isHost(caller, table)) return {text: copy.hostOnly(), alert: true};
        if (table.status === 'playing') {
          const gameId = this.o.runner.gameOf(table.id);
          if (gameId !== undefined) this.o.runner.abort(gameId, 'host_ended', this.rt.now());
        }
        return settle();
      case 'closeok':
        if (!this.rt.isHost(caller, table)) return {text: copy.hostOnly(), alert: true};
        this.close(table, 'host_closed');
        return settle();
      case 'closeyes':
        // The same answer asked on the host's card (no message of its own to delete): closing retires the card.
        if (!this.rt.isHost(caller, table)) return {text: copy.hostOnly(), alert: true};
        this.close(table, 'host_closed');
        return {};
      case 'endyes':
        // 🏁 結束本局 asked on the host's board (the owner's check, 2026-10-11): the end retires the board.
        if (!this.rt.isHost(caller, table)) return {text: copy.hostOnly(), alert: true};
        if (table.status === 'playing') {
          const gameId = this.o.runner.gameOf(table.id);
          if (gameId !== undefined) this.o.runner.abort(gameId, 'host_ended', this.rt.now());
        }
        return {};
      case 'endno':
        this.o.runner.askEnd(table.id, chatId, false);
        return {text: copy.cancelled()};
      case 'hist':
        // A record doesn't go stale with the seats: anyone at the table, whatever the step.
        this.history(caller);
        return {};
      case 'claim':
        // Answered by state too: whether the host is still quiet now, whatever the card showed.
        return this.rt.host.claimHost(caller, seated);
      case 'ready':
        // ▶️ on a new game's role card: a fast leader may already have moved the phase on.
        this.o.runner.ready(table.id, chatId);
        return {};
      case 'outro':
        // ▶️ 看復盤 on a finished game's result: the review and the post-game card, now.
        this.o.runner.outroReady(table.id, chatId, 'result');
        return {};
      case 'outro2':
        // ▶️ 繼續 on the review: the post-game card, now.
        this.o.runner.outroReady(table.id, chatId, 'review');
        return {};
      case 'rec':
      case 'sec':
        // 📜 on a game's card, or 📜 / ⬅️ on the last section: the record or the game, in place, whatever the step.
        this.o.runner.showRecord(table.id, chatId, cb.arg === 'rec');
        return {};
      case 'rvrec':
      case 'rvback':
        // 📜 / ⬅️ on a finished game's review (Q28, in place of /history): until the table moves on.
        return this.o.runner.showReviewRecord(table.id, chatId, cb.arg === 'rvrec') ? {} : expired;
    }
    // 🚪 on the host's board or behind their card's ⋯ (Q22): `out<N>` asks, `outok<N>` (in a message) and `outyes<N>`
    // (on the card) take the seat out — answered by state (whether it can still be taken out), since the phase may well
    // have moved on while the host read the question.
    const out = /^out(ok|yes)?(\d{1,2})$/.exec(cb.arg);
    if (out?.[1]) {
      if (!this.rt.isHost(caller, table)) return {text: copy.hostOnly(), alert: true};
      const {ok} = this.o.runner.removeSeat(table.id, Number(out[2]), this.rt.now());
      if (out[1] === 'yes') return ok ? {} : expired;
      return ok ? settle() : settle(expired.text);
    }
    // `/new`'s question at the host's own table (20261225's 04 §1): `qg_<game>` changes its game, `qn` or `qn_<game>`
    // closes it and opens another. A refusal leaves the question where it is.
    const asked = /^q(g|n)(?:_(.+))?$/.exec(cb.arg);
    if (asked) {
      if (!this.rt.isHost(caller, table)) return {text: copy.hostOnly(), alert: true};
      if (table.status === 'playing') return {text: copy.notInLobby(), alert: true};
      const game = asked[2] === undefined ? undefined : this.o.games.get(asked[2]);
      if (asked[1] === 'g') {
        if (!game) return expired;
        const answer = this.rt.change.to(caller, table, game, {fresh: true});
        return answer.alert ? answer : settle(answer.text);
      }
      // Never close a table for one that can't be opened.
      if (this.paused) return {text: copy.maintenance(), alert: true};
      settle();
      this.close(table, 'host_closed');
      this.newTable(caller, game?.module.id);
      return {};
    }
    // ⏭️'s question is about the phase it was asked in: once that has moved on, the question goes, with the popup.
    if (cb.step !== table.step) return cb.arg === 'skipok' ? settle(expired.text) : expired;
    if (cb.arg === 'leave') {
      this.leave(caller);
      return {};
    }
    if (!this.rt.isHost(caller, table)) return {text: copy.hostOnly(), alert: true};
    if (cb.arg === 'end') {
      // Asked on the board itself (the owner's check, 2026-10-11: a question sent as a new message went unseen, and
      // 🏁 was pressed five times); the typed /end still asks in a message.
      if (!this.o.runner.askEnd(table.id, chatId, true)) this.end(caller);
      return {};
    }
    if (cb.arg === 'remind') {
      const answer = this.rt.host.remind(table, caller.lang);
      this.o.runner.turnCard(table.id, chatId, null);
      return answer;
    }
    if (out) {
      const seatNo = Number(out[2]);
      if (!this.o.runner.removable(table.id).includes(seatNo)) return expired;
      if (this.o.runner.turnCard(table.id, chatId, `out${seatNo}`)) return {};
      const info = tableContext(this.o.store, table.id, this.o.config.defaultLang).infos.find(
        (i) => i.seat === seatNo,
      );
      const label = copy.seat(seatNo, info?.name ?? '');
      this.rt.confirm(
        caller,
        table,
        copy.confirmRemove(label),
        copy.confirmRemoveButton(),
        `outok${seatNo}`,
      );
      return {};
    }
    if (cb.arg === 'skip' || cb.arg === 'skipok' || cb.arg === 'skipyes') {
      // A phase with a grace (Werewolf's night) can't be cut short at once (Q21): the popup says when.
      const early = this.rt.host.skipTooSoon(table, caller.lang);
      if (early) return {text: early, alert: true};
    }
    if (cb.arg === 'skip') {
      // ⏭️ asks first, saying what the defaults will do; the answer carries this step, so a phase that moves on
      // meanwhile makes it stale.
      const text = this.o.runner.skipText(table.id, chatId, caller.lang);
      if (!text) return {text: copy.reminded(0)};
      if (this.o.runner.turnCard(table.id, chatId, 'skip')) return {};
      this.rt.confirm(caller, table, text, copy.confirmSkipButton(), 'skipok');
      return {};
    }
    if (cb.arg === 'skipyes') {
      // Asked on the host's card: the game is back on it, whatever the skip does.
      this.o.runner.turnCard(table.id, chatId, null);
      return this.o.runner.skip(table.id, cb.step, this.rt.now()).ok ? {} : expired;
    }
    if (cb.arg === 'skipok') {
      return this.o.runner.skip(table.id, cb.step, this.rt.now()).ok
        ? settle()
        : settle(expired.text);
    }
    if (cb.arg === 'close' && table.status === 'playing') {
      // A card left from before the game: the question in a message, as `/close` asks it.
      this.rt.confirm(
        caller,
        table,
        copy.confirmCloseTable(),
        copy.confirmCloseButton(),
        'closeok',
      );
      return {};
    }
    if (table.status === 'playing') return {text: copy.notInLobby(), alert: true};
    return this.rt.menus.lobbyAction(caller, seated, cb.arg) ?? expired;
  }

  // --- the system ------------------------------------------------------------------------------------------------

  /**
   * Close idle tables (TABLE_IDLE_CLOSE_MINUTES) and end abandoned games (GAME_IDLE_ABORT_HOURS), each with a
   * notice. The bot runs it every minute; history stays in the database.
   */
  sweep(): {closed: number} {
    const now = this.rt.now();
    const {store, config} = this.o;
    const idle = [
      ...store.tables.idle(['lobby', 'finished'], now - config.tableIdleCloseMinutes * 60_000),
      ...store.tables.idle(['playing'], now - config.gameIdleAbortHours * 3_600_000),
    ];
    for (const table of idle) this.close(table, 'idle');
    return {closed: idle.length};
  }

  /** A game ended (finished, or ended early): seats that left go, and everyone gets the post-game card. */
  onGameEnded(end: GameEnd): void {
    if (end.aborted === 'table_closed') return;
    const {store} = this.o;
    const table = store.tables.get(end.tableId);
    if (!table || table.status === 'closed') return;
    const gone = store.seats.list(table.id).filter((s) => s.status === 'left');
    if (gone.length > 0) {
      store.transaction(() => {
        // Highest first, so the numbers still to remove don't move.
        for (const seat of gone.reverse()) store.seats.remove(table.id, seat.seat_no);
        store.tables.bumpStep(table.id, this.rt.now());
      });
    }
    this.rt.menus.seatsChanged(table.id);
    // A chat still on the result (the runner's outro) gets its card when that ends: `outroDone`.
    this.refreshLobby(table.id, {fresh: 'all'});
  }

  /** A chat's outro ended (▶️ or the timer): its post-game card, at the bottom, unpinned like everyone's. */
  outroDone(tableId: number, chatId: number): void {
    this.refreshLobby(tableId, {fresh: 'all', only: chatId});
  }

  /**
   * The user switched language (`/lang`): their own table view is drawn again in it — the board and the open prompts
   * during a game, the lobby card otherwise. Everyone else's chat stays as it is.
   */
  languageChanged(user: UserRow): void {
    const seated = this.rt.seated(user);
    if (!seated) return;
    if (seated.table.status === 'playing') {
      this.o.runner.resync(seated.table.id, {chatId: user.telegram_id});
    } else {
      this.refreshLobby(seated.table.id);
    }
  }

  /** The outbox got a 403 from a chat: the user blocked the bot. Their seat shows 📵 and the host is told. */
  onBlocked(chatId: number): void {
    const {store} = this.o;
    const now = this.rt.now();
    store.users.markUnreachable(chatId, now);
    const user = store.users.get(chatId);
    const seated = user && this.rt.seated(user);
    if (!seated || seated.seat.status !== 'active') return;
    store.seats.setStatus(seated.table.id, seated.seat.seat_no, 'unreachable', now);
    this.o.log(`[table] ${seated.table.code} seat ${seated.seat.seat_no} unreachable (403)`);
    const label = (lang: Lang) => tableCopy(lang).seat(seated.seat.seat_no, displayName(user));
    const card = this.o.runner.onCard(seated.table.id);
    this.tellHost(seated.table.id, chatId, (c, lang) => c.seatUnreachable(label(lang), card));
    this.redraw(seated.table.id);
  }

  /** A user wrote again: if their seat was unreachable, it is active again and their chat catches up. */
  userBack(user: UserRow): void {
    if (user.active_table_id === null) return;
    const seat = this.o.store.seats.ofUser(user.active_table_id, user.telegram_id);
    if (!seat || seat.status !== 'unreachable') return;
    this.o.store.seats.setStatus(seat.table_id, seat.seat_no, 'active', this.rt.now());
    const table = this.o.store.tables.get(seat.table_id)!;
    this.o.log(`[table] ${table.code} seat ${seat.seat_no} reachable again`);
    if (table.status === 'playing') {
      this.o.runner.resync(table.id, {chatId: user.telegram_id});
      this.o.runner.refresh(table.id);
    } else {
      this.refreshLobby(table.id, {fresh: user.telegram_id});
    }
  }

  /** Seat `count` fake players at the caller's lobby (dev). Returns the answer for the caller. */
  addFakes(caller: Caller, count: number): string {
    return this.rt.devLobby.addFakes(caller, count);
  }

  /** Take a fake player's seat, leaving the fake in yours (dev `/dev as <seat>`). Returns the answer. */
  takeSeat(caller: Caller, target: number): string {
    return this.rt.devLobby.takeSeat(caller, target);
  }

  /** `/dev role [<role>|off]` (dev, 16): the role the owner is dealt from the next deal on. Returns the answer. */
  devRole(caller: Caller, name: string): string {
    return this.rt.devLobby.devRole(caller, name);
  }

  /** `/dev shield|spear [on|off]` (dev, 16): the owner's 矛盾, now or for the next games. Returns the answer. */
  devStance(caller: Caller, which: DevStance, arg: string): string {
    return this.rt.devLobby.devStance(caller, which, arg);
  }

  /** `/dev god [on|off]` (dev, 16): 🔮 透視, the fake players' roles on the owner's board. Returns the answer. */
  devSight(caller: Caller, arg: string): string {
    return this.rt.devLobby.devSight(caller, arg);
  }

  /** A `dv` button (dev, 16): 🧪's menu on the owner's lobby card, 矛盾 on their board. Answered by state. */
  devPress(caller: Caller, cb: CallbackData): Answer {
    return this.rt.devLobby.devPress(caller, cb);
  }

  // --- internals ------------------------------------------------------------------------------------------------

  /** Open a table: `picked` is the mode chosen on 🎲's page, else the host's last. False when none can be opened now. */
  private create(caller: Caller, game: GameDef, picked?: Mode): boolean {
    // 🎲's page answered after the owner paused new tables.
    if (this.paused) {
      this.rt.reply(caller, tableCopy(caller.lang).maintenance());
      return false;
    }
    const {store} = this.o;
    const id = caller.user.telegram_id;
    const now = this.rt.now();
    const mode: Mode = picked ?? this.rt.menus.lastMode(caller);
    // Under this host's rules from last time (20261225's 04 §1): the card says what they changed.
    const settings = this.rt.change.rulesFor(game, {hostId: id, mode, players: 1});
    const code = this.allocateCode();
    const table = store.transaction(() => {
      const created = store.tables.create(
        {
          code,
          gameType: game.module.id,
          mode,
          hostUserId: id,
          settingsJson: JSON.stringify(settings),
        },
        now,
      );
      store.seats.addHuman(created.id, id, now);
      store.users.setActiveTable(id, created.id);
      store.audit.record(
        {action: 'table_created', telegramId: id, detail: `${code} ${game.module.id}`},
        now,
      );
      return created;
    });
    this.o.log(`[table] ${code} created by ${id}: ${game.module.id}`);
    this.refreshLobby(table.id, {fresh: id});
    return true;
  }

  /** A free table code: random tries first, then a scan from a random start (the space is never full in practice). */
  private allocateCode(): string {
    const digits = this.o.config.tableCodeDigits;
    const taken = new Set(this.o.store.tables.openCodes());
    for (let i = 0; i < 50; i++) {
      const code = this.code(digits);
      if (!taken.has(code)) return code;
    }
    const low = 10 ** (digits - 1);
    const size = 9 * low;
    const start = randomInt(size);
    for (let i = 0; i < size; i++) {
      const code = String(low + ((start + i) % size));
      if (!taken.has(code)) return code;
    }
    throw new Error(`no free ${digits}-digit table code`);
  }

  /**
   * A chat's card at the bottom again, between games. Still on the last result, that chat gets its review first, as its
   * two ▶️ would bring it, then the card: whoever asks for the table never gets silence.
   */
  bringCard(tableId: number, chatId: number): void {
    this.refreshLobby(tableId, {fresh: chatId});
    if (!this.o.runner.outroHeld(tableId, chatId)) return;
    this.o.runner.outroReady(tableId, chatId, 'result');
    this.o.runner.outroReady(tableId, chatId, 'review');
  }

  /** Redraw what a table shows: the lobby cards, or the boards during a game. */
  redraw(tableId: number): void {
    const table = this.o.store.tables.get(tableId);
    if (table?.status === 'playing') this.o.runner.refresh(tableId);
    else this.refreshLobby(tableId);
  }

  /**
   * Every lobby card of a table, edited to the current state (the outbox skips a card that didn't change).
   * `fresh` sends one chat's card (or everyone's: the post-game card) as a new message at the bottom instead;
   * a new lobby card is pinned, a post-game one isn't (the final board stays pinned).
   */
  refreshLobby(tableId: number, opts: {fresh?: number | 'all'; only?: number} = {}): void {
    const ctx = tableContext(this.o.store, tableId, this.o.config.defaultLang);
    const {table} = ctx;
    if (table.status !== 'lobby' && table.status !== 'finished') return;
    const game = this.o.games.get(table.game_type);
    if (!game) return;
    const settings = this.rt.settingsOf(table, game);
    const latest = this.o.store.games.latestOfTable(tableId);
    // The last game is drawn as the game it was: the table may play another one by now (🎮).
    const lastDef = latest && this.o.games.get(latest.game_type);
    const history = table.status === 'finished' && lastDef?.ui.history !== undefined;
    // 誰是臥底's pair of the last game, for whoever played it to rate (07 §5.5).
    const pair =
      table.status === 'finished' && latest?.status === 'finished'
        ? this.o.words?.pairOf(latest.id)
        : undefined;
    const raters = new Set(
      pair && latest ? this.o.store.games.players(latest.id).map((p) => p.user_id) : [],
    );
    for (const a of ctx.audience) {
      if (opts.only !== undefined && a.chatId !== opts.only) continue;
      // Still on the last game's result: the card comes when the outro ends (`outroDone`).
      if (this.o.runner.outroHeld(tableId, a.chatId)) continue;
      const menu = this.rt.menus.viewOf(tableId, a.chatId);
      const dev = this.rt.devLobby.devCard(table, game, a.chatId, a.lang);
      // The host's 🤖 (N6b): AI players at an online table.
      const ai = a.host ? this.rt.aiLobby.card(table, ctx.seats, game, a.lang) : undefined;
      const change = a.host ? this.rt.change.card(table, ctx.seats, a.lang) : undefined;
      const issues = this.rt.aiLobby.issues(table, ctx.seats, a.lang);
      const notes = this.rt.change.notes(table, game, a.lang);
      const result = table.status === 'finished' ? this.lastGame(ctx, a.lang) : undefined;
      const card = lobbyCard({
        ctx,
        game,
        settings,
        lang: a.lang,
        me: a.seat,
        host: a.host,
        // The host's menus; the owner's 🧪 menu (16) whether or not they host.
        view: a.host || (dev && menu?.kind === 'dev') ? (menu ?? {kind: 'main'}) : {kind: 'main'},
        ...(dev ? {dev} : {}),
        ...(ai ? {ai} : {}),
        ...(issues.length ? {issues} : {}),
        ...(notes.length ? {notes} : {}),
        ...(change ? {change} : {}),
        ...(this.o.capabilities ? {capabilities: this.o.capabilities} : {}),
        // The start waits for its content (6b: a custom theme's batch): every card says so.
        ...(this.preparing.has(tableId) ? {preparing: true} : {}),
        inviteLink: this.inviteLink(table.code),
        lastGame:
          result === undefined
            ? undefined
            : {result, ...(lastDef && lastDef !== game ? {name: lastDef.ui.name(a.lang)} : {})},
        history,
        claim: !a.host && hostIdle(ctx.hostSeenAt, this.rt.now()),
        ...(pair && latest && raters.has(a.chatId)
          ? {
              rating: {
                gameId: latest.id,
                words: `${pair.a}／${pair.b}`,
                mine: this.o.words!.ratingOf(latest.id, a.chatId),
              },
            }
          : {}),
      });
      const fresh = opts.fresh === 'all' || opts.fresh === a.chatId;
      this.o.outbox.show({chatId: a.chatId, tableId, kind: 'lobby'}, card, {
        track: {gameId: null, seat: a.seat, step: table.step},
        ...(fresh
          ? {
              fresh: true,
              pin: opts.fresh !== 'all',
              previous: opts.fresh === 'all' ? 'keep' : 'delete',
            }
          : {}),
      });
    }
  }

  /** How the table's last game ended, for the post-game card. */
  private lastGame(ctx: TableContext, lang: Lang): string | undefined {
    const copy = tableCopy(lang);
    const game = this.o.store.games.latestOfTable(ctx.table.id);
    if (!game || game.status === 'playing') return undefined;
    if (game.status === 'aborted' || !game.outcome_json) return copy.lastAborted();
    const outcome = JSON.parse(game.outcome_json) as {winners?: number[]};
    const players = this.o.store.games.players(game.id);
    const names = (outcome.winners ?? []).map((seat) => {
      const player = players.find((p) => p.seat_no === seat);
      const user = player?.user_id ? this.o.store.users.get(player.user_id) : undefined;
      if (user) return copy.seat(seat, displayName(user));
      return copy.seat(seat, player?.fake_name ?? nameless(player?.kind ?? 'fake', seat));
    });
    return names.length
      ? copy.lastWinners(names.join(lang === 'en' ? ', ' : '、'))
      : copy.lastAborted();
  }

  /** Send the host a notice (enough players, a leave, a 403) that someone else brought about, in the host's language. */
  private tellHost(
    tableId: number,
    about: number,
    text: (copy: ReturnType<typeof tableCopy>, lang: Lang) => string,
    opts: {silent?: boolean} = {},
  ): void {
    const ctx = tableContext(this.o.store, tableId, this.o.config.defaultLang);
    const host = ctx.audience.find((a) => a.host);
    if (!host || host.chatId === about) return;
    this.o.outbox.send(host.chatId, {text: text(tableCopy(host.lang), host.lang), ...opts});
  }

  /**
   * ▶️: start the game (or a rematch). Returns why it can't, or nothing once it has started — or once it waits for its
   * content (6b: a custom theme's batch from the local LLMs, 07 §5.4), outside this handler: every card says so, and
   * the game starts when the batch is in or the wait is over (`prepared`: that second call).
   */
  start(caller: Caller, seated: Seated, prepared = false): string | undefined {
    const copy = tableCopy(caller.lang);
    const {table} = seated;
    if (!this.rt.isHost(caller, table)) return copy.hostOnly();
    if (table.status !== 'lobby' && table.status !== 'finished') return copy.notInLobby();
    if (this.paused) return copy.maintenance();
    if (this.preparing.has(table.id)) return copy.preparingWait();
    const game = this.o.games.get(table.game_type)!;
    const seats = this.o.store.seats.list(table.id);
    const {min, max} = game.module.players;
    if (seats.length < min || seats.length > max)
      return copy.cantStartCount(seats.length, min, max);
    const settings = this.rt.settingsOf(table, game);
    const [issue] = settingsIssues(game, settings, seats.length, table.mode, caller.lang);
    if (issue) return copy.cantStartIssue(issue);
    // AI seats play online only (N6b, Q68).
    const [aiIssue] = this.rt.aiLobby.issues(table, seats, caller.lang);
    if (aiIssue) return copy.cantStartIssue(aiIssue);
    const ready = prepared ? undefined : this.o.runner.prepare(table.id, this.rt.now());
    if (ready) {
      this.preparing.add(table.id);
      const {step, settings_json: settingsJson} = table;
      this.o.log(`[table] ${table.code} start waits for its words`);
      // A page of the host's (⚙️, where the theme was typed) wouldn't say so: back to the card.
      this.rt.menus.dropMenus(table.id);
      this.refreshLobby(table.id);
      void ready
        .then(() => this.afterPrepare(caller, table.id, step, settingsJson))
        .catch((err: unknown) => {
          this.preparing.delete(table.id);
          this.o.log(`[table] ${table.code} start after its words failed: ${errorText(err)}`);
          this.refreshLobby(table.id);
        });
      return undefined;
    }
    // Online, seats are random: join order is a weak but real signal (04 §5). In person the host arranged them.
    if (table.mode === 'online') {
      this.o.store.seats.arrange(table.id, this.rt.shuffle(seats.map((s) => s.seat_no)));
    }
    // Anyone still on the last game's result gets its review now, before the new deal (no post-game card: it's over).
    this.o.runner.flushOutro(table.id);
    const ctx = tableContext(this.o.store, table.id, this.o.config.defaultLang);
    // A custom theme with none of its pairs to deal (6b): the game starts from the list, and the table is told.
    const missed = this.o.words?.missedTheme({
      tableId: table.id,
      users: seats.flatMap((s) => (s.user_id === null ? [] : [s.user_id])),
      settings,
    });
    for (const a of ctx.audience) {
      const words = tableCopy(a.lang);
      const started = game.ui.card
        ? words.gameStartedOnCard()
        : words.gameStarted(table.mode === 'online', ctx.ai.length > 0);
      this.o.outbox.retire(
        {chatId: a.chatId, tableId: table.id, kind: 'lobby'},
        {
          text: started + (missed ? `\n${words.themeMissed(missed)}` : ''),
        },
      );
    }
    this.rt.menus.dropMenus(table.id);
    this.toldEnough.delete(table.id);
    // Outside prod, the owner's dev tools (16): a pinned role, a 矛盾 — after an online table's seats are dealt.
    this.o.runner.start(table.id, this.rt.now(), this.rt.devLobby.devDeal(table, game));
    return undefined;
  }

  /**
   * A start's content is ready (6b: a custom theme's batch written, or the wait over): the game starts — if the table
   * is as the host left it (same step, same settings, still theirs, still between games); else the card is drawn
   * again, and the next ▶️ deals at once from what was written.
   */
  private afterPrepare(caller: Caller, tableId: number, step: number, settingsJson: string): void {
    this.preparing.delete(tableId);
    const seated = this.rt.seated(caller.user);
    const table = seated?.table;
    if (!seated || !table || table.id !== tableId || table.step !== step) {
      return this.refreshLobby(tableId);
    }
    if (table.settings_json !== settingsJson) return this.refreshLobby(tableId);
    const problem = this.start(caller, seated, true);
    if (problem) {
      this.rt.reply(caller, problem);
      this.refreshLobby(tableId);
    }
  }

  /**
   * Someone leaves a table, or is removed. In a lobby (or between games) the seat goes and the others move up; during
   * a game it is marked 🚪 and the game waits — the host can end it (04 §9). The host's role passes to the lowest
   * human seat; a table with no humans left closes.
   */
  remove(seated: Seated, how: 'left' | 'kicked'): void {
    const {store} = this.o;
    const {table, seat} = seated;
    const now = this.rt.now();
    const userId = seat.user_id;
    const user = userId === null ? undefined : store.users.get(userId);
    const lang = this.rt.langOf(user);
    const copy = tableCopy(lang);
    const name =
      seat.kind !== 'human'
        ? (seat.fake_name ?? nameless(seat.kind, seat.seat_no))
        : user
          ? displayName(user)
          : '?';
    const playing = table.status === 'playing';
    store.transaction(() => {
      if (userId !== null) store.users.setActiveTable(userId, null);
      if (playing) {
        // The step stays: the others' prompts are still live, and a new step would make them all stale.
        store.seats.setStatus(table.id, seat.seat_no, 'left', now);
        store.tables.touch(table.id, now);
      } else {
        store.seats.remove(table.id, seat.seat_no);
        store.tables.bumpStep(table.id, now);
      }
    });
    this.o.log(`[table] ${table.code} seat ${seat.seat_no} ${how}`);
    if (userId !== null) {
      this.o.outbox.sweep(userId, table.id, {
        lobby: {
          text: how === 'kicked' ? copy.youWereRemoved(table.code) : copy.youLeft(table.code),
        },
        prompt: {text: copy.promptClosed()},
      });
      this.o.outbox.send(userId, {
        text: how === 'kicked' ? copy.youWereRemoved(table.code) : copy.youLeft(table.code),
        buttons: newTableButtons(lang),
      });
    }
    const humans = store.seats
      .list(table.id)
      .filter((s) => s.kind === 'human' && s.status !== 'left');
    if (humans.length === 0) {
      this.close(store.tables.get(table.id)!, 'everyone_left');
      return;
    }
    if (userId !== null && table.host_user_id === userId) {
      this.rt.host.transferHost(table, humans[0]!.user_id!, null);
    }
    this.rt.menus.seatsChanged(table.id);
    if (playing) {
      // The game records it first (Q22): whether the host may now take the seat out depends on it.
      this.o.runner.seatLeft(table.id, seat.seat_no, now);
      const ctx = tableContext(store, table.id, this.o.config.defaultLang);
      // A game with defaults (Avalon) goes on: whenever it waits only for seats that left, it applies theirs.
      const goesOn = Boolean(this.o.games.get(table.game_type)?.module.skip);
      const removable = this.o.runner.removable(table.id).includes(seat.seat_no);
      const card = this.o.runner.onCard(table.id);
      for (const a of ctx.audience) {
        const c = tableCopy(a.lang);
        const text =
          c.seatLeftGame(c.seat(seat.seat_no, name)) +
          (goesOn ? `\n${c.seatLeftGoesOn()}` : '') +
          (a.host && removable ? `\n${c.seatLeftHostRemove(card)}` : '') +
          (a.host ? `\n${goesOn ? c.seatLeftHostEnd(card) : c.seatLeftHostHint(card)}` : '');
        this.o.outbox.send(a.chatId, {text});
      }
      return;
    }
    this.refreshLobby(table.id);
    // The host removed this seat themselves; a leave they are told, without a sound.
    if (how === 'left') {
      const count = store.seats.list(table.id).length;
      this.tellHost(table.id, userId ?? -1, (c) => c.leftNotice(name, count), {silent: true});
    }
  }

  /**
   * Close a table: its game (if one is running) ends, every seat is freed, and every chat's lobby card and prompts
   * are closed and unpinned, with a notice. The rows stay for history.
   */
  private close(table: TableRow, reason: string): void {
    const {store} = this.o;
    const now = this.rt.now();
    const gameId = this.o.runner.gameOf(table.id);
    if (gameId !== undefined) this.o.runner.abort(gameId, 'table_closed', now);
    this.o.runner.flushOutro(table.id);
    const ctx = tableContext(store, table.id, this.o.config.defaultLang);
    store.transaction(() => {
      store.tables.setStatus(table.id, 'closed', now);
      for (const seat of ctx.seats) {
        if (seat.user_id !== null && store.users.get(seat.user_id)?.active_table_id === table.id) {
          store.users.setActiveTable(seat.user_id, null);
        }
      }
      store.audit.record({action: 'table_closed', detail: `${table.code} ${reason}`}, now);
    });
    this.rt.menus.dropMenus(table.id);
    this.rt.menus.forgetUntimed(table.id);
    this.rt.change.forget(table.id);
    this.toldEnough.delete(table.id);
    this.o.log(`[table] ${table.code} closed: ${reason}`);
    for (const a of ctx.audience) {
      const copy = tableCopy(a.lang);
      const notice =
        reason === 'idle'
          ? copy.tableIdleClosed(table.code)
          : reason === 'admin_closed'
            ? copy.tableClosedByAdmin(table.code)
            : copy.tableClosed(table.code);
      this.o.outbox.sweep(a.chatId, table.id, {
        lobby: {text: notice},
        prompt: {text: copy.promptClosed()},
      });
      this.o.outbox.send(a.chatId, {
        text: notice,
        silent: true,
        buttons: newTableButtons(a.lang),
      });
    }
  }
}
