import type {GameDef} from '@boardless/engine';
import {toyGame} from '@boardless/engine/toy';
import {CATEGORIES, normalize, spyGame, type RoleId, type SpyEvent} from '@boardless/game-spy';
import {CATEGORY_IDS, normalizeWord, STATIC_PAIRS, VARIANTS} from '@boardless/wordgen';
import {describe, expect, it} from 'vitest';
import {dealOf, playToEnd, say, SIX, speaker} from './helpers/spy.js';
import {PEOPLE, world, withoutSeat} from './helpers/world.js';

/**
 * 誰是臥底 through the whole core (P6a): the lobby, the content hook drawing a pair from the static list in SQLite, the
 * dispatch pipeline, the store and the outbox — what the bot runs, minus grammY. The game's own tests cover the rules;
 * these cover what the chats show, what the log says, and the word pair's way from `word_pairs` to the deal.
 */

const {ming, hua, amy, owner} = PEOPLE;
const games = [spyGame as GameDef, toyGame as GameDef];

/** Six people at a 誰是臥底 table (4821), started — in person unless `online`. */
async function started(opts: {online?: boolean} = {}) {
  const w = world({codes: ['4821'], games});
  await w.say(ming, '/new 誰是臥底');
  for (const p of SIX.slice(1)) await w.say(p, '/join 4821');
  if (opts.online) {
    await w.tap(ming, '設定');
    await w.tap(ming, '線上');
    await w.tap(ming, '返回');
  }
  await w.say(ming, '/go');
  const table = w.tableOf(ming)!;
  const gameId = w.runner.gameOf(table.id)!;
  // Online the seats are shuffled at the start: the test world reverses them.
  const bySeat = opts.online ? [...SIX].reverse() : SIX;
  return {w, table, gameId, deal: dealOf(w, gameId), bySeat};
}

const wordOf = (deal: Extract<SpyEvent, {type: 'Dealt'}>, role: RoleId) =>
  role === 'civilian' ? deal.words.civilian : role === 'spy' ? deal.words.spy : null;

