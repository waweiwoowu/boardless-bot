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

  constructor(db: Database.Database) {
    this.insert = db.prepare(
      'INSERT INTO audit (ts, telegram_id, action, detail) VALUES (@ts, @telegramId, @action, @detail)',
    );
    this.latest = db.prepare('SELECT * FROM audit ORDER BY id DESC LIMIT ?');
  }

  record(entry: AuditEntry, now: number): void {
    this.insert.run({
      ts: now,
      telegramId: entry.telegramId ?? null,
      action: entry.action,
      detail: entry.detail ?? null,
    });
  }

  /** The newest entries first. */
  recent(limit = 50): AuditRow[] {
    return this.latest.all(limit);
  }
}
