import type {Prompt, UiMessage} from '@boardless/engine';
import {describe, expect, it} from 'vitest';
import {avalonRules, avalonUi, type AvalonAction, type AvalonState} from '../src/index.js';
import {lobbyLines, rejectionText, scriptText} from '../src/copy.js';
import {DEFAULT_SETTINGS} from '../src/settings.js';
import {ctxFor, dealt, FIVE, play, propose, quest, round, SEVEN, TEN, voteAll} from './helpers.js';

const cjk = /[㐀-鿿]/;
const view = (s: AvalonState, seat: number) => avalonRules.view(s, {seat});
const promptOf = (s: AvalonState, seat: number): Prompt<AvalonAction> =>
  avalonRules.prompts(s, seat)[0]!;

/** A message's text with every spoilered span cut out: what a glance at the phone shows. */
function visible(m: UiMessage): string {
  let text = m.text;
  for (const r of [...(m.spoilers ?? [])].sort((a, b) => b.offset - a.offset)) {
    text = text.slice(0, r.offset) + text.slice(r.offset + r.length);
  }
  return text;
}

describe('the board is public (S4)', () => {
  it('looks the same for every role: only （你） differs', () => {
    for (const s of [dealt(TEN, {leader: 3}), propose(dealt(TEN, {leader: 3}), [1, 2, 3])]) {
      const boards = TEN.map((_, i) =>
        avalonUi.board(view(s, i + 1), ctxFor(10, 'zh', i + 1)).text.replace('（你）', ''),
      );
      expect(new Set(boards).size).toBe(1);
    }
  });

  it('shows the quests, the sizes, the leader, the team and who has voted — never how', () => {
    let s = propose(dealt(SEVEN, {leader: 3}), [1, 2]);
    s = play(s, {seat: 2}, {type: 'vote', approve: false}).state;
    const text = avalonUi.board(view(s, 1), ctxFor(7, 'zh', 1)).text;
    expect(text).toBe(
      [
        '🏰 阿瓦隆｜桌號 4821',
        '',
        '任務：⏳ ⬜ ⬜ ⬜ ⬜',
        '各輪人數：2・3・3・4*・4（* 需 2 張失敗）',
        '第 1 輪・第 1 次提案',
        '',
        ' 1 號 小明 🏠（你）　⚔️ ⏳',
        ' 2 號 阿華　⚔️ ✅',
        ' 3 號 小王　👑 ⏳',
        ' 4 號 Amy　⏳',
        ' 5 號 Ken　⏳',
        ' 6 號 小美　⏳',
        ' 7 號 大雄　⏳',
        '',
        '🗳️ 投票中 1/7',
      ].join('\n'),
    );
    expect(avalonUi.board(view(s, 1), ctxFor(7, 'zh', 1)).silent).toBe(true);
  });

  it('counts the round’s rejections, and warns on the fifth proposal', () => {
    let s = dealt(FIVE, {leader: 1});
    for (let i = 0; i < 4; i++) s = voteAll(propose(s, [1, 2]), Array(5).fill(false)).state;
    const text = avalonUi.board(view(s, 1), ctxFor(5)).text;
    expect(text).toContain('第 1 輪・第 5 次提案　否決 ●●●●○');
    expect(text).toContain('⚠️ 本輪第 5 次提案：再否決，邪惡方直接獲勝！');
  });

  it('shows every role, and who won, once it is over', () => {
    let s = dealt(FIVE, {leader: 1});
    s = round(s, [2, 5], [2]);
    s = round(s, [1, 2, 5], [5]);
    s = round(s, [2, 5], [2]);
    const text = avalonUi.board(view(s, 3), ctxFor(5, 'zh', 3)).text;
    expect(text).toContain(' 2 號 阿華　刺客 🏆');
    expect(text).toContain(' 1 號 小明 🏠　梅林');
    expect(text).toMatch(/😈 邪惡方獲勝！三個任務失敗。$/);
  });
});

