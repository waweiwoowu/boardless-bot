import {
  pairKey,
  pickPair,
  pickWidening,
  STATIC_PAIRS,
  type Difficulty,
  type WordPair,
} from '@boardless/wordgen';
import type {Log} from './log.js';
import type {ContentPrepare, ContentRequest, ContentSource} from './runtime/content.js';
import type {Store} from './store/database.js';
import type {PairCandidate, Rating, SyncResult} from './store/word-pairs.js';
import type {Theme} from './word-pool.js';

/** A table doesn't play a pair again within its latest games (07 §5.5). */
export const TABLE_WINDOW = 30;
/** A player doesn't get a pair again within their latest games, at any table. */
export const PLAYER_WINDOW = 50;
/** A pair is retired once its 👎 outnumber its 👍 by this many (07 §5.5: net-negative pairs go). */
export const RETIRE_MARGIN = 3;

/** What 誰是臥底's deal gets (`SetupInput.content`): the pair, its id and its tags. */
export interface WordPairContent {
  id: number;
  a: string;
  b: string;
  category: string;
  difficulty: string;
  /** A custom theme's pair (6b): the theme as the host typed it (the deal's) or as compared (a past game's). */
  theme?: string;
  /** The custom theme the table asked for and got no pair of (6b): this pair is the list's instead. */
  missedTheme?: string;
}

/** A custom theme as compared (`word_pairs.theme`): NFKC, spaces folded, lower-cased — "Kyoto  Trip" is "kyoto trip". */
export function themeKey(name: string): string {
  return name.normalize('NFKC').replace(/\s+/g, ' ').trim().toLowerCase();
}

/** Who writes a custom theme's pairs: the word pool, with the local LLMs (6b). */
export interface ThemeWriter {
  writeTheme(theme: Theme, difficulty: Difficulty): Promise<number>;
}

/**
 * 誰是臥底's word pairs, as the bot keeps them (07 §5): wordgen's static list synced into `word_pairs` at boot, the
 * content source that deals a game its pair — of the table's category and difficulty, one neither the table nor its
 * players have seen lately (wordgen's `pickPair`), or of its custom theme (6b) — and the players' 👍/👎, which retire a
 * pair the table disliked. Never logs which pair a game got: the log is masked like a game's (S6).
 */
export class WordPairs {
  constructor(
    private readonly o: {
      store: Store;
      log: Log;
      pairs?: readonly WordPair[];
      /** After a deal (6b): the pool's kick — the dealt pair's cell has one pair fewer nobody has played. */
      onDealt?: () => void;
      /** Custom themes (6b): who writes their pairs; without it a theme is ignored (no LLM, no themes). */
      themes?: ThemeWriter;
    },
  ) {}

  /** The table's custom theme, when it has one and the bot can write for it. */
  private themeOf(settings: unknown): Theme | undefined {
    const name = (settings as {theme?: unknown} | undefined)?.theme;
    if (!this.o.themes || typeof name !== 'string' || name.trim() === '') return undefined;
    return {name, key: themeKey(name)};
  }

  /**
   * One of the theme's pairs the table hasn't played lately (fresh for its players too, if one is), or undefined — a
   * repeat would be noticed, so the source deals from the list instead (and the next start writes more first).
   */
  private themedPick(
    theme: Theme,
    request: Pick<ContentRequest, 'tableId' | 'users'>,
    draw?: ContentRequest['rng'],
  ) {
    const {store} = this.o;
    const picked = pickPair(
      store.wordPairs.themeCandidates(theme.key),
      {
        table: new Set(store.wordPairs.recentAtTable(request.tableId, TABLE_WINDOW)),
        players: new Set(store.wordPairs.recentForUsers(request.users, PLAYER_WINDOW)),
      },
      draw ?? {int: () => 0},
    );
    return picked && picked.by !== 'oldest' ? picked.pair : undefined;
  }

  /**
   * The custom theme a start is about to miss (6b): the table asked for one, and none of its pairs is left that the
   * table hasn't played lately — so the draw that follows deals from the list, and the table is told so. Undefined when
   * there is no theme, or the draw will find one of its pairs.
   */
  missedTheme(request: Pick<ContentRequest, 'tableId' | 'users' | 'settings'>): string | undefined {
    const theme = this.themeOf(request.settings);
    return theme && !this.themedPick(theme, request) ? theme.name : undefined;
  }

  /**
   * The `wordPair` preparation (6b, 07 §5.4): with a custom theme and none of its pairs left that the table hasn't
   * played lately, one batch written by the local LLMs before the start — the table waits for it outside any handler,
   * {@link THEME_WAIT_MS} at most — else nothing to wait for. Never rejects.
   */
  readonly prepare: ContentPrepare = (request) => {
    const theme = this.themeOf(request.settings);
    if (!theme || this.themedPick(theme, request)) return undefined;
    const difficulty = (request.settings as {difficulty?: unknown}).difficulty;
    return this.o.themes!.writeTheme(
      theme,
      difficulty === 'easy' || difficulty === 'hard' ? difficulty : 'medium',
    );
  };

