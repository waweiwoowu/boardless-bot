import type {Prompt} from '@boardless/engine';
import {describe, expect, it} from 'vitest';
import {rejectionText} from '../src/copy.js';
import {werewolfRules, werewolfUi, type RoleId, type WerewolfAction} from '../src/index.js';
import type {WerewolfState} from '../src/rules.js';
import {
  ctxFor,
  dealt,
  endSpeeches,
  NINE,
  night,
  passSteps,
  pickAt,
  play,
  voteAll,
} from './helpers.js';

/**
 * P5's screens (06 §5): the sheriff election — the same 上警 prompt for everyone, the campaign, the badge, where the
 * speeches start — the day told in the order it happened (the election, the night, a shot, the badge, a self-destruct,
 * a duel, the vote with the sheriff's 1.5), and the 👁 of the advanced roles. ui.test.ts has the core game's.
 */

const cjk = /[㐀-鿿]/;
const view = (s: WerewolfState, seat: number) => werewolfRules.view(s, {seat});
const promptOf = (s: WerewolfState, seat: number): Prompt<WerewolfAction> =>
  werewolfRules.prompts(s, seat)[0]!;
const draw = (s: WerewolfState, seat: number, lang: 'zh' | 'en' = 'zh') =>
  werewolfUi.prompt(promptOf(s, seat), view(s, seat), ctxFor(s.players, lang, seat));
const section = (s: WerewolfState, seat = 1, lang: 'zh' | 'en' = 'zh') =>
  werewolfUi.sections!(view(s, seat), ctxFor(s.players, lang, seat))[0]!.message!.text;
const boardOf = (s: WerewolfState, seat = 1) =>
  werewolfUi.board(view(s, seat), ctxFor(s.players, 'zh', seat)).text;
const labels = (s: WerewolfState, seat: number) =>
  draw(s, seat)
    .buttons!.flat()
    .map((b) => b.label);
const SHERIFF = {sheriff: true} as const;

/** Everyone living says whether they run — the seats in `runs` do — and confirms, in seat order. */
function enlist(state: WerewolfState, runs: readonly number[]): WerewolfState {
  let s = state;
  for (let seat = 1; seat <= s.players; seat++) {
    if (s.stage !== 'enlist') break;
    if (!s.alive[seat - 1] || s.election!.decided[seat - 1]) continue;
    s = play(s, {seat}, {type: 'run', run: runs.includes(seat)}).state;
    s = play(s, {seat}, {type: 'confirm'}).state;
  }
  return s;
}