describe('role cards and the 👁 popup (S4, S5)', () => {
  it('keep every secret out of the card: the same text for every role, the role in 👁 (the friends’ game)', () => {
    const s = dealt(TEN);
    const cards = TEN.map((_, i) => avalonUi.roleCard!(view(s, i + 1), ctxFor(10, 'zh', i + 1)));
    for (const card of cards) {
      expect(card).toMatchObject({protect: true, silent: true});
      // No spoiler: one tapped stays open on a phone, and a borrowed phone showed a role that way.
      expect(card.spoilers ?? []).toEqual([]);
    }
    expect(new Set(cards.map((c) => c.text)).size).toBe(1);
    expect(cards[0]!.text).toMatch(/^🎭 你的身分：按下面的「👁 看身分」\n/);
    // Every role in play, for everyone (the setup is public): whether Mordred and Oberon are about.
    expect(cards[0]!.text).toContain(
      '\n本局角色：梅林、派西維爾、忠臣×4｜刺客、莫甘娜、莫德雷德、奧伯倫\n',
    );
  });

  it('tell each role what it knows in the popup (05 §7), with what to keep in mind', () => {
    const s = dealt(TEN);
    const peek = (seat: number, lang: 'zh' | 'en' = 'zh') =>
      avalonUi.peek!(view(s, seat), ctxFor(10, lang, seat));
    expect(peek(1)).toBe('你是梅林（正義方）｜邪惡方：7、8、10 號（莫德雷德不在名單上）');
    expect(peek(2)).toBe('你是派西維爾（正義方）｜梅林：1 或 8 號');
    expect(peek(3)).toBe('你是亞瑟的忠臣（正義方）｜沒有額外資訊');
    expect(peek(7)).toBe(
      '你是刺客（邪惡方）｜夥伴：8、9 號（奧伯倫不在名單上）｜三個任務成功後由你刺殺梅林',
    );
    expect(peek(8)).toContain('｜派西維爾把你當成梅林候選');
    expect(peek(9)).toContain('｜梅林看不到你');
    expect(peek(10)).toBe('你是奧伯倫（邪惡方）｜你不認識其他邪惡方；梅林看得到你');
    expect(peek(10, 'en')).toBe(
      'You are Oberon (Evil) | you know no other evil player; Merlin sees you',
    );
  });

  it('carry the role only, under the eyes-closed script', () => {
    const s = dealt(FIVE, {settings: {knowledge: 'script'}});
    expect(avalonUi.roleCard!(view(s, 1), ctxFor(5, 'zh', 1)).text).toContain(
      '閉眼確認身分由房主唸稿帶領。',
    );
    expect(avalonUi.peek!(view(s, 1), ctxFor(5, 'zh', 1))).toBe('你是梅林（正義方）');
  });

  it('fit the popup in 200 characters at ten seats with long names', () => {
    const s = dealt(TEN);
    const long = ctxFor(10);
    const ctx = {
      ...long,
      seats: long.seats.map((x) => ({...x, name: '一二三四五六七八九十一二三四五六'})),
    };
    for (let seat = 1; seat <= 10; seat++) {
      for (const lang of ['zh', 'en'] as const) {
        const text = avalonUi.peek!(view(s, seat), {...ctx, lang, me: seat});
        expect(text.length).toBeLessThanOrEqual(200);
      }
    }
    expect(avalonUi.peek!(view(s, 1), ctxFor(10, 'zh', 1))).toBe(
      '你是梅林（正義方）｜邪惡方：7、8、10 號（莫德雷德不在名單上）',
    );
    expect(avalonUi.peek!(view(s, 2), ctxFor(10, 'en', 2))).toBe(
      'You are Percival (Good) | Merlin: #1 or #8',
    );
  });
});

