import {isOpen, type Deadline} from '@boardless/engine';
import {errorText} from '../log.js';
import {tableContext} from './context.js';
import type {LiveGame, RunnerOptions, Runtime} from './live.js';

/**
 * The countdown in a timed prompt's last seconds (Q30, the two-account live check: five deadlines passed unnoticed in
 * one game): the deadline line is edited at each of these, silently — six edits, one a second from 5 (the owner's check,
 * 2026-10-09, added 4), within Telegram's one message a second per chat.
 */
export const COUNTDOWN_TICKS: readonly number[] = [10, 5, 4, 3, 2, 1];

/**
 * A game's clock (03 §7, 04 §9): a timer per open deadline, the reminder halfway, the countdown in the last seconds
 * (Q30), and the defaults of seats that all left the table.
 */
export class Deadlines {
  constructor(private readonly rt: Runtime) {}

  private get o(): RunnerOptions {
    return this.rt.o;
  }

  private readonly timers = new Map<number, unknown[]>();

  /**
   * A game's countdown, while a deadline is in its last seconds: which deadline (its key and time, at this step) and
   * how many seconds its prompts say are left. In memory; a restart picks up at the next tick.
   */
  private readonly countdowns = new Map<
    number,
    {step: number; key: string; at: number; left: number}
  >();

  /**
   * One timer per open deadline (03 §7), each carrying the step it was set at: a late one is harmlessly stale. A
   * deadline that says when it started counting also gets a reminder halfway (04 §9) — only while halfway is still
   * ahead, so re-arming after every dispatch (or at boot) never reminds twice. And when every seat the game waits for
   * has left the table, their defaults are due at once.
   */
  arm(live: LiveGame): void {
    this.disarm(live.game.id);
    const deadlines = live.def.module.deadlines?.(live.state) ?? [];
    const step = this.o.store.tables.get(live.game.table_id)!.step;
    const now = this.o.scheduler.now();
    const gameId = live.game.id;
    const handles: unknown[] = [];
    // Seats that left the table can't act (04 §9): when they are all the game waits for, their defaults are due now.
    if (this.onlyAbsent(live)) {
      handles.push(this.o.scheduler.setTimeout(() => this.absentees(gameId, step), 0));
    }
    for (const d of deadlines) {
      handles.push(
        this.o.scheduler.setTimeout(() => {
          try {
            const result = this.rt.runner.dispatch(gameId, 'system', d.action, {
              now: this.o.scheduler.now(),
              step,
            });
            if (!result.ok) this.o.log(`[game] g${gameId} deadline ${d.key}: ${result.reason}`);
          } catch (err) {
            this.o.log(`[game] g${gameId} deadline ${d.key} failed: ${errorText(err)}`);
          }
        }, d.at - now),
      );
      // The countdown's ticks still ahead (Q30): a re-arm after any move keeps them, a restart inside the last ten
      // seconds picks up at the next one.
      for (const left of COUNTDOWN_TICKS) {
        const tick = d.at - left * 1000;
        if (tick <= now) continue;
        handles.push(
          this.o.scheduler.setTimeout(() => {
            try {
              this.countdown(gameId, d.key, step, d.at, left);
            } catch (err) {
              this.o.log(`[game] g${gameId} countdown ${d.key} failed: ${errorText(err)}`);
            }
          }, tick - now),
        );
      }
      const halfway = d.from === undefined ? undefined : d.from + (d.at - d.from) / 2;
      if (halfway !== undefined && halfway > now) {
        handles.push(
          this.o.scheduler.setTimeout(() => {
            try {
              this.halfway(gameId, d.key, step);
            } catch (err) {
              this.o.log(`[game] g${gameId} reminder ${d.key} failed: ${errorText(err)}`);
            }
          }, halfway - now),
        );
      }
    }
    this.timers.set(gameId, handles);
  }

  /** Whether everyone the game waits for has left the table (and the game has defaults to give them). */
  private onlyAbsent(live: LiveGame): boolean {
    if (!live.def.module.skip) return false;
    const awaited = this.rt.runner.awaited(live.game.id);
    if (awaited.length === 0) return false;
    const seats = this.o.store.seats.list(live.game.table_id);
    return awaited.every((n) => seats.find((s) => s.seat_no === n)?.status === 'left');
  }

