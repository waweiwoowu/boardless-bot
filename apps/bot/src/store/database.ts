import Database from 'better-sqlite3';
import {AuditRepo} from './audit.js';
import {GameRepo} from './games.js';
import {migrate, type MigrationResult} from './migrations.js';
import {SeatRepo} from './seats.js';
import {StatsRepo} from './stats.js';
import {TableRepo} from './tables.js';
import {UiMessageRepo} from './ui-messages.js';
import {UserRepo} from './users.js';
import {WordPairRepo} from './word-pairs.js';

/** The database file in `DATA_DIR`: one SQLite file for everything (08 §1a). */
export const DB_FILE = 'boardless.db';

/** The open database and its repositories. The rest of the bot never writes SQL (08 §1a). */
export interface Store {
  readonly path: string;
  /** What the boot migrations did. */
  readonly schema: MigrationResult;
  readonly users: UserRepo;
  readonly audit: AuditRepo;
  readonly tables: TableRepo;
  readonly seats: SeatRepo;
  readonly games: GameRepo;
  readonly ui: UiMessageRepo;
  /** The statistics queries (08 §4): read-only, over `game_players`. */
  readonly stats: StatsRepo;
  /** 誰是臥底's word pairs, the pair each game was dealt and the players' ratings (schema v5, 07 §5). */
  readonly wordPairs: WordPairRepo;
  /**
   * Run `fn` in one transaction: all of its writes, or none (a nested call joins the outer one). Synchronous, like
   * every call here — which is what keeps dispatch lock-free (03 §9).
   */
  transaction<T>(fn: () => T): T;
  /** An online copy of the whole database to `destination` (03 §13): consistent, while the bot keeps writing. */
  backup(destination: string): Promise<void>;
  close(): void;
}

/**
 * Open (or create) the database at `path` and bring its schema up to date. WAL keeps reads cheap beside the one
 * writer; foreign keys are on; a short busy timeout covers a script or a backup touching the file at the same
 * moment. better-sqlite3 is synchronous, which is what keeps dispatch lock-free (03 §9). `:memory:` works for
 * tests.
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
      tables: new TableRepo(db),
      seats: new SeatRepo(db),
      games: new GameRepo(db),
      ui: new UiMessageRepo(db),
      stats: new StatsRepo(db),
      wordPairs: new WordPairRepo(db),
      transaction: <T>(fn: () => T): T => db.transaction(fn)(),
      backup: async (destination: string) => {
        await db.backup(destination);
      },
      close: () => db.close(),
    };
  } catch (err) {
    // Release the file when the boot refuses it, so the operator can inspect, move or restore it right away.
    db.close();
    throw err;
  }
}
