import {linesAbove, textLines, type GameCard, type RenderContext} from '@boardless/engine';
import {playRandom} from '@boardless/engine/testkit';
import fc from 'fast-check';
import {describe, expect, it} from 'vitest';
import {spyRules, spyUi, type RoleId, type SpyState} from '../src/index.js';
import {ctxFor, dealt, describeAll, PAIR, play, SEVEN, SIX, voteAll, voteOut} from './helpers.js';

/**
 * 誰是臥底 on one card (20261225's 03): what each question shows and says, the same for every side, with every option the
 * seat has on it. How the bot sends and fits it: `apps/bot/test/card.test.ts` and `spy-card.test.ts`.
 */

const card = (s: SpyState, seat: number, ctx?: Partial<RenderContext>): GameCard =>
  spyUi.card!(spyRules.view(s, {seat}), spyRules.prompts(s, seat), {
    ...ctxFor(s.players, 'zh', seat, s.mode),
    ...ctx,
  });
const left = (s: SpyState, seat: number): SpyState =>
  play(s, 'system', spyRules.leave!(s, seat)!).state;
/** The rows of the card's buttons, what there is to pick from first: the bot lays that out. */
const labels = (c: GameCard) =>
  [...(c.choices ? [c.choices] : []), ...(c.rows ?? [])].map((row) => row.map((b) => b.label));

