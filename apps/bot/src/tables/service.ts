import {randomInt} from 'node:crypto';
import type {
  DevDeal,
  DevStance,
  GameDef,
  GameRegistry,
  Lang,
  Mode,
  UiButton,
} from '@boardless/engine';
import type {Answer, Caller} from '../caller.js';
import type {BotConfig} from '../config.js';
import type {DevPrefs} from '../dev/prefs.js';
import {errorText, type Log} from '../log.js';
import {
  HOST_CLAIM_AFTER_MS,
  hostIdle,
  tableContext,
  type TableContext,
} from '../runtime/context.js';
import type {GameEnd, GameRunner} from '../runtime/runner.js';
import type {Scheduler} from '../runtime/scheduler.js';
import type {Store} from '../store/database.js';
import type {SeatRow} from '../store/seats.js';
import type {TableRow} from '../store/tables.js';
import {displayName, type UserRow} from '../store/users.js';
import {langFor, messages} from '../telegram/i18n.js';
import {encodeCallback, type CallbackData} from '../transport/callback.js';
import type {Outbox} from '../transport/outbox.js';
import type {WordPairs} from '../word-pairs.js';
import {tableCopy} from './copy.js';
import {
  lobbyCard,
  settingsIssues,
  settingsSummary,
  type LobbyDev,
  type LobbyView,
} from './lobby.js';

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
  /** A random table code of `digits` digits; crypto-random by default (the console's scripted mode passes its own). */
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
}

/** A user's place: the table they sit at, and their seat. */
interface Seated {
  table: TableRow;
  seat: SeatRow;
}

/** Names the dev tools give fake players (dev only). */
const FAKE_NAMES = [
  '🤖 阿福',
  '🤖 小美',
  '🤖 大雄',
  '🤖 Nova',
  '🤖 Pixel',
  '🤖 Lulu',
  '🤖 Momo',
  '🤖 Kiki',
  '🤖 Bobo',
  '🤖 Dodo',
  '🤖 Echo',
  '🤖 Fifi',
];

const NICKNAME_MAX = 16;
/** What a nickname may hold: letters and marks of any script, digits, spaces, and - _ . · ・ ' (after NFKC). */
const NICKNAME = /^[\p{L}\p{M}\p{N} _\-.·・']+$/u;
/** After ✏️ 改名字, the next text is taken as the name for this long. */
const RENAME_MS = 5 * 60_000;
/** After a typed setting's button (6b: 🎨 自訂主題), the host's next text is taken as its value for this long. */
const TYPED_SETTING_MS = 5 * 60_000;
/** How many public tables `/join` lists at most: the most recently active first. */
const PUBLIC_LIST_MAX = 8;
/** The host's 🔔 buzzes the awaited players at most this often: a nudge, not a siren. */
const REMIND_COOLDOWN_MS = 30_000;
/**
 * During a game's ⏭️ grace (Werewolf's night, Q21), a 🔔 this long before lets ⏭️ through: whoever was still to act
 * had a buzz and a moment to answer it.
 */
const REMIND_GRACE_MS = 20_000;
/** Table talk: one relayed message per player per this long (04 §8's volume guard: each costs a send per seat). */
const TALK_INTERVAL_MS = 1_000;
/** A relayed message is cut at this many characters. */
const TALK_MAX = 500;

/**
 * The role `/dev role` names (dev, 16), among those a deal can hand out: its id or its name in either language
 * (`女巫`, `witch`, `Wolf King`), else the one role whose name contains the words (`爪牙`).
 */
function matchRole(
  wanted: string,
  roles: readonly string[],
  roleName: (role: string, lang: Lang) => string,
): string | undefined {
  const key = (s: string) => s.normalize('NFKC').toLowerCase().replace(/\s+/g, '');
  const want = key(wanted);
  const names = roles.map((role) => ({
    role,
    keys: [key(role), key(roleName(role, 'zh')), key(roleName(role, 'en'))],
  }));
  const exact = names.find((n) => n.keys.includes(want));
  if (exact) return exact.role;
  const partial = names.filter((n) => n.keys.some((k) => k.includes(want)));
  return partial.length === 1 ? partial[0]!.role : undefined;
}

/**
 * A dev switch's word (16): true for `on`/`開`, false for `off`/`關`, undefined for none (turn it over), null for any
 * other word.
 */
function onOff(arg: string): boolean | undefined | null {
  const word = arg.normalize('NFKC').trim().toLowerCase();
  if (word === '') return undefined;
  return /^(on|開)$/.test(word) ? true : /^(off|關)$/.test(word) ? false : null;
}

/** 矛盾 on the owner's board (16): `gs` the shield, `gp` the spear, `gn` off. */
const BOARD_STANCE = new Map<string, DevStance | 'off'>([
  ['gs', 'shield'],
  ['gp', 'spear'],
  ['gn', 'off'],
]);
/** 矛盾 on 🧪's menu (16): what the next games start with. */
const MENU_STANCE = new Map<string, DevStance | 'off'>([
  ['sh', 'shield'],
  ['sp', 'spear'],
  ['sn', 'off'],
]);

function cryptoShuffle<T>(items: readonly T[]): T[] {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    [out[i], out[j]] = [out[j]!, out[i]!];
  }
  return out;
}

/**
 * Tables and the lobby (04): codes, joining (by `/join`, a bare code or a deep link), leaving, the host's powers
 * (settings, clockwise seats, lock, kick, host transfer, start, end, rematch, close), the live lobby card, idle
 * closing, and **one active table per user** (`users.active_table_id`, set and cleared in the same transaction as
 * the seat, 03 §9). Games themselves run in the {@link GameRunner}. Everything here is synchronous; messages go out
 * through the outbox afterwards.
 */
export class TableService {
  /** The host's lobby-card menu, per table and chat (in memory: a restart shows the main card again). */
  private readonly menus = new Map<string, LobbyView>();
  /**
   * A stepper's value from before its middle button set 不限時 (Q32), per table and field, which the button gives back
   * (in memory, kept across games: after a restart it gives the mode's default; forgotten with the mode or the table).
   */
  private readonly untimed = new Map<string, string | number | boolean>();
  /** When each table's host last used 🔔, and at which step (⏭️'s grace counts a 🔔 of the same phase only). */
  private readonly reminded = new Map<number, {at: number; step: number}>();
  /** When each player's last message was relayed. */
  private readonly talked = new Map<number, number>();
  /** Players who pressed ✏️ 改名字, and until when their next text is taken as the name (in memory). */
  private readonly renaming = new Map<number, number>();
  /** Hosts who pressed a typed setting's button (6b: 🎨 自訂主題): which table and field, and until when (in memory). */
  private readonly typing = new Map<number, {tableId: number; index: number; until: number}>();
  /** Tables whose start waits for its content (6b: a custom theme's batch from the LLMs), in memory. */
  private readonly preparing = new Set<number>();
  /** The owner's maintenance mode (/admin pause): no new tables, no new games. In memory: a restart ends it. */
  private paused = false;
  private botUsername: string | undefined;
  private readonly code: (digits: number) => string;
  private readonly shuffle: <T>(items: readonly T[]) => T[];

