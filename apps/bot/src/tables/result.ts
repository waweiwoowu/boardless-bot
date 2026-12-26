import type {Lang, UiButton, UiMessage} from '@boardless/engine';
import type {Answer, Caller} from '../app/caller.js';
import {messages} from '../copy/i18n.js';
import {fit} from '../runtime/card.js';
import {
  hostIdle,
  justHere,
  nameless,
  tableContext,
  type Audience,
  type TableContext,
} from '../runtime/context.js';
import type {PastText} from '../runtime/finished.js';
import type {GameRow} from '../store/games.js';
import type {TableRow} from '../store/tables.js';
import {displayName} from '../store/users.js';
import {encodeCallback, type CallbackData} from '../transport/callback.js';
import {tableCopy} from './copy.js';
import {pairs} from './layout.js';
import {ratingRow, type LobbyRating} from './lobby.js';
import type {TableServiceOptions} from './service.js';
import type {TableParts} from './shared.js';

/** What a result shows: how the game ended, its review (📜 復盤), or its record under that. */
type Page = 'result' | PastText;

/** The page each of its buttons opens (`rs:<code>:<game>:<arg>`). */
const PAGES: Readonly<Record<string, Page>> = {rs: 'result', rv: 'review', rc: 'record'};

/** A chat's last game, still on its card. */
interface Shown {
  gameId: number;
  /** The table's step it was drawn at: once the seats or the game change, the lobby card comes under it. */
  step: number;
  page: Page;
}

/**
 * A finished game on its own card (20261225's 03 §7): the card turns into the result, with the next game on it — ▶️ 再來一局,
 * 🎮, ⚙️ — and stays the last thing on the screen for as long as the table talks about it (06 Q4). **Nothing moves on by
 * itself**: the next game's card comes below it, or the lobby card once somebody joins or leaves, the game changes, or the
 * host opens a page of theirs. The result then keeps its place in the chat, with 📜 復盤 alone: {@link press} answers that
 * one from the game's log, at any table, after any restart.
 */
export class Results {
  constructor(private readonly rt: TableParts) {}

  private get o(): TableServiceOptions {
    return this.rt.o;
  }

  /** By `tableId:chatId`, until the table's next game; null: that chat has the lobby card. In memory ({@link of}). */
  private readonly shown = new Map<string, Shown | null>();

  // --- when ------------------------------------------------------------------------------------------------------

  /** A game is over: every card turns into its result, in place for whoever is looking at it (Q8), else with a buzz. */
  open(tableId: number, gameId: number): void {
    const ctx = tableContext(this.o.store, tableId, this.o.config.defaultLang);
    for (const a of ctx.audience) {
      const on: Shown = {gameId, step: ctx.table.step, page: 'result'};
      this.shown.set(this.key(tableId, a.chatId), on);
      const here = ctx.table.mode === 'online' && justHere(this.o.store, a.chatId, this.rt.now());
      this.show(ctx, a, on, {again: !here, buzz: !here});
    }
  }

  /** Whether this chat of a table between games is still on its last game's result. */
  on(table: TableRow, chatId: number): boolean {
    return this.of(table, chatId) !== undefined;
  }

  /**
   * A chat's result drawn again, in place or (`again`) at the bottom of the chat. False: the lobby card is due there — the
   * chat isn't on a result, or the table has moved on since, or the host has a page open (`menu`) — and a result that was
   * there has taken its place in the chat's history.
   */
  keep(ctx: TableContext, a: Audience, opts: {menu: boolean; again: boolean}): boolean {
    const on = this.of(ctx.table, a.chatId);
    if (!on) return false;
    if (on.step === ctx.table.step && !opts.menu) {
      this.show(ctx, a, on, {again: opts.again});
      return true;
    }
    this.leave(ctx.table, a.chatId);
    return false;
  }

  /** The table has moved on for a chat: its result stays in the chat as it is, with 📜 alone, and so does the talk. */
  leave(table: TableRow, chatId: number): void {
    const on = this.of(table, chatId);
    if (!on) return;
    this.shown.set(this.key(table.id, chatId), null);
    const lang = this.rt.langOf(this.o.store.users.get(chatId));
    const game = this.o.store.games.get(on.gameId)!;
    const slot = {chatId, tableId: table.id, kind: 'card'} as const;
    this.o.outbox.retire(slot, this.past(game, table.code, chatId, lang, on.page), {
      buttons: true,
    });
    this.o.runner.forgetTalk(game.id, chatId);
  }

