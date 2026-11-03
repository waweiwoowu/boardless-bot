import {createRng, type GameDef} from '@boardless/engine';
import {toyGame, toyRules} from '@boardless/engine/toy';
import {afterEach, describe, expect, it} from 'vitest';
import {openStore, type Store} from '../src/store/database.js';
import {PLAYER_WINDOW, RETIRE_MARGIN, TABLE_WINDOW, WordPairs} from '../src/words/pairs.js';
import {PEOPLE, T0, world} from './helpers/world.js';

const {ming, hua, wang} = PEOPLE;

const stores: Store[] = [];
afterEach(() => {
  for (const s of stores.splice(0)) s.close();
});

/** Three pairs: two drinks (easy), one food (medium). */
const PAIRS = [
  {a: '牛奶', b: '豆漿', category: 'drink', difficulty: 'easy'},
  {a: '紅茶', b: '綠茶', category: 'drink', difficulty: 'easy'},
  {a: '水餃', b: '鍋貼', category: 'food', difficulty: 'medium'},
] as const;

/** A store with three users and the three pairs; a table per code, hosted by user 101. */
function setup() {
  const store = openStore(':memory:');
  stores.push(store);
  for (const id of [101, 102, 103]) store.users.seen({telegramId: id, firstName: `u${id}`}, 1);
  const words = new WordPairs({store, log: () => {}, pairs: PAIRS});
  words.sync(1);
  const table = (code: string) =>
    store.tables.create(
      {code, gameType: 'spy', mode: 'in_person', hostUserId: 101, settingsJson: '{}'},
      1,
    ).id;
  /** One start: the source asked, the game created and its pair recorded — what the runner does. */
  const deal = (tableId: number, users: number[], settings: object = {}, seed = 's', now = 10) => {
    const content = words.source({
      game: 'spy',
      tableId,
      users,
      settings,
      players: users.length,
      mode: 'in_person',
      rng: createRng(seed),
      now,
    });
    const game = store.games.create(
      {
        tableId,
        gameType: 'spy',
        rulesVersion: 1,
        seed,
        settingsJson: '{}',
        mode: 'in_person',
        playerCount: users.length,
        startStep: 1,
      },
      now,
    );
    store.games.addPlayers(
      game.id,
      'spy',
      users.map((userId, i) => ({seat: i + 1, userId, kind: 'human' as const})),
    );
    content.record?.(game.id);
    return {game: game.id, pair: content.value as {id: number; a: string; category: string}};
  };
  return {store, words, table, deal};
}

describe('dealing a word pair (07 §5.5)', () => {
  it('hands the deal its pair and records it on the game', () => {
    const {store, table, deal} = setup();
    const {game, pair} = deal(table('1111'), [101, 102]);
    expect(pair).toMatchObject({id: expect.any(Number), a: expect.any(String)});
    expect(store.games.get(game)?.pair_id).toBe(pair.id);
    expect(store.wordPairs.get(pair.id)).toMatchObject({times_used: 1, last_used_at: 10});
  });

  it('keeps to the table’s category and difficulty, and falls back when they have nothing', () => {
    const {table, deal} = setup();
    expect(deal(table('1111'), [101], {category: 'food', difficulty: 'any'}).pair.category).toBe(
      'food',
    );
    // Food has no easy pair: its category wins over the difficulty.
    expect(deal(table('2222'), [102], {category: 'food', difficulty: 'easy'}).pair.category).toBe(
      'food',
    );
    // A category the list doesn't have (another build's): any pair of the difficulty.
    expect(deal(table('3333'), [103], {category: 'space', difficulty: 'easy'}).pair.category).toBe(
      'drink',
    );
  });

  it('doesn’t deal a table a pair it played lately, nor a player one they saw at another table', () => {
    const {table, deal} = setup();
    const t = table('1111');
    const first = deal(t, [101, 102], {category: 'drink'}).pair.id;
    const second = deal(t, [101, 102], {category: 'drink'}).pair.id;
    expect(second).not.toBe(first);
    // At another table, 103 has seen nothing: a drink, fresh to them and to the table.
    const fresh = deal(table('2222'), [103], {category: 'drink'}).pair.id;
    expect([first, second]).toContain(fresh);
  });

  it('moves on when a setting’s pairs were all seen, instead of dealing them in turn (Q49)', () => {
    // The owner's checks of 2026-10-15: 蔬果 · 簡單 has two pairs, and nine rematches alternated them.
    const {table, deal} = setup();
    const t = table('1111');
    const easyDrinks = {category: 'drink', difficulty: 'easy'};
    const first = deal(t, [101], easyDrinks, 's', 10).pair;
    const second = deal(t, [101], easyDrinks, 's', 20).pair;
    expect([first.category, second.category]).toEqual(['drink', 'drink']);
    expect(second.id).not.toBe(first.id);
    // Both easy drinks played here: the food pair, which nobody has seen, before a drink comes back.
    expect(deal(t, [101], easyDrinks, 's', 30).pair.category).toBe('food');
    // Everything played: the setting's pair dealt longest ago.
    expect(deal(t, [101], easyDrinks, 's', 40).pair.id).toBe(first.id);
  });

  it('keeps away from a player’s recent pairs at a new table while it can', () => {
    // Whatever the draw: 101 saw one drink at 1111, so at 2222 they get the other.
    for (const seed of ['a', 'b', 'c', 'd', 'e']) {
      const {table, deal} = setup();
      const seen = deal(table('1111'), [101], {category: 'drink'}, seed).pair.id;
      expect(deal(table('2222'), [101], {category: 'drink'}, seed).pair.id).not.toBe(seen);
    }
  });

  it('looks back far enough, but not forever', () => {
    expect(TABLE_WINDOW).toBeGreaterThanOrEqual(20);
    expect(PLAYER_WINDOW).toBeGreaterThanOrEqual(TABLE_WINDOW);
  });
});