  constructor(private readonly o: TableServiceOptions) {
    this.code = o.code ?? ((digits) => String(randomInt(10 ** (digits - 1), 10 ** digits)));
    this.shuffle = o.shuffle ?? cryptoShuffle;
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

  /** The owner's /admin end: close a table by its code (its game ends), audited. False when there is none. */
  adminClose(code: string, by: number): boolean {
    const table = this.o.store.tables.openByCode(code);
    if (!table) return false;
    this.o.store.audit.record({action: 'admin_close', telegramId: by, detail: code}, this.now());
    this.close(table, 'admin_closed');
    return true;
  }

  /** `/new [game]`: a game picker without a name; otherwise a new lobby with the caller as host. */
  newTable(caller: Caller, name?: string): void {
    const copy = tableCopy(caller.lang);
    const seated = this.seated(caller.user);
    if (seated) return this.reply(caller, copy.alreadySeated(seated.table.code));
    if (this.paused) return this.reply(caller, copy.maintenance());
    if (this.o.games.list().length === 0) return this.reply(caller, copy.noGames());
    if (!name) return this.picker(caller);
    const game = this.o.games.resolve(name);
    if (!game) {
      this.reply(caller, copy.unknownGame(name));
      return this.picker(caller);
    }
    this.create(caller, game);
  }

  /** `/join <code>`, a bare code, or a deep link's `join_<code>`; `/join` alone lists the public tables. */
  join(caller: Caller, raw: string): void {
    const copy = tableCopy(caller.lang);
    const code = raw.normalize('NFKC').trim();
    if (code === '') return this.publicTables(caller);
    if (!/^\d{1,8}$/.test(code)) return this.reply(caller, copy.joinUsage());
    const id = caller.user.telegram_id;
    const seated = this.seated(caller.user);
    if (seated) {
      if (seated.table.code === code) return this.table(caller);
      return this.reply(caller, copy.alreadySeated(seated.table.code));
    }
    const table = this.o.store.tables.openByCode(code);
    const game = table && this.o.games.get(table.game_type);
    if (!table || !game) return this.reply(caller, copy.tableNotFound(code));
    if (table.status === 'playing') return this.reply(caller, copy.tablePlaying(code));
    if (table.locked) return this.reply(caller, copy.tableLocked(code));
    const count = this.o.store.seats.list(table.id).length;
    if (count >= game.module.players.max) {
      return this.reply(caller, copy.tableFull(code, game.module.players.max));
    }
    const now = this.now();
    const {store} = this.o;
    store.transaction(() => {
      store.seats.addHuman(table.id, id, now);
      store.users.setActiveTable(id, table.id);
      store.tables.bumpStep(table.id, now);
    });
    this.o.log(`[table] ${code} ${id} joined (${count + 1})`);
    this.seatsChanged(table.id);
    this.refreshLobby(table.id, {fresh: id});
    this.tellHost(table.id, id, (c) => c.joinedNotice(displayName(caller.user), count + 1));
  }

  /**
   * Table talk at an online table (04 §8): plain text a seated player sends — that the game didn't read — goes to the
   * others as "💬 3 號 小王：……", silently; during a game the game says who hears it (Avalon's evil channel during the
   * assassination). Never stored, never logged. False when the caller isn't at an online table: the router answers.
   */
  relay(caller: Caller, text: string): boolean {
    const seated = this.seated(caller.user);
    if (!seated || seated.table.mode !== 'online' || seated.seat.status !== 'active') return false;
    const copy = tableCopy(caller.lang);
    const {table, seat} = seated;
    const id = caller.user.telegram_id;
    const now = this.now();
    if (now - (this.talked.get(id) ?? -Infinity) < TALK_INTERVAL_MS) {
      this.reply(caller, copy.talkTooFast());
      return true;
    }
    const route = this.o.runner.talk(table.id, seat.seat_no);
    if (route === null) {
      this.reply(caller, copy.cantTalkNow());
      return true;
    }
    this.talked.set(id, now);
    const body = [...text.trim()].slice(0, TALK_MAX).join('');
    const ctx = tableContext(this.o.store, table.id, this.o.config.defaultLang);
    for (const a of ctx.audience) {
      if (a.chatId === id) continue;
      if (route && !route.to.includes(a.seat)) continue;
      const c = tableCopy(a.lang);
      const label = route ? route.label(a.lang) : c.channelTable();
      this.o.outbox.send(a.chatId, {
        text: c.talkLine(label, c.seat(seat.seat_no, displayName(caller.user)), body),
        silent: true,
      });
    }
    return true;
  }

  /** `/table`: the lobby card again, or during a game the board and the open prompts, at the bottom. */
  table(caller: Caller): void {
    const seated = this.seated(caller.user);
    if (!seated) return this.reply(caller, tableCopy(caller.lang).notSeated());
    if (seated.table.status === 'playing') {
      this.o.runner.resend(seated.table.id, caller.user.telegram_id);
      return;
    }
    this.refreshLobby(seated.table.id, {fresh: caller.user.telegram_id});
  }

  /** `/leave`: straight away in a lobby; during a game, after a confirmation (04 §9). */
  leave(caller: Caller): void {
    const copy = tableCopy(caller.lang);
    const seated = this.seated(caller.user);
    if (!seated) return this.reply(caller, copy.notSeated());
    if (seated.table.status === 'playing') {
      return this.confirm(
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
    const id = caller.user.telegram_id;
    const until = this.renaming.get(id);
    if (until === undefined) return false;
    this.renaming.delete(id);
    if (this.now() > until) return false;
    // A refused name keeps the ✏️ wait, so the next try is just the name again.
    if (this.name(caller, text) === 'invalid') this.renaming.set(id, until);
    return true;
  }

  /** A command was sent instead of a name: the ✏️ press is forgotten — and a typed setting's button too (6b). */
  cancelRename(user: UserRow): void {
    this.renaming.delete(user.telegram_id);
    this.typing.delete(user.telegram_id);
  }

  /** Whether this user's next text is a typed setting's value (6b): the log masks it, like table talk. */
  typingSetting(userId: number): boolean {
    const typing = this.typing.get(userId);
    return typing !== undefined && this.now() <= typing.until;
  }

  /**
   * Text after a typed setting's button (6b: 🎨 自訂主題): its value, if the press is recent and the caller still hosts
   * that table between games. True when the text was taken (set, or refused with why — the wait stays for another try).
   */
  settingTyped(caller: Caller, text: string): boolean {
    const id = caller.user.telegram_id;
    const typing = this.typing.get(id);
    if (!typing) return false;
    this.typing.delete(id);
    const seated = this.seated(caller.user);
    const table = seated?.table;
    if (
      this.now() > typing.until ||
      !table ||
      table.id !== typing.tableId ||
      !this.isHost(caller, table) ||
      (table.status !== 'lobby' && table.status !== 'finished')
    ) {
      return false;
    }
    const game = this.o.games.get(table.game_type)!;
    const field = game.module.settings.fields[typing.index];
    if (!field?.text) return false;
    const copy = tableCopy(caller.lang);
    const value = text.normalize('NFKC').replace(/\s+/g, ' ').trim();
    if (value === '' || [...value].length > field.text.max || /\p{Cc}/u.test(value)) {
      this.typing.set(id, typing);
      this.reply(caller, copy.typedSettingInvalid(field.text.max));
      return true;
    }
    const settings = this.settingsOf(table, game);
    const parsed = game.module.settings.schema.parse({...settings, [field.key]: value});
    this.o.store.tables.setSettings(table.id, JSON.stringify(parsed), this.now());
    this.menus.set(this.menuKey(table.id, id), {kind: 'settings'});
    this.refreshLobby(table.id);
    this.reply(caller, copy.typedSettingSet(game.ui.settingLabel(field.key, caller.lang), value));
    return true;
  }

  /**
   * `/name <nickname>`: the name shown at tables. `/name` alone shows the current one with ✏️ 改名字, after which
   * the next text is the name (the friends' game, 2026-10-04: people sent `/name`, then the name on its own).
   */
  name(caller: Caller, text: string): 'set' | 'invalid' | 'usage' {
    const copy = tableCopy(caller.lang);
    const name = text.normalize('NFKC').replace(/\s+/g, ' ').trim();
    if (!name) {
      this.o.outbox.send(caller.user.telegram_id, {
        text: copy.nameUsage(displayName(caller.user)),
        buttons: [
          [
            {
              label: copy.renameButton(),
              data: encodeCallback({ns: 'nm', code: '0', step: 0, arg: 'edit'}),
            },
          ],
        ],
      });
      return 'usage';
    }
    // A name is at most 16 characters (code points) of letters, digits, spaces and a few marks — no "/" (a command
    // in disguise: "/name" and "/history" were taken as names), no "*", no emoji, no control characters.
    if ([...name].length > NICKNAME_MAX || !NICKNAME.test(name)) {
      this.reply(caller, copy.nameInvalid(NICKNAME_MAX));
      return 'invalid';
    }
    this.renaming.delete(caller.user.telegram_id);
    this.o.store.users.setNickname(caller.user.telegram_id, name, this.now());
    this.reply(caller, copy.nameSet(name));
    const seated = this.seated(caller.user);
    if (seated) this.redraw(seated.table.id);
    return 'set';
  }

  /**
   * `/rules [game]`: a game's rules (with the table's settings when seated at one); without a name away from a
   * table, a button per game, like `/new`'s picker.
   */
  rules(caller: Caller, name?: string): void {
    const copy = tableCopy(caller.lang);
    const seated = this.seated(caller.user);
    const atTable = seated ? this.o.games.get(seated.table.game_type) : undefined;
    const game = name ? this.o.games.resolve(name) : atTable;
    if (name && !game) {
      this.reply(caller, copy.unknownGame(name));
    }
    if (!game) return this.rulesPicker(caller);
    this.showRules(caller, game);
  }

  /** A game's rules, with the table's settings and what they come to when the caller sits at a table of it. */
  private showRules(caller: Caller, game: GameDef): void {
    const copy = tableCopy(caller.lang);
    const seated = this.seated(caller.user);
    const atTable = seated ? this.o.games.get(seated.table.game_type) : undefined;
    let text = game.ui.rules(caller.lang);
    if (seated && atTable === game) {
      const settings = this.settingsOf(seated.table, game);
      const players = this.o.store.seats.list(seated.table.id).length;
      text += copy.tableSettings(
        [
          settingsSummary(game, settings, caller.lang, this.o.capabilities),
          ...(game.ui.lobby?.(settings, players, caller.lang) ?? []),
        ].join('\n'),
      );
    }
    this.reply(caller, text);
  }

  /** `/role`: the role card again (spoilered, protected), at the bottom of the chat. */
  role(caller: Caller): void {
    const copy = tableCopy(caller.lang);
    const seated = this.seated(caller.user);
    if (!seated) return this.reply(caller, copy.notSeated());
    if (!this.o.runner.role(seated.table.id, caller.user.telegram_id)) {
      this.reply(caller, copy.noGameNow());
    }
  }

  /** `/history` and 📜: the record of the game being played, or of the table's last game (04 §11). */
  history(caller: Caller): void {
    const copy = tableCopy(caller.lang);
    const seated = this.seated(caller.user);
    if (!seated) return this.reply(caller, copy.notSeated());
    if (!this.o.runner.history(seated.table.id, caller.user.telegram_id, caller.lang)) {
      this.reply(caller, copy.noHistory());
    }
  }

  /** `/go`: the typed fallback for ▶️ (start, or rematch at a finished table). */
  go(caller: Caller): void {
    const seated = this.seated(caller.user);
    if (!seated) return this.reply(caller, tableCopy(caller.lang).notSeated());
    const problem = this.start(caller, seated);
    if (problem) this.reply(caller, problem);
  }

  /** `/end`: the typed fallback for the board's 🏁 (with the same confirmation). */
  end(caller: Caller): void {
    const copy = tableCopy(caller.lang);
    const seated = this.seated(caller.user);
    if (!seated) return this.reply(caller, copy.notSeated());
    if (!this.isHost(caller, seated.table)) return this.reply(caller, copy.hostOnly());
    if (seated.table.status === 'playing') {
      return this.confirm(
        caller,
        seated.table,
        copy.confirmEndGame(),
        copy.confirmEndButton(),
        'endok',
      );
    }
    this.confirm(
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
    const seated = this.seated(caller.user);
    if (!seated) return this.reply(caller, copy.notSeated());
    const problem = this.kickSeat(caller, seated, Number(arg.normalize('NFKC').trim()));
    if (problem) this.reply(caller, problem);
  }

  // --- buttons ---------------------------------------------------------------------------------------------------

  /**
   * A press on one of the bot's own buttons: the game picker (`n:`), the rules picker (`r:`), a public table from
   * `/join`'s list (`j:`), or a table/host action (`h:`).
   */
  press(caller: Caller, cb: CallbackData, messageId?: number): Answer {
    const copy = tableCopy(caller.lang);
    const expired: Answer = {text: messages(caller.lang).buttonExpired()};
    if (cb.ns === 'nm') {
      // ✏️ 改名字: the next text this player sends is the name (a command cancels it).
      if (cb.arg !== 'edit') return expired;
      this.renaming.set(caller.user.telegram_id, this.now() + RENAME_MS);
      this.reply(caller, copy.renameAsk(NICKNAME_MAX));
      return {};
    }
    if (cb.ns === 'wp') return this.ratePair(caller, cb);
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
      const game = this.o.games.get(cb.arg);
      if (!game) return expired;
      const seated = this.seated(caller.user);
      if (seated) return {text: copy.alreadySeated(seated.table.code), alert: true};
      if (messageId !== undefined) {
        this.o.outbox.edit(caller.user.telegram_id, messageId, {
          text: `${game.ui.icon} ${game.ui.name(caller.lang)}`,
        });
      }
      this.create(caller, game);
      return {};
    }
    const seated = this.seated(caller.user);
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
      case 'endok':
        if (!this.isHost(caller, table)) return {text: copy.hostOnly(), alert: true};
        if (table.status === 'playing') {
          const gameId = this.o.runner.gameOf(table.id);
          if (gameId !== undefined) this.o.runner.abort(gameId, 'host_ended', this.now());
        }
        return settle();
      case 'closeok':
        if (!this.isHost(caller, table)) return {text: copy.hostOnly(), alert: true};
        this.close(table, 'host_closed');
        return settle();
      case 'closeyes':
        // The same answer asked on the host's card (no message of its own to delete): closing retires the card.
        if (!this.isHost(caller, table)) return {text: copy.hostOnly(), alert: true};
        this.close(table, 'host_closed');
        return {};
      case 'endyes':
        // 🏁 結束本局 asked on the host's board (the owner's check, 2026-10-11): the end retires the board.
        if (!this.isHost(caller, table)) return {text: copy.hostOnly(), alert: true};
        if (table.status === 'playing') {
          const gameId = this.o.runner.gameOf(table.id);
          if (gameId !== undefined) this.o.runner.abort(gameId, 'host_ended', this.now());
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
        return this.claimHost(caller, seated);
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
        // 📜 / ⬅️ on the last section: the record or the section, edited in place, whatever the step.
        this.o.runner.showRecord(table.id, chatId, cb.arg === 'rec');
        return {};
      case 'rvrec':
      case 'rvback':
        // 📜 / ⬅️ on a finished game's review (Q28, in place of /history): until the table moves on.
        return this.o.runner.showReviewRecord(table.id, chatId, cb.arg === 'rvrec') ? {} : expired;
    }
    // 🚪 on the host's board (Q22): `out<N>` asks, `outok<N>` takes the seat out — answered by state (whether it can
    // still be taken out), since the phase may well have moved on while the host read the question.
    const out = /^out(ok)?(\d{1,2})$/.exec(cb.arg);
    if (out?.[1]) {
      if (!this.isHost(caller, table)) return {text: copy.hostOnly(), alert: true};
      return this.o.runner.removeSeat(table.id, Number(out[2]), this.now()).ok
        ? settle()
        : settle(expired.text);
    }
    // ⏭️'s question is about the phase it was asked in: once that has moved on, the question goes, with the popup.
    if (cb.step !== table.step) return cb.arg === 'skipok' ? settle(expired.text) : expired;
    if (cb.arg === 'leave') {
      this.leave(caller);
      return {};
    }
    if (!this.isHost(caller, table)) return {text: copy.hostOnly(), alert: true};
    if (cb.arg === 'end') {
      // Asked on the board itself (the owner's check, 2026-10-11: a question sent as a new message went unseen, and
      // 🏁 was pressed five times); the typed /end still asks in a message.
      if (!this.o.runner.askEnd(table.id, chatId, true)) this.end(caller);
      return {};
    }
    if (cb.arg === 'remind') return this.remind(table, caller.lang);
    if (out) {
      const seatNo = Number(out[2]);
      if (!this.o.runner.removable(table.id).includes(seatNo)) return expired;
      const info = tableContext(this.o.store, table.id, this.o.config.defaultLang).infos.find(
        (i) => i.seat === seatNo,
      );
      const label = copy.seat(seatNo, info?.name ?? '');
      this.confirm(
        caller,
        table,
        copy.confirmRemove(label),
        copy.confirmRemoveButton(),
        `outok${seatNo}`,
      );
      return {};
    }
    if (cb.arg === 'skip' || cb.arg === 'skipok') {
      // A phase with a grace (Werewolf's night) can't be cut short at once (Q21): the popup says when.
      const early = this.skipTooSoon(table, caller.lang);
      if (early) return {text: early, alert: true};
    }
    if (cb.arg === 'skip') {
      // ⏭️ asks first, saying what the defaults will do; the answer carries this step, so a phase that moves on
      // meanwhile makes it stale.
      const text = this.o.runner.skipText(table.id, chatId, caller.lang);
      if (!text) return {text: copy.reminded(0)};
      this.confirm(caller, table, text, copy.confirmSkipButton(), 'skipok');
      return {};
    }
    if (cb.arg === 'skipok') {
      return this.o.runner.skip(table.id, cb.step, this.now()).ok ? settle() : settle(expired.text);
    }
    if (cb.arg === 'close' && table.status === 'playing') {
      // A card left from before the game: the question in a message, as `/close` asks it.
      this.confirm(caller, table, copy.confirmCloseTable(), copy.confirmCloseButton(), 'closeok');
      return {};
    }
    if (table.status === 'playing') return {text: copy.notInLobby(), alert: true};
    return this.lobbyAction(caller, seated, cb.arg) ?? expired;
  }

  /**
   * 👑 接手房主 (04 §9 "host goes missing"): when the host has sent the bot nothing for HOST_CLAIM_AFTER_MS, anyone
   * seated may take over — to start, move on or end a game nobody else could. Audited; everyone is told.
   */
  private claimHost(caller: Caller, seated: Seated): Answer {
    const copy = tableCopy(caller.lang);
    const {table, seat} = seated;
    if (this.isHost(caller, table)) return {};
    const host = this.o.store.users.get(table.host_user_id);
    if (!hostIdle(host?.last_seen_at ?? null, this.now())) {
      return {text: copy.hostStillHere(HOST_CLAIM_AFTER_MS / 60_000), alert: true};
    }
    const id = caller.user.telegram_id;
    this.transferHost(table, id, id, 'host_claim');
    const name = displayName(caller.user);
    const ctx = tableContext(this.o.store, table.id, this.o.config.defaultLang);
    for (const a of ctx.audience) {
      if (a.chatId === id) continue;
      const c = tableCopy(a.lang);
      this.o.outbox.send(a.chatId, {
        text: c.hostClaimed(c.seat(seat.seat_no, name), HOST_CLAIM_AFTER_MS / 60_000),
      });
    }
    return {};
  }

  /**
   * The host's 🔔: the players the game waits for get their prompt again (it buzzes); the host learns how many —
   * except while whom it awaits is a secret (Werewolf's night), when the answer and the log say no number, and the
   * press counts the same whether anyone was left to remind (F2).
   */
  private remind(table: TableRow, lang: Lang): Answer {
    const copy = tableCopy(lang);
    if (table.status !== 'playing') return {text: copy.reminded(0)};
    const now = this.now();
    if (now - (this.reminded.get(table.id)?.at ?? -Infinity) < REMIND_COOLDOWN_MS) {
      return {text: copy.remindCooldown()};
    }
    const secret = this.o.runner.waitSecret(table.id);
    const n = this.o.runner.remind(table.id);
    if (n > 0 || secret) this.reminded.set(table.id, {at: now, step: table.step});
    this.o.log(`[table] ${table.code} host reminded${secret ? '' : ` ${n}`}`);
    return {text: secret ? copy.remindedSecret() : copy.reminded(n)};
  }

  /**
   * Why ⏭️ can't apply yet, while the game's grace runs (Werewolf's night: the shortest night plus 30 s, Q21) — unless
   * a 🔔 of this phase was at least {@link REMIND_GRACE_MS} ago. Undefined: it may.
   */
  private skipTooSoon(table: TableRow, lang: Lang): string | undefined {
    const after = this.o.runner.skipAfter(table.id);
    const now = this.now();
    if (after === undefined || now >= after) return undefined;
    const bell = this.reminded.get(table.id);
    if (bell && bell.step === table.step && now - bell.at >= REMIND_GRACE_MS) return undefined;
    return tableCopy(lang).skipTooSoon(Math.ceil((after - now) / 1000), REMIND_GRACE_MS / 1000);
  }

  // --- the system ------------------------------------------------------------------------------------------------

  /**
   * Close idle tables (TABLE_IDLE_CLOSE_MINUTES) and end abandoned games (GAME_IDLE_ABORT_HOURS), each with a
   * notice. The bot runs it every minute; history stays in the database.
   */
  sweep(): {closed: number} {
    const now = this.now();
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
        store.tables.bumpStep(table.id, this.now());
      });
    }
    this.seatsChanged(table.id);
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
    const seated = this.seated(user);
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
    const now = this.now();
    store.users.markUnreachable(chatId, now);
    const user = store.users.get(chatId);
    const seated = user && this.seated(user);
    if (!seated || seated.seat.status !== 'active') return;
    store.seats.setStatus(seated.table.id, seated.seat.seat_no, 'unreachable', now);
    this.o.log(`[table] ${seated.table.code} seat ${seated.seat.seat_no} unreachable (403)`);
    const label = (lang: Lang) => tableCopy(lang).seat(seated.seat.seat_no, displayName(user));
    this.tellHost(seated.table.id, chatId, (c, lang) => c.seatUnreachable(label(lang)));
    this.redraw(seated.table.id);
  }

