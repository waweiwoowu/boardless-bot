import type {RenderContext} from '@boardless/engine';
import {describe, expect, it} from 'vitest';
import {spyRules, spyUi, type RoleId, type SpyState} from '../src/index.js';
import {ctxFor, dealt, describeAll, play, SEVEN, SIX, voteAll, voteOut, WORDS} from './helpers.js';

/**
 * The screens (S4, the friends' rule): the role card, the board and every prompt read the same whatever a seat's
 * side — a civilian, a spy and the 白板 differ only in the 👁 popup — the popups fit 200 characters, English has no
 * Chinese left but the words themselves (zh-TW only: Q25), and the round's section relays online descriptions.
 */

const v = (state: SpyState, seat: number) => spyRules.view(state, {seat});
const text = (m: {text: string}) => m.text;

/** A state where `seat` holds `role` instead (swapped with a seat that does), for "the same whatever the role". */
function as(state: SpyState, seat: number, role: RoleId): SpyState {
  const holder = state.roles.findIndex((r, i) => r === role && i !== seat - 1);
  if (holder < 0 || state.roles[seat - 1] === role) return state;
  const roles = [...state.roles];
  [roles[seat - 1], roles[holder]] = [roles[holder]!, roles[seat - 1]!];
  return {...state, roles};
}

/** Every screen a seat sees but 👁, drawn. */
function screens(state: SpyState, seat: number, ctx: RenderContext) {
  const view = v(state, seat);
  return {
    board: spyUi.board(view, ctx),
    card: spyUi.roleCard!(view, ctx),
    prompts: spyRules.prompts(state, seat).map((p) => spyUi.prompt(p, view, ctx)),
    sections: spyUi.sections!(view, ctx),
  };
}

describe('the same screens for every side (S4)', () => {
  const states = (): Array<[string, SpyState]> => {
    const start = dealt(SEVEN, {blank: true});
    const vote = describeAll(start);
    return [
      ['describing', start],
      ['voting', vote],
      ['after a vote', voteAll(vote, {1: 2, 2: 1, 3: 4, 4: 5, 5: 4, 6: 0, 7: 0}).state],
    ];
  };

  it.each(['zh', 'en'] as const)(
    'in %s: the role card, the board, the prompts, the section',
    (lang) => {
      for (const [, state] of states()) {
        for (let seat = 1; seat <= 7; seat++) {
          if (!state.alive[seat - 1]) continue;
          const ctx = ctxFor(7, lang, seat);
          const mine = screens(state, seat, ctx);
          for (const role of ['civilian', 'spy', 'blank'] as const) {
            expect(screens(as(state, seat, role), seat, ctx)).toEqual(mine);
          }
        }
      }
    },
  );

  it('puts the word in 👁 only: no screen says a word or a side', () => {
    const state = dealt(SIX);
    for (let seat = 1; seat <= 6; seat++) {
      const shown = JSON.stringify(screens(state, seat, ctxFor(6, 'zh', seat)));
      expect(shown).not.toMatch(/牛奶|豆漿/);
      // The card says nobody tells you your side ("你是平民還是臥底…"): never which.
      expect(shown).not.toMatch(/你是(平民|臥底)(?!還是)/);
    }
    expect(spyUi.peek!(v(state, 1), ctxFor(6, 'zh', 1))).toContain('牛奶');
    expect(spyUi.peek!(v(state, 3), ctxFor(6, 'zh', 3))).toContain('豆漿');
    // Both popups say the same thing but the word: neither says a side.
    const strip = (s: string) => s.replace(/牛奶|豆漿/, 'W');
    expect(strip(spyUi.peek!(v(state, 1), ctxFor(6, 'zh', 1)))).toBe(
      strip(spyUi.peek!(v(state, 3), ctxFor(6, 'zh', 3))),
    );
    const blank = dealt(SEVEN, {blank: true});
    expect(spyUi.peek!(v(blank, 7), ctxFor(7, 'zh', 7))).toMatch(/^⬜ 你是白板/);
  });

  it('marks the describe prompt for 👁, the same for every speaker', () => {
    const state = dealt(SIX);
    const p = spyRules.prompts(state, 1)[0]!;
    expect(spyUi.prompt(p, v(state, 1), ctxFor(6, 'zh', 1))).toMatchObject({
      peek: true,
      buttons: [[{label: '✅ 說完了', option: 'x', style: 'success'}]],
    });
    const online = dealt(SIX, {}, {mode: 'online'});
    const q = spyRules.prompts(online, 1)[0]!;
    expect(spyUi.prompt(q, v(online, 1), ctxFor(6, 'zh', 1, 'online'))).toMatchObject({
      buttons: [[{label: '⏭️ 跳過', option: 'x'}]],
    });
  });
});

