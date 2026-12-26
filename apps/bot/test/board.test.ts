import {describe, expect, it} from 'vitest';
import {INTRO_MS} from '../src/runtime/runner.js';
import {tableCopy} from '../src/tables/copy.js';
import {boardGames, FIVE, started as start, tick, voteAll} from './helpers/avalon.js';
import {PEOPLE, world, type Person, type World} from './helpers/world.js';

/**
 * A game without a card (the runtime's "What a seat sees"): the pinned board, the sections edited in place, a prompt per
 * question. 狼人殺 is played this way until U5 of 20261225; 阿瓦隆 was until U4, so it plays here without its card. An AI
 * seat reads the same three. This file goes with the board (U6).
 */

const {ming, hua, wang, amy, ken} = PEOPLE;
const games = boardGames;
/** The line under a reply to something typed during a game: how to line the chat up again. */
const HINT = tableCopy('zh').tableHint();
const started = (opts: Parameters<typeof start>[0] = {}) => start({...opts, board: true});
const online = () => started({online: true});

describe('the board and the prompts', () => {
  it('begin with the role card, the board pinned under it and one prompt', async () => {
    const {w} = await started();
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

describe('/role', () => {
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
});

describe('deadlines, and the host’s 🔔 and ⏭️', () => {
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

describe('the intro: a new game opens with the role card alone', () => {
  const dealt = (opts: {online?: boolean; settings?: string[]} = {}) =>
    started({...opts, intro: INTRO_MS});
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
