import type {GameDef, GameEvent, SeatInfo} from '@boardless/engine';
import {errorText} from '../log.js';
import type {GameRow} from '../store/games.js';
import {displayName} from '../store/users.js';
import {tableCopy} from '../tables/copy.js';
import {nameless, tableContext} from './context.js';
import type {LiveGame, RunnerOptions, Runtime} from './live.js';

/**
 * Games rebuilt from their log (03 §6): the boot's recovery, a game that can't be loaded ended gracefully, what a game
 * ended early still held erased (`scrubEnded`), and a past game replayed for its review and record.
 */
export class Recovery {
  constructor(private readonly rt: Runtime) {}

  private get o(): RunnerOptions {
    return this.rt.o;
  }

  /**
   * Boot recovery (03 §6): every game still marked playing is rebuilt from its snapshot and the events after it,
   * its deadlines re-armed and every chat brought back in line ("🔄 已恢復"). A game whose rules this build doesn't
   * have, or whose log no longer replays — or whose rebuilt state can't be drawn — is ended gracefully instead of
   * guessed at. **Each game is recovered on its own** (the review before P6, F3): one that throws anywhere, from the
   * replay to its redrawn chats, ends as `replay_failed` and the boot goes on, instead of stopping the process and
   * leaving Docker to restart it into the same failure.
   */
  recover(now: number): {resumed: number; ended: number} {
    const {store} = this.o;
    let resumed = 0;
    let ended = 0;
    try {
      this.scrubEndedBefore();
    } catch (err) {
      this.o.log(`[game] the ended games' scrub failed: ${errorText(err)}`);
    }
    for (const game of store.games.playing()) {
      const def = this.o.games.get(game.game_type);
      let why: string;
      if (!def) why = 'game_unavailable';
      else if (def.module.rulesVersion !== game.rules_version) why = 'rules_changed';
      else {
        try {
          this.resume(def, game);
          resumed += 1;
          continue;
        } catch (err) {
          this.o.log(`[game] g${game.id} does not recover: ${errorText(err)}`);
          // Whatever got as far as memory (the cache, timers) goes again: the game is ended instead.
          this.rt.runner.drop(game.id);
          why = 'replay_failed';
        }
      }
      try {
        this.endUnloaded(game, why, now);
      } catch (err) {
        this.o.log(`[game] g${game.id} could not be ended at boot: ${errorText(err)}`);
      }
      ended += 1;
    }
    // A table left marked playing without a game (a crash between two commits) is finished.
    for (const table of store.tables.open()) {
      if (table.status === 'playing' && !this.rt.byTable.has(table.id)) {
        store.tables.setStatus(table.id, 'finished', now);
      }
    }
    return {resumed, ended};
  }

  /** One game back in play at boot: rebuilt, cached, its chats lined up and its deadlines re-armed. Throws as it can. */
  private resume(def: GameDef, game: GameRow): void {
    const rebuilt = this.rebuild(def, game);
    const live: LiveGame = {
      game,
      def,
      state: rebuilt.state,
      seq: rebuilt.seq,
      phase: def.module.phase(rebuilt.state),
    };
    this.rt.live.set(game.id, live);
    this.rt.byTable.set(game.table_id, game.id);
    this.rt.render.resync(game.table_id, {recovered: true});
    this.rt.deadlines.arm(live);
    this.o.onAfterDispatch?.(game.id);
  }

  rebuild(def: GameDef, game: GameRow): {state: unknown; seq: number} {
    const {module} = def;
    let state =
      game.snapshot_json === null ? module.initial() : (JSON.parse(game.snapshot_json) as unknown);
    let seq = game.snapshot_json === null ? 0 : game.snapshot_seq;
    for (const row of this.o.store.games.events(game.id, seq)) {
      state = module.evolve(state, JSON.parse(row.payload_json) as GameEvent);
      seq = row.seq;
    }
    return {state, seq};
  }

