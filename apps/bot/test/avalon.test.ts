import {mkdirSync, mkdtempSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join, sep} from 'node:path';
import type {GameDef} from '@boardless/engine';
import {toyGame} from '@boardless/engine/toy';
import {avalonGame, type AvalonEvent, type RoleId} from '@boardless/game-avalon';
import {describe, expect, it} from 'vitest';
import {INTRO_MS} from '../src/runtime/runner.js';
import {tableCopy} from '../src/tables/copy.js';
import {decodeCallback} from '../src/transport/callback.js';
import {PEOPLE, world, type Person, type World} from './helpers/world.js';

/**
 * Avalon through the whole core (P2): the lobby, the dispatch pipeline, the store and the outbox, with the memory
 * transport — exactly what the bot runs, minus grammY. The engine's own tests cover the rules; these cover what the
 * players' chats show, what the database keeps, and the anti-peek kit.
 */

const {ming, hua, wang, amy, ken, owner} = PEOPLE;
const FIVE: Person[] = [ming, hua, wang, amy, ken];
const games = [avalonGame as GameDef, toyGame as GameDef];
/** The line under a reply to something typed during a game: how to line the chat up again. */
const HINT = tableCopy('zh').tableHint();

/** Five people at an Avalon table (4821), seat 1 leading first, started. */
async function started(opts: {settings?: string[]; artDir?: string} = {}) {
  const w = world({
    codes: ['4821'],
    games,
    ...(opts.artDir ? {config: {artDir: opts.artDir}} : {}),
  });
  await w.say(ming, '/new 阿瓦隆');
  for (const p of FIVE.slice(1)) await w.say(p, '/join 4821');
  await w.tap(ming, '設定');
  await w.tap(ming, '首任隊長'); // random → seat 1
  for (const rule of opts.settings ?? []) await w.setRule(ming, rule);
  await w.tap(ming, '返回');
  await w.say(ming, '/go');
  const table = w.tableOf(ming)!;
  const gameId = w.runner.gameOf(table.id)!;
  return {w, table, gameId, roles: dealtRoles(w, gameId)};
}

/** The dealt roles, read from the log (tests may look; no view shows them early). */
function dealtRoles(w: World, gameId: number): RoleId[] {
  const [first] = w.store.games.events(gameId);
  return (JSON.parse(first!.payload_json) as Extract<AvalonEvent, {type: 'Dealt'}>).roles;
}

const evil = (role: RoleId | undefined) =>
  role === 'assassin' ||
  role === 'morgana' ||
  role === 'mordred' ||
  role === 'oberon' ||
  role === 'minion';

/** "1 號 小明、3 號 小王": seats as the Chinese screens name them, in seat order. */
const seatsText = (...seats: number[]) =>
  [...seats]
    .sort((a, b) => a - b)
    .map((s) => `${s} 號 ${FIVE[s - 1]!.name}`)
    .join('、');

/** Everyone taps a vote: `true` approves. */
async function voteAll(w: World, votes: boolean[]) {
  for (const [i, approve] of votes.entries()) {
    const who = FIVE[i]!;
    await w.tap(
      who,
      approve ? (who.lang === 'en' ? 'Approve' : '贊成') : who.lang === 'en' ? 'Reject' : '反對',
    );
  }
}