describe('prompts', () => {
  it('lets the leader tap seats and confirm, three to a row (four at ten seats)', () => {
    const s = play(dealt(FIVE, {leader: 3}), {seat: 3}, {type: 'toggle', seat: 4}).state;
    const m = avalonUi.prompt(promptOf(s, 3), view(s, 3), ctxFor(5, 'zh', 3));
    expect(m.text).toContain('已選：4 號 Amy（1/2）');
    expect(m.buttons).toEqual([
      [
        {label: '1 小明', option: '1'},
        {label: '2 阿華', option: '2'},
        {label: '3 小王', option: '3'},
      ],
      [
        {label: '4 Amy ✓', option: '4'},
        {label: '5 Ken', option: '5'},
      ],
      // Plain until the count is right (the friends' notes; never grey, Q20), then green.
      [{label: '✅ 確認隊伍（1/2）', option: 'ok'}],
    ]);
    const full = play(s, {seat: 3}, {type: 'toggle', seat: 5}).state;
    expect(
      avalonUi.prompt(promptOf(full, 3), view(full, 3), ctxFor(5, 'zh', 3)).buttons!.at(-1),
    ).toEqual([{label: '✅ 確認隊伍（2/2）', option: 'ok', style: 'success'}]);
    const ten = dealt(TEN, {leader: 1});
    const rows = avalonUi.prompt(promptOf(ten, 1), view(ten, 1), ctxFor(10, 'zh', 1)).buttons!;
    expect(rows.map((r) => r.length)).toEqual([4, 4, 2, 1]);
  });

  it('shows the same quest prompt to a good and an evil member, before and after the card', () => {
    const s = voteAll(propose(dealt(FIVE, {leader: 1}), [1, 2]), Array(5).fill(true)).state;
    const good = avalonUi.prompt(promptOf(s, 1), view(s, 1), ctxFor(5, 'zh', 1));
    const evil = avalonUi.prompt(promptOf(s, 2), view(s, 2), ctxFor(5, 'zh', 2));
    expect(good).toEqual(evil);
    // The card is in: the same words without buttons whichever card it was (D10, S4), until the quest resolves.
    const done = (st: AvalonState, seat: number) =>
      avalonUi.prompt(promptOf(st, seat), view(st, seat), ctxFor(5, 'zh', seat));
    const success = play(s, {seat: 2}, {type: 'card', card: 'success'}).state;
    const fail = play(s, {seat: 2}, {type: 'card', card: 'fail'}).state;
    expect(done(fail, 2)).toEqual(done(success, 2));
    expect(done(fail, 2)).toEqual({
      text: '⚔️ 第 1 輪任務\n\n隊員：1 號 小明、2 號 阿華\n\n🃏 你已出牌，等其他隊員…（1/2）',
    });
    // Then it is deleted: the board's quest log shows the result.
    expect(avalonUi.retired!(promptOf(s, 1), view(quest(s, [2]).state, 1), ctxFor(5))).toBeNull();
  });

  it('shows the voter’s own vote until the reveal; then the prompt is deleted', () => {
    let s = propose(dealt(FIVE, {leader: 1}), [1, 2]);
    s = play(s, {seat: 3}, {type: 'vote', approve: false}).state;
    const p = promptOf(s, 3);
    const m = avalonUi.prompt(p, view(s, 3), ctxFor(5, 'zh', 3));
    expect(m.text).toBe(
      [
        '🗳️ 第 1 輪・第 1 次提案',
        '',
        '👑 隊長：1 號 小明',
        '⚔️ 提名：1 號 小明、2 號 阿華',
        '',
        '贊成這支隊伍出任務嗎？',
        '（也可以輸入「贊成」或「反對」）',
        '',
        '你投了：❌ 反對（大家投完前都可以改）',
      ].join('\n'),
    );
    expect(m.buttons).toEqual([
      [
        {label: '✅ 贊成', option: 'y', style: 'success'},
        {label: '❌ 反對 ✓', option: 'n', style: 'danger'},
      ],
    ]);
    s = voteAll(s, [true, true, false, true, true]).state;
    expect(avalonUi.retired!(p, view(s, 3), ctxFor(5, 'zh', 3))).toBeNull();
  });

  it('give the leader ↩️ under the vote, once, and say what happened when it is used', () => {
    let s = propose(dealt(FIVE, {leader: 1}), [1, 2]);
    const labels = (seat: number) =>
      (avalonUi.prompt(promptOf(s, seat), view(s, seat), ctxFor(5, 'zh', seat)).buttons ?? [])
        .flat()
        .map((b) => b.label);
    expect(labels(1)).toEqual(['✅ 贊成', '❌ 反對', '↩️ 撤回重選（限一次）']);
    expect(labels(2)).toEqual(['✅ 贊成', '❌ 反對']);
    const asked = promptOf(s, 2);
    s = play(s, {seat: 1}, {type: 'withdraw'}).state;
    // The vote prompts go, like any finished prompt; the next vote says why (no message of its own).
    expect(avalonUi.retired!(asked, view(s, 2), ctxFor(5, 'zh', 2))).toBeNull();
    expect(avalonUi.board(view(s, 2), ctxFor(5, 'zh', 2)).text).toMatch(
      /\n↩️ 隊長 1 號 小明 撤回了隊伍，正在重選 2 人…$/,
    );
    expect(avalonUi.prompt(promptOf(s, 1), view(s, 1), ctxFor(5, 'zh', 1)).text).toContain(
      '↩️ 你撤回過一次了：這次送出的隊伍就直接投票，不能再撤回。',
    );
    expect(avalonUi.ack!({type: 'withdraw'}, 'zh')).toBe('↩️ 已撤回：重新選人');
    // The record keeps it, before the team that took its number.
    s = propose(s, [1, 3]);
    expect(labels(1)).toEqual(['✅ 贊成', '❌ 反對']);
    expect(avalonUi.prompt(promptOf(s, 2), view(s, 2), ctxFor(5, 'zh', 2)).text).toContain(
      '\n↩️ 隊長撤回了原本的隊伍（1、2 號）後重選：剛才的票不算、也不公開。\n',
    );
    s = voteAll(s, Array(5).fill(true)).state;
    expect(avalonUi.history!(view(s, 2), ctxFor(5, 'zh', 2))[0]!.text).toContain(
      '\n 1-1 👑1 → 1,2　↩️ 撤回\n 1-1 👑1 → 1,3　通過\n',
    );
    // A vote that simply ended is still deleted.
    const open = propose(dealt(FIVE, {leader: 1}), [1, 2]);
    const over = voteAll(open, Array(5).fill(false)).state;
    expect(avalonUi.retired!(promptOf(open, 2), view(over, 2), ctxFor(5, 'zh', 2))).toBeNull();
  });

  it('lists a round’s take-backs in the order they happened, two leaders in one round (15 L3)', () => {
    // The two-account live check: every ↩️ of the round came first ("1-1 ↩️ / 1-2 ↩️ / 1-1 否決 / 1-2 投票中").
    let s = propose(dealt(FIVE, {leader: 1}), [1, 2]);
    s = play(s, {seat: 1}, {type: 'withdraw'}).state;
    s = voteAll(propose(s, [1, 3]), Array(5).fill(false)).state;
    s = propose(s, [2, 3]);
    s = play(s, {seat: 2}, {type: 'withdraw'}).state;
    s = propose(s, [2, 4]);
    const record = avalonUi.history!(view(s, 3), ctxFor(5, 'zh', 3))[0]!.text;
    const order = [...record.matchAll(/ 1-\d 👑\d → [\d,]+　\S+/g)].map((m) => m[0]);
    expect(order).toEqual([
      ' 1-1 👑1 → 1,2　↩️',
      ' 1-1 👑1 → 1,3　否決',
      ' 1-2 👑2 → 2,3　↩️',
      ' 1-2 👑2 → 2,4　🗳️',
    ]);
  });

  it('keeps a locked vote on screen, without buttons, until the reveal', () => {
    let s = propose(dealt(FIVE, {leader: 1, settings: {voteChanges: 'locked'}}), [1, 2]);
    s = play(s, {seat: 3}, {type: 'vote', approve: true}).state;
    const m = avalonUi.prompt(promptOf(s, 3), view(s, 3), ctxFor(5, 'en', 3));
    expect(m.buttons).toBeUndefined();
    expect(m.text).toMatch(/\n\nYour vote: ✅ Approve \(final\); waiting for the others…$/);
  });
});

