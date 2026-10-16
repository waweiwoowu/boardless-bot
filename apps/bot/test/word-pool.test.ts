import type {GameDef} from '@boardless/engine';
import {spyGame} from '@boardless/game-spy';
import {
  CATEGORY_PROMPTS,
  STATIC_PAIRS,
  type LlmCallOptions,
  type LlmRequest,
} from '@boardless/wordgen';
import {afterEach, describe, expect, it} from 'vitest';
import {ManualScheduler} from '../src/runtime/scheduler.js';
import {openStore, type Store} from '../src/store/database.js';
import {WordPairs} from '../src/word-pairs.js';
import {
  BACKOFF_MS,
  GAP_MS,
  KICK_DELAY_MS,
  STALE_MS,
  WordPool,
  type WordLlm,
} from '../src/word-pool.js';
import {PEOPLE, T0, world} from './helpers/world.js';

/**
 * 誰是臥底's word pool (6b, 07 §5.4) against a mock LLM: what it asks for and in which order (the smallest cells first,
 * Q49), what it stores, how it waits after a failure, a cancel at shutdown — and, through the core, a game that starts
 * with the LLMs down. The generator's own rules are wordgen's tests.
 */

const stores: Store[] = [];
afterEach(() => {
  for (const s of stores.splice(0)) s.close();
});

/** Fresh Han words that are in no list: 甲子一, 乙子一, … (stems × branches × numerals). */
function wordMaker() {
  const stems = '甲乙丙丁戊己庚辛壬癸';
  const branches = '子寅卯辰午未申酉戌亥';
  const numerals = '一二三四五六七八九十';
  let n = 0;
  return () => {
    const i = n++;
    return (
      stems[i % 10]! + branches[Math.floor(i / 10) % 10]! + numerals[Math.floor(i / 100) % 10]!
    );
  };
}

const DIFFICULTY = {簡單: 'easy', 普通: 'medium', 困難: 'hard'} as const;

/** The cell a batch request is for (`produce/easy`), read from its prompt. */
function cellOf(request: LlmRequest): string {
  const user = request.messages[1]!.content;
  const name = /^類別：(.+)$/m.exec(user)?.[1];
  const category = Object.entries(CATEGORY_PROMPTS).find(([, prompt]) => prompt === name)?.[0];
  const difficulty = DIFFICULTY[/難度：(簡單|普通|困難)/.exec(user)![1] as keyof typeof DIFFICULTY];
  return `${category}/${difficulty}`;
}

type Answer = string | Error | ((request: LlmRequest, opts?: LlmCallOptions) => Promise<string>);

/**
 * A mock of the local LLMs: a batch is answered by `batch` (default: as many fresh pairs as asked), a review by
 * approving every pair. Records the cells asked for, in order.
 */
function mockLlm(batch?: (request: LlmRequest, i: number) => Answer) {
  const word = wordMaker();
  const cells: string[] = [];
  const llm: WordLlm = {
    models: {primary: 'mock-a', fallback: 'mock-b'},
    primaryDown: () => false,
    complete: async (request, opts) => {
      if (request.response_format?.json_schema.name === 'pair_review') {
        const n = (request.messages[1]!.content.match(/^\d+\. /gm) ?? []).length;
        const good = Array.from({length: n}, (_, i) => i + 1);
        return {model: 'mock-a', choices: [{message: {content: JSON.stringify({good})}}]};
      }
      cells.push(cellOf(request));
      const count = Number(/請出 (\d+) 組/.exec(request.messages[1]!.content)![1]);
      const fresh = () =>
        JSON.stringify({pairs: Array.from({length: count}, () => ({a: word(), b: word()}))});
      const answer = batch ? batch(request, cells.length - 1) : fresh();
      if (answer instanceof Error) throw answer;
      const content = typeof answer === 'function' ? await answer(request, opts) : answer;
      return {
        model: 'mock-a',
        choices: [{message: {content: content === 'fresh' ? fresh() : content}}],
      };
    },
  };
  return {llm, cells};
}

/** A store with the static list synced, and a pool on it. */
function poolOn(llm: WordLlm, target = 5) {
  const store = openStore(':memory:');
  stores.push(store);
  const scheduler = new ManualScheduler(T0);
  const logs: string[] = [];
  const log = (line: string) => logs.push(line);
  new WordPairs({store, log}).sync(T0);
  const pool = new WordPool({store, llm, log, scheduler, target});
  return {store, scheduler, logs, pool};
}