  /** A user wrote again: if their seat was unreachable, it is active again and their chat catches up. */
  userBack(user: UserRow): void {
    if (user.active_table_id === null) return;
    const seat = this.o.store.seats.ofUser(user.active_table_id, user.telegram_id);
    if (!seat || seat.status !== 'unreachable') return;
    this.o.store.seats.setStatus(seat.table_id, seat.seat_no, 'active', this.now());
    const table = this.o.store.tables.get(seat.table_id)!;
    this.o.log(`[table] ${table.code} seat ${seat.seat_no} reachable again`);
    if (table.status === 'playing') {
      this.o.runner.resync(table.id, {chatId: user.telegram_id});
      this.o.runner.refresh(table.id);
    } else {
      this.refreshLobby(table.id, {fresh: user.telegram_id});
    }
  }

  // --- dev tools (built only outside prod; see dev/) ---------------------------------------------------------------

  /** Seat `count` fake players at the caller's lobby (dev). Returns the answer for the caller. */
  addFakes(caller: Caller, count: number): string {
    const seated = this.seated(caller.user);
    if (!seated) return tableCopy(caller.lang).notSeated();
    const {table} = seated;
    if (table.status === 'playing') return tableCopy(caller.lang).notInLobby();
    const game = this.o.games.get(table.game_type)!;
    const seats = this.o.store.seats.list(table.id);
    const room = Math.max(0, game.module.players.max - seats.length);
    const n = Math.min(room, Math.max(0, Math.floor(count)));
    const used = new Set(seats.map((s) => s.fake_name));
    const names = FAKE_NAMES.filter((name) => !used.has(name));
    const now = this.now();
    this.o.store.transaction(() => {
      for (let i = 0; i < n; i++) {
        this.o.store.seats.addFake(table.id, names[i] ?? `🤖 ${seats.length + i + 1}`, now);
      }
      this.o.store.tables.bumpStep(table.id, now);
    });
    this.o.log(`[dev] ${table.code} +${n} fake players`);
    this.seatsChanged(table.id);
    this.refreshLobby(table.id);
    return `🤖 +${n} (${seats.length + n}/${game.module.players.max})`;
  }

