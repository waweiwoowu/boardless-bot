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
 * a new migration — and a database is never reset to fit the code. v1 came with P0 (users, audit), v2 with P1
 * (tables, seats, games, the event log, game players, UI messages), v3 with P2's live checks (a table can be public),
 * v4 with the two-account live check (the art styles' columns, unused since the role pictures), v5 with P6 (誰是臥底's
 * word pairs, the pair each game was dealt, the players' ratings), v6 with P6b (a custom theme's pairs, kept apart),
 * v7 with 0.2.0's N6b (AI seats and the profiles that play them).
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
  {
    version: 2,
    name: 'tables, seats, games, the event log and ui messages',
    up: (db) =>
      db.exec(`
        -- A lobby plus the games played at it (04). One active table per user: users.active_table_id below.
        CREATE TABLE tables (
          id            INTEGER PRIMARY KEY,
          code          TEXT NOT NULL,              -- 4 digits (TABLE_CODE_DIGITS), unique while not closed
          game_type     TEXT NOT NULL,              -- the game's registry id: avalon, werewolf, spy (toy in dev)
          mode          TEXT NOT NULL,              -- in_person | online
          host_user_id  INTEGER NOT NULL REFERENCES users (telegram_id),
          settings_json TEXT NOT NULL,              -- the game's settings, parsed by its schema
          status        TEXT NOT NULL,              -- lobby | playing | finished | closed
          step          INTEGER NOT NULL DEFAULT 1, -- every button carries it; only ever grows (03 §8)
          locked        INTEGER NOT NULL DEFAULT 0, -- the host's 🔒: no new joins
          created_at    INTEGER NOT NULL,
          updated_at    INTEGER NOT NULL,           -- the last activity: idle tables close, idle games end
          closed_at     INTEGER
        );
        CREATE UNIQUE INDEX tables_open_code ON tables (code) WHERE status <> 'closed';
        CREATE INDEX tables_status ON tables (status, updated_at);

        -- Who sits where. In a lobby a seat that empties is deleted and the rest renumbered 1…N; during a game the
        -- numbers are frozen and a seat is marked left or unreachable instead.
        CREATE TABLE seats (
          table_id  INTEGER NOT NULL REFERENCES tables (id),
          seat_no   INTEGER NOT NULL,              -- 1…N, clockwise in person (04 §5)
          user_id   INTEGER REFERENCES users (telegram_id), -- NULL for a fake player (dev only)
          kind      TEXT NOT NULL,                 -- human | fake
          fake_name TEXT,
          status    TEXT NOT NULL,                 -- active | left | unreachable
          joined_at INTEGER NOT NULL,
          left_at   INTEGER,
          PRIMARY KEY (table_id, seat_no)
        ) WITHOUT ROWID;
        CREATE INDEX seats_user ON seats (user_id);

        -- Set and cleared in the same transaction as the seat, so any message maps to exactly one table (03 §9).
        ALTER TABLE users ADD COLUMN active_table_id INTEGER REFERENCES tables (id);

        -- One play-through at a table; a table plays many (rematches).
        CREATE TABLE games (
          id            INTEGER PRIMARY KEY,
          table_id      INTEGER NOT NULL REFERENCES tables (id),
          game_type     TEXT NOT NULL,
          rules_version INTEGER NOT NULL,           -- an unknown version is ended at boot, never guessed (03 §6)
          seed          TEXT NOT NULL,              -- SECRET (S7): never in a view, a message or a log line
          settings_json TEXT NOT NULL,              -- frozen at the start
          mode          TEXT NOT NULL,
          player_count  INTEGER NOT NULL,
          start_step    INTEGER NOT NULL,           -- the table's step at the start: older buttons are another game's
          status        TEXT NOT NULL,              -- playing | finished | aborted
          outcome_json  TEXT,                       -- winners and reason, once finished
          abort_reason  TEXT,                       -- host_ended | idle | rules_changed | replay_failed | ...
          snapshot_json TEXT,                       -- the state at the last phase change (recovery replays the rest)
          snapshot_seq  INTEGER NOT NULL DEFAULT 0,
          started_at    INTEGER NOT NULL,
          ended_at      INTEGER
        );
        CREATE INDEX games_table ON games (table_id, id);
        CREATE INDEX games_status ON games (status);

        -- The source of truth (08 §1): append-only, except the one documented erasure (D10, the module's scrub).
        CREATE TABLE game_events (
          game_id      INTEGER NOT NULL REFERENCES games (id),
          seq          INTEGER NOT NULL,
          ts           INTEGER NOT NULL,
          actor        TEXT NOT NULL,               -- seat:N | host | system
          type         TEXT NOT NULL,
          payload_json TEXT NOT NULL,
          secret       INTEGER NOT NULL DEFAULT 0,  -- masked in logs, hidden from history
          PRIMARY KEY (game_id, seq)
        ) WITHOUT ROWID;

        -- Who played which seat; completed at the end (role, team, result, stats) so statistics are cheap queries.
        CREATE TABLE game_players (
          game_id    INTEGER NOT NULL REFERENCES games (id),
          seat_no    INTEGER NOT NULL,
          user_id    INTEGER REFERENCES users (telegram_id), -- NULL for a fake player
          kind       TEXT NOT NULL,                -- human | fake
          fake_name  TEXT,                         -- a fake player's name (it has no user)
          game_type  TEXT NOT NULL,                -- copied from games, for per-user stats
          role       TEXT,
          team       TEXT,
          won        INTEGER,                      -- NULL until the end (and for an aborted game)
          survived   INTEGER,
          stats_json TEXT,
          ended_at   INTEGER,
          PRIMARY KEY (game_id, seat_no)
        ) WITHOUT ROWID;
        CREATE INDEX game_players_user ON game_players (user_id, game_type, ended_at);

        -- The bot's own messages that it edits later: lobby cards, boards, role cards, prompts. Edits, retirements
        -- and pins survive a restart through this table (03 §8).
        CREATE TABLE ui_messages (
          chat_id    INTEGER NOT NULL,
          message_id INTEGER NOT NULL,
          table_id   INTEGER NOT NULL REFERENCES tables (id),
          game_id    INTEGER REFERENCES games (id),
          seat_no    INTEGER,                      -- whose view it shows
          kind       TEXT NOT NULL,                -- lobby | board | role | prompt
          prompt_key TEXT,                         -- a prompt's key: one live prompt per key per chat
          step       INTEGER,                      -- the step a prompt was issued at
          status     TEXT NOT NULL,                -- live | retired
          pinned     INTEGER NOT NULL DEFAULT 0,
          created_at INTEGER NOT NULL,
          updated_at INTEGER NOT NULL,
          PRIMARY KEY (chat_id, message_id)
        ) WITHOUT ROWID;
        CREATE INDEX ui_messages_live ON ui_messages (table_id, chat_id) WHERE status = 'live';
        CREATE INDEX ui_messages_pinned ON ui_messages (table_id) WHERE pinned = 1;
      `),
  },
  {
    version: 3,
    name: 'public tables',
    up: (db) =>
      db.exec(`
        -- A public table is listed to anyone who sends /join without a code; a private one (the default) is joined
        -- with its code only.
        ALTER TABLE tables ADD COLUMN public INTEGER NOT NULL DEFAULT 0;
        CREATE INDEX tables_public ON tables (updated_at) WHERE public = 1 AND status <> 'closed';
      `),
  },
  {
    version: 4,
    name: 'art styles',
    up: (db) =>
      db.exec(`
        -- The art style (畫風, the two-account live check's Q31) the host chose: NULL = the default pictures, a style's
        -- folder name under ART_DIR, or 'random' (one drawn for each game).
        ALTER TABLE tables ADD COLUMN art TEXT;
        -- The style a game was dealt with, so a restart and the record show the same pictures. NULL = the default.
        ALTER TABLE games ADD COLUMN art TEXT;
      `),
  },
  {
    version: 5,
    name: 'word pairs',
    up: (db) =>
      db.exec(`
        -- 誰是臥底's word pairs (07 §5, P6): the static list, synced at boot; the LLM's from 6b. One row per pair,
        -- whichever of its words comes first.
        CREATE TABLE word_pairs (
          id             INTEGER PRIMARY KEY,
          word_a         TEXT NOT NULL,
          word_b         TEXT NOT NULL,
          pair_key       TEXT NOT NULL UNIQUE,        -- both words normalized, in order (wordgen's pairKey)
          category       TEXT NOT NULL,               -- 誰是臥底's category id: food, drink, …
          difficulty     TEXT NOT NULL,               -- easy | medium | hard
          source         TEXT NOT NULL,               -- static | llm (6b)
          model          TEXT,                        -- the LLM that wrote it (6b)
          prompt_version INTEGER,                     -- the prompt it was asked with (6b)
          times_used     INTEGER NOT NULL DEFAULT 0,
          last_used_at   INTEGER,
          up_votes       INTEGER NOT NULL DEFAULT 0,  -- 👍 from the games that dealt it (pair_ratings, summed)
          down_votes     INTEGER NOT NULL DEFAULT 0,
          retired_at     INTEGER,                     -- no longer dealt
          retired_reason TEXT,                        -- removed (gone from the static list) | rated (more 👎 than 👍)
          created_at     INTEGER NOT NULL
        );
        CREATE INDEX word_pairs_open ON word_pairs (category, difficulty) WHERE retired_at IS NULL;

        -- The pair a game was dealt (07 §5.5): so repeat avoidance per table and per player is a query, kept out of the
        -- secret deal event (14 §7). NULL for every other game.
        ALTER TABLE games ADD COLUMN pair_id INTEGER REFERENCES word_pairs (id);
        CREATE INDEX games_pair ON games (table_id, id) WHERE pair_id IS NOT NULL;

        -- A player's 👍 / 👎 for the pair of a game they played (the post-game card): one per player and game, changeable;
        -- word_pairs' counts follow.
        CREATE TABLE pair_ratings (
          game_id INTEGER NOT NULL REFERENCES games (id),
          user_id INTEGER NOT NULL REFERENCES users (telegram_id),
          pair_id INTEGER NOT NULL REFERENCES word_pairs (id),
          rating  INTEGER NOT NULL,                   -- 1 = 👍, -1 = 👎
          at      INTEGER NOT NULL,
          PRIMARY KEY (game_id, user_id)
        ) WITHOUT ROWID;
        CREATE INDEX pair_ratings_pair ON pair_ratings (pair_id);
      `),
  },
  {
    version: 6,
    name: 'themed word pairs',
    up: (db) =>
      db.exec(`
        -- A custom theme's pairs (P6b, 07 §5.4: "用這次去京都的東西出題"), written by the LLM for a table that asked for
        -- it: the theme as compared (NFKC, spaces folded, lower-cased), NULL for every other pair. A themed pair is
        -- dealt only to a table asking for that theme, never in the general deck, and the pool doesn't count it.
        ALTER TABLE word_pairs ADD COLUMN theme TEXT;
        CREATE INDEX word_pairs_theme ON word_pairs (theme) WHERE theme IS NOT NULL;
      `),
  },
  {
    version: 7,
    name: 'AI seats',
    up: (db) =>
      db.exec(`
        -- AI players (0.2.0's N6b, 04 §11): a seat the AI service plays, of kind 'ai' beside human and fake (kind has
        -- no CHECK to rebuild). Its name is in fake_name, which is since v7 the name of any seat without a user.
        -- ai_profile is the profile and its version, 'werewolf.steady@3': NULL for every other seat.
        ALTER TABLE seats ADD COLUMN ai_profile TEXT;
        CREATE INDEX seats_ai ON seats (table_id) WHERE kind = 'ai';
        -- The same, kept with the game: each profile's results by role (/admin, Q71), never in /top (no user).
        ALTER TABLE game_players ADD COLUMN ai_profile TEXT;
        CREATE INDEX game_players_ai ON game_players (ai_profile) WHERE ai_profile IS NOT NULL;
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
