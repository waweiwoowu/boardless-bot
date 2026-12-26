import {
  isRejection,
  linesAbove,
  textLines,
  type GameCard,
  type RenderContext,
} from '@boardless/engine';
import {playRandom} from '@boardless/engine/testkit';
import fc from 'fast-check';
import {describe, expect, it} from 'vitest';
import {avalonRules, avalonUi, type RoleId} from '../src/index.js';
import type {AvalonEvent, AvalonState} from '../src/rules.js';
import {
  ctxFor,
  dealt,
  decide,
  FIVE,
  play,
  propose,
  quest,
  round,
  SEVEN,
  TEN,
  voteAll,
} from './helpers.js';

/**
 * 阿瓦隆 on one card (20261225's 03): what each question shows and says, the same for every role, with every option the
 * seat has on it. How the bot sends and fits it: `apps/bot/test/card.test.ts` and `avalon-card.test.ts`.
 */

const card = (s: AvalonState, seat: number, ctx?: Partial<RenderContext>): GameCard =>
  avalonUi.card!(avalonRules.view(s, {seat}), avalonRules.prompts(s, seat), {
    ...ctxFor(s.players, 'zh', seat),
    ...ctx,
  });
const labels = (c: GameCard) =>
  [...(c.choices ? [c.choices] : []), ...(c.rows ?? [])].map((row) => row.map((b) => b.label));
/** All approve but the seats named. */
const votes = (s: AvalonState, against: number[] = []) =>
  voteAll(
    s,
    Array.from({length: s.players}, (_, i) => !against.includes(i + 1)),
  ).state;
/** The team is voted down by everyone. */
const down = (s: AvalonState, team: number[]) =>
  votes(
    propose(s, team),
    Array.from({length: s.players}, (_, i) => i + 1),
  );
const lapse = (s: AvalonState, by: 'timeout' | 'skip' = 'timeout') =>
  play(s, by === 'skip' ? 'host' : 'system', {type: by, phase: avalonRules.phase(s)}).state;
/** Three quests in a row succeed: the Assassin's turn. */
const hunted = (roles: RoleId[], teams: number[][], opts: Parameters<typeof dealt>[1] = {}) =>
  teams.reduce((s, team) => round(s, team), dealt(roles, opts));

