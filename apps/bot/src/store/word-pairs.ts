import type Database from 'better-sqlite3';

/** A `word_pairs` row (schema v5, 08 §2): one of 誰是臥底's pairs, whichever word comes first. */
export interface WordPairRow {
  id: number;
  word_a: string;
  word_b: string;
  pair_key: string;
  category: string;
  difficulty: string;
  source: 'static' | 'llm';
  model: string | null;
  prompt_version: number | null;
  times_used: number;
  last_used_at: number | null;
  up_votes: number;
  down_votes: number;
  retired_at: number | null;
  /** `removed`: gone from the static list; `rated`: more 👎 than 👍 (07 §5.5). */
  retired_reason: 'removed' | 'rated' | null;
  created_at: number;
}

/** A pair as the static list (wordgen) has it, with its key. */
export interface StaticPair {
  a: string;
  b: string;
  key: string;
  category: string;
  difficulty: string;
}

/** What a sync did: pairs new to the table, moved to another category or difficulty, gone from the list, back. */
export interface SyncResult {
  added: number;
  moved: number;
  removed: number;
  restored: number;
}

/** A pair the picker may deal: its id, its tags and when it was last dealt. */
export interface PairCandidate {
  id: number;
  category: string;
  difficulty: string;
  lastUsedAt: number | null;
}

/** 👍 (1) or 👎 (-1). */
export type Rating = 1 | -1;

/**
 * `word_pairs`, `pair_ratings` and `games.pair_id` (schema v5): 誰是臥底's pairs, the pair each game was dealt — so a
 * table's and a player's recent pairs are a query (07 §5.5, 14 §7) — and the players' ratings.
 */
export class WordPairRepo {
  constructor(private readonly db: Database.Database) {}

  /**
   * Bring the static list into the table (at every boot, in one transaction): a pair new to it is added; one whose
   * category or difficulty changed is moved (its id, history and ratings kept); a static pair no longer on the list is
   * retired as `removed`, and comes back if it returns. A pair retired by its ratings stays retired.
   */
  syncStatic(pairs: readonly StaticPair[], now: number): SyncResult {
    const result: SyncResult = {added: 0, moved: 0, removed: 0, restored: 0};
    const byKey = new Map(
      (
        this.db.prepare("SELECT * FROM word_pairs WHERE source = 'static'").all() as WordPairRow[]
      ).map((r) => [r.pair_key, r]),
    );
    const insert = this.db.prepare(
      `INSERT INTO word_pairs (word_a, word_b, pair_key, category, difficulty, source, created_at)
       VALUES (?, ?, ?, ?, ?, 'static', ?)`,
    );
    const move = this.db.prepare(
      'UPDATE word_pairs SET word_a = ?, word_b = ?, category = ?, difficulty = ? WHERE id = ?',
    );
    const restore = this.db.prepare(
      'UPDATE word_pairs SET retired_at = NULL, retired_reason = NULL WHERE id = ?',
    );
    const retire = this.db.prepare(
      "UPDATE word_pairs SET retired_at = ?, retired_reason = 'removed' WHERE id = ?",
    );
    this.db.transaction(() => {
      const listed = new Set<string>();
      for (const p of pairs) {
        listed.add(p.key);
        const row = byKey.get(p.key);
        if (!row) {
          insert.run(p.a, p.b, p.key, p.category, p.difficulty, now);
          result.added += 1;
          continue;
        }
        if (
          row.word_a !== p.a ||
          row.word_b !== p.b ||
          row.category !== p.category ||
          row.difficulty !== p.difficulty
        ) {
          move.run(p.a, p.b, p.category, p.difficulty, row.id);
          result.moved += 1;
        }
        if (row.retired_reason === 'removed') {
          restore.run(row.id);
          result.restored += 1;
        }
      }
      for (const row of byKey.values()) {
        if (!listed.has(row.pair_key) && row.retired_at === null) {
          retire.run(now, row.id);
          result.removed += 1;
        }
      }
    })();
    return result;
  }

  get(id: number): WordPairRow | undefined {
    return this.db.prepare('SELECT * FROM word_pairs WHERE id = ?').get(id) as
      WordPairRow | undefined;
  }

