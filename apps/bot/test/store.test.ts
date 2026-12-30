import {mkdtempSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import Database from 'better-sqlite3';
import {afterEach, beforeEach, describe, expect, it} from 'vitest';
import {openStore, type Store} from '../src/store/database.js';
import {MIGRATIONS, migrate, type Migration} from '../src/store/migrations.js';

let tmp: string;
const open: Array<{close(): unknown}> = [];

beforeEach(() => {
  tmp = mkdtempSync(join(tmpdir(), 'boardless-store-'));
});

afterEach(() => {
  for (const handle of open.splice(0)) handle.close();
  rmSync(tmp, {recursive: true, force: true});
});

function rawDb(file = join(tmp, 'test.db')): Database.Database {
  const db = new Database(file);
  open.push(db);
  return db;
}

function store(file = join(tmp, 'boardless.db')): Store {
  const s = openStore(file);
  open.push(s);
  return s;
}

const version = (db: Database.Database) => db.pragma('user_version', {simple: true}) as number;
const tables = (db: Database.Database) =>
  db
    .prepare(
      "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name",
    )
    .pluck()
    .all();

describe('migrate — the user_version runner', () => {
  it('brings a new database up to the newest migration, recording the version', () => {
    const db = rawDb();
    const result = migrate(db);
    expect(result).toEqual({
      from: 0,
      to: MIGRATIONS.length,
      applied: MIGRATIONS.map((m) => ({version: m.version, name: m.name})),
    });
    expect(version(db)).toBe(MIGRATIONS.length);
    expect(tables(db)).toEqual([
      'audit',
      'game_events',
      'game_players',
      'games',
      'pair_ratings',
      'seats',
      'tables',
      'ui_messages',
      'users',
      'word_pairs',
    ]);
  });

  it('does nothing on a database that is already current', () => {
    const db = rawDb();
    migrate(db);
    expect(migrate(db)).toEqual({from: MIGRATIONS.length, to: MIGRATIONS.length, applied: []});
  });

  it('applies only the migrations a database has not had yet', () => {
    const db = rawDb();
    migrate(db);
    const next: Migration = {
      version: MIGRATIONS.length + 1,
      name: 'tables',
      up: (d) => d.exec('CREATE TABLE tables_ (id INTEGER PRIMARY KEY)'),
    };
    expect(migrate(db, [...MIGRATIONS, next]).applied).toEqual([
      {version: next.version, name: 'tables'},
    ]);
    expect(version(db)).toBe(next.version);
  });

  it('rolls a failed migration back whole, leaving the last version that applied', () => {
    const db = rawDb();
    migrate(db);
    const broken: Migration = {
      version: MIGRATIONS.length + 1,
      name: 'broken',
      up: (d) => {
        d.exec('CREATE TABLE half_done (id INTEGER)');
        throw new Error('boom');
      },
    };
    expect(() => migrate(db, [...MIGRATIONS, broken])).toThrow('boom');
    expect(version(db)).toBe(MIGRATIONS.length);
    expect(tables(db)).not.toContain('half_done');
  });

  it('moves a v2 database (P1, prod since P2) on: its tables stay, private', () => {
    const db = rawDb();
    migrate(db, MIGRATIONS.slice(0, 2));
    db.prepare(
      "INSERT INTO users (telegram_id, first_name, created_at, updated_at) VALUES (100, 'Amy', 1, 1)",
    ).run();
    db.prepare(
      `INSERT INTO tables (code, game_type, mode, host_user_id, settings_json, status, created_at, updated_at)
       VALUES ('4821', 'avalon', 'in_person', 100, '{}', 'lobby', 1, 1)`,
    ).run();
    expect(migrate(db).applied).toEqual([
      {version: 3, name: 'public tables'},
      {version: 4, name: 'art styles'},
      {version: 5, name: 'word pairs'},
      {version: 6, name: 'themed word pairs'},
      {version: 7, name: 'AI seats'},
    ]);
    expect(db.prepare('SELECT code, public FROM tables').all()).toEqual([
      {code: '4821', public: 0},
    ]);
  });

  it('moves a v3 database (prod since P2’s live checks) to v4: every table and game on the default art', () => {
    const db = rawDb();
    migrate(db, MIGRATIONS.slice(0, 3));
    db.prepare(
      "INSERT INTO users (telegram_id, first_name, created_at, updated_at) VALUES (100, 'Amy', 1, 1)",
    ).run();
    db.prepare(
      `INSERT INTO tables (code, game_type, mode, host_user_id, settings_json, status, created_at, updated_at)
       VALUES ('4821', 'werewolf', 'in_person', 100, '{}', 'finished', 1, 1)`,
    ).run();
    db.prepare(
      `INSERT INTO games (table_id, game_type, rules_version, seed, settings_json, mode, player_count, start_step,
                          status, started_at)
       VALUES (1, 'werewolf', 4, 's', '{}', 'in_person', 6, 1, 'finished', 1)`,
    ).run();
    expect(migrate(db).applied).toEqual([
      {version: 4, name: 'art styles'},
      {version: 5, name: 'word pairs'},
      {version: 6, name: 'themed word pairs'},
      {version: 7, name: 'AI seats'},
    ]);
    expect(db.prepare('SELECT code, art FROM tables').all()).toEqual([{code: '4821', art: null}]);
    expect(db.prepare('SELECT id, art FROM games').all()).toEqual([{id: 1, art: null}]);
  });

  it('moves a v4 database (prod since 2026-10-13) to v5: no game has a pair, no pair yet', () => {
    const db = rawDb();
    migrate(db, MIGRATIONS.slice(0, 4));
    db.prepare(
      "INSERT INTO users (telegram_id, first_name, created_at, updated_at) VALUES (100, 'Amy', 1, 1)",
    ).run();
    db.prepare(
      `INSERT INTO tables (code, game_type, mode, host_user_id, settings_json, status, created_at, updated_at)
       VALUES ('4821', 'avalon', 'in_person', 100, '{}', 'finished', 1, 1)`,
    ).run();
    db.prepare(
      `INSERT INTO games (table_id, game_type, rules_version, seed, settings_json, mode, player_count, start_step,
                          status, started_at)
       VALUES (1, 'avalon', 1, 's', '{}', 'in_person', 5, 1, 'finished', 1)`,
    ).run();
    expect(migrate(db).applied).toEqual([
      {version: 5, name: 'word pairs'},
      {version: 6, name: 'themed word pairs'},
      {version: 7, name: 'AI seats'},
    ]);
    expect(db.prepare('SELECT id, pair_id FROM games').all()).toEqual([{id: 1, pair_id: null}]);
    expect(db.prepare('SELECT COUNT(*) FROM word_pairs').pluck().get()).toBe(0);
    expect(tables(db)).toEqual(expect.arrayContaining(['word_pairs', 'pair_ratings']));
  });

  it('moves a v5 database (prod since 2026-10-15) to v6: every pair stays in the general deck', () => {
    const db = rawDb();
    migrate(db, MIGRATIONS.slice(0, 5));
    db.prepare(
      `INSERT INTO word_pairs (word_a, word_b, pair_key, category, difficulty, source, created_at)
       VALUES ('牛奶', '豆漿', '牛奶|豆漿', 'drink', 'easy', 'static', 1)`,
    ).run();
    expect(migrate(db).applied).toEqual([
      {version: 6, name: 'themed word pairs'},
      {version: 7, name: 'AI seats'},
    ]);
    expect(db.prepare('SELECT id, theme FROM word_pairs').all()).toEqual([{id: 1, theme: null}]);
  });

  it('moves a v6 database (prod since 2026-10-17) to v7: every seat and player keeps its kind, no profile', () => {
    const db = rawDb();
    migrate(db, MIGRATIONS.slice(0, 6));
    db.prepare(
      "INSERT INTO users (telegram_id, first_name, created_at, updated_at) VALUES (100, 'Amy', 1, 1)",
    ).run();
    db.prepare(
      `INSERT INTO tables (code, game_type, mode, host_user_id, settings_json, status, created_at, updated_at)
       VALUES ('4821', 'spy', 'online', 100, '{}', 'playing', 1, 1)`,
    ).run();
    db.prepare(
      `INSERT INTO seats (table_id, seat_no, user_id, kind, fake_name, status, joined_at)
       VALUES (1, 1, 100, 'human', NULL, 'active', 1), (1, 2, NULL, 'fake', '🎲 阿福', 'active', 1)`,
    ).run();
    db.prepare(
      `INSERT INTO games (table_id, game_type, rules_version, seed, settings_json, mode, player_count, start_step,
                          status, started_at)
       VALUES (1, 'spy', 1, 's', '{}', 'online', 2, 1, 'playing', 1)`,
    ).run();
    db.prepare(
      `INSERT INTO game_players (game_id, seat_no, user_id, kind, fake_name, game_type)
       VALUES (1, 1, 100, 'human', NULL, 'spy')`,
    ).run();
    expect(migrate(db).applied).toEqual([{version: 7, name: 'AI seats'}]);
    expect(db.prepare('SELECT seat_no, kind, ai_profile FROM seats').all()).toEqual([
      {seat_no: 1, kind: 'human', ai_profile: null},
      {seat_no: 2, kind: 'fake', ai_profile: null},
    ]);
    expect(db.prepare('SELECT seat_no, ai_profile FROM game_players').all()).toEqual([
      {seat_no: 1, ai_profile: null},
    ]);
  });

  it('moves a v1 database (P0) to the newest and keeps its users', () => {
    const db = rawDb();
    migrate(db, MIGRATIONS.slice(0, 1));
    db.prepare(
      "INSERT INTO users (telegram_id, first_name, created_at, updated_at) VALUES (100, 'Amy', 1, 1)",
    ).run();
    expect(migrate(db).applied.map((a) => a.version)).toEqual([2, 3, 4, 5, 6, 7]);
    expect(db.prepare('SELECT telegram_id, first_name, active_table_id FROM users').all()).toEqual([
      {telegram_id: 100, first_name: 'Amy', active_table_id: null},
    ]);
  });

  it('refuses a database written by a newer build, and leaves it as it is', () => {
    const db = rawDb();
    migrate(db);
    db.pragma(`user_version = ${MIGRATIONS.length + 3}`);
    expect(() => migrate(db)).toThrow(/schema v\d+, newer than this build knows/);
    expect(version(db)).toBe(MIGRATIONS.length + 3);
  });

  it('refuses a database this bot did not create (tables, but no version)', () => {
    const db = rawDb();
    db.exec('CREATE TABLE orders (id INTEGER PRIMARY KEY)');
    expect(() => migrate(db)).toThrow(/has tables \(orders\) but no schema version/);
    expect(tables(db)).toEqual(['orders']);
  });

  it('refuses a migration list with a gap, before touching anything', () => {
    const db = rawDb();
    const gap: Migration = {version: MIGRATIONS.length + 2, name: 'skipped one', up: () => {}};
    expect(() => migrate(db, [...MIGRATIONS, gap])).toThrow(/expected \d+/);
    expect(version(db)).toBe(0);
  });
});

describe('openStore', () => {
  it('opens the file in WAL mode with foreign keys on, migrated', () => {
    const s = store();
    expect(s.schema.to).toBe(MIGRATIONS.length);
    const db = rawDb(s.path);
    expect(db.pragma('journal_mode', {simple: true})).toBe('wal');
    expect(version(db)).toBe(MIGRATIONS.length);
  });

  it('migrates once: a second open finds the schema current', () => {
    const file = join(tmp, 'boardless.db');
    store(file).close();
    expect(store(file).schema).toEqual({
      from: MIGRATIONS.length,
      to: MIGRATIONS.length,
      applied: [],
    });
  });

  it('releases the file when it refuses it, so the operator can move it at once', () => {
    const file = join(tmp, 'newer.db');
    const db = new Database(file);
    db.pragma('user_version = 99');
    db.close();
    expect(() => openStore(file)).toThrow(/newer than this build/);
    // On Windows a handle left open would make this fail with EBUSY.
    expect(() => rmSync(file)).not.toThrow();
  });
});

describe('users', () => {
  it('creates a user on first contact, then follows their names and language', () => {
    const {users} = store();
    const first = users.seen(
      {telegramId: 100, firstName: 'Amy', username: 'amy', languageCode: 'zh-hant'},
      1000,
    );
    expect(first.created).toBe(true);
    expect(first.user).toMatchObject({
      telegram_id: 100,
      first_name: 'Amy',
      username: 'amy',
      language_code: 'zh-hant',
      nickname: null,
      lang: null,
      whitelisted_at: null,
      created_at: 1000,
      updated_at: 1000,
      last_seen_at: 1000,
    });

    const again = users.seen({telegramId: 100, firstName: 'Amy', username: 'amy'}, 2000);
    expect(again.created).toBe(false);
    // Nothing about the user changed, so only last_seen_at moves; a missing language keeps the last one.
    expect(again.user).toMatchObject({
      updated_at: 1000,
      last_seen_at: 2000,
      language_code: 'zh-hant',
    });

    const renamed = users.seen({telegramId: 100, firstName: 'Amy W', username: undefined}, 3000);
    expect(renamed.user).toMatchObject({first_name: 'Amy W', username: null, updated_at: 3000});
  });

  it('approves and withdraws, keeping the first approval time', () => {
    const {users} = store();
    users.seen({telegramId: 100, firstName: 'Amy'}, 1000);
    expect(users.approve(100, 2000)).toBe(true);
    expect(users.approve(100, 3000)).toBe(false);
    expect(users.get(100)?.whitelisted_at).toBe(2000);
    // An id the bot has never seen can be approved ahead of time.
    expect(users.approve(555, 4000)).toBe(true);
    expect(users.get(555)).toMatchObject({first_name: null, last_seen_at: null, created_at: 4000});
    expect(users.whitelisted().map((u) => u.telegram_id)).toEqual([100, 555]);

    expect(users.revoke(100, 5000)).toBe(true);
    expect(users.revoke(100, 6000)).toBe(false);
    expect(users.revoke(777, 6000)).toBe(false);
    expect(users.whitelisted().map((u) => u.telegram_id)).toEqual([555]);
  });
});

describe('who waits at the invite-only gate', () => {
  it('is whoever wrote and is neither approved, dismissed nor taken out, the latest first', () => {
    const {users, audit} = store();
    for (const [i, id] of [100, 200, 300, 400].entries()) {
      users.seen({telegramId: id, firstName: `P${id}`}, 1000 + i);
    }
    users.approve(200, 2000);
    users.approve(555, 2000); // never wrote
    users.revoke(555, 2001);
    // Another action about the same number is nobody's business here.
    audit.record({action: 'admin_close', telegramId: 999, detail: '100'}, 2000);
    audit.record({action: 'whitelist_ask', telegramId: 100, detail: '100'}, 2000);
    expect(users.waiting().map((u) => u.telegram_id)).toEqual([400, 300, 100]);
    audit.record({action: 'whitelist_dismiss', telegramId: 999, detail: '300'}, 2001);
    audit.record({action: 'whitelist_remove', telegramId: 999, detail: '400'}, 2002);
    expect(users.waiting().map((u) => u.telegram_id)).toEqual([100]);
    expect(audit.lastAtGate(100)?.action).toBe('whitelist_ask');
    expect(audit.lastAtGate(300)?.action).toBe('whitelist_dismiss');
    expect(audit.lastAtGate(10)).toBeUndefined();
  });
});

describe('audit', () => {
  it('records who did what, newest first', () => {
    const {audit} = store();
    audit.record({action: 'whitelist_add', telegramId: 999, detail: '100'}, 1000);
    audit.record({action: 'boot'}, 2000);
    expect(audit.recent()).toEqual([
      {id: 2, ts: 2000, telegram_id: null, action: 'boot', detail: null},
      {id: 1, ts: 1000, telegram_id: 999, action: 'whitelist_add', detail: '100'},
    ]);
    expect(audit.recent(1)).toHaveLength(1);
  });
});