/** Let the mock's promises and what follows them run. */
const flush = async () => {
  for (let i = 0; i < 5; i++) await new Promise((resolve) => setImmediate(resolve));
};

/** Kick the pool and run it — every gap between calls — until it stops or waits longer than `within`. */
async function drive(
  {pool, scheduler}: {pool: WordPool; scheduler: ManualScheduler},
  within = GAP_MS,
) {
  pool.kick();
  scheduler.advance(KICK_DELAY_MS);
  for (let i = 0; i < 200; i++) {
    await flush();
    const next = scheduler.nextAt();
    if (next === undefined || next - scheduler.now() > within) return;
    scheduler.advance(next - scheduler.now());
  }
  throw new Error('the pool is still running after 200 rounds');
}

/** The thirteen two-pair cells of the static list as shipped, in its order (category, then difficulty). */
const TWO_PAIR_CELLS = (() => {
  const counts = new Map<string, number>();
  for (const p of STATIC_PAIRS) {
    const key = `${p.category}/${p.difficulty}`;
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return [...counts].filter(([, n]) => n === 2).map(([key]) => key);
})();

describe('the word pool (07 §5.4)', () => {
  it('fills the smallest cells first, each past its mark, then stops', async () => {
    const {llm, cells} = mockLlm();
    const p = poolOn(llm, 5);
    await drive(p);
    // Target 5: below the mark (3) are the list's thirteen two-pair cells; each gets one batch of 8.
    expect(TWO_PAIR_CELLS).toHaveLength(13);
    expect(cells).toEqual(TWO_PAIR_CELLS);
    expect(p.store.wordPairs.summary().llm).toEqual({open: 13 * 8, unused: 13 * 8, retired: 0});
    expect(p.pool.status()).toMatchObject({
      due: 0,
      added: 104,
      filling: undefined,
      lastError: undefined,
    });
    // Stocked: another kick asks for nothing.
    await drive(p);
    expect(cells).toHaveLength(13);
  });

  it('stores what it wrote as the LLM’s — the model, the prompt version — and logs cells and counts, never a word', async () => {
    const {llm} = mockLlm();
    const p = poolOn(llm, 5);
    await drive(p);
    const row = p.store.wordPairs.get(STATIC_PAIRS.length + 1)!;
    expect(row).toMatchObject({
      source: 'llm',
      model: 'mock-a',
      prompt_version: 1,
      category: 'produce',
      difficulty: 'easy',
      times_used: 0,
    });
    expect(p.logs[0]).toBe('[words] pool: produce/easy +8 (had 2; asked 8, got 8) — mock-a, 0.0 s');
    const words = p.store.wordPairs
      .categoryWords('produce')
      .filter((w) => /[甲乙丙丁戊己庚辛壬癸]/.test(w));
    expect(words.length).toBeGreaterThan(0);
    for (const line of p.logs) for (const w of words) expect(line).not.toContain(w);
  });

  it('a game may be dealt them: a narrow setting has more than its static pairs', async () => {
    const {llm} = mockLlm();
    const p = poolOn(llm, 5);
    await drive(p);
    const candidates = p.store.wordPairs.candidates({category: 'produce', difficulty: 'easy'});
    expect(candidates).toHaveLength(10); // 2 static + 8 the LLM wrote
  });

  it('after a malformed answer it waits a minute, then five — a kick doesn’t hurry it — and goes on once it reads one', async () => {
    const {llm, cells} = mockLlm((_, i) => (i < 2 ? '我不會出題。' : 'fresh'));
    const p = poolOn(llm, 5);
    await drive(p);
    expect(cells).toEqual([TWO_PAIR_CELLS[0]]);
    expect(p.logs.at(-1)).toBe(
      '[words] pool: produce/easy failed (no pairs in the answer); trying again in 1 min',
    );
    expect(p.pool.status()).toMatchObject({
      pausedUntil: T0 + KICK_DELAY_MS + BACKOFF_MS[0]!,
      lastError: 'no pairs in the answer',
    });
    p.pool.kick();
    await flush();
    expect(cells).toHaveLength(1);
    p.scheduler.advance(BACKOFF_MS[0]!);
    await flush();
    expect(cells).toHaveLength(2);
    expect(p.logs.at(-1)).toContain('trying again in 5 min');
    p.scheduler.advance(BACKOFF_MS[1]!);
    await drive(p);
    expect(cells).toHaveLength(2 + 13);
    expect(p.pool.status()).toMatchObject({lastError: undefined, pausedUntil: 0, due: 0});
  });

  it('a server down or a timeout is a failure too (the fallback is FailoverLlm’s, before it)', async () => {
    const {llm} = mockLlm(
      () => new Error('fallback failed: timeout (primary: connect ECONNREFUSED)'),
    );
    const p = poolOn(llm, 5);
    await drive(p);
    expect(p.pool.status().lastError).toBe(
      'fallback failed: timeout (primary: connect ECONNREFUSED)',
    );
    expect(p.store.wordPairs.summary().llm.open).toBe(0);
  });

  it('a cell that gives nothing new waits six hours, and the pool moves on to the next', async () => {
    // The first cell's batches only repeat the list's own pairs; the rest are fresh.
    const {llm, cells} = mockLlm((request) =>
      cellOf(request) === 'produce/easy'
        ? JSON.stringify({
            pairs: [
              {a: '香蕉', b: '芭樂'},
              {a: '玉米', b: '毛豆'},
            ],
          })
        : 'fresh',
    );
    const p = poolOn(llm, 5);
    await drive(p);
    expect(cells.filter((c) => c === 'produce/easy')).toHaveLength(1);
    expect(cells).toHaveLength(13);
    expect(p.logs).toContain('[words] pool: produce/easy gave nothing new; it waits 6 h');
    expect(p.pool.status()).toMatchObject({due: 1, stale: 1});
    p.scheduler.advance(STALE_MS);
    await drive(p);
    expect(cells.filter((c) => c === 'produce/easy')).toHaveLength(2);
  });

  it('stop() cancels the call in flight: nothing is written after it, and no failure is told', async () => {
    let started = false;
    const {llm} = mockLlm(
      () => (_request, opts) =>
        new Promise<string>((_resolve, reject) => {
          started = true;
          opts?.signal?.addEventListener('abort', () =>
            reject(Object.assign(new Error('Request was aborted.'), {name: 'APIUserAbortError'})),
          );
        }),
    );
    const p = poolOn(llm, 5);
    p.pool.kick();
    p.scheduler.advance(KICK_DELAY_MS);
    await flush();
    expect(started).toBe(true);
    expect(p.pool.status().filling).toBe('produce/easy');
    p.pool.stop();
    await flush();
    expect(p.logs).toEqual([]);
    expect(p.store.wordPairs.summary().llm.open).toBe(0);
    p.pool.kick();
    expect(p.scheduler.pending()).toBe(0);
  });

  it('refills nothing with a target of 0', async () => {
    const {llm, cells} = mockLlm();
    const p = poolOn(llm, 0);
    p.pool.kick();
    expect(p.scheduler.pending()).toBe(0);
    await drive(p);
    expect(cells).toEqual([]);
    expect(p.pool.status()).toMatchObject({target: 0, due: 0});
  });
});

describe('the word pool through the core', () => {
  const games = [spyGame as GameDef];
  const {ming, hua, wang, amy} = PEOPLE;

  it('with the LLMs down, a game still starts from the stored pairs — and its deal kicks the pool', async () => {
    const {llm, cells} = mockLlm(() => new Error('connect ECONNREFUSED 192.168.1.10:8000'));
    const w = world({codes: ['4821'], games, wordLlm: llm});
    await w.say(ming, '/new 誰是臥底');
    for (const p of [hua, wang, amy]) await w.say(p, '/join 4821');
    await w.say(ming, '/go');
    const gameId = w.runner.gameOf(w.tableOf(ming)!.id)!;
    const pair = w.store.wordPairs.get(w.store.games.get(gameId)!.pair_id!)!;
    expect(pair.source).toBe('static');
    // The deal kicked the pool; its call fails, and the game plays on.
    w.scheduler.advance(KICK_DELAY_MS);
    await flush();
    expect(cells).toHaveLength(1);
    expect(
      w.logs.some((l) => l.includes('failed (connect ECONNREFUSED 192.168.1.10:8000)')),
    ).toBe(true);
    expect(w.runner.gameOf(w.tableOf(ming)!.id)).toBe(gameId);
    w.pool?.stop();
  });

  it('without an LLM there is no pool, and nothing ever calls one', async () => {
    const w = world({codes: ['4821'], games});
    expect(w.pool).toBeUndefined();
  });
});
