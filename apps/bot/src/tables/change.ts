import type {GameDef, Lang, Mode, UiButton} from '@boardless/engine';
import type {Answer, Caller} from '../app/caller.js';
import {nameless} from '../runtime/context.js';
import type {SeatRow} from '../store/seats.js';
import type {TableRow} from '../store/tables.js';
import {encodeCallback} from '../transport/callback.js';
import {tableCopy} from './copy.js';
import {fitted} from './layout.js';
import type {LobbyChange} from './lobby.js';
import {carrySettings} from './menus.js';
import type {TableServiceOptions} from './service.js';
import type {TableParts} from './shared.js';

/** What a change of game makes of the seats: people stay whatever the game. */
interface Seating {
  /** The AI seats that stay, by seat number: the new game's player for each, as stored. */
  players: Map<number, string>;
  /** AI seats the new game has no player for: they leave. */
  unplayed: SeatRow[];
  /** Seats without a person that give way, since the new game seats fewer. */
  spare: SeatRow[];
}

/** The seats without a person that left with a change of game, by why, for the lobby card. */
interface Gone {
  /** The step the change set: the card says who left until the seats change again. */
  step: number;
  unplayed: string[];
  spare: string[];
}

/** "🐺 狼人殺", as `/new`'s buttons say it. */
const gameLabel = (game: GameDef, lang: Lang): string => `${game.ui.icon} ${game.ui.name(lang)}`;

/**
 * 🎮 換遊戲 (20261225's 04 §1): a table plays another game without closing. The table and its code, everyone's seat and
 * its order, the host, the mode, the lock and whether it is public stay, and so do the AI players: the new game's
 * player of the same name takes each seat over. The rules become the host's own from the last time they finished that
 * game. A seat without a person leaves when the new game has nobody to play it or seats fewer; people never do: the card
 * says that there are too many, and ▶️ waits.
 */
export class GameChange {
  constructor(private readonly rt: TableParts) {}

  private get o(): TableServiceOptions {
    return this.rt.o;
  }

  /** Who left with the last change, per table (in memory: a restart forgets it). */
  private readonly gone = new Map<number, Gone>();

  /** The games this table could change to, in the order `/new` lists them. */
  others(table: TableRow): GameDef[] {
    return this.o.games.list().filter((g) => g.module.id !== table.game_type);
  }

  /** The host's 🎮 page: the other games, and whether the AI players would stay. Undefined with no other game. */
  card(table: TableRow, seats: readonly SeatRow[], lang: Lang): LobbyChange | undefined {
    const games = this.others(table);
    if (games.length === 0) return undefined;
    return {
      games: games.map((g) => ({id: g.module.id, label: gameLabel(g, lang)})),
      ai: this.keepsAi(seats, games),
    };
  }

  /** Whether AI players sit here and one of these games at least has a player to take over from each. */
  private keepsAi(seats: readonly SeatRow[], games: readonly GameDef[]): boolean {
    const ai = seats.filter((s) => s.kind === 'ai');
    const plays = (g: GameDef) => ai.every((s) => this.rt.aiLobby.counterpart(g, s) !== undefined);
    return ai.length > 0 && games.some(plays);
  }

  /**
   * `/new` by the host of a table that is open, between games: another game here (`qg_<game>`), or this table closed and
   * another opened (`qn`; `qn_<game>` for the game they named)? With a game named, only that one is offered. A question
   * like the others: the table service answers it by state, and it goes.
   */
  ask(caller: Caller, table: TableRow, named?: GameDef): void {
    const {lang} = caller;
    const copy = tableCopy(lang);
    const here = this.o.games.get(table.game_type);
    const now = here ? gameLabel(here, lang) : table.game_type;
    const games = this.others(table).filter((g) => named === undefined || g === named);
    const button = (label: string, arg: string, style?: UiButton['style']): UiButton => ({
      label,
      data: encodeCallback({ns: 'h', code: table.code, step: table.step, arg}),
      ...(style ? {style} : {}),
    });
    this.o.outbox.send(caller.user.telegram_id, {
      text: games.length
        ? copy.ownTable(table.code, now, this.keepsAi(this.o.store.seats.list(table.id), games))
        : copy.ownTableSame(table.code, now),
      buttons: [
        ...fitted(
          games.map((g) =>
            button(copy.changeToButton(g.ui.icon, g.ui.name(lang)), `qg_${g.module.id}`),
          ),
        ),
        [button(copy.closeAndNewButton(), named ? `qn_${named.module.id}` : 'qn', 'danger')],
        [button(copy.cancelButton(), 'no')],
      ],
    });
  }