describe('👍 / 👎 (07 §5.5)', () => {
  it('retires a pair once its 👎 outnumber its 👍 by three, and brings it back if they change their minds', () => {
    const {store, words, table, deal} = setup();
    const {game, pair} = deal(table('1111'), [101, 102, 103]);
    expect(words.rate(game, 101, -1, 20)).toBe(-1);
    expect(words.rate(game, 102, -1, 20)).toBe(-1);
    expect(store.wordPairs.get(pair.id)?.retired_at).toBeNull();
    words.rate(game, 103, -1, 21);
    expect(RETIRE_MARGIN).toBe(3);
    expect(store.wordPairs.get(pair.id)).toMatchObject({retired_reason: 'rated', down_votes: 3});
    expect(store.wordPairs.candidates().map((c) => c.id)).not.toContain(pair.id);
    words.rate(game, 101, 1, 22);
    expect(store.wordPairs.get(pair.id)).toMatchObject({retired_at: null, up_votes: 1});
    expect(words.ratingOf(game, 101)).toBe(1);
    expect(words.pairOf(game)).toMatchObject({id: pair.id});
  });

  it('has nothing to rate on a game without a pair', () => {
    const {store, words, table} = setup();
    const g = store.games.create(
      {
        tableId: table('1111'),
        gameType: 'avalon',
        rulesVersion: 1,
        seed: 's',
        settingsJson: '{}',
        mode: 'in_person',
        playerCount: 5,
        startStep: 1,
      },
      1,
    );
    expect(words.rate(g.id, 101, 1, 2)).toBeUndefined();
    expect(words.pairOf(g.id)).toBeUndefined();
  });
});

describe('a game’s content, through the core (P6)', () => {
  /** The toy game, asking for a word pair: what its setup was handed is kept here. */
  function wordy(kind = 'wordPair') {
    const handed: unknown[] = [];
    const module: typeof toyRules = {
      ...toyRules,
      id: 'wordy',
      aliases: ['wordy'],
      content: kind,
      setup: (input) => {
        handed.push(input.content);
        return toyRules.setup(input);
      },
    };
    return {def: {...(toyGame as GameDef), module} as GameDef, handed};
  }

  it('draws the pair before the deal, from the static list synced at boot, and links the game to it', async () => {
    const {def, handed} = wordy();
    const w = world({games: [def], codes: ['4821']});
    expect(w.wordSync).toMatchObject({added: w.wordSync.pairs, removed: 0});
    expect(w.wordSync.pairs).toBeGreaterThanOrEqual(200);
    await w.say(ming, '/new wordy');
    for (const p of [hua, wang]) await w.say(p, '/join 4821');
    await w.say(ming, '/go');
    const gameId = w.runner.gameOf(w.tableOf(ming)!.id)!;
    expect(handed).toHaveLength(1);
    const pairId = w.store.games.get(gameId)!.pair_id!;
    expect(handed[0]).toMatchObject({id: pairId, a: w.store.wordPairs.get(pairId)!.word_a});
    // Nothing in the log says which pair it was.
    expect(w.logs.filter((l) => l.includes(String(w.store.wordPairs.get(pairId)!.word_a)))).toEqual(
      [],
    );
  });

  it('is the same pair for the same seed: a scripted run deals the same words', async () => {
    const pairs: unknown[] = [];
    for (let i = 0; i < 2; i++) {
      const {def, handed} = wordy();
      const w = world({games: [def], codes: ['4821']});
      await w.say(ming, '/new wordy');
      for (const p of [hua, wang]) await w.say(p, '/join 4821');
      await w.say(ming, '/go');
      pairs.push(handed[0]);
    }
    expect(pairs).toHaveLength(2);
    expect(pairs[0]).toEqual(pairs[1]);
  });

  it('refuses to start a game whose content has no source, before anything is written', async () => {
    const {def} = wordy('nothing');
    const w = world({games: [def], codes: ['4821']});
    await w.say(ming, '/new wordy');
    const table = w.tableOf(ming)!;
    expect(() => w.runner.start(table.id, T0)).toThrow(/needs nothing content/);
    expect(w.store.games.latestOfTable(table.id)).toBeUndefined();
    expect(w.store.tables.get(table.id)?.status).toBe('lobby');
  });
});