describe('a table of Avalon', () => {
  it('describes the setup on the lobby card; ⚙️ is a page of two to a row, the roles one page down', async () => {
    const w = world({codes: ['4821'], games});
    await w.say(ming, '/new 阿瓦隆');
    // Fewer than five yet: the five-player setup, said so.
    expect(w.pinned(ming)[0]).toContain('\n5 人時：梅林、派西維爾、忠臣｜刺客、莫甘娜\n');
    expect(w.pinned(ming)[0]).not.toContain('任務人數');
    await w.tap(ming, '設定');
    const page = () => w.transport.pinned(ming.id)[0]!.message;
    const rows = () => page().buttons!.map((r) => r.map((b) => b.label));
    const labels = () => rows().flat();
    expect(page().text).toBe(
      [
        '⚙️ 阿瓦隆・1 人',
        '5 人時：梅林、派西維爾、忠臣｜刺客、莫甘娜',
        '任務人數 2・3・2・3・3',
      ].join('\n'),
    );
    expect(rows()).toEqual([
      ['線上', '面對面 ✓'],
      ['🎭 角色：標準 ›', '🌊 湖中女神：關'],
      ['改票：可以', '⏱️ 時限：關 ›'],
      ['首任隊長：隨機', '📜 規則細節 ›'],
      ['↩️ 恢復預設', '⬅️ 返回'],
    ]);
    await w.tap(ming, '🎭 角色');
    expect(rows()).toEqual([['角色：標準'], ['⬅️ 返回']]);
    await w.tap(ming, '角色：標準'); // → 基本版
    await w.tap(ming, '角色：基本版'); // → 自訂: its toggles, on the same page
    expect(page().text).toBe('🎭 角色・1 人\n5 人時：梅林、派西維爾、忠臣｜刺客、莫甘娜');
    expect(labels()).toEqual([
      '角色：自訂',
      '梅林與刺客：有',
      '派西維爾：有',
      '莫甘娜：有',
      '莫德雷德：無',
      '奧伯倫：無',
      '⬅️ 返回',
    ]);
    // Two to a row.
    expect(rows().map((r) => r.length)).toEqual([2, 2, 2, 1]);
    await w.tap(ming, '梅林與刺客'); // Percival without Merlin: explained, not fixed
    expect(w.pinned(ming)[0]).toContain('⚠️ 派西維爾需要梅林');
    expect(labels()).toContain('梅林與刺客：無'); // still on the roles' menu
    await w.tap(ming, '返回');
    expect(labels()).toContain('🎭 角色：自訂 ›');
    for (const p of FIVE.slice(1)) await w.say(p, '/join 4821');
    await w.say(ming, '/go');
    expect(w.last(ming)).toBe('還不能開始：派西維爾需要梅林');
    expect(w.tableOf(ming)?.status).toBe('lobby');
  });

  it('refuses the eyes-closed script online, where only the bot can tell', async () => {
    const w = world({codes: ['4821'], games});
    await w.say(ming, '/new 阿瓦隆');
    await w.tap(ming, '設定');
    await w.tap(ming, '線上');
    await w.setRule(ming, '規則細節 › 身分資訊');
    expect(w.pinned(ming)[0]).toContain('⚠️ 閉眼唸稿只適用面對面；線上請用「機器人說」');
  });

  it('deals: a role card the same for every role (the role in 👁 only), the board, one prompt', async () => {
    const {w, roles} = await started();
    for (const p of FIVE) {
      const messages = w.transport.messages(p.id);
      const at = messages.findIndex((m) => m.message.text.startsWith('🎭'));
      const [card, board] = messages.slice(at, at + 2);
      expect(card!.message).toMatchObject({protect: true, silent: true});
      // No spoiler (one tapped stays open on a phone): the secret is the 👁 popup's.
      expect(card!.message.spoilers ?? []).toEqual([]);
      expect(w.buttonsOf(card!).map((b) => b.label)).toEqual(
        p.lang === 'en' ? ['👁 Show my role', '🖼 Role picture'] : ['👁 看身分', '🖼 角色圖'],
      );
      expect(board!.pinned).toBe(true);
    }
    // No opening line: the board names the first leader.
    expect(w.pinned(hua)[0]).toContain('⏳ 隊長 1 號 小明 正在選 2 人…');
    expect(w.pinned(amy)[0]).toContain('⏳ The leader, #1 小明, is picking 2…');
    // Only the leader has something to do; their prompt is the one message that buzzes.
    const prompt = w.transport.last(ming.id)!;
    expect(prompt.message.text).toMatch(/^👑 你是第 1 輪隊長：請選 2 人出任務/);
    expect(prompt.message.silent).toBeUndefined();
    expect(w.transport.messages(hua.id)).toHaveLength(3);
    // 👁 says what the role knows, as a popup: Merlin sees the evil seats (05 §7; no Mordred at five).
    const merlin = FIVE[roles.indexOf('merlin')]!;
    const seen = roles.flatMap((r, i) => (evil(r) ? [i + 1] : []));
    const en = merlin.lang === 'en';
    const popup = await w.tap(merlin, en ? 'Show my role' : '看身分');
    expect(popup).toMatchObject({alert: true});
    expect(popup.text).toContain(
      en ? `evil: ${seen.map((s) => `#${s}`).join(', ')}` : `邪惡方：${seen.join('、')} 號`,
    );
  });

  it('picks a team by taps and by typing; a pick edits only the leader’s prompt and moves no step', async () => {
    const {w, table} = await started();
    const step = w.tableOf(ming)!.step;
    const calls = w.transport.calls.length;
    await w.tap(ming, '3 小王');
    expect(w.transport.calls.slice(calls).map((c) => [c.method, c.chatId])).toEqual([
      ['edit', ming.id],
    ]);
    expect(w.last(ming)).toContain('已選：3 號 小王（1/2）');
    expect(w.tableOf(ming)!.step).toBe(step);
    // ✅ is plain until the count is right (never grey: Telegram Web can't show it, Q20); its press says why.
    expect(w.buttonsOf(w.transport.last(ming.id)!).at(-1)).toEqual({
      label: '✅ 確認隊伍（1/2）',
      data: `t:4821:${step}:ok`,
    });
    expect(await w.tap(ming, '確認隊伍（1/2）')).toEqual({
      text: '需要 2 人，你選了 1 人',
      alert: true,
    });
    await w.say(ming, '1 9');
    expect(w.transport.last(ming.id)!.message).toEqual({
      text: `沒有 9 號：這桌是 1–5 號\n${HINT}`,
      silent: true,
    });
    await w.say(ming, '2 4');
    // The prompt (an earlier message, edited in place) shows the typed team; a quiet line says what to do.
    expect(w.texts(ming).find((t) => t.startsWith('👑 你是第 1 輪隊長'))).toContain(
      '已選：2 號 阿華、4 號 Amy（2/2）',
    );
    expect(w.last(ming)).toBe(`✅ 已選 2、4 號：按「✅ 確認隊伍」送出\n${HINT}`);
    await w.tap(ming, '確認隊伍');
    expect(w.tableOf(ming)!.step).toBe(step + 1);
    // Everyone gets the vote, the leader included; the team prompt is deleted (the vote shows the team).
    for (const p of FIVE) expect(w.last(p)).toMatch(/^🗳️ (第 1 輪|Round 1)/);
    expect(w.texts(ming).some((t) => t.startsWith('👑'))).toBe(false);
    expect(w.last(ming)).toContain('⚔️ 提名：2 號 阿華、4 號 Amy');
    // Only the leader can pick: someone else's typed numbers aren't for the game.
    await w.say(hua, '1 2');
    expect(w.last(hua)).toMatch(/^🗳️ 第 1 輪/); // the board and the vote again, at the bottom
    expect(w.store.games.events(w.runner.gameOf(table.id)!).map((e) => e.type)).toEqual([
      'Dealt',
      'TeamBuilding',
      'DraftChanged',
      'DraftChanged',
      'TeamProposed',
    ]);
  });

  it('answers a typed vote before what it opens: the last vote’s "✅ 已投票" comes above the quest prompt', async () => {
    const {w} = await started();
    await w.say(ming, '1 2');
    await w.tap(ming, '確認隊伍');
    for (const p of [ming, wang, amy, ken]) await w.tap(p, p.lang === 'en' ? 'Approve' : '贊成');
    // 阿華 is on the team and votes last, by typing: the vote is revealed and the quest opens.
    await w.say(hua, '贊成');
    // The reply, then the effects: the first vote section (new now; edited in place from then on) and the quest.
    const [reply, section, quest] = w.texts(hua).slice(-3);
    expect(reply).toBe(`✅ 已投票\n${HINT}`);
    expect(section).toMatch(/^📊 上次投票結果\n/);
    expect(quest).toMatch(/^⚔️ 第 1 輪任務/);
  });

  it('votes by button and by typing, changeable until the last; reveals seat by seat', async () => {
    const {w} = await started();
    await w.say(ming, '1 2');
    await w.tap(ming, '確認隊伍');
    await w.tap(ming, '贊成');
    await w.tap(ming, '反對'); // changed
    expect(w.last(ming)).toContain('你投了：❌ 反對（大家投完前都可以改）');
    await w.say(hua, '贊成');
    await w.say(wang, 'no');
    await w.say(amy, 'Approve'); // the English button's own word, typed
    expect(w.pinned(ken)[0]).toContain('🗳️ Voting: 4/5');
    await w.tap(ken, 'Reject');
    // The vote prompts are deleted; the vote section shows the result, silently.
    const vote = [
      '📊 上次投票結果',
      '第 1 輪・第 1 次提案：否決（2 贊成／3 反對）',
      '',
      '👑 隊長：1 號 小明',
      '⚔️ 提名：1 號 小明、2 號 阿華',
      '',
      '✅ 2 阿華　4 Amy',
      '❌ 1 小明　3 小王　5 Ken',
      '',
      '→ 本輪否決 1/5；下一任隊長：2 號 阿華',
    ].join('\n');
    expect(w.texts(wang).filter((t) => t.startsWith('📊'))).toEqual([vote]);
    expect(w.transport.last(wang.id)!.message).toEqual({
      text: vote,
      silent: true,
      buttons: [
        [{label: '📜 本局紀錄', data: expect.stringMatching(/^h:4821:\d+:rec$/) as unknown}],
      ],
    });
    expect(w.last(hua)).toMatch(/^👑 你是第 1 輪隊長/);
  });

  it('plays a quest: the same prompt for every member, a good Fail refused unlogged, the cards erased (D10)', async () => {
    const {w, gameId, roles} = await started();
    // A team of one good and one evil player.
    const good = roles.findIndex((r) => !evil(r)) + 1;
    const bad = roles.findIndex((r) => evil(r)) + 1;
    await w.say(ming, `${good} ${bad}`);
    await w.tap(ming, '確認隊伍');
    await voteAll(w, [true, true, true, true, true]);
    const [g, b] = [FIVE[good - 1]!, FIVE[bad - 1]!];
    const prompt = (p: Person) => w.transport.last(p.id)!.message;
    if (g.lang === b.lang) expect(prompt(g)).toEqual(prompt(b));
    const fail = g.lang === 'en' ? 'Fail' : '失敗';
    const logged = w.logs.length;
    expect(await w.tap(g, fail)).toMatchObject({alert: true});
    // Not logged at all: even without its seat, the line would follow the presser's own tap line (S6).
    expect(w.logs.slice(logged)).toEqual([]);
    await w.tap(g, g.lang === 'en' ? 'Success' : '成功');
    // Before the quest resolves, the card is in the log; the member's prompt doesn't say which.
    const before = w.store.games.events(gameId).filter((e) => e.type === 'QuestCardPlayed');
    expect(JSON.parse(before[0]!.payload_json)).toMatchObject({card: 'success'});
    // The member's prompt stays, without buttons, until the quest resolves.
    expect(w.transport.last(g.id)!.message.text).toMatch(
      /你已出牌，等其他隊員…（1\/2）|Your card is in/,
    );
    expect(w.transport.last(g.id)!.message.buttons).toBeUndefined();
    await w.tap(b, b.lang === 'en' ? 'Fail' : '失敗');
    const after = w.store.games.events(gameId).filter((e) => e.type === 'QuestCardPlayed');
    expect(after.map((e) => JSON.parse(e.payload_json) as unknown)).toEqual([
      {type: 'QuestCardPlayed', seat: good, card: null},
      {type: 'QuestCardPlayed', seat: bad, card: null},
    ]);
    // No card value in the snapshot either (a key named "success" is a quest's result).
    expect(w.store.games.get(gameId)!.snapshot_json).not.toMatch(/[:[,]"(success|fail)"[,\]}]/);
    // The board's quest log says it: the count of Fails, who led, who went — never who played which card.
    expect(w.pinned(wang)[0]).toContain(
      `\n\n❌ 第 1 輪任務：失敗（1 張失敗）\n　👑 隊長：1 號 小明\n　⚔️ 隊員：${seatsText(good, bad)}\n\n⏳ 隊長 2 號 阿華 正在選 3 人…`,
    );
    // The members' prompts are gone with the quest.
    expect(w.texts(g).some((t) => /你已出牌|Your card is in/.test(t))).toBe(false);
  });

  it('ends on the fifth rejected team: evil wins, the review and the record name every role', async () => {
    const {w, gameId, roles} = await started();
    let staleVote = '';
    for (let attempt = 1; attempt <= 5; attempt++) {
      const leader = FIVE[attempt - 1]!;
      await w.say(leader, '1 2');
      await w.tap(leader, leader.lang === 'en' ? 'Confirm' : '確認隊伍');
      staleVote = w.find(hua, '贊成').data;
      await voteAll(w, [false, false, false, false, false]);
    }
    expect(await w.pressData(hua, staleVote)).toEqual({text: '這個按鈕已過期'});
    expect(w.store.games.get(gameId)).toMatchObject({status: 'finished'});
    expect(JSON.parse(w.store.games.get(gameId)!.outcome_json!)).toMatchObject({
      reason: 'five_rejections',
      winners: roles.flatMap((r, i) => (evil(r) ? [i + 1] : [])),
    });
    expect(w.texts(wang)).toContain('😈 邪惡方獲勝！同一輪 5 次提案都被否決。');
    expect(w.texts(wang).some((t) => t.startsWith('📜 復盤｜阿瓦隆 4821'))).toBe(true);
    // Every seat's role and result is stored (role and team only now, at the end: 08 §2).
    expect(w.store.games.players(gameId).map((p) => [p.role, p.won])).toEqual(
      roles.map((r) => [r, evil(r) ? 1 : 0]),
    );
    // The final board keeps every role; the post-game card offers 📜, which sends the record with the roles.
    expect(w.pinned(wang)[0]).toMatch(/😈 邪惡方獲勝！同一輪 5 次提案都被否決。$/);
    await w.tap(wang, '本局紀錄');
    expect(w.last(wang)).toMatch(/^📜 投票紀錄｜阿瓦隆 4821\n\n正義方：/);
    expect(w.last(wang)).toContain(' 1-5 👑5');
    expect(w.last(wang)).not.toContain('/table'); // after the game: no sections to line up
    // The sections stay as the game left them, retired: a rematch starts its own.
    const tableId = w.tableOf(ming)!.id;
    expect(w.store.ui.live(wang.id, tableId, 'section', 'vote')).toBeUndefined();
    expect(
      w.texts(wang).filter((t) => t.startsWith('📊 上次投票結果\n第 1 輪・第 5 次提案：否決')),
    ).toHaveLength(1);
    // 🔁: the same seats and settings play again, with a fresh deal and a fresh record.
    await w.tap(ming, '再來一局');
    const table = w.tableOf(ming)!;
    expect(table.status).toBe('playing');
    expect(w.runner.gameOf(table.id)).toBe(gameId + 1);
    expect(w.texts(hua).filter((t) => t.startsWith('🎭'))).toHaveLength(2);
  });
});

describe('the vote section and the board’s quest log, edited in place', () => {
  it('keep the chat from growing: one message each, edited round after round; finished prompts deleted', async () => {
    const {w} = await started();
    const tableId = w.tableOf(ming)!.id;
    const section = (key: string) => w.store.ui.live(ming.id, tableId, 'section', key);
    const board = w.store.ui.live(ming.id, tableId, 'board')!.message_id;
    // Round 1: 小明 leads 1 2; everyone approves; both play Success.
    await w.say(ming, '1 2');
    await w.tap(ming, '確認隊伍');
    await voteAll(w, [true, true, true, true, true]);
    await w.tap(ming, '成功');
    await w.tap(hua, '成功');
    const vote = section('vote')!.message_id;
    // One section, the last vote; the quest goes on the board (since P3's live checks), which stays where it is.
    expect(section('quest')).toBeUndefined();
    expect(w.transport.get(ming.id, board)!.message.text).toContain('\n\n✅ 第 1 輪任務：成功');
    const size = w.transport.messages(ming.id).length;
    expect(w.transport.get(ming.id, vote)!.message.silent).toBe(true);
    // Nothing left of the round's prompts in the leader's chat (小明 led and played): the sections say it all.
    expect(w.texts(ming).some((t) => /^👑 第|你已出牌|^🗳️ 第 1 輪・第 1 次提案\n/.test(t))).toBe(
      false,
    );
    // Round 2: 阿華 leads 1 2 3; approved; all three succeed.
    await w.say(hua, '1 2 3');
    await w.tap(hua, '確認隊伍');
    await voteAll(w, [true, true, true, true, true]);
    for (const p of [ming, hua, wang]) await w.tap(p, '成功');
    expect(section('vote')!.message_id).toBe(vote);
    // Titled as the last result, and edited again when the quest resolved: how it went.
    expect(w.transport.get(ming.id, vote)!.message.text).toMatch(
      /^📊 上次投票結果\n第 2 輪・第 1 次提案：通過[\s\S]*\n→ 1、2、3 號出任務：✅ 成功（0 張失敗）$/,
    );
    expect(w.transport.get(ming.id, board)!.message.text).toMatch(
      /\n\n✅ 第 1 輪任務：成功（0 張失敗）\n[\s\S]*\n✅ 第 2 輪任務：成功（0 張失敗）\n　👑 隊長：2 號 阿華\n/,
    );
    expect(w.transport.messages(ming.id)).toHaveLength(size);
    // /table brings the board and the section back to the bottom; the old copies are deleted.
    await w.say(ming, '/table');
    const texts = w.texts(ming);
    expect(texts.at(-2)).toMatch(/^🏰 阿瓦隆｜桌號 4821\n[\s\S]*\n✅ 第 2 輪任務：成功/);
    expect(texts.at(-1)).toMatch(/^📊 上次投票結果\n第 2 輪・第 1 次提案：通過/);
    expect(texts.filter((t) => t.startsWith('📊 上次投票結果\n第 2 輪'))).toHaveLength(1);
    // /lang redraws them in the new language, in place.
    const moved = section('vote')!.message_id;
    await w.say(ming, '/lang en');
    expect(w.transport.get(ming.id, moved)!.message.text).toMatch(
      /^📊 The last vote\nRound 2 · proposal 1: approved \(5–0\)/,
    );
  });
});

