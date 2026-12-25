import type {Mode, UiButton} from '@boardless/engine';
import type {Answer, Caller} from '../app/caller.js';
import type {TableRow} from '../store/tables.js';
import {messages} from '../copy/i18n.js';
import {displayName} from '../store/users.js';
import {encodeCallback} from '../transport/callback.js';
import {tableCopy} from './copy.js';
import {newTableButtons, newTablePage, rulesButtons} from './entry.js';
import type {LobbyView} from './lobby.js';
import type {TableServiceOptions} from './service.js';
import type {Seated, TableParts} from './shared.js';

/** After a typed setting's button (6b: 🎨 自訂主題), the host's next text is taken as its value for this long. */
const TYPED_SETTING_MS = 5 * 60_000;
/** How many public tables `/join` lists at most: the most recently active first. */
const PUBLIC_LIST_MAX = 8;

/**
 * The host's pages on the lobby card (04 §4): the settings (toggles, steppers with 不限時, groups, typed settings), ⋯ and
 * what is behind it, the seats' clockwise arrangement, the players, 🎮's page; and what is sent as a message — 🎲 開新桌's
 * page, 📖 怎麼玩, the rules, the public tables.
 */
export class Menus {
  constructor(private readonly rt: TableParts) {}

  private get o(): TableServiceOptions {
    return this.rt.o;
  }

  /** The host's lobby-card menu, per table and chat (in memory: a restart shows the main card again). */
  private readonly views = new Map<string, LobbyView>();

  /**
   * A stepper's value from before its middle button set 不限時 (Q32), per table and field, which the button gives back
   * (in memory, kept across games: after a restart it gives the mode's default; forgotten with the mode or the table).
   */
  private readonly untimed = new Map<string, string | number | boolean>();

  /** Hosts who pressed a typed setting's button (6b: 🎨 自訂主題): which table and field, and until when (in memory). */
  private readonly typing = new Map<number, {tableId: number; index: number; until: number}>();

  /** Whether this user's next text is a typed setting's value (6b): the log masks it, like table talk. */
  typingSetting(userId: number): boolean {
    const typing = this.typing.get(userId);
    return typing !== undefined && this.rt.now() <= typing.until;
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
    const seated = this.rt.seated(caller.user);
    const table = seated?.table;
    if (
      this.rt.now() > typing.until ||
      !table ||
      table.id !== typing.tableId ||
      !this.rt.isHost(caller, table) ||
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
      this.rt.reply(caller, copy.typedSettingInvalid(field.text.max));
      return true;
    }
    const settings = this.rt.settingsOf(table, game);
    const parsed = game.module.settings.schema.parse({...settings, [field.key]: value});
    this.o.store.tables.setSettings(table.id, JSON.stringify(parsed), this.rt.now());
    this.views.set(this.menuKey(table.id, id), {kind: 'settings'});
    this.rt.service.refreshLobby(table.id);
    this.rt.reply(
      caller,
      copy.typedSettingSet(game.ui.settingLabel(field.key, caller.lang), value),
    );
    return true;
  }