describe('what the card shows', () => {
  it('to the leader: how many to pick, the seats, ✅ green once the count is right; to the others: who picks', () => {
    const s = dealt(FIVE);
    expect(card(s, 1)).toEqual({
      title: '👑 你是隊長：選 2 人出任務｜第 1 輪',
      table: ['任務 ⏳ 3 2 3 3　否決 0/5'],
      choices: ['1 你', '2 阿華', '3 小王', '4 Amy', '5 Ken'].map((label, i) => ({
        label,
        prompt: 'team',
        option: String(i + 1),
      })),
      rows: [[{label: '✅ 確認隊伍（0/2）', prompt: 'team', option: 'ok'}]],
      chapter: '第 1 輪・👑 第 1 次提案',
    });
    expect(card(s, 2)).toEqual({
      title: '👑 1 小明 選 2 人中｜第 1 輪',
      table: ['任務 ⏳ 3 2 3 3　否決 0/5'],
      chapter: '第 1 輪・👑 第 1 次提案',
    });
    const picked = play(s, {seat: 1}, {type: 'draft', team: [1, 4]}).state;
    expect(labels(card(picked, 1))).toEqual([
      ['✓ 1 你', '2 阿華', '3 小王', '✓ 4 Amy', '5 Ken'],
      ['✅ 確認隊伍（2/2）'],
    ]);
    expect(card(picked, 1).rows![0]![0]).toMatchObject({style: 'success'});
    expect(card(picked, 2)).toEqual(card(s, 2)); // nobody else sees a pick
  });

  it('at the vote: who named whom, the reader’s own vote, and who is missing', () => {
    const s = propose(dealt(FIVE), [1, 4]);
    expect(card(s, 2)).toEqual({
      title: '🗳️ 投票：這隊出任務嗎？｜第 1 輪',
      table: ['任務 ⏳ 3 2 3 3　否決 0/5', '', '👑 1 小明 提名：1 小明、4 Amy'],
      waits: [1, 2, 3, 4, 5],
      rows: [
        [
          {label: '✅ 贊成', prompt: 'vote', option: 'y', style: 'success'},
          {label: '❌ 反對', prompt: 'vote', option: 'n', style: 'danger'},
        ],
      ],
      chapter: '第 1 輪・🗳️ 第 1 次提案投票',
    });
    expect(card(s, 4).table!.at(-1)).toBe('👑 1 小明 提名：1 小明、4 你');
    const voted = play(s, {seat: 2}, {type: 'vote', approve: false}).state;
    expect(card(voted, 2)).toMatchObject({
      title: '🗳️ 投好了，還可以改｜第 1 輪',
      mine: '❌ 你投反對',
      waits: [1, 3, 4, 5],
      rows: [
        [
          {label: '✅ 贊成', option: 'y'},
          {label: '✓ 反對', option: 'n', style: 'danger'},
        ],
      ],
    });
    expect(card(voted, 2).rows![0]![0]).not.toHaveProperty('style');
    // The others learn that it is in, never how.
    expect(card(voted, 3)).toEqual({...card(s, 3), waits: [1, 3, 4, 5]});
  });

  it('a final vote (a table rule) without its buttons; the leader’s ↩️ stays', () => {
    let s = propose(dealt(FIVE, {settings: {voteChanges: 'locked'}}), [1, 4]);
    expect(labels(card(s, 1))).toEqual([['✅ 贊成', '❌ 反對'], ['↩️ 撤回重選（限一次）']]);
    s = play(s, {seat: 1}, {type: 'vote', approve: true}).state;
    s = play(s, {seat: 2}, {type: 'vote', approve: true}).state;
    expect(card(s, 1)).toMatchObject({title: '🗳️ 投票中｜第 1 輪', mine: '✅ 你投贊成'});
    expect(labels(card(s, 1))).toEqual([['↩️ 撤回重選（限一次）']]);
    expect(labels(card(s, 2))).toEqual([]);
  });

  it('a team taken back: said to everyone until the vote on the next one is over', () => {
    let s = propose(dealt(FIVE), [1, 4]);
    s = play(s, {seat: 1}, {type: 'withdraw'}).state;
    for (const seat of [1, 2]) {
      expect(card(s, seat).table!.at(-1)).toBe('↩️ 隊長撤回了 1、4，票不算');
    }
    s = propose(s, [1, 5]);
    expect(card(s, 2).table).toEqual([
      '任務 ⏳ 3 2 3 3　否決 0/5',
      '↩️ 隊長撤回了 1、4，票不算',
      '',
      '👑 1 小明 提名：1 小明、5 Ken',
    ]);
    expect(labels(card(s, 1))).toEqual([['✅ 贊成', '❌ 反對']]);
    expect(card(votes(s, [1, 2, 3]), 2).table!.join()).not.toContain('撤回');
  });

  it('what a team is judged on: the last one, what became of it, who voted how', () => {
    let s = votes(propose(dealt(FIVE), [1, 4]), [2, 3, 5]);
    expect(card(s, 1).table).toEqual([
      '任務 ⏳ 3 2 3 3　否決 1/5',
      '上一隊 1、4：否決',
      '👍 1、4　👎 2、3、5',
    ]);
    // On its quest, the team itself; then how the quest went, in its place.
    s = votes(propose(s, [2, 3]));
    expect(card(s, 2).table).toEqual([
      '任務 ⏳ 3 2 3 3　否決 1/5',
      '⚔️ 隊員：2 你、3 小王',
      '👍 1、2、3、4、5　👎 無',
    ]);
    s = quest(s, [2]).state;
    expect(card(s, 1).table).toEqual([
      '任務 ❌ ⏳ 2 3 3　否決 0/5',
      '上一隊 2、3：❌ 1 張失敗',
      '👍 1、2、3、4、5　👎 無',
    ]);
    s = round(s, [1, 3, 4]);
    expect(card(s, 1).table!.slice(0, 2)).toEqual([
      '任務 ❌ ✅ ⏳ 3 3　否決 0/5',
      '上一隊 1、3、4：✅ 任務成功',
    ]);
  });

  it('names each proposal over the talk of it, and the Lady', () => {
    const second = down(dealt(FIVE), [1, 4]);
    expect(card(second, 3).chapter).toBe('第 1 輪・👑 第 2 次提案');
    expect(card(propose(second, [2, 3]), 3).chapter).toBe('第 1 輪・🗳️ 第 2 次提案投票');
    expect(card(second, 3, {lang: 'en'}).chapter).toBe('Round 1 · 👑 Proposal 2');
  });

  it('at a quest: the same card for good and evil, before and after the card, which it never names', () => {
    const s = votes(propose(dealt(FIVE), [1, 2]));
    const of = (state: AvalonState, seat: number) => {
      const {table, ...rest} = card(state, seat);
      return rest;
    };
    expect(of(s, 1)).toEqual({
      title: '⚔️ 請出牌｜第 1 輪',
      advice: '👉 出了不能改；只公布失敗張數',
      waits: [1, 2],
      rows: [
        [
          {label: '✅ 成功', prompt: 'quest', option: 's', style: 'success'},
          {label: '❌ 失敗', prompt: 'quest', option: 'f', style: 'danger'},
        ],
      ],
      chapter: '第 1 輪・⚔️ 出任務',
    });
    expect(of(s, 2)).toEqual(of(s, 1)); // the Assassin's, beside Merlin's
    expect(card(s, 3)).toMatchObject({title: '⚔️ 出任務中｜第 1 輪', waits: [1, 2]});
    // A good player's Fail is refused, and the card says nothing of it.
    const refused = decide(s, {seat: 1}, {type: 'card', card: 'fail'});
    expect(isRejection(refused) && refused).toMatchObject({secret: true});
    for (const played of ['success', 'fail'] as const) {
      const done = play(s, {seat: 2}, {type: 'card', card: played}).state;
      expect(of(done, 2)).toEqual({
        title: '⚔️ 出任務中｜第 1 輪',
        mine: '🃏 你已出牌',
        waits: [1],
        chapter: '第 1 輪・⚔️ 出任務',
      });
      expect(card(done, 1)).toEqual({...card(s, 1), waits: [1]});
    }
  });

  it('the rules that decide a round, while they do: the fifth proposal, the two-Fail quest', () => {
    const fifth = (settings: Parameters<typeof dealt>[1]) =>
      [1, 2, 3, 4].reduce((s) => down(s, [1, 2]), dealt(FIVE, settings));
    let s = fifth({});
    expect(card(s, 1).table).toEqual([
      '任務 ⏳ 3 2 3 3　否決 4/5',
      '上一隊 1、2：否決',
      '👍 無　👎 1、2、3、4、5',
      '⚠️ 再否決一次，邪惡方就贏了！',
    ]);
    expect(card(propose(s, [1, 2]), 1).table!.at(-1)).toBe('⚠️ 再否決一次，邪惡方就贏了！');
    s = fifth({settings: {fifthRejection: 'auto_approve'}});
    expect(card(s, 1).table!.at(-1)).toBe('🔨 第 5 次提案：不投票，直接出發');
    s = propose(s, [1, 2]);
    expect(card(s, 3).table!.slice(1)).toEqual([
      '⚔️ 隊員：1 小明、2 阿華',
      '🔨 第 5 次提案，自動通過',
    ]);

    s = [
      [1, 2],
      [1, 2, 3],
    ].reduce((x, team) => round(x, team), dealt(SEVEN));
    s = round(s, [1, 2, 5], [5]);
    expect(card(s, 1).table!.at(-1)).toBe('🛡️ 這輪要 2 張失敗才算失敗');
    s = round(s, [1, 2, 3, 5], [5]);
    expect(s.stage).toBe('assassin');
    expect(card(s, 1).table![1]).toBe('上一隊 1、2、3、5：✅ 成功，1 張失敗');
  });

  it('what the system did for whoever didn’t act, and why', () => {
    let s = dealt(FIVE);
    s = lapse(play(s, {seat: 1}, {type: 'toggle', seat: 3}).state);
    expect(card(s, 2).table!.slice(-2)).toEqual([
      '👑 1 小明 提名：1 小明、3 小王',
      '⏰ 隊長沒送出，由系統補齊',
    ]);
    for (const seat of [1, 2, 3]) s = play(s, {seat}, {type: 'vote', approve: true}).state;
    s = lapse(s, 'skip');
    expect(card(s, 2).table!.slice(1)).toEqual([
      '⚔️ 隊員：1 小明、3 小王',
      '⏰ 隊長沒送出，由系統補齊',
      '👍 1、2、3　👎 無　⏭️ 4、5 沒投',
    ]);
    s = lapse(play(s, {seat: 1}, {type: 'card', card: 'success'}).state);
    expect(card(s, 2).table!.slice(1)).toEqual([
      '上一隊 1、3：✅ 任務成功',
      '👍 1、2、3　👎 無　⏭️ 4、5 沒投',
      '⏰ 3 沒出牌，算成功',
    ]);
  });

  it('a seat that left, on the leader’s buttons', () => {
    const {seats} = ctxFor(5);
    const gone = seats.map((x) => (x.seat === 3 ? {...x, status: 'left' as const} : x));
    const s = play(dealt(FIVE), {seat: 1}, {type: 'toggle', seat: 3}).state;
    expect(labels(card(s, 1, {seats: gone}))[0]!.slice(1, 4)).toEqual([
      '2 阿華',
      '✓ 🚪 3 小王',
      '4 Amy',
    ]);
  });
});