describe('/role, and /history gone', () => {
  it('/role sends the role card again (the old one deleted)', async () => {
    const {w} = await started();
    const card = w.transport.messages(hua.id)[1]!;
    await w.say(hua, '/role');
    expect(w.transport.get(hua.id, card.id)?.deleted).toBe(true);
    // Every role in this game is on the card; sent again, it also says how to line the chat up.
    expect(card.message.text).toContain('\n本局角色：梅林、派西維爾、忠臣｜刺客、莫甘娜\n');
    expect(w.transport.last(hua.id)!.message).toMatchObject({
      protect: true,
      text: `${card.message.text}\n${HINT}`,
    });
  });

  it('answers /history like any unknown command (P7, Q28): 📜 shows the record instead', async () => {
    const {w} = await started();
    const logged = w.logs.length;
    await w.say(hua, '/history');
    expect(w.last(hua)).toBe('我不認識這個指令。輸入 /help 看看能做什麼。');
    // At a playing table it is no longer one of the bot's own commands: masked like a game's.
    expect(w.logs.slice(logged).some((l) => l.includes('/history'))).toBe(false);
    const w2 = world({codes: ['4821'], games});
    await w2.say(ming, '/new 阿瓦隆');
    await w2.say(ming, '/history');
    expect(w2.last(ming)).toBe('我不認識這個指令。輸入 /help 看看能做什麼。');
  });

  it('/rules at an Avalon table adds the table’s settings and the roles at its count', async () => {
    const w = world({codes: ['4821'], games});
    await w.say(ming, '/new 阿瓦隆');
    for (const p of FIVE.slice(1)) await w.say(p, '/join 4821');
    await w.say(hua, '/rules');
    expect(w.last(hua)).toMatch(/^🏰 阿瓦隆（5–10 人）\n/);
    expect(w.last(hua)).toContain(
      '\n\n這桌的設定 —— 設定：身分資訊 機器人說｜第五次否決 邪惡方勝｜首任隊長 隨機｜改票 可以｜湖中女神 關｜時限 關｜隊長撤回一次 可以\n' +
        '梅林、派西維爾、忠臣｜刺客、莫甘娜\n任務人數 2・3・2・3・3',
    );
  });

  it('says so with no game, at a table or not', async () => {
    const w = world({codes: ['4821'], games});
    await w.say(ming, '/role');
    expect(w.last(ming)).toMatch(/^你目前不在任何牌桌/);
    await w.say(ming, '/new 阿瓦隆');
    await w.say(ming, '/role');
    expect(w.last(ming)).toBe('現在沒有進行中的遊戲（/table 看牌桌）。');
  });

  it('shows a game ended early with every role, after the seats have moved up (15 §5)', async () => {
    const {w} = await started();
    await w.say(ming, '1 2');
    await w.tap(ming, '確認隊伍');
    await voteAll(w, [false, false, false, false, true]);
    await w.tap(ming, '結束本局');
    await w.tap(ming, '確定結束');
    await w.say(wang, '/leave'); // the seats renumber: Amy is 3 now
    await w.tap(amy, 'Game record'); // the post-game card's 📜
    // Nobody plays it on: its record shows every role (the game's `reveal`), numbered as that game was — the
    // two-account live check's "failed" self-save nobody could check. Still no result: it has no outcome.
    expect(w.last(amy)).toMatch(
      /^📜 Vote track \| Avalon 4821\n\nGood: .+\n😈 Evil: .+\n\nRound 1 \(2 players\)\n 1-1 👑1(😈)? → 1(😈)?,2(😈)?  rejected\n/,
    );
    expect(w.last(amy)).toContain('Rejections: round 1 ×1');
    const game = w.store.games.latestOfTable(w.tableOf(ming)!.id)!;
    expect(w.store.games.players(game.id).every((p) => p.won === null)).toBe(true);
  });
});

describe('a game ended mid-quest (P7, R26: D10 for an early end)', () => {
  async function midQuest() {
    const {w, gameId, roles} = await started();
    const good = roles.findIndex((r) => !evil(r)) + 1;
    const bad = roles.findIndex((r) => evil(r)) + 1;
    await w.say(ming, `${good} ${bad}`);
    await w.tap(ming, '確認隊伍');
    await voteAll(w, [true, true, true, true, true]);
    const g = FIVE[good - 1]!;
    await w.tap(g, g.lang === 'en' ? 'Success' : '成功');
    const cards = () =>
      w.store.games
        .events(gameId)
        .filter((e) => e.type === 'QuestCardPlayed')
        .map((e) => (JSON.parse(e.payload_json) as {card: unknown}).card);
    expect(cards()).toEqual(['success']);
    return {w, gameId, cards};
  }

  it('erases the cards already played in the commit that ends it, and its record still replays', async () => {
    const {w, gameId, cards} = await midQuest();
    w.runner.abort(gameId, 'host_ended', w.scheduler.now());
    await w.settle();
    expect(w.store.games.get(gameId)).toMatchObject({status: 'aborted'});
    expect(cards()).toEqual([null]);
    // The record of the ended game is rebuilt from the scrubbed log, every role out (15 §5).
    expect(w.runner.history(w.tableOf(ming)!.id, ming.id, 'zh')).toBeTruthy();
  });

  it('erases them at boot for a game ended before this build (the log as an older build left it)', async () => {
    const {w, gameId, cards} = await midQuest();
    // An older build: the game ended without the scrub.
    w.runner.stop();
    w.store.games.abort(gameId, 'host_ended', w.scheduler.now());
    expect(cards()).toEqual(['success']);
    const again = world({store: w.store, scheduler: w.scheduler, transport: w.transport, games});
    again.runner.recover(again.scheduler.now());
    expect(cards()).toEqual([null]);
    expect(again.logs).toContain('[game] erased what 1 game(s) ended early still held (D10)');
    // Once clean, a later boot rewrites nothing and says nothing.
    const third = world({store: w.store, scheduler: w.scheduler, transport: w.transport, games});
    third.runner.recover(third.scheduler.now());
    expect(third.logs.some((l) => l.includes('ended early still held'))).toBe(false);
  });
});

describe('a restart mid-quest (03 §6)', () => {
  it('resumes the quest, and still erases the cards when it resolves', async () => {
    const {w, gameId, roles} = await started();
    const good = roles.findIndex((r) => !evil(r)) + 1;
    const other = roles.findIndex((r, i) => !evil(r) && i + 1 !== good) + 1;
    await w.say(ming, `${good} ${other}`);
    await w.tap(ming, '確認隊伍');
    await voteAll(w, [true, true, true, true, true]);
    const first = FIVE[good - 1]!;
    await w.tap(first, first.lang === 'en' ? 'Success' : '成功');
    w.runner.stop();
    const again = world({store: w.store, scheduler: w.scheduler, transport: w.transport, games});
    expect(again.runner.recover(again.scheduler.now())).toEqual({resumed: 1, ended: 0});
    await again.settle();
    expect(again.pinned(wang)[0]).toMatch(/🔄 已恢復/);
    const second = FIVE[other - 1]!;
    await again.tap(second, second.lang === 'en' ? 'Success' : '成功');
    const cards = again.store.games.events(gameId).filter((e) => e.type === 'QuestCardPlayed');
    expect(cards.map((e) => (JSON.parse(e.payload_json) as {card: unknown}).card)).toEqual([
      null,
      null,
    ]);
    expect(again.pinned(wang)[0]).toContain(
      `\n\n✅ 第 1 輪任務：成功（0 張失敗）\n　👑 隊長：1 號 小明\n　⚔️ 隊員：${seatsText(good, other)}\n\n`,
    );
  });
});