describe('the popups and the copy', () => {
  it('keeps every 👁 popup within 200 characters, at twelve seats, in both languages', () => {
    const twelve: RoleId[] = [...Array<RoleId>(8).fill('civilian'), 'spy', 'spy', 'spy', 'blank'];
    let s = describeAll(dealt(twelve, {blank: true, blankGuess: true}));
    s = voteOut(s, 12, 1).state;
    for (const lang of ['zh', 'en'] as const) {
      for (let seat = 1; seat <= 12; seat++) {
        expect(spyUi.peek!(v(s, seat), ctxFor(12, lang, seat)).length).toBeLessThanOrEqual(200);
      }
    }
  });

  it('leaves no Chinese in English but the words (zh-TW only, Q25)', () => {
    const ctx: RenderContext = {
      ...ctxFor(7, 'en', 1),
      seats: ctxFor(7, 'en', 1).seats.map((x) => ({...x, name: `P${x.seat}`})),
    };
    let s = describeAll(
      dealt(SEVEN, {blank: true, blankGuess: true}, {mode: 'online'}),
      (seat) => `line ${seat}`,
    );
    s = voteOut(s, 7, 1).state;
    s = play(s, {seat: 7}, {type: 'guess', text: 'tea'}).state;
    s = voteOut(
      describeAll(s, () => 'hm'),
      3,
      1,
    ).state;
    s = voteOut(
      describeAll(s, () => 'hm'),
      6,
      1,
    ).state;
    const view = v(s, 1);
    const all = [
      spyUi.board(view, ctx).text,
      spyUi.roleCard!(view, ctx).text,
      spyUi.peek!(view, ctx),
      ...spyUi.summary(spyRules.view(s, 'omniscient'), ctx).map(text),
      ...spyUi.history!(spyRules.view(s, 'omniscient'), ctx).map(text),
      ...spyUi.announce(v(dealt(SEVEN), 1), view, ctx).map(text),
      ...spyUi.sections!(view, ctx).flatMap((x) => (x.message ? [x.message.text] : [])),
      spyUi.rules('en'),
      ...spyUi.lobby!(spyRules.settings.defaults(7, 'online'), 7, 'en'),
    ].join('\n');
    expect(all.replace(/牛奶|豆漿/g, '')).not.toMatch(/\p{Script=Han}/u);
  });
});