describe('the Lady of the Lake on the card', () => {
  // Seat 7 holds her first: to the first leader's right.
  const examining = () =>
    [
      [1, 2],
      [1, 2, 3],
    ].reduce((x, team) => round(x, team), dealt(SEVEN, {settings: {lady: true}}));

  it('her holder on every card, then the holder’s pick, ✅ in its place from the start', () => {
    expect(card(dealt(SEVEN, {settings: {lady: true}}), 1).table!.at(-1)).toBe(
      '🌊 湖中女神：7 大雄',
    );
    const s = examining();
    expect(card(s, 1)).toMatchObject({title: '🌊 7 大雄 選人查驗中｜第 2 輪'});
    expect(card(s, 1)).not.toHaveProperty('choices');
    const mine = card(s, 7);
    expect(mine).toMatchObject({
      title: '🌊 湖中女神：查驗誰？｜第 2 輪',
      advice: '👉 結果只有你知道，女神交給對方',
    });
    expect(labels(mine)).toEqual([
      ['1 小明', '2 阿華', '3 小王', '4 Amy', '5 Ken', '6 小美'],
      ['🌊 確定查驗'],
    ]);
    expect(mine.rows![0]![0]).not.toHaveProperty('style');
    const picked = play(s, {seat: 7}, {type: 'ladyPick', seat: 5}).state;
    expect(card(picked, 7).rows).toEqual([
      [{label: '🌊 確定查驗 5 Ken', prompt: 'lady', option: 'ok', style: 'primary'}],
    ]);
    expect(card(picked, 1)).toEqual(card(s, 1)); // nobody else sees a pick
  });

  it('who examined whom, for a round; what she showed is behind 👁 only', () => {
    let s = play(examining(), {seat: 7}, {type: 'ladyPick', seat: 5}).state;
    s = play(s, {seat: 7}, {type: 'ladyExamine'}).state;
    expect(card(s, 1).table!.at(-1)).toBe('🌊 7 大雄 查驗了 5 Ken，女神給 5 號');
    expect(card(s, 1)).not.toHaveProperty('advice');
    expect(card(s, 7)).toMatchObject({advice: '👉 5 Ken 是哪一方：看 👁'});
    expect(JSON.stringify(card(s, 7))).not.toMatch(/邪惡|正義/);
    // Whatever she showed, the card is the same.
    const view = avalonRules.view(s, {seat: 7});
    const flipped = {
      ...view,
      lady: {
        ...view.lady!,
        findings: view.lady!.findings.map((f) => ({...f, team: 'good' as const})),
      },
    };
    expect(view.lady!.findings[0]!.team).toBe('evil');
    expect(avalonUi.card!(flipped, avalonRules.prompts(s, 7), ctxFor(7, 'zh', 7))).toEqual(
      card(s, 7),
    );
    s = down(s, [1, 2, 3]);
    expect(card(s, 7)).not.toHaveProperty('advice');
  });

  it('not used, or confirmed by the clock: said with the reason', () => {
    const s = examining();
    expect(card(lapse(s), 1).table!.at(-1)).toBe('🌊 ⏰ 7 大雄 沒有查驗');
    const picked = play(s, {seat: 7}, {type: 'ladyPick', seat: 5}).state;
    expect(card(lapse(picked, 'skip'), 1).table!.at(-1)).toBe(
      '🌊 ⏭️ 7 大雄 查驗了 5 Ken，女神給 5 號',
    );
  });
});

