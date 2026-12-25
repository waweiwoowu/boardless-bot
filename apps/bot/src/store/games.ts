import type {Mode} from '@boardless/engine';
import type Database from 'better-sqlite3';
import type {SeatKind} from './seats.js';

export type GameStatus = 'playing' | 'finished' | 'aborted';

/** A `games` row (08 §2). `seed` is secret (S7): it never reaches a view, a message or a log line. */
export interface GameRow {
  id: number;
  table_id: number;
  game_type: string;
  rules_version: number;
  seed: string;
  settings_json: string;
  mode: Mode;
  player_count: number;
  start_step: number;
  status: GameStatus;
  outcome_json: string | null;
  abort_reason: string | null;
  snapshot_json: string | null;
  snapshot_seq: number;
  started_at: number;
  ended_at: number | null;
  /**
   * The art style it was dealt with (schema v4, Q31). Unused since the role-images redesign removed the styles
   * (20261012_role-images): null in every game since — the column stays, migrations being additive.
   */
  art: string | null;
  /** The word pair a 誰是臥底 game was dealt (schema v5, `word_pairs.id`); null for every other game. */
  pair_id: number | null;
}

/** A `game_events` row: the log, the source of truth (08 §1). */
export interface EventRow {
  game_id: number;
  seq: number;
  ts: number;
  actor: string;
  type: string;
  payload_json: string;
  secret: number;
}

/** A `game_players` row. */
export interface GamePlayerRow {
  game_id: number;
  seat_no: number;
  user_id: number | null;
  kind: SeatKind;
  fake_name: string | null;
  game_type: string;
  role: string | null;
  team: string | null;
  won: number | null;
  survived: number | null;
  stats_json: string | null;
  ended_at: number | null;
  /** The AI profile that played the seat, with its version (`werewolf.steady@3`, v7); null for anyone else. */
  ai_profile: string | null;
}

export interface NewGame {
  tableId: number;
  gameType: string;
  rulesVersion: number;
  seed: string;
  settingsJson: string;
  mode: Mode;
  playerCount: number;
  startStep: number;
}

export interface NewEvent {
  seq: number;
  ts: number;
  actor: string;
  type: string;
  payloadJson: string;
  secret: boolean;
}

export interface PlayerResult {
  seat: number;
  won: boolean;
  role?: string | undefined;
  team?: string | undefined;
  survived?: boolean | undefined;
  stats?: Record<string, number> | undefined;
  /** The seat left during the game: no result (`won` stays NULL), so no statistics count it (Q22). */
  left?: boolean | undefined;
}

/** What a host last played a game under ({@link GameRepo.lastSettings}). */
export type LastSettings = Pick<GameRow, 'table_id' | 'settings_json' | 'mode'>;

/** The `games`, `game_events` and `game_players` tables: everything a game writes. */
export class GameRepo {
  constructor(private readonly db: Database.Database) {}

  create(game: NewGame, now: number): GameRow {
    return this.db
      .prepare(
        `INSERT INTO games (table_id, game_type, rules_version, seed, settings_json, mode, player_count,
                            start_step, status, started_at)
         VALUES (@tableId, @gameType, @rulesVersion, @seed, @settingsJson, @mode, @playerCount, @startStep,
                 'playing', @now)
         RETURNING *`,
      )
      .get({...game, now}) as GameRow;
  }

  get(id: number): GameRow | undefined {
    return this.db.prepare('SELECT * FROM games WHERE id = ?').get(id) as GameRow | undefined;
  }

  /** Every game still being played: what boot recovery rebuilds (03 §6). */
  playing(): GameRow[] {
    return this.db
      .prepare("SELECT * FROM games WHERE status = 'playing' ORDER BY id")
      .all() as GameRow[];
  }

  /** Every finished game, oldest first: what the stats rebuild replays (08 §1 principle 3). */
  finished(): GameRow[] {
    return this.db
      .prepare("SELECT * FROM games WHERE status = 'finished' ORDER BY id")
      .all() as GameRow[];
  }

  /** Every game ended early, of one type (P7: their logs are checked for a secret left at boot, R26). */
  abortedOfType(gameType: string): GameRow[] {
    return this.db
      .prepare("SELECT * FROM games WHERE status = 'aborted' AND game_type = ? ORDER BY id")
      .all(gameType) as GameRow[];
  }

  /** The table's most recent game. */
  latestOfTable(tableId: number): GameRow | undefined {
    return this.db
      .prepare('SELECT * FROM games WHERE table_id = ? ORDER BY id DESC LIMIT 1')
      .get(tableId) as GameRow | undefined;
  }

  /**
   * The rules this host last played a game under (20261225's 04 §1): the settings of the newest finished game of that
   * type at a table they host, with the mode they were set for and the table. A game ended early doesn't count: its
   * rules may be why. Undefined the first time.
   */
  lastSettings(hostId: number, gameType: string): LastSettings | undefined {
    return this.db
      .prepare(
        `SELECT g.table_id, g.settings_json, g.mode FROM games g JOIN tables t ON t.id = g.table_id
         WHERE t.host_user_id = ? AND g.game_type = ? AND g.status = 'finished'
         ORDER BY g.id DESC LIMIT 1`,
      )
      .get(hostId, gameType) as LastSettings | undefined;
  }