  /** Take a fake player's seat, leaving the fake in yours (dev `/dev as <seat>`). Returns the answer. */
  takeSeat(caller: Caller, target: number): string {
    const seated = this.seated(caller.user);
    if (!seated) return tableCopy(caller.lang).notSeated();
    const {table, seat} = seated;
    const other = this.o.store.seats.get(table.id, target);
    if (!other || other.kind !== 'fake') return `no fake player at seat ${target}`;
    const gameId = this.o.runner.gameOf(table.id);
    this.o.store.transaction(() => {
      this.o.store.seats.swapOccupants(table.id, seat.seat_no, target);
      if (gameId !== undefined) this.o.store.games.swapPlayers(gameId, seat.seat_no, target);
    });
    this.o.log(
      `[dev] ${table.code} ${caller.user.telegram_id} takes seat ${target} (was ${seat.seat_no})`,
    );
    // The owner's 矛盾 follows them (16): off where they were, as it was where they sit now.
    const stance = this.o.runner.stanceOf(table.id, seat.seat_no);
    if (gameId !== undefined && stance !== undefined) {
      this.o.runner.setStance(table.id, seat.seat_no, null, this.now());
      this.o.runner.setStance(table.id, target, stance, this.now());
    }
    if (gameId !== undefined) {
      this.o.runner.resync(table.id, {chatId: caller.user.telegram_id});
      this.o.runner.refresh(table.id);
      // The fake now in the caller's old seat may have a move to make.
      this.o.runner.nudge(table.id);
    } else {
      this.refreshLobby(table.id);
    }
    return `🎭 ${target}`;
  }

  /**
   * `/dev role [<role>|off]` (dev, 16): the role this table's game deals the owner from the next deal on — by its name in
   * either language or its id, one of the roles a deal at this count hands out — or at random again. Alone, what is set
   * and what can be. Returns the answer.
   */
  devRole(caller: Caller, name: string): string {
    const copy = tableCopy(caller.lang);
    const dev = this.o.dev;
    const seated = this.seated(caller.user);
    if (!dev) return messages(caller.lang).devUsage();
    if (!seated) return copy.notSeated();
    const {table} = seated;
    const game = this.o.games.get(table.game_type)!;
    const gameName = game.ui.name(caller.lang);
    const roleName = game.ui.roleName;
    if (!game.module.composition || !roleName) return copy.devNoRoles(gameName);
    const {roles} = this.devRoles(table, game);
    const list = roles
      .map((r) => roleName(r, caller.lang))
      .join(caller.lang === 'en' ? ', ' : '、');
    const wanted = name.normalize('NFKC').trim();
    const pinned = dev.prefs.pin(dev.owner, game.module.id);
    if (wanted === '') {
      const said =
        pinned === undefined
          ? undefined
          : copy.devPinPart(roleName(pinned, caller.lang), roles.includes(pinned));
      return copy.devRoleNow(gameName, said, list);
    }
    if (/^(off|random|none|0|隨機|隨便|關)$/i.test(wanted)) {
      dev.prefs.setPin(dev.owner, game.module.id, null);
      this.devRedraw(table);
      return copy.devRoleRandom(gameName);
    }
    const role = matchRole(wanted, roles, roleName);
    if (role === undefined) return copy.devRoleUnknown(wanted, list);
    dev.prefs.setPin(dev.owner, game.module.id, role);
    this.devRedraw(table);
    return copy.devRolePinned(roleName(role, caller.lang), gameName, table.status === 'playing');
  }