describe('the round’s section (07 §4)', () => {
  it('online: relays each description as it comes — moved to the bottom each time — then the vote', () => {
    let s = dealt(SIX, {}, {mode: 'online'});
    const ctx = ctxFor(6, 'zh', 2, 'online');
    expect(spyUi.sections!(v(s, 2), ctx)).toEqual([{key: 'round', message: null}]);
    s = play(s, {seat: 1}, {type: 'describe', text: '早餐常常會配它'}).state;
    const first = spyUi.sections!(v(s, 2), ctx)[0]!;
    expect(first.message!.text).toBe('📊 第 1 輪\n\n🗣️ 描述\n1 號 小明：「早餐常常會配它」');
    s = play(s, {seat: 2}, {type: 'endTurn'}).state;
    const second = spyUi.sections!(v(s, 2), ctx)[0]!;
    expect(second.message!.text).toContain('2 號 阿華：（未發言）');
    expect(second.bump).not.toBe(first.bump);
    s = describeAll(s, () => '常見');
    s = voteOut(s, 3, 1).state;
    const end = spyUi.sections!(v(s, 2), ctx)[0]!.message!.text;
    expect(end).toContain(
      '🗳️ 投票\n3 號 小王：5 票（1、2、4、5、6）\n1 號 小明：1 票（3）\n→ 3 號 小王 出局（🕵️ 臥底）',
    );
  });

  it('in person: nothing until the vote is revealed — the descriptions were said out loud — then it stays till the next', () => {
    let s = dealt(SIX);
    const ctx = ctxFor(6, 'zh', 2);
    s = describeAll(s);
    expect(spyUi.sections!(v(s, 2), ctx)).toEqual([{key: 'round', message: null}]);
    s = voteOut(s, 1, 2).state;
    const shown = spyUi.sections!(v(s, 2), ctx)[0]!;
    expect(shown.message!.text).toMatch(/^📊 第 1 輪\n\n🗳️ 投票\n/);
    expect(shown.message!.text).toContain('→ 1 號 小明 出局（🙂 平民）');
    expect(shown.message!.text).toContain('還剩 5 人：臥底方還有 1 位');
    // Round 2 is being described: still round 1's result, unmoved.
    const next = play(s, {seat: s.turns!.order[0]!}, {type: 'endTurn'}).state;
    expect(spyUi.sections!(v(next, 2), ctx)[0]).toEqual(shown);
  });

  it('tells a PK and its second tie', () => {
    let s = describeAll(dealt(SIX));
    s = voteAll(s, {1: 2, 2: 1, 3: 1, 4: 2}).state;
    s = voteAll(describeAll(s), {3: 1, 4: 2}).state;
    const text = spyUi.sections!(v(s, 3), ctxFor(6, 'zh', 3))[0]!.message!.text;
    expect(text).toContain('→ 平票：1 號 小明、2 號 阿華 PK（再描述一次，其他人再投）');
    expect(text).toContain('⚖️ PK 投票');
    expect(text).toContain('→ 平票：沒有人出局');
  });

  it('never tells a side with the reveal off', () => {
    let s = describeAll(dealt(SIX, {reveal: false}));
    s = voteOut(s, 3, 1).state;
    expect(s.stage).toBe('over'); // the only spy: the end tells all
    let t = describeAll(dealt(SIX, {reveal: false}));
    t = voteOut(t, 1, 2).state;
    const text = spyUi.sections!(v(t, 2), ctxFor(6, 'zh', 2))[0]!.message!.text;
    expect(text).toMatch(/→ 1 號 小明 出局$/m);
    expect(text).not.toMatch(/平民|臥底方還有/);
    expect(spyUi.board(v(t, 2), ctxFor(6, 'zh', 2)).text).toContain(' 1 號 小明 🏠　💀\n');
  });
});