  /** The next game begins, or the table closes: nobody is on a result any more. */
  leaveAll(table: TableRow): void {
    const ctx = tableContext(this.o.store, table.id, this.o.config.defaultLang);
    for (const a of ctx.audience) this.leave(table, a.chatId);
    for (const key of [...this.shown.keys()]) {
      if (key.startsWith(`${table.id}:`)) this.shown.delete(key);
    }
    const last = this.o.store.games.latestOfTable(table.id);
    if (last) this.o.runner.forgetTalk(last.id);
  }

  /** At boot: every result drawn again in place, so that it stays the last message of its chat from here on. */
  recover(): void {
    for (const table of this.o.store.tables.open()) {
      if (table.status !== 'finished') continue;
      const ctx = tableContext(this.o.store, table.id, this.o.config.defaultLang);
      for (const a of ctx.audience) {
        if (this.on(table, a.chatId)) this.rt.service.refreshLobby(table.id, {only: a.chatId});
      }
    }
  }

  /** Table talk between games, for a chat on its result: a line above it. False: the chat isn't on one. */
  hear(ctx: TableContext, a: Audience, from: number, text: string): boolean {
    const on = this.of(ctx.table, a.chatId);
    if (!on) return false;
    this.o.runner.hearAfter(this.o.store.games.get(on.gameId)!, ctx, a, from, text);
    return true;
  }

  /** What the bot answers to something typed at a result, in the same place. False: the chat isn't on one. */
  answer(table: TableRow, chatId: number, text: string, typed: string): boolean {
    const on = this.of(table, chatId);
    const ctx = tableContext(this.o.store, table.id, this.o.config.defaultLang);
    const a = ctx.audience.find((x) => x.chatId === chatId);
    if (!on || !a) return false;
    this.o.runner.answerAfter(this.o.store.games.get(on.gameId)!, ctx, a, {text, typed});
    return true;
  }

  /**
   * 📜 復盤, 📜 本局紀錄 and ⬅️: another page of the same message, on the last result or an older one, for whoever played
   * that game — wherever they sit now. The button names the game, and the log has the rest.
   */
  press(caller: Caller, cb: CallbackData, messageId: number | undefined): Answer {
    const {store, runner} = this.o;
    const id = caller.user.telegram_id;
    const page = PAGES[cb.arg];
    const game = store.games.get(cb.step);
    const table = game && store.tables.get(game.table_id);
    const played = game && store.games.players(game.id).some((p) => p.user_id === id);
    if (!page || !table || !played || game.status === 'playing' || table.code !== cb.code) {
      return {text: messages(caller.lang).buttonExpired()};
    }
    if (page !== 'result' && runner.pastText(game.id, id, caller.lang, page) === undefined) {
      return {text: tableCopy(caller.lang).pastGone(), alert: true};
    }
    const on = this.rt.seated(caller.user)?.table.id === table.id && this.of(table, id);
    if (on && on.gameId === game.id) {
      const ctx = tableContext(store, table.id, this.o.config.defaultLang);
      const a = ctx.audience.find((x) => x.chatId === id);
      on.page = page;
      if (a) this.show(ctx, a, on);
    } else if (messageId !== undefined) {
      this.o.outbox.edit(id, messageId, this.past(game, table.code, id, caller.lang, page));
    }
    return {};
  }

  /**
   * The result a chat is on. After a restart it is read from the card's row: a game that is over, on a card, is a result
   * — or was about to be one when the bot stopped.
   */
  private of(table: TableRow, chatId: number): Shown | undefined {
    if (table.status !== 'finished') return undefined;
    const key = this.key(table.id, chatId);
    let on = this.shown.get(key);
    if (on === undefined) {
      const row = this.o.store.ui.live(chatId, table.id, 'card');
      const game = row?.game_id == null ? undefined : this.o.store.games.get(row.game_id);
      on =
        row && game && game.status !== 'playing'
          ? {gameId: game.id, step: row.step ?? -1, page: 'result'}
          : null;
      this.shown.set(key, on);
    }
    return on ?? undefined;
  }

  private key(tableId: number, chatId: number): string {
    return `${tableId}:${chatId}`;
  }

  private show(
    ctx: TableContext,
    a: Audience,
    on: Shown,
    {again = false, buzz = false}: {again?: boolean; buzz?: boolean} = {},
  ): void {
    const message = this.draw(ctx, a, on);
    this.o.outbox.show(
      {chatId: a.chatId, tableId: ctx.table.id, kind: 'card'},
      buzz ? message : {...message, silent: true},
      {track: {gameId: on.gameId, seat: a.seat, step: on.step}, fresh: again},
    );
  }

  // --- what ------------------------------------------------------------------------------------------------------