  /**
   * `/dev shield [on|off]` and `/dev spear [on|off]` (dev, 16; a game with a 矛盾 — Werewolf): during a game the
   * owner's stance now, else the one the next games start with. `on` sets that one — one at a time, so the other goes —
   * and `off` turns the 矛盾 off; alone it turns that one on, or off when it is on. Returns the answer.
   */
  devStance(caller: Caller, which: DevStance, arg: string): string {
    const copy = tableCopy(caller.lang);
    const dev = this.o.dev;
    const seated = this.seated(caller.user);
    if (!dev) return messages(caller.lang).devUsage();
    if (!seated) return copy.notSeated();
    const {table, seat} = seated;
    const game = this.o.games.get(table.game_type)!;
    if (!game.module.stance) return copy.devNoStance(game.ui.name(caller.lang));
    const want = onOff(arg);
    if (want === null) return messages(caller.lang).devUsage();
    const next = (now: DevStance | null): DevStance | null =>
      (want ?? now !== which) ? which : null;
    if (table.status === 'playing') {
      const stance = next(this.o.runner.stanceOf(table.id, seat.seat_no) ?? null);
      const result = this.o.runner.setStance(table.id, seat.seat_no, stance, this.now());
      return result.ok ? copy.devStanceNow(stance) : copy.devGameOver();
    }
    const stance = next(dev.prefs.stance(dev.owner));
    dev.prefs.setStance(dev.owner, stance);
    this.devRedraw(table);
    return copy.devStancePref(stance);
  }

  /**
   * `/dev god [on|off]` (dev, 16): 🔮 透視 — the owner's board lists the fake players' roles, in every game until turned
   * off; alone it turns over. A game in progress shows it at once. Returns the answer.
   */
  devSight(caller: Caller, arg: string): string {
    const dev = this.o.dev;
    if (!dev) return messages(caller.lang).devUsage();
    const want = onOff(arg);
    if (want === null) return messages(caller.lang).devUsage();
    const on = want ?? !dev.prefs.sight(dev.owner);
    dev.prefs.setSight(dev.owner, on);
    const seated = this.seated(caller.user);
    if (seated?.table.status === 'playing') this.o.runner.refresh(seated.table.id);
    else if (seated) this.devRedraw(seated.table);
    return tableCopy(caller.lang).devSightNow(on);
  }

  /**
   * A `dv` button (dev, 16; the app lets only the owner's presses through): 🧪's menu on the owner's lobby card — a
   * role to pin, 🎲 random, the 矛盾 for the next games, 🔮, ⬅️ — and 矛盾 on their board during a game. Answered by
   * state: a menu doesn't go stale with the seats.
   */
  devPress(caller: Caller, cb: CallbackData): Answer {
    const expired: Answer = {text: messages(caller.lang).buttonExpired()};
    const dev = this.o.dev;
    const seated = this.seated(caller.user);
    if (!dev || !seated || seated.table.code !== cb.code) return expired;
    const {table, seat} = seated;
    const game = this.o.games.get(table.game_type);
    if (!game) return expired;
    const onBoard = BOARD_STANCE.get(cb.arg);
    if (onBoard !== undefined) {
      // 矛盾 on the board: the owner's seat's stance now.
      if (this.o.runner.stanceOf(table.id, seat.seat_no) === undefined) return expired;
      const stance = onBoard === 'off' ? null : onBoard;
      const result = this.o.runner.setStance(table.id, seat.seat_no, stance, this.now());
      return result.ok ? {text: tableCopy(caller.lang).devStanceNow(stance)} : expired;
    }
    // The lobby card's menu: a card left from before the game has expired.
    if (table.status === 'playing') return expired;
    const key = this.menuKey(table.id, caller.user.telegram_id);
    const show = (view: LobbyView): Answer => {
      this.menus.set(key, view);
      this.refreshLobby(table.id, {only: caller.user.telegram_id});
      return {};
    };
    const inMenu = MENU_STANCE.get(cb.arg);
    if (inMenu !== undefined) {
      if (!game.module.stance) return expired;
      dev.prefs.setStance(dev.owner, inMenu === 'off' ? null : inMenu);
      return show({kind: 'dev'});
    }
    switch (cb.arg) {
      case 'menu':
        return show({kind: 'dev'});
      case 'back':
        return show({kind: 'main'});
      case 'rx':
        dev.prefs.setPin(dev.owner, game.module.id, null);
        return show({kind: 'dev'});
      case 'sg':
        if (!game.module.seatRoles) return expired;
        dev.prefs.setSight(dev.owner, !dev.prefs.sight(dev.owner));
        return show({kind: 'dev'});
    }
    const role = /^r_([A-Za-z0-9]{1,30})$/.exec(cb.arg)?.[1];
    if (role === undefined || !this.devRoles(table, game).roles.includes(role)) return expired;
    dev.prefs.setPin(dev.owner, game.module.id, role);
    return show({kind: 'dev'});
  }

  // --- internals ------------------------------------------------------------------------------------------------

  private now(): number {
    return this.o.scheduler.now();
  }

  private reply(caller: Caller, text: string): void {
    this.o.outbox.send(caller.user.telegram_id, {text});
  }

  private isHost(caller: Caller, table: TableRow): boolean {
    return table.host_user_id === caller.user.telegram_id;
  }