  /** The defaults for seats that left, dispatched as the system at the step they were due in. */
  private absentees(gameId: number, step: number): void {
    const live = this.rt.live.get(gameId);
    if (!live || !this.onlyAbsent(live)) return;
    const action = live.def.module.skip?.(live.state);
    if (action === undefined) return;
    try {
      const result = this.rt.runner.dispatch(gameId, 'system', action, {
        now: this.o.scheduler.now(),
        step,
      });
      if (!result.ok)
        this.o.log(`[game] g${gameId} defaults for seats that left: ${result.reason}`);
    } catch (err) {
      this.o.log(`[game] g${gameId} defaults for seats that left failed: ${errorText(err)}`);
    }
  }

  /** Halfway to a deadline: the awaited seats' prompts of that kind again, so their phones buzz (04 §9). */
  private halfway(gameId: number, key: string, step: number): void {
    const live = this.rt.live.get(gameId);
    const table = live && this.o.store.tables.get(live.game.table_id);
    if (!live || table?.step !== step) return;
    const seats = this.rt.runner
      .awaited(gameId)
      .filter((seat) =>
        live.def.module.prompts(live.state, seat).some((p) => p.key === key && isOpen(p)),
      );
    const reminded = this.rt.render.sendAgain(live, seats);
    // How many, at night, would count the role-holders still to act (R20): not logged then.
    if (reminded > 0) {
      const count = live.def.module.waitSecret?.(live.state) ? '' : ` ${reminded}`;
      this.o.log(`[game] ${table.code} g${gameId} reminded${count} (${key})`);
    }
  }

  /**
   * A countdown tick (Q30): every prompt that shows this deadline's line gets it edited to the seconds left — every
   * one, awaited or not, so a phone never says more than the line does (whom a Werewolf night awaits is a secret).
   * Silent edits; nothing if the phase moved on or the deadline did (the witch's window).
   */
  private countdown(gameId: number, key: string, step: number, at: number, left: number): void {
    const live = this.rt.live.get(gameId);
    const table = live && this.o.store.tables.get(live.game.table_id);
    if (!live || table?.step !== step || this.deadlineOf(live, key)?.at !== at) return;
    this.countdowns.set(gameId, {step, key, at, left});
    const ctx = tableContext(this.o.store, live.game.table_id, this.o.defaultLang);
    for (const a of ctx.audience) {
      if (this.rt.intro.held(live, a)) continue;
      const timed = live.def.module
        .prompts(live.state, a.seat)
        .filter((p) => p.key === key && isOpen(p));
      if (this.rt.card.on(live)) {
        if (timed.length > 0) this.rt.card.show(live, ctx, a, {pace: true});
        continue;
      }
      const view = live.def.module.view(live.state, {seat: a.seat});
      for (const p of timed) {
        this.o.outbox.show(
          this.rt.slot(ctx, a, 'prompt', p.key),
          this.rt.render.prompt(live, ctx, a, p, view),
          {
            track: this.rt.track(live, a, step),
          },
        );
      }
    }
  }

  private disarm(gameId: number): void {
    for (const handle of this.timers.get(gameId) ?? []) this.o.scheduler.clearTimeout(handle);
    this.timers.delete(gameId);
  }

  deadlineOf(live: LiveGame, key: string): Deadline<unknown> | undefined {
    return live.def.module.deadlines?.(live.state).find((d) => d.key === key);
  }

  /**
   * What an open prompt says about its deadline (03 §7): when it closes and how long it allows, both fixed for the phase,
   * so that a later edit doesn't change them; in its last seconds, how many are `left` (Q30), as long as the tick was for
   * this very deadline. Undefined: it isn't timed.
   */
  shown(
    live: LiveGame,
    key: string,
    step: number,
  ): {at: number; seconds?: number; left?: number} | undefined {
    const deadline = this.deadlineOf(live, key);
    if (!deadline) return undefined;
    const c = this.countdowns.get(live.game.id);
    const ticking = c && c.key === key && c.at === deadline.at && c.step === step;
    return {
      at: deadline.at,
      ...(deadline.from === undefined
        ? {}
        : {seconds: Math.round((deadline.at - deadline.from) / 1000)}),
      ...(ticking ? {left: c.left} : {}),
    };
  }

  /** A game is over: its timers stop and its countdown is forgotten. */
  forget(gameId: number): void {
    this.disarm(gameId);
    this.countdowns.delete(gameId);
  }

  /** Every live game's timers stop (shutdown, or a test's simulated restart). */
  stop(): void {
    for (const id of [...this.rt.live.keys()]) this.disarm(id);
  }
}
