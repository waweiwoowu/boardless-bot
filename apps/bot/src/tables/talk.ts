import type {Caller} from '../app/caller.js';
import {tableContext} from '../runtime/context.js';
import {displayName} from '../store/users.js';
import {tableCopy} from './copy.js';
import type {TableParts} from './shared.js';
import type {TableServiceOptions} from './service.js';

/** Table talk: one relayed message per player per this long (04 §8's volume guard: each costs a send per seat). */
const TALK_INTERVAL_MS = 1_000;
/** A relayed message is cut at this many characters. */
const TALK_MAX = 500;

/**
 * Table talk at an online table (04 §8): a seated player's plain text, relayed to whoever may hear it now — never
 * stored, never logged. N6 adds AI seats as listeners here.
 */
export class Talk {
  constructor(private readonly rt: TableParts) {}

  private get o(): TableServiceOptions {
    return this.rt.o;
  }

  /** When each player's last message was relayed. */
  private readonly talked = new Map<number, number>();

  /**
   * Table talk at an online table (04 §8): plain text a seated player sends — that the game didn't read — goes to the
   * others as "💬 3 號 小王：……", silently; during a game the game says who hears it (Avalon's evil channel during the
   * assassination). Never stored, never logged. False when the caller isn't at an online table: the router answers.
   */
  relay(caller: Caller, text: string): boolean {
    const seated = this.rt.seated(caller.user);
    if (!seated || seated.table.mode !== 'online' || seated.seat.status !== 'active') return false;
    const copy = tableCopy(caller.lang);
    const {table, seat} = seated;
    const id = caller.user.telegram_id;
    const now = this.rt.now();
    if (now - (this.talked.get(id) ?? -Infinity) < TALK_INTERVAL_MS) {
      this.rt.reply(caller, copy.talkTooFast());
      return true;
    }
    const route = this.o.runner.talk(table.id, seat.seat_no);
    if (route === null) {
      this.rt.reply(caller, copy.cantTalkNow());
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
}