  /** Where a user sits, if anywhere. A pointer to a closed table (an interrupted close) is cleared on sight. */
  private seated(user: UserRow): Seated | undefined {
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

  /**
   * The roles 🎭 offers (dev, 16): those a deal at this table's count hands out, once each in the game's order — at
   * the game's limits while the table has fewer or more players, so the owner can pick before the fake players sit.
   */
  private devRoles(table: TableRow, game: GameDef): {roles: string[]; count: number} {
    const {min, max} = game.module.players;
    const seated = this.o.store.seats.list(table.id).length;
    const count = Math.min(max, Math.max(min, seated));
    const roles = game.module.composition?.(this.settingsOf(table, game), count) ?? [];
    return {roles: [...new Set(roles)], count};
  }

  /** The dev tools on the owner's own lobby card (16): undefined for anyone else, or a game without a dev option. */
  private devCard(
    table: TableRow,
    game: GameDef,
    chatId: number,
    lang: Lang,
  ): LobbyDev | undefined {
    const dev = this.o.dev;
    if (!dev || chatId !== dev.owner) return undefined;
    const roleName = game.ui.roleName;
    const pins = game.module.composition !== undefined && roleName !== undefined;
    const stance = game.module.stance !== undefined;
    const sight = game.module.seatRoles !== undefined && roleName !== undefined;
    if (!pins && !stance && !sight) return undefined;
    const {roles, count} = pins ? this.devRoles(table, game) : {roles: [], count: 0};
    const pinned = pins ? dev.prefs.pin(dev.owner, game.module.id) : undefined;
    return {
      pins,
      roles: roles.map((role) => ({role, name: roleName!(role, lang)})),
      count,
      pin:
        pinned === undefined
          ? null
          : {role: pinned, name: roleName!(pinned, lang), inPlay: roles.includes(pinned)},
      ...(stance ? {stance: dev.prefs.stance(dev.owner)} : {}),
      ...(sight ? {sight: dev.prefs.sight(dev.owner)} : {}),
    };
  }

  /** What the owner's dev tools add to a new deal (16): their pinned role at their seat, their 矛盾 set. */
  private devDeal(table: TableRow, game: GameDef): DevDeal | undefined {
    const dev = this.o.dev;
    if (!dev) return undefined;
    const seat = this.o.store.seats.ofUser(table.id, dev.owner);
    if (!seat || seat.status === 'left') return undefined;
    const role = game.module.composition ? dev.prefs.pin(dev.owner, game.module.id) : undefined;
    const stance = game.module.stance !== undefined ? dev.prefs.stance(dev.owner) : null;
    if (role === undefined && stance === null) return undefined;
    return {
      ...(role === undefined ? {} : {pins: [{seat: seat.seat_no, role}]}),
      ...(stance === null ? {} : {stances: [{seat: seat.seat_no, stance}]}),
    };
  }

  /** A dev preference changed (16): the owner's lobby card says so; a game in progress takes it at its next deal. */
  private devRedraw(table: TableRow): void {
    if (this.o.dev) this.refreshLobby(table.id, {only: this.o.dev.owner});
  }

  private settingsOf(table: TableRow, game: GameDef): Record<string, unknown> {
    let stored: unknown = {};
    try {
      stored = JSON.parse(table.settings_json);
    } catch {
      // A broken value falls back to the defaults, like any value the schema doesn't know.
    }
    const settings = {...game.module.settings.schema.parse(stored)} as Record<string, unknown>;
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
  private capable(need: string): boolean {
    return this.o.capabilities?.has(need) ?? false;
  }

  /**
   * `/join` without a code: the public tables the caller could join now, a button each (at most
   * {@link PUBLIC_LIST_MAX}); a private table still needs its code, and the message says so.
   */
  private publicTables(caller: Caller): void {
    const copy = tableCopy(caller.lang);
    const seated = this.seated(caller.user);
    if (seated) return this.reply(caller, copy.alreadySeated(seated.table.code));
    const {store} = this.o;
    const rows: UiButton[][] = [];
    for (const table of store.tables.listed()) {
      const game = this.o.games.get(table.game_type);
      if (!game) continue;
      const count = store.seats.list(table.id).length;
      if (count >= game.module.players.max) continue;
      const host = store.users.get(table.host_user_id);
      rows.push([
        {
          label: copy.publicTableButton(
            game.ui.icon,
            game.ui.name(caller.lang),
            table.code,
            host ? displayName(host) : '?',
            count,
            game.module.players.max,
          ),
          data: encodeCallback({ns: 'j', code: table.code, step: table.id, arg: ''}),
        },
      ]);
      if (rows.length >= PUBLIC_LIST_MAX) break;
    }
    if (rows.length === 0) return this.reply(caller, copy.noPublicTables());
    this.o.outbox.send(caller.user.telegram_id, {text: copy.publicTables(), buttons: rows});
  }

  /** `/rules` without a game, away from a table: a button per game. */
  private rulesPicker(caller: Caller): void {
    const games = this.o.games.list();
    if (games.length === 0) return this.reply(caller, tableCopy(caller.lang).noGames());
    const buttons: UiButton[][] = games.map((g) => [
      {
        label: `${g.ui.icon} ${g.ui.name(caller.lang)}`,
        data: encodeCallback({ns: 'r', code: '0', step: 0, arg: g.module.id}),
      },
    ]);
    this.o.outbox.send(caller.user.telegram_id, {
      text: tableCopy(caller.lang).rulesPick(),
      buttons,
    });
  }

  private picker(caller: Caller): void {
    const buttons: UiButton[][] = this.o.games.list().map((g) => [
      {
        label: `${g.ui.icon} ${g.ui.name(caller.lang)}`,
        data: encodeCallback({ns: 'n', code: '0', step: 0, arg: g.module.id}),
      },
    ]);
    this.o.outbox.send(caller.user.telegram_id, {text: tableCopy(caller.lang).pickGame(), buttons});
  }

  private create(caller: Caller, game: GameDef): void {
    // A picker answered after the owner paused new tables.
    if (this.paused) return this.reply(caller, tableCopy(caller.lang).maintenance());
    const {store} = this.o;
    const id = caller.user.telegram_id;
    const now = this.now();
    const mode: Mode = 'in_person';
    const settings = game.module.settings.defaults(1, mode);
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

  /** Ask a yes/no question with buttons that answer it (leave mid-game, end the game, close the table). */
  private confirm(
    caller: Caller,
    table: TableRow,
    question: string,
    yes: string,
    arg: string,
  ): void {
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

  private menuKey(tableId: number, chatId: number): string {
    return `${tableId}:${chatId}`;
  }

  /** The seats changed: an arrangement in progress starts over, and a chosen player may be someone else now. */
  private seatsChanged(tableId: number): void {
    for (const key of [...this.menus.keys()]) {
      if (!key.startsWith(`${tableId}:`)) continue;
      const view = this.menus.get(key)!;
      if (view.kind === 'seats') this.menus.set(key, {kind: 'seats', order: []});
      if (view.kind === 'player') this.menus.set(key, {kind: 'players'});
    }
  }

  private dropMenus(tableId: number): void {
    for (const key of [...this.menus.keys()])
      if (key.startsWith(`${tableId}:`)) this.menus.delete(key);
  }

  private forgetUntimed(tableId: number): void {
    for (const key of [...this.untimed.keys()])
      if (key.startsWith(`${tableId}:`)) this.untimed.delete(key);
  }

  /** Redraw what a table shows: the lobby cards, or the boards during a game. */
  private redraw(tableId: number): void {
    const table = this.o.store.tables.get(tableId);
    if (table?.status === 'playing') this.o.runner.refresh(tableId);
    else this.refreshLobby(tableId);
  }

  /**
   * Every lobby card of a table, edited to the current state (the outbox skips a card that didn't change).
   * `fresh` sends one chat's card (or everyone's: the post-game card) as a new message at the bottom instead;
   * a new lobby card is pinned, a post-game one isn't (the final board stays pinned).
   */
  private refreshLobby(tableId: number, opts: {fresh?: number | 'all'; only?: number} = {}): void {
    const ctx = tableContext(this.o.store, tableId, this.o.config.defaultLang);
    const {table} = ctx;
    if (table.status !== 'lobby' && table.status !== 'finished') return;
    const game = this.o.games.get(table.game_type);
    if (!game) return;
    const settings = this.settingsOf(table, game);
    const latest = this.o.store.games.latestOfTable(tableId);
    const history =
      table.status === 'finished' && game.ui.history !== undefined && latest !== undefined;
    // 誰是臥底's pair of the last game, for whoever played it to rate (07 §5.5).
    const pair =
      table.status === 'finished' && latest?.status === 'finished'
        ? this.o.words?.pairOf(latest.id)
        : undefined;
    const played = new Set(
      pair && latest ? this.o.store.games.players(latest.id).map((p) => p.user_id) : [],
    );
    for (const a of ctx.audience) {
      if (opts.only !== undefined && a.chatId !== opts.only) continue;
      // Still on the last game's result: the card comes when the outro ends (`outroDone`).
      if (this.o.runner.outroHeld(tableId, a.chatId)) continue;
      const menu = this.menus.get(this.menuKey(tableId, a.chatId));
      const dev = this.devCard(table, game, a.chatId, a.lang);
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
        ...(this.o.capabilities ? {capabilities: this.o.capabilities} : {}),
        // The start waits for its content (6b: a custom theme's batch): every card says so.
        ...(this.preparing.has(tableId) ? {preparing: true} : {}),
        inviteLink: this.inviteLink(table.code),
        lastGame: table.status === 'finished' ? this.lastGame(ctx, a.lang) : undefined,
        history,
        claim: !a.host && hostIdle(ctx.hostSeenAt, this.now()),
        ...(pair && latest && played.has(a.chatId)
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

  /**
   * 👍 / 👎 on the post-game card (07 §5.5): the pair of the table's last game, rated by someone who played it —
   * answered by state (the game's id rides in the step); the same button again takes the rating back. Their card shows
   * ✓ on it; the pair is retired once the table's 👎 outweigh its 👍 (`WordPairs.rate`).
   */
  private ratePair(caller: Caller, cb: CallbackData): Answer {
    const copy = tableCopy(caller.lang);
    const expired: Answer = {text: messages(caller.lang).buttonExpired()};
    const words = this.o.words;
    const seated = this.seated(caller.user);
    if (!words || !seated || seated.table.code !== cb.code || seated.table.status !== 'finished') {
      return expired;
    }
    const game = this.o.store.games.latestOfTable(seated.table.id);
    const id = caller.user.telegram_id;
    if (
      !game ||
      game.id !== cb.step ||
      game.status !== 'finished' ||
      game.pair_id === null ||
      !this.o.store.games.players(game.id).some((p) => p.user_id === id)
    ) {
      return expired;
    }
    const wanted = cb.arg === 'u' ? 1 : cb.arg === 'd' ? -1 : undefined;
    if (wanted === undefined) return expired;
    const next = words.ratingOf(game.id, id) === wanted ? null : wanted;
    words.rate(game.id, id, next, this.now());
    this.refreshLobby(seated.table.id, {only: id});
    return {text: next === null ? copy.unrated() : copy.rated(next === 1)};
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
      return copy.seat(seat, user ? displayName(user) : (player?.fake_name ?? '🤖'));
    });
    return names.length
      ? copy.lastWinners(names.join(lang === 'en' ? ', ' : '、'))
      : copy.lastAborted();
  }

  /** Send the host a notice about someone else (a join, a leave, a 403), in the host's language. */
  private tellHost(
    tableId: number,
    about: number,
    text: (copy: ReturnType<typeof tableCopy>, lang: Lang) => string,
  ): void {
    const ctx = tableContext(this.o.store, tableId, this.o.config.defaultLang);
    const host = ctx.audience.find((a) => a.host);
    if (!host || host.chatId === about) return;
    this.o.outbox.send(host.chatId, {text: text(tableCopy(host.lang), host.lang)});
  }

  /**
   * ▶️: start the game (or a rematch). Returns why it can't, or nothing once it has started — or once it waits for its
   * content (6b: a custom theme's batch from the local LLMs, 07 §5.4), outside this handler: every card says so, and
   * the game starts when the batch is in or the wait is over (`prepared`: that second call).
   */
  private start(caller: Caller, seated: Seated, prepared = false): string | undefined {
    const copy = tableCopy(caller.lang);
    const {table} = seated;
    if (!this.isHost(caller, table)) return copy.hostOnly();
    if (table.status !== 'lobby' && table.status !== 'finished') return copy.notInLobby();
    if (this.paused) return copy.maintenance();
    if (this.preparing.has(table.id)) return copy.preparingWait();
    const game = this.o.games.get(table.game_type)!;
    const seats = this.o.store.seats.list(table.id);
    const {min, max} = game.module.players;
    if (seats.length < min || seats.length > max)
      return copy.cantStartCount(seats.length, min, max);
    const settings = this.settingsOf(table, game);
    const [issue] = settingsIssues(game, settings, seats.length, table.mode, caller.lang);
    if (issue) return copy.cantStartIssue(issue);
    const ready = prepared ? undefined : this.o.runner.prepare(table.id, this.now());
    if (ready) {
      this.preparing.add(table.id);
      const {step, settings_json: settingsJson} = table;
      this.o.log(`[table] ${table.code} start waits for its words`);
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
      this.o.store.seats.arrange(table.id, this.shuffle(seats.map((s) => s.seat_no)));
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
      this.o.outbox.retire(
        {chatId: a.chatId, tableId: table.id, kind: 'lobby'},
        {
          text:
            words.gameStarted(table.mode === 'online') +
            (missed ? `\n${words.themeMissed(missed)}` : ''),
        },
      );
    }
    this.dropMenus(table.id);
    // Outside prod, the owner's dev tools (16): a pinned role, a 矛盾 — after an online table's seats are dealt.
    this.o.runner.start(table.id, this.now(), this.devDeal(table, game));
    return undefined;
  }

  /**
   * A start's content is ready (6b: a custom theme's batch written, or the wait over): the game starts — if the table
   * is as the host left it (same step, same settings, still theirs, still between games); else the card is drawn
   * again, and the next ▶️ deals at once from what was written.
   */
  private afterPrepare(caller: Caller, tableId: number, step: number, settingsJson: string): void {
    this.preparing.delete(tableId);
    const seated = this.seated(caller.user);
    const table = seated?.table;
    if (!seated || !table || table.id !== tableId || table.step !== step) {
      return this.refreshLobby(tableId);
    }
    if (table.settings_json !== settingsJson) return this.refreshLobby(tableId);
    const problem = this.start(caller, seated, true);
    if (problem) {
      this.reply(caller, problem);
      this.refreshLobby(tableId);
    }
  }

  /** The host's lobby buttons. Undefined = an argument this build doesn't know (treated as expired). */
  private lobbyAction(caller: Caller, seated: Seated, arg: string): Answer | undefined {
    const copy = tableCopy(caller.lang);
    const {table} = seated;
    const chatId = caller.user.telegram_id;
    const key = this.menuKey(table.id, chatId);
    const now = this.now();
    const {store} = this.o;
    const show = (view: LobbyView): Answer => {
      this.menus.set(key, view);
      // Leaving a typed setting's question (6b) forgets it: the next text is a move or table talk again.
      if (view.kind !== 'text') this.typing.delete(chatId);
      this.refreshLobby(table.id);
      return {};
    };
    // 🏁 結束牌桌: the question on the host's own card (the owner's check, 2026-10-11: sent as a new message under a card
    // at the top of the chat, it went unseen and the button seemed dead); ✅ is `closeyes`, 取消 the main card.
    if (arg === 'close') return show({kind: 'close'});
    if (arg === 'go') {
      const problem = this.start(caller, seated);
      return problem ? {text: problem, alert: true} : {};
    }
    if (arg === 'lock' || arg === 'unlock') {
      store.tables.setLocked(table.id, arg === 'lock', now);
      return show(this.menus.get(key) ?? {kind: 'main'});
    }
    if (arg === 'pub' || arg === 'priv') {
      // Listed by `/join` without a code, or not (the default). No seat changes, so the step stays.
      const listed = arg === 'pub';
      store.transaction(() => {
        store.tables.setPublic(table.id, listed, now);
        store.audit.record(
          {
            action: listed ? 'table_public' : 'table_private',
            telegramId: chatId,
            detail: table.code,
          },
          now,
        );
      });
      this.o.log(`[table] ${table.code} ${listed ? 'public' : 'private'}`);
      return show(this.menus.get(key) ?? {kind: 'main'});
    }
    if (arg === 'mm') return show({kind: 'main'});
    if (arg === 'ms') return show({kind: 'settings'});
    if (arg === 'ma') return show({kind: 'seats', order: []});
    if (arg === 'mp') return show({kind: 'players'});
    // 🔀's 🎲 隨機 and 重來: drawn since P1, answered as expired until the owner's live run (2026-10-03).
    if (arg === 'ar') {
      this.arrange(table, this.shuffle(store.seats.list(table.id).map((s) => s.seat_no)));
      return show({kind: 'main'});
    }
    if (arg === 'ax') return show({kind: 'seats', order: []});
    const game = this.o.games.get(table.game_type)!;
    if (arg === 'sm') {
      // Q52 (the friends' games on prod, 2026-10-18: 不公布 and 人數一樣多 lost on the way to 線上): what the host changed
      // stays; only a setting still at the old mode's default takes the new mode's (the timers follow the mode).
      const mode: Mode = table.mode === 'online' ? 'in_person' : 'online';
      const players = store.seats.list(table.id).length;
      const settings = carrySettings(
        this.settingsOf(table, game),
        game.module.settings.defaults(players, table.mode) as Record<string, unknown>,
        game.module.settings.defaults(players, mode) as Record<string, unknown>,
      );
      store.transaction(() => {
        store.tables.setMode(table.id, mode, now);
        store.tables.setSettings(
          table.id,
          JSON.stringify(game.module.settings.schema.parse(settings)),
          now,
        );
      });
      this.forgetUntimed(table.id);
      return show({kind: 'settings'});
    }
    const [, verb, number] = /^([sapktgdux])(\d{1,2})$/.exec(arg) ?? [];
    if (!verb || number === undefined) return undefined;
    const n = Number(number);
    switch (verb) {
      case 's': {
        const field = game.module.settings.fields[n];
        if (!field) return undefined;
        const settings = this.settingsOf(table, game);
        // A menu drawn before 自訂 was switched off can still show a toggle that no longer applies — or one this bot
        // can't offer any more (6b: the theme without the LLMs).
        if (field.shown && !field.shown(settings)) return show({kind: 'settings'});
        if (field.needs !== undefined && !this.capable(field.needs))
          return show({kind: 'settings'});
        if (field.text) {
          // A typed setting (6b: 🎨 自訂主題): the host's next text is its value (`settingTyped`).
          this.typing.set(chatId, {tableId: table.id, index: n, until: now + TYPED_SETTING_MS});
          return show({kind: 'text', field: n});
        }
        const value = settings[field.key] as string | number | boolean;
        const at = field.values.indexOf(value);
        let next = field.values[(at + 1) % field.values.length];
        if (field.stepper) {
          // A stepper's middle button (the owner's check of Q29, 2026-10-09) is 不限時, its list's first value — and,
          // pressed again, the value set before it (Q32), else the mode's default, else the lowest timed one.
          const off = field.values[0];
          const memo = `${table.id}:${field.key}`;
          if (value !== off) {
            this.untimed.set(memo, value);
            next = off;
          } else {
            const fallback = game.module.settings.defaults(
              store.seats.list(table.id).length,
              table.mode,
            ) as Record<string, unknown>;
            next =
              [this.untimed.get(memo), fallback[field.key], field.values[1]].find(
                (v): v is string | number | boolean =>
                  v !== off && field.values.includes(v as string | number | boolean),
              ) ?? off;
            this.untimed.delete(memo);
          }
        }
        const parsed = game.module.settings.schema.parse({...settings, [field.key]: next});
        store.tables.setSettings(table.id, JSON.stringify(parsed), now);
        return show(field.group ? {kind: 'group', group: field.group} : {kind: 'settings'});
      }
      case 'd':
      case 'u': {
        // A stepper's ➖ / ➕ (Q29): one value down or up the list, stopping at its top and — ➖ — above 不限時, the
        // list's first value, which only the middle button sets (the owner's check, 2026-10-09); ➕ leaves it.
        const field = game.module.settings.fields[n];
        if (!field?.stepper) return undefined;
        const settings = this.settingsOf(table, game);
        if (field.shown && !field.shown(settings)) return show({kind: 'settings'});
        const menu: LobbyView = field.group
          ? {kind: 'group', group: field.group}
          : {kind: 'settings'};
        const at = field.values.indexOf(settings[field.key] as string | number | boolean);
        const lowest = Math.min(1, field.values.length - 1);
        const to =
          verb === 'u' ? Math.min(field.values.length - 1, at + 1) : at > lowest ? at - 1 : at;
        if (at !== -1 && to !== at) {
          const parsed = game.module.settings.schema.parse({
            ...settings,
            [field.key]: field.values[to],
          });
          store.tables.setSettings(table.id, JSON.stringify(parsed), now);
        }
        return show(menu);
      }
      case 'g': {
        // A group's own menu, opened by the field it starts with (if it still applies).
        const field = game.module.settings.fields[n];
        if (!field?.group) return undefined;
        const settings = this.settingsOf(table, game);
        if (field.shown && !field.shown(settings)) return show({kind: 'settings'});
        return show({kind: 'group', group: field.group});
      }
      case 'x': {
        // 🗑️ on a typed setting's question (6b): back to its default (no theme), and to the settings.
        const field = game.module.settings.fields[n];
        if (!field?.text) return undefined;
        const settings = this.settingsOf(table, game);
        const parsed = game.module.settings.schema.parse({...settings, [field.key]: null});
        store.tables.setSettings(table.id, JSON.stringify(parsed), now);
        return show({kind: 'settings'});
      }
      case 'a': {
        const view = this.menus.get(key);
        const order = view?.kind === 'seats' ? view.order : [];
        const seats = store.seats.list(table.id).map((s) => s.seat_no);
        if (!seats.includes(n) || order.includes(n)) return show({kind: 'seats', order});
        const next = [...order, n];
        if (next.length < seats.length) return show({kind: 'seats', order: next});
        this.arrange(table, next);
        return show({kind: 'main'});
      }
      case 'p':
        return show({kind: 'player', seat: n});
      case 'k': {
        const problem = this.kickSeat(caller, seated, n);
        return problem ? {text: problem, alert: true} : show({kind: 'players'});
      }
      case 't': {
        const target = store.seats.get(table.id, n);
        if (!target || target.kind !== 'human' || target.user_id === null) return undefined;
        if (target.user_id === chatId) return show({kind: 'main'});
        this.transferHost(table, target.user_id, chatId);
        this.menus.delete(key);
        return {};
      }
    }
    return undefined;
  }

  /** Renumber the seats in the host's clockwise order (or a random one). */
  private arrange(table: TableRow, order: number[]): void {
    const now = this.now();
    this.o.store.transaction(() => {
      this.o.store.seats.arrange(table.id, order);
      this.o.store.tables.bumpStep(table.id, now);
    });
    this.o.log(`[table] ${table.code} seats arranged`);
  }

  /** 👢 / `/kick`: the host removes someone from a lobby. Returns why not, or nothing once done. */
  private kickSeat(caller: Caller, seated: Seated, seatNo: number): string | undefined {
    const copy = tableCopy(caller.lang);
    const {table} = seated;
    if (!this.isHost(caller, table)) return copy.hostOnly();
    if (table.status === 'playing') return copy.notInLobby();
    if (!Number.isInteger(seatNo)) return copy.kickUsage();
    const target = this.o.store.seats.get(table.id, seatNo);
    if (!target) return copy.noSuchSeat(seatNo);
    if (target.user_id === caller.user.telegram_id) return copy.kickSelf();
    this.o.store.audit.record(
      {
        action: 'kick',
        telegramId: caller.user.telegram_id,
        detail: `${table.code} seat ${seatNo} ${target.user_id ?? 'fake'}`,
      },
      this.now(),
    );
    this.remove({table, seat: target}, 'kicked');
    return undefined;
  }

  private transferHost(
    table: TableRow,
    to: number,
    from: number | null,
    action: 'host_transfer' | 'host_claim' = 'host_transfer',
  ): void {
    const now = this.now();
    this.o.store.transaction(() => {
      this.o.store.tables.setHost(table.id, to, now);
      this.o.store.audit.record(
        {action, telegramId: from ?? undefined, detail: `${table.code} ${to}`},
        now,
      );
    });
    this.o.log(`[table] ${table.code} host -> ${to}`);
    const user = this.o.store.users.get(to);
    const lang = this.langOf(user);
    this.o.outbox.send(to, {text: tableCopy(lang).youAreHost(table.code)});
    this.redraw(table.id);
  }

  private langOf(user: UserRow | undefined): Lang {
    return user
      ? langFor(user.lang, user.language_code, this.o.config.defaultLang)
      : this.o.config.defaultLang;
  }

  /**
   * Someone leaves a table, or is removed. In a lobby (or between games) the seat goes and the others move up; during
   * a game it is marked 🚪 and the game waits — the host can end it (04 §9). The host's role passes to the lowest
   * human seat; a table with no humans left closes.
   */
  private remove(seated: Seated, how: 'left' | 'kicked'): void {
    const {store} = this.o;
    const {table, seat} = seated;
    const now = this.now();
    const userId = seat.user_id;
    const user = userId === null ? undefined : store.users.get(userId);
    const lang = this.langOf(user);
    const copy = tableCopy(lang);
    const name = seat.kind === 'fake' ? (seat.fake_name ?? '🤖') : user ? displayName(user) : '?';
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
      this.transferHost(table, humans[0]!.user_id!, null);
    }
    this.seatsChanged(table.id);
    if (playing) {
      // The game records it first (Q22): whether the host may now take the seat out depends on it.
      this.o.runner.seatLeft(table.id, seat.seat_no, now);
      const ctx = tableContext(store, table.id, this.o.config.defaultLang);
      // A game with defaults (Avalon) goes on: whenever it waits only for seats that left, it applies theirs.
      const goesOn = Boolean(this.o.games.get(table.game_type)?.module.skip);
      const removable = this.o.runner.removable(table.id).includes(seat.seat_no);
      for (const a of ctx.audience) {
        const c = tableCopy(a.lang);
        const text =
          c.seatLeftGame(c.seat(seat.seat_no, name)) +
          (goesOn ? `\n${c.seatLeftGoesOn()}` : '') +
          (a.host && removable ? `\n${c.seatLeftHostRemove()}` : '') +
          (a.host ? `\n${goesOn ? c.seatLeftHostEnd() : c.seatLeftHostHint()}` : '');
        this.o.outbox.send(a.chatId, {text});
      }
      return;
    }
    this.refreshLobby(table.id);
    // The host removed this seat themselves; a leave they hear about.
    if (how === 'left') {
      const count = store.seats.list(table.id).length;
      this.tellHost(table.id, userId ?? -1, (c) => c.leftNotice(name, count));
    }
  }

  /**
   * Close a table: its game (if one is running) ends, every seat is freed, and every chat's lobby card and prompts
   * are closed and unpinned, with a notice. The rows stay for history.
   */
  private close(table: TableRow, reason: string): void {
    const {store} = this.o;
    const now = this.now();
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
    this.dropMenus(table.id);
    this.forgetUntimed(table.id);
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
      this.o.outbox.send(a.chatId, {text: notice, silent: true});
    }
  }
}

/**
 * The settings after a switch between 面對面 and 線上 (Q52, 2026-10-19): each setting the host changed stays as it is; one
 * still at the old mode's default takes the new mode's — so the timers come on for 線上 and go for 面對面, while 不公布
 * or 人數一樣多 set before the switch survive it. Until Q52 every setting went back to the new mode's defaults.
 */
export function carrySettings(
  current: Record<string, unknown>,
  oldDefaults: Record<string, unknown>,
  newDefaults: Record<string, unknown>,
): Record<string, unknown> {
  const out: Record<string, unknown> = {...newDefaults};
  for (const [key, value] of Object.entries(current))
    if (JSON.stringify(value) !== JSON.stringify(oldDefaults[key])) out[key] = value;
  return out;
}