describe('deadlines online, and the host’s 🔔 and ⏭️ (05 §4, 04 §9)', () => {
  /**
   * Five people at an online Avalon table: the timers on (the online default), seat 1 leading first. Online, the
   * seats are shuffled at the start — the test world reverses them: 1 Ken, 2 Amy, 3 小王, 4 阿華, 5 小明.
   */
  async function online() {
    const w = world({codes: ['4821'], games});
    await w.say(ming, '/new 阿瓦隆');
    for (const p of FIVE.slice(1)) await w.say(p, '/join 4821');
    await w.tap(ming, '設定');
    await w.tap(ming, '線上'); // the online defaults, timers on
    await w.tap(ming, '首任隊長'); // random → seat 1
    await w.tap(ming, '返回');
    // Online's timers are its default, so the card says only what the host changed.
    expect(w.pinned(ming)[0]).toContain('\n不同於預設：首任隊長 1 號\n');
    await w.say(ming, '/go');
    const table = w.tableOf(ming)!;
    return {w, table, gameId: w.runner.gameOf(table.id)!};
  }
  const tick = async (w: World, ms: number) => {
    w.scheduler.advance(ms);
    await w.settle();
  };

  it('times every prompt, reminds whoever is late halfway, and applies the defaults at the deadline', async () => {
    const {w} = await online();
    const team = w.transport.last(ken.id)!;
    expect(team.message.text).toMatch(/\n\n⏰ 2 min to answer \(closes at 12:02:00\)$/);
    // Halfway: the leader's prompt again at the bottom (a new message: it buzzes), the old one deleted.
    await tick(w, 60_000);
    expect(w.transport.get(ken.id, team.id)!.deleted).toBe(true);
    expect(w.transport.last(ken.id)!.message.text).toMatch(/^👑 You lead round 1/);
    expect(w.logs).toContain('[game] 4821 g1 reminded 1 (team)');
    // The deadline: the team is filled in for the leader and goes to the vote, which says so.
    await tick(w, 60_000);
    const vote = w.last(wang);
    expect(vote).toContain('⚔️ 提名：1 號 Ken、2 號 Amy');
    expect(vote).toContain('⏰ 隊長沒送出隊伍（時間到）：系統用他選的人，再從隊長起順時針補齊');
    expect(vote).toMatch(/⏰ 限時 1 分 30 秒（12:03:30 截止）$/);
    // Three vote, two don't: halfway only the two are reminded; at the deadline theirs are not approvals.
    await w.tap(ken, 'Approve');
    await w.tap(amy, 'Approve');
    await w.tap(wang, '贊成');
    await tick(w, 45_000);
    expect(w.logs).toContain('[game] 4821 g1 reminded 2 (vote)');
    await tick(w, 45_000);
    // Three of five approved: a majority. The vote section tells both defaults.
    expect(w.texts(ming)).toContainEqual(
      expect.stringContaining(
        '⏳ 沒投：4 阿華　5 小明\n\n' +
          '⏰ 隊長沒送出隊伍（時間到）：系統用他選的人，再從隊長起順時針補齊\n' +
          '⏰ 4、5 號沒投票（時間到）：算作不贊成\n\n→ 1、2 號出任務',
      ),
    );
    expect(w.logs.filter((l) => l.includes('DefaultsApplied'))).toHaveLength(2);
  });

  it('counts down a timed prompt’s last 10 seconds, silently, on every prompt with the line (Q30)', async () => {
    // The two-account live check: five deadlines passed unnoticed — the line said when, once.
    const {w} = await online();
    // The live prompt of a kind in a chat (the halfway reminder sends it again at 60 s, as a new message).
    const live = (world: World, p: typeof wang, key: string) => {
      const row = world.store.ui.live(p.id, world.tableOf(p)!.id, 'prompt', key)!;
      return world.transport.get(p.id, row.message_id)!;
    };
    const line = () => live(w, ken, 'team').message.text.split('\n').at(-1);
    await tick(w, 109_000);
    expect(line()).toBe('⏰ 2 min to answer (closes at 12:02:00)');
    const sent = w.transport.messages(ken.id).length;
    await tick(w, 1_000);
    expect(line()).toBe('⏳ 10 s left (closes at 12:02:00)');
    expect(w.transport.messages(ken.id)).toHaveLength(sent); // an edit, not a new message
    await tick(w, 5_000);
    expect(line()).toBe('⏳ 5 s left (closes at 12:02:00)');
    // A move doesn't put the old line back (the deadline is the same): the leader's pick edits the prompt.
    await w.say(ken, '1');
    expect(line()).toBe('⏳ 5 s left (closes at 12:02:00)');
    // Then every second (the owner's check, 2026-10-09: "from 5 to 1" skipped 4).
    for (const left of [4, 3, 2, 1]) {
      await tick(w, 1_000);
      expect(line()).toBe(`⏳ ${left} s left (closes at 12:02:00)`);
    }
    await tick(w, 1_000); // the deadline: the vote opens, for everyone
    const vote = w.transport.last(wang.id)!;
    expect(vote.message.text).toMatch(/⏰ 限時 1 分 30 秒（12:03:30 截止）$/);
    await w.tap(wang, '贊成'); // voted, still open (changeable until the last): it counts down too
    await tick(w, 83_000); // 12:03:23 — 7 s left: then a restart
    w.runner.stop();
    const again = world({store: w.store, scheduler: w.scheduler, transport: w.transport, games});
    again.runner.recover(again.scheduler.now());
    await again.settle();
    await tick(again, 2_000);
    for (const p of [wang, hua]) {
      expect(live(again, p, 'vote').message.text.split('\n').at(-1)).toBe(
        '⏳ 剩 5 秒（12:03:30 截止）',
      );
    }
  });

  it('steps each timer with ➖ / ➕, down to 不限時 — a stage that then has no deadline (Q29)', async () => {
    // The two-account live check: − / + and 不限時 per stage, and the Lady's row there even with her off.
    const w = world({codes: ['4821'], games});
    await w.say(ming, '/new 阿瓦隆');
    for (const p of FIVE.slice(1)) await w.say(p, '/join 4821');
    await w.tap(ming, '設定');
    await w.tap(ming, '線上'); // the timers on
    await w.tap(ming, '首任隊長'); // random → seat 1
    await w.tap(ming, '⏱️ 時限');
    const card = () => {
      const row = w.store.ui.live(ming.id, w.tableOf(ming)!.id, 'lobby')!;
      return w.transport.get(ming.id, row.message_id)!.message;
    };
    const rows = () => (card().buttons ?? []).map((r) => r.map((b) => b.label).join(' '));
    const press = (row: number, col: number) =>
      w.pressData(ming, (card().buttons![row]![col] as {data: string}).data);
    expect(rows()).toEqual([
      '⏱️ 時限：開',
      '➖ 選隊伍 2 分 ➕',
      '➖ 投票 1:30 ➕',
      '➖ 出任務 1 分 ➕',
      '➖ 湖中女神 1:30 ➕',
      '➖ 刺殺 3 分 ➕',
      '⬅️ 返回',
    ]);
    const vote = 2;
    await press(vote, 2);
    expect(rows()[vote]).toBe('➖ 投票 2 分 ➕');
    // ➖ stops at the lowest timed value: 不限時 is the middle button's (the owner's check, 2026-10-09).
    for (let i = 0; i < 7; i++) await press(vote, 0);
    expect(rows()[vote]).toBe('➖ 投票 15 秒 ➕');
    await press(vote, 1);
    expect(rows()[vote]).toBe('➖ 投票 不限 ➕');
    await press(vote, 0);
    expect(rows()[vote]).toBe('➖ 投票 不限 ➕');
    // 線上 pressed at an online table changes nothing, nor forgets the value set before.
    await w.tap(ming, '返回');
    await w.tap(ming, '線上');
    await w.tap(ming, '⏱️ 時限');
    await press(vote, 1); // pressed again: the value set before (Q32)
    expect(rows()[vote]).toBe('➖ 投票 15 秒 ➕');
    await press(vote, 2);
    await press(vote, 1);
    expect(rows()[vote]).toBe('➖ 投票 不限 ➕');
    await press(vote, 2); // ➕ leaves 不限時 for the lowest timed value
    expect(rows()[vote]).toBe('➖ 投票 15 秒 ➕');
    await press(vote, 1);
    // Everyone's card says the one that differs.
    expect(w.pinned(hua)[0]).toContain('\n不同於預設：首任隊長 1 號、投票 不限時\n');
    await w.say(ming, '/go');
    // Online the seats are reversed in the test world: 1 Ken leads.
    expect(w.last(ken)).toMatch(/\n\n⏰ 2 min to answer \(closes at 12:02:00\)$/);
    await w.say(ken, '1 2');
    await w.tap(ken, 'Confirm');
    expect(w.last(wang)).toMatch(/^🗳️/);
    expect(w.last(wang)).not.toContain('⏰');
    w.scheduler.advance(30 * 60_000);
    await w.settle();
    expect(w.logs.some((l) => l.includes('DefaultsApplied') || l.includes('reminded'))).toBe(false);
  });

  it("gives a timer the mode's default from 不限時 when the value before is forgotten (Q32)", async () => {
    const w = world({codes: ['4821'], games});
    await w.say(ming, '/new 阿瓦隆');
    for (const p of FIVE.slice(1)) await w.say(p, '/join 4821');
    await w.tap(ming, '設定');
    await w.tap(ming, '線上'); // the timers on, the vote's 1 分 30 秒
    await w.tap(ming, '⏱️ 時限');
    const card = (at: typeof w) => {
      const row = at.store.ui.live(ming.id, at.tableOf(ming)!.id, 'lobby')!;
      return at.transport.get(ming.id, row.message_id)!.message;
    };
    const vote = (at: typeof w) => card(at).buttons![2]!; // under 時限：開 and 選隊伍
    await w.pressData(ming, (vote(w)[2] as {data: string}).data); // 2 分
    await w.pressData(ming, (vote(w)[1] as {data: string}).data); // 不限時, 2 分 kept in memory
    expect(
      vote(w)
        .map((b) => b.label)
        .join(' '),
    ).toBe('➖ 投票 不限 ➕');
    // A restart forgets it: the middle button gives the mode's default instead.
    const again = world({store: w.store, scheduler: w.scheduler, transport: w.transport, games});
    await again.pressData(ming, (vote(again)[1] as {data: string}).data);
    expect(
      vote(again)
        .map((b) => b.label)
        .join(' '),
    ).toBe('➖ 投票 1:30 ➕');
  });

  it('relays "ok" typed during an online vote as table talk, not a vote (Q23; 14 F8, C9)', async () => {
    const {w, gameId} = await online();
    await w.tap(ken, '1 Ken');
    await w.tap(ken, '2 Amy');
    await w.tap(ken, 'Confirm');
    // Everyone but 小明 votes; then 小明 answers a friend with "ok" — the last vote, had it been read as one.
    await w.tap(ken, 'Approve');
    await w.tap(amy, 'Reject');
    await w.tap(wang, '贊成');
    await w.tap(hua, '反對');
    const before = w.store.games.events(gameId).length;
    await w.say(ming, 'ok');
    expect(w.store.games.events(gameId)).toHaveLength(before);
    expect(w.last(wang)).toBe('💬 5 號 小明：ok');
    // The prompt says so: online the buttons vote.
    expect(w.texts(ming)).toContainEqual(
      expect.stringContaining('（請按按鈕投票：打的字會轉給同桌）'),
    );
    expect(w.texts(ming).join('\n')).not.toContain('也可以輸入「贊成」');
  });

  it('relays table talk, and opens the evil channel during the assassination (04 §8, 05 §8)', async () => {
    const {w, gameId} = await online();
    const bySeat = [ken, amy, wang, hua, ming];
    await w.say(hua, '我覺得 1 號怪怪的');
    // Each reader gets the line in their own language.
    expect(w.last(ken)).toBe('💬 #4 阿華: 我覺得 1 號怪怪的');
    expect(w.last(ming)).toBe('💬 4 號 阿華：我覺得 1 號怪怪的');
    // Three successful quests, every member playing Success.
    const teams = [
      [1, 2],
      [1, 2, 3],
      [1, 2],
    ];
    for (const [i, team] of teams.entries()) {
      const leader = bySeat[i]!;
      await w.say(leader, team.join(' '));
      await w.tap(leader, leader.lang === 'en' ? 'Confirm' : '確認隊伍');
      for (const p of bySeat) await w.tap(p, p.lang === 'en' ? 'Approve' : '贊成');
      for (const seat of team) {
        const p = bySeat[seat - 1]!;
        await w.tap(p, p.lang === 'en' ? 'Success' : '成功');
      }
    }
    expect(w.store.games.events(gameId).map((e) => e.type)).toContain('AssassinationStarted');
    const roles = dealtRoles(w, gameId);
    const evilSeats = roles.flatMap((r, i) => (evil(r) ? [i + 1] : []));
    const goodSeats = roles.flatMap((r, i) => (evil(r) ? [] : [i + 1]));
    const [first, second] = evilSeats.map((s) => bySeat[s - 1]!);
    const counts = () => bySeat.map((p) => w.transport.messages(p.id).length);
    // An evil player's words reach the evil team only.
    const before = counts();
    await w.say(first!, 'Merlin feels like the quiet one');
    const after = counts();
    for (const seat of goodSeats) expect(after[seat - 1]).toBe(before[seat - 1]);
    expect(w.last(second!)).toMatch(
      /^😈 (邪惡方|Evil) #?\d+( 號)? \S+[：:] ?Merlin feels like the quiet one$/,
    );
    // A good player still talks to everyone.
    w.scheduler.advance(1000);
    const good = bySeat[goodSeats[0]! - 1]!;
    await w.say(good, 'not me');
    expect(w.last(first!)).toMatch(/^💬 .+[：:] ?not me$/);
  });

  it('a deadline survives a restart: re-armed at boot from when the stage began', async () => {
    const {w, gameId} = await online();
    await tick(w, 90_000); // past halfway: no second reminder after the restart
    w.runner.stop();
    const again = world({store: w.store, scheduler: w.scheduler, transport: w.transport, games});
    expect(again.runner.recover(again.scheduler.now())).toEqual({resumed: 1, ended: 0});
    await again.settle();
    again.scheduler.advance(30_000);
    await again.settle();
    expect(again.logs.some((l) => l.includes('reminded'))).toBe(false);
    const types = again.store.games.events(gameId).map((e) => e.type);
    expect(types.slice(-2)).toEqual(['DefaultsApplied', 'TeamProposed']);
  });

  it('gives the host 🔔 (a cooled-down buzz for whoever is awaited) and ⏭️ (the defaults, after a question)', async () => {
    const {w} = await started();
    const host = () => w.buttonsOf(w.transport.pinned(ming.id)[0]!).map((b) => b.label);
    expect(host()).toEqual(['🔔 提醒', '⏭️ 略過', '🏁 結束本局']);
    expect(w.buttonsOf(w.transport.pinned(hua.id)[0]!)).toEqual([]);
    // 🔔: the leader (the host, seat 1) is the one awaited; a second press right after is refused.
    expect(await w.tap(ming, '提醒')).toEqual({text: '🔔 已提醒 1 位玩家'});
    expect(await w.tap(ming, '提醒')).toEqual({text: '剛提醒過了，等一下再按'});
    // ⏭️ asks first and says what happens; then the team is filled in.
    await w.tap(ming, '略過');
    expect(w.last(ming)).toBe(
      '⏭️ 略過：隊長 1 號 小明 還沒送出隊伍。系統會用他選的人，再從隊長起順時針補齊，然後大家投票。',
    );
    await w.tap(ming, '確定略過');
    expect(w.last(hua)).toContain('⏭️ 隊長沒送出隊伍（房主略過）');
    // A question about a phase that has moved on is stale.
    await w.tap(ming, '略過');
    const stale = w.find(ming, '確定略過').data;
    await voteAll(w, [true, true, true, true, true]);
    expect(await w.pressData(ming, stale)).toEqual({text: '這個按鈕已過期'});
    // Only the host has these powers.
    expect(await w.pressData(hua, w.find(ming, '提醒').data)).toEqual({
      text: '只有房主可以這樣做',
      alert: true,
    });
  });
});