describe('the assassination says nothing of whom it waits for', () => {
  // 7 players: 5 the Assassin, 6 Morgana, 7 Oberon.
  const s = hunted(SEVEN, [
    [1, 2],
    [1, 2, 3],
    [1, 2, 3],
  ]);

  it('has the same words on every card but for the Assassin’s own question, the first line included', () => {
    const seen = card(s, 1);
    expect(seen).toEqual({
      title: '🗡️ 三個任務成功，刺客在找梅林',
      table: [
        '任務 ✅ ✅ ✅ 4 4',
        '上一隊 1、2、3：✅ 任務成功',
        '👍 1、2、3、4、5、6、7　👎 無',
        '',
        '😈 邪惡方：按 👁 看全隊，和刺客討論',
        '🏰 正義方：等刺客決定',
      ],
      chapter: '🗡️ 刺殺梅林',
    });
    // Neither whom it waits for, nor whether anybody has picked.
    const picked = play(s, {seat: 5}, {type: 'target', seat: 3}).state;
    for (const state of [s, picked]) {
      for (const seat of [2, 3, 4, 6, 7]) expect(card(state, seat)).toEqual(seen);
      const {choices, rows, advice, ...rest} = card(state, 5);
      expect(rest).toEqual(seen);
      expect(advice).toBe('👉 你覺得誰是梅林？猜中就贏');
      expect(choices).toHaveLength(4);
      expect(rows).toHaveLength(1);
    }
    expect(labels(card(picked, 5))).toEqual([
      ['1 小明', '2 阿華', '✓ 3 小王', '4 Amy'],
      ['🗡️ 確定刺殺 3 小王'],
    ]);
  });

  it('online: tells everyone that what evil types stays with evil', () => {
    for (const seat of [1, 5, 6]) {
      expect(card(s, seat, {mode: 'online'}).table).toContain('（邪惡方打的字只有邪惡方看得到）');
    }
  });

  it('is announced for an AI seat, which has no card, and marked as said by the card', () => {
    const before = votes(
      propose(
        hunted(SEVEN, [
          [1, 2],
          [1, 2, 3],
        ]),
        [1, 2, 3],
      ),
    );
    for (const seat of [1, 5]) {
      const told = avalonUi.announce(
        avalonRules.view(before, {seat}),
        avalonRules.view(s, {seat}),
        ctxFor(7, 'zh', seat),
      );
      expect(told).toHaveLength(1);
      expect(told[0]).toMatchObject({onCard: true});
    }
  });
});

