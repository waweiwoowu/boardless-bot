import type {Answer, Caller} from '../caller.js';
import type {Log} from '../log.js';
import type {GameRunner} from '../runtime/runner.js';
import type {Scheduler} from '../runtime/scheduler.js';
import type {Store} from '../store/database.js';
import type {TableService} from '../tables/service.js';
import {messages} from '../telegram/i18n.js';
import type {CallbackData} from '../transport/callback.js';
import type {Outbox} from '../transport/outbox.js';

export interface DevToolsOptions {
  store: Store;
  runner: GameRunner;
  tables: TableService;
  outbox: Outbox;
  scheduler: Scheduler;
  log: Log;
  /** How long a fake player "thinks" before moving (ms). Default 0.6–1.8 s; 0 in the tests and the console. */
  delay?: () => number;
}

/**
 * The owner's dev tools (12 P1): fake players that fill seats and play random legal moves, so one person can test a
 * ten-player game, and `/dev as <seat>` to play a fake player's seat; since 2026-10-12 (16) the role a game deals the
 * owner (`/dev role`, 🎭), the owner's 矛盾 in Werewolf (`/dev shield`, 🛡️; `/dev spear`, 🔱) and the fake players'
 * roles on the owner's board (`/dev god`, 🔮), also on the 🧪 buttons of the owner's lobby card and board (the `dv`
 * namespace). **Structurally absent in prod**, guarded twice like the
 * reference's `/role` (01 L16): `buildCore` never builds this in prod, and `loadConfig` refuses `DEV_FAKE_PLAYERS=true`
 * there; without it, `/dev` answers like an unknown command and a `dv` button has expired.
 */
export class DevTools {
  /** A fake seat's move waiting to happen, per `<game>:<seat>`. */
  private readonly pending = new Map<string, unknown>();
  /** The step a fake seat last moved at (for games without their own `autoplay`: one move per phase). */
  private readonly acted = new Map<string, number>();
  private readonly delay: () => number;

  constructor(private readonly o: DevToolsOptions) {
    this.delay = o.delay ?? (() => 600 + Math.floor(Math.random() * 1200));
  }

  /**
   * `/dev fake <n>` · `/dev as <seat>` · `/dev role [<role>|off]` · `/dev shield [on|off]` · `/dev spear [on|off]` ·
   * `/dev god [on|off]` (the owner only; the caller checks).
   */
  command(caller: Caller, args: readonly string[]): void {
    const [sub, arg] = args;
    const n = Number(arg);
    let reply: string;
    if (sub === 'fake' && Number.isInteger(n) && n > 0) reply = this.o.tables.addFakes(caller, n);
    else if (sub === 'as' && Number.isInteger(n) && n > 0)
      reply = this.o.tables.takeSeat(caller, n);
    // A role's name may have a space in it (`/dev role wolf king`).
    else if (sub === 'role') reply = this.o.tables.devRole(caller, args.slice(1).join(' '));
    // 矛盾 (Werewolf): one at a time — `on` sets that one, `off` turns either off.
    else if (sub === 'shield' || sub === '盾')
      reply = this.o.tables.devStance(caller, 'shield', arg ?? '');
    else if (sub === 'spear' || sub === '矛')
      reply = this.o.tables.devStance(caller, 'spear', arg ?? '');
    else if (sub === 'god' || sub === '透視') reply = this.o.tables.devSight(caller, arg ?? '');
    else reply = messages(caller.lang).devUsage();
    this.o.outbox.send(caller.user.telegram_id, {text: reply});
  }

  /** A `dv` button (the app lets only the owner's through): 🧪's menu on the lobby card, 矛盾 on the board. */
  press(caller: Caller, cb: CallbackData): Answer {
    return this.o.tables.devPress(caller, cb);
  }

  /** After every dispatch: each fake seat with something to do gets a move scheduled, once. */
  onAfterDispatch(gameId: number): void {
    const where = this.o.runner.where(gameId);
    if (!where) return;
    const fakes = this.o.store.seats.list(where.tableId).filter((s) => s.kind === 'fake');
    if (fakes.length === 0) return;
    const waiting = new Set(this.o.runner.waiting(gameId));
    const own = this.o.runner.hasAutoplay(gameId);
    for (const {seat_no: seat} of fakes) {
      const key = `${gameId}:${seat}`;
      if (!waiting.has(seat) || this.pending.has(key)) continue;
      if (!own && this.acted.get(key) === where.step) continue;
      this.pending.set(
        key,
        this.o.scheduler.setTimeout(() => this.move(gameId, seat, key), this.delay()),
      );
    }
  }

  private move(gameId: number, seat: number, key: string): void {
    this.pending.delete(key);
    const where = this.o.runner.where(gameId);
    if (!where) return;
    // Marked first: the move's own dispatch comes straight back to onAfterDispatch.
    this.acted.set(key, where.step);
    try {
      for (let attempt = 0; attempt < 5; attempt++) {
        if (this.o.runner.autoplay(gameId, seat, attempt, this.o.scheduler.now()) !== 'rejected')
          break;
      }
    } catch (err) {
      this.o.log(`[dev] fake seat ${seat} of game ${gameId} failed: ${String(err)}`);
    }
  }
}