describe('the vote section (edited in place) and the quest log on the board', () => {
  const sectionsOf = (s: AvalonState, seat: number, players = 5) =>
    Object.fromEntries(
      avalonUi.sections!(view(s, seat), ctxFor(players, 'zh', seat)).map((x) => [x.key, x.message]),
    );
  /** The board's quest log: its lines between the seats and the status line. */
  const logOf = (st: AvalonState, seat: number, players = 5, lang: 'zh' | 'en' = 'zh') => {
    const lines = avalonUi.board(view(st, seat), ctxFor(players, lang, seat)).text.split('\n');
    const first = lines.findIndex((l) => /^(✅|❌) (第|Quest)/.test(l));
    return first < 0 ? [] : lines.slice(first, lines.indexOf('', first));
  };

  it('show a vote seat by seat once it is revealed, and who leads next while it is true', () => {
    const s = propose(dealt(FIVE, {leader: 1}), [1, 2]);
    expect(sectionsOf(s, 3)).toEqual({vote: null});
    const after = voteAll(s, [true, false, false, true, false]).state;
    expect(sectionsOf(after, 3).vote).toEqual({
      text: [
        '📊 上次投票結果',
        '第 1 輪・第 1 次提案：否決（2 贊成／3 反對）',
        '',
        '👑 隊長：1 號 小明',
        '⚔️ 提名：1 號 小明、2 號 阿華',
        '',
        '✅ 1 小明　4 Amy',
        '❌ 2 阿華　3 小王　5 Ken',
        '',
        '→ 本輪否決 1/5；下一任隊長：2 號 阿華',
      ].join('\n'),
      silent: true,
    });
    // The next team, proposed: the section keeps the last result until the next reveal replaces it.
    const next = propose(after, [2, 3]);
    expect(sectionsOf(next, 3).vote).toEqual(sectionsOf(after, 3).vote);
    const approved = voteAll(next, Array(5).fill(true)).state;
    expect(sectionsOf(approved, 3).vote!.text).toMatch(
      /^📊 上次投票結果\n第 1 輪・第 2 次提案：通過（5 贊成／0 反對）\n[\s\S]*\n\n→ 2、3 號出任務$/,
    );
    // No 🗳️ in the section: that is the vote prompt's, the one to answer (P3's live checks).
    expect(sectionsOf(approved, 3).vote!.text).not.toContain('🗳️');
    // Once the quest is over, the same section says how it went.
    const failed = quest(approved, [2]).state;
    expect(sectionsOf(failed, 3).vote!.text).toMatch(/\n\n→ 2、3 號出任務：❌ 失敗（1 張失敗）$/);
    const en = avalonUi.sections!(view(quest(approved, []).state, 3), ctxFor(5, 'en', 3));
    expect(en[0]!.message!.text).toMatch(
      /^📊 The last vote\nRound 1 · proposal 2: approved \(5–0\)\n[\s\S]*\n→ #2, #3 went on the quest: ✅ success \(0 Fails\)$/,
    );
  });

  it('list every quest on the board: its count of Fails only, who led it and who went', () => {
    let s = dealt(FIVE, {leader: 1});
    expect(logOf(s, 3)).toEqual([]);
    s = round(s, [1, 2], [2]);
    expect(logOf(s, 3)).toEqual([
      '❌ 第 1 輪任務：失敗（1 張失敗）',
      '　👑 隊長：1 號 小明',
      '　⚔️ 隊員：1 號 小明、2 號 阿華',
    ]);
    // Between the seats and what is happening now; no section of its own any more.
    const board = avalonUi.board(view(s, 3), ctxFor(5, 'zh', 3)).text;
    expect(board).toContain(' 5 號 Ken\n\n❌ 第 1 輪任務');
    expect(board).toMatch(/⚔️ 隊員：1 號 小明、2 號 阿華\n\n⏳ 隊長 2 號 阿華 正在選 3 人…$/);
    expect(Object.keys(sectionsOf(s, 3))).toEqual(['vote']);
    // The second quest, led by the second leader of the round after a rejection: oldest first.
    s = voteAll(propose(s, [1, 2, 3]), Array(5).fill(false)).state;
    s = round(s, [3, 4, 5]);
    expect(logOf(s, 3)).toEqual([
      '❌ 第 1 輪任務：失敗（1 張失敗）',
      '　👑 隊長：1 號 小明',
      '　⚔️ 隊員：1 號 小明、2 號 阿華',
      '✅ 第 2 輪任務：成功（0 張失敗）',
      '　👑 隊長：3 號 小王',
      '　⚔️ 隊員：3 號 小王、4 號 Amy、5 號 Ken',
    ]);
    expect(logOf(s, 3, 5, 'en')).toEqual([
      '❌ Quest 1: failed (1 Fail)',
      '　👑 Leader: #1 小明',
      '　⚔️ Team: #1 小明, #2 阿華',
      '✅ Quest 2: success (0 Fails)',
      '　👑 Leader: #3 小王',
      '　⚔️ Team: #3 小王, #4 Amy, #5 Ken',
    ]);
  });

  it('word the two-Fail rule', () => {
    let s = dealt(SEVEN, {leader: 1});
    s = round(s, [1, 2]);
    s = round(s, [1, 2, 3]);
    s = round(s, [5, 6, 7], [5]);
    const after = quest(voteAll(propose(s, [1, 2, 5, 6]), Array(7).fill(true)).state, [5]).state;
    expect(logOf(after, 3, 7).slice(-3)).toEqual([
      '✅ 第 4 輪任務：成功（1 張失敗；這一輪要 2 張失敗才算失敗）',
      '　👑 隊長：4 號 Amy',
      '　⚔️ 隊員：1 號 小明、2 號 阿華、5 號 Ken、6 號 小美',
    ]);
  });

  it('look the same for every role (S4)', () => {
    let s = dealt(TEN, {leader: 3});
    s = round(s, [1, 7, 8], [7]);
    s = voteAll(propose(s, [1, 2, 3, 4]), [
      true,
      false,
      true,
      false,
      true,
      false,
      true,
      true,
      true,
      false,
    ]).state;
    const all = TEN.map((_, i) =>
      JSON.stringify(avalonUi.sections!(view(s, i + 1), ctxFor(10, 'zh', i + 1))),
    );
    expect(new Set(all).size).toBe(1);
    const logs = TEN.map((_, i) => JSON.stringify(logOf(s, i + 1, 10)));
    expect(new Set(logs).size).toBe(1);
    expect(JSON.parse(logs[0]!)).toHaveLength(3);
  });
});