  /** The static list into the database (at every boot): what changed, for the boot log. */
  sync(now: number): SyncResult & {pairs: number} {
    const pairs = this.o.pairs ?? STATIC_PAIRS;
    const result = this.o.store.wordPairs.syncStatic(
      pairs.map((p) => ({...p, key: pairKey(p.a, p.b)})),
      now,
    );
    return {...result, pairs: pairs.length};
  }

  /**
   * The `wordPair` content source (the runner's, at a 誰是臥底 start): a pair neither the table played in its last
   * {@link TABLE_WINDOW} games nor a seated player saw in their last {@link PLAYER_WINDOW}, from the table's category and
   * difficulty — or, when those have none left that way, from its category, its difficulty, any (wordgen's
   * `pickWidening`: a setting with two pairs moves on instead of dealing them in turn, Q49); with everything seen, one
   * the table hasn't played, then the setting's oldest. Never stuck. Recorded on the game in the start's transaction.
   */
  readonly source: ContentSource = (request) => {
    const {store} = this.o;
    // A custom theme (6b): one of its pairs the table hasn't played lately — else the list, as below.
    const theme = this.themeOf(request.settings);
    const themed = theme ? this.themedPick(theme, request, request.rng) : undefined;
    if (theme && themed) {
      const row = store.wordPairs.get(themed.id)!;
      return {
        value: {
          id: row.id,
          a: row.word_a,
          b: row.word_b,
          category: row.category,
          difficulty: row.difficulty,
          theme: theme.name,
        } satisfies WordPairContent,
        record: (gameId) => store.wordPairs.dealt(row.id, gameId, request.now),
      };
    }
    const settings = (request.settings ?? {}) as {category?: unknown; difficulty?: unknown};
    const category =
      typeof settings.category === 'string' && settings.category !== 'any'
        ? settings.category
        : undefined;
    const difficulty =
      typeof settings.difficulty === 'string' && settings.difficulty !== 'any'
        ? settings.difficulty
        : undefined;
    const lists: PairCandidate[][] = [{category, difficulty}, {category}, {difficulty}, {}].map(
      (filter) => store.wordPairs.candidates(filter),
    );
    const picked = pickWidening(
      lists,
      {
        table: new Set(store.wordPairs.recentAtTable(request.tableId, TABLE_WINDOW)),
        players: new Set(store.wordPairs.recentForUsers(request.users, PLAYER_WINDOW)),
      },
      request.rng,
    );
    if (!picked) throw new Error('no word pair to deal: word_pairs has none that is not retired');
    const row = store.wordPairs.get(picked.pair.id)!;
    const value: WordPairContent = {
      id: row.id,
      a: row.word_a,
      b: row.word_b,
      category: row.category,
      difficulty: row.difficulty,
      // A theme with none of its pairs to deal: the game says so on its board and in its review.
      ...(theme ? {missedTheme: theme.name} : {}),
    };
    return {
      value,
      record: (gameId) => {
        store.wordPairs.dealt(row.id, gameId, request.now);
        this.o.onDealt?.();
      },
    };
  };

  /** The pair a finished game was dealt, for its post-game card: its words and tags, or undefined. */
  pairOf(gameId: number): WordPairContent | undefined {
    const pairId = this.o.store.games.get(gameId)?.pair_id;
    const row = pairId == null ? undefined : this.o.store.wordPairs.get(pairId);
    return row
      ? {
          id: row.id,
          a: row.word_a,
          b: row.word_b,
          category: row.category,
          difficulty: row.difficulty,
          ...(row.theme !== null ? {theme: row.theme} : {}),
        }
      : undefined;
  }

  /** A player's rating of a game's pair (null: none). */
  ratingOf(gameId: number, userId: number): Rating | null {
    return this.o.store.wordPairs.ratingOf(gameId, userId);
  }

  /**
   * A player rates the pair of a game they played (👍 1, 👎 -1, null takes it back). Once its 👎 outnumber its 👍 by
   * {@link RETIRE_MARGIN} the pair is retired — no game is dealt it again — and it comes back if the ratings change
   * their mind. Undefined when the game has no pair.
   */
  rate(
    gameId: number,
    userId: number,
    rating: Rating | null,
    now: number,
  ): Rating | null | undefined {
    const {store, log} = this.o;
    const pairId = store.games.get(gameId)?.pair_id;
    if (pairId == null) return undefined;
    const {up, down} = store.wordPairs.rate(gameId, userId, pairId, rating, now);
    const disliked = down - up >= RETIRE_MARGIN;
    const row = store.wordPairs.get(pairId)!;
    if (disliked && row.retired_at === null) {
      store.wordPairs.setRated(pairId, true, now);
      log(`[words] pair ${pairId} retired by its ratings (👍 ${up}, 👎 ${down})`);
    } else if (!disliked && row.retired_reason === 'rated') {
      store.wordPairs.setRated(pairId, false, now);
      log(`[words] pair ${pairId} back in play (👍 ${up}, 👎 ${down})`);
    }
    return rating;
  }
}