describe('the sheriff election on screen (06 §5)', () => {
  it('asks every living player the same 上警 question — the night’s dead too — before the deaths are told', () => {
    const s = night(dealt(NINE, {...SHERIFF, decoys: true}), {kill: 4}).state;
    expect(s.stage).toBe('enlist');
    const rendered = [1, 2, 3, 4, 5, 6, 7, 8, 9].map((seat) => draw(s, seat));
    for (const r of rendered) expect(r).toEqual(rendered[0]);
    expect(rendered[0]!.text).toContain('要上警競選警長嗎？');
    expect(rendered[0]!.text).toContain('昨晚的死訊，選完警長再公布。');
    expect(rendered[0]!.buttons).toEqual([
      [
        {label: '🙋 上警', option: 'y'},
        {label: '🙅 不上警', option: 'n'},
      ],
      [{label: '✅ 確定', disabled: true}],
      [{label: '⚡ 發動技能', option: 'ab'}],
    ]);
    expect(boardOf(s)).toContain(' 4 號 Amy　⏳');
    expect(boardOf(s)).toContain(
      '⭐ 警長競選：要不要上警？（已決定 0/9）\n（昨晚的死訊，選完警長再公布）',
    );
    expect(section(s)).toBe(
      [
        '📊 第 1 天的結果',
        '',
        '⭐ 警長競選',
        '大家在決定要不要上警（0/9）',
        '',
        '🌙 第 1 夜：死訊選完警長再公布',
      ].join('\n'),
    );
  });

  it('marks the choice, then shows it without buttons once confirmed', () => {
    let s = night(dealt(NINE, SHERIFF), {kill: 4}).state;
    s = play(s, {seat: 2}, {type: 'run', run: true}).state;
    expect(labels(s, 2)).toEqual(['🙋 上警 ✓', '🙅 不上警', '✅ 確定', '⚡ 發動技能']);
    s = play(s, {seat: 2}, {type: 'confirm'}).state;
    // Decided: the choice, and only ⚡ (which nobody waits for).
    expect(draw(s, 2)).toEqual({
      text: '⭐ 警長競選（第 1 天）\n\n✅ 你選了：🙋 上警\n（等大家決定…）',
      buttons: [[{label: '⚡ 發動技能', option: 'ab'}]],
    });
    // The board: who has decided, never what.
    expect(boardOf(s)).toContain(' 2 號 阿華　✅');
    expect(boardOf(s)).not.toContain('🙋');
  });

  it('runs the campaign: the speaker ends their speech or withdraws; every candidate may withdraw', () => {
    let s = enlist(night(dealt(NINE, SHERIFF), {kill: 4}).state, [1, 4, 7]);
    const [speaker, other] = s.speeches!.order as [number, number];
    expect(promptOf(s, speaker).key).toBe('speech');
    expect(labels(s, speaker)).toEqual(['⏭️ 結束發言', '🏳️ 退水（退出競選）', '⚡ 發動技能']);
    expect(draw(s, speaker).text).toMatch(/^⭐ 競選警長：輪到你發言（1\/3）/);
    expect(promptOf(s, other).key).toBe('campaign');
    expect(labels(s, other)).toEqual(['🏳️ 退水（退出競選）', '⚡ 發動技能']);
    expect(promptOf(s, 2).key).toBe('ability');
    expect(labels(s, 2)).toEqual(['⚡ 發動技能']);
    s = play(s, {seat: other}, {type: 'leave'}).state;
    expect(labels(s, other)).toEqual(['↩️ 不退了', '✅ 確定退水', '⚡ 發動技能']);
    expect(draw(s, other).text).toContain('確定要退水嗎？');
    s = play(s, {seat: other}, {type: 'confirm'}).state;
    expect(boardOf(s)).toContain(`${other} 號`);
    expect(boardOf(s)).toMatch(/🏳️ 退水/);
    expect(boardOf(s)).toMatch(/🙋 競選/);
    expect(boardOf(s)).toContain('⭐ 競選發言：');
  });

  it('tells the election, then the night, in the day section — and the sheriff on the board', () => {
    let s = enlist(night(dealt(NINE, SHERIFF), {kill: 4}).state, [1, 7]);
    s = voteAll(endSpeeches(s), {2: 1, 3: 1, 4: 1, 5: 7}).state;
    expect(section(s)).toBe(
      [
        '📊 第 1 天的結果',
        '',
        '⭐ 警長競選',
        '上警：1 號 小明、7 號 大雄',
        '',
        '⭐ 警長投票',
        '1 號 小明：3 票（2、3、4）',
        '7 號 大雄：1 票（5）',
        '棄票：6、8、9 號',
        '→ 1 號 小明 當選警長',
        '',
        '🌙 第 1 夜出局：4 號 Amy',
      ].join('\n'),
    );
    expect(boardOf(s, 2)).toContain(' 1 號 小明 🏠　⭐ 警長');
    expect(boardOf(s)).toContain('⭐ 第 1 天：1 號 小明 當選警長\n💀 第 1 夜：4 號 Amy');
  });

  it('asks the sheriff where the speeches start, naming the first speaker each way', () => {
    let s = enlist(night(dealt(NINE, SHERIFF), {kill: 4}).state, [1]);
    s = passSteps(s);
    expect(draw(s, 1)).toEqual({
      text: '⭐ 你是警長：今天的發言從哪邊開始？\n\n你最後發言（歸票）。',
      buttons: [
        [{label: '➡️ 從 5 號 Ken 開始（順時針）', option: 'cw'}],
        [{label: '⬅️ 從 3 號 小王 開始（逆時針）', option: 'ccw'}],
      ],
    });
    expect(boardOf(s)).toContain('⭐ 警長 1 號 小明：決定今天的發言從哪邊開始…');
  });

  it('shows the sheriff’s 1.5 in the exile vote, the ballot marked ⭐', () => {
    let s = enlist(night(dealt(NINE, SHERIFF), {kill: 4}).state, [1]);
    s = endSpeeches(play(passSteps(s), {seat: 1}, {type: 'direction', dir: 'cw'}).state);
    expect(draw(s, 1).text).toContain('⭐ 你是警長：你的票算 1.5 票。');
    expect(draw(s, 2).text).not.toContain('1.5');
    s = voteAll(s, {1: 7, 2: 7, 3: 8, 5: 8}).state;
    expect(section(s)).toContain('7 號 大雄：2.5 票（1⭐、2）\n8 號 Lulu：2 票（3、5）');
    expect(section(s)).toContain('→ 7 號 大雄 被放逐');
    const [record] = werewolfUi.history!(view(s, 1), ctxFor(9, 'zh', 1));
    expect(record!.text).toContain('7 號 2.5 票（1⭐ 2）');
  });

  it('asks a dead sheriff for the badge — pass it or tear it — and tells where it went', () => {
    let s = night(dealt(NINE, SHERIFF), {kill: 1}).state;
    s = enlist(s, [1]);
    expect(s.stage).toBe('badge');
    expect(draw(s, 1).text).toContain('你出局了，先處理警徽：');
    expect(labels(s, 1)).toEqual([
      '2 阿華',
      '3 小王',
      '4 Amy',
      '5 Ken',
      '6 小美',
      '7 大雄',
      '8 Lulu',
      '9 阿土',
      '🗑️ 撕毀警徽',
      '✅ 確定',
    ]);
    expect(boardOf(s)).toContain('⭐ 1 號 小明（警長）：移交或撕毀警徽中…');
    s = play(s, {seat: 1}, {type: 'badge', target: 6}).state;
    expect(draw(s, 1).text).toContain('已選：交給 6 號 小美');
    s = play(s, {seat: 1}, {type: 'confirm'}).state;
    expect(section(s)).toContain('🌙 第 1 夜出局：1 號 小明\n⭐ 1 號 小明 把警徽交給 6 號 小美');
    expect(boardOf(s)).toContain(' 6 號 小美　⭐ 警長');
  });
});