describe('誰是臥底 through the core (P6a)', () => {
  it('reads its categories from the word list: the two agree, and every one has pairs', () => {
    expect([...CATEGORIES]).toEqual([...CATEGORY_IDS]);
    for (const c of CATEGORIES) expect(STATIC_PAIRS.some((p) => p.category === c)).toBe(true);
  });

  it('compares words as the word list does: the same variants folded (6b), so 陽臺 says 陽台', () => {
    for (const text of [...Object.keys(VARIANTS), '陽臺', ' 牛 奶！', 'ＡＢＣ', '「月臺」']) {
      expect(normalize(text)).toBe(normalizeWord(text));
    }
    expect(normalize('陽臺')).toBe(normalize('陽台'));
  });

  it('deals a pair from the static list: each chat its card alike, the word in 👁 only, the game linked to its pair', async () => {
    const {w, gameId, deal} = await started();
    const pairId = w.store.games.get(gameId)!.pair_id!;
    const pair = w.store.wordPairs.get(pairId)!;
    expect([deal.words.civilian, deal.words.spy].sort()).toEqual([pair.word_a, pair.word_b].sort());
    expect(pair.times_used).toBe(1);
    // The same card in each language, whoever holds which word.
    for (const lang of ['zh-hant', 'en']) {
      const cards = SIX.flatMap((p, i) =>
        p.lang === lang && !/輪到你|Your turn/.test(w.last(p))
          ? [
              withoutSeat(w.last(p)).replaceAll(
                `${i + 1} ${lang === 'en' ? 'you' : '你'}`,
                `${i + 1} ${p.name}`,
              ),
            ]
          : [],
      );
      expect(cards[0]).toBeDefined();
      expect(new Set(cards).size).toBe(1);
    }
    for (const [i, p] of SIX.entries()) {
      const peek = await w.tap(p, '👁');
      expect(peek).toMatchObject({alert: true});
      expect(peek.text).toContain(
        say(p, '你的詞：', 'Your word: ') + String(wordOf(deal, deal.roles[i]!)),
      );
      // No message says a word: only the popup.
      for (const text of w.texts(p)) {
        expect(text).not.toContain(deal.words.civilian);
        expect(text).not.toContain(deal.words.spy);
      }
    }
    // Nothing in the log says the words.
    const log = w.logs.join('\n');
    expect(log).not.toContain(deal.words.civilian);
    expect(log).not.toContain(deal.words.spy);
  });

  it('plays a six-player game in person to the end: spoken turns, the vote, the spy out, both words told', async () => {
    const {w, gameId, deal, bySeat} = await started();
    // In person, typing is no description: people talk out loud.
    await w.say(hua, '我的詞是一種飲料');
    expect(w.last(hua)).toMatch(/^🕵️ \d \S+ 描述中｜第 1 輪 1\/6\n/); // the card, still the last message
    for (let i = 0; i < 6; i++) {
      const who = speaker(w, gameId, bySeat)!;
      expect(w.last(who)).toMatch(
        who.lang === 'en'
          ? new RegExp(`^🗣️ Your turn｜Round 1, ${i + 1}/6\n`)
          : new RegExp(`^🗣️ 輪到你描述｜第 1 輪 ${i + 1}/6\n`),
      );
      expect(await w.tap(who, say(who, '✅ 說完了', '✅ Done'))).toEqual({
        text: say(who, '✅ 好的', '✅ OK'),
      });
    }
    const spy = deal.roles.indexOf('spy') + 1;
    for (const [i, p] of bySeat.entries()) {
      const target = i + 1 === spy ? (spy % 6) + 1 : spy;
      await w.tap(p, `${target} ${bySeat[target - 1]!.name}`);
      await w.tap(p, say(p, '✅ 確定', '✅ Confirm'));
    }
    expect(w.last(ming)).toMatch(/^🏆 平民贏了！｜第 1 輪\n/);
    expect(w.last(ming)).toContain(`\n臥底：${spy} `);
    expect(w.last(ming)).toContain(`（${deal.words.spy}）\n平民的詞：${deal.words.civilian}\n`);
    expect(w.store.games.get(gameId)).toMatchObject({status: 'finished'});
    // The question went with the game; the review is a page of the result.
    expect(w.transport.messages(hua.id).some((m) => /投票/.test(m.message.text))).toBe(false);
    await w.tap(hua, '復盤');
    expect(w.last(hua)).toMatch(/^📜 復盤｜誰是臥底 4821\n/);
    await w.say(ming, '/stats 誰是臥底');
    // Above the result, which stays the last message.
    const [stats, result] = w.texts(ming).slice(-2);
    expect(stats).toContain('誰是臥底');
    expect(stats).toContain('平民方 1 局 100%');
    expect(result).toMatch(/^🏆 平民贏了！/);
  });

  it('online: the speaker’s text is the description — on everyone’s card, refused when it says the word', async () => {
    const {w, gameId, deal, bySeat} = await started({online: true});
    const first = speaker(w, gameId, bySeat)!;
    const seat = bySeat.indexOf(first) + 1;
    const word = wordOf(deal, deal.roles[seat - 1]!)!;
    const other = bySeat.find((p) => p !== first && p.lang !== 'en')!;
    // Anyone else can't talk while the round goes on.
    await w.say(other, '我先說');
    expect(w.texts(other).at(-2)).toContain('💬 現在不能聊天。');
    // The word itself comes back, in the game's words (online: nobody looks over a shoulder).
    await w.say(first, `我很喜歡${word}`);
    expect(w.texts(first).at(-2)).toContain(say(first, '描述不能包含你的詞', 'says your word'));
    await w.say(first, '早上常常會遇到它');
    expect(w.last(other)).toContain(`${seat} ${first.name}：早上常常會遇到它`);
    // Stored with the game (Q26) — and never in the log.
    expect(w.store.games.events(gameId).some((e) => e.type === 'Described')).toBe(true);
    expect(w.logs.join('\n')).not.toContain('早上常常會遇到它');
    // The next speaker's card says to type it.
    const next = speaker(w, gameId, bySeat)!;
    expect(w.last(next)).toContain(
      say(next, '👉 打一句話描述你的詞', '👉 Type a line about your word'),
    );
  });

  it('a seat that leaves mid-game is out, and the game goes on', async () => {
    const {w, gameId, bySeat} = await started();
    const first = speaker(w, gameId, bySeat)!;
    const leaver = bySeat.find((p) => p !== first && p !== ming && p.lang !== 'en')!;
    await w.say(leaver, '/leave');
    await w.tap(leaver, '離開');
    expect(w.store.games.events(gameId).some((e) => e.type === 'SeatLeft')).toBe(true);
    expect(w.last(ming)).toContain(`🚪 離開：${bySeat.indexOf(leaver) + 1} ${leaver.name}`);
    expect(w.store.games.get(gameId)).toMatchObject({status: 'playing'});
  });

  it('is offered with its icon and name, and /rules explains it', async () => {
    const w = world({games});
    await w.say(ming, '/new');
    expect(w.buttonsOf(w.transport.last(ming.id)!).map((b) => b.label)).toContain('🕵️ 誰是臥底');
    await w.say(amy, '/rules spy');
    expect(w.last(amy)).toMatch(/^🕵️ Who's the Spy \(4–12 players\)/);
  });

  it('lets those who played rate the pair 👍 / 👎 on the result, in place, and retires one the table disliked', async () => {
    const {w, gameId, deal, bySeat} = await started();
    await playToEnd(w, gameId, deal, bySeat);
    const pairId = w.store.games.get(gameId)!.pair_id!;
    const card = () => w.transport.last(ming.id)!;
    const {id, message} = card();
    expect(await w.tap(ming, '👍 好題')).toEqual({text: '👍 謝謝評分'});
    expect(w.buttonsOf(card()).map((b) => b.label)).toContain('👍 好題 ✓');
    expect([card().id, card().message.text]).toEqual([id, message.text]);
    // The same again takes it back.
    expect(await w.tap(ming, '👍 好題')).toEqual({text: '已取消評分'});
    expect(w.store.wordPairs.get(pairId)).toMatchObject({up_votes: 0, down_votes: 0});
    // Three 👎 more than 👍: no game is dealt it again.
    for (const p of [ming, hua, owner]) await w.tap(p, '👎 不好題');
    expect(w.store.wordPairs.get(pairId)).toMatchObject({down_votes: 3, retired_reason: 'rated'});
    expect(w.logs).toContain(`[words] pair ${pairId} retired by its ratings (👍 0, 👎 3)`);
    // A rematch: the old card's buttons have expired, and the new deal is another pair.
    const step = w.tableOf(ming)!.step;
    const old = w.find(hua, '👎 不好題');
    await w.say(ming, '/go');
    expect(w.tableOf(ming)!.step).toBeGreaterThan(step);
    expect(w.app.press(w.caller(hua), old.data)).toEqual({text: '這個按鈕已過期'});
    expect(w.store.games.get(w.runner.gameOf(w.tableOf(ming)!.id)!)!.pair_id).not.toBe(pairId);
  });

  it('shows no rating to someone who didn’t play the game', async () => {
    const {w, gameId, deal, bySeat} = await started();
    await playToEnd(w, gameId, deal, bySeat);
    const late = {id: 777, name: '晚到', lang: 'zh-hant'};
    await w.say(late, '/join 4821');
    expect(w.texts(late).some((t) => t.includes('上一局的詞'))).toBe(false);
    const forged = w.find(ming, '👍 好題').data;
    expect(w.app.press(w.caller(late), forged)).toEqual({text: '這個按鈕已過期'});
  });
});