  /** The host's lobby buttons. Undefined = an argument this build doesn't know (treated as expired). */
  lobbyAction(caller: Caller, seated: Seated, arg: string): Answer | undefined {
    const copy = tableCopy(caller.lang);
    const {table} = seated;
    const chatId = caller.user.telegram_id;
    const key = this.menuKey(table.id, chatId);
    const now = this.rt.now();
    const {store} = this.o;
    const show = (view: LobbyView): Answer => {
      this.views.set(key, view);
      // Leaving a typed setting's question (6b) forgets it: the next text is a move or table talk again.
      if (view.kind !== 'text') this.typing.delete(chatId);
      this.rt.service.refreshLobby(table.id);
      return {};
    };
    // 🏁 結束牌桌: the question on the host's own card (the owner's check, 2026-10-11: sent as a new message under a card
    // at the top of the chat, it went unseen and the button seemed dead); ✅ is `closeyes`, 取消 the main card.
    if (arg === 'close') return show({kind: 'close'});
    if (arg === 'go') {
      const problem = this.rt.service.start(caller, seated);
      return problem ? {text: problem, alert: true} : {};
    }
    if (arg === 'lock' || arg === 'unlock') {
      store.tables.setLocked(table.id, arg === 'lock', now);
      return show(this.views.get(key) ?? {kind: 'main'});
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
      return show(this.views.get(key) ?? {kind: 'main'});
    }
    if (arg === 'mm') return show({kind: 'main'});
    // 🎮 換遊戲 (20261225's 04 §1): the other games on the host's card, then the change itself.
    if (arg === 'mg') return show({kind: 'game'});
    if (arg.startsWith('to_')) {
      const to = this.o.games.get(arg.slice(3));
      return to && this.rt.change.to(caller, table, to);
    }
    if (arg === 'ms') return show({kind: 'settings'});
    if (arg === 'ma') return show({kind: 'seats', order: []});
    if (arg === 'mx') return show({kind: 'more'});
    if (arg === 'mp') return show({kind: 'players'});
    // 🔀's 🎲 隨機 and 重來: drawn since P1, answered as expired until the owner's live run (2026-10-03).
    if (arg === 'ar') {
      this.arrange(table, this.rt.shuffle(store.seats.list(table.id).map((s) => s.seat_no)));
      return show({kind: 'main'});
    }
    if (arg === 'ax') return show({kind: 'seats', order: []});
    const game = this.o.games.get(table.game_type)!;
    if (arg === 'rd') {
      // ↩️ 恢復預設: every rule back to this mode's default; the mode itself stays.
      const defaults = game.module.settings.defaults(store.seats.list(table.id).length, table.mode);
      store.tables.setSettings(table.id, JSON.stringify(defaults), now);
      this.forgetUntimed(table.id);
      show({kind: 'settings'});
      return {text: copy.defaultsSet()};
    }
    if (arg === 'mol' || arg === 'mip') {
      // Q52 (the friends' games on prod, 2026-10-18: 不公布 and 人數一樣多 lost on the way to 線上): what the host changed
      // stays; only a setting still at the old mode's default takes the new mode's (the timers follow the mode).
      const mode: Mode = arg === 'mol' ? 'online' : 'in_person';
      if (mode === table.mode) return show({kind: 'settings'});
      const players = store.seats.list(table.id).length;
      const settings = carrySettings(
        this.rt.settingsOf(table, game),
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
        const settings = this.rt.settingsOf(table, game);
        // A menu drawn before 自訂 was switched off can still show a toggle that no longer applies — or one this bot
        // can't offer any more (6b: the theme without the LLMs).
        if (field.shown && !field.shown(settings)) return show({kind: 'settings'});
        if (field.needs !== undefined && !this.rt.capable(field.needs))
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
        const settings = this.rt.settingsOf(table, game);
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
        const settings = this.rt.settingsOf(table, game);
        if (field.shown && !field.shown(settings)) return show({kind: 'settings'});
        return show({kind: 'group', group: field.group});
      }
      case 'x': {
        // 🗑️ on a typed setting's question (6b): back to its default (no theme), and to the settings.
        const field = game.module.settings.fields[n];
        if (!field?.text) return undefined;
        const settings = this.rt.settingsOf(table, game);
        const parsed = game.module.settings.schema.parse({...settings, [field.key]: null});
        store.tables.setSettings(table.id, JSON.stringify(parsed), now);
        return show({kind: 'settings'});
      }
      case 'a': {
        const view = this.views.get(key);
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
        const problem = this.rt.host.kickSeat(caller, seated, n);
        return problem ? {text: problem, alert: true} : show({kind: 'players'});
      }
      case 't': {
        const target = store.seats.get(table.id, n);
        if (!target || target.kind !== 'human' || target.user_id === null) return undefined;
        if (target.user_id === chatId) return show({kind: 'main'});
        this.rt.host.transferHost(table, target.user_id, chatId);
        this.views.delete(key);
        return {};
      }
    }
    return undefined;
  }