describe('leaving, and a host who went quiet (04 §9)', () => {
  it('goes on without a seat that left: its defaults apply whenever only it is awaited', async () => {
    const {w, gameId} = await started();
    await w.say(ming, '1 2');
    await w.tap(ming, '確認隊伍');
    await w.say(hua, '/leave');
    await w.tap(hua, '確定離開');
    expect(w.last(wang)).toBe(
      '🚪 2 號 阿華 離開了本局。\n輪到他時，遊戲會自動替他套用預設，繼續進行。',
    );
    expect(w.last(ming)).toContain('\n房主也可以按看板上的 🏁 結束本局。');
    // The others vote; the vote closes without 阿華, whose vote is no approval.
    for (const p of [ming, wang, amy, ken]) {
      await w.tap(p, p.lang === 'en' ? 'Approve' : '贊成');
    }
    expect(w.texts(ming)).toContainEqual(
      expect.stringContaining('🚪 2 號沒投票（已離開）：算作不贊成'),
    );
    // On the quest, 阿華's card counts as Success once 小明 has played.
    await w.tap(ming, '成功');
    expect(w.texts(wang)).toContainEqual(
      expect.stringContaining('🚪 2 號沒出牌（已離開）：以成功計'),
    );
    // Round 2 is 阿華's to lead: the team is filled in at once, and goes to the vote.
    const events = w.store.games.events(gameId).map((e) => e.type);
    expect(events.slice(-2)).toEqual(['DefaultsApplied', 'TeamProposed']);
    expect(w.last(wang)).toContain('🚪 隊長沒送出隊伍（已離開）');
  });

  it('lets anyone seated take over a host who has been quiet for ten minutes', async () => {
    const w = world({codes: ['4821'], games});
    await w.say(ming, '/new 阿瓦隆');
    await w.say(hua, '/join 4821');
    await w.say(wang, '/join 4821');
    const labels = (who: Person) => w.buttonsOf(w.transport.pinned(who.id)[0]!).map((b) => b.label);
    expect(labels(hua)).not.toContain('👑 接手房主');
    w.scheduler.advance(10 * 60_000);
    await w.say(hua, '/table'); // the card again, drawn now: 小明 has been quiet for ten minutes
    expect(labels(hua)).toContain('👑 接手房主');
    const stale = w.find(hua, '接手房主').data;
    // 小明 says something: the button now answers that the host is back.
    await w.say(ming, '/table');
    expect(await w.pressData(hua, stale)).toEqual({
      text: '房主 10 分鐘內還有動作，不能接手',
      alert: true,
    });
    w.scheduler.advance(10 * 60_000);
    expect(await w.pressData(hua, stale)).toEqual({});
    expect(w.tableOf(hua)!.host_user_id).toBe(hua.id);
    expect(w.store.audit.recent(1)[0]).toMatchObject({
      action: 'host_claim',
      detail: `4821 ${hua.id}`,
    });
    expect(w.texts(hua)).toContain('👑 你現在是牌桌 4821 的房主。');
    expect(w.texts(wang)).toContain('👑 2 號 阿華 接手了房主：原房主超過 10 分鐘沒有動作。');
    expect(labels(hua)).toContain('▶️ 開始遊戲');
  });
});

/**
 * The owner does what each of their prompts asks until the game is over: leads with the first seats (typed), votes
 * ✅, plays Success, examines the first seat the Lady offers, names the first target as the Assassin.
 */
async function playThrough(w: World, gameId: number): Promise<void> {
  for (let i = 0; i < 300 && w.store.games.get(gameId)!.status === 'playing'; i++) {
    const prompt = [...w.transport.messages(owner.id)]
      .reverse()
      .find((m) => w.buttonsOf(m).some((b) => 'data' in b && !/^(h|pk):/.test(b.data)));
    if (!prompt) throw new Error('the owner has nothing to do, and the game is still on');
    const buttons = w.buttonsOf(prompt).filter((b) => 'data' in b) as Array<{
      label: string;
      data: string;
    }>;
    const ns = decodeCallback(buttons[0]!.data)!.ns;
    const press = async (b: {data: string}) => {
      w.app.press(w.caller(owner), b.data, prompt.id);
      await w.settle();
    };
    if (ns === 't') {
      const need = Number(/選 (\d+) 人/.exec(prompt.message.text)![1]);
      await w.say(owner, Array.from({length: need}, (_, k) => k + 1).join(' '));
      await w.tap(owner, '確認隊伍');
    } else if (ns === 'v' || ns === 'q') await press(buttons[0]!);
    else if (ns === 'ld') {
      await press(buttons[0]!);
      await w.tap(owner, '確定查驗');
    } else if (ns === 'a') {
      await press(buttons[0]!);
      await w.tap(owner, '確定刺殺');
    }
  }
}

describe('the Lady of the Lake at a table', () => {
  it('shows her holder alone what she saw, protected, and edits the role card in place', async () => {
    const w = world({codes: ['4821'], games});
    await w.say(owner, '/new 阿瓦隆');
    await w.say(owner, '/dev fake 6');
    await w.say(owner, '/dev as 7'); // seat 7: the first leader's right when seat 1 leads
    await w.tap(owner, '設定');
    await w.tap(owner, '首任隊長'); // random → seat 1
    await w.tap(owner, '湖中女神'); // off → on
    expect(w.pinned(owner)[0]).toContain('⚙️ 阿瓦隆・7 人\n');
    await w.tap(owner, '返回');
    expect(w.pinned(owner)[0]).toContain('\n不同於預設：首任隊長 1 號、湖中女神 開');
    await w.say(owner, '/go');
    const table = w.tableOf(owner)!;
    const gameId = w.runner.gameOf(table.id)!;
    // The board names her first holder (no opening line since 2026-10-03).
    expect(w.pinned(owner)[0]).toContain('🌊 湖中女神：7 號 Owner');
    const card = w.store.ui.live(owner.id, table.id, 'role')!;
    await playThrough(w, gameId);
    expect(w.store.games.get(gameId)!.status).toBe('finished');
    const events = w.store.games.events(gameId).map((e) => e.type);
    expect(events).toContain('LadyExamined');
    // To the owner alone, with the 👁 row: what she showed is in the popup, never in a message's text.
    const result = w.transport
      .messages(owner.id)
      .find((m) => m.message.text.includes('你用湖中女神查驗了'))!;
    expect(result.message).toMatchObject({protect: true, silent: true});
    expect(result.message.text).not.toMatch(/正義方|邪惡方/);
    expect(w.buttonsOf(result).map((b) => b.label)).toEqual(['👁 看身分']);
    // The role card no longer changes with it: it holds no secret.
    expect(w.transport.get(owner.id, card.message_id)!.edits).toBe(0);
    // Nobody's log line carries what she showed.
    expect(w.logs.some((l) => /LadyExamined/.test(l) && /good|evil/.test(l))).toBe(false);
  });
});

