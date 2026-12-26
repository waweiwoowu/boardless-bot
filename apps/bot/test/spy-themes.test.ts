import type {GameDef} from '@boardless/engine';
import {spyGame, type SpyEvent} from '@boardless/game-spy';
import {describe, expect, it} from 'vitest';
import type {WordLlm} from '../src/words/pool.js';
import {THEME_WAIT_MS} from '../src/words/pool.js';
import {flush, hanging, mockLlm, type Answer} from './helpers/llm.js';
import {PEOPLE, world, type World} from './helpers/world.js';

/**
 * 誰是臥底's custom theme (6b, 07 §5.4: "用這次去京都的東西出題") through the core: the host types it in ⚙️ (only with the
 * local LLMs), ▶️ waits outside the handler for one batch — the table's cards say so — and deals one of its pairs; a
 * rematch deals another without waiting; with the LLMs down or too slow the game starts from the list and says so.
 */

const {ming, hua, wang, amy, ken} = PEOPLE;
const games = [spyGame as GameDef];

/** Four at a 誰是臥底 table (4821), in the lobby. */
async function table(llm?: WordLlm, intro = 0): Promise<World> {
  const w = world({codes: ['4821'], games, intro, ...(llm ? {wordLlm: llm} : {})});
  await w.say(ming, '/new 誰是臥底');
  for (const p of [hua, wang, amy]) await w.say(p, '/join 4821');
  return w;
}

/** ⚙️ → 題目 → 🎨: the question, on the host's card. */
async function askTheme(w: World) {
  await w.tap(ming, '設定');
  await w.tap(ming, '題目');
  await w.tap(ming, '自訂主題');
}

/** The host sets the theme from ⚙️: 🎨, then the text. */
async function setTheme(w: World, theme: string) {
  await askTheme(w);
  await w.say(ming, theme);
}

/** Let the theme's batch come back and the start that follows it go out. */
async function settleStart(w: World) {
  await flush();
  await w.settle();
}

const cardOf = (w: World) => w.transport.pinned(ming.id)[0];
const labels = (w: World) => w.buttonsOf(cardOf(w)!).map((b) => b.label);
const gameOf = (w: World) => w.runner.gameOf(w.tableOf(ming)!.id);
const pairOf = (w: World) => w.store.wordPairs.get(w.store.games.get(gameOf(w)!)!.pair_id!)!;
const dealOf = (w: World): Extract<SpyEvent, {type: 'Dealt'}> =>
  JSON.parse(w.store.games.events(gameOf(w)!)[0]!.payload_json);

