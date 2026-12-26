import type {Lang, RenderContext, SeatInfo} from '@boardless/engine';
import type {Store} from '../store/database.js';
import type {SeatRow} from '../store/seats.js';
import type {TableRow} from '../store/tables.js';
import {displayName, type UserRow} from '../store/users.js';
import {langFor} from '../copy/i18n.js';

/** A seat that can be sent messages: a human, seated and reachable. Its chat is the user's private chat. */
export interface Audience {
  seat: number;
  chatId: number;
  lang: Lang;
  host: boolean;
}

/**
 * An AI seat (N6b, 04 §6): the AI service reads for it what a person in that seat would read, in the host's language
 * (the table's), and plays it under its profile (`werewolf.steady@3`).
 */
export interface AiSeat {
  seat: number;
  profile: string;
  lang: Lang;
}

/** After this long without a word from the host, any seated player may take the host's place (04 §9). */
export const HOST_CLAIM_AFTER_MS = 10 * 60_000;

/** Online, whoever tapped or typed this recently is looking at the chat: what is new there comes without a buzz (Q8). */
export const JUST_HERE_MS = 30_000;

/** Whether this chat's user has tapped or typed within {@link JUST_HERE_MS}. */
export function justHere(store: Store, chatId: number, now: number): boolean {
  const at = store.users.get(chatId)?.last_seen_at;
  return at != null && now - at < JUST_HERE_MS;
}

/** One table as the renderers need it, read fresh from the store. */
export interface TableContext {
  table: TableRow;
  /** When the host last sent the bot anything (`users.last_seen_at`): an idle host can be replaced. */
  hostSeenAt: number | null;
  seats: SeatRow[];
  /** Names and states for every seat (the UI's {@link SeatInfo}). */
  infos: SeatInfo[];
  /** The seats that get messages. */
  audience: Audience[];
  /** The AI seats still seated: what the game tells them goes to the AI service, never the outbox. */
  ai: AiSeat[];
}

/** The name of a seat without a user, when it has none of its own: 🎲 a fake player's, 🤖 an AI player's. */
export function nameless(kind: SeatRow['kind'], seatNo: number): string {
  return `${kind === 'ai' ? '🤖' : '🎲'} ${seatNo}`;
}

/** A fake or AI player's display name, or a human's (their `/name`, else their Telegram first name). */
export function seatName(seat: SeatRow, user: UserRow | undefined): string {
  if (seat.kind !== 'human') return seat.fake_name ?? nameless(seat.kind, seat.seat_no);
  return user ? displayName(user) : String(seat.user_id);
}

export function tableContext(store: Store, tableId: number, defaultLang: Lang): TableContext {
  const table = store.tables.get(tableId);
  if (!table) throw new Error(`no table ${tableId}`);
  const seats = store.seats.list(tableId);
  const infos: SeatInfo[] = [];
  const audience: Audience[] = [];
  const ai: AiSeat[] = [];
  const hostUser = store.users.get(table.host_user_id);
  const hostLang = hostUser
    ? langFor(hostUser.lang, hostUser.language_code, defaultLang)
    : defaultLang;
  for (const seat of seats) {
    const user = seat.user_id === null ? undefined : store.users.get(seat.user_id);
    const host = seat.user_id !== null && seat.user_id === table.host_user_id;
    infos.push({
      seat: seat.seat_no,
      name: seatName(seat, user),
      host,
      fake: seat.kind === 'fake',
      status: seat.status,
    });
    if (seat.kind === 'human' && seat.status === 'active' && user) {
      audience.push({
        seat: seat.seat_no,
        chatId: user.telegram_id,
        lang: langFor(user.lang, user.language_code, defaultLang),
        host,
      });
    }
    if (seat.kind === 'ai' && seat.status !== 'left' && seat.ai_profile !== null) {
      ai.push({seat: seat.seat_no, profile: seat.ai_profile, lang: hostLang});
    }
  }
  const hostSeenAt = hostUser?.last_seen_at ?? null;
  return {table, seats, infos, audience, ai, hostSeenAt};
}

/** Whether the host has been quiet long enough for someone else to take over (04 §9 "host goes missing"). */
export function hostIdle(hostSeenAt: number | null, now: number): boolean {
  return hostSeenAt !== null && now - hostSeenAt >= HOST_CLAIM_AFTER_MS;
}

/** The render context for one reader (or for everyone: no `me`). */
export function renderContext(ctx: TableContext, lang: Lang, me?: number): RenderContext {
  return {
    lang,
    code: ctx.table.code,
    mode: ctx.table.mode,
    seats: ctx.infos,
    ...(me === undefined ? {} : {me}),
  };
}