describe('ten seats with fake players (dev)', () => {
  it('the owner plays a whole game against nine fakes, whatever the deal', async () => {
    const w = world({codes: ['4821'], games});
    await w.say(owner, '/new 阿瓦隆');
    await w.say(owner, '/dev fake 9');
    await w.say(owner, '/go');
    const table = w.tableOf(owner)!;
    const gameId = w.runner.gameOf(table.id)!;
    // The owner does what each prompt asks, until the game is over.
    for (let i = 0; i < 200 && w.store.games.get(gameId)!.status === 'playing'; i++) {
      const prompt = [...w.transport.messages(owner.id)]
        .reverse()
        .find((m) => w.buttonsOf(m).some((b) => 'data' in b && !/^(h|pk):/.test(b.data)));
      if (!prompt) throw new Error('the owner has nothing to do, and the game is still on');
      const buttons = w.buttonsOf(prompt).filter((b) => 'data' in b) as Array<{
        label: string;
        data: string;
      }>;
      const ns = decodeCallback(buttons[0]!.data)!.ns;
      const press = async (b: {data: string}) => {
        w.app.press(w.caller(owner), b.data, prompt.id);
        await w.settle();
      };
      if (ns === 't') {
        // Lead: pick the first seats the quest needs (typed), then confirm.
        const need = Number(/選 (\d+) 人/.exec(prompt.message.text)![1]);
        await w.say(owner, Array.from({length: need}, (_, k) => k + 1).join(' '));
        await w.tap(owner, '確認隊伍');
      } else if (ns === 'v') await press(buttons[0]!);
      else if (ns === 'q')
        await press(buttons[0]!); // Success, which any role may play
      else if (ns === 'a') {
        await press(buttons[0]!);
        await w.tap(owner, '確定刺殺');
      }
    }
    const game = w.store.games.get(gameId)!;
    expect(game.status).toBe('finished');
    expect(w.store.games.players(gameId)).toHaveLength(10);
    expect(w.texts(owner).some((t) => t.startsWith('📜 復盤｜阿瓦隆 4821'))).toBe(true);
  });
});

describe('the intro: a new game opens with the role card alone (the owner’s live run, 2026-10-03)', () => {
  const tick = async (w: World, ms: number) => {
    w.scheduler.advance(ms);
    await w.settle();
  };
  /** Five people at 4821, seat 1 leading first, started with the real intro. */
  async function dealt(opts: {online?: boolean; settings?: string[]} = {}) {
    const w = world({codes: ['4821'], games, intro: INTRO_MS});
    await w.say(ming, '/new 阿瓦隆');
    for (const p of FIVE.slice(1)) await w.say(p, '/join 4821');
    await w.tap(ming, '設定');
    if (opts.online) await w.tap(ming, '線上');
    await w.tap(ming, '首任隊長'); // random → seat 1
    for (const rule of opts.settings ?? []) await w.setRule(ming, rule);
    await w.tap(ming, '返回');
    await w.say(ming, '/go');
    const table = w.tableOf(ming)!;
    return {w, table, gameId: w.runner.gameOf(table.id)!};
  }
  const onCard = (w: World, p: Person) => w.last(p).startsWith('🎭');

  it('holds each chat on its role card until ▶️ or 20 s, then draws what is there now', async () => {
    const {w} = await dealt();
    for (const p of FIVE) {
      expect(onCard(w, p)).toBe(true);
      expect(w.transport.pinned(p.id)).toEqual([]);
    }
    const card = w.transport.last(ming.id)!;
    expect(card.message.text).toMatch(
      /\n\n看好了就按「▶️ 看好了，繼續」；20 秒後看板也會自動出現。$/,
    );
    expect(w.buttonsOf(card).map((b) => b.label)).toEqual([
      '👁 看身分',
      '🖼 角色圖',
      '▶️ 看好了，繼續',
    ]);
    expect(w.last(amy)).toMatch(/the board shows up by itself in 20 s\.$/);
    // The leader goes on: the card loses ▶️ and its line (edited in place), the board is pinned, the prompt last.
    expect(await w.tap(ming, '看好了')).toEqual({});
    const tidied = w.transport.get(ming.id, card.id)!;
    expect(tidied.message.text).not.toContain('▶️');
    expect(tidied.message).toMatchObject({protect: true});
    expect(w.buttonsOf(tidied).map((b) => b.label)).toEqual(['👁 看身分', '🖼 角色圖']);
    expect(w.pinned(ming)[0]).toContain('⏳ 隊長 1 號 小明 正在選 2 人…');
    expect(w.last(ming)).toMatch(/^👑 你是第 1 輪隊長/);
    // The leader proposes while the others still read: their chats don't move.
    await w.say(ming, '1 2');
    await w.tap(ming, '確認隊伍');
    for (const p of FIVE.slice(1)) expect(onCard(w, p)).toBe(true);
    // ▶️ is answered by state: the phase (and the step) moved on, and it still works.
    await w.tap(hua, '看好了');
    expect(w.pinned(hua)[0]).toContain('🗳️ 投票中');
    expect(w.last(hua)).toMatch(/^🗳️ 第 1 輪・第 1 次提案/);
    // 20 s after the start: everyone else.
    const late = w.find(wang, '看好了').data;
    await tick(w, INTRO_MS);
    for (const p of [wang, amy, ken]) {
      expect(w.transport.pinned(p.id)).toHaveLength(1);
      expect(w.last(p)).toMatch(/^🗳️ /);
    }
    // A ▶️ pressed after that only tidies: nothing new arrives.
    const count = w.transport.messages(wang.id).length;
    expect(await w.pressData(wang, late)).toEqual({});
    expect(w.transport.messages(wang.id)).toHaveLength(count);
    expect(w.logs.filter((l) => l.includes('intro failed'))).toEqual([]);
  });

  it('starts the first deadline when the intro ends; 🔔 and /table end it for a chat', async () => {
    // Online: the timers are on, and the test world reverses the seats — Ken leads, the host Ming is seat 5.
    const {w} = await dealt({online: true});
    expect(await w.tap(ming, '提醒').catch(() => 'no button')).toBe('no button');
    await w.say(ming, '/table');
    expect(w.pinned(ming)[0]).toContain('⏳ 隊長 1 號 Ken 正在選 2 人…');
    expect(onCard(w, ken)).toBe(true);
    // 🔔 for a leader still on the card: the intro ends for them, and the prompt arrives (a new message: it buzzes).
    expect(await w.tap(ming, '提醒')).toEqual({text: '🔔 已提醒 1 位玩家'});
    // Two minutes from the intro's end (12:00:20), not from the start.
    expect(w.last(ken)).toMatch(/^👑 You lead round 1[\s\S]*\(closes at 12:02:20\)$/);
    expect(onCard(w, hua)).toBe(true);
  });

  it('a game ended during the intro: the cards lose ▶️, and only the reason comes', async () => {
    const {w} = await dealt();
    await w.say(ming, '/end');
    await w.tap(ming, '確定結束');
    const card = w.transport.messages(hua.id).find((m) => m.message.text.startsWith('🎭'))!;
    expect(card.message.text).not.toContain('▶️');
    expect(w.buttonsOf(card).map((b) => b.label)).toEqual(['👁 看身分', '🖼 角色圖']);
    expect(w.transport.pinned(hua.id)).toEqual([]);
    expect(w.texts(hua).some((t) => t.includes('正在選'))).toBe(false); // no board was ever sent
    expect(w.last(hua)).toContain('結束');
    await tick(w, INTRO_MS);
    expect(w.transport.pinned(hua.id)).toEqual([]);
  });

  it('gives the host the eyes-closed script when the board comes, not under the card', async () => {
    const {w} = await dealt({settings: ['規則細節 › 身分資訊']});
    expect(w.texts(ming).some((t) => t.startsWith('📖'))).toBe(false);
    await w.tap(ming, '看好了');
    const texts = w.texts(ming);
    const board = texts.findIndex((t) => t.includes('正在選'));
    const script = texts.findIndex((t) => t.startsWith('📖 閉眼腳本'));
    expect(board).toBeGreaterThan(-1);
    expect(script).toBeGreaterThan(board);
    expect(w.last(ming)).toMatch(/^👑 /);
    await w.tap(hua, '看好了');
    expect(w.texts(hua).some((t) => t.startsWith('📖'))).toBe(false);
  });

  it('a restart during the intro lines every chat up, and tidies the cards', async () => {
    const {w} = await dealt();
    w.runner.stop();
    const again = world({store: w.store, scheduler: w.scheduler, transport: w.transport, games});
    expect(again.runner.recover(again.scheduler.now())).toEqual({resumed: 1, ended: 0});
    await again.settle();
    for (const p of FIVE) {
      expect(again.transport.pinned(p.id)).toHaveLength(1);
      const card = again.transport.messages(p.id).find((m) => m.message.text.startsWith('🎭'))!;
      expect(card.message.text).not.toContain('▶️');
    }
    expect(again.last(ming)).toMatch(/^👑 /);
  });
});