  /** The result as the table has it now, or the page of it that the chat has open. */
  private draw(ctx: TableContext, a: Audience, on: Shown): UiMessage {
    const {table} = ctx;
    const game = this.o.store.games.get(on.gameId)!;
    if (on.page !== 'result') return this.past(game, table.code, a.chatId, a.lang, on.page);
    const copy = tableCopy(a.lang);
    const rows = this.rows(ctx, a, game);
    const tail = this.rt.service.isPreparing(table.id)
      ? [copy.preparingLine()]
      : a.host
        ? []
        : [copy.finishedWaiting()];
    return {text: this.text(game, a.chatId, a.lang, tail, rows.length), buttons: rows};
  }

  private rows(ctx: TableContext, a: Audience, game: GameRow): UiButton[][] {
    const {table} = ctx;
    const copy = tableCopy(a.lang);
    const button = (label: string, arg: string, ns = 'h'): UiButton => ({
      label,
      data: encodeCallback({ns, code: table.code, step: table.step, arg}),
    });
    const past = this.pastButton(game, table.code, a.lang);
    const plays = this.o.games.get(table.game_type);
    const dev = plays && this.rt.devLobby.devCard(table, plays, a.chatId, a.lang);
    const rating = this.rating(table, a.chatId);
    const claim = !a.host && hostIdle(ctx.hostSeenAt, this.rt.now());
    const others = this.rt.change.others(table).length > 0;
    return [
      ...(a.host
        ? [
            [
              {...button(copy.againButton(), 'go'), style: 'success' as const},
              ...(others ? [button(copy.changeGameButton(), 'mg')] : []),
            ],
          ]
        : []),
      ...(rating ? [ratingRow(table.code, rating, a.lang)] : []),
      ...pairs([
        past,
        ...(a.host
          ? [button(copy.settingsButton(), 'ms'), button(copy.moreButton(), 'mx')]
          : [button(copy.leaveButton(), 'leave')]),
        ...(claim ? [button(copy.claimButton(), 'claim')] : []),
        ...(dev ? [button(copy.devButton(), 'menu', 'dv')] : []),
      ]),
    ];
  }

  /** What a game's message is once nothing more happens there: a page of it, with the way to the others alone. */
  private past(game: GameRow, code: string, chatId: number, lang: Lang, page: Page): UiMessage {
    const copy = tableCopy(lang);
    const text =
      page === 'result' ? undefined : this.o.runner.pastText(game.id, chatId, lang, page);
    if (page === 'result' || text === undefined) {
      const buttons = [[this.pastButton(game, code, lang)]];
      return {text: this.text(game, chatId, lang, [], buttons.length), buttons};
    }
    // A game ended early has a record and no review.
    const under = page === 'record' && game.status === 'finished' ? 'review' : 'result';
    return {
      text,
      buttons: [
        [
          ...(page === 'review'
            ? [this.pageButton(game, code, copy.recordButton(), 'record')]
            : []),
          this.pageButton(game, code, copy.backButton(), under),
        ],
      ],
    };
  }

  /** 📜 on a result: the review, or the record of a game ended early. */
  private pastButton(game: GameRow, code: string, lang: Lang): UiButton {
    const copy = tableCopy(lang);
    return game.status === 'finished'
      ? this.pageButton(game, code, copy.reviewButton(), 'review')
      : this.pageButton(game, code, copy.recordButton(), 'record');
  }

  private pageButton(game: GameRow, code: string, label: string, page: Page): UiButton {
    const arg = Object.keys(PAGES).find((key) => PAGES[key] === page)!;
    return {label, data: encodeCallback({ns: 'rs', code, step: game.id, arg})};
  }

  /** The game's own words on how it ended, or who won when this build can't read its log. */
  private text(
    game: GameRow,
    chatId: number,
    lang: Lang,
    tail: readonly string[],
    rows: number,
  ): string {
    const {title, table} = this.o.runner.result(game.id, chatId, lang) ?? {
      title: this.outcome(game, lang),
      table: [],
    };
    return fit({title, table, tail}, rows);
  }

  /** Who won a game, by name, or that it ended early: for the lobby card. */
  outcome(game: GameRow, lang: Lang): string {
    const copy = tableCopy(lang);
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

  /** 誰是臥底's pair of the table's last game, for whoever played it to rate (07 §5.5). */
  rating(table: TableRow, chatId: number): LobbyRating | undefined {
    const {store, words} = this.o;
    const game = table.status === 'finished' ? store.games.latestOfTable(table.id) : undefined;
    if (!words || game?.status !== 'finished') return undefined;
    const pair = words.pairOf(game.id);
    if (!pair || !store.games.players(game.id).some((p) => p.user_id === chatId)) return undefined;
    return {
      gameId: game.id,
      words: `${pair.a}／${pair.b}`,
      mine: words.ratingOf(game.id, chatId),
    };
  }
}