describe('what the card shows', () => {
  it('in person: who speaks and who has spoken, ✅ 說完了 for the speaker alone', () => {
    const s = play(dealt(SIX), {seat: 1}, {type: 'endTurn'}).state;
    expect(card(s, 2)).toEqual({
      title: '🗣️ 輪到你描述｜第 1 輪 2/6',
      table: ['1 小明✓　2 你🗣️　3 小王', '4 Amy　5 Ken　6 小美'],
      advice: '👉 說一句話描述你的詞',
      rows: [[{label: '✅ 說完了', prompt: 'describe', option: 'x', style: 'success'}]],
      chapter: '第 1 輪・🗣️ 描述',
    });
    expect(card(s, 1)).toEqual({
      title: '🕵️ 2 阿華 描述中｜第 1 輪 2/6',
      table: ['1 你✓　2 阿華🗣️　3 小王', '4 Amy　5 Ken　6 小美'],
      chapter: '第 1 輪・🗣️ 描述',
    });
  });

  it('online: what each one said, as it was typed, whose turn it is and who is still to come', () => {
    let s = dealt(SIX, {}, {mode: 'online'});
    s = play(s, {seat: 1}, {type: 'describe', text: '早餐常常會配它'}).state;
    s = play(s, {seat: 2}, {type: 'endTurn'}).state;
    const c = card(s, 3);
    expect(c.table).toEqual([
      '1 小明：早餐常常會配它',
      '2 阿華（跳過）',
      '3 你　🗣️',
      '4 Amy　…',
      '5 Ken　…',
      '6 小美　…',
    ]);
    expect(c.advice).toBe('👉 打一句話描述你的詞');
    expect(labels(c)).toEqual([['⏭️ 跳過']]);
  });

  it('at the vote: the seats and 🙅 to pick from, the ✓ in front, ✅ green once there is a pick', () => {
    const s = describeAll(dealt(SIX));
    const open = card(s, 1);
    expect(open.title).toBe('🗳️ 投票：誰是臥底？｜第 1 輪');
    expect(open.table).toEqual([]); // said out loud: the seats are on the buttons
    expect(open.waits).toEqual([1, 2, 3, 4, 5, 6]);
    expect(labels(open)).toEqual([
      ['2 阿華', '3 小王', '4 Amy', '5 Ken', '6 小美', '🙅 棄票'],
      ['✅ 確定'],
    ]);
    expect(open.rows!.at(-1)![0]).not.toHaveProperty('style');
    const picked = play(s, {seat: 1}, {type: 'vote', target: 3}).state;
    expect(labels(card(picked, 1))[0]!.slice(0, 3)).toEqual(['2 阿華', '✓ 3 小王', '4 Amy']);
    expect(card(picked, 1).rows!.at(-1)![0]).toMatchObject({style: 'success'});
    expect(card(picked, 2)).toEqual(card(s, 2)); // nobody else sees a pick
    const done = play(picked, {seat: 1}, {type: 'confirm'}).state;
    expect(card(done, 1)).toMatchObject({
      title: '🗳️ 投票中｜第 1 輪',
      mine: '✅ 你投 3 小王',
      waits: [2, 3, 4, 5, 6],
    });
    expect(labels(card(done, 1))).toEqual([]);
    expect(card(done, 2).waits).toEqual([2, 3, 4, 5, 6]);
  });

  it('after a vote: who went out and what they were, and who voted for whom while the next round is described', () => {
    let s = voteAll(describeAll(dealt(SEVEN, {blank: true})), {1: 2, 2: 1, 3: 2, 4: 2, 5: 0}).state;
    expect(card(s, 1).table!.slice(0, 2)).toEqual([
      '上一票：2 阿華 出局（平民）',
      '2（1、3、4）　1（2）　🙅（5、6、7）',
    ]);
    // At the next vote, only the outcome: the room is for what was said.
    s = describeAll(s);
    expect(card(s, 1).table).toEqual(['上一票：2 阿華 出局（平民）']);
    // Two rounds on, it is history (📜).
    s = voteAll(s, {}).state;
    expect(card(s, 1).table![0]).toBe('上一票：沒人得票');
    expect(card(s, 1).table!.join('\n')).not.toContain('阿華 出局');
  });

  it('never says a side with the reveal off', () => {
    const s = voteOut(describeAll(dealt(SIX, {reveal: false})), 1, 2).state;
    expect(card(s, 2).table![0]).toBe('上一票：1 小明 出局');
  });

  it('in a PK: who ties, their descriptions alone, and a second tie', () => {
    let s = describeAll(dealt(SIX, {}, {mode: 'online'}), () => '常見');
    s = voteAll(s, {1: 2, 2: 1, 3: 1, 4: 2}).state;
    const [first, second] = s.turns!.order;
    expect(card(s, first!).title).toBe('⚖️ PK：輪到你描述｜第 1 輪 1/2');
    expect(card(s, 6).title).toMatch(/^⚖️ PK：\d \S+ 描述中｜第 1 輪 1\/2$/);
    expect(card(s, 6).table![0]).toBe('上一票：平票，1、2 號 PK');
    expect(
      card(s, 6)
        .table!.slice(-2)
        .map((l) => l.slice(0, 4)),
    ).toEqual(['1 小明', '2 阿華']);
    s = describeAll(s, (seat) => `再說${seat}`);
    expect(labels(card(s, 6))).toEqual([['1 小明', '2 阿華', '🙅 棄票'], ['✅ 確定']]);
    expect(card(s, second!).title).toBe('⚖️ PK 投票中｜第 1 輪');
    s = voteAll(s, {3: 1, 4: 2}).state;
    expect(card(s, 6).table![0]).toBe('上一票：平票，沒人出局');
  });

  it('the 白板’s guess: typed, 🙅 to pass; a wrong one is told to the table', () => {
    let s = describeAll(dealt(SEVEN, {blank: true, blankGuess: true}));
    s = voteOut(s, 7, 1).state;
    expect(card(s, 7)).toMatchObject({
      title: '⬜ 猜出平民的詞就贏｜第 1 輪',
      advice: '👉 打出你猜的詞，只有一次機會',
      rows: [[{label: '🙅 不猜', option: '0'}]],
    });
    expect(card(s, 1).title).toBe('⬜ 7 大雄 是白板，正在猜詞｜第 1 輪');
    s = play(s, {seat: 7}, {type: 'guess', text: '紅茶'}).state;
    expect(card(s, 1).table).toContain('⬜ 白板猜「紅茶」，沒中');
  });

  it('a seat that left, and its side if told', () => {
    const s = left(dealt(SIX), 2);
    expect(card(s, 1).table![0]).toBe('🚪 離開：2 阿華（平民）');
    expect(card(s, 1).table!.slice(1).join('　')).not.toContain('阿華');
  });
});