describe('announcements (S3)', () => {
  it('open quietly (the board names the first leader), and give the host the script when the table reads it', () => {
    const s = dealt(FIVE, {leader: 4, settings: {knowledge: 'script'}});
    const before = avalonRules.view(avalonRules.initial(), {seat: 1});
    const host = avalonUi.announce(before, view(s, 1), ctxFor(5, 'zh', 1)).map((m) => m.text);
    expect(host).toHaveLength(1);
    const board = avalonUi.board(view(s, 2), ctxFor(5, 'zh', 2)).text;
    expect(board).toContain('⏳ 隊長 4 號 Amy 正在選 2 人…');
    expect(board).toContain('👑');
    expect(host[0]).toMatch(/^📖 閉眼腳本（請房主唸出來）\n1\. 所有人閉上眼睛/);
    const other = avalonUi.announce(before, view(s, 2), ctxFor(5, 'zh', 2));
    expect(other).toEqual([]);
  });

  it('leave the votes and the quests to the sections', () => {
    const s = propose(dealt(FIVE, {leader: 1}), [1, 2]);
    const approved = voteAll(s, Array(5).fill(true)).state;
    expect(avalonUi.announce(view(s, 3), view(approved, 3), ctxFor(5, 'zh', 3))).toEqual([]);
    const resolved = quest(approved, [2]).state;
    expect(avalonUi.announce(view(approved, 3), view(resolved, 3), ctxFor(5, 'zh', 3))).toEqual([]);
  });

  it('call the Assassin with the same visible text for everyone', () => {
    let s = dealt(FIVE, {leader: 1});
    s = round(s, [1, 3]);
    s = round(s, [1, 3, 4]);
    const before = voteAll(propose(s, [3, 4]), Array(5).fill(true)).state;
    const after = quest(before).state;
    const call = (seat: number) =>
      avalonUi.announce(view(before, seat), view(after, seat), ctxFor(5, 'zh', seat)).at(-1)!;
    // The whole text is the same for everyone, and asks for the 👁 row: the evil team is in the popup.
    expect(new Set([1, 2, 3, 4, 5].map((seat) => call(seat).text)).size).toBe(1);
    expect(call(2)).toMatchObject({peek: true});
    expect(call(2).spoilers ?? []).toEqual([]);
    expect(avalonUi.peek!(view(after, 2), ctxFor(5, 'zh', 2))).toContain('邪惡方全員：2、5 號');
    expect(avalonUi.peek!(view(after, 1), ctxFor(5, 'zh', 1))).not.toContain('邪惡方全員');
    // Online, the evil channel is said aloud: a rule, not a secret.
    const online = {...ctxFor(5, 'zh', 1), mode: 'online' as const};
    expect(avalonUi.announce(view(before, 1), view(after, 1), online).at(-1)!.text).toContain(
      '這段時間邪惡方打的字，只有邪惡方看得到',
    );
  });
});

describe('the record (05 §9)', () => {
  it('lists public facts during the game, and marks evil seats once it is over', () => {
    let s = dealt(FIVE, {leader: 1});
    s = voteAll(propose(s, [1, 2]), [false, false, false, true, true]).state;
    s = round(s, [2, 3], [2]);
    const [during] = avalonUi.history!(view(s, 4), ctxFor(5, 'zh', 4));
    expect(during!.text).toBe(
      [
        '📜 投票紀錄｜阿瓦隆 4821',
        '',
        '第 1 輪（2 人）　⚔️ 失敗（1 失敗）',
        ' 1-1 👑1 → 1,2　否決',
        '    ✅ 4 5　❌ 1 2 3',
        ' 1-2 👑2 → 2,3　通過',
        '    ✅ 1 2 3 4 5　❌ -',
        '',
        '否決：第 1 輪 1 次',
      ].join('\n'),
    );
    s = round(s, [1, 3, 4]);
    s = round(s, [2, 5], [5]);
    s = round(s, [2, 3, 5], [2]);
    // The review alone at the end (the friends' game); the track is /history's, from the omniscient view then.
    const review = avalonUi.summary(avalonRules.view(s, 'omniscient'), ctxFor(5));
    expect(review).toHaveLength(1);
    // Q28: the record is a button on this very message, not /history.
    expect(review[0]!.text).toMatch(/\n📜 每一次提案誰贊成、誰反對：按下面的「📜 本局紀錄」$/);
    const [track] = avalonUi.history!(avalonRules.view(s, 'omniscient'), ctxFor(5));
    expect(track!.text).toContain('😈 邪惡方：2 刺客、5 莫甘娜');
    expect(track!.text).toContain(' 1-1 👑1 → 1,2😈　否決\n    ✅ 4 5😈　❌ 1 2😈 3\n');
    expect(track!.text).toMatch(
      /^📜 投票紀錄｜阿瓦隆 4821\n\n正義方：.*\n😈 邪惡方：.*\n\n第 1 輪/,
    );
  });
});

