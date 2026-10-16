import {pairKey, pickWidening, STATIC_PAIRS, type WordPair} from '@boardless/wordgen';
import type {Log} from './log.js';
import type {ContentSource} from './runtime/content.js';
import type {Store} from './store/database.js';
import type {PairCandidate, Rating, SyncResult} from './store/word-pairs.js';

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
}

/**
 * 誰是臥底's word pairs, as the bot keeps them (07 §5): wordgen's static list synced into `word_pairs` at boot, the
 * content source that deals a game its pair — of the table's category and difficulty, one neither the table nor its
 * players have seen lately (wordgen's `pickPair`) — and the players' 👍/👎, which retire a pair the table disliked.
 * Never logs which pair a game got: the log is masked like a game's (S6).
 */
export class WordPairs {
  constructor(
    private readonly o: {
      store: Store;
      log: Log;
      pairs?: readonly WordPair[];
      /** After a deal (6b): the pool's kick — the dealt pair's cell has one pair fewer nobody has played. */
      onDealt?: () => void;
    },
  ) {}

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
