import {linesAbove, textLines, type GameCard, type RenderContext} from '@boardless/engine';
import {playRandom} from '@boardless/engine/testkit';
import fc from 'fast-check';
import {describe, expect, it} from 'vitest';
import {werewolfGame, werewolfRules, werewolfUi, type RoleId} from '../src/index.js';
import type {WerewolfState} from '../src/rules.js';
import type {WerewolfSettings} from '../src/settings.js';
import type {WerewolfView} from '../src/view.js';
import {
  castAt,
  confirmAt,
  chooseAt,
  ctxFor,
  dawn,
  dealt,
  endSpeeches,
  enlist,
  night,
  NINE,
  passSteps,
  pickAt,
  play,
  TWELVE,
  voteAll,
} from './helpers.js';
import {gameArb} from './random.js';

/**
 * 狼人殺 on one card (20261225's 03): what each question shows and says, the same for every role, with every option the
 * seat has on it. How the bot sends and fits it: `apps/bot/test/card.test.ts` and `werewolf-card.test.ts`.
 */

const card = (s: WerewolfState, seat: number, ctx?: Partial<RenderContext>): GameCard =>
  werewolfUi.card!(werewolfRules.view(s, {seat}), werewolfRules.prompts(s, seat), {
    ...ctxFor(s.players, 'zh', seat),
    ...ctx,
  });
const rowsOf = (c: GameCard) => (c.rows ?? []).map((row) => row.map((b) => b.label));
const choicesOf = (c: GameCard) => (c.choices ?? []).map((b) => b.label);
const living = (s: WerewolfState) => s.alive.flatMap((a, i) => (a ? [i + 1] : []));
const lapse = (s: WerewolfState, by: 'timeout' | 'skip' = 'timeout') =>
  play(s, by === 'skip' ? 'host' : 'system', {type: by, phase: werewolfRules.phase(s)}).state;
const IN_PERSON = {decoys: true} as const;
/** The first day's speeches at nine seats, 4 killed in the night (its last words over), or nobody. */
const speeches = (settings: Partial<WerewolfSettings> = {}, kill = 4, roles: RoleId[] = NINE) =>
  passSteps(night(dealt(roles, settings), {kill}).state);
const vote = (settings: Partial<WerewolfSettings> = {}, kill = 4, roles: RoleId[] = NINE) =>
  endSpeeches(speeches(settings, kill, roles));

