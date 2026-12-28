import type {Profile} from '@boardless/ai-protocol';
import type {GameDef, Lang} from '@boardless/engine';
import type {Answer, Caller} from '../app/caller.js';
import {messages} from '../copy/i18n.js';
import {profileId} from '../runtime/ai.js';
import {nameless} from '../runtime/context.js';
import type {SeatRow} from '../store/seats.js';
import type {TableRow} from '../store/tables.js';
import {tableCopy} from '../tables/copy.js';
import {nextSize, type LobbyAi, type LobbyView} from '../tables/lobby.js';
import type {TableServiceOptions} from '../tables/service.js';
import {lastSeatedFirst, type Seated, type TableParts} from '../tables/shared.js';
import type {CallbackData} from '../transport/callback.js';

/** A `p_<name>` press: a profile's own name, after its game's dot. */
const PROFILE_ARG = /^p_([a-z0-9-]{1,30})$/;
/** An `f_<n>` press: fill the table up to n seats. */
const FILL_ARG = /^f_(\d{1,2})$/;

/** A profile as a seat keeps it, with its version (Q71): `werewolf.steady@3`. */
const stored = (profile: Profile): string => `${profile.id}@${profile.version}`;

/**
 * An AI seat's name (04 §10): the profile's names in order, 🤖 first, the first one the table doesn't use; when every
 * one is taken, the same names again with a number.
 */
export function aiName(names: readonly string[], used: ReadonlySet<string | null>): string {
  for (let round = 1; ; round++) {
    for (const name of names) {
      const candidate = round === 1 ? `🤖 ${name}` : `🤖 ${name} ${round}`;
      if (!used.has(candidate)) return candidate;
    }
  }
}

/**
 * The host's 🤖 on the lobby card of an online table (N6b, 04 §10; 20261225's 04 §2): a part of the table service of its
 * own ({@link TableParts}), as the dev tools' lobby half is. 🤖 +1 seats the AI player the AI service offers for the game
 * here, or asks which when it offers several, and reads 🤖 已滿 at a full table; 🤖 補到 N 人 seats as many as it takes
 * to be the next size the game is usually played at; 🤖 −1 takes the one who sat down last away again (⋯ → 👥 → 👢 takes
 * any). The buttons are the bot's own namespace `ai` (`ai:<code>:<step>:<arg>`: `menu`, `back`, `p_<name>`, `f_<n>`,
 * `less`), answered by state, the limits checked then.
 */
export class AiLobby {
  constructor(private readonly rt: TableParts) {}

  private get o(): TableServiceOptions {
    return this.rt.o;
  }

  /**
   * What 🤖 offers on the host's card, or undefined for no 🤖 button. Only an online table can seat one more, with AI
   * players switched on and a profile offered for its game here; one who sits here can be taken away wherever they do.
   */
  card(table: TableRow, seats: readonly SeatRow[], game: GameDef, lang: Lang): LobbyAi | undefined {
    const {ai} = this.o;
    const remove = seats.some((s) => s.kind === 'ai');
    const profiles =
      ai?.enabled() && table.mode === 'online' ? ai.profiles.forGame(game.module.id) : [];
    if (!ai || profiles.length === 0) return remove ? {profiles: [], remove, notes: []} : undefined;
    const fill = nextSize(game, seats.length);
    return {
      profiles: profiles.map((p) => ({
        name: p.id.slice(game.module.id.length + 1),
        about: lang === 'en' ? p.about.en : p.about.zh,
      })),
      ...(fill === undefined ? {} : {fill}),
      remove,
      notes: ai.profiles.failure === undefined ? [] : [tableCopy(lang).aiDown()],
    };
  }

  /**
   * What keeps a table with AI seats from starting (04 §10, Q68): an in-person table, where they can't hear what is
   * said aloud (the mode switched after they sat). The lobby card lists it; ▶️ refuses with it.
   */
  issues(table: TableRow, seats: readonly SeatRow[], lang: Lang): string[] {
    const seated = seats.some((s) => s.kind === 'ai' && s.status !== 'left');
    return seated && table.mode !== 'online' ? [tableCopy(lang).aiOnlineOnly()] : [];
  }

  /**
   * Who plays an AI seat on when its table changes to `game` (🎮, 20261225's Q3): that game's player of the same name,
   * `spy.steady@2` → `werewolf.steady@1`, in the version offered now. Undefined when the game has none here. The owner's
   * switch doesn't count: the seat is taken already, and falls back as it did.
   */
  counterpart(game: GameDef, seat: SeatRow): string | undefined {
    if (seat.ai_profile === null) return undefined;
    const id = profileId(seat.ai_profile);
    const profile = this.o.ai?.profiles.find(game.module.id, id.slice(id.indexOf('.') + 1));
    return profile && stored(profile);
  }