  append(gameId: number, events: readonly NewEvent[]): void {
    const insert = this.db.prepare(
      `INSERT INTO game_events (game_id, seq, ts, actor, type, payload_json, secret)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
    );
    for (const e of events) {
      insert.run(gameId, e.seq, e.ts, e.actor, e.type, e.payloadJson, e.secret ? 1 : 0);
    }
  }

  /** The log after `afterSeq` (all of it by default), in order. */
  events(gameId: number, afterSeq = 0): EventRow[] {
    return this.db
      .prepare('SELECT * FROM game_events WHERE game_id = ? AND seq > ? ORDER BY seq')
      .all(gameId, afterSeq) as EventRow[];
  }

  /**
   * Rewrite one stored event's payload — the single exception to the append-only log (D10, 08 §1): a game's
   * `scrub` erases secrets that must never be recoverable, such as Avalon quest cards once the quest resolves.
   */
  rewrite(gameId: number, seq: number, payloadJson: string): void {
    const changed = this.db
      .prepare('UPDATE game_events SET payload_json = ? WHERE game_id = ? AND seq = ?')
      .run(payloadJson, gameId, seq).changes;
    if (changed !== 1) throw new Error(`rewrite: game ${gameId} has no event ${seq}`);
  }

  /** The state after event `seq`, so recovery replays only what came after (03 §6). */
  snapshot(gameId: number, seq: number, stateJson: string): void {
    this.db
      .prepare('UPDATE games SET snapshot_json = ?, snapshot_seq = ? WHERE id = ?')
      .run(stateJson, seq, gameId);
  }

  finish(gameId: number, outcomeJson: string, now: number): void {
    this.db
      .prepare(
        "UPDATE games SET status = 'finished', outcome_json = ?, ended_at = ? WHERE id = ? AND status = 'playing'",
      )
      .run(outcomeJson, now, gameId);
  }

  abort(gameId: number, reason: string, now: number): void {
    this.db
      .prepare(
        "UPDATE games SET status = 'aborted', abort_reason = ?, ended_at = ? WHERE id = ? AND status = 'playing'",
      )
      .run(reason, now, gameId);
    this.db.prepare('UPDATE game_players SET ended_at = ? WHERE game_id = ?').run(now, gameId);
  }

  /** Who plays which seat, written at the start (the rest of each row at the end). */
  addPlayers(
    gameId: number,
    gameType: string,
    seats: ReadonlyArray<{
      seat: number;
      userId: number | null;
      kind: SeatKind;
      fakeName?: string | null;
      aiProfile?: string | null;
    }>,
  ): void {
    const insert = this.db.prepare(
      `INSERT INTO game_players (game_id, seat_no, user_id, kind, fake_name, game_type, ai_profile)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
    );
    for (const s of seats) {
      insert.run(
        gameId,
        s.seat,
        s.userId,
        s.kind,
        s.fakeName ?? null,
        gameType,
        s.aiProfile ?? null,
      );
    }
  }

  /**
   * Each seat's role, team, result and statistics, once the game is over (08 §4). A seat that left gets no result
   * (`won` NULL, like an aborted game's): `/stats` and `/top` count only finished games with one (Q22).
   */
  completePlayers(gameId: number, results: readonly PlayerResult[], endedAt: number): void {
    const update = this.db.prepare(
      `UPDATE game_players SET role = ?, team = ?, won = ?, survived = ?, stats_json = ?, ended_at = ?
       WHERE game_id = ? AND seat_no = ?`,
    );
    for (const r of results) {
      update.run(
        r.role ?? null,
        r.team ?? null,
        r.left ? null : r.won ? 1 : 0,
        r.survived === undefined ? null : r.survived ? 1 : 0,
        r.stats ? JSON.stringify(r.stats) : null,
        endedAt,
        gameId,
        r.seat,
      );
    }
  }

  players(gameId: number): GamePlayerRow[] {
    return this.db
      .prepare('SELECT * FROM game_players WHERE game_id = ? ORDER BY seat_no')
      .all(gameId) as GamePlayerRow[];
  }

  /** Swap who played two seats (the dev tools' `/dev as`). */
  swapPlayers(gameId: number, a: number, b: number): void {
    type Who = {
      user_id: number | null;
      kind: SeatKind;
      fake_name: string | null;
      ai_profile: string | null;
    };
    const [pa, pb] = [a, b].map((seat) =>
      this.db
        .prepare(
          'SELECT user_id, kind, fake_name, ai_profile FROM game_players WHERE game_id = ? AND seat_no = ?',
        )
        .get(gameId, seat),
    ) as Array<Who | undefined>;
    if (!pa || !pb) throw new Error(`swapPlayers: game ${gameId} has no seat ${pa ? b : a}`);
    const put = this.db.prepare(
      `UPDATE game_players SET user_id = ?, kind = ?, fake_name = ?, ai_profile = ?
       WHERE game_id = ? AND seat_no = ?`,
    );
    put.run(pb.user_id, pb.kind, pb.fake_name, pb.ai_profile, gameId, a);
    put.run(pa.user_id, pa.kind, pa.fake_name, pa.ai_profile, gameId, b);
  }
}