  /** The pairs a game may be dealt: not retired — of this category and this difficulty, when given. */
  candidates(filter: {category?: string; difficulty?: string} = {}): PairCandidate[] {
    const where = ['retired_at IS NULL'];
    const args: string[] = [];
    if (filter.category !== undefined) {
      where.push('category = ?');
      args.push(filter.category);
    }
    if (filter.difficulty !== undefined) {
      where.push('difficulty = ?');
      args.push(filter.difficulty);
    }
    return this.db
      .prepare(
        `SELECT id, category, difficulty, last_used_at AS lastUsedAt FROM word_pairs
         WHERE ${where.join(' AND ')} ORDER BY id`,
      )
      .all(...args) as PairCandidate[];
  }

  /** The pairs dealt to this table's last `games` games, newest first. */
  recentAtTable(tableId: number, games: number): number[] {
    return this.db
      .prepare(
        'SELECT pair_id FROM games WHERE table_id = ? AND pair_id IS NOT NULL ORDER BY id DESC LIMIT ?',
      )
      .pluck()
      .all(tableId, games) as number[];
  }

  /** The pairs each of these players was dealt in their last `games` games (at any table). */
  recentForUsers(userIds: readonly number[], games: number): number[] {
    const query = this.db
      .prepare(
        `SELECT g.pair_id FROM game_players p JOIN games g ON g.id = p.game_id
         WHERE p.user_id = ? AND g.pair_id IS NOT NULL ORDER BY g.id DESC LIMIT ?`,
      )
      .pluck();
    return userIds.flatMap((id) => query.all(id, games) as number[]);
  }

  /** A game was dealt this pair (inside the start's transaction): the link, and the pair's use. */
  dealt(pairId: number, gameId: number, now: number): void {
    this.db.prepare('UPDATE games SET pair_id = ? WHERE id = ?').run(pairId, gameId);
    this.db
      .prepare('UPDATE word_pairs SET times_used = times_used + 1, last_used_at = ? WHERE id = ?')
      .run(now, pairId);
  }

  /** A player's rating of a game's pair: 1, -1, or null for none. */
  ratingOf(gameId: number, userId: number): Rating | null {
    const rating = this.db
      .prepare('SELECT rating FROM pair_ratings WHERE game_id = ? AND user_id = ?')
      .pluck()
      .get(gameId, userId) as number | undefined;
    return rating === 1 || rating === -1 ? rating : null;
  }

  /**
   * A player rates the pair of a game (👍 1, 👎 -1, null takes it back): one rating per player and game, the last one
   * kept; the pair's counts are summed again from every rating. Returns the pair's counts.
   */
  rate(
    gameId: number,
    userId: number,
    pairId: number,
    rating: Rating | null,
    now: number,
  ): {up: number; down: number} {
    return this.db.transaction(() => {
      if (rating === null) {
        this.db
          .prepare('DELETE FROM pair_ratings WHERE game_id = ? AND user_id = ?')
          .run(gameId, userId);
      } else {
        this.db
          .prepare(
            `INSERT INTO pair_ratings (game_id, user_id, pair_id, rating, at) VALUES (?, ?, ?, ?, ?)
             ON CONFLICT (game_id, user_id) DO UPDATE SET rating = excluded.rating, at = excluded.at`,
          )
          .run(gameId, userId, pairId, rating, now);
      }
      const counts = this.db
        .prepare(
          `SELECT COALESCE(SUM(rating = 1), 0) AS up, COALESCE(SUM(rating = -1), 0) AS down
           FROM pair_ratings WHERE pair_id = ?`,
        )
        .get(pairId) as {up: number; down: number};
      this.db
        .prepare('UPDATE word_pairs SET up_votes = ?, down_votes = ? WHERE id = ?')
        .run(counts.up, counts.down, pairId);
      return counts;
    })();
  }

  /** Retire a pair because of its ratings, or bring it back (false); a pair gone from the static list is the sync's. */
  setRated(pairId: number, retired: boolean, now: number): void {
    if (retired) {
      this.db
        .prepare(
          "UPDATE word_pairs SET retired_at = ?, retired_reason = 'rated' WHERE id = ? AND retired_at IS NULL",
        )
        .run(now, pairId);
    } else {
      this.db
        .prepare(
          "UPDATE word_pairs SET retired_at = NULL, retired_reason = NULL WHERE id = ? AND retired_reason = 'rated'",
        )
        .run(pairId);
    }
  }

  /** How many pairs are dealt now and how many are retired (`/admin`). */
  count(): {open: number; retired: number} {
    return this.db
      .prepare(
        `SELECT COALESCE(SUM(retired_at IS NULL), 0) AS open, COALESCE(SUM(retired_at IS NOT NULL), 0) AS retired
         FROM word_pairs`,
      )
      .get() as {open: number; retired: number};
  }
}
