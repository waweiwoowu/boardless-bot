import type {GameEvent, GameRegistry} from '@boardless/engine';
import {errorText, type Log} from '../log.js';
import type {Store} from '../store/database.js';

export interface RebuildResult {
  rebuilt: number;
  /** Games whose rules this build doesn't have (another version, or a game it doesn't offer), or whose log fails. */
  skipped: number;
}

/**
 * Rebuild every finished game's statistics from its event log (08 §1 principle 3: derived rows are rebuildable) —
 * for when a stat's definition changes. Each game is replayed from its first event (not the snapshot) through its
 * rules; its outcome and `stats()` are written over `game_players` (role, team, result, numbers; the end time kept).
 * Nothing else changes. A game this build can't replay is skipped, and said so.
 */
export function rebuildStats(store: Store, games: GameRegistry, log: Log): RebuildResult {
  let rebuilt = 0;
  let skipped = 0;
  for (const game of store.games.finished()) {
    const def = games.get(game.game_type);
    if (!def || def.module.rulesVersion !== game.rules_version) {
      log(`g${game.id}: skipped — no ${game.game_type} rules v${game.rules_version} in this build`);
      skipped += 1;
      continue;
    }
    const {module} = def;
    try {
      let state = module.initial();
      for (const row of store.games.events(game.id)) {
        state = module.evolve(state, JSON.parse(row.payload_json) as GameEvent);
      }
      const outcome = module.outcome(state);
      if (!outcome) throw new Error('the log does not reach an end');
      const stats = new Map((module.stats?.(state) ?? []).map((s) => [s.seat, s.stats]));
      store.transaction(() =>
        store.games.completePlayers(
          game.id,
          outcome.results.map((r) => ({...r, stats: stats.get(r.seat)})),
          game.ended_at ?? game.started_at,
        ),
      );
      rebuilt += 1;
    } catch (err) {
      log(`g${game.id}: skipped — ${errorText(err)}`);
      skipped += 1;
    }
  }
  return {rebuilt, skipped};
}