describe('the card at night', () => {
  it('is the same for every living player in person, whatever their role: what a pick does is behind 👁', () => {
    const s = dealt(NINE, IN_PERSON);
    expect(card(s, 4)).toEqual({
      title: '🌙 第 1 夜',
      table: ['🐺 狼人還在選…'],
      advice: '👉 每人都選一個，再按 ✅（看 👁）',
      choices: [
        '1 小明',
        '2 阿華',
        '3 小王',
        '4 你',
        '5 Ken',
        '6 小美',
        '7 大雄',
        '8 Lulu',
        '9 阿土',
      ].map((label, i) => ({label, prompt: 'night', option: String(i + 1)})),
      rows: [
        [
          {label: '🙅 不選', prompt: 'night', option: '0'},
          {label: '✅ 確定', prompt: 'night', option: 'ok'},
        ],
      ],
      chapter: '第 1 夜',
    });
    const plain = (seat: number) => ({
      ...card(s, seat),
      choices: choicesOf(card(s, seat)).map((x) => x.replace(/ .*/, '')),
    });
    for (const seat of living(s)) expect(plain(seat)).toEqual(plain(4));
  });

  it('ticks a pick until ✅, then names nobody and keeps every button where it was (F6)', () => {
    const before = card(dealt(NINE, IN_PERSON), 7);
    const picked = chooseAt(dealt(NINE, IN_PERSON), 7, 4).state;
    expect(choicesOf(card(picked, 7))[3]).toBe('✓ 4 Amy');
    expect(card(picked, 7).rows![0]![1]).toMatchObject({label: '✅ 確定', style: 'success'});
    const none = card(chooseAt(dealt(NINE, IN_PERSON), 7, 0).state, 7);
    expect(rowsOf(none)).toEqual([['✓ 不選', '✅ 確定']]);
    const sure = card(confirmAt(picked, 7).state, 7);
    expect(sure.advice).toBe('✅ 選好了，繼續看著手機');
    expect(sure.choices).toEqual(before.choices);
    expect(sure.rows).toEqual([
      [
        {label: '🙅 不選', prompt: 'night', option: '0'},
        {label: '✅ 已確定', prompt: 'night', option: 'ok'},
      ],
    ]);
    expect(sure.table).toEqual(before.table);
  });

  it('never says whom it waits for, only — like a narrator — whether the wolves have decided', () => {
    let s = dealt(NINE, IN_PERSON);
    for (const seat of living(s)) expect(card(s, seat)).not.toHaveProperty('waits');
    for (const wolf of [7, 8, 9]) s = pickAt(s, wolf, 4).state;
    for (const seat of living(s)) {
      expect(card(s, seat).table).toEqual(['🐺 狼人決定了']);
      expect(card(s, seat)).not.toHaveProperty('waits');
    }
  });

  it('names the step of a two-part night, the same for everyone who is on it (Q27)', () => {
    let s = dealt(NINE, {...IN_PERSON, twoPart: true});
    expect(card(s, 5).title).toBe('🌙 第 1 夜・第 1/3 步');
    s = pickAt(s, 5, 7).state;
    expect(card(s, 5).title).toBe('🌙 第 1 夜・第 1/3 步');
    for (const seat of [1, 2, 3, 4, 6]) s = pickAt(s, seat, 7).state;
    for (const wolf of [7, 8, 9]) s = pickAt(s, wolf, 4).state;
    for (const seat of living(s)) {
      expect(card(s, seat).title).toBe('🌙 第 1 夜・第 2/3 步');
      expect(card(s, seat).advice).toBe('👉 每人都選一個，再按 ✅（看 👁）');
    }
    s = pickAt(s, 5, 0).state;
    expect(card(s, 5).title).toBe('🌙 第 1 夜・第 3/3 步');
    s = pickAt(s, 5, 0).state;
    expect(card(s, 5).title).toBe('🌙 第 1 夜・3 步都好了 ✅');
    expect(card(s, 5, {lang: 'en'}).title).toBe('🌙 Night 1 · all 3 steps ✅');
  });

  it('asks online only who can act, and leaves no button once they have', () => {
    const online = {mode: 'online'} as const;
    let s = dealt(NINE);
    expect(card(s, 1, online).advice).toBe('👉 選一個人，再按 ✅（看 👁）');
    // A villager, and the witch until the wolves have decided.
    for (const seat of [2, 4]) {
      expect(card(s, seat, online)).toEqual({
        title: '🌙 第 1 夜',
        table: ['🐺 狼人還在選…'],
        advice: '等天亮…',
        chapter: '第 1 夜',
      });
    }
    s = pickAt(s, 1, 7).state;
    expect(card(s, 1, online)).toEqual({
      title: '🌙 第 1 夜',
      table: ['🐺 狼人還在選…'],
      advice: '✅ 選好了，等天亮',
      chapter: '第 1 夜',
    });
    for (const wolf of [7, 8, 9]) s = pickAt(s, wolf, 4).state;
    expect(choicesOf(card(s, 2, online))).toHaveLength(9);
  });

  it('keeps the day before in sight, and marks a dead seat out: its phone stays silent', () => {
    const s = voteAll(vote(IN_PERSON), {1: 7, 2: 7, 3: 5, 5: 7, 6: 7, 7: 5, 8: 5}).state;
    const n = passSteps(s);
    expect(n.stage).toBe('night');
    expect(card(n, 1).table).toEqual([
      '活著 7/9　💀 4、7',
      '🌙 昨晚 4 Amy 出局',
      '🗳️ 7 大雄 被放逐',
      '7 號（1、2、5、6）　5 號（3、7、8）',
      '棄票 9',
      '🐺 狼人還在選…',
    ]);
    expect(card(n, 4)).toEqual({
      title: '🌙 第 2 夜',
      table: card(n, 1).table!.map((x) => x.replace('4 Amy', '4 你')),
      advice: '等天亮…',
      chapter: '第 2 夜',
      out: true,
    });
    expect(card(n, 1)).not.toHaveProperty('out');
  });
});

