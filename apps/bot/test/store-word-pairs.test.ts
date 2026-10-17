import {afterEach, describe, expect, it} from 'vitest';
import {openStore, type Store} from '../src/store/database.js';
import type {StaticPair} from '../src/store/word-pairs.js';

const stores: Store[] = [];
afterEach(() => {
  for (const s of stores.splice(0)) s.close();
});

/** A fresh in-memory store with two users, Amy (100) and Bob (200), and a table hosted by Amy. */
function store(): Store {
  const s = openStore(':memory:');
  stores.push(s);
  s.users.seen({telegramId: 100, firstName: 'Amy'}, 1);
  s.users.seen({telegramId: 200, firstName: 'Bob'}, 1);
  return s;
}

const pair = (a: string, b: string, category = 'drink', difficulty = 'easy'): StaticPair => ({
  a,
  b,
  key: [a, b].sort().join('|'),
  category,
  difficulty,
});

const MILK = pair('牛奶', '豆漿');
const TEA = pair('紅茶', '綠茶');
const DUMPLING = pair('水餃', '鍋貼', 'food', 'medium');

function table(s: Store, code: string) {
  return s.tables.create(
    {code, gameType: 'spy', mode: 'in_person', hostUserId: 100, settingsJson: '{}'},
    1000,
  );
}

/** A game at the table, its seats played by these users, dealt this pair. */
function game(s: Store, tableId: number, users: number[], pairId: number | null, now = 2000) {
  const g = s.games.create(
    {
      tableId,
      gameType: 'spy',
      rulesVersion: 1,
      seed: 'x',
      settingsJson: '{}',
      mode: 'in_person',
      playerCount: users.length,
      startStep: 1,
    },
    now,
  );
  s.games.addPlayers(
    g.id,
    'spy',
    users.map((userId, i) => ({seat: i + 1, userId, kind: 'human' as const})),
  );
  if (pairId !== null) s.wordPairs.dealt(pairId, g.id, now);
  return g;
}

describe('word pairs: the static list at boot', () => {
  it('adds every pair once, and a second sync changes nothing', () => {
    const s = store();
    expect(s.wordPairs.syncStatic([MILK, TEA, DUMPLING], 10)).toEqual({
      added: 3,
      moved: 0,
      removed: 0,
      restored: 0,
      adopted: 0,
    });
    expect(s.wordPairs.syncStatic([MILK, TEA, DUMPLING], 20)).toEqual({
      added: 0,
      moved: 0,
      removed: 0,
      restored: 0,
      adopted: 0,
    });
    expect(s.wordPairs.count()).toEqual({open: 3, retired: 0});
    expect(s.wordPairs.get(1)).toMatchObject({
      word_a: '牛奶',
      word_b: '豆漿',
      category: 'drink',
      difficulty: 'easy',
      source: 'static',
      times_used: 0,
      retired_at: null,
      created_at: 10,
    });
  });

  it('moves a pair to another category or difficulty, keeping its id; retires one gone from the list, and brings it back', () => {
    const s = store();
    s.wordPairs.syncStatic([MILK, TEA], 10);
    const harder = {...TEA, difficulty: 'hard'};
    expect(s.wordPairs.syncStatic([harder], 20)).toEqual({
      added: 0,
      moved: 1,
      removed: 1,
      restored: 0,
      adopted: 0,
    });
    expect(s.wordPairs.get(2)).toMatchObject({difficulty: 'hard', retired_at: null});
    expect(s.wordPairs.get(1)).toMatchObject({retired_at: 20, retired_reason: 'removed'});
    expect(s.wordPairs.syncStatic([MILK, harder], 30)).toEqual({
      added: 0,
      moved: 0,
      removed: 0,
      restored: 1,
      adopted: 0,
    });
    expect(s.wordPairs.get(1)).toMatchObject({retired_at: null, retired_reason: null});
  });

  it('never brings back a pair its ratings retired', () => {
    const s = store();
    s.wordPairs.syncStatic([MILK], 10);
    s.wordPairs.setRated(1, true, 15);
    expect(s.wordPairs.syncStatic([MILK], 20).restored).toBe(0);
    expect(s.wordPairs.get(1)).toMatchObject({retired_at: 15, retired_reason: 'rated'});
    expect(s.wordPairs.candidates()).toEqual([]);
  });
});