describe('the Lady of the Lake', () => {
  /** Seven players with the Lady, seat 1 leading first (seat 7 holds her), two quests played. */
  const atLady = () =>
    round(round(dealt(SEVEN, {leader: 1, settings: {lady: true}}), [1, 2]), [1, 2, 3]);
  const examined = () =>
    play(
      play(atLady(), {seat: 7}, {type: 'ladyPick', seat: 5}).state,
      {seat: 7},
      {type: 'ladyExamine'},
    );

  it('is on every board — her holder, who has held her — the same for every role (S4)', () => {
    const s = atLady();
    const boards = SEVEN.map((_, i) =>
      avalonUi.board(view(s, i + 1), ctxFor(7, 'zh', i + 1)).text.replace('（你）', ''),
    );
    expect(new Set(boards).size).toBe(1);
    expect(boards[0]).toContain('\n🌊 湖中女神：7 號 大雄\n');
    expect(boards[0]).toContain(' 7 號 大雄　🌊');
    expect(boards[0]).toMatch(/🌊 湖中女神：7 號 大雄 正在選一位查驗…$/);
    const after = examined().state;
    expect(avalonUi.board(view(after, 1), ctxFor(7)).text).toContain(
      '\n🌊 湖中女神：5 號 Ken｜拿過：7、5 號\n',
    );
  });

  it('gives the holder a prompt of the seats she may examine, then the confirm', () => {
    let s = atLady();
    const m = avalonUi.prompt(promptOf(s, 7), view(s, 7), ctxFor(7, 'zh', 7));
    expect(m.text).toMatch(/^🌊 湖中女神：第 2 輪任務後，由你查驗一位玩家/);
    expect(m.buttons!.flat().map((b) => b.label)).toEqual([
      '1 小明',
      '2 阿華',
      '3 小王',
      '4 Amy',
      '5 Ken',
      '6 小美',
    ]);
    s = play(s, {seat: 7}, {type: 'ladyPick', seat: 5}).state;
    const picked = avalonUi.prompt(promptOf(s, 7), view(s, 7), ctxFor(7, 'zh', 7));
    expect(picked.buttons!.flat().map((b) => b.label)).toContain('🌊 確定查驗 5 號 Ken');
    expect(avalonUi.ack!({type: 'ladyExamine'}, 'zh')).toBe('🌊 已查驗');
  });

  it('shows the holder alone what she saw, in the 👁 popup only — never in a message', () => {
    const before = atLady();
    const after = examined().state;
    const result = avalonUi.announce(view(before, 7), view(after, 7), ctxFor(7, 'zh', 7));
    expect(result).toHaveLength(1);
    expect(result[0]).toMatchObject({protect: true, silent: true, peek: true});
    // Whom she examined (public anyway), not what she saw.
    expect(result[0]!.text).toContain('你用湖中女神查驗了 5 號 Ken');
    expect(result[0]!.text).not.toMatch(/邪惡方|正義方/);
    // Nobody else is told anything new: the board's quest log says who examined whom.
    for (let seat = 1; seat <= 6; seat++) {
      expect(
        avalonUi.announce(view(before, seat), view(after, seat), ctxFor(7, 'zh', seat)),
      ).toEqual([]);
    }
    const card = avalonUi.roleCard!(view(after, 7), ctxFor(7, 'zh', 7));
    expect(card.text).not.toContain('湖中女神');
    expect(avalonUi.peek!(view(after, 7), ctxFor(7, 'zh', 7))).toContain('湖中女神：5 號邪惡');
    expect(avalonUi.peek!(view(after, 7), ctxFor(7, 'en', 7))).toContain('Lady: #5 evil');
  });

  it('puts the use under its quest on the board and on the record; the review tells every result', () => {
    const after = examined().state;
    const board = avalonUi.board(view(after, 1), ctxFor(7, 'zh', 1)).text;
    expect(board).toMatch(
      /\n　⚔️ 隊員：[^\n]+\n　🌊 7 號 大雄 查驗了 5 號 Ken，湖中女神交給 5 號 Ken\n\n/,
    );
    const during = avalonUi.board(view(atLady(), 1), ctxFor(7, 'zh', 1)).text;
    expect(during).toMatch(/\n\n🌊 湖中女神：7 號 大雄 正在選一位查驗…$/);
    // Under round 2, the round she was used after (round 3 has no proposal yet).
    expect(avalonUi.history!(view(after, 1), ctxFor(7))[0]!.text).toMatch(/❌ -\n 🌊 7 → 5$/);
    let s = after;
    s = round(s, [3, 4, 5], [5]);
    const use = (state: AvalonState, holder: number, target: number) =>
      play(
        play(state, {seat: holder}, {type: 'ladyPick', seat: target}).state,
        {seat: holder},
        {
          type: 'ladyExamine',
        },
      ).state;
    s = use(s, 5, 1);
    s = use(round(s, [4, 5, 6, 7], [5, 6]), 1, 2);
    s = round(s, [5, 6, 7, 1], [5]); // the third failed quest
    const [review] = avalonUi.summary(avalonRules.view(s, 'omniscient'), ctxFor(7));
    expect(review!.text).toContain(
      '🌊 湖中女神：7 號 → 5 號（邪惡方）、5 號 → 1 號（正義方）、1 號 → 2 號（正義方）',
    );
    // Seat 7 is Oberon, seat 5 the Assassin: both evil, as the record shows after the game.
    expect(avalonUi.history!(avalonRules.view(s, 'omniscient'), ctxFor(7))[0]!.text).toContain(
      '\n 🌊 7😈 → 5😈\n',
    );
  });

  it('is on the board from the start (no opening line), and hinted at on ⚙️ below seven', () => {
    const s = dealt(SEVEN, {leader: 1, settings: {lady: true}});
    const opening = avalonUi.announce(
      avalonRules.view(avalonRules.initial(), {seat: 2}),
      view(s, 2),
      ctxFor(7, 'zh', 2),
    );
    expect(opening).toEqual([]);
    expect(avalonUi.board(view(s, 2), ctxFor(7, 'zh', 2)).text).toContain('🌊 湖中女神：7 號 大雄');
    // ⚙️ says what she is better with; from seven on there is nothing to say.
    const hint = '（湖中女神建議 7 人以上）';
    expect(lobbyLines({...DEFAULT_SETTINGS, lady: true}, 6, 'zh', true)).toContain(hint);
    expect(lobbyLines({...DEFAULT_SETTINGS, lady: true}, 7, 'zh', true)).not.toContain(hint);
    expect(lobbyLines({...DEFAULT_SETTINGS, lady: true}, 5, 'en', true)).toContain(
      '(The Lady of the Lake is suggested from 7 players)',
    );
  });
});

