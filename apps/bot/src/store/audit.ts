import type Database from 'better-sqlite3';

/** An `audit` row (08 §2). */
export interface AuditRow {
  id: number;
  ts: number;
  telegram_id: number | null;
  action: string;
  detail: string | null;
}

export interface AuditEntry {
  /** What happened, as a short snake_case name: `whitelist_add`, and from P1 `table_created`, `kick`, … */
  action: string;
  /** Who did it; omitted for the system. */
  telegramId?: number;
  detail?: string;
}

/** The `audit` table: who did what, for the owner. Never a secret game field. */
export class AuditRepo {
  private readonly insert: Database.Statement<Record<string, unknown>>;
  private readonly latest: Database.Statement<[number], AuditRow>;
  private readonly atGate: Database.Statement<[string], AuditRow>;

  constructor(db: Database.Database) {
    this.insert = db.prepare(
      'INSERT INTO audit (ts, telegram_id, action, detail) VALUES (@ts, @telegramId, @action, @detail)',
    );
    this.latest = db.prepare('SELECT * FROM audit ORDER BY id DESC LIMIT ?');
    this.atGate = db.prepare(`
      SELECT * FROM audit
      WHERE detail = ? AND action IN ('whitelist_ask', 'whitelist_dismiss', 'whitelist_remove')
      ORDER BY id DESC LIMIT 1`);
  }

  record(entry: AuditEntry, now: number): void {
    this.insert.run({
      ts: now,
      telegramId: entry.telegramId ?? null,
      action: entry.action,
      detail: entry.detail ?? null,
    });
  }

  /**
   * What last happened to somebody at the invite-only gate: the owner was asked about them (`whitelist_ask`), dismissed
   * them (`whitelist_dismiss`) or took them out (`whitelist_remove`). Undefined: nobody has been asked yet. These rows
   * are the only record of it, so they are never deleted.
   */
  lastAtGate(telegramId: number): AuditRow | undefined {
    return this.atGate.get(String(telegramId));
  }

  /** The newest entries first. */
  recent(limit = 50): AuditRow[] {
    return this.latest.all(limit);
  }
}
