import type {Lang} from '@boardless/engine';
import type {Caller} from '../app/caller.js';
import {tableContext} from '../runtime/context.js';
import type {TalkRoute} from '../runtime/talk.js';
import type {TableRow} from '../store/tables.js';
import {displayName} from '../store/users.js';
import {tableCopy} from './copy.js';
import type {TableParts} from './shared.js';
import type {TableServiceOptions} from './service.js';

/** Table talk: one relayed message per player per this long (04 §8's volume guard: each costs a send per seat). */
const TALK_INTERVAL_MS = 1_000;
/** A relayed message is cut at this many characters. */
const TALK_MAX = 500;

/** Who hears a seat now, as the runner routes it (undefined: no game, everyone else at the table). */
type Route = (TalkRoute & {to: number[]}) | undefined;

/**
 * Table talk at an online table (04 §8): a seated player's plain text, relayed to whoever may hear it now — never
 * stored, never logged. During a game the AI seats that may hear it are listeners too (N6b): it is news for their
 * next request; and an AI seat's own words (its answer's `say`) are relayed the same way.
 */
export class Talk {
  constructor(private readonly rt: TableParts) {}

  private get o(): TableServiceOptions {
    return this.rt.o;
  }

  /** When each player's last message was relayed. */
  private readonly talked = new Map<number, number>();
  /** When each AI seat's last words were, by `tableId:seat`. */
  private readonly aiTalked = new Map<string, number>();

  /**
   * Table talk at an online table (04 §8): plain text a seated player sends — that the game didn't read — goes to the
   * others as "💬 3 號 小王：……", silently; during a game the game says who hears it (Avalon's evil channel during the
   * assassination). Never stored, never logged. False when the caller isn't at an online table, or no other person is
   * there to read it before the game: the router answers.
   */
  relay(caller: Caller, text: string): boolean {
    const seated = this.rt.seated(caller.user);
    if (!seated || seated.table.mode !== 'online' || seated.seat.status !== 'active') return false;
    const copy = tableCopy(caller.lang);
    const {table, seat} = seated;
    const id = caller.user.telegram_id;
    const now = this.rt.now();
    // During a game and on its result, the talk's last line answers.
    const refuse = (answer: string): boolean => {
      const answered =
        this.o.runner.answer(table.id, id, answer, text) ||
        this.rt.results.answer(table, id, answer, text);
      if (!answered) this.rt.reply(caller, answer);
      return true;
    };
    if (now - (this.talked.get(id) ?? -Infinity) < TALK_INTERVAL_MS) {
      return refuse(copy.talkTooFast());
    }
    const route = this.o.runner.talk(table.id, seat.seat_no);
    if (route === null) return refuse(copy.cantTalkNow());
    const alone = (): boolean =>
      tableContext(this.o.store, table.id, this.o.config.defaultLang).audience.length < 2;
    if (route === undefined && alone()) return false;
    this.talked.set(id, now);
    this.deliver(table, seat.seat_no, displayName(caller.user), text, route, true);
    return true;
  }

  /**
   * An AI seat's words (its answer's `say`, 04 §7), on the channel its request named: to the people and the AI seats
   * that may hear it now, like a person's — one a second, cut alike. False when they weren't relayed: the seat can't
   * talk now, the game routes it elsewhere since, or it spoke less than a second ago.
   */
  aiSay(tableId: number, seat: number, text: string, channel: string): boolean {
    const table = this.o.store.tables.get(tableId);
    const row = this.o.store.seats.get(tableId, seat);
    if (!table || table.mode !== 'online' || row?.kind !== 'ai') return false;
    const route = this.o.runner.talk(tableId, seat);
    if (!route || route.channel !== channel) return false;
    const key = `${tableId}:${seat}`;
    const now = this.rt.now();
    if (now - (this.aiTalked.get(key) ?? -Infinity) < TALK_INTERVAL_MS) return false;
    this.aiTalked.set(key, now);
    this.deliver(table, seat, row.fake_name ?? '🤖', text, route, false);
    return true;
  }

  /**
   * One message of table talk, to everyone the route lets hear it but its speaker: people's chats as "💬 3 號 小王：……",
   * silent, in each reader's language — or, during a game and on its result, a line of the talk above the card, the
   * speaker's own too; during a game, AI seats as news (`onAiTalk`), saying whether a person spoke.
   */
  private deliver(
    table: TableRow,
    from: number,
    name: string,
    text: string,
    route: Route,
    person: boolean,
  ): void {
    const body = [...text.trim()].slice(0, TALK_MAX).join('');
    const ctx = tableContext(this.o.store, table.id, this.o.config.defaultLang);
    const heard = route !== undefined && this.o.runner.hear(table.id, from, body, route);
    for (const a of heard ? [] : ctx.audience) {
      if (route === undefined && this.rt.results.hear(ctx, a, from, body)) continue;
      if (a.seat === from) continue;
      if (route && !route.to.includes(a.seat)) continue;
      const c = tableCopy(a.lang);
      const label = route ? route.label(a.lang) : c.channelTable();
      this.o.outbox.send(a.chatId, {
        text: c.talkLine(label, c.seat(from, name), body),
        silent: true,
      });
    }
    const gameId = this.o.runner.gameOf(table.id);
    if (!route || gameId === undefined || !this.o.onAiTalk) return;
    for (const a of ctx.ai) {
      if (a.seat === from || !route.to.includes(a.seat)) continue;
      this.o.onAiTalk(
        gameId,
        a.seat,
        {kind: 'talk', from, channel: route.channel, text: body},
        person,
      );
    }
  }
}