describe('self-destruct and the duel on screen (P5)', () => {
  const roles: RoleId[] = [
    'seer',
    'witch',
    'knight',
    'villager',
    'villager',
    'villager',
    'wolf',
    'wolfKing',
    'whiteWolf',
  ];

  /** The ⚡ prompt of a seat (its own, not the one ⚡ sits on). */
  const ability = (st: WerewolfState, seat: number, lang: 'zh' | 'en' = 'zh') =>
    werewolfUi.prompt(
      werewolfRules.prompts(st, seat).find((p) => p.key === 'ability')!,
      view(st, seat),
      ctxFor(st.players, lang, seat),
    );

  it('puts ⚡ 發動技能 on every living player’s latest message alike; opened, it shows the seat’s own abilities', () => {
    const s = night(dealt(roles), {kill: 0}).state;
    const speaker = s.speeches!.order[0]!;
    expect(draw(s, speaker).buttons!.at(-1)).toEqual([{label: '⚡ 發動技能', option: 'ab'}]);
    const listener = speaker === 4 ? 5 : 4;
    const closed = ability(s, listener);
    expect(closed).toEqual({
      text: [
        `🗣️ 現在 ${speaker} 號 ${ctxFor(9, 'zh', 1).seats[speaker - 1]!.name} 發言（1/9）`,
        '',
        '要發動技能（狼人自爆、騎士決鬥），按「⚡ 發動技能」。',
      ].join('\n'),
      buttons: [[{label: '⚡ 發動技能', option: 'ab'}]],
      silent: true,
    });
    // A villager's, the knight's and a werewolf's: the same message.
    for (const seat of [3, 7, 9].filter((x) => x !== speaker)) {
      expect(ability(s, seat)).toEqual(closed);
    }
    const opened = (seat: number, lang: 'zh' | 'en' = 'zh', st = s) =>
      ability(play(st, {seat}, {type: 'ability', open: true}).state, seat, lang);
    // The live check: the knight saw only 💥. Opened, each seat reads its own role's abilities.
    expect(opened(4)).toEqual({
      text: ['⚡ 發動技能', '', '你沒有白天能發動的技能。', '按「↩️ 返回」關掉。'].join('\n'),
      buttons: [[{label: '↩️ 返回', option: 'c'}]],
      silent: true,
    });
    expect(opened(3).text).toBe(
      [
        '⚡ 發動技能',
        '',
        '⚔️ 點一位玩家決鬥（一局一次）：他是狼人就出局並天黑；是好人你就出局。',
        '按「↩️ 返回」關掉。',
      ].join('\n'),
    );
    expect(opened(3).buttons).toEqual([
      [
        {label: '⚔️ 1 小明', option: 'd1'},
        {label: '⚔️ 2 阿華', option: 'd2'},
        {label: '⚔️ 4 Amy', option: 'd4'},
      ],
      [
        {label: '⚔️ 5 Ken', option: 'd5'},
        {label: '⚔️ 6 小美', option: 'd6'},
        {label: '⚔️ 7 大雄', option: 'd7'},
      ],
      [
        {label: '⚔️ 8 Lulu', option: 'd8'},
        {label: '⚔️ 9 阿土', option: 'd9'},
      ],
      [{label: '↩️ 返回', option: 'c'}],
    ]);
    expect(opened(7)).toEqual({
      text: [
        '⚡ 發動技能',
        '',
        '💥 你可以自爆：直接出局、沒有遺言，然後天黑。',
        '按「↩️ 返回」關掉。',
      ].join('\n'),
      buttons: [
        [{label: '💥 自爆', option: 'b', style: 'danger'}],
        [{label: '↩️ 返回', option: 'c'}],
      ],
      silent: true,
    });
    expect(opened(9).text).toContain('💥 你可以自爆，並帶走一人（自爆後再選）');
    for (const seat of [3, 4, 7, 9]) {
      const en = opened(seat, 'en');
      expect(en.text).not.toMatch(cjk);
      expect(en.buttons!.at(-1)).toEqual([{label: '↩️ Back', option: 'c'}]);
    }
    expect(ability(s, listener, 'en').text).toBe(
      `🗣️ #${speaker} 阿土 is speaking (1/9)\n\nTo use an ability (a werewolf’s self-destruct, the knight’s duel), tap "⚡ Use an ability".`,
    );
    expect(werewolfUi.ack!({type: 'ability', open: true}, 'zh')).toBe('⚡ 技能');
    // In the election: the campaign said as such, and only the self-destruct (no duel then) — the knight reads why.
    const campaign = enlist(night(dealt(roles, SHERIFF), {kill: 0}).state, [1, 4]);
    expect(ability(campaign, 2).text).toMatch(
      /^⭐ 競選警長：現在 [14] 號 \S+ 發言（1\/2）\n\n要發動技能（狼人自爆），按「⚡ 發動技能」。$/,
    );
    expect(opened(3, 'zh', campaign).text).toContain('⚔️ 決鬥要等白天發言時（競選警長時不行）。');
    expect(opened(3, 'zh', campaign).buttons).toEqual([[{label: '↩️ 返回', option: 'c'}]]);
  });

  it('tells a self-destruct and the white wolf king’s take, and the same step for every boom', () => {
    let s = night(dealt(roles), {kill: 0}).state;
    s = play(s, {seat: 9}, {type: 'boom'}).state;
    expect(draw(s, 9).text).toContain('（這次沒有遺言。）');
    s = play(s, {seat: 9}, {type: 'aim', target: 1}).state;
    expect(draw(s, 9).buttons!.flat().at(-1)).toEqual({
      label: '💥 確定帶走 1 號 小明',
      option: 'ok',
      style: 'danger',
    });
    s = play(s, {seat: 9}, {type: 'shoot'}).state;
    expect(section(s, 2)).toContain(
      '💥 9 號 阿土 自爆（狼人陣營）：沒有遺言，白天結束\n💥 9 號 阿土（白狼王）自爆，帶走了 1 號 小明',
    );
    expect(boardOf(s, 2)).toContain(' 9 號 阿土　💀 白狼王');
    expect(boardOf(s, 2)).toContain('💥 第 1 天：9 號 阿土 自爆');
  });

  it('tells the knight’s duel either way', () => {
    const s = night(dealt(roles), {kill: 0}).state;
    const won = play(s, {seat: 3}, {type: 'duel', target: 8}).state;
    expect(section(won, 1)).toContain(
      '⚔️ 3 號 小王（騎士）和 8 號 Lulu 決鬥：是狼人，出局，白天結束',
    );
    expect(boardOf(won, 1)).toContain(' 3 號 小王　騎士');
    expect(boardOf(won, 1)).toContain(' 8 號 Lulu　💀 🐺 狼人陣營');
    const lost = play(s, {seat: 3}, {type: 'duel', target: 4}).state;
    expect(section(lost, 1, 'en')).toContain(
      '⚔️ #3 小王 (the Knight) duelled #4 Amy: good — the Knight is out',
    );
  });

  it('keeps every new role’s 👁 within 200 characters at twelve seats, day and night, English free of Chinese', () => {
    const twelve: RoleId[] = [
      'seer',
      'witch',
      'hunter',
      'guard',
      'idiot',
      'knight',
      'villager',
      'villager',
      'wolf',
      'wolf',
      'wolfKing',
      'whiteWolf',
    ];
    let s = dealt(twelve, {decoys: true, deadSeeAll: true});
    s = pickAt(s, 9, 5).state;
    const day = passSteps(night(dealt(twelve), {kill: 7}).state);
    for (const state of [s, day]) {
      for (const lang of ['zh', 'en'] as const) {
        for (let seat = 1; seat <= 12; seat++) {
          const text = werewolfUi.peek!(view(state, seat), ctxFor(12, lang, seat));
          expect(text.length).toBeLessThanOrEqual(200);
          if (lang === 'en') expect(text).not.toMatch(cjk);
        }
      }
    }
    expect(werewolfUi.peek!(view(day, 11), ctxFor(12, 'zh', 11))).toBe(
      '你是狼王（狼人陣營）｜狼隊友：9、10、12 號｜被放逐或被狼刀時可開槍帶走一人（被毒、被技能殺、自爆不行）｜白天發言或競選時可自爆（⚡ 發動技能或 /boom）',
    );
    expect(werewolfUi.peek!(view(day, 12), ctxFor(12, 'zh', 12))).toContain(
      '白天發言或競選時可自爆（⚡ 發動技能或 /boom），帶走一人',
    );
    expect(werewolfUi.peek!(view(day, 6), ctxFor(12, 'zh', 6))).toContain('/duel 座號');
    expect(werewolfUi.peek!(view(day, 6), ctxFor(12, 'zh', 6))).toContain('⚡ 發動技能');
    // At night the self-destruct isn't offered: it is a day's move.
    expect(werewolfUi.peek!(view(s, 9), ctxFor(12, 'zh', 9))).not.toContain('/boom');
  });

  it('words the new refusals in a popup’s 200 characters, English without Chinese', () => {
    for (const code of [
      'run_confirmed',
      'not_candidate',
      'badge_target',
      'boom_off',
      'boom_refused',
      'duel_refused',
      'duel_target',
      'duel_usage',
      'ability_lost',
    ]) {
      const r = {rejected: code, params: {seat: 12}};
      expect(rejectionText(r, 'zh').length).toBeLessThanOrEqual(200);
      expect(rejectionText(r, 'en')).not.toMatch(cjk);
      expect(rejectionText(r, 'zh')).not.toBe('現在不能這樣做');
    }
    expect(
      werewolfUi.issue({code: 'too_few_wolves', params: {wolves: 1, specials: 2}}, 'en'),
    ).not.toMatch(cjk);
  });
});

