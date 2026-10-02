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
        '任務：⏳ ⬜ ⬜ ⬜ ⬜',
        '各輪人數：2・3・3・4*・4（* 需 2 張失敗）',
        '第 1 輪・第 1 次提案',
        ' 1 號 小明 🏠（你）　⚔️ ⏳',
        ' 2 號 阿華　⚔️ ✅',
        ' 3 號 小王　👑 ⏳',
        ' 4 號 Amy　⏳',
        ' 5 號 Ken　⏳',
        ' 6 號 小美　⏳',
        ' 7 號 大雄　⏳',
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
  it('spoil the role and its knowledge; the visible lines are the same for every role', () => {
    const s = dealt(TEN);
    const cards = TEN.map((_, i) => avalonUi.roleCard!(view(s, i + 1), ctxFor(10, 'zh', i + 1)));
    for (const card of cards) {
      expect(card).toMatchObject({protect: true, silent: true});
      expect(card.spoilers).toHaveLength(1);
    }
    expect(new Set(cards.map(visible)).size).toBe(1);
  });

  it('tell each role what it knows (05 §7)', () => {
    const s = dealt(TEN);
    const card = (seat: number) => avalonUi.roleCard!(view(s, seat), ctxFor(10, 'zh', seat)).text;
    expect(card(1)).toContain(
      '梅林・正義方\n邪惡方：7 號 大雄、8 號 Lulu、10 號 Momo（莫德雷德不在名單上）',
    );
    expect(card(2)).toContain('梅林是 1 號 小明 或 8 號 Lulu：另一位是莫甘娜。');
    expect(card(3)).toContain('亞瑟的忠臣・正義方\n你沒有額外資訊。');
    expect(card(7)).toContain('你的邪惡夥伴：8 號 Lulu、9 號 阿土（奧伯倫不在名單上）');
    expect(card(7)).toContain('三個任務成功後，由你刺殺梅林。');
    expect(card(9)).toContain('梅林看不到你。');
    expect(card(10)).toContain('你不認識其他邪惡方，他們也不認識你；但梅林看得到你。');
  });

  it('carry the role only, under the eyes-closed script', () => {
    const s = dealt(FIVE, {settings: {knowledge: 'script'}});
    const text = avalonUi.roleCard!(view(s, 1), ctxFor(5, 'zh', 1)).text;
    expect(text).toContain('梅林・正義方');
    expect(text).not.toContain('邪惡方：');
    expect(text).toContain('閉眼確認身分由房主唸稿帶領。');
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
      '你是梅林（正義方）｜邪惡方：7、8、10 號',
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
      [{label: '✅ 確認隊伍（1/2）', option: 'ok'}],
    ]);
    const ten = dealt(TEN, {leader: 1});
    const rows = avalonUi.prompt(promptOf(ten, 1), view(ten, 1), ctxFor(10, 'zh', 1)).buttons!;
    expect(rows.map((r) => r.length)).toEqual([4, 4, 2, 1]);
  });

  it('shows the same quest prompt to a good and an evil member, before and after the card', () => {
    const s = voteAll(propose(dealt(FIVE, {leader: 1}), [1, 2]), Array(5).fill(true)).state;
    const good = avalonUi.prompt(promptOf(s, 1), view(s, 1), ctxFor(5, 'zh', 1));
    const evil = avalonUi.prompt(promptOf(s, 2), view(s, 2), ctxFor(5, 'zh', 2));
    expect(good).toEqual(evil);
    const p = promptOf(s, 1);
    const after = play(
      play(s, {seat: 1}, {type: 'card', card: 'success'}).state,
      {seat: 2},
      {
        type: 'card',
        card: 'fail',
      },
    ).state;
    expect(avalonUi.retired!(p, view(after, 1), ctxFor(5, 'zh', 1))).toEqual(
      avalonUi.retired!(p, view(after, 2), ctxFor(5, 'zh', 2)),
    );
    expect(avalonUi.retired!(p, view(after, 1), ctxFor(5, 'zh', 1)).text).toBe(
      '⚔️ 第 1 輪任務：你已出牌。',
    );
  });

  it('shows the voter’s own vote until the reveal, then words the result', () => {
    let s = propose(dealt(FIVE, {leader: 1}), [1, 2]);
    s = play(s, {seat: 3}, {type: 'vote', approve: false}).state;
    const p = promptOf(s, 3);
    const m = avalonUi.prompt(p, view(s, 3), ctxFor(5, 'zh', 3));
    expect(m.text).toContain('你投了：❌ 反對（大家投完前都可以改）');
    expect(m.buttons).toEqual([
      [
        {label: '✅ 贊成', option: 'y', style: 'success'},
        {label: '❌ 反對 ✓', option: 'n', style: 'danger'},
      ],
    ]);
    s = voteAll(s, [true, true, false, true, true]).state;
    expect(avalonUi.retired!(p, view(s, 3), ctxFor(5, 'zh', 3)).text).toBe(
      '🗳️ 第 1 輪・第 1 次提案：你投了 ❌ 反對（通過）',
    );
  });
});

