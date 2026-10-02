import Database from 'better-sqlite3';
import {AuditRepo} from './audit.js';
import {migrate, type MigrationResult} from './migrations.js';
import {UserRepo} from './users.js';

/** The database file in `DATA_DIR`: one SQLite file for everything (08 §1a). */
export const DB_FILE = 'boardless.db';

/** The open database and its repositories. The rest of the bot never writes SQL (08 §1a). */
export interface Store {
  readonly path: string;
  /** What the boot migrations did. */
  readonly schema: MigrationResult;
  readonly users: UserRepo;
  readonly audit: AuditRepo;
  close(): void;
}

/**
 * Open (or create) the database at `path` and bring its schema up to date. WAL keeps reads cheap beside the one
 * writer; foreign keys are on; a short busy timeout covers a script or a backup touching the file at the same
 * moment. better-sqlite3 is synchronous, which is what keeps dispatch lock-free from P1 (03 §9). `:memory:` works
 * for tests.
 */
export function openStore(path: string): Store {
  const db = new Database(path);
  try {
    db.pragma('journal_mode = WAL');
    db.pragma('foreign_keys = ON');
    db.pragma('busy_timeout = 5000');
    const schema = migrate(db);
    return {
      path,
      schema,
      users: new UserRepo(db),
      audit: new AuditRepo(db),
      close: () => db.close(),
    };
  } catch (err) {
    // Release the file when the boot refuses it, so the operator can inspect, move or restore it right away.
    db.close();
    throw err;
  }
}