describe('/stats with P5 (08 §4.3)', () => {
  it('averages the days over the games that counted them, and words the badge and the new roles', () => {
    const record = {
      games: 5,
      wins: 3,
      teams: [
        {team: 'good', games: 3, wins: 2},
        {team: 'wolves', games: 2, wins: 1},
      ],
      roles: [
        {role: 'knight', games: 1, wins: 1},
        {role: 'wolfKing', games: 1, wins: 1},
        {role: 'whiteWolf', games: 1, wins: 0},
      ],
      // Three of the five games are from before P5: they counted no days.
      totals: {daysSurvived: 6, daysGames: 2, sheriff: 1, elected: 1, sheriffWins: 1, booms: 1},
      byTeam: {},
      byRole: {
        knight: {duels: 1, duelsWolf: 1},
        wolfKing: {shots: 1, shotsGood: 1},
        whiteWolf: {takes: 2, takesGood: 1},
      },
    };
    const zh = werewolfUi.record!(record, 'zh', true);
    expect(zh).toContain('📅 平均存活 3.0 天');
    expect(zh).toContain('⭐ 當過警長 1 次（選上 1 次），勝 1 次');
    expect(zh).toContain('⚔️ 騎士：決鬥 1 次，抓到狼 1 次');
    expect(zh).toContain('🔫 狼王：開槍 1 次，帶走好人 1 次');
    expect(zh).toContain('🐺 白狼王：帶走 2 人（好人 1）');
    expect(zh).toContain('💥 自爆 1 次');
    expect(zh).toContain('  騎士 1 局　勝 1（100%）');
    for (const line of werewolfUi.record!(record, 'en', true)) expect(line).not.toMatch(cjk);
  });
});

