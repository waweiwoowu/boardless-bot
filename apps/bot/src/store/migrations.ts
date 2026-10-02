import type Database from 'better-sqlite3';

/** One step of the schema. `up` runs in a transaction together with the `user_version` bump. */
export interface Migration {
  /** The `PRAGMA user_version` the database is at once this has run: 1, 2, 3, … with no gaps. */
  version: number;
  /** What it adds, for the boot log. */
  name: string;
  up(db: Database.Database): void;
}

/**
 * The schema, oldest first (08 §2). Migrations are **additive**: one that has shipped is never edited — a change is
 * a new migration — and a database is never reset to fit the code. P1 adds the tables, seats, games, event log and
 * UI bookkeeping as v2.
 */
export const MIGRATIONS: readonly Migration[] = [
  {
    version: 1,
    name: 'users and audit',
    up: (db) =>
      db.exec(`
        -- One row per Telegram user who ever talked to the bot (identity = from.id, 03 §10).
        CREATE TABLE users (
          telegram_id    INTEGER PRIMARY KEY,
          first_name     TEXT,                -- refreshed on every update
          username       TEXT,                -- refreshed on every update
          language_code  TEXT,                -- the client's language, kept for messages sent outside an update
          nickname       TEXT,                -- /name (P1); shown at tables
          lang           TEXT,                -- an explicit 'zh' / 'en' choice; NULL = from language_code
          unreachable_at INTEGER,             -- a 403 (blocked the bot), cleared by their next update (P1)
          whitelisted_at INTEGER,             -- approved for the invite-only gate (WHITELIST_ENABLED)
          created_at     INTEGER NOT NULL,
          updated_at     INTEGER NOT NULL,
          last_seen_at   INTEGER              -- NULL for an id the owner approved before it ever wrote
        );

        -- Who did what, for the owner: approvals now; tables, kicks and host transfers from P1.
        CREATE TABLE audit (
          id          INTEGER PRIMARY KEY AUTOINCREMENT,
          ts          INTEGER NOT NULL,
          telegram_id INTEGER,                -- the actor; NULL for the system
          action      TEXT NOT NULL,
          detail      TEXT
        );
        CREATE INDEX audit_ts ON audit (ts);
      `),
  },
];

/** What {@link migrate} did, for the boot log and `/health`. */
export interface MigrationResult {
  /** `user_version` before (0 = a new database). */
  from: number;
  /** `user_version` now: the newest migration this build knows. */
  to: number;
  /** The migrations that ran, oldest first. */
  applied: Array<{version: number; name: string}>;
}

function userVersion(db: Database.Database): number {
  return db.pragma('user_version', {simple: true}) as number;
}

/**
 * Bring `db` up to the newest migration. Each one runs in its own transaction with its version bump, so a failure
 * leaves the database at the last version that fully applied. It refuses — throws, changing nothing — rather than
 * guess when the database is not one it can safely move forward (08 §1 principle 4):
 * - its `user_version` is newer than this build knows: it was written by a newer build (a rollback?);
 * - it has tables but no version: it was not created by this bot (a wrong `DATA_DIR`?).
 */
export function migrate(
  db: Database.Database,
  migrations: readonly Migration[] = MIGRATIONS,
): MigrationResult {
  migrations.forEach((m, i) => {
    if (m.version !== i + 1) {
      throw new Error(`migration "${m.name}" has version ${m.version}, expected ${i + 1}`);
    }
  });
  const from = userVersion(db);
  const to = migrations.length;
  if (from > to) {
    throw new Error(
      `the database is at schema v${from}, newer than this build knows (v${to}): it was written by a newer ` +
        'build. Deploy that build again (or restore a backup taken before it) instead of running this one on it.',
    );
  }
  if (from === 0) {
    const tables = db
      .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'")
      .pluck()
      .all() as string[];
    if (tables.length > 0) {
      throw new Error(
        `the database has tables (${tables.join(', ')}) but no schema version, so this bot did not create it. ` +
          'Is DATA_DIR pointing at another app’s data? Refusing to touch it.',
      );
    }
  }
  const applied: MigrationResult['applied'] = [];
  for (const m of migrations.slice(from)) {
    db.transaction(() => {
      m.up(db);
      db.pragma(`user_version = ${m.version}`);
    })();
    applied.push({version: m.version, name: m.name});
  }
  return {from, to, applied};
}