  /** Renumber the seats in the host's clockwise order (or a random one). */
  private arrange(table: TableRow, order: number[]): void {
    const now = this.rt.now();
    this.o.store.transaction(() => {
      this.o.store.seats.arrange(table.id, order);
      this.o.store.tables.bumpStep(table.id, now);
    });
    this.o.log(`[table] ${table.code} seats arranged`);
  }

  private menuKey(tableId: number, chatId: number): string {
    return `${tableId}:${chatId}`;
  }

  /** The seats changed: an arrangement in progress starts over, and a chosen player may be someone else now. */
  seatsChanged(tableId: number): void {
    for (const key of [...this.views.keys()]) {
      if (!key.startsWith(`${tableId}:`)) continue;
      const view = this.views.get(key)!;
      if (view.kind === 'seats') this.views.set(key, {kind: 'seats', order: []});
      if (view.kind === 'player') this.views.set(key, {kind: 'players'});
    }
  }

  dropMenus(tableId: number): void {
    for (const key of [...this.views.keys()])
      if (key.startsWith(`${tableId}:`)) this.views.delete(key);
  }

  forgetUntimed(tableId: number): void {
    for (const key of [...this.untimed.keys()])
      if (key.startsWith(`${tableId}:`)) this.untimed.delete(key);
  }

  /**
   * `/join` without a code: the public tables the caller could join now, a button each (at most
   * {@link PUBLIC_LIST_MAX}); a private table still needs its code, and the message says so.
   */
  publicTables(caller: Caller): void {
    const copy = tableCopy(caller.lang);
    const seated = this.rt.seated(caller.user);
    if (seated) return this.rt.reply(caller, copy.alreadySeated(seated.table.code));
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
    if (rows.length === 0) {
      return this.rt.reply(caller, copy.noPublicTables(), newTableButtons(caller.lang));
    }
    this.o.outbox.send(caller.user.telegram_id, {text: copy.publicTables(), buttons: rows});
  }

  /** `/rules` without a game, away from a table: a button per game. */
  rulesPicker(caller: Caller): void {
    const games = this.o.games.list();
    if (games.length === 0) return this.rt.reply(caller, tableCopy(caller.lang).noGames());
    this.rt.reply(caller, tableCopy(caller.lang).rulesPick(), rulesButtons(games, caller.lang));
  }

  /** 📖 怎麼玩 (`/help`): how a table comes about, the commands, the rules of each game; 🎲 for someone without a table. */
  howTo(caller: Caller): void {
    this.rt.reply(caller, messages(caller.lang).help(), [
      ...rulesButtons(this.o.games.list(), caller.lang),
      ...(this.rt.seated(caller.user) ? [] : newTableButtons(caller.lang)),
    ]);
  }

  /** 🎲 開新桌's page, set as this host's last table was. */
  picker(caller: Caller): void {
    const mode = this.lastMode(caller);
    this.o.outbox.send(
      caller.user.telegram_id,
      newTablePage(this.o.games.list(), mode, caller.lang),
    );
  }

  /** 線上 or 面對面 pressed on 🎲's page: the page says so, in place. */
  pickerMode(caller: Caller, mode: Mode, messageId: number): void {
    this.o.outbox.edit(
      caller.user.telegram_id,
      messageId,
      newTablePage(this.o.games.list(), mode, caller.lang),
    );
  }

  /** What a new table of this host starts as: online or in person, as their last one; the first is in person. */
  lastMode(caller: Caller): Mode {
    return this.o.store.tables.lastMode(caller.user.telegram_id) ?? 'in_person';
  }

  /** The menu a chat's lobby card shows now, if not the main card. */
  viewOf(tableId: number, chatId: number): LobbyView | undefined {
    return this.views.get(this.menuKey(tableId, chatId));
  }

  /** A chat's lobby card shows this menu next. */
  setView(tableId: number, chatId: number, view: LobbyView): void {
    this.views.set(this.menuKey(tableId, chatId), view);
  }

  /** A command was sent instead of a typed setting's value (6b): the wait is forgotten. */
  forgetTyping(userId: number): void {
    this.typing.delete(userId);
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