  /** An `ai` press (the host's 🤖), answered by state: for the host, at their table, between games. */
  press(caller: Caller, cb: CallbackData): Answer {
    const expired: Answer = {text: messages(caller.lang).buttonExpired()};
    const seated = this.rt.seated(caller.user);
    if (!seated || seated.table.code !== cb.code) return expired;
    const {table} = seated;
    if (!this.rt.isHost(caller, table)) return expired;
    if (table.status !== 'lobby' && table.status !== 'finished') return expired;
    const game = this.o.games.get(table.game_type);
    if (!game) return expired;
    const chatId = caller.user.telegram_id;
    const show = (view: LobbyView): Answer => {
      this.rt.menus.setView(table.id, chatId, view);
      this.rt.service.refreshLobby(table.id, {only: chatId});
      return {};
    };
    if (cb.arg === 'back') return show({kind: 'main'});
    if (cb.arg === 'menu') {
      const seats = this.o.store.seats.list(table.id);
      if (!this.card(table, seats, game, caller.lang)?.profiles.length) return expired;
      // Which one? Nobody can sit down.
      const {max} = game.module.players;
      return seats.length >= max
        ? {text: tableCopy(caller.lang).tableFull(table.code, max), alert: true}
        : show({kind: 'ai'});
    }
    // Before what seating one needs: someone who sits here can go without the service, switched off, or in person.
    if (cb.arg === 'less') return this.takeAway(caller, seated, game);
    const {ai} = this.o;
    if (!ai || table.mode !== 'online') return expired;
    if (!ai.enabled()) return {text: tableCopy(caller.lang).aiOff(), alert: true};
    const size = FILL_ARG.exec(cb.arg)?.[1];
    if (size !== undefined) {
      const profile = this.usual(table, game);
      if (!profile) return expired;
      const seated = this.o.store.seats.list(table.id).length;
      // Pressed twice, or someone sat down meanwhile: they are that many already.
      return Number(size) > seated
        ? this.add(caller, table, game, profile, Number(size) - seated)
        : {};
    }
    const name = PROFILE_ARG.exec(cb.arg)?.[1];
    const profile = name === undefined ? undefined : ai.profiles.find(game.module.id, name);
    return profile ? this.add(caller, table, game, profile, 1) : expired;
  }

  /** 🤖 −1: the AI player who sat down last leaves, as with 👢. Pressed once too often, nobody is left to go. */
  private takeAway(caller: Caller, seated: Seated, game: GameDef): Answer {
    const {table} = seated;
    const seats = this.o.store.seats.list(table.id);
    const [last] = seats.filter((s) => s.kind === 'ai').toSorted(lastSeatedFirst);
    if (!last) return {};
    const problem = this.rt.host.kickSeat(caller, seated, last.seat_no);
    if (problem !== undefined) return {text: problem, alert: true};
    const name = last.fake_name ?? nameless(last.kind, last.seat_no);
    return {
      text: tableCopy(caller.lang).aiLeft(name, seats.length - 1, game.module.players.max),
    };
  }

  /**
   * Who fills the seats where several AI players are offered: the one seated here last; before any sat, the one prod
   * offers (dev and staging list the baselines beside it, and first).
   */
  private usual(table: TableRow, game: GameDef): Profile | undefined {
    const profiles = this.o.ai?.profiles.forGame(game.module.id) ?? [];
    const last = this.o.store.seats
      .list(table.id)
      .findLast((s) => s.ai_profile !== null)?.ai_profile;
    return (
      profiles.find((p) => last && p.id === profileId(last)) ??
      profiles.find((p) => p.environments.includes('prod')) ??
      profiles[0]
    );
  }

  /**
   * Seat this many AI players of a profile, or as many as the limits leave: the table's seats, and `AI_MAX_SEATS` across
   * the bot (Q70), both checked now. The step moves once, as for any seat change.
   */
  private add(
    caller: Caller,
    table: TableRow,
    game: GameDef,
    profile: Profile,
    wanted: number,
  ): Answer {
    const {store} = this.o;
    const {maxSeats} = this.o.ai!;
    const copy = tableCopy(caller.lang);
    const seats = store.seats.list(table.id);
    const {max} = game.module.players;
    if (seats.length >= max) return {text: copy.tableFull(table.code, max), alert: true};
    const count = Math.min(wanted, max - seats.length, maxSeats - store.seats.countAi());
    if (count <= 0) return {text: copy.aiCapReached(maxSeats), alert: true};
    const used = new Set(seats.map((s) => s.fake_name));
    const names: string[] = [];
    for (let i = 0; i < count; i++) {
      const name = aiName(profile.names, used);
      used.add(name);
      names.push(name);
    }
    const now = this.rt.now();
    store.transaction(() => {
      for (const name of names) store.seats.addAi(table.id, name, stored(profile), now);
      store.tables.bumpStep(table.id, now);
    });
    this.o.log(
      `[table] ${table.code} +${count} AI player${count === 1 ? '' : 's'} (${stored(profile)})`,
    );
    this.rt.menus.seatsChanged(table.id);
    this.rt.service.refreshLobby(table.id);
    const total = seats.length + count;
    return {
      text: wanted === 1 ? copy.aiSeated(names[0]!, total, max) : copy.aiFilled(count, total, max),
    };
  }
}
