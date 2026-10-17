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
  /** A custom theme's pair (schema v6): the theme as compared; null for the general deck. */
  theme: string | null;
}

/** A themed pair's category: it belongs to its theme, not to one of the list's. */
export const THEME_CATEGORY = 'theme';

/** A pair as the static list (wordgen) has it, with its key. */
export interface StaticPair {
  a: string;
  b: string;
  key: string;
  category: string;
  difficulty: string;
}

/**
 * What a sync did: pairs new to the table, moved to another category or difficulty, gone from the list, back — and
 * adopted: a pair the LLM wrote (6b) that the list now has too, which becomes the list's.
 */
export interface SyncResult {
  added: number;
  moved: number;
  removed: number;
  restored: number;
  adopted: number;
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

/** A pair the LLM wrote, screened and reviewed (wordgen's `generatePairs`), with its key. */
export interface GeneratedPair {
  a: string;
  b: string;
  key: string;
}

/** Where a batch of the LLM's pairs belongs and who wrote it. */
export interface GeneratedMeta {
  /** One of the list's categories — or {@link THEME_CATEGORY} for a theme's batch. */
  category: string;
  difficulty: string;
  /** The model the server said answered. */
  model: string;
  /** wordgen's `PROMPT_VERSION`. */
  promptVersion: number;
  /** A custom theme's batch: the theme as compared. */
  theme?: string;
}

/** One source's pairs: open (and of those, never dealt) and retired. */
export interface SourceCounts {
  open: number;
  unused: number;
  retired: number;
}

/** A themed pair a table may be dealt: its id and when it was last dealt. */
export interface ThemedCandidate {
  id: number;
  lastUsedAt: number | null;
}

/**
 * `word_pairs`, `pair_ratings` and `games.pair_id` (schema v5): 誰是臥底's pairs, the pair each game was dealt — so a
 * table's and a player's recent pairs are a query (07 §5.5, 14 §7) — and the players' ratings.
 */
export class WordPairRepo {
  constructor(private readonly db: Database.Database) {}

