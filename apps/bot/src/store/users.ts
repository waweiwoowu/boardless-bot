import type Database from 'better-sqlite3';

/** A `users` row (08 §2). Timestamps are epoch milliseconds. */
export interface UserRow {
  telegram_id: number;
  first_name: string | null;
  username: string | null;
  language_code: string | null;
  nickname: string | null;
  lang: string | null;
  unreachable_at: number | null;
  whitelisted_at: number | null;
  created_at: number;
  updated_at: number;
  last_seen_at: number | null;
  /** The one table this user sits at (v2); set and cleared with the seat (03 §9). */
  active_table_id: number | null;
}

/** What Telegram says about the sender of an update. */
export interface SeenUser {
  telegramId: number;
  firstName: string;
  username?: string | undefined;
  languageCode?: string | undefined;
}

/** The `users` table. All SQL lives in `store/` (08 §1a), so a later database change stays in one folder. */
export class UserRepo {
  private readonly byId: Database.Statement<[number], UserRow>;
  private readonly upsertSeen: Database.Statement<Record<string, unknown>, UserRow>;
  private readonly upsertApproved: Database.Statement<Record<string, unknown>>;
  private readonly clearApproved: Database.Statement<Record<string, unknown>>;
  private readonly approved: Database.Statement<[], UserRow>;
  private readonly undecided: Database.Statement<[], UserRow>;
  private readonly setActive: Database.Statement<[number | null, number]>;
  private readonly nickname: Database.Statement<[string | null, number, number]>;
  private readonly language: Database.Statement<[string | null, number, number]>;
  private readonly unreachable: Database.Statement<[number, number]>;

  constructor(db: Database.Database) {
    this.byId = db.prepare('SELECT * FROM users WHERE telegram_id = ?');
    // The names follow Telegram on every update; `updated_at` moves only when they change. A client that doesn't
    // send its language keeps the last one we saw.
    this.upsertSeen = db.prepare(`
      INSERT INTO users (telegram_id, first_name, username, language_code, created_at, updated_at, last_seen_at)
      VALUES (@id, @firstName, @username, @languageCode, @now, @now, @now)
      ON CONFLICT (telegram_id) DO UPDATE SET
        updated_at = CASE
          WHEN first_name IS excluded.first_name AND username IS excluded.username THEN updated_at
          ELSE excluded.updated_at
        END,
        first_name = excluded.first_name,
        username = excluded.username,
        language_code = COALESCE(excluded.language_code, language_code),
        last_seen_at = excluded.last_seen_at,
        unreachable_at = NULL
      RETURNING *`);
    this.upsertApproved = db.prepare(`
      INSERT INTO users (telegram_id, whitelisted_at, created_at, updated_at) VALUES (@id, @now, @now, @now)
      ON CONFLICT (telegram_id) DO UPDATE SET whitelisted_at = excluded.whitelisted_at, updated_at = excluded.updated_at`);
    this.clearApproved = db.prepare(`
      UPDATE users SET whitelisted_at = NULL, updated_at = @now
      WHERE telegram_id = @id AND whitelisted_at IS NOT NULL`);
    this.approved = db.prepare(
      'SELECT * FROM users WHERE whitelisted_at IS NOT NULL ORDER BY whitelisted_at, telegram_id',
    );
    // The owner's decisions are read from `audit`: a column of their own would be a migration, and the way back to an
    // older version would need a backup.
    this.undecided = db.prepare(`
      SELECT * FROM users
      WHERE whitelisted_at IS NULL AND last_seen_at IS NOT NULL
        AND CAST(telegram_id AS TEXT) NOT IN (
          SELECT detail FROM audit
          WHERE action IN ('whitelist_dismiss', 'whitelist_remove') AND detail IS NOT NULL
        )
      ORDER BY last_seen_at DESC, telegram_id`);
    this.setActive = db.prepare('UPDATE users SET active_table_id = ? WHERE telegram_id = ?');
    this.nickname = db.prepare(
      'UPDATE users SET nickname = ?, updated_at = ? WHERE telegram_id = ?',
    );
    this.language = db.prepare('UPDATE users SET lang = ?, updated_at = ? WHERE telegram_id = ?');
    this.unreachable = db.prepare('UPDATE users SET unreachable_at = ? WHERE telegram_id = ?');
  }

  get(telegramId: number): UserRow | undefined {
    return this.byId.get(telegramId);
  }

  /**
   * The user just sent an update: create their row on first contact, refresh what Telegram reports, stamp
   * `last_seen_at`, and clear `unreachable_at` (they evidently reach us again).
   */
  seen(user: SeenUser, now: number): {user: UserRow; created: boolean} {
    const created = this.byId.get(user.telegramId) === undefined;
    const row = this.upsertSeen.get({
      id: user.telegramId,
      firstName: user.firstName,
      username: user.username ?? null,
      languageCode: user.languageCode ?? null,
      now,
    })!;
    return {user: row, created};
  }

  /** Approve an id for the invite-only gate; false if it already was (the first approval time is kept). */
  approve(telegramId: number, now: number): boolean {
    if (this.byId.get(telegramId)?.whitelisted_at != null) return false;
    this.upsertApproved.run({id: telegramId, now});
    return true;
  }

  /** Withdraw an approval; false if the id had none. */
  revoke(telegramId: number, now: number): boolean {
    return this.clearApproved.run({id: telegramId, now}).changes > 0;
  }

  /** Every approved user, in the order they were approved. */
  whitelisted(): UserRow[] {
    return this.approved.all();
  }

  /**
   * Everybody who wrote to the bot, isn't approved, and whom the owner has neither dismissed nor taken out: the latest
   * to write first. The owner's own row is one of them, and so is a blocked id's: who counts is the caller's to say.
   */
  waiting(): UserRow[] {
    return this.undecided.all();
  }

  /** Seat the user at a table, or free them (null). Called in the same transaction as the seat change. */
  setActiveTable(telegramId: number, tableId: number | null): void {
    this.setActive.run(tableId, telegramId);
  }

  /** `/name`: the name shown at tables (null = the Telegram first name again). */
  setNickname(telegramId: number, nickname: string | null, now: number): void {
    this.nickname.run(nickname, now, telegramId);
  }

  /** `/lang`: the language the bot speaks to them, over their Telegram client's (null = follow the client again). */
  setLang(telegramId: number, lang: 'zh' | 'en' | null, now: number): void {
    this.language.run(lang, now, telegramId);
  }

  /** The bot can't reach them (a 403: they blocked it). Their next update clears it (`seen`). */
  markUnreachable(telegramId: number, now: number): void {
    this.unreachable.run(now, telegramId);
  }
}

/** How a user is shown at a table: the `/name` nickname, else the Telegram first name, else the id. */
export function displayName(
  user: Pick<UserRow, 'nickname' | 'first_name' | 'telegram_id'>,
): string {
  return user.nickname ?? user.first_name ?? String(user.telegram_id);
}