describe('the card by day', () => {
  const online = {mode: 'online'} as const;

  it('says who speaks and who is next, to the speaker how to end it', () => {
    const s = speeches();
    const [speaker, second, third, fourth] = s.speeches!.order as [number, number, number, number];
    expect(speaker).toBe(5);
    const mine = card(s, speaker);
    expect(mine).toMatchObject({
      title: '🗣️ 輪到你發言｜第 1 天',
      table: [
        '活著 8/9　💀 4',
        '🌙 昨晚 4 Amy 出局',
        `1/8　接著 ${second}、${third}、${fourth} 號`,
      ],
      chapter: '第 1 天・🗣️ 白天發言',
    });
    expect(mine).not.toHaveProperty('advice');
    expect(rowsOf(mine)).toEqual([['⏭️ 說完了'], ['⚡ 發動技能']]);
    expect(card(s, speaker, online).advice).toBe('👉 打字就是發言，說完按 ⏭️');
    expect(card(s, 1).title).toBe('🗣️ 5 Ken 發言中｜第 1 天');
    expect(rowsOf(card(s, 1))).toEqual([['⚡ 發動技能']]);
    // The dead have no ability to use.
    expect(rowsOf(card(s, 4))).toEqual([]);
  });

  it('asks for a vote, and then says the reader’s own and how many are still missing', () => {
    let s = vote();
    expect(card(s, 1)).toMatchObject({
      title: '🗳️ 投票：放逐誰？｜第 1 天',
      waits: [1, 2, 3, 5, 6, 7, 8, 9],
    });
    expect(choicesOf(card(s, 1))[0]).toBe('1 你');
    expect(rowsOf(card(s, 1))).toEqual([['🙅 棄票', '✅ 確定']]);
    s = play(s, {seat: 1}, {type: 'vote', target: 7}).state;
    // A pick is the voter's alone until ✅, and says so by its tick.
    expect(choicesOf(card(s, 1))[5]).toBe('✓ 7 大雄');
    expect(card(s, 1)).not.toHaveProperty('mine');
    expect(card(s, 2).waits).toContain(1);
    s = play(s, {seat: 1}, {type: 'confirm'}).state;
    expect(card(s, 1)).toMatchObject({
      title: '🗳️ 放逐投票中｜第 1 天',
      mine: '✅ 你投 7 大雄',
      waits: [2, 3, 5, 6, 7, 8, 9],
    });
    expect(card(s, 1)).not.toHaveProperty('choices');
    expect(card(castAt(s, 2, 0).state, 2).mine).toBe('✅ 你棄票');
    // The dead see the same table, and no button.
    expect(card(s, 4)).toMatchObject({title: '🗳️ 放逐投票中｜第 1 天', out: true});
    expect(card(s, 4)).not.toHaveProperty('rows');
  });

  it('shows a tie seat by seat while the PK goes on, and whose ballot the clock cast', () => {
    let s = vote();
    s = voteAll(s, {1: 7, 2: 7, 3: 5, 5: 7, 6: 5, 7: 5, 8: 0}).state;
    expect(s.speeches!.kind).toBe('pk');
    const [first, second] = s.speeches!.order as [number, number];
    expect(card(s, first).title).toBe('⚖️ 輪到你 PK 發言｜第 1 天');
    expect(card(s, second).title).toMatch(/^⚖️ \d \S+ 發言中｜第 1 天$/);
    const told = ['🗳️ 5 Ken、7 大雄 平票，進 PK', '5 號（3、6、7）　7 號（1、2、5）', '棄票 8、9'];
    expect(card(s, 1).table!.slice(2, 5)).toEqual(told);
    s = endSpeeches(s);
    expect(card(s, 1).title).toBe('⚖️ PK 投票：放逐誰？｜第 1 天');
    expect(choicesOf(card(s, 1))).toEqual(['5 Ken', '7 大雄']);
    expect(card(s, 1).table!.slice(2, 5)).toEqual(told);
    // 1 confirms, 2 only picks, and nobody else votes: the clock.
    s = castAt(s, 1, 7).state;
    s = lapse(play(s, {seat: 2}, {type: 'vote', target: 7}).state);
    expect(card(s, 1).table!.slice(2)).toEqual([
      '🗳️ 5 Ken、7 大雄 平票，進 PK',
      '⚖️ 7 大雄 被放逐',
      '7 號（1、2）　⏰ 3、6、8、9 沒投',
      '⏰ 2 沒按 ✅',
    ]);
  });

  it('gives every dead player the same step (F10), 💥 beside ⏭️ once they aim', () => {
    // 3 the hunter, 4 a villager: both killed on the first night at two tables.
    const at = (seat: number) => night(dealt(NINE), {kill: seat}).state;
    const [hunter, villager] = [at(3), at(4)];
    const plain = (s: WerewolfState, seat: number) => ({
      ...card(s, seat),
      table: undefined,
      choices: undefined,
    });
    expect(plain(hunter, 3)).toEqual(plain(villager, 4));
    expect(card(villager, 4)).toMatchObject({
      title: '💀 你出局了，說遺言吧｜第 1 天',
      advice: '👉 有技能就點一個人，沒有按 ⏭️',
    });
    expect(card(villager, 4, online).advice).toBe('👉 打字就是遺言；有技能就點人');
    expect(card(villager, 1).title).toBe('💀 4 Amy 說遺言｜第 1 天');
    expect(rowsOf(card(villager, 4))).toEqual([['⏭️ 結束']]);
    for (const [s, seat] of [
      [hunter, 3],
      [villager, 4],
    ] as const) {
      const aimed = play(s, {seat}, {type: 'aim', target: 7}).state;
      expect(rowsOf(card(aimed, seat))).toEqual([['⏭️ 結束', '💥 帶走 7 號']]);
      expect(choicesOf(card(aimed, seat))).toContain('✓ 7 大雄');
    }
    const shot = play(
      play(hunter, {seat: 3}, {type: 'aim', target: 7}).state,
      {seat: 3},
      {
        type: 'shoot',
      },
    ).state;
    expect(card(shot, 1)).toMatchObject({
      title: '💀 7 大雄 說遺言｜第 1 天',
      table: ['活著 7/9　💀 3、7', '🌙 昨晚 3 小王 出局', '💥 3 小王（獵人）帶走 7 大雄'],
    });
    // A death without last words: the step is there all the same, for the ability nobody else knows of.
    const silent = night(dealt(NINE, {lastWords: 'never'}), {kill: 4}).state;
    expect(card(silent, 1)).toMatchObject({
      title: '💀 4 Amy 出局了｜第 1 天',
      table: ['活著 8/9　💀 4', '🌙 昨晚 4 Amy 出局', '沒有遺言；有技能的話，現在用'],
    });
    expect(card(silent, 4).title).toBe('💀 你出局了，沒有遺言｜第 1 天');
  });

  it('shows the idiot’s card, and the idiot votes no more', () => {
    const s = voteAll(vote({}, 5, TWELVE), {1: 4, 2: 4, 3: 4}).state;
    const n = passSteps(s);
    expect(card(n, 1).table!.slice(0, 4)).toEqual([
      '活著 11/12　💀 5　🃏 4 白痴',
      '🌙 昨晚 5 Ken 出局',
      '🗳️ 4 Amy 是白痴，留下來',
      '4 號（1、2、3）',
    ]);
  });

  it('tells a night the host cut short, a seat that left, and one the host took out', () => {
    const roles: RoleId[] = NINE;
    let s = dealt(roles);
    for (const wolf of [7, 8, 9]) s = pickAt(s, wolf, 0).state;
    s = lapse(s, 'skip');
    s = dawn(s).state;
    expect(card(s, 1).table![1]).toBe('🌙 昨晚平安夜（⏭️ 房主略過）');
    s = play(s, 'system', {type: 'left', seat: 9}).state;
    expect(card(s, 1).table![0]).toBe('活著 9/9　🚪 9');
    s = play(s, 'host', {type: 'remove', seat: 9}).state;
    expect(card(s, 1).table!.slice(0, 3)).toEqual([
      '活著 8/9　💀 9',
      '🌙 昨晚平安夜（⏭️ 房主略過）',
      '🚪 9 阿土 離開，算出局',
    ]);
  });
});