describe('announcements (S3)', () => {
  it('open with the first leader, and give the host the script when the table reads it', () => {
    const s = dealt(FIVE, {leader: 4, settings: {knowledge: 'script'}});
    const before = avalonRules.view(avalonRules.initial(), {seat: 1});
    const host = avalonUi.announce(before, view(s, 1), ctxFor(5, 'zh', 1)).map((m) => m.text);
    expect(host[0]).toBe('🎲 首任隊長：4 號 Amy');
    expect(host[1]).toMatch(/^📖 閉眼腳本（請房主唸出來）\n1\. 所有人閉上眼睛/);
    const other = avalonUi.announce(before, view(s, 2), ctxFor(5, 'zh', 2));
    expect(other).toHaveLength(1);
  });

  it('reveal a vote seat by seat, and say who leads next', () => {
    const s = propose(dealt(FIVE, {leader: 1}), [1, 2]);
    const after = voteAll(s, [true, false, false, true, false]).state;
    const [m] = avalonUi.announce(view(s, 3), view(after, 3), ctxFor(5, 'zh', 3));
    expect(m!.text).toBe(
      [
        '🗳️ 第 1 輪・第 1 次提案：否決（2 贊成／3 反對）',
        '👑 1 號 小明 提名：1 號 小明、2 號 阿華',
        '✅ 1 小明　4 Amy',
        '❌ 2 阿華　3 小王　5 Ken',
        '→ 本輪否決 1/5；下一任隊長：2 號 阿華',
      ].join('\n'),
    );
  });

  it('report a quest by its count of Fails only, with the two-Fail rule', () => {
    let s = dealt(SEVEN, {leader: 1});
    s = round(s, [1, 2]);
    s = round(s, [1, 2, 3]);
    s = round(s, [5, 6, 7], [5]);
    const before = voteAll(propose(s, [1, 2, 5, 6]), Array(7).fill(true)).state;
    const after = quest(before, [5]).state;
    const texts = avalonUi.announce(view(before, 3), view(after, 3), ctxFor(7, 'zh', 3));
    expect(texts[0]!.text).toBe(
      '⚔️ 第 4 輪任務：成功 ✅（1 張失敗；這一輪要 2 張失敗才算失敗）\n任務：✅ ✅ ❌ ✅ ⬜',
    );
  });

  it('call the Assassin with the same visible text for everyone', () => {
    let s = dealt(FIVE, {leader: 1});
    s = round(s, [1, 3]);
    s = round(s, [1, 3, 4]);
    const before = voteAll(propose(s, [3, 4]), Array(5).fill(true)).state;
    const after = quest(before).state;
    const call = (seat: number) =>
      avalonUi.announce(view(before, seat), view(after, seat), ctxFor(5, 'zh', seat)).at(-1)!;
    expect(new Set([1, 2, 3, 4, 5].map((seat) => visible(call(seat)))).size).toBe(1);
    expect(call(2).text).toContain('邪惡方全員：2 號 阿華、5 號 Ken。');
    expect(call(1).text).toContain('你是正義方：等刺客做決定。');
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
        '第 1 輪（2 人）',
        ' 1-1 👑1 → 1,2　✅ 4 5　❌ 1 2 3　否決',
        ' 1-2 👑2 → 2,3　✅ 1 2 3 4 5　❌ -　通過 → ⚔️ 失敗（1 失敗）',
        '否決：第 1 輪 1 次',
      ].join('\n'),
    );
    s = round(s, [1, 3, 4]);
    s = round(s, [2, 5], [5]);
    s = round(s, [2, 3, 5], [2]);
    const [, track] = avalonUi.summary(avalonRules.view(s, 'omniscient'), ctxFor(5));
    expect(track!.text).toContain('😈 邪惡方：2 刺客、5 莫甘娜');
    expect(track!.text).toContain(' 1-1 👑1 → 1,2😈　✅ 4 5😈　❌ 1 2😈 3　否決');
  });
});

describe('the copy', () => {
  it('describes the lobby: roles at this count, sizes, and a pointless pick', () => {
    expect(lobbyLines(DEFAULT_SETTINGS, 3, 'zh')).toEqual([
      '角色（5 人）：梅林、派西維爾、忠臣｜刺客、莫甘娜',
      '各輪任務人數：2・3・2・3・3',
    ]);
    expect(lobbyLines(DEFAULT_SETTINGS, 8, 'en')).toEqual([
      'Roles (8 players): Merlin, Percival, 3 Servants | Assassin, Morgana, Minion',
      'Team sizes: 3 · 4 · 4 · 5* · 5 (* needs 2 Fails)',
    ]);
    expect(lobbyLines({...DEFAULT_SETTINGS, roles: 'custom', percival: false}, 7, 'zh')).toContain(
      '（沒有派西維爾時，莫甘娜沒有作用）',
    );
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