describe('defaults (05 §4): told, never silent', () => {
  const lapse = (s: AvalonState, actor: 'system' | 'host' = 'system') => {
    const type = actor === 'host' ? 'skip' : 'timeout';
    const events = avalonRules.decide(
      s,
      {actor, now: 0, action: {type, phase: avalonRules.phase(s)}},
      undefined as never,
    );
    if (!Array.isArray(events)) throw new Error('refused');
    return events.reduce(avalonRules.evolve, s);
  };

  it('word a missing vote, a missing card, a filled team, the Lady’s and the Assassin’s defaults', () => {
    let s = propose(dealt(FIVE, {leader: 1}), [1, 2]);
    s = play(s, {seat: 1}, {type: 'vote', approve: true}).state;
    s = lapse(s, 'host');
    const vote = avalonUi.sections!(view(s, 3), ctxFor(5))[0]!.message!.text;
    expect(vote).toContain('\n\n⏭️ 2、3、4、5 號沒投票（房主略過）：算作不贊成\n\n');
    const filled = lapse(s); // the next leader's time runs out
    expect(avalonUi.prompt(promptOf(filled, 1), view(filled, 1), ctxFor(5)).text).toContain(
      '⏰ 隊長沒送出隊伍（時間到）：系統用他選的人，再從隊長起順時針補齊',
    );
    let q = voteAll(propose(dealt(FIVE, {leader: 1}), [1, 2]), Array(5).fill(true)).state;
    q = lapse(q);
    expect(avalonUi.board(view(q, 3), ctxFor(5, 'en', 3)).text).toContain(
      '\n　⚔️ Team: #1 小明, #2 阿華\n　⏰ #1, #2 played no card (time ran out): counted as Success\n',
    );
    let a = round(round(round(dealt(FIVE, {leader: 1}), [1, 3]), [1, 3, 4]), [3, 4]);
    const ended = lapse(a);
    const [end] = avalonUi.announce(view(a, 1), view(ended, 1), ctxFor(5));
    expect(end!.text).toBe('⏰ 刺客沒有選人（時間到）：刺殺失敗\n🏆 正義方獲勝！刺客沒有出手。');
    a = play(a, {seat: 2}, {type: 'target', seat: 3}).state;
    const [named] = avalonUi.announce(view(a, 1), view(lapse(a), 1), ctxFor(5));
    expect(named!.text).toMatch(/^⏰ 刺客沒按確定（時間到）：以選好的 3 號 小王 為準\n/);
  });

  it('explain ⏭️ to the host without naming the Assassin or telling whether a pick was made', () => {
    const a = round(round(round(dealt(FIVE, {leader: 1}), [1, 3]), [1, 3, 4]), [3, 4]);
    const before = avalonUi.skipText!(view(a, 1), ctxFor(5, 'zh', 1));
    const picked = play(a, {seat: 2}, {type: 'target', seat: 3}).state;
    expect(avalonUi.skipText!(view(picked, 1), ctxFor(5, 'zh', 1))).toBe(before);
    expect(before).not.toMatch(/2 號|阿華/);
    const v = propose(dealt(FIVE, {leader: 1}), [1, 2]);
    expect(avalonUi.skipText!(view(v, 1), ctxFor(5, 'en', 1))).toBe(
      "⏭️ Skip: #1, #2, #3, #4, #5, who haven't voted, count as not approving; then the votes are revealed.",
    );
    // (The team stage names the leader, and the test's names are Chinese: only the stages without names here.)
    for (const s of [a, v]) {
      expect(avalonUi.skipText!(view(s, 1), ctxFor(5, 'en', 1))).not.toMatch(cjk);
    }
    expect(avalonUi.settingLabel('timerset', 'en')).not.toMatch(cjk);
  });
});

describe('statistics in words (08 §4.2, §5)', () => {
  const record = {
    games: 4,
    wins: 3,
    teams: [
      {team: 'good', games: 3, wins: 2},
      {team: 'evil', games: 1, wins: 1},
    ],
    roles: [
      {role: 'servant', games: 2, wins: 1},
      {role: 'merlin', games: 1, wins: 1},
      {role: 'mordred', games: 1, wins: 1},
    ],
    totals: {
      proposals: 4,
      proposalsApproved: 3,
      proposalsWithSelf: 2,
      votes: 10,
      approvals: 6,
      quests: 0,
    },
    byTeam: {good: {votes: 8, accurateVotes: 6}, evil: {votes: 2, accurateVotes: 0}},
    byRole: {merlin: {merlinHunted: 1, merlinSurvived: 1}},
  };

  it('word a record: the teams and Merlin in the overview, every role and the play in the card', () => {
    expect(avalonUi.record!(record, 'zh', false)).toEqual([
      '正義方 3 局 67%｜邪惡方 1 局 100%',
      '梅林 存活 1/1',
    ]);
    expect(avalonUi.record!(record, 'zh', true)).toEqual([
      '正義方 3 局 67%｜邪惡方 1 局 100%',
      '',
      '角色：',
      '  梅林 1 局　勝 1（100%）　存活 1/1',
      '  忠臣 2 局　勝 1（50%）',
      '  莫德雷德 1 局　勝 1（100%）',
      '',
      '👑 當隊長 4 次：通過 75%，帶自己 50%',
      '🗳️ 投票 10 次：贊成 60%；當正義方時看對 75%',
    ]);
    for (const detail of [false, true]) {
      for (const line of avalonUi.record!(record, 'en', detail)) expect(line).not.toMatch(cjk);
    }
  });

  it('add a game’s highlights to the review — never a quest card', () => {
    // 1 Merlin, 2 Assassin, 3 Percival, 4 Servant, 5 Morgana; seat 1 leads first.
    const no = Array<boolean>(5).fill(false);
    let s = dealt(FIVE, {leader: 1});
    s = round(s, [1, 3]); // seat 1's team: approved
    for (let i = 0; i < 4; i++) s = voteAll(propose(s, [2, 4, 5]), no).state; // seats 2–5's: rejected
    s = round(s, [1, 3, 4]); // seat 1's again, the round's fifth: approved
    s = voteAll(propose(s, [2, 5]), no).state; // seat 2's again: rejected
    s = round(s, [1, 3]); // seat 3's: the third success
    s = play(s, {seat: 2}, {type: 'target', seat: 3}).state;
    s = play(s, {seat: 2}, {type: 'assassinate'}).state;
    const [review] = avalonUi.summary(avalonRules.view(s, 'omniscient'), ctxFor(5));
    // Every good vote read the table right (each rejected team held evil); seat 1 wins the tie, the lowest.
    expect(review!.text).toContain(
      '\n\n✨ 本局亮點\n' +
        '👑 最會組隊：1 號 小明（提案 2 次，通過 2 次）\n' +
        '🎯 最會看人：1 號 小明（8 票裡 8 票看對）\n' +
        '🙅 最常被否決：2 號 阿華（2 次）\n\n' +
        '誰出了失敗，永遠不會公開。',
    );
  });
});