describe('the card in the sheriff election', () => {
  const SHERIFF = {sheriff: true} as const;
  const election = (runs: number[], settings: Partial<WerewolfSettings> = {}) =>
    enlist(night(dealt(NINE, {...SHERIFF, ...settings}), {kill: 4}).state, runs);
  const HELD = '🌙 昨晚的死訊，選完警長再公布';

  it('asks every living player alike whether they run, the night’s dead too', () => {
    let s = night(dealt(NINE, SHERIFF), {kill: 4}).state;
    for (const seat of living(s)) expect(card(s, seat)).toEqual(card(s, 1));
    expect(card(s, 4)).toMatchObject({
      title: '⭐ 要競選警長嗎？｜第 1 天',
      table: ['競選的人輪流發言，其他人投票', '警長的一票算 1.5 票', HELD],
      waits: [1, 2, 3, 4, 5, 6, 7, 8, 9],
    });
    expect(rowsOf(card(s, 4))).toEqual([['🙋 上警', '🙅 不上警'], ['✅ 確定'], ['⚡ 發動技能']]);
    s = play(s, {seat: 4}, {type: 'run', run: true}).state;
    expect(rowsOf(card(s, 4))[0]).toEqual(['✓ 上警', '🙅 不上警']);
    s = play(s, {seat: 4}, {type: 'confirm'}).state;
    expect(card(s, 4)).toMatchObject({title: '⭐ 競選警長｜第 1 天', mine: '✅ 你要競選'});
    expect(rowsOf(card(s, 4))).toEqual([['⚡ 發動技能']]);
    // Who has decided is public; what, not yet.
    expect(card(s, 1).waits).not.toContain(4);
    expect(JSON.stringify(card(s, 1))).not.toContain('Amy');
  });

  it('lets a candidate withdraw without moving a button under their finger', () => {
    let s = election([1, 4, 7]);
    const [speaker, other] = s.speeches!.order as [number, number, number];
    expect(card(s, speaker).title).toBe('⭐ 輪到你競選發言｜第 1 天');
    expect(card(s, speaker).table!.slice(1)).toEqual([
      '競選：1、4、7 號',
      '退水：無',
      HELD,
      `1/3　接著 ${other} 號`,
    ]);
    expect(rowsOf(card(s, speaker))).toEqual([['⏭️ 說完了'], ['🏳️ 退水'], ['⚡ 發動技能']]);
    expect(rowsOf(card(s, other))).toEqual([['🏳️ 退水'], ['⚡ 發動技能']]);
    expect(rowsOf(card(s, 2))).toEqual([['⚡ 發動技能']]);
    const leaving = play(s, {seat: speaker}, {type: 'leave'}).state;
    // From the bottom, where the screen holds the card: ↩️ stands where 🏳️ was, and ✅ above everything.
    expect(rowsOf(card(leaving, speaker))).toEqual([
      ['✅ 確定退水'],
      ['⏭️ 說完了'],
      ['↩️ 不退了'],
      ['⚡ 發動技能'],
    ]);
    expect(card(leaving, speaker).advice).toBe('👉 退水後不能再競選，也不能投票');
    const before = card(s, 2).table!;
    s = play(s, {seat: other}, {type: 'leave'}).state;
    s = play(s, {seat: other}, {type: 'confirm'}).state;
    // For everyone else one line changes, and none comes or goes.
    expect(card(s, 2).table).toHaveLength(before.length);
    expect(card(s, 2).table![2]).toBe(`退水：${other} 號`);
  });

  it('holds the vote and its PK, tells the result seat by seat, then the night', () => {
    let s = endSpeeches(election([1, 7]));
    expect(card(s, 2).title).toBe('⭐ 投票：選誰當警長？｜第 1 天');
    expect(choicesOf(card(s, 2))).toEqual(['1 小明', '7 大雄']);
    expect(rowsOf(card(s, 2))).toEqual([['🙅 棄票', '✅ 確定'], ['⚡ 發動技能']]);
    // A candidate has no vote.
    expect(card(s, 1).title).toBe('⭐ 警長投票中｜第 1 天');
    s = voteAll(s, {2: 1, 3: 7}).state;
    expect(s.speeches!.kind).toBe('sheriffPk');
    expect(card(s, 2).table!.slice(1, 4)).toEqual([
      '⭐ 1 小明、7 大雄 平票，進 PK',
      '1 號（2）　7 號（3）',
      '棄票 4、5、6、8、9',
    ]);
    s = endSpeeches(s);
    expect(card(s, 2).title).toBe('⭐ PK 投票：誰當警長？｜第 1 天');
    s = voteAll(s, {2: 1, 3: 1, 4: 7}).state;
    s = passSteps(s);
    expect(s.stage).toBe('direction');
    expect(card(s, 2)).toMatchObject({
      title: '⭐ 1 小明 選順序｜第 1 天',
      table: [
        '活著 8/9　⭐ 1 小明　💀 4',
        '⭐ 1 小明 當選警長',
        '1 號（2、3）　7 號（4）',
        '棄票 5、6、8、9',
        '🌙 昨晚 4 Amy 出局',
      ],
    });
    expect(card(s, 1).title).toBe('⭐ 發言從誰開始？｜第 1 天');
    expect(rowsOf(card(s, 1))).toEqual([['➡️ 5 Ken（順時針）'], ['⬅️ 3 小王（逆時針）']]);
  });

  it('has the day’s last three pieces of news, and the last two in the night after; 📜 has the rest', () => {
    // 3, the hunter, is elected, dies that night, hands the badge to 2 and shoots 7.
    let s = enlist(night(dealt(NINE, SHERIFF), {kill: 3}).state, [3]);
    s = play(
      play(s, {seat: 3}, {type: 'badge', target: 2}).state,
      {seat: 3},
      {type: 'confirm'},
    ).state;
    s = play(play(s, {seat: 3}, {type: 'aim', target: 7}).state, {seat: 3}, {type: 'shoot'}).state;
    const news = ['⭐ 3 小王 把警徽給 2 阿華', '💥 3 小王（獵人）帶走 7 大雄'];
    expect(card(s, 1).table!.slice(1, 4)).toEqual(['🌙 昨晚 3 小王 出局', ...news]);
    expect(JSON.stringify(card(s, 1))).not.toContain('只有 3 小王 競選');
    s = play(passSteps(s), {seat: 2}, {type: 'direction', dir: 'cw'}).state;
    s = play(s, {seat: 8}, {type: 'boom'}).state;
    s = passSteps(s);
    expect(s.stage).toBe('night');
    expect(card(s, 1).table!.slice(1)).toEqual([
      '💥 3 小王（獵人）帶走 7 大雄',
      '💥 8 Lulu 自爆，是狼人',
      '🐺 狼人還在選…',
    ]);
  });

  it('counts the sheriff 1.5, and lets them pass the badge on or tear it', () => {
    let s = passSteps(voteAll(endSpeeches(election([1, 7])), {2: 1, 3: 1}).state);
    s = endSpeeches(play(s, {seat: 1}, {type: 'direction', dir: 'cw'}).state);
    expect(card(s, 1).advice).toBe('⭐ 你是警長，你的票算 1.5 票');
    expect(card(s, 2)).not.toHaveProperty('advice');
    s = voteAll(s, {1: 7, 2: 1, 3: 1, 5: 7, 6: 1}).state;
    expect(s.stage).toBe('badge');
    expect(card(s, 2).table!.slice(-3)).toEqual(
      ['🌙 昨晚 4 Amy 出局', '🗳️ 1 小明 被放逐', '1 號（2、3、6）　7 號（1⭐、5）']
        .concat('棄票 7、8、9')
        .slice(-3),
    );
    expect(card(s, 1).title).toBe('⭐ 警徽交給誰？｜第 1 天');
    expect(rowsOf(card(s, 1))).toEqual([['🗑️ 撕掉', '✅ 確定']]);
    expect(card(s, 2).title).toBe('⭐ 1 小明 交警徽｜第 1 天');
    const passed = play(s, {seat: 1}, {type: 'badge', target: 2}).state;
    expect(choicesOf(card(passed, 1))[0]).toBe('✓ 2 阿華');
    expect(card(play(passed, {seat: 1}, {type: 'confirm'}).state, 2).table!.at(-1)).toBe(
      '⭐ 1 小明 把警徽給 2 你',
    );
    expect(card(lapse(s), 2).table!.at(-1)).toBe('⭐ ⏰ 1 小明 撕掉警徽');
  });
});