describe('the outro: the result alone first, then the review (the friends’ game, 2026-10-04)', () => {
  const tick = async (w: World, ms: number) => {
    w.scheduler.advance(ms);
    await w.settle();
  };
  /** Five people at 4821; five teams rejected in a row: evil wins, with the real outro. */
  async function ended() {
    const w = world({codes: ['4821'], games, outro: true});
    await w.say(ming, '/new 阿瓦隆');
    for (const p of FIVE.slice(1)) await w.say(p, '/join 4821');
    await w.tap(ming, '設定');
    await w.tap(ming, '首任隊長'); // random → seat 1
    await w.tap(ming, '返回');
    await w.say(ming, '/go');
    for (let attempt = 1; attempt <= 5; attempt++) {
      const leader = FIVE[attempt - 1]!;
      await w.say(leader, '1 2');
      await w.tap(leader, leader.lang === 'en' ? 'Confirm' : '確認隊伍');
      await voteAll(w, [false, false, false, false, false]);
    }
    return w;
  }
  const END = '😈 邪惡方獲勝！同一輪 5 次提案都被否決。';

  it('shows the result with ▶️ 看復盤; the review and the post-game card follow on each press only', async () => {
    const w = await ended();
    for (const p of FIVE) {
      expect(w.last(p)).toMatch(
        p.lang === 'en'
          ? /^😈 Evil wins! .+\n\nPress "▶️ See the review" for everyone’s role and how it went\.$/
          : /^😈 邪惡方獲勝！同一輪 5 次提案都被否決。\n\n按「▶️ 看復盤」看每個人的身分和經過。$/,
      );
      expect(w.texts(p).some((t) => t.startsWith('📜'))).toBe(false);
      expect(w.texts(p).some((t) => t.includes('上一局'))).toBe(false); // no post-game card yet
    }
    const result = w.transport.last(wang.id)!;
    expect(await w.tap(wang, '看復盤')).toEqual({});
    // The result loses ▶️ and its line; the review comes with a ▶️ of its own (the friends' notes: the card came
    // right after it and pushed it away), then the post-game card on that press.
    const tidied = w.transport.get(wang.id, result.id)!;
    expect(tidied.message.text).toBe(END);
    expect(w.buttonsOf(tidied)).toEqual([]);
    const review = w.transport.last(wang.id)!;
    expect(review.message.text).toMatch(
      /^📜 復盤｜阿瓦隆 4821\n[\s\S]*\n📜 每一次提案誰贊成、誰反對：按下面的「📜 本局紀錄」\n\n聊完了，按「▶️ 繼續」回到牌桌。$/,
    );
    const labels = (m: {message: {buttons?: unknown}}) =>
      w.buttonsOf(m as Parameters<typeof w.buttonsOf>[0]).map((b) => b.label);
    expect(labels(review)).toEqual(['📜 本局紀錄', '▶️ 繼續']);
    // Q28 (the two-account live check): 📜 turns the review into the record in place, ⬅️ turns it back — no new
    // message, ▶️ still there while the outro is on it.
    const sent = w.transport.messages(wang.id).length;
    expect(await w.tap(wang, '本局紀錄')).toEqual({});
    const asRecord = w.transport.get(wang.id, review.id)!;
    expect(asRecord.message.text).toMatch(
      /^📜 投票紀錄｜阿瓦隆 4821\n[\s\S]*\n\n聊完了，按「▶️ 繼續」回到牌桌。$/,
    );
    expect(labels(asRecord)).toEqual(['⬅️ 回到復盤', '▶️ 繼續']);
    expect(await w.tap(wang, '回到復盤')).toEqual({});
    expect(w.transport.get(wang.id, review.id)!.message.text).toMatch(/^📜 復盤｜阿瓦隆 4821/);
    expect(w.transport.messages(wang.id)).toHaveLength(sent);
    expect(w.texts(wang).some((t) => t.includes('上一局'))).toBe(false);
    expect(await w.tap(wang, '繼續')).toEqual({});
    // The review keeps 📜 once the outro is over, for as long as the table stays on this game.
    const kept = w.transport.get(wang.id, review.id)!;
    expect(kept.message.text).toMatch(/按下面的「📜 本局紀錄」$/);
    expect(labels(kept)).toEqual(['📜 本局紀錄']);
    expect(w.last(wang)).toContain('\n上一局：');
    // No vote track at the end any more: 📜 has it.
    expect(w.texts(wang).some((t) => t.startsWith('📜 投票紀錄'))).toBe(false);
    const toRecord = w.buttonsOf(kept).find((b) => b.label === '📜 本局紀錄')!;
    expect(await w.pressData(wang, (toRecord as {data: string}).data)).toEqual({});
    expect(w.transport.get(wang.id, review.id)!.message.text).toMatch(/^📜 投票紀錄｜阿瓦隆 4821/);
    expect(labels(w.transport.get(wang.id, review.id)!)).toEqual(['⬅️ 回到復盤']);
    // The others are still on the result — an hour later too: no timer moves a chat on (the owner's check,
    // 2026-10-11: the table may want to talk it over), and their role card's 👁 still answers.
    await tick(w, 60 * 60_000);
    for (const p of [ming, hua, amy, ken]) {
      expect(w.last(p)).toMatch(/^😈 (邪惡方獲勝|Evil wins)/);
      expect(w.texts(p).some((t) => t.startsWith('📜'))).toBe(false);
    }
    expect(await w.tap(hua, '看身分')).toEqual({text: expect.stringMatching(/^你是/), alert: true});
    const late = w.find(hua, '看復盤').data;
    await w.tap(hua, '看復盤'); // the review, with ▶️ 繼續
    expect(w.last(hua)).toMatch(/^📜 復盤/);
    await w.tap(hua, '繼續'); // the table
    expect(
      w.texts(hua).filter((t) => t.startsWith('📜 復盤') || t.startsWith('📜 Review')),
    ).toHaveLength(1);
    expect(w.last(hua)).toMatch(/\n上一局/);
    // A ▶️ pressed after that does nothing; the record still comes from the post-game card's 📜.
    const count = w.transport.messages(hua.id).length;
    expect(await w.pressData(hua, late)).toEqual({});
    expect(w.transport.messages(hua.id)).toHaveLength(count);
    await w.tap(hua, '本局紀錄');
    expect(w.last(hua)).toMatch(/^📜 投票紀錄｜阿瓦隆 4821/);
  });

  it('a rematch before everyone is past the result sends the review first, and no post-game card', async () => {
    const w = await ended();
    await w.tap(ming, '看復盤');
    await w.tap(ming, '繼續');
    await w.tap(ming, '再來一局');
    const texts = w.texts(hua);
    const review = texts.findIndex((t) => t.startsWith('📜 復盤'));
    expect(review).toBeGreaterThan(-1);
    expect(texts.some((t) => t.includes('上一局'))).toBe(false);
    expect(texts.slice(review + 1).some((t) => t.startsWith('🎭'))).toBe(true);
    expect(w.runner.outroHeld(w.tableOf(ming)!.id, hua.id)).toBe(false);
  });

  it('keeps 📜 on the review until the table moves on — across a restart — then the button has expired (Q28)', async () => {
    const w = await ended();
    const reviewOf = (p: typeof hua) => {
      const m = w.transport.messages(p.id).find((x) => x.message.text.startsWith('📜 復盤'))!;
      const data = (w.buttonsOf(m).find((b) => b.label === '📜 本局紀錄') as {data: string}).data;
      return {id: m.id, data};
    };
    for (const p of [hua, ming]) {
      await w.tap(p, '看復盤');
      await w.tap(p, '繼續');
    }
    const huas = reviewOf(hua);
    const mings = reviewOf(ming);
    // After a restart the review is rebuilt from the log on the press.
    w.runner.stop();
    const after = world({store: w.store, scheduler: w.scheduler, transport: w.transport, games});
    after.runner.recover(after.scheduler.now());
    await after.settle();
    expect(await after.pressData(hua, huas.data)).toEqual({});
    expect(after.transport.get(hua.id, huas.id)!.message.text).toMatch(/^📜 投票紀錄｜阿瓦隆 4821/);
    // A rematch: the table moves on. Hua's review — known again since the press — loses its button; Ming's, which
    // the restart forgot, keeps its text and button, and the button has expired.
    await after.tap(ming, '再來一局');
    expect(after.buttonsOf(after.transport.get(hua.id, huas.id)!)).toEqual([]);
    expect(after.transport.get(hua.id, huas.id)!.message.text).toMatch(/^📜 復盤｜阿瓦隆 4821/);
    expect(await after.pressData(ming, mings.data)).toEqual({text: '這個按鈕已過期'});
    expect(await after.pressData(hua, huas.data)).toEqual({text: '這個按鈕已過期'});
  });
});

describe('taking a team back through the core (the friends’ house rule, 2026-10-04)', () => {
  it('the leader takes a team back once: everyone sees why, the votes are dropped, and the leader picks again', async () => {
    const {w, gameId} = await started();
    await w.say(ming, '1 2');
    await w.tap(ming, '確認隊伍');
    expect(w.find(ming, '撤回重選').data).toMatch(/^v:4821:\d+:w$/);
    expect(() => w.find(hua, '撤回重選')).toThrow();
    await w.tap(hua, '贊成');
    const huaVote = w.transport.last(hua.id)!;
    expect(await w.tap(ming, '撤回重選')).toEqual({text: '↩️ 已撤回：重新選人'});
    // Hua's vote prompt goes (no message of its own); the board says why, and the next vote will.
    expect(w.transport.get(hua.id, huaVote.id)!.deleted).toBe(true);
    expect(w.pinned(wang)[0]).toContain('↩️ 隊長 1 號 小明 撤回了隊伍，正在重選 2 人…');
    expect(w.last(ming)).toMatch(/^👑 你是第 1 輪隊長[\s\S]*↩️ 你撤回過一次了/);
    // The draft is the team taken back: confirm it as it is; no second ↩️.
    await w.tap(ming, '確認隊伍');
    expect(() => w.find(ming, '撤回重選')).toThrow();
    expect(w.store.games.events(gameId).map((e) => e.type)).toContain('TeamWithdrawn');
    expect(w.logs).toContain('[game] 4821 g1 seat:1 -> TeamWithdrawn');
    // Hua's earlier vote was dropped: the new vote waits for everyone, and says what happened.
    expect(w.pinned(wang)[0]).toContain('🗳️ 投票中 0/5');
    expect(w.last(hua)).toMatch(
      /\n↩️ 隊長撤回了原本的隊伍（1、2 號）後重選：剛才的票不算、也不公開。\n/,
    );
  });
});

describe('📜 on the vote section: the record in place, and back (the friends’ notes, 2026-10-05)', () => {
  it('turns the section into the record and back, edited in place, kept up to date, gone at the end', async () => {
    const {w} = await started();
    await w.say(ming, '1 2');
    await w.tap(ming, '確認隊伍');
    await voteAll(w, [false, false, false, false, false]);
    const tableId = w.tableOf(ming)!.id;
    const section = w.store.ui.live(hua.id, tableId, 'section', 'vote')!.message_id;
    const count = w.transport.messages(hua.id).length;
    expect(await w.tap(hua, '本局紀錄')).toEqual({});
    const shown = () => w.transport.get(hua.id, section)!;
    expect(shown().message.text).toMatch(/^📜 投票紀錄｜阿瓦隆 4821\n/);
    expect(w.buttonsOf(shown()).map((b) => b.label)).toEqual(['⬅️ 回到最新結果']);
    expect(w.transport.messages(hua.id)).toHaveLength(count); // no new message
    // Only this chat: the others still see the vote section. And it keeps up as the game goes on.
    const other = w.store.ui.live(wang.id, tableId, 'section', 'vote')!.message_id;
    expect(w.transport.get(wang.id, other)!.message.text).toMatch(/^📊 上次投票結果/);
    await w.say(hua, '1 3');
    await w.tap(hua, '確認隊伍');
    await voteAll(w, [true, true, true, true, true]);
    expect(shown().message.text).toContain(' 1-2 👑2 → 1,3　通過');
    expect(await w.tap(hua, '回到最新結果')).toEqual({});
    expect(shown().message.text).toMatch(/^📊 上次投票結果\n第 1 輪・第 2 次提案：通過/);
    expect(w.transport.messages(hua.id).length).toBeGreaterThanOrEqual(count);
    // An early end leaves the section as the result, without 📜.
    await w.tap(hua, '本局紀錄');
    await w.say(ming, '/end');
    await w.tap(ming, '確定結束');
    expect(shown().message.text).toMatch(/^📊 上次投票結果/);
    expect(w.buttonsOf(shown())).toEqual([]);
  });
});

