import type {DevStance, UiButton} from '@boardless/engine';
import {tableCopy} from '../tables/copy.js';
import {encodeCallback} from '../transport/callback.js';
import type {Audience, TableContext} from './context.js';
import type {DispatchResult, LiveGame, RunnerOptions, Runtime} from './live.js';

/** The owner's dev tools on a game's screens (16, never in prod): 矛盾's row and stance, 🔮's lines. */
export class DevView {
  constructor(private readonly rt: Runtime) {}

  private get o(): RunnerOptions {
    return this.rt.o;
  }

  /**
   * The 矛盾 on a seat (16): its stance, null when it is off — or undefined when it was never set there (or the table
   * has no game with one now).
   */
  stanceOf(tableId: number, seat: number): DevStance | null | undefined {
    const live = this.rt.liveAt(tableId);
    return live?.def.module.stances?.(live.state).find((s) => s.seat === seat)?.stance;
  }

  /**
   * Set the 矛盾 on a seat (16): the game's `stance`, dispatched as the system — the dev tools' own move (no prompt
   * offers it). `no_game` when the table has no game with one now.
   */
  setStance(tableId: number, seat: number, stance: DevStance | null, now: number): DispatchResult {
    const live = this.rt.liveAt(tableId);
    const action = live?.def.module.stance?.(live.state, seat, stance);
    if (!live || action === undefined) return {ok: false, reason: 'no_game'};
    return this.rt.runner.dispatch(live.game.id, 'system', action, {now});
  }

  /**
   * The owner's 矛盾 (16), behind their own card's ⋯ once their seat has one set (from the deal, `/dev shield` or
   * `/dev spear`): 🔱 矛, 🛡️ 盾 and 關, ✓ on the one on now; a tap sets it. Answered by state (the step is the game's
   * first), like 👁.
   */
  stanceRow(live: LiveGame, ctx: TableContext, a: Audience): UiButton[][] {
    if (this.o.devOwner === undefined || a.chatId !== this.o.devOwner) return [];
    const entry = live.def.module.stances?.(live.state).find((s) => s.seat === a.seat);
    if (!entry) return [];
    const copy = tableCopy(a.lang);
    const button = (stance: DevStance | null, arg: string): UiButton => ({
      label: `${copy.devStanceButton(stance)}${entry.stance === stance ? ' ✓' : ''}`,
      data: encodeCallback({ns: 'dv', code: ctx.table.code, step: live.game.start_step, arg}),
    });
    // 矛 before 盾, as the word reads (the owner's check, 2026-10-12).
    return [[button('spear', 'gp'), button('shield', 'gs'), button(null, 'gn')]];
  }

  /**
   * 🔮 透視 (16, dev only): with the owner's on, their card's ⋯ ends with the fake players' roles — a line per role, in the
   * order the seats hold them, 💀 on a seat out of the game. Never a person's seat (a friend in a two-account check),
   * never the owner's own; nothing once the game is over (every role is out then).
   */
  sightLines(live: LiveGame, ctx: TableContext, a: Audience): string {
    if (this.o.devOwner === undefined || a.chatId !== this.o.devOwner) return '';
    if (!this.o.devSight?.()) return '';
    const name = live.def.ui.roleName;
    const held = live.def.module.seatRoles?.(live.state);
    if (!name || !held) return '';
    const fakes = new Set(ctx.infos.filter((i) => i.fake && i.seat !== a.seat).map((i) => i.seat));
    const byRole = new Map<string, string[]>();
    for (const {seat, role, out} of held) {
      if (!fakes.has(seat)) continue;
      byRole.set(role, [...(byRole.get(role) ?? []), `${seat}${out ? '💀' : ''}`]);
    }
    if (byRole.size === 0) return '';
    const copy = tableCopy(a.lang);
    const lines = [...byRole].map(([role, seats]) => copy.devSightLine(name(role, a.lang), seats));
    return `\n\n${copy.devSightTitle()}\n${lines.join('\n')}`;
  }
}