describe('⚡ on the card', () => {
  /** 1 seer, 2 witch, 3 knight, 4–6 villagers, 7–8 werewolves, 9 the white wolf king. */
  const KNIGHT: RoleId[] = NINE.with(2, 'knight').with(8, 'whiteWolf');
  const arm = (s: WerewolfState, seat: number) =>
    play(s, {seat}, {type: 'ability', open: true}).state;

  it('is on every living player’s card alike, and opens with ↩️ exactly where it was', () => {
    const s = speeches({}, 4, KNIGHT);
    for (const seat of living(s)) expect(rowsOf(card(s, seat)).at(-1)).toEqual(['⚡ 發動技能']);
    // 5, a villager, speaks: the way to end the speech stays where it was.
    expect(rowsOf(card(arm(s, 5), 5))).toEqual([['⏭️ 說完了'], ['↩️ 返回']]);
    expect(card(arm(s, 5), 5).advice).toBe('⚡ 你沒有白天能用的技能');
    // The table stays as it was too.
    expect(card(arm(s, 7), 7).table).toEqual(card(s, 7).table);
    expect(rowsOf(card(arm(s, 7), 7))).toEqual([['💥 自爆'], ['↩️ 返回']]);
    expect(card(arm(s, 7), 7).advice).toBe('💥 自爆：馬上出局，沒有遺言，天黑');
    expect(card(arm(s, 9), 9).advice).toBe('💥 自爆後再選一人帶走，然後天黑');
    expect(choicesOf(card(arm(s, 3), 3))).toEqual(
      [1, 2, 5, 6, 7, 8, 9].map((x) => `⚔️ ${x} ${ctxFor(9).seats[x - 1]!.name}`),
    );
    expect(rowsOf(card(arm(s, 3), 3))).toEqual([['↩️ 返回']]);
  });

  it('tells a self-destruct and a duel both ways', () => {
    const s = speeches({}, 4, KNIGHT);
    const told = (x: WerewolfState) => card(x, 1).table!.filter((l) => /^[💥⚔]/u.test(l));
    expect(told(play(s, {seat: 7}, {type: 'boom'}).state)).toEqual(['💥 7 大雄 自爆，是狼人']);
    expect(told(play(s, {seat: 3}, {type: 'duel', target: 7}).state)).toEqual([
      '⚔️ 騎士 3 小王 決鬥 7 大雄：狼人，出局',
    ]);
    const lost = play(s, {seat: 3}, {type: 'duel', target: 5}).state;
    expect(told(lost)).toEqual(['⚔️ 騎士 3 小王 決鬥 5 Ken：好人，騎士出局']);
    const won = play(s, {seat: 3}, {type: 'duel', target: 7}).state;
    expect(card(won, 1).table![0]).toBe('活著 7/9　💀 4、7　🃏 3 騎士');
  });
});