describe('the end with P5 (06 §11)', () => {
  it('reviews the election, the badge and the special roles, and records them', () => {
    const roles: RoleId[] = [
      'seer',
      'witch',
      'knight',
      'villager',
      'villager',
      'villager',
      'wolf',
      'wolf',
      'wolfKing',
    ];
    let s = night(dealt(roles, SHERIFF), {kill: 4}).state;
    s = enlist(s, [3]);
    s = passSteps(s);
    s = play(s, {seat: 3}, {type: 'direction', dir: 'cw'}).state;
    s = play(s, {seat: 3}, {type: 'duel', target: 7}).state;
    s = passSteps(night(s, {kill: 5}).state);
    s = play(s, {seat: 3}, {type: 'direction', dir: 'cw'}).state;
    s = passSteps(play(s, {seat: 8}, {type: 'boom'}).state);
    s = passSteps(night(s, {kill: 1}).state);
    s = endSpeeches(play(s, {seat: 3}, {type: 'direction', dir: 'cw'}).state);
    s = voteAll(s, {2: 9, 3: 9, 6: 9}).state;
    expect(s.stage).toBe('over');
    const omniscient = werewolfRules.view(s, 'omniscient');
    const [review] = werewolfUi.summary(omniscient, ctxFor(9));
    expect(review!.text).toContain('🌙 第 1 夜：狼刀 4\n⭐ 只有 3 號 小王 在選：當選警長');
    expect(review!.text).toContain('⚔️ 3 號 小王（騎士）和 7 號 大雄 決鬥：是狼人，出局，白天結束');
    expect(review!.text).toContain('💥 8 號 Lulu 自爆');
    expect(review!.text).toContain('⭐ 選出的警長：3 號 小王（騎士）');
    const [record] = werewolfUi.history!(omniscient, ctxFor(9));
    expect(record!.text).toContain(
      '☀️ 第 1 天\n ⭐ 上警：3\n  → 只有 3 號 小王 在選：當選警長\n ⚔️ 3 → 7🐺：狼人出局',
    );
    expect(record!.text).toContain(' 💥 8🐺 自爆');
    expect(record!.text).toContain(' 🗳️ 放逐投票：9 號🐺 3.5 票（2 3⭐ 6）');
  });
});
