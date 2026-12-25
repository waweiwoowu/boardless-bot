import type {Mode} from '@boardless/engine';
import type Database from 'better-sqlite3';

export type TableStatus = 'lobby' | 'playing' | 'finished' | 'closed';

/** A `tables` row (08 §2). Timestamps are epoch milliseconds. */
export interface TableRow {
  id: number;
  code: string;
  game_type: string;
  mode: Mode;
  host_user_id: number;
  settings_json: string;
  status: TableStatus;
  step: number;
  locked: number;
  /** 1 = listed by `/join` without a code (schema v3); 0 = joined with the code only (the default). */
  public: number;
  /**
   * The host's art style (schema v4, Q31). Unused since the role-images redesign removed 🎨 (20261012_role-images):
   * nothing writes or reads it — the column stays, migrations being additive.
   */
  art: string | null;
  created_at: number;
  updated_at: number;
  closed_at: number | null;
}

export interface NewTable {
  code: string;
  gameType: string;
  mode: Mode;
  hostUserId: number;
  settingsJson: string;
}

/** The `tables` table. Every write also stamps `updated_at`: the idle sweeps read it (03 §12). */
export class TableRepo {
  private readonly insert: Database.Statement<Record<string, unknown>, TableRow>;
  private readonly byId: Database.Statement<[number], TableRow>;
  private readonly byOpenCode: Database.Statement<[string], TableRow>;
  private readonly openCodeList: Database.Statement<[], string>;
  private readonly step: Database.Statement<{id: number; now: number}, {step: number}>;

  constructor(private readonly db: Database.Database) {
    this.insert = db.prepare(`
      INSERT INTO tables (code, game_type, mode, host_user_id, settings_json, status, created_at, updated_at)
      VALUES (@code, @gameType, @mode, @hostUserId, @settingsJson, 'lobby', @now, @now)
      RETURNING *`);
    this.byId = db.prepare('SELECT * FROM tables WHERE id = ?');
    this.byOpenCode = db.prepare("SELECT * FROM tables WHERE code = ? AND status <> 'closed'");
    this.openCodeList = db
      .prepare("SELECT code FROM tables WHERE status <> 'closed'")
      .pluck() as Database.Statement<[], string>;
    this.step = db.prepare(
      'UPDATE tables SET step = step + 1, updated_at = @now WHERE id = @id RETURNING step',
    );
  }

  create(table: NewTable, now: number): TableRow {
    return this.insert.get({...table, now})!;
  }

  get(id: number): TableRow | undefined {
    return this.byId.get(id);
  }

  /** Whether this host's newest table, open or closed, was online or in person. Undefined before their first. */
  lastMode(hostId: number): Mode | undefined {
    return this.db
      .prepare('SELECT mode FROM tables WHERE host_user_id = ? ORDER BY id DESC LIMIT 1')
      .pluck()
      .get(hostId) as Mode | undefined;
  }

  /** The table using `code` now; a closed table's code is free again. */
  openByCode(code: string): TableRow | undefined {
    return this.byOpenCode.get(code);
  }

  /** Every code an open table holds (for allocation when the code space gets crowded). */
  openCodes(): string[] {
    return this.openCodeList.all();
  }

  /** Advance the step token (03 §8): every button issued before is stale from now on. Returns the new step. */
  bumpStep(id: number, now: number): number {
    return this.step.get({id, now})!.step;
  }

  setStatus(id: number, status: TableStatus, now: number): void {
    this.set(id, 'status', status, now);
    if (status === 'closed') this.set(id, 'closed_at', now, now);
  }

  setSettings(id: number, settingsJson: string, now: number): void {
    this.set(id, 'settings_json', settingsJson, now);
  }

  setMode(id: number, mode: Mode, now: number): void {
    this.set(id, 'mode', mode, now);
  }

  /**
   * The table plays another game from now on (20261225's 04 §1), under that game's settings: the two change together,
   * since one game's settings mean nothing to another.
   */
  setGame(id: number, gameType: string, settingsJson: string, now: number): void {
    this.set(id, 'game_type', gameType, now);
    this.set(id, 'settings_json', settingsJson, now);
  }

  setLocked(id: number, locked: boolean, now: number): void {
    this.set(id, 'locked', locked ? 1 : 0, now);
  }

  setPublic(id: number, listed: boolean, now: number): void {
    this.set(id, 'public', listed ? 1 : 0, now);
  }

  /**
   * Public tables someone could join now — in a lobby or between games, not locked — most recently active first.
   * Whether one is full is the caller's to check (it depends on the game).
   */
  listed(limit = 50): TableRow[] {
    return this.db
      .prepare(
        `SELECT * FROM tables
         WHERE public = 1 AND locked = 0 AND status IN ('lobby', 'finished')
         ORDER BY updated_at DESC, id DESC LIMIT ?`,
      )
      .all(limit) as TableRow[];
  }

  setHost(id: number, userId: number, now: number): void {
    this.set(id, 'host_user_id', userId, now);
  }

  /** Record activity without another change. */
  touch(id: number, now: number): void {
    this.db.prepare('UPDATE tables SET updated_at = ? WHERE id = ?').run(now, id);
  }

  /** Tables in one of `statuses` with no activity since `before`: the idle sweeps' candidates. */
  idle(statuses: readonly TableStatus[], before: number): TableRow[] {
    const marks = statuses.map(() => '?').join(', ');
    return this.db
      .prepare(`SELECT * FROM tables WHERE status IN (${marks}) AND updated_at < ? ORDER BY id`)
      .all(...statuses, before) as TableRow[];
  }

  /** Tables that aren't closed, oldest first. */
  open(): TableRow[] {
    return this.db
      .prepare("SELECT * FROM tables WHERE status <> 'closed' ORDER BY id")
      .all() as TableRow[];
  }

  /** For `/health`: tables not closed, and of those the ones playing. */
  counts(): {open: number; playing: number} {
    return this.db
      .prepare(
        `SELECT count(*) AS open, coalesce(sum(status = 'playing'), 0) AS playing
         FROM tables WHERE status <> 'closed'`,
      )
      .get() as {open: number; playing: number};
  }

  private set(id: number, column: string, value: unknown, now: number): void {
    this.db
      .prepare(`UPDATE tables SET ${column} = ?, updated_at = ? WHERE id = ?`)
      .run(value, now, id);
  }
}