describe('the result, once it is over', () => {
  const result = (s: WerewolfState, ctx?: Partial<RenderContext>) =>
    werewolfUi.result(werewolfRules.view(s, 'omniscient'), {...ctxFor(s.players, 'zh', 1), ...ctx});

  it('says who won, when, and who was what: the wolves, the gods, the villagers', () => {
    const over = werewolfRules.evolve(speeches(), {
      type: 'GameOver',
      winner: 'good',
      reason: 'wolves_dead',
    });
    expect(result(over)).toEqual({
      title: '🏆 好人贏了！｜第 1 天',
      table: [
        '🐺 狼人 7 大雄、8 Lulu、9 阿土',
        '預言家 1 你・女巫 2 阿華・獵人 3 小王',
        '平民 4 Amy、5 Ken、6 小美',
      ],
    });
  });

  it('says why the wolves won, which the title can’t', () => {
    const over = werewolfRules.evolve(dealt(NINE), {
      type: 'GameOver',
      winner: 'wolves',
      reason: 'gods_dead',
    });
    expect(result(over)).toMatchObject({
      title: '🐺 狼人贏了！｜第 1 夜',
      table: ['神職全數出局', '', expect.any(String), expect.any(String), expect.any(String)],
    });
  });

  it('names every seat once, in both languages, and leaves room for four rows of buttons', () => {
    fc.assert(
      fc.property(gameArb, (g) => {
        const s = playRandom(werewolfGame, {...g, settings: {...g.settings}})
          .state as WerewolfState;
        for (const lang of ['zh', 'en'] as const) {
          const {title, table} = result(s, {
            ...ctxFor(g.players, lang),
            me: undefined,
            seats: ctxFor(g.players).seats.map((x) => ({...x, name: `N${x.seat}`})),
          });
          const named = [...table.join('\n').matchAll(/(\d+) N\1(?!\d)/g)].map((m) => Number(m[1]));
          expect(named.sort((a, b) => a - b)).toEqual(ctxFor(g.players).seats.map((x) => x.seat));
          expect(table).not.toContain(undefined);
          if (lang === 'en') expect([title, ...table].join('\n')).not.toMatch(/[一-鿿]/);
          expect(textLines([title, '', ...table, '', '…'].join('\n'))).toBeLessThanOrEqual(
            linesAbove(4),
          );
        }
      }),
      {numRuns: 60},
    );
  });
});