describe('the end (07 §4)', () => {
  const over = () => {
    let s = describeAll(dealt(SIX));
    s = voteOut(s, 3, 1).state;
    return s;
  };

  it('announces the winner with both words', () => {
    const s = over();
    const [end] = spyUi.announce(v(dealt(SIX), 1), v(s, 1), ctxFor(6, 'zh', 1));
    expect(end!.text).toBe('🏆 平民獲勝！臥底全數出局。\n🔤 平民的詞：牛奶｜臥底的詞：豆漿');
  });

  it('reviews every role and round, and the board shows who was what', () => {
    const s = over();
    const [review] = spyUi.summary(spyRules.view(s, 'omniscient'), ctxFor(6, 'zh'));
    expect(review!.text).toContain('🔤 平民的詞：牛奶｜臥底的詞：豆漿（飲料・簡單）');
    expect(review!.text).toContain('🕵️ 臥底：3 號 小王');
    expect(review!.text).toContain('第 1 輪：3 號 小王 出局（🕵️ 臥底），5 票');
    expect(review!.text).toContain('📜 本局紀錄');
    const board = spyUi.board(v(s, 1), ctxFor(6, 'zh', 1)).text;
    expect(board).toContain(' 3 號 小王　💀 🕵️ 臥底\n');
    expect(board).toContain(' 1 號 小明 🏠（你）　🙂 平民 🏆\n');
    expect(spyUi.peek!(v(s, 3), ctxFor(6, 'zh', 3))).toBe('平民：牛奶｜臥底：豆漿\n你是臥底');
  });

  it('says a missed theme on every board and in the review, the same for everyone (P6b)', () => {
    const s = over();
    const missed = {...s, pair: {...s.pair!, missedTheme: '量子力學'}};
    const line = '🎨 主題「量子力學」這局沒出成題，用的是一般題庫的詞';
    for (const seat of [1, 3]) {
      expect(spyUi.board(spyRules.view(missed, {seat}), ctxFor(6, 'zh', seat)).text).toContain(
        line,
      );
    }
    expect(spyRules.view(missed, {seat: 1}).missedTheme).toBe('量子力學');
    expect(spyRules.view(missed, 'public').missedTheme).toBe('量子力學');
    const [review] = spyUi.summary(spyRules.view(missed, 'omniscient'), ctxFor(6, 'zh'));
    expect(review!.text).toContain(line);
    expect(spyUi.board(spyRules.view(s, {seat: 1}), ctxFor(6, 'zh', 1)).text).not.toContain('🎨');
  });

  it('names a custom theme’s pair by its theme in the review (P6b)', () => {
    const s = over();
    const themed = {
      ...s,
      pair: {id: 9, category: 'theme', difficulty: 'medium', theme: '京都旅行'},
    };
    const [review] = spyUi.summary(spyRules.view(themed, 'omniscient'), ctxFor(6, 'zh'));
    expect(review!.text).toContain('🔤 平民的詞：牛奶｜臥底的詞：豆漿（主題「京都旅行」・普通）');
    const [en] = spyUi.summary(spyRules.view(themed, 'omniscient'), ctxFor(6, 'en'));
    expect(en!.text).toContain('(the theme “京都旅行” · medium)');
  });

  it('keeps the record to public facts during the game, and marks the spies’ side at the end', () => {
    let s = describeAll(dealt(SIX, {}, {mode: 'online'}), (seat) => `第${seat}句`);
    s = voteOut(s, 1, 2).state;
    const during = spyUi.history!(v(s, 2), ctxFor(6, 'zh', 2))[0]!.text;
    expect(during).toContain(' 🗣️ 1：「第1句」');
    expect(during).not.toMatch(/牛奶|豆漿|🕵️/);
    s = voteOut(
      describeAll(s, () => '嗯'),
      3,
      2,
    ).state;
    const after = spyUi.history!(spyRules.view(s, 'omniscient'), ctxFor(6, 'zh'))[0]!.text;
    expect(after).toContain('🔤 平民的詞：牛奶｜臥底的詞：豆漿');
    expect(after).toContain('3 號🕵️');
    expect(WORDS.civilian).toBe('牛奶');
  });
});

describe('the host’s ⏭️ question', () => {
  it('says who is awaited and what applies — never a ballot', () => {
    let s = describeAll(dealt(SIX));
    s = play(s, {seat: 1}, {type: 'vote', target: 3}).state;
    const q = spyUi.skipText!(v(s, 1), ctxFor(6, 'zh', 1));
    expect(q).toBe(
      '⏭️ 略過：還沒按確定的 1、2、3、4、5、6 號，選好的就算數，沒選的算作棄票；然後公布結果。',
    );
    expect(spyUi.skipText!(v(dealt(SIX), 1), ctxFor(6, 'zh', 1))).toBe(
      '⏭️ 略過：結束 1 號 小明 的描述，換下一位。',
    );
  });
});