describe('word pairs: what a game may be dealt', () => {
  it('lists the pairs not retired, by category and difficulty when asked', () => {
    const s = store();
    s.wordPairs.syncStatic([MILK, TEA, DUMPLING], 10);
    expect(s.wordPairs.candidates().map((c) => c.id)).toEqual([1, 2, 3]);
    expect(s.wordPairs.candidates({category: 'food'})).toEqual([
      {id: 3, category: 'food', difficulty: 'medium', lastUsedAt: null},
    ]);
    expect(s.wordPairs.candidates({category: 'drink', difficulty: 'medium'})).toEqual([]);
  });

  it('links a game to its pair, counts the use, and finds a table’s and a player’s recent pairs', () => {
    const s = store();
    s.wordPairs.syncStatic([MILK, TEA, DUMPLING], 10);
    const a = table(s, '1111');
    const b = table(s, '2222');
    game(s, a.id, [100, 200], 1, 2000);
    game(s, a.id, [100, 200], 2, 3000);
    game(s, b.id, [200], 3, 4000);
    game(s, b.id, [200], null, 5000); // another game's: no pair
    expect(s.games.get(1)?.pair_id).toBe(1);
    expect(s.wordPairs.get(2)).toMatchObject({times_used: 1, last_used_at: 3000});
    expect(s.wordPairs.recentAtTable(a.id, 30)).toEqual([2, 1]);
    expect(s.wordPairs.recentAtTable(a.id, 1)).toEqual([2]);
    expect(s.wordPairs.recentForUsers([100], 50)).toEqual([2, 1]);
    expect(s.wordPairs.recentForUsers([200], 2)).toEqual([3, 2]);
    expect(s.wordPairs.candidates({category: 'drink'})).toEqual([
      {id: 1, category: 'drink', difficulty: 'easy', lastUsedAt: 2000},
      {id: 2, category: 'drink', difficulty: 'easy', lastUsedAt: 3000},
    ]);
  });
});

describe('word pairs: the LLM’s (6b)', () => {
  const meta = {
    category: 'drink',
    difficulty: 'easy',
    model: 'local-chat',
    promptVersion: 1,
  };
  const generated = (a: string, b: string) => ({a, b, key: [a, b].sort().join('|')});

  it('stores a batch with its model and prompt version, skipping a key already there', () => {
    const s = store();
    s.wordPairs.syncStatic([MILK], 10);
    const added = s.wordPairs.addGenerated(
      [generated('可樂', '汽水'), generated('豆漿', '牛奶'), generated('咖啡', '可可')],
      meta,
      20,
    );
    expect(added).toBe(2); // 牛奶／豆漿 is the list's
    expect(s.wordPairs.get(2)).toMatchObject({
      word_a: '可樂',
      word_b: '汽水',
      category: 'drink',
      difficulty: 'easy',
      source: 'llm',
      model: 'local-chat',
      prompt_version: 1,
      times_used: 0,
      created_at: 20,
    });
    expect(s.wordPairs.keys()).toEqual(new Set([MILK.key, '可樂|汽水', '可可|咖啡']));
  });

  it('counts each cell’s pairs nobody has been dealt, the pool’s stock', () => {
    const s = store();
    s.wordPairs.syncStatic([MILK, TEA, DUMPLING], 10);
    s.wordPairs.addGenerated([generated('可樂', '汽水')], meta, 20);
    const t = table(s, '1111');
    game(s, t.id, [100], 1); // 牛奶／豆漿 dealt
    s.wordPairs.setRated(2, true, 30); // 紅茶／綠茶 retired
    expect(s.wordPairs.unusedByCell()).toEqual(
      expect.arrayContaining([
        {category: 'drink', difficulty: 'easy', unused: 1}, // 可樂／汽水
        {category: 'food', difficulty: 'medium', unused: 1},
      ]),
    );
    expect(s.wordPairs.unusedByCell()).toHaveLength(2);
    expect(s.wordPairs.summary()).toEqual({
      static: {open: 2, unused: 1, retired: 1},
      llm: {open: 1, unused: 1, retired: 0},
      themed: {open: 0, unused: 0, retired: 0},
    });
  });

  it('lists a category’s words and a cell’s examples — the list’s first, then the best rated', () => {
    const s = store();
    s.wordPairs.syncStatic([MILK, DUMPLING], 10);
    s.wordPairs.addGenerated([generated('可樂', '汽水'), generated('咖啡', '可可')], meta, 20);
    expect(s.wordPairs.categoryWords('drink')).toEqual([
      '牛奶',
      '豆漿',
      '可樂',
      '汽水',
      '咖啡',
      '可可',
    ]);
    const t = table(s, '1111');
    const g = game(s, t.id, [100], 4);
    s.wordPairs.rate(g.id, 100, 4, 1, 30); // 咖啡／可可 (id 4: 水餃／鍋貼 is 2) 👍
    expect(s.wordPairs.examples('drink', 'easy', 2)).toEqual([
      {a: '牛奶', b: '豆漿'},
      {a: '咖啡', b: '可可'},
    ]);
  });

  it('keeps a custom theme’s pairs apart: never in the deck, the pool’s stock or a category’s words (v6)', () => {
    const s = store();
    s.wordPairs.syncStatic([MILK], 10);
    s.wordPairs.addGenerated(
      [generated('金閣寺', '銀閣寺'), generated('和服', '浴衣')],
      {...meta, category: 'theme', difficulty: 'medium', theme: '京都旅行'},
      20,
    );
    expect(s.wordPairs.get(2)).toMatchObject({theme: '京都旅行', category: 'theme', source: 'llm'});
    expect(s.wordPairs.candidates().map((c) => c.id)).toEqual([1]);
    expect(s.wordPairs.unusedByCell()).toEqual([
      {category: 'drink', difficulty: 'easy', unused: 1},
    ]);
    expect(s.wordPairs.categoryWords('theme')).toEqual([]);
    expect(s.wordPairs.examples('theme', 'medium', 6)).toEqual([]);
    expect(s.wordPairs.themeCandidates('京都旅行')).toEqual([
      {id: 2, lastUsedAt: null},
      {id: 3, lastUsedAt: null},
    ]);
    expect(s.wordPairs.themeCandidates('東京')).toEqual([]);
    expect(s.wordPairs.themeWords('京都旅行')).toEqual(['金閣寺', '銀閣寺', '和服', '浴衣']);
    expect(s.wordPairs.summary().themed).toEqual({open: 2, unused: 2, retired: 0});
    // Its key is still every pair's: the deck can't take it again.
    expect(s.wordPairs.keys().has('金閣寺|銀閣寺')).toBe(true);
  });

  it('adopts a generated pair the static list now has too, keeping its id and history', () => {
    const s = store();
    s.wordPairs.syncStatic([MILK], 10);
    s.wordPairs.addGenerated([generated('紅茶', '綠茶')], meta, 20);
    const t = table(s, '1111');
    game(s, t.id, [100], 2, 3000);
    expect(s.wordPairs.syncStatic([MILK, {...TEA, difficulty: 'medium'}], 40)).toEqual({
      added: 0,
      moved: 0,
      removed: 0,
      restored: 0,
      adopted: 1,
    });
    expect(s.wordPairs.get(2)).toMatchObject({
      source: 'static',
      model: null,
      prompt_version: null,
      difficulty: 'medium',
      times_used: 1,
      last_used_at: 3000,
    });
    // From then on it is the list's: dropped from the list, it is retired like any static pair.
    expect(s.wordPairs.syncStatic([MILK], 50).removed).toBe(1);
  });
});