  /**
   * Bring the static list into the table (at every boot, in one transaction): a pair new to it is added; one whose
   * category or difficulty changed is moved (its id, history and ratings kept); a static pair no longer on the list is
   * retired as `removed`, and comes back if it returns. A pair retired by its ratings stays retired. A pair the LLM
   * wrote that the list now has too (6b) is adopted — it becomes the list's, its id, history and ratings kept — so the
   * list's edits can't collide with the pool's key.
   */
  syncStatic(pairs: readonly StaticPair[], now: number): SyncResult {
    const result: SyncResult = {added: 0, moved: 0, removed: 0, restored: 0, adopted: 0};
    const byKey = new Map(
      (
        this.db.prepare("SELECT * FROM word_pairs WHERE source = 'static'").all() as WordPairRow[]
      ).map((r) => [r.pair_key, r]),
    );
    const generated = this.db.prepare(
      "SELECT id FROM word_pairs WHERE pair_key = ? AND source = 'llm'",
    );
    const adopt = this.db.prepare(
      `UPDATE word_pairs SET source = 'static', model = NULL, prompt_version = NULL, theme = NULL,
         word_a = ?, word_b = ?, category = ?, difficulty = ? WHERE id = ?`,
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
          const llm = generated.get(p.key) as {id: number} | undefined;
          if (llm) {
            adopt.run(p.a, p.b, p.category, p.difficulty, llm.id);
            result.adopted += 1;
          } else {
            insert.run(p.a, p.b, p.key, p.category, p.difficulty, now);
            result.added += 1;
          }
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

  /** The pairs a game may be dealt: not retired, not a theme's — of this category and this difficulty, when given. */
  candidates(filter: {category?: string; difficulty?: string} = {}): PairCandidate[] {
    const where = ['retired_at IS NULL', 'theme IS NULL'];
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

  /** How many pairs are dealt now and how many are retired. */
  count(): {open: number; retired: number} {
    return this.db
      .prepare(
        `SELECT COALESCE(SUM(retired_at IS NULL), 0) AS open, COALESCE(SUM(retired_at IS NOT NULL), 0) AS retired
         FROM word_pairs`,
      )
      .get() as {open: number; retired: number};
  }

  /**
   * The pairs by source (the static list's, the LLM's for the general deck) and the custom themes' (all the LLM's):
   * for the boot log and `/admin`.
   */
  summary(): {static: SourceCounts; llm: SourceCounts; themed: SourceCounts} {
    const rows = this.db
      .prepare(
        `SELECT CASE WHEN theme IS NOT NULL THEN 'themed' ELSE source END AS kind,
                COALESCE(SUM(retired_at IS NULL), 0) AS open,
                COALESCE(SUM(retired_at IS NULL AND times_used = 0), 0) AS unused,
                COALESCE(SUM(retired_at IS NOT NULL), 0) AS retired
         FROM word_pairs GROUP BY kind`,
      )
      .all() as Array<SourceCounts & {kind: string}>;
    const of = (kind: string): SourceCounts => {
      const row = rows.find((r) => r.kind === kind);
      return {open: row?.open ?? 0, unused: row?.unused ?? 0, retired: row?.retired ?? 0};
    };
    return {static: of('static'), llm: of('llm'), themed: of('themed')};
  }

  /**
   * The pool's stock (07 §5.4, 6b): per category and difficulty, the open pairs of the general deck nobody has been
   * dealt — of any source. A cell with none isn't listed.
   */
  unusedByCell(): Array<{category: string; difficulty: string; unused: number}> {
    return this.db
      .prepare(
        `SELECT category, difficulty, COUNT(*) AS unused FROM word_pairs
         WHERE retired_at IS NULL AND times_used = 0 AND theme IS NULL GROUP BY category, difficulty`,
      )
      .all() as Array<{category: string; difficulty: string; unused: number}>;
  }

  /**
   * Every word of a category's pairs in the general deck — any difficulty, open or retired — oldest pair first (the LLM
   * is told them).
   */
  categoryWords(category: string): string[] {
    const rows = this.db
      .prepare(
        'SELECT word_a, word_b FROM word_pairs WHERE category = ? AND theme IS NULL ORDER BY id',
      )
      .all(category) as Array<{word_a: string; word_b: string}>;
    return rows.flatMap((r) => [r.word_a, r.word_b]);
  }

  /** A few of a cell's open pairs, to show the LLM what is wanted: the static list's first, then the best rated. */
  examples(category: string, difficulty: string, limit: number): Array<{a: string; b: string}> {
    return this.db
      .prepare(
        `SELECT word_a AS a, word_b AS b FROM word_pairs
         WHERE category = ? AND difficulty = ? AND retired_at IS NULL AND theme IS NULL
         ORDER BY source = 'static' DESC, up_votes - down_votes DESC, id LIMIT ?`,
      )
      .all(category, difficulty, limit) as Array<{a: string; b: string}>;
  }

  /** A custom theme's open pairs (6b), by its key: what a table asking for it may be dealt. */
  themeCandidates(theme: string): ThemedCandidate[] {
    return this.db
      .prepare(
        `SELECT id, last_used_at AS lastUsedAt FROM word_pairs
         WHERE theme = ? AND retired_at IS NULL ORDER BY id`,
      )
      .all(theme) as ThemedCandidate[];
  }

  /** Every word of a theme's pairs, open or retired, oldest first: its next batch must use none of them. */
  themeWords(theme: string): string[] {
    const rows = this.db
      .prepare('SELECT word_a, word_b FROM word_pairs WHERE theme = ? ORDER BY id')
      .all(theme) as Array<{word_a: string; word_b: string}>;
    return rows.flatMap((r) => [r.word_a, r.word_b]);
  }

  /** Every pair's key, retired ones too: the LLM's batches are screened against them. */
  keys(): Set<string> {
    return new Set(this.db.prepare('SELECT pair_key FROM word_pairs').pluck().all() as string[]);
  }

  /**
   * Store a batch of the LLM's pairs (6b), in one transaction: `source = 'llm'`, with the model and the prompt's
   * version; a key already there (a race with another batch) is skipped. Returns how many went in.
   */
  addGenerated(pairs: readonly GeneratedPair[], meta: GeneratedMeta, now: number): number {
    const insert = this.db.prepare(
      `INSERT INTO word_pairs
         (word_a, word_b, pair_key, category, difficulty, source, model, prompt_version, theme, created_at)
       VALUES (?, ?, ?, ?, ?, 'llm', ?, ?, ?, ?) ON CONFLICT (pair_key) DO NOTHING`,
    );
    return this.db.transaction(() => {
      let added = 0;
      for (const p of pairs) {
        added += insert.run(
          p.a,
          p.b,
          p.key,
          meta.category,
          meta.difficulty,
          meta.model,
          meta.promptVersion,
          meta.theme ?? null,
          now,
        ).changes;
      }
      return added;
    })();
  }
}