describe('the result, once it is over', () => {
  const result = (s: SpyState, ctx?: Partial<RenderContext>) =>
    spyUi.result(spyRules.view(s, 'omniscient'), {...ctxFor(s.players, 'zh', 1), ...ctx});

  it('says who won, both words and, when the civilians did, who they were', () => {
    const s = voteOut(describeAll(dealt(SIX)), 3, 1).state;
    expect(result(s)).toEqual({
      title: '🏆 平民贏了！｜第 1 輪',
      table: [
        '臥底：3 小王（豆漿）',
        '平民的詞：牛奶',
        '',
        '🏅 1 你、2 阿華、4 Amy、5 Ken、6 小美',
      ],
    });
    // Whoever left has no part in it.
    const without = voteOut(describeAll(left(dealt(SIX), 2)), 3, 1).state;
    expect(result(without).table.at(-1)).toBe('🏅 1 你、4 Amy、5 Ken、6 小美');
  });

  it('says why the spies won, which the title can’t', () => {
    let s = dealt(SIX);
    for (const seat of [1, 2, 4]) s = voteOut(describeAll(s), seat, 3).state;
    expect(result(s, {me: 3})).toEqual({
      title: '🕵️ 臥底贏了！｜第 3 輪',
      table: ['只剩 3 人，臥底方還有人在', '', '臥底：3 你（豆漿）', '平民的詞：牛奶'],
    });
  });

  it('names the spies and the blank, in both languages, and leaves room for five rows of buttons', () => {
    fc.assert(
      fc.property(
        fc.integer({min: 4, max: 12}),
        fc.string({minLength: 1, maxLength: 24}),
        fc.boolean(),
        (players, seed, blank) => {
          const settings = {
            ...spyRules.settings.defaults(players, 'in_person'),
            blank: blank && players >= 6,
          };
          const s = playRandom(spyRules, {players, seed, settings, content: PAIR})
            .state as SpyState;
          for (const lang of ['zh', 'en'] as const) {
            const {title, table} = result(s, {
              ...ctxFor(players, lang),
              me: undefined,
              seats: ctxFor(players).seats.map((x) => ({...x, name: `N${x.seat}`})),
            });
            const said = (mark: RegExp) =>
              [...(table.find((l) => mark.test(l)) ?? '').matchAll(/(\d+) N\1(?!\d)/g)].map((m) =>
                Number(m[1]),
              );
            const of = (role: RoleId) => s.roles.flatMap((r, i) => (r === role ? [i + 1] : []));
            expect(said(/^(臥底：|Spy: |Spies: )/)).toEqual(of('spy'));
            expect(said(/^(白板：|Blank: )/)).toEqual(of('blank'));
            if (lang === 'en') {
              expect([title, ...table].join('\n').replace(/牛奶|豆漿/g, '')).not.toMatch(/[一-鿿]/);
            }
            expect(textLines([title, '', ...table, '', '…'].join('\n'))).toBeLessThanOrEqual(
              linesAbove(5),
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
    players: fc.integer({min: 4, max: 12}),
    seed: fc.string({minLength: 1, maxLength: 24}),
    mode: fc.constantFrom<'in_person' | 'online'>('in_person', 'online'),
    blank: fc.boolean(),
    reveal: fc.boolean(),
    exileTie: fc.constantFrom<'pk' | 'none'>('pk', 'none'),
  });
  type Game = typeof games extends fc.Arbitrary<infer T> ? T : never;

  const everyState = (g: Game, check: (state: SpyState) => void) =>
    playRandom(spyRules, {
      players: g.players,
      seed: g.seed,
      mode: g.mode,
      content: PAIR,
      timeouts: 0.1,
      settings: {
        ...spyRules.settings.defaults(g.players, g.mode),
        blank: g.blank && g.players >= 6,
        blankGuess: g.blank && g.players >= 6 && g.reveal,
        reveal: g.reveal,
        exileTie: g.exileTie,
      },
      onEvent: (state) => {
        const s = state as SpyState;
        if (s.stage !== 'setup' && s.stage !== 'over') check(s);
      },
    });

  it('has every option the seat has, once each, and nothing else', () => {
    fc.assert(
      fc.property(games, (g) => {
        everyState(g, (s) => {
          for (let seat = 1; seat <= g.players; seat++) {
            const {choices = [], rows = []} = card(s, seat);
            const on = [...choices, ...rows.flat()].map((b) => `${b.prompt}:${b.option}`);
            const has = spyRules
              .prompts(s, seat)
              .flatMap((p) => p.options.map((o) => `${p.key}:${o.arg}`));
            expect([...on].sort()).toEqual([...has].sort());
          }
        });
      }),
      {numRuns: 60},
    );
  });

  it('names each phase over the talk of it', () => {
    const named: Record<string, Set<string>> = {};
    fc.assert(
      fc.property(games, (g) => {
        everyState(g, (s) => {
          const {chapter} = card(s, 1);
          // A round between two events of one move, which nobody sees, has no speaker yet.
          if (chapter === undefined) return;
          const key = [s.stage, s.turns?.kind ?? s.vote?.kind].filter(Boolean).join(' ');
          (named[key] ??= new Set()).add(chapter.replace(/^第 \d+ 輪・/, ''));
        });
      }),
      {numRuns: 150, seed: 1},
    );
    expect(Object.fromEntries(Object.entries(named).map(([k, v]) => [k, [...v].join()]))).toEqual({
      'describe round': '🗣️ 描述',
      'vote round': '🗳️ 投票',
      'describe pk': '⚖️ PK 描述',
      'vote pk': '⚖️ PK 投票',
      guess: '⬜ 白板猜詞',
    });
  });

  it('is the same whatever word the seat holds, and says neither word (S4)', () => {
    fc.assert(
      fc.property(games, (g) => {
        everyState(g, (s) => {
          for (let seat = 1; seat <= g.players; seat++) {
            const view = spyRules.view(s, {seat});
            const prompts = spyRules.prompts(s, seat);
            const ctx = ctxFor(g.players, 'zh', seat, g.mode);
            const mine = spyUi.card!(view, prompts, ctx);
            for (const other of [
              {...view, myWord: '別的詞', amBlank: false},
              {...view, myWord: null, amBlank: true},
            ]) {
              expect(spyUi.card!(other, prompts, ctx)).toEqual(mine);
            }
            expect(JSON.stringify(mine)).not.toMatch(/牛奶|豆漿/);
          }
        });
      }),
      {numRuns: 60},
    );
  });

  it('says the same to every living seat but for "你" and their own turn or vote', () => {
    // A card without its title, its options and its reader: the table as everyone has it.
    const table = (s: SpyState, seat: number) => {
      const {name} = ctxFor(s.players).seats[seat - 1]!;
      const {table: lines = [], waits, chapter} = card(s, seat);
      return {
        lines: lines.map((l) => l.replaceAll(`${seat} 你`, `${seat} ${name}`)),
        waits,
        chapter,
      };
    };
    fc.assert(
      fc.property(games, (g) => {
        everyState(g, (s) => {
          const living = s.alive.flatMap((alive, i) => (alive ? [i + 1] : []));
          const first = table(s, living[0]!);
          for (const seat of living.slice(1)) expect(table(s, seat)).toEqual(first);
        });
      }),
      {numRuns: 60},
    );
  });

  it('has a first line that fits a line of the phone, and no Chinese in English but what players wrote', () => {
    const roles: RoleId[] = SEVEN;
    const plain = (seat: number): Partial<RenderContext> => ({
      lang: 'en',
      seats: ctxFor(7, 'en', seat).seats.map((x) => ({...x, name: `P${x.seat}`})),
    });
    const seen: SpyState[] = [];
    let s = dealt(roles, {blank: true, blankGuess: true}, {mode: 'online'});
    const step = (next: SpyState) => seen.push((s = next));
    step(play(s, {seat: 1}, {type: 'endTurn'}).state);
    step(describeAll(s, () => 'hm'));
    const picked = play(s, {seat: 1}, {type: 'vote', target: 2}).state;
    seen.push(picked, play(picked, {seat: 1}, {type: 'confirm'}).state);
    step(left(s, 6));
    step(voteOut(s, 7, 1).state);
    step(play(s, {seat: 7}, {type: 'guess', text: 'tea'}).state);
    for (const state of seen) {
      for (let seat = 1; seat <= 7; seat++) {
        const en = card(state, seat, plain(seat));
        expect(JSON.stringify(en)).not.toMatch(/\p{Script=Han}/u);
        for (const c of [en, card(state, seat)]) expect(textLines(c.title)).toBe(1);
      }
    }
  });
});