describe('word pairs: 👍 / 👎', () => {
  it('keeps one rating per player and game, the last one, and sums the pair’s counts from all of them', () => {
    const s = store();
    s.wordPairs.syncStatic([MILK], 10);
    const t = table(s, '1111');
    const g1 = game(s, t.id, [100, 200], 1, 2000);
    const g2 = game(s, t.id, [100, 200], 1, 3000);
    expect(s.wordPairs.rate(g1.id, 100, 1, 1, 2100)).toEqual({up: 1, down: 0});
    expect(s.wordPairs.rate(g1.id, 200, 1, -1, 2100)).toEqual({up: 1, down: 1});
    expect(s.wordPairs.rate(g1.id, 100, 1, -1, 2200)).toEqual({up: 0, down: 2});
    expect(s.wordPairs.rate(g2.id, 100, 1, 1, 3100)).toEqual({up: 1, down: 2});
    expect(s.wordPairs.ratingOf(g1.id, 100)).toBe(-1);
    expect(s.wordPairs.ratingOf(g2.id, 200)).toBeNull();
    expect(s.wordPairs.rate(g1.id, 200, 1, null, 2300)).toEqual({up: 1, down: 1});
    expect(s.wordPairs.ratingOf(g1.id, 200)).toBeNull();
    expect(s.wordPairs.get(1)).toMatchObject({up_votes: 1, down_votes: 1});
  });

  it('retires a pair by its ratings and brings it back — but not one the list dropped', () => {
    const s = store();
    s.wordPairs.syncStatic([MILK, TEA], 10);
    s.wordPairs.setRated(1, true, 20);
    expect(s.wordPairs.count()).toEqual({open: 1, retired: 1});
    s.wordPairs.setRated(1, false, 30);
    expect(s.wordPairs.get(1)).toMatchObject({retired_at: null, retired_reason: null});
    s.wordPairs.syncStatic([MILK], 40); // 紅茶／綠茶 dropped from the list
    s.wordPairs.setRated(2, false, 50);
    expect(s.wordPairs.get(2)).toMatchObject({retired_at: 40, retired_reason: 'removed'});
  });
});