describe('the copy', () => {
  it('describes the lobby in one line, the roles at this count; ⚙️ adds the team sizes and a pointless pick', () => {
    expect(lobbyLines(DEFAULT_SETTINGS, 5, 'zh')).toEqual(['梅林、派西維爾、忠臣｜刺客、莫甘娜']);
    // Fewer than it takes: what five would play, said so.
    expect(lobbyLines(DEFAULT_SETTINGS, 3, 'zh')).toEqual([
      '5 人時：梅林、派西維爾、忠臣｜刺客、莫甘娜',
    ]);
    expect(lobbyLines(DEFAULT_SETTINGS, 8, 'en', true)).toEqual([
      'Merlin, Percival, 3 Servants | Assassin, Morgana, Minion',
      'Team sizes 3 · 4 · 4 · 5* · 5 (* needs 2 Fails)',
    ]);
    const pointless = {...DEFAULT_SETTINGS, roles: 'custom' as const, percival: false};
    expect(lobbyLines(pointless, 7, 'zh')).toHaveLength(1);
    expect(lobbyLines(pointless, 7, 'zh', true)).toContain('（沒有派西維爾時，莫甘娜沒有作用）');
  });

  it('trims the eyes-closed script to the roles in play', () => {
    const basic = scriptText(['merlin', 'servant', 'servant', 'assassin', 'minion'], 'zh');
    expect(basic).not.toContain('派西維爾');
    expect(basic).not.toContain('奧伯倫');
    const full = scriptText(TEN, 'zh');
    expect(full).toContain('邪惡方（奧伯倫除外）請睜眼');
    expect(full).toContain('邪惡方（莫德雷德除外）請豎起大拇指');
    expect(full).toContain('梅林與莫甘娜請豎起大拇指');
    expect(full.split('\n')).toHaveLength(8);
  });

  it('keeps every refusal within a popup’s 200 characters, and English free of Chinese', () => {
    const codes = [
      'game_over',
      'not_a_seat',
      'not_leader',
      'team_full',
      'team_size',
      'seat_range',
      'seat_duplicate',
      'vote_locked',
      'not_on_team',
      'card_played',
      'good_must_succeed',
      'not_assassin',
      'target_evil',
      'no_target',
      'one_target',
      'not_holder',
      'lady_self',
      'lady_held',
      'no_pick',
      'anything else',
    ];
    for (const code of codes) {
      const r = {rejected: code, params: {need: 5, got: 4, seat: 10, players: 10}};
      expect(rejectionText(r, 'zh').length).toBeLessThanOrEqual(200);
      expect(rejectionText(r, 'en')).not.toMatch(cjk);
    }
    expect(avalonUi.rules('en')).not.toMatch(cjk);
    for (const field of avalonRules.settings.fields) {
      expect(avalonUi.settingLabel(field.key, 'en')).not.toMatch(cjk);
      for (const value of field.values) {
        expect(avalonUi.settingValue(field.key, value, 'en')).not.toMatch(cjk);
        expect(avalonUi.settingValue(field.key, value, 'en', true)).not.toMatch(cjk);
        expect(avalonUi.settingValue(field.key, value, 'zh')).not.toBe('');
      }
    }
    for (const code of [
      'script_in_person',
      'percival_needs_merlin',
      'too_many_evil',
      'too_many_good',
    ]) {
      expect(
        avalonUi.issue({code, params: {players: 5, evil: 2, good: 3, specials: 4}}, 'en'),
      ).not.toMatch(cjk);
    }
  });

  it('acks the same for both votes and both cards (a toast can be glimpsed)', () => {
    expect(avalonUi.ack!({type: 'vote', approve: true}, 'zh')).toBe(
      avalonUi.ack!({type: 'vote', approve: false}, 'zh'),
    );
    expect(avalonUi.ack!({type: 'card', card: 'success'}, 'en')).toBe(
      avalonUi.ack!({type: 'card', card: 'fail'}, 'en'),
    );
    expect(avalonUi.ack!({type: 'toggle', seat: 1}, 'zh')).toBe('');
  });
});