describe('the card at every step of random games', () => {
  type Game = typeof gameArb extends fc.Arbitrary<infer T> ? T : never;
  /** After every event but those inside one dispatch, which nobody sees. */
  const everyState = (
    g: Game,
    check: (state: WerewolfState) => void,
    settings: Partial<WerewolfSettings> = {},
  ) => {
    playRandom(werewolfGame, {
      players: g.players,
      settings: {...g.settings, ...settings},
      seed: g.seed,
      timeouts: 0.1,
      onEvent: (state) => {
        const s = state as WerewolfState;
        if (s.stage !== 'day' && s.stage !== 'setup' && s.stage !== 'over') check(s);
      },
    });
  };
  const seatsOf = (g: Game) => Array.from({length: g.players}, (_, i) => i + 1);

  it('has every option the seat has, once each, and nothing else', () => {
    const stages = new Set<string>();
    fc.assert(
      fc.property(gameArb, (g) => {
        everyState(g, (s) => {
          stages.add(s.stage);
          for (const seat of seatsOf(g)) {
            const {choices = [], rows = []} = card(s, seat);
            const on = [...choices, ...rows.flat()].map((b) => `${b.prompt}:${b.option}`);
            const has = werewolfRules
              .prompts(s, seat)
              .flatMap((p) => p.options.map((o) => `${p.key}:${o.arg}`));
            expect([...on].sort()).toEqual([...has].sort());
          }
        });
      }),
      {numRuns: 80},
    );
    expect([...stages].sort()).toEqual([
      'badge',
      'death',
      'direction',
      'enlist',
      'night',
      'speech',
      'vote',
    ]);
  });

  it('names each phase over the talk of it, the election’s apart from the day’s', () => {
    const named: Record<string, Set<string>> = {};
    fc.assert(
      fc.property(gameArb, (g) => {
        everyState(g, (s) => {
          const kind =
            (s.stage === 'speech' && s.speeches?.kind) || (s.stage === 'vote' && s.vote?.kind);
          const words = s.stage === 'death' ? (s.step!.lastWords ? 'words' : 'none') : kind;
          const key = [s.stage, words].filter(Boolean).join(' ');
          (named[key] ??= new Set()).add(card(s, 1).chapter!.replace(/^第 \d+ [天夜]・?/, ''));
        });
      }),
      {numRuns: 150, seed: 1},
    );
    expect(Object.fromEntries(Object.entries(named).map(([k, v]) => [k, [...v].join()]))).toEqual({
      night: '',
      enlist: '⭐ 競選警長',
      'speech sheriff': '⭐ 競選警長',
      'vote sheriff': '⭐ 競選警長',
      'speech sheriffPk': '⭐ 警長 PK',
      'vote sheriffPk': '⭐ 警長 PK',
      direction: '🗣️ 白天發言',
      'speech day': '🗣️ 白天發言',
      'vote day': '🗳️ 放逐投票',
      'speech pk': '⚖️ 放逐 PK',
      'vote pk': '⚖️ 放逐 PK',
      'death words': '💀 遺言',
      'death none': '💀 出局',
      badge: '⭐ 警徽',
    });
  });

  it('is the same whatever the seat’s role and whatever it knows (S4)', () => {
    const blind: Partial<WerewolfView> = {
      task: null,
      pack: null,
      packPicks: null,
      kill: null,
      checks: null,
      potions: null,
      witchTurn: false,
      witchAsks: null,
      witchDone: null,
      guardLast: null,
      ability: null,
      witchSaving: null,
      myNightPick: null,
      deadSight: null,
    };
    fc.assert(
      fc.property(gameArb, (g) => {
        everyState(g, (s) => {
          for (const seat of seatsOf(g)) {
            const view = werewolfRules.view(s, {seat});
            const prompts = werewolfRules.prompts(s, seat);
            const ctx = ctxFor(g.players, 'zh', seat);
            const mine = werewolfUi.card!(view, prompts, ctx);
            for (const other of [
              {...view, ...blind, myRole: 'villager' as const, myTeam: 'good' as const},
              {...view, ...blind, myRole: 'wolf' as const, myTeam: 'wolves' as const},
            ]) {
              expect(werewolfUi.card!(other, prompts, ctx)).toEqual(mine);
            }
          }
        });
      }),
      {numRuns: 40},
    );
  });

  it('has the same words and buttons for every living player at the same moment, by night and by day', () => {
    /** A seat's card with its own name put back, its facts on one line, and the ticks of its own picks off. */
    const plain = (s: WerewolfState, seat: number): string => {
      const {name} = ctxFor(s.players).seats[seat - 1]!;
      const mine = card(s, seat);
      return JSON.stringify({...mine, table: mine.table?.join('　')})
        .replaceAll(`${seat} 你`, `${seat} ${name}`)
        .replaceAll('✓ ', '')
        .replaceAll('🙅 ', '')
        .replaceAll('🙋 ', '')
        .replaceAll(',"style":"success"', '');
    };
    fc.assert(
      fc.property(gameArb, (g) => {
        everyState(
          g,
          (s) => {
            // At night by how far they are, which their own taps decide; by day only who is asked nothing.
            const alike = new Map<string, string>();
            for (const seat of living(s)) {
              const view = werewolfRules.view(s, {seat});
              const open = werewolfRules
                .prompts(s, seat)
                .some((p) => p.options.some((o) => !o.aside));
              if (s.stage !== 'night' && s.stage !== 'enlist' && open) continue;
              if (s.stage !== 'night' && (view.myVoteConfirmed || view.myRunConfirmed)) continue;
              const at = `${view.nightAnswered}:${view.myConfirmed}`;
              const first = alike.get(at);
              if (first === undefined) alike.set(at, plain(s, seat));
              else expect(plain(s, seat)).toBe(first);
            }
          },
          {decoys: true},
        );
      }),
      {numRuns: 60},
    );
  });

  it('has the same table on every card, dead or alive, but for "你"', () => {
    const table = (s: WerewolfState, seat: number) => {
      const {name} = ctxFor(s.players).seats[seat - 1]!;
      const {table: lines = [], waits, chapter} = card(s, seat);
      return {
        // Short facts share a line where they fit: "7 你" may leave room that "7 大雄" doesn't.
        lines: lines.join('　').replaceAll(`${seat} 你`, `${seat} ${name}`),
        waits,
        chapter,
      };
    };
    fc.assert(
      fc.property(gameArb, (g) => {
        everyState(g, (s) => {
          const first = table(s, 1);
          for (const seat of seatsOf(g).slice(1)) expect(table(s, seat)).toEqual(first);
          if (s.stage === 'night') expect(first.waits).toBeUndefined();
        });
      }),
      {numRuns: 60},
    );
  });

  it('has a first line that fits a line of the phone, and no Chinese in English', () => {
    const plain = (players: number, seat: number): Partial<RenderContext> => ({
      lang: 'en',
      seats: ctxFor(players, 'en', seat).seats.map((x) => ({...x, name: `Player${x.seat}`})),
    });
    fc.assert(
      fc.property(gameArb, (g) => {
        everyState(g, (s) => {
          for (const seat of seatsOf(g)) {
            const en = card(s, seat, plain(g.players, seat));
            // The bar between a title's two halves, and the gap between two facts, are full-width in both languages.
            expect(JSON.stringify(en)).not.toMatch(/[\p{Script=Han}（），、：；。]/u);
            for (const c of [en, card(s, seat), card(s, seat, {mode: 'online'})]) {
              expect(textLines(c.title), c.title).toBe(1);
              expect(textLines(c.advice ?? ''), c.advice).toBe(1);
            }
          }
        });
      }),
      {numRuns: 40},
    );
  });
});