describe('誰是臥底’s custom theme (6b)', () => {
  it('is typed by the host in ⚙️ — the card says it in the category’s place — and 🗑️ takes it back', async () => {
    const {llm} = mockLlm();
    const w = await table(llm);
    await w.tap(ming, '設定');
    expect(labels(w)).toContain('題目：隨機 ›');
    await w.tap(ming, '題目');
    expect(labels(w)).toEqual(['➖', '類別 隨機', '➕', '🎨 自訂主題：無', '⬅️ 返回']);
    await w.tap(ming, '自訂主題');
    expect(cardOf(w)!.message.text).toBe(
      '🎨 自訂主題：直接傳一則訊息給我（20 字以內）。\n現在：無\n例如：京都旅行、哈利波特、我們公司、夜市小吃——AI 會用它出題',
    );
    await w.say(ming, '  京都旅行 ');
    expect(w.last(ming)).toBe('✅ 🎨 自訂主題：京都旅行（牌桌卡片更新了）');
    // Back on ⚙️, the theme in the category's place; the others see it on the card.
    expect(cardOf(w)!.message.text).toContain('\n1 位臥底・主題「京都旅行」');
    expect(labels(w)).toContain('題目：京都旅行 ›');
    expect(w.texts(hua).at(-1)).toContain('\n1 位臥底・主題「京都旅行」\n');
    // The category's stepper is left out while a theme is set. 🗑️ on the theme's question takes it back.
    await w.tap(ming, '題目');
    expect(labels(w)).toEqual(['🎨 自訂主題：京都旅行', '⬅️ 返回']);
    await w.tap(ming, '自訂主題');
    await w.tap(ming, '不用了');
    expect(labels(w)).toContain('題目：隨機 ›');
    expect(w.texts(hua).at(-1)).toContain('\n1 位臥底\n');
  });

  it('refuses a theme too long — the wait stays — and a command ends the wait', async () => {
    const {llm} = mockLlm();
    const w = await table(llm);
    await askTheme(w);
    await w.say(ming, '一二三四五六七八九十一二三四五六七八九十一');
    expect(w.last(ming)).toBe('這個不行：請傳 1–20 個字的一行文字。');
    await w.say(ming, '京都');
    expect(w.last(ming)).toBe('✅ 🎨 自訂主題：京都（牌桌卡片更新了）');
    await w.tap(ming, '題目');
    await w.tap(ming, '自訂主題');
    await w.say(ming, '/help');
    await w.say(ming, '大阪');
    expect(w.texts(hua).at(-1)).toContain('\n1 位臥底・主題「京都」\n');
  });

  it('▶️ waits for one batch outside the handler, then deals one of its pairs; a rematch deals another at once', async () => {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => (release = resolve));
    const {llm, asks} = mockLlm((_, i) =>
      i === 0
        ? async () => {
            await gate;
            return 'fresh';
          }
        : 'fresh',
    );
    const w = await table(llm);
    await setTheme(w, '京都旅行');
    await w.say(ming, '/go');
    // The batch is being written: every card says so, and nothing is dealt yet.
    expect(gameOf(w)).toBeUndefined();
    expect(cardOf(w)!.message.text).toContain('🎲 AI 正在照主題出題，好了就開始（最多 30 秒）…');
    expect(w.texts(hua).at(-1)).toContain('🎲 AI 正在照主題出題');
    expect(w.logs).toContain('[table] 4821 start waits for its words');
    release();
    await settleStart(w);
    expect(asks).toEqual(['theme:京都旅行/medium']);
    expect(pairOf(w)).toMatchObject({theme: '京都旅行', category: 'theme', source: 'llm'});
    expect(dealOf(w).pair).toMatchObject({theme: '京都旅行', difficulty: 'medium'});
    expect(w.logs.some((l) => /^\[words\] theme: \+12 \(asked 12, got 12\)/.test(l))).toBe(true);
    // Neither the theme nor a word is in the log.
    for (const line of w.logs)
      expect(line).not.toMatch(/京都|[甲乙丙丁戊己庚辛壬癸][子寅卯辰午未申酉戌亥]/);
    // The host ends it; the rematch has the theme's pairs already: no wait, another one of them.
    const first = pairOf(w).id;
    await w.say(ming, '/end');
    await w.tap(ming, '確定結束');
    await w.say(ming, '/go');
    expect(gameOf(w)).toBeDefined();
    expect(pairOf(w)).toMatchObject({theme: '京都旅行'});
    expect(pairOf(w).id).not.toBe(first);
    expect(asks).toHaveLength(1);
  });

  it('a second ▶️ while the batch is written is told to wait', async () => {
    const {llm} = mockLlm(() => hanging());
    const w = await table(llm);
    await setTheme(w, '京都旅行');
    await w.tap(ming, '返回'); // from ⚙️ back to the card's ▶️
    expect(await w.tap(ming, '開始遊戲')).toEqual({});
    expect(await w.tap(ming, '開始遊戲')).toEqual({
      text: '🎲 正在出題，好了就會開始，請稍候',
      alert: true,
    });
    // The bot stops meanwhile (a deploy): the call is cancelled, and no game starts while the process exits.
    w.pool!.stop();
    await settleStart(w);
    expect(gameOf(w)).toBeUndefined();
  });

  it('with the LLMs down, the game starts from the list — and says so', async () => {
    const {llm} = mockLlm(() => new Error('connect ECONNREFUSED 192.168.1.10:8000'));
    const w = await table(llm, 20_000);
    await setTheme(w, '京都旅行');
    await w.say(ming, '/go');
    await settleStart(w);
    // The first page says it to everyone.
    expect(w.last(hua)).toMatch(
      /^🎲 開始了！[\s\S]*\n🎨 主題「京都旅行」這局沒出成題，改用一般題庫。$/,
    );
    expect(w.last(amy)).toContain('\n🎨 No words for the theme “京都旅行” this time');
    await w.tap(hua, '準備好了');
    expect(pairOf(w).theme).toBeNull();
    expect(dealOf(w).pair).not.toHaveProperty('theme');
    // The deal records the miss, so the game says it: in its record, any time, and in its review.
    expect(dealOf(w).pair).toMatchObject({missedTheme: '京都旅行'});
    await w.tap(hua, '紀錄');
    expect(w.last(hua)).toContain('🎨 主題「京都旅行」這局沒出成題，用的是一般題庫的詞');
    expect(w.logs).toContain(
      '[words] theme: failed (connect ECONNREFUSED 192.168.1.10:8000); the table deals from the list',
    );
  });

  it('asks again once when a batch keeps nothing — the 量子力學 case — within the same wait', async () => {
    // The first batch is all single characters (refused); the second is fresh.
    const {llm, asks} = mockLlm((_, i) =>
      i === 0
        ? JSON.stringify({
            pairs: [
              {a: '光', b: '電'},
              {a: '波', b: '粒'},
            ],
          })
        : 'fresh',
    );
    const w = await table(llm);
    await setTheme(w, '量子力學');
    await w.say(ming, '/go');
    await settleStart(w);
    expect(asks).toEqual(['theme:量子力學/medium', 'theme:量子力學/medium']);
    expect(pairOf(w)).toMatchObject({theme: '量子力學'});
    expect(
      w.logs.some((l) => /^\[words\] theme: \+0 \(asked 12, got 2; dropped 2 length\)/.test(l)),
    ).toBe(true);
    expect(w.logs.some((l) => /^\[words\] theme: \+12 \(asked 12, got 12; try 2\)/.test(l))).toBe(
      true,
    );
  });

  it('two batches with nothing usable: the list, said so', async () => {
    const {llm, asks} = mockLlm(() => JSON.stringify({pairs: [{a: '光', b: '電'}]}));
    const w = await table(llm);
    await setTheme(w, '量子力學');
    await w.say(ming, '/go');
    await settleStart(w);
    expect(asks).toHaveLength(2);
    expect(dealOf(w).pair).toMatchObject({missedTheme: '量子力學'});
    expect(w.logs).toContain('[words] theme: nothing usable; the table deals from the list');
  });

  it('no answer within 30 s: the game starts from the list', async () => {
    const {llm} = mockLlm(() => hanging());
    const w = await table(llm);
    await setTheme(w, '京都旅行');
    await w.say(ming, '/go');
    await flush();
    expect(gameOf(w)).toBeUndefined();
    w.scheduler.advance(THEME_WAIT_MS);
    await settleStart(w);
    expect(gameOf(w)).toBeDefined();
    expect(pairOf(w).theme).toBeNull();
    expect(w.logs).toContain('[words] theme: no answer within 30 s; the table deals from the list');
  });

  it('a table that changed while the batch was written doesn’t start; the next ▶️ deals at once from it', async () => {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => (release = resolve));
    const answer: Answer = async () => {
      await gate;
      return 'fresh';
    };
    const {llm, asks} = mockLlm(() => answer);
    const w = await table(llm);
    await setTheme(w, '京都旅行');
    await w.say(ming, '/go');
    await w.say(ken, '/join 4821'); // a fifth: the seats moved
    release();
    await settleStart(w);
    expect(gameOf(w)).toBeUndefined();
    expect(cardOf(w)!.message.text).not.toContain('🎲 AI 正在照主題出題');
    expect(w.store.wordPairs.summary().themed.open).toBe(12);
    await w.say(ming, '/go');
    expect(pairOf(w)).toMatchObject({theme: '京都旅行'});
    expect(asks).toHaveLength(1);
  });

  it('without the LLMs there is no 🎨, and a theme stored before does nothing', async () => {
    const w = await table();
    await w.tap(ming, '設定');
    await w.tap(ming, '題目');
    expect(labels(w)).toEqual(['➖', '類別 隨機', '➕', '⬅️ 返回']);
    // A theme set while the LLMs were configured: read as none.
    const t = w.tableOf(ming)!;
    w.store.tables.setSettings(
      t.id,
      JSON.stringify({...JSON.parse(t.settings_json), theme: '京都旅行'}),
      w.scheduler.now(),
    );
    await w.say(ming, '/table');
    expect(w.texts(hua).at(-1)).toContain('\n1 位臥底\n');
    await w.say(ming, '/go');
    expect(pairOf(w)).toMatchObject({source: 'static', theme: null});
    expect(w.texts(hua).join('\n')).not.toContain('這局沒出成題');
  });
});