  /**
   * Change the table's game, between games: the caller has checked that it is the host's press. `fresh`: asked for away
   * from the card (`/new`'s question), so the host's card comes again at the bottom, past the last game's result if the
   * host is still on it.
   */
  to(caller: Caller, table: TableRow, game: GameDef, opts: {fresh?: boolean} = {}): Answer {
    const copy = tableCopy(caller.lang);
    const {store} = this.o;
    const {id} = game.module;
    const done: Answer = {text: copy.gameNow(gameLabel(game, caller.lang))};
    if (table.game_type === id) return done;
    // The start waits for its words (6b): the game is about to begin.
    if (this.rt.service.isPreparing(table.id)) return {text: copy.preparingWait(), alert: true};
    const now = this.rt.now();
    const hostId = caller.user.telegram_id;
    const {players, unplayed, spare} = this.seating(store.seats.list(table.id), game);
    const names = (seats: SeatRow[]) =>
      seats
        .toSorted((a, b) => a.seat_no - b.seat_no)
        .map((s) => s.fake_name ?? nameless(s.kind, s.seat_no));
    const left = [...unplayed, ...spare];
    const step = store.transaction(() => {
      for (const [seat, profile] of players) store.seats.setAiProfile(table.id, seat, profile);
      // Highest first, so the numbers still to remove don't move.
      for (const seat of left.toSorted((a, b) => b.seat_no - a.seat_no)) {
        store.seats.remove(table.id, seat.seat_no);
      }
      store.tables.setGame(table.id, id, JSON.stringify(this.rulesFor(table, game)), now);
      store.audit.record(
        {
          action: 'game_changed',
          telegramId: hostId,
          detail: `${table.code} ${table.game_type} -> ${id}`,
        },
        now,
      );
      // The step moves though no seat may have: a ⚙️ button carries its field's number in the game's own list, so an old
      // one would set another game's rule.
      return store.tables.bumpStep(table.id, now);
    });
    this.gone.set(table.id, {step, unplayed: names(unplayed), spare: names(spare)});
    const said = [
      ...(players.size
        ? [`${players.size} AI seats: ${[...new Set(players.values())].join(' ')}`]
        : []),
      ...(left.length ? [`${left.length} seats without a person left`] : []),
    ];
    this.o.log(
      `[table] ${table.code} game changed: ${table.game_type} -> ${id}` +
        (said.length ? ` (${said.join('; ')})` : ''),
    );
    // What the host was in the middle of belongs to the old game: its menus, a timer's value from before 不限時 (the
    // games share the names of their timers), a typed setting's question.
    this.rt.menus.dropMenus(table.id);
    this.rt.menus.forgetUntimed(table.id);
    this.rt.menus.forgetTyping(hostId);
    this.rt.service.refreshLobby(table.id, opts.fresh ? {fresh: hostId} : {});
    if (opts.fresh && this.o.runner.outroHeld(table.id, hostId)) {
      // Their review comes first, as its two ▶️ would bring it; then the card.
      this.o.runner.outroReady(table.id, hostId, 'result');
      this.o.runner.outroReady(table.id, hostId, 'review');
    }
    return done;
  }

  /** Lines for the lobby card: who left with the change, and why, until the seats change again. */
  notes(table: TableRow, game: GameDef, lang: Lang): string[] {
    const gone = this.gone.get(table.id);
    if (!gone || gone.step !== table.step) return [];
    const copy = tableCopy(lang);
    const list = (names: string[]) => names.join(lang === 'en' ? ', ' : '、');
    const name = game.ui.name(lang);
    return [
      ...(gone.unplayed.length ? [copy.goneUnplayed(list(gone.unplayed), name)] : []),
      ...(gone.spare.length
        ? [copy.goneSpare(list(gone.spare), name, game.module.players.max)]
        : []),
    ];
  }

  /** The table closed: nothing of it is kept. */
  forget(tableId: number): void {
    this.gone.delete(tableId);
  }

  /**
   * Who plays on and who leaves. An AI player plays one game: the new one's player of the same name takes its seat over,
   * and without one here the seat goes. Then, while there are still too many for the new game, the seats without a person
   * go, the last ones seated first.
   */
  private seating(seats: SeatRow[], game: GameDef): Seating {
    const players = new Map<number, string>();
    const unplayed: SeatRow[] = [];
    for (const seat of seats.filter((s) => s.kind === 'ai')) {
      const profile = this.rt.aiLobby.counterpart(game, seat);
      if (profile === undefined) unplayed.push(seat);
      else players.set(seat.seat_no, profile);
    }
    const staying = seats.filter((s) => !unplayed.includes(s));
    const spare = staying
      .filter((s) => s.kind !== 'human')
      .toSorted((a, b) => b.joined_at - a.joined_at || b.seat_no - a.seat_no)
      .slice(0, Math.max(0, staying.length - game.module.players.max));
    for (const seat of spare) players.delete(seat.seat_no);
    return {players, unplayed, spare};
  }

  /**
   * The rules the table gets with a game: its host's own from the last time they finished one, else the game's defaults.
   * Last played in the other mode, what they had changed stays and the rest takes this mode's defaults, as at a switch
   * of the mode (20261002's Q52). A setting typed by hand (誰是臥底's 🎨 自訂主題) comes back only at the table it was typed
   * at: it is words a group wrote about itself, and another table may be other people.
   */
  private rulesFor(table: TableRow, game: GameDef): Record<string, unknown> {
    const {fields, schema} = game.module.settings;
    const players = this.o.store.seats.list(table.id).length;
    const defaults = (mode: Mode) =>
      game.module.settings.defaults(players, mode) as Record<string, unknown>;
    const fresh = defaults(table.mode);
    const last = this.o.store.games.lastSettings(table.host_user_id, game.module.id);
    if (!last) return fresh;
    const own = this.rt.parseSettings(game, last.settings_json);
    const rules = last.mode === table.mode ? own : carrySettings(own, defaults(last.mode), fresh);
    if (last.table_id !== table.id) {
      for (const field of fields) if (field.text) rules[field.key] = fresh[field.key];
    }
    return schema.parse(rules) as Record<string, unknown>;
  }
}
