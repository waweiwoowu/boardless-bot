import type Database from 'better-sqlite3';

/** One finished game of a player, as `/stats` sums it (08 §4): the seat's result and the game's numbers. */
export interface PlayedRow {
  game_id: number;
  game_type: string;
  role: string | null;
  team: string | null;
  won: number | null;
  stats_json: string | null;
  ended_at: number;
}

/** A player on a leaderboard: games of one kind finished, and won. */
export interface StandingRow {
  user_id: number;
  games: number;
  wins: number;
}

/** One AI profile's results in one role (Q71): finished games, and those won. */
export interface ProfileResultRow {
  /** With its version: `werewolf.steady@3`. */
  ai_profile: string;
  game_type: string;
  role: string | null;
  games: number;
  wins: number;
}

/**
 * The statistics queries (08 §4, §5): a player's finished games, the people they play with most, and the
 * leaderboard among the people they have shared a table with (08 §6: nobody else's numbers). Only finished games
 * count — an aborted one has no result, nor has a seat that left mid-game (Q22) — and fake players have no user, so
 * they never appear.
 */
export class StatsRepo {
  constructor(private readonly db: Database.Database) {}

  /** The user's finished games (of one kind, or all), oldest first: streaks are read in this order. */
  played(userId: number, gameType?: string): PlayedRow[] {
    return this.db
      .prepare(
        `SELECT gp.game_id, gp.game_type, gp.role, gp.team, gp.won, gp.stats_json, g.ended_at
         FROM game_players gp JOIN games g ON g.id = gp.game_id
         WHERE gp.user_id = ? AND g.status = 'finished' AND gp.won IS NOT NULL
           AND (? IS NULL OR gp.game_type = ?)
         ORDER BY g.ended_at, g.id`,
      )
      .all(userId, gameType ?? null, gameType ?? null) as PlayedRow[];
  }

  /** The people the user has finished the most games with (of one kind, or all), most first. */
  tablemates(
    userId: number,
    limit = 3,
    gameType?: string,
  ): Array<{user_id: number; games: number}> {
    return this.db
      .prepare(
        `SELECT other.user_id AS user_id, count(*) AS games
         FROM game_players me
         JOIN games g ON g.id = me.game_id
         JOIN game_players other ON other.game_id = me.game_id
         WHERE me.user_id = ? AND g.status = 'finished' AND (? IS NULL OR me.game_type = ?)
           AND me.won IS NOT NULL AND other.won IS NOT NULL
           AND other.user_id IS NOT NULL AND other.user_id <> me.user_id
         GROUP BY other.user_id
         ORDER BY games DESC, other.user_id
         LIMIT ?`,
      )
      .all(userId, gameType ?? null, gameType ?? null, limit) as Array<{
      user_id: number;
      games: number;
    }>;
  }

  /**
   * The leaderboard of one game among the user and everyone they have finished a game with (08 §4.1, §6): players
   * with at least `minGames` finished games of that kind, by win rate, then games played.
   */
  standings(userId: number, gameType: string, minGames: number, limit = 10): StandingRow[] {
    return this.db
      .prepare(
        `WITH circle AS (
           SELECT ? AS user_id
           UNION
           SELECT other.user_id FROM game_players me
           JOIN games g ON g.id = me.game_id AND g.status = 'finished'
           JOIN game_players other ON other.game_id = me.game_id
           WHERE me.user_id = ? AND other.user_id IS NOT NULL
         )
         SELECT gp.user_id AS user_id, count(*) AS games, coalesce(sum(gp.won), 0) AS wins
         FROM game_players gp
         JOIN games g ON g.id = gp.game_id AND g.status = 'finished'
         WHERE gp.game_type = ? AND gp.won IS NOT NULL AND gp.user_id IN (SELECT user_id FROM circle)
         GROUP BY gp.user_id
         HAVING count(*) >= ?
         ORDER BY wins * 1.0 / count(*) DESC, games DESC, gp.user_id
         LIMIT ?`,
      )
      .all(userId, userId, gameType, minGames, limit) as StandingRow[];
  }

  /**
   * Each AI profile's results by role (Q71, 04 §11): the AI seats of finished games, a version apart from another —
   * the numbers from real games, for the owner's `/admin`. A seat that left has no result, as a person's.
   */
  aiResults(): ProfileResultRow[] {
    return this.db
      .prepare(
        `SELECT gp.ai_profile AS ai_profile, gp.game_type AS game_type, gp.role AS role,
                count(*) AS games, coalesce(sum(gp.won), 0) AS wins
         FROM game_players gp JOIN games g ON g.id = gp.game_id AND g.status = 'finished'
         WHERE gp.ai_profile IS NOT NULL AND gp.won IS NOT NULL
         GROUP BY gp.ai_profile, gp.game_type, gp.role
         ORDER BY gp.ai_profile, games DESC, gp.role`,
      )
      .all() as ProfileResultRow[];
  }

  /** How many finished games of one kind the user has: for "you need 5 to be ranked". */
  count(userId: number, gameType: string): number {
    return (
      this.db
        .prepare(
          `SELECT count(*) AS n FROM game_players gp JOIN games g ON g.id = gp.game_id
           WHERE gp.user_id = ? AND gp.game_type = ? AND g.status = 'finished' AND gp.won IS NOT NULL`,
        )
        .get(userId, gameType) as {n: number}
    ).n;
  }
}