describe('the result, once it is over', () => {
  const result = (s: AvalonState, ctx?: Partial<RenderContext>) =>
    avalonUi.result(avalonRules.view(s, 'omniscient'), {...ctxFor(s.players, 'zh', 1), ...ctx});
  const names = (s: AvalonState, target: number) =>
    play(play(s, {seat: 2}, {type: 'target', seat: target}).state, {seat: 2}, {type: 'assassinate'})
      .state;

  it('says who won, the quests, the Assassin’s shot and who was what, the reader as 你', () => {
    const s = hunted(FIVE, [
      [1, 3],
      [1, 3, 4],
      [3, 4],
    ]);
    expect(result(names(s, 4))).toEqual({
      title: '🏆 正義贏了！｜任務 ✅ ✅ ✅',
      table: [
        '😈 刺客 2 阿華・莫甘娜 5 Ken',
        '🗡️ 刺殺 4 Amy，沒中',
        '梅林 1 你・派西維爾 3 小王・忠臣 4 Amy',
      ],
    });
    expect(result(names(s, 1), {me: 2})).toMatchObject({
      title: '😈 邪惡贏了！｜任務 ✅ ✅ ✅',
      table: ['😈 刺客 2 你・莫甘娜 5 Ken', '🗡️ 刺殺 1 小明，就是梅林', expect.any(String)],
    });
  });

  it('says how it ended only where the quests don’t', () => {
    const failed = [
      [2, 3],
      [2, 3, 4],
      [2, 5],
    ].reduce((s, team) => round(s, team, [2]), dealt(FIVE));
    expect(result(failed)).toMatchObject({title: '😈 邪惡贏了！｜任務 ❌ ❌ ❌'});
    expect(result(failed).table).toHaveLength(2);
    let s = dealt(FIVE);
    while (s.stage !== 'over') s = down(s, [s.leader, (s.leader % 5) + 1]);
    expect(result(s)).toMatchObject({
      title: '😈 邪惡贏了！',
      table: [expect.any(String), '同一輪 5 次提案都被否決', expect.any(String)],
    });
  });

  it('names every seat once, in both languages, and leaves room for four rows of buttons', () => {
    fc.assert(
      fc.property(
        fc.integer({min: 5, max: 10}),
        fc.string({minLength: 1, maxLength: 24}),
        (players, seed) => {
          const {state} = playRandom(avalonRules, {players, seed});
          for (const lang of ['zh', 'en'] as const) {
            const ctx = ctxFor(players, lang);
            const seats = ctx.seats.map(({seat}) => ({seat, name: `N${seat}`}));
            const {title, table} = result(state as AvalonState, {
              ...ctx,
              me: undefined,
              seats: ctx.seats.map((x, i) => ({...x, ...seats[i]!})),
            });
            const roles = [table[0]!, table.at(-1)!].join('\n');
            const named = [...roles.matchAll(/(\d+) N\1(?!\d)/g)].map((m) => Number(m[1]));
            expect(named.sort((a, b) => a - b)).toEqual(seats.map((x) => x.seat));
            if (lang === 'en') expect([title, ...table].join('\n')).not.toMatch(/[一-鿿]/);
            expect(textLines([title, '', ...table, '', '…'].join('\n'))).toBeLessThanOrEqual(
              linesAbove(4),
            );
          }
        },
      ),
      {numRuns: 60},
    );
  });
});

