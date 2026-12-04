import type {Lang} from '@boardless/engine';
import type {Answer, Caller} from '../app/caller.js';
import {HOST_CLAIM_AFTER_MS, hostIdle, tableContext} from '../runtime/context.js';
import type {TableRow} from '../store/tables.js';
import {displayName} from '../store/users.js';
import {tableCopy} from './copy.js';
import type {TableServiceOptions} from './service.js';
import type {Seated, TableParts} from './shared.js';

/** The host's 🔔 buzzes the awaited players at most this often: a nudge, not a siren. */
const REMIND_COOLDOWN_MS = 30_000;
/**
 * During a game's ⏭️ grace (Werewolf's night, Q21), a 🔔 this long before lets ⏭️ through: whoever was still to act
 * had a buzz and a moment to answer it.
 */
const REMIND_GRACE_MS = 20_000;

/**
 * The host's powers over a table (04 §9): 👢 kick, 👑 transfer and claiming a quiet host's seat, 🔔 the awaited
 * players, and ⏭️'s grace. The confirmations themselves are answered by the service's press.
 */
export class HostPowers {
  constructor(private readonly rt: TableParts) {}

  private get o(): TableServiceOptions {
    return this.rt.o;
  }

  /** When each table's host last used 🔔, and at which step (⏭️'s grace counts a 🔔 of the same phase only). */
  private readonly reminded = new Map<number, {at: number; step: number}>();

  /**
   * 👑 接手房主 (04 §9 "host goes missing"): when the host has sent the bot nothing for HOST_CLAIM_AFTER_MS, anyone
   * seated may take over — to start, move on or end a game nobody else could. Audited; everyone is told.
   */
  claimHost(caller: Caller, seated: Seated): Answer {
    const copy = tableCopy(caller.lang);
    const {table, seat} = seated;
    if (this.rt.isHost(caller, table)) return {};
    const host = this.o.store.users.get(table.host_user_id);
    if (!hostIdle(host?.last_seen_at ?? null, this.rt.now())) {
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
  remind(table: TableRow, lang: Lang): Answer {
    const copy = tableCopy(lang);
    if (table.status !== 'playing') return {text: copy.reminded(0)};
    const now = this.rt.now();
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
  skipTooSoon(table: TableRow, lang: Lang): string | undefined {
    const after = this.o.runner.skipAfter(table.id);
    const now = this.rt.now();
    if (after === undefined || now >= after) return undefined;
    const bell = this.reminded.get(table.id);
    if (bell && bell.step === table.step && now - bell.at >= REMIND_GRACE_MS) return undefined;
    return tableCopy(lang).skipTooSoon(Math.ceil((after - now) / 1000), REMIND_GRACE_MS / 1000);
  }

  /** 👢 / `/kick`: the host removes someone from a lobby. Returns why not, or nothing once done. */
  kickSeat(caller: Caller, seated: Seated, seatNo: number): string | undefined {
    const copy = tableCopy(caller.lang);
    const {table} = seated;
    if (!this.rt.isHost(caller, table)) return copy.hostOnly();
    if (table.status === 'playing') return copy.notInLobby();
    if (!Number.isInteger(seatNo)) return copy.kickUsage();
    const target = this.o.store.seats.get(table.id, seatNo);
    if (!target) return copy.noSuchSeat(seatNo);
    if (target.user_id === caller.user.telegram_id) return copy.kickSelf();
    this.o.store.audit.record(
      {
        action: 'kick',
        telegramId: caller.user.telegram_id,
        detail: `${table.code} seat ${seatNo} ${target.user_id ?? target.kind}`,
      },
      this.rt.now(),
    );
    this.rt.service.remove({table, seat: target}, 'kicked');
    return undefined;
  }

  transferHost(
    table: TableRow,
    to: number,
    from: number | null,
    action: 'host_transfer' | 'host_claim' = 'host_transfer',
  ): void {
    const now = this.rt.now();
    this.o.store.transaction(() => {
      this.o.store.tables.setHost(table.id, to, now);
      this.o.store.audit.record(
        {action, telegramId: from ?? undefined, detail: `${table.code} ${to}`},
        now,
      );
    });
    this.o.log(`[table] ${table.code} host -> ${to}`);
    const user = this.o.store.users.get(to);
    const lang = this.rt.langOf(user);
    this.o.outbox.send(to, {text: tableCopy(lang).youAreHost(table.code)});
    this.rt.service.redraw(table.id);
  }
}