  /**
   * A game ended early: what its module's `scrubEnded` names is rewritten (P7, R26 — Avalon's unresolved quest
   * cards). Inside the caller's transaction. Returns how many events it rewrote.
   */
  scrubEnded(def: GameDef, gameId: number): number {
    const {module} = def;
    if (!module.scrubEnded) return 0;
    const {store} = this.o;
    const history = () =>
      store.games
        .events(gameId)
        .map((row) => ({seq: row.seq, event: JSON.parse(row.payload_json) as GameEvent}));
    const rewrites = module.scrubEnded(history);
    for (const {seq, event} of rewrites) store.games.rewrite(gameId, seq, JSON.stringify(event));
    return rewrites.length;
  }

  /**
   * At boot: the games ended early **before** a build had `scrubEnded` still hold what it erases (R26), so each is
   * scrubbed once — a clean log rewrites nothing, so this costs a read per such game and changes nothing after the
   * first boot. Logs how many games it cleaned, never what.
   */
  private scrubEndedBefore(): void {
    const {store} = this.o;
    let cleaned = 0;
    for (const def of this.o.games.list()) {
      if (!def.module.scrubEnded) continue;
      for (const game of store.games.abortedOfType(def.module.id)) {
        store.transaction(() => {
          if (this.scrubEnded(def, game.id) > 0) cleaned += 1;
        });
      }
    }
    if (cleaned > 0)
      this.o.log(`[game] erased what ${cleaned} game(s) ended early still held (D10)`);
  }

  /** A game recovery can't load: ended in the database, its prompts closed, its players told. */
  private endUnloaded(game: GameRow, reason: string, now: number): void {
    const {store} = this.o;
    store.transaction(() => {
      store.games.abort(game.id, reason, now);
      const def = this.o.games.get(game.game_type);
      if (def) this.scrubEnded(def, game.id);
      store.tables.bumpStep(game.table_id, now);
      store.tables.setStatus(game.table_id, 'finished', now);
    });
    const ctx = tableContext(store, game.table_id, this.o.defaultLang);
    for (const a of ctx.audience) {
      const copy = tableCopy(a.lang);
      for (const row of store.ui.liveOfTable(game.table_id, a.chatId)) {
        if (row.kind === 'prompt') {
          this.o.outbox.retire(this.rt.slot(ctx, a, 'prompt', row.prompt_key ?? ''), {
            text: copy.promptClosed(),
          });
        }
      }
      this.rt.card.end(ctx, a);
      this.o.outbox.retireKind(a.chatId, ctx.table.id, 'section');
      this.o.outbox.send(a.chatId, {text: copy.gameEnded(reason)});
    }
    this.o.log(`[game] ${ctx.table.code} g${game.id} ended at boot: ${reason}`);
    this.o.onGameEnded?.({tableId: game.table_id, gameId: game.id, aborted: reason});
  }

  /**
   * The table's last game, finished, rebuilt from its log — for its review and record after the game (and after a
   * restart). Undefined when it can't be: no outcome, another rules version, or a log that doesn't replay.
   */
  lastFinished(
    tableId: number,
  ): {def: GameDef; game: GameRow; state: unknown; seats: SeatInfo[]} | undefined {
    const game = this.o.store.games.latestOfTable(tableId);
    const def = game && this.o.games.get(game.game_type);
    if (!game || !def || def.module.rulesVersion !== game.rules_version) return undefined;
    try {
      const {state} = this.rebuild(def, game);
      if (!def.module.outcome(state)) return undefined;
      return {def, game, state, seats: this.playedSeats(game.id)};
    } catch (err) {
      this.o.log(`[game] g${game.id} does not replay for its review: ${errorText(err)}`);
      return undefined;
    }
  }

  /** A past game's seats as they were played: the names from `game_players` (a fake or AI player keeps its own). */
  playedSeats(gameId: number): SeatInfo[] {
    const {store} = this.o;
    return store.games.players(gameId).map((p) => {
      const user = p.user_id === null ? undefined : store.users.get(p.user_id);
      const name =
        p.kind !== 'human'
          ? (p.fake_name ?? nameless(p.kind, p.seat_no))
          : user
            ? displayName(user)
            : String(p.user_id);
      return {seat: p.seat_no, name, host: false, fake: p.kind === 'fake', status: 'active'};
    });
  }
}