describe('the lobby and /stats', () => {
  it('says the deal and the words picked in one line', () => {
    const defaults = spyRules.settings.defaults(6, 'in_person');
    expect(spyUi.lobby!(defaults, 6, 'zh')).toEqual(['1 位臥底']);
    expect(spyUi.lobby!(defaults, 2, 'zh')).toEqual(['4 人時：1 位臥底']);
    // The words are in Chinese only: said where the reader may not know.
    expect(spyUi.lobby!(defaults, 6, 'en')).toEqual(['1 spy · words in Chinese']);
    const custom = {
      ...spyRules.settings.defaults(8, 'online'),
      blank: true,
      category: 'food' as const,
      difficulty: 'hard' as const,
      reveal: false,
    };
    expect(spyUi.lobby!(custom, 8, 'zh')).toEqual(['2 位臥底・1 位白板・食物題・困難難度']);
  });

  it('says a custom theme in the category’s place, and the 🎨 setting’s words (P6b)', () => {
    const themed = {...spyRules.settings.defaults(6, 'in_person'), theme: '京都旅行'};
    expect(spyUi.lobby!(themed, 6, 'zh')).toEqual(['1 位臥底・主題「京都旅行」']);
    expect(spyUi.lobby!(themed, 6, 'en')).toEqual(['1 spy · theme “京都旅行” · words in Chinese']);
    expect(spyUi.settingLabel('theme', 'zh')).toBe('🎨 自訂主題');
    expect(spyUi.settingValue('theme', '京都旅行', 'zh')).toBe('京都旅行');
    expect(spyUi.settingValue('theme', null, 'zh')).toBe('無');
    // On a stepper's button, a time is short.
    const short = [0, 45, 60, 90, 120].map((s) => spyUi.settingValue('voteSeconds', s, 'zh', true));
    expect(short).toEqual(['不限', '45 秒', '1 分', '1:30', '2 分']);
    expect(spyUi.settingValue('voteSeconds', 0, 'en', true)).toBe('off');
    expect(spyUi.settingValue('voteSeconds', 90, 'zh')).toBe('1 分 30 秒');
    // The category doesn't apply while a theme is set: its stepper is left out.
    const category = spyRules.settings.fields.find((f) => f.key === 'category')!;
    expect(category.shown!(themed)).toBe(false);
    const theme = spyRules.settings.fields.at(-1)!;
    expect(theme).toMatchObject({key: 'theme', text: {max: 20}, needs: 'llm'});
  });

  it('keeps a stored theme only when it is one: trimmed, 1–20 characters', () => {
    const parse = (theme: unknown) =>
      spyRules.settings.schema.parse({...spyRules.settings.defaults(6, 'in_person'), theme}).theme;
    expect(parse(' 京都旅行 ')).toBe('京都旅行');
    expect(parse('一二三四五六七八九十一二三四五六七八九十')).toBe(
      '一二三四五六七八九十一二三四五六七八九十',
    );
    expect(parse('一二三四五六七八九十一二三四五六七八九十一')).toBeNull();
    expect(parse('   ')).toBeNull();
    expect(parse(42)).toBeNull();
    expect(parse(undefined)).toBeNull();
  });

  it('words a record: the sides, the roles, the votes, the spy’s rounds, the 白板’s guesses', () => {
    const lines = spyUi.record!(
      {
        games: 5,
        wins: 3,
        teams: [
          {team: 'civilians', games: 3, wins: 2},
          {team: 'spies', games: 2, wins: 1},
        ],
        roles: [
          {role: 'civilian', games: 3, wins: 2},
          {role: 'spy', games: 1, wins: 1},
          {role: 'blank', games: 1, wins: 0},
        ],
        totals: {votes: 9, votesOnSpies: 4, described: 6},
        byTeam: {},
        byRole: {
          civilian: {votes: 8, votesOnSpies: 4},
          spy: {rounds: 3, outRound1: 0},
          blank: {guesses: 1, guessesRight: 1},
        },
      },
      'zh',
      true,
    );
    expect(lines).toEqual([
      '平民方 3 局 67%｜臥底方 2 局 50%',
      '',
      '角色：',
      '  🙂 平民 3 局　勝 2（67%）',
      '  🕵️ 臥底 1 局　勝 1（100%）',
      '  ⬜ 白板 1 局　勝 0（0%）',
      '',
      '🎯 當平民時投中臥底方 50%',
      '🕵️ 當臥底平均撐 3.0 輪，第一輪就被抓 0 次',
      '⬜ 白板猜詞 1 次，猜中 1 次',
      '🗣️ 線上打字描述 6 次',
    ]);
  });
});
