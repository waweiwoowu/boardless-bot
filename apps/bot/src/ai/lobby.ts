import type {Profile} from '@boardless/ai-protocol';
import type {GameDef, Lang} from '@boardless/engine';
import type {Answer, Caller} from '../app/caller.js';
import {messages} from '../copy/i18n.js';
import {profileId} from '../runtime/ai.js';
import type {SeatRow} from '../store/seats.js';
import type {TableRow} from '../store/tables.js';
import {tableCopy} from '../tables/copy.js';
import type {LobbyAi, LobbyView} from '../tables/lobby.js';
import type {TableServiceOptions} from '../tables/service.js';
import type {TableParts} from '../tables/shared.js';
import type {CallbackData} from '../transport/callback.js';

/** A `p_<name>` press: a profile's own name, after its game's dot. */
const PROFILE_ARG = /^p_([a-z0-9-]{1,30})$/;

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
 * The host's 🤖 AI 玩家 menu (N6b, 04 §10): a part of the table service of its own ({@link TableParts}), as the dev
 * tools' lobby half is. At an online table, a `+1` per AI profile the AI service offers for the game here; in dev, the
 * owner's 🎲 假玩家（測試）+1 first, so fakes and AI players are added in one place. An AI seat leaves as any seat does
 * (👥 → 👢). The buttons are the bot's own namespace `ai` (`ai:<code>:<step>:<arg>`: `menu`, `back`, `fk`,
 * `p_<name>`), answered by state, like the dev tools' menu: each press seats one, the limits checked then.
 */
export class AiLobby {
  constructor(private readonly rt: TableParts) {}

  private get o(): TableServiceOptions {
    return this.rt.o;
  }

  /**
   * What the 🤖 menu offers on the host's card (`chatId`), or undefined for no 🤖 button: an online table with AI
   * profiles offered for its game here, or the owner's card in dev.
   */
  card(table: TableRow, game: GameDef, chatId: number, lang: Lang): LobbyAi | undefined {
    const {ai, dev} = this.o;
    const fakes = dev !== undefined && dev.owner === chatId;
    const online = table.mode === 'online';
    const on = ai?.enabled() ?? false;
    const profiles = ai && on && online ? ai.profiles.forGame(game.module.id) : [];
    if (!fakes && profiles.length === 0) return undefined;
    const copy = tableCopy(lang);
    const notes: string[] = [];
    if (ai && !online) notes.push(copy.aiOnlineOnly());
    else if (ai && !on) notes.push(copy.aiOff());
    else if (ai && profiles.length === 0) notes.push(copy.aiNone());
    else if (ai?.profiles.failure !== undefined) notes.push(copy.aiDown());
    return {
      profiles: profiles.map((p) => ({
        name: p.id.slice(game.module.id.length + 1),
        about: lang === 'en' ? p.about.en : p.about.zh,
      })),
      fakes,
      notes,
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

  /** An `ai` press (the host's 🤖 menu), answered by state: for the host, at their table, between games. */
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
    const menu = this.card(table, game, chatId, caller.lang);
    if (cb.arg === 'back') return show({kind: 'main'});
    if (cb.arg === 'menu') return menu ? show({kind: 'ai'}) : expired;
    if (cb.arg === 'fk') {
      // The owner's fake players (dev): the dev tools seat them, as `/dev fake` does.
      if (!menu?.fakes) return expired;
      return {text: this.rt.devLobby.addFakes(caller, 1)};
    }
    const name = PROFILE_ARG.exec(cb.arg)?.[1];
    if (name === undefined) return expired;
    return this.add(caller, table, game, name, expired);
  }

  /** Seat one AI player of a profile (`+1`): the limits checked now (Q70), the step moved as for any seat change. */
  private add(
    caller: Caller,
    table: TableRow,
    game: GameDef,
    name: string,
    expired: Answer,
  ): Answer {
    const {ai, store} = this.o;
    const copy = tableCopy(caller.lang);
    if (!ai || table.mode !== 'online') return expired;
    if (!ai.enabled()) return {text: copy.aiOff(), alert: true};
    const profile = ai.profiles.find(game.module.id, name);
    if (!profile) return expired;
    const seats = store.seats.list(table.id);
    const {max} = game.module.players;
    if (seats.length >= max) return {text: copy.tableFull(table.code, max), alert: true};
    if (store.seats.countAi() >= ai.maxSeats) {
      return {text: copy.aiCapReached(ai.maxSeats), alert: true};
    }
    const seatName = aiName(profile.names, new Set(seats.map((s) => s.fake_name)));
    const now = this.rt.now();
    store.transaction(() => {
      store.seats.addAi(table.id, seatName, stored(profile), now);
      store.tables.bumpStep(table.id, now);
    });
    this.o.log(`[table] ${table.code} +1 AI player (${stored(profile)})`);
    this.rt.menus.seatsChanged(table.id);
    this.rt.service.refreshLobby(table.id);
    return {text: copy.aiSeated(seatName, seats.length + 1, max)};
  }
}