describe('the card at every step of random games', () => {
  const games = fc.record({
    players: fc.integer({min: 5, max: 10}),
    seed: fc.string({minLength: 1, maxLength: 24}),
    mode: fc.constantFrom<'in_person' | 'online'>('in_person', 'online'),
    lady: fc.boolean(),
    locked: fc.boolean(),
    auto: fc.boolean(),
  });
  type Game = typeof games extends fc.Arbitrary<infer T> ? T : never;

  /** After every event but those inside one dispatch, which nobody sees: `check` gets what the seats' cards show. */
  const everyState = (g: Game, check: (state: AvalonState) => void) => {
    playRandom(avalonRules, {
      players: g.players,
      seed: g.seed,
      mode: g.mode,
      timeouts: 0.03,
      settings: {
        ...avalonRules.settings.defaults(g.players, g.mode),
        lady: g.lady,
        voteChanges: g.locked ? 'locked' : 'until_last',
        fifthRejection: g.auto ? 'auto_approve' : 'evil_wins',
        timers: true,
      },
      onCommand: (state, _command, result) => {
        if (isRejection(result)) return;
        let after = state as AvalonState;
        for (const event of result) after = avalonRules.evolve(after, event as AvalonEvent);
        if (after.stage !== 'setup' && after.stage !== 'over') check(after);
      },
    });
  };
  const seatsOf = (g: Game) => Array.from({length: g.players}, (_, i) => i + 1);

  it('has every option the seat has, once each, and nothing else', () => {
    const stages = new Set<string>();
    fc.assert(
      fc.property(games, (g) => {
        everyState(g, (s) => {
          stages.add(s.stage);
          for (const seat of seatsOf(g)) {
            const {choices = [], rows = []} = card(s, seat, {mode: g.mode});
            const on = [...choices, ...rows.flat()].map((b) => `${b.prompt}:${b.option}`);
            const has = avalonRules
              .prompts(s, seat)
              .flatMap((p) => p.options.map((o) => `${p.key}:${o.arg}`));
            expect([...on].sort()).toEqual([...has].sort());
          }
        });
      }),
      {numRuns: 80},
    );
    expect([...stages].sort()).toEqual(['assassin', 'lady', 'quest', 'team', 'vote']);
  });

  it('is the same whatever the seat’s role and whatever it knows (S4)', () => {
    fc.assert(
      fc.property(games, (g) => {
        everyState(g, (s) => {
          for (const seat of seatsOf(g)) {
            const view = avalonRules.view(s, {seat});
            const prompts = avalonRules.prompts(s, seat);
            const ctx = ctxFor(g.players, 'zh', seat, g.mode);
            const mine = avalonUi.card!(view, prompts, ctx);
            const blind = {seenEvil: null, merlinCandidates: null, evilTeam: null, assassin: null};
            for (const other of [
              {...view, ...blind, myRole: 'servant' as const, myTeam: 'good' as const},
              {...view, ...blind, myRole: 'oberon' as const, myTeam: 'evil' as const},
            ]) {
              expect(avalonUi.card!(other, prompts, ctx)).toEqual(mine);
            }
          }
        });
      }),
      {numRuns: 50},
    );
  });

  it('has the same table on every card but for "你", and nobody waited for by name in the assassination', () => {
    const table = (s: AvalonState, seat: number, mode: Game['mode']) => {
      const {name} = ctxFor(s.players).seats[seat - 1]!;
      const {table: lines = [], waits, chapter} = card(s, seat, {mode});
      return {
        lines: lines.map((l) => l.replaceAll(`${seat} 你`, `${seat} ${name}`)),
        waits,
        chapter,
      };
    };
    fc.assert(
      fc.property(games, (g) => {
        everyState(g, (s) => {
          const first = table(s, 1, g.mode);
          for (const seat of seatsOf(g).slice(1)) expect(table(s, seat, g.mode)).toEqual(first);
          if (s.stage === 'assassin') {
            expect(first.waits).toBeUndefined();
            expect(new Set(seatsOf(g).map((seat) => card(s, seat).title)).size).toBe(1);
          }
        });
      }),
      {numRuns: 80},
    );
  });

  it('has a first line that fits a line of the phone, and no Chinese in English', () => {
    const plain = (players: number, seat: number): Partial<RenderContext> => ({
      lang: 'en',
      seats: ctxFor(players, 'en', seat).seats.map((x) => ({...x, name: `Player${x.seat}`})),
    });
    fc.assert(
      fc.property(games, (g) => {
        everyState(g, (s) => {
          for (const seat of seatsOf(g)) {
            const en = card(s, seat, {...plain(g.players, seat), mode: g.mode});
            // The bar between a title's two halves is full-width in both languages.
            expect(JSON.stringify(en)).not.toMatch(/[\p{Script=Han}（），、：；。]/u);
            for (const c of [en, card(s, seat, {mode: g.mode})]) {
              expect(textLines(c.title), c.title).toBe(1);
            }
          }
        });
      }),
      {numRuns: 50},
    );
  });

  it('plays ten seats with every evil role too', () => {
    const s = hunted(
      TEN,
      [
        [1, 2, 3],
        [1, 2, 3, 4],
        [1, 2, 3, 4],
      ],
      {settings: {roles: 'preset'}},
    );
    expect(labels(card(s, 7))[0]).toHaveLength(6);
  });
});
