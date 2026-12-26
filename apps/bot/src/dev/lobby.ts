import type {DevDeal, DevStance, GameDef, Lang} from '@boardless/engine';
import type {Answer, Caller} from '../app/caller.js';
import {messages} from '../copy/i18n.js';
import type {TableRow} from '../store/tables.js';
import {tableCopy} from '../tables/copy.js';
import {nextSize, type LobbyDev, type LobbyView} from '../tables/lobby.js';
import type {TableServiceOptions} from '../tables/service.js';
import type {TableParts} from '../tables/shared.js';
import type {CallbackData} from '../transport/callback.js';

/** Names the dev tools give fake players (dev only). */
const FAKE_NAMES = [
  '🎲 阿福',
  '🎲 小美',
  '🎲 大雄',
  '🎲 Nova',
  '🎲 Pixel',
  '🎲 Lulu',
  '🎲 Momo',
  '🎲 Kiki',
  '🎲 Bobo',
  '🎲 Dodo',
  '🎲 Echo',
  '🎲 Fifi',
];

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

/** 矛盾 behind ⋯ on the owner's card (16): `gs` the shield, `gp` the spear, `gn` off. */
const GAME_STANCE = new Map<string, DevStance | 'off'>([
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

/**
 * The dev tools' lobby half (16, built only outside prod): fake players, `/dev as`, the owner's pinned role, 矛盾 and
 * 🔮 — their commands, 🧪's menu on the owner's lobby card, and what they add to a new deal. Beside the rest of the dev
 * tools (`tools.ts`, `prefs.ts`); the service only delegates.
 */
export class DevLobby {
  constructor(private readonly rt: TableParts) {}

  private get o(): TableServiceOptions {
    return this.rt.o;
  }

  /** Seat `count` fake players at the caller's lobby (dev). Returns the answer for the caller. */
  addFakes(caller: Caller, count: number): string {
    const seated = this.rt.seated(caller.user);
    if (!seated) return tableCopy(caller.lang).notSeated();
    const {table} = seated;
    if (table.status === 'playing') return tableCopy(caller.lang).notInLobby();
    const game = this.o.games.get(table.game_type)!;
    const seats = this.o.store.seats.list(table.id);
    const room = Math.max(0, game.module.players.max - seats.length);
    const n = Math.min(room, Math.max(0, Math.floor(count)));
    const used = new Set(seats.map((s) => s.fake_name));
    const names = FAKE_NAMES.filter((name) => !used.has(name));
    const now = this.rt.now();
    this.o.store.transaction(() => {
      for (let i = 0; i < n; i++) {
        this.o.store.seats.addFake(table.id, names[i] ?? `🎲 ${seats.length + i + 1}`, now);
      }
      this.o.store.tables.bumpStep(table.id, now);
    });
    this.o.log(`[dev] ${table.code} +${n} fake players`);
    this.rt.menus.seatsChanged(table.id);
    this.rt.service.refreshLobby(table.id);
    return `🎲 +${n} (${seats.length + n}/${game.module.players.max})`;
  }

  /** Take a fake player's seat, leaving the fake in yours (dev `/dev as <seat>`). Returns the answer. */
  takeSeat(caller: Caller, target: number): string {
    const seated = this.rt.seated(caller.user);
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
      this.o.runner.setStance(table.id, seat.seat_no, null, this.rt.now());
      this.o.runner.setStance(table.id, target, stance, this.rt.now());
    }
    if (gameId !== undefined) {
      this.o.runner.resync(table.id, {chatId: caller.user.telegram_id});
      this.o.runner.refresh(table.id);
      // The fake now in the caller's old seat may have a move to make.
      this.o.runner.nudge(table.id);
    } else {
      this.rt.service.refreshLobby(table.id);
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
    const seated = this.rt.seated(caller.user);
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
    const seated = this.rt.seated(caller.user);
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
      const result = this.o.runner.setStance(table.id, seat.seat_no, stance, this.rt.now());
      return result.ok ? copy.devStanceNow(stance) : copy.devGameOver();
    }
    const stance = next(dev.prefs.stance(dev.owner));
    dev.prefs.setStance(dev.owner, stance);
    this.devRedraw(table);
    return copy.devStancePref(stance);
  }

  /**
   * `/dev god [on|off]` (dev, 16): 🔮 透視 — ⋯ on the owner's card lists the fake players' roles, in every game until
   * turned off; alone it turns over. A game in progress shows it at once. Returns the answer.
   */
  devSight(caller: Caller, arg: string): string {
    const dev = this.o.dev;
    if (!dev) return messages(caller.lang).devUsage();
    const want = onOff(arg);
    if (want === null) return messages(caller.lang).devUsage();
    const on = want ?? !dev.prefs.sight(dev.owner);
    dev.prefs.setSight(dev.owner, on);
    const seated = this.rt.seated(caller.user);
    if (seated?.table.status === 'playing') this.o.runner.refresh(seated.table.id);
    else if (seated) this.devRedraw(seated.table);
    return tableCopy(caller.lang).devSightNow(on);
  }

  /**
   * A `dv` button (dev, 16; the app lets only the owner's presses through): 🧪's menu on the owner's lobby card — fake
   * players (`fk` one, `f_<n>` up to n), a role to pin, 🎲 random, the 矛盾 for the next games, 🔮, ⬅️ — and 矛盾
   * behind ⋯ during a game. Answered by state: a menu doesn't go stale with the seats.
   */
  devPress(caller: Caller, cb: CallbackData): Answer {
    const expired: Answer = {text: messages(caller.lang).buttonExpired()};
    const dev = this.o.dev;
    const seated = this.rt.seated(caller.user);
    if (!dev || !seated || seated.table.code !== cb.code) return expired;
    const {table, seat} = seated;
    const game = this.o.games.get(table.game_type);
    if (!game) return expired;
    const inGame = GAME_STANCE.get(cb.arg);
    if (inGame !== undefined) {
      // 矛盾 during a game: the owner's seat's stance now.
      if (this.o.runner.stanceOf(table.id, seat.seat_no) === undefined) return expired;
      const stance = inGame === 'off' ? null : inGame;
      const result = this.o.runner.setStance(table.id, seat.seat_no, stance, this.rt.now());
      return result.ok ? {text: tableCopy(caller.lang).devStanceNow(stance)} : expired;
    }
    // The lobby card's menu: a card left from before the game has expired.
    if (table.status === 'playing') return expired;
    const show = (view: LobbyView): Answer => {
      this.rt.menus.setView(table.id, caller.user.telegram_id, view);
      this.rt.service.refreshLobby(table.id, {only: caller.user.telegram_id});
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
      case 'fk':
        return {text: this.addFakes(caller, 1)};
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
    const size = /^f_(\d{1,2})$/.exec(cb.arg)?.[1];
    if (size !== undefined) {
      return {
        text: this.addFakes(caller, Number(size) - this.o.store.seats.list(table.id).length),
      };
    }
    const role = /^r_([A-Za-z0-9]{1,30})$/.exec(cb.arg)?.[1];
    if (role === undefined || !this.devRoles(table, game).roles.includes(role)) return expired;
    dev.prefs.setPin(dev.owner, game.module.id, role);
    return show({kind: 'dev'});
  }

  /**
   * The roles 🎭 offers (dev, 16): those a deal at this table's count hands out, once each in the game's order — at
   * the game's limits while the table has fewer or more players, so the owner can pick before the fake players sit.
   */
  private devRoles(table: TableRow, game: GameDef): {roles: string[]; count: number} {
    const {min, max} = game.module.players;
    const seated = this.o.store.seats.list(table.id).length;
    const count = Math.min(max, Math.max(min, seated));
    const roles = game.module.composition?.(this.rt.settingsOf(table, game), count) ?? [];
    return {roles: [...new Set(roles)], count};
  }

  /** The dev tools on the owner's own lobby card (16): undefined for anyone else. */
  devCard(table: TableRow, game: GameDef, chatId: number, lang: Lang): LobbyDev | undefined {
    const dev = this.o.dev;
    if (!dev || chatId !== dev.owner) return undefined;
    const roleName = game.ui.roleName;
    const pins = game.module.composition !== undefined && roleName !== undefined;
    const stance = game.module.stance !== undefined;
    const sight = game.module.seatRoles !== undefined && roleName !== undefined;
    const {roles, count} = pins ? this.devRoles(table, game) : {roles: [], count: 0};
    const pinned = pins ? dev.prefs.pin(dev.owner, game.module.id) : undefined;
    const fill = nextSize(game, this.o.store.seats.list(table.id).length);
    return {
      ...(fill === undefined ? {} : {fill}),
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
  devDeal(table: TableRow, game: GameDef): DevDeal | undefined {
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
    if (this.o.dev) this.rt.service.refreshLobby(table.id, {only: this.o.dev.owner});
  }
}