describe('🖼 the role picture (game images, 2026-10-05)', () => {
  it('sends the seat’s picture blurred and protected, replaces it on a second press, and deletes it soon', async () => {
    const {w, roles} = await started();
    const role = roles[1]!; // 阿華 sits at seat 2
    expect(await w.tap(hua, '角色圖')).toEqual({text: '🖼 角色圖在最下面，15 秒後刪除'});
    const first = w.transport.last(hua.id)!;
    expect(first.message).toMatchObject({
      text: '🖼 你的角色（點一下顯示）｜15 秒後自動刪除',
      photo: {asset: `roles/${role}`, spoiler: true},
      protect: true,
      silent: true,
    });
    expect(first.message.photo!.file).toMatch(/assets[\\/]roles[\\/]\w+\.png$/);
    expect(w.logs.some((l) => l.includes(role))).toBe(false); // the log line is pk:4821:N:img, no role
    // A second press: the old one goes, a new one comes; 15 s after that, it goes too.
    w.scheduler.advance(5000);
    await w.tap(hua, '角色圖');
    const second = w.transport.last(hua.id)!;
    expect(w.transport.get(hua.id, first.id)!.deleted).toBe(true);
    w.scheduler.advance(10_000);
    await w.settle();
    expect(w.transport.get(hua.id, second.id)!.deleted).toBe(false);
    w.scheduler.advance(5000);
    await w.settle();
    expect(w.transport.get(hua.id, second.id)!.deleted).toBe(true);
  });

  it('deletes a picture still shown when the game ends', async () => {
    const {w} = await started();
    await w.tap(wang, '角色圖');
    const shown = w.transport.last(wang.id)!;
    await w.say(ming, '/end');
    await w.tap(ming, '確定結束');
    expect(w.transport.get(wang.id, shown.id)!.deleted).toBe(true);
  });

  it('keeps answering after a finished game, like 👁 — the same picture, kept — until the next game (2026-10-13)', async () => {
    const {w, roles} = await started();
    const asSeen = async () => {
      expect(await w.tap(hua, '角色圖')).toEqual({text: '🖼 角色圖在最下面，15 秒後刪除'});
      return w.transport.last(hua.id)!.message.photo!.file;
    };
    const during = await asSeen();
    for (let attempt = 1; attempt <= 5; attempt++) {
      const leader = FIVE[attempt - 1]!;
      await w.say(leader, '1 2');
      await w.tap(leader, leader.lang === 'en' ? 'Confirm' : '確認隊伍');
      await voteAll(w, [false, false, false, false, false]);
    }
    expect(w.runner.gameOf(w.tableOf(ming)!.id)).toBeUndefined(); // over: evil wins
    // The owner's live check: it answered 已過期 here. Now the picture comes, as during the game, but stays.
    expect(await w.tap(hua, '角色圖')).toEqual({text: '🖼 角色圖在最下面'});
    const after = w.transport.last(hua.id)!;
    expect(after.message).toMatchObject({
      text: '🖼 你的角色（點一下顯示）',
      photo: {asset: `roles/${roles[1]}`, file: during, spoiler: true},
      protect: true,
      silent: true,
    });
    w.scheduler.advance(60 * 60_000);
    await w.settle();
    expect(w.transport.get(hua.id, after.id)!.deleted).toBe(false); // an hour later: still there
    // A second press replaces it; 👁 answers too.
    await w.tap(hua, '角色圖');
    expect(w.transport.get(hua.id, after.id)!.deleted).toBe(true);
    const kept = w.transport.last(hua.id)!;
    expect(await w.tap(hua, '看身分')).toEqual({text: expect.stringMatching(/^你是/), alert: true});
    // The next game: the kept picture goes, and the last game's 🖼 has expired.
    const old = w.find(hua, '角色圖').data;
    await w.tap(ming, '再來一局');
    expect(w.transport.get(hua.id, kept.id)!.deleted).toBe(true);
    expect(await w.pressData(hua, old)).toEqual({text: '這個按鈕已過期'});
  });

  it('has expired after a game ended early, like 👁', async () => {
    const {w} = await started();
    const old = w.find(hua, '角色圖').data;
    await w.say(ming, '/end');
    await w.tap(ming, '確定結束');
    expect(await w.pressData(hua, old)).toEqual({text: '這個按鈕已過期'});
  });

  it('a picture kept after the end goes when the table closes', async () => {
    const {w} = await started();
    for (let attempt = 1; attempt <= 5; attempt++) {
      const leader = FIVE[attempt - 1]!;
      await w.say(leader, '1 2');
      await w.tap(leader, leader.lang === 'en' ? 'Confirm' : '確認隊伍');
      await voteAll(w, [false, false, false, false, false]);
    }
    await w.tap(amy, 'Role picture');
    const kept = w.transport.last(amy.id)!;
    expect(kept.message.text).toBe('🖼 Your role (tap to reveal)');
    await w.tap(ming, '更多');
    await w.tap(ming, '結束牌桌'); // on the post-game card: it asks in place
    await w.tap(ming, '確定結束牌桌');
    expect(w.transport.get(amy.id, kept.id)!.deleted).toBe(true);
  });
});

describe('🖼 role pictures from ART_DIR (20261012_role-images 05)', () => {
  const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46]);

  /** An ART_DIR: three servant pictures, one of Merlin's (a .jfif), nothing for the other roles. */
  function artDir(): string {
    const dir = mkdtempSync(join(tmpdir(), 'boardless-art-'));
    const put = (path: string, bytes: Buffer) => {
      mkdirSync(join(dir, path, '..'), {recursive: true});
      writeFileSync(join(dir, path), bytes);
    };
    put('avalon/roles/servant/Gemini_Generated_Image_7c6o3f.jfif', JPEG);
    put('avalon/roles/servant/b.png', PNG);
    put('avalon/roles/servant/tcg/c.png', PNG);
    put('avalon/roles/merlin/style3_梅林.jfif', JPEG);
    return dir;
  }

  /** The file of the last picture a person's 🖼 sent. */
  async function shown(w: World, p: Person): Promise<string> {
    await w.tap(p, p.lang === 'en' ? 'Role picture' : '角色圖');
    return w.transport.messages(p.id).findLast((m) => m.message.photo)!.message.photo!.file!;
  }

  it('deals each seat one of its role’s pictures — servants different ones, the same at every press and after a restart', async () => {
    const art = artDir();
    try {
      // 基本版 at five: Merlin, two servants, the Assassin, a minion.
      const {w, gameId, roles} = await started({settings: ['🎭 角色 › 角色：標準'], artDir: art});
      const seatsOf = (role: RoleId) => FIVE.filter((_, i) => roles[i] === role);
      const [s1, s2] = seatsOf('servant');
      const servants = [await shown(w, s1!), await shown(w, s2!)];
      for (const file of servants)
        expect(file.startsWith(join(art, 'avalon', 'roles', 'servant'))).toBe(true);
      expect(servants[0]).not.toBe(servants[1]); // Q43: different pictures while the pool lasts
      expect(await shown(w, seatsOf('merlin')[0]!)).toBe(
        join(art, 'avalon', 'roles', 'merlin', 'style3_梅林.jfif'),
      );
      // No picture of the Assassin's in ART_DIR: its placeholder, from the game's package.
      expect(await shown(w, seatsOf('assassin')[0]!)).toMatch(
        /assets[\\/]roles[\\/]assassin\.png$/,
      );
      // A second press: the same picture.
      expect(await shown(w, s1!)).toBe(servants[0]);
      // The log names no file, and no role: the press is pk:4821:N:img.
      expect(
        w.logs.some((l) => l.includes(art) || /servant|merlin|Gemini|\.jfif|\.png/.test(l)),
      ).toBe(false);
      // After a restart: the same pictures, from the game's seed and its deal.
      w.runner.stop();
      const again = world({
        store: w.store,
        scheduler: w.scheduler,
        transport: w.transport,
        games,
        config: {artDir: art},
      });
      again.runner.recover(again.scheduler.now());
      await again.settle();
      expect([await shown(again, s1!), await shown(again, s2!)]).toEqual(servants);
      expect(again.store.games.get(gameId)!.art).toBeNull();
    } finally {
      rmSync(art, {recursive: true, force: true});
    }
  });

  it('falls back to the placeholder for a picture gone from disk since the boot', async () => {
    const art = artDir();
    try {
      const {w, roles} = await started({settings: ['🎭 角色 › 角色：標準'], artDir: art});
      const merlin = FIVE[roles.indexOf('merlin')]!;
      rmSync(join(art, 'avalon', 'roles', 'merlin'), {recursive: true, force: true});
      expect(await shown(w, merlin)).toMatch(/assets[\\/]roles[\\/]merlin\.png$/);
    } finally {
      rmSync(art, {recursive: true, force: true});
    }
  });
});

describe('no 🎨 (20261012_role-images: no art style to choose)', () => {
  it('has no 🎨 on ⚙️ nor on the card; a stale 🎨 press has expired; a game is dealt no style', async () => {
    const w = world({codes: ['4821'], games});
    await w.say(ming, '/new 阿瓦隆');
    for (const p of FIVE.slice(1)) await w.say(p, '/join 4821');
    await w.tap(ming, '設定');
    const card = w.transport.pinned(ming.id)[0]!;
    expect(w.buttonsOf(card).some((b) => b.label.includes('🎨'))).toBe(false);
    expect(card.message.text).not.toContain('🎨');
    // A ⚙️ drawn before the deploy still carries 🎨 (h:<code>:<step>:art): it has expired, like any old button.
    const {step} = w.tableOf(ming)!;
    expect(await w.pressData(ming, `h:4821:${step}:art`)).toEqual({text: '這個按鈕已過期'});
    expect(w.tableOf(ming)!.art).toBeNull();
    await w.tap(ming, '返回');
    await w.say(ming, '/go');
    expect(w.store.games.get(w.runner.gameOf(w.tableOf(ming)!.id)!)!.art).toBeNull();
  });
});
