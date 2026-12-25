import {randomInt} from 'node:crypto';
import type {GameDef, Lang, UiButton} from '@boardless/engine';
import type {Caller} from '../app/caller.js';
import {langFor} from '../copy/i18n.js';
import type {TableRow} from '../store/tables.js';
import type {SeatRow} from '../store/seats.js';
import type {UserRow} from '../store/users.js';
import {encodeCallback} from '../transport/callback.js';
import {tableCopy} from './copy.js';
import {startButtons} from './entry.js';
import type {Ratings} from '../words/ratings.js';
import type {GameChange} from './change.js';
import type {HostPowers} from './host.js';
import type {AiLobby} from '../ai/lobby.js';
import type {DevLobby} from '../dev/lobby.js';
import type {Menus} from './menus.js';
import type {Names} from './names.js';
import type {TableService, TableServiceOptions} from './service.js';
import type {Talk} from './talk.js';

/** A user's place: the table they sit at, and their seat. */
export interface Seated {
  table: TableRow;
  seat: SeatRow;
}

/** Seats by who sat down last, the first to give way where one must go (🤖 −1, 🎮 to a game that seats fewer). */
export const lastSeatedFirst = (a: SeatRow, b: SeatRow): number =>
  b.joined_at - a.joined_at || b.seat_no - a.seat_no;

function cryptoShuffle<T>(items: readonly T[]): T[] {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    [out[i], out[j]] = [out[j]!, out[i]!];
  }
  return out;
}

/** What the parts call back on the facade ({@link TableService}). */
export type Facade = Pick<
  TableService,
  'bringCard' | 'isPreparing' | 'redraw' | 'refreshLobby' | 'remove' | 'start'
>;

/**
 * The table service's shared context (05 §4, N4): the options and the helpers every part uses. The facade
 * ({@link TableService}) builds it and its parts, and each part reaches the others through it at call time.
 */
export class TableParts {
  /** The parts, set once by the facade's constructor. */
  names!: Names;
  talk!: Talk;
  ratings!: Ratings;
  host!: HostPowers;
  menus!: Menus;
  change!: GameChange;
  devLobby!: DevLobby;
  aiLobby!: AiLobby;

  /** The order an online table's seats are shuffled into (the start, 🔀's 🎲): crypto-random by default. */
  readonly shuffle: <T>(items: readonly T[]) => T[];

  constructor(
    readonly o: TableServiceOptions,
    readonly service: Facade,
  ) {
    this.shuffle = o.shuffle ?? cryptoShuffle;
  }

  now(): number {
    return this.o.scheduler.now();
  }

  reply(caller: Caller, text: string, buttons?: UiButton[][]): void {
    this.o.outbox.send(caller.user.telegram_id, {text, ...(buttons ? {buttons} : {})});
  }

  /** What someone without a table is told when they ask for theirs, with the way to one under it. */
  notSeated(caller: Caller): void {
    this.reply(caller, tableCopy(caller.lang).notSeated(), startButtons(caller.lang));
  }

  isHost(caller: Caller, table: TableRow): boolean {
    return table.host_user_id === caller.user.telegram_id;
  }

  /** Where a user sits, if anywhere. A pointer to a closed table (an interrupted close) is cleared on sight. */
  seated(user: UserRow): Seated | undefined {
    const {store} = this.o;
    const tableId = store.users.get(user.telegram_id)?.active_table_id ?? null;
    if (tableId === null) return undefined;
    const table = store.tables.get(tableId);
    const seat = table && store.seats.ofUser(table.id, user.telegram_id);
    if (!table || table.status === 'closed' || !seat || seat.status === 'left') {
      store.users.setActiveTable(user.telegram_id, null);
      return undefined;
    }
    return {table, seat};
  }

  /** Settings as stored, a table's or a past game's, read by the game's schema. */
  parseSettings(game: GameDef, json: string): Record<string, unknown> {
    let stored: unknown = {};
    try {
      stored = JSON.parse(json);
    } catch {
      // A broken value falls back to the defaults, like any value the schema doesn't know.
    }
    return {...game.module.settings.schema.parse(stored)} as Record<string, unknown>;
  }

  settingsOf(table: TableRow, game: GameDef): Record<string, unknown> {
    const settings = this.parseSettings(game, table.settings_json);
    // A field this bot can't offer (its `needs`: 誰是臥底's theme without the LLMs) is read as its default: set while the
    // LLMs were configured, it does nothing now, and the card doesn't say it does.
    const unmet = game.module.settings.fields.filter(
      (f) => f.needs !== undefined && !this.capable(f.needs),
    );
    if (unmet.length > 0) {
      const defaults = game.module.settings.defaults(
        this.o.store.seats.list(table.id).length,
        table.mode,
      ) as Record<string, unknown>;
      for (const f of unmet) settings[f.key] = defaults[f.key];
    }
    return settings;
  }

  /** Whether this bot offers what a setting needs (6b: `llm`). */
  capable(need: string): boolean {
    return this.o.capabilities?.has(need) ?? false;
  }

  /** Ask a yes/no question with buttons that answer it (leave mid-game, end the game, close the table). */
  confirm(caller: Caller, table: TableRow, question: string, yes: string, arg: string): void {
    const copy = tableCopy(caller.lang);
    const data = (a: string) =>
      encodeCallback({ns: 'h', code: table.code, step: table.step, arg: a});
    this.o.outbox.send(caller.user.telegram_id, {
      text: question,
      buttons: [
        [
          {label: yes, data: data(arg), style: 'danger'},
          {label: copy.cancelButton(), data: data('no')},
        ],
      ],
    });
  }

  langOf(user: UserRow | undefined): Lang {
    return user
      ? langFor(user.lang, user.language_code, this.o.config.defaultLang)
      : this.o.config.defaultLang;
  }
}
