import type {Prompt, RenderContext} from '@boardless/engine';
import {describe, expect, it} from 'vitest';
import {werewolfRules, werewolfUi, type WerewolfAction, type WerewolfState} from '../src/index.js';
import {lobbyLines, rejectionText} from '../src/copy.js';
import {DEFAULT_SETTINGS} from '../src/settings.js';
import {
  chooseAt,
  confirmAt,
  ctxFor,
  dawn,
  dealt,
  endSpeeches,
  NINE,
  night,
  passSteps,
  pickAt,
  play,
  TWELVE,
  voteAll,
} from './helpers.js';

const cjk = /[㐀-鿿]/;
const view = (s: WerewolfState, seat: number) => werewolfRules.view(s, {seat});
const promptOf = (s: WerewolfState, seat: number): Prompt<WerewolfAction> =>
  werewolfRules.prompts(s, seat)[0]!;
const seats = (n: number) => Array.from({length: n}, (_, i) => i + 1);

describe('the board is public (S4)', () => {
  it('looks the same for every role, at night and by day: only （你） differs', () => {
    const nightState = pickAt(dealt(NINE, {decoys: true}), 7, 4).state;
    let day = night(dealt(NINE), {kill: 4, poison: 5}).state;
    day = passSteps(day);
    for (const s of [nightState, day, endSpeeches(day)]) {
      const boards = seats(9).map((seat) =>
        werewolfUi.board(view(s, seat), ctxFor(9, 'zh', seat)).text.replace('（你）', ''),
      );
      expect(new Set(boards).size).toBe(1);
    }
  });

  it('shows who died each night, never how, and the wolves’ progress like a narrator', () => {
    let s = dealt(NINE);
    expect(werewolfUi.board(view(s, 1), ctxFor(9)).text).toContain('🐺 狼人：還在選…');
    s = pickAt(pickAt(pickAt(s, 7, 5).state, 8, 5).state, 9, 5).state;
    expect(werewolfUi.board(view(s, 1), ctxFor(9)).text).toContain('🐺 狼人：已經決定了');
    s = pickAt(s, 1, 8).state; // the seer checks 8
    s = dawn(pickAt(pickAt(s, 2, 0).state, 2, 4).state).state; // no save; the witch poisons 4: 4 and 5 die
    const text = werewolfUi.board(view(s, 1), ctxFor(9)).text;
    expect(text).toContain('💀 第 1 夜：4 號 Amy、5 號 Ken');
    expect(text).not.toMatch(/毒|poison/);
    expect(text).toContain(' 4 號 Amy　💀 💬');
  });

  it('shows every role, and who won, once it is over', () => {
    let s = endSpeeches(night(dealt(NINE), {kill: 0}).state);
    s = passSteps(voteAll(s, {1: 7, 2: 7, 3: 7}).state);
    s = endSpeeches(night(s, {kill: 0}).state);
    s = passSteps(voteAll(s, {1: 8, 2: 8, 3: 8}).state);
    s = endSpeeches(night(s, {kill: 0}).state);
    s = voteAll(s, {1: 9, 2: 9, 3: 9}).state;
    expect(s.stage).toBe('over');
    const text = werewolfUi.board(view(s, 1), ctxFor(9)).text;
    expect(text).toContain(' 1 號 小明 🏠　預言家 🏆');
    expect(text).toContain(' 7 號 大雄　💀 狼人');
    expect(text).toContain('🏆 好人陣營獲勝！狼人全數出局。');
  });
});

describe('the night prompt (S4, 06 §9)', () => {
  it('is the same for every role in person — the text, the buttons, the 👁 row', () => {
    const s = dealt(NINE, {decoys: true});
    const rendered = seats(9).map((seat) =>
      werewolfUi.prompt(promptOf(s, seat), view(s, seat), ctxFor(9, 'zh', seat)),
    );
    for (const r of rendered) expect(r).toEqual(rendered[0]);
    expect(rendered[0]!.peek).toBe(true);
    // The 👁 hint names every role that uses it — the same line for everyone; nothing else names one.
    const hint =
      '👁 看身分會隨時更新：狼人看隊友選了誰，女巫看今晚誰被刀（還有解藥時），預言家看查驗結果。';
    expect(rendered[0]!.text).toContain(hint);
    // In person the night waits for every ✅, a villager's too: everyone is told so, in the same words.
    const everyone = '每個人都要按「✅ 確定」，平民也是：大家都確定了，天才會亮。';
    expect(rendered[0]!.text).toContain(everyone);
    expect(rendered[0]!.text.replace(hint, '').replace(everyone, '')).not.toMatch(
      /你是|預言家|女巫|守衛|平民/,
    );
    const labels = rendered[0]!.buttons!.flat().map((b) => b.label);
    expect(labels).toEqual([
      ...seats(9).map((n) => `${n} ${ctxFor(9).seats[n - 1]!.name}`),
      '🙅 不選',
      '✅ 確定',
    ]);
    // ✅ is plain until there is a pick (never grey: Telegram Web can't show it, Q20).
    expect(rendered[0]!.buttons!.flat().at(-1)).toEqual({label: '✅ 確定', option: 'ok'});
    expect(rendered[0]!.text).toContain('再按「✅ 確定」');
  });

  it('marks the seat’s own pick only, and keeps every role’s prompt alike after a pick and after ✅', () => {
    let s = dealt(NINE, {decoys: true});
    const render = (st: WerewolfState) =>
      [7, 1, 5].map((seat) =>
        werewolfUi.prompt(promptOf(st, seat), view(st, seat), ctxFor(9, 'zh', seat)),
      );
    // A wolf, the seer and a villager all pick 4: their prompts are identical, and ✅ is pressable.
    for (const seat of [7, 1, 5]) s = chooseAt(s, seat, 4).state;
    const picked = render(s);
    for (const r of picked) expect(r).toEqual(picked[0]);
    expect(picked[0]!.text).toContain('已選：4 號 Amy');
    expect(picked[0]!.buttons!.flat().find((b) => b.label.startsWith('4 '))!.label).toBe('4 Amy ✓');
    expect(picked[0]!.buttons!.flat().at(-1)).toEqual({
      label: '✅ 確定',
      option: 'ok',
      style: 'success',
    });
    // Confirmed: still alike — the buttons stay (a tap gets a popup), ✅ plain — and whom is no longer on screen
    // (the review before P6, F6): no name in the text, no ✓ on a button. Each role's 👁 says it.
    for (const seat of [7, 1, 5]) s = confirmAt(s, seat).state;
    const done = render(s);
    for (const r of done) expect(r).toEqual(done[0]);
    expect(done[0]!.text).toContain('✅ 已確定（選了誰：按 👁 看）');
    expect(done[0]!.text).not.toMatch(/4 號|Amy/);
    expect(done[0]!.buttons!.flat().some((b) => b.label.includes('✓'))).toBe(false);
    expect(done[0]!.buttons!.flat().at(-1)).toEqual({label: '✅ 已確定', option: 'ok'});
    const peekOf = (seat: number) => werewolfUi.peek!(view(s, seat), ctxFor(9, 'zh', seat));
    expect(peekOf(7)).toContain('7→4 號✓');
    expect(peekOf(1)).toContain('查驗：4 號');
    expect(peekOf(5)).toContain('今晚懷疑 4 號');
  });

  it('reads alike for every role at each point of a two-part night; 👁 says what each question is (Q27)', () => {
    // NINE: 1 seer, 2 witch, 3 hunter, 4–6 villagers, 7–9 werewolves.
    let s = dealt(NINE, {decoys: true, twoPart: true, nightMin: 0});
    const render = (st: WerewolfState, at: readonly number[]) =>
      at.map((seat) =>
        werewolfUi.prompt(promptOf(st, seat), view(st, seat), ctxFor(9, 'zh', seat)),
      );
    const alike = (st: WerewolfState, at: readonly number[]) => {
      const r = render(st, at);
      for (const x of r) expect(x).toEqual(r[0]);
      return r[0]!.text;
    };
    const peekOf = (seat: number) => werewolfUi.peek!(view(s, seat), ctxFor(9, 'zh', seat));
    const first = alike(s, seats(9));
    // Each step named in the title (the owner's check, 2026-10-09: "clearer message for the steps flow").
    expect(first).toMatch(/^🌙 第 1 夜 · 第 1／3 步\n/);
    expect(first).toContain(
      '每個人都有 3 步，平民也是：狼人決定後才有第 2、3 步；大家都答完了，天才會亮。',
    );
    expect(first).toContain('請一直看著手機，直到天亮。');
    // The witch's first pick is a suspect: her 👁 says so, and that her questions come after the wolves'.
    expect(peekOf(2)).toContain(
      '第 1 步點的是懷疑對象（賽後統計），選好按 ✅；狼人決定後，第 2 步問解藥、第 3 步問毒藥',
    );
    // Through the first part, waiting for the pack: the witch, the seer and a villager alike.
    for (const seat of [2, 1, 4]) s = pickAt(s, seat, 9).state;
    // Where the next steps will come, without a buzz.
    const waiting = alike(s, [2, 1, 4]);
    expect(waiting).toMatch(/^🌙 第 1 夜 · 第 1／3 步 ✅\n/);
    expect(waiting).toContain(
      '⏳ 等狼人決定。第 2、3 步會直接出現在這則訊息裡（不會響），請一直看著手機。',
    );
    for (const seat of [3, 5, 6]) s = pickAt(s, seat, 9).state;
    for (const wolf of [7, 8, 9]) s = pickAt(s, wolf, 4).state;
    // The pack decided: everyone's first question of the second part, the same words, the wolves' too.
    const second = alike(s, seats(9));
    expect(second).toMatch(/^🌙 第 1 夜 · 第 2／3 步\n/);
    expect(second).toContain('選一位玩家（或「🙅 不選」），再按「✅ 確定」。\n這一步問什麼');
    expect(peekOf(2)).toContain(
      '今晚被刀：4 號｜第 2 步・解藥：點 4 號＝救，🙅＝不救，再按 ✅（第 3 步問毒藥）',
    );
    expect(peekOf(5)).toContain('第 2 步：猜猜今晚誰被刀了（只是猜，沒有作用），選好按 ✅');
    expect(peekOf(7)).toContain('第 2 步：猜猜今晚誰被刀了');
    // The role's pick is made: its instruction gives way to the question's (the seer's said 點座號＝查驗 in a draft).
    expect(peekOf(1)).toContain('查驗：9 號狼人');
    expect(peekOf(1)).not.toContain('點座號＝查驗');
    expect(peekOf(5)).toContain('今晚懷疑 9 號');
    expect(peekOf(5)).not.toContain('懷疑對象');
    // Her yes, then the poison's question: a 🙅 on a night she saved; the villager's second guess.
    s = pickAt(pickAt(s, 2, 4).state, 5, 7).state;
    expect(alike(s, [2, 5])).toMatch(/^🌙 第 1 夜 · 第 3／3 步\n/);
    expect(alike(s, [2, 5])).toContain('按了沒反應？按「👁 看身分」看為什麼。'); // Q33's shared line
    // One potion a night: her third step is a guess, like anyone's (Q33) — no refusal to get stuck on.
    expect(peekOf(2)).toContain(
      '今晚救了 4 號；一晚只能用一瓶藥：第 3 步只是猜，點誰都沒有作用，選好按 ✅',
    );
    s = pickAt(s, 2, 6).state; // a seat, then ✅: accepted, poisons nobody
    expect(s.tonight!.witch).toEqual({save: true, poison: 0});
    expect(peekOf(5)).toContain('第 3 步：你最懷疑誰是狼（只是猜），選好按 ✅');
    // Done: the decoy's 👁 still says its suspect of the night, not a guess.
    s = pickAt(s, 5, 8).state;
    expect(alike(s, [5])).toMatch(
      /^🌙 第 1 夜 · 3 步都完成了 ✅\n\n✅ 已確定（選了誰：按 👁 看）\n⏳ 等其他人答完，天亮。/,
    );
    expect(peekOf(5)).toContain('今晚懷疑 9 號');
  });

  it('acks every night pick the same, whatever it meant (a toast can be glimpsed)', () => {
    expect(werewolfUi.ack!({type: 'night', target: 3}, 'zh')).toBe(
      werewolfUi.ack!({type: 'night', target: 0}, 'zh'),
    );
    expect(werewolfUi.ack!({type: 'confirm'}, 'zh')).toBe('✅ 已確定');
  });

  it('words the wolves’ refusals: the tie the last one would leave, the pick an "agree" pack confirmed', () => {
    expect(rejectionText({rejected: 'wolf_tie', params: {tied: '0,4,5'}}, 'zh')).toBe(
      '你最後確定，會平票（空刀、4 號、5 號）：改選其中一個再按 ✅',
    );
    expect(rejectionText({rejected: 'wolf_agree', params: {target: 4}}, 'en')).toBe(
      'This table’s wolves must agree: a packmate confirmed kill #4',
    );
  });
});

describe('the 👁 popup (no secret in a message’s text)', () => {
  it('tells each role what it is and what a night pick means, in 200 characters at twelve seats', () => {
    let s = dealt(TWELVE, {decoys: true, deadSeeAll: true});
    s = pickAt(s, 9, 5).state;
    for (const lang of ['zh', 'en'] as const) {
      for (const seat of seats(12)) {
        const text = werewolfUi.peek!(view(s, seat), ctxFor(12, lang, seat));
        expect(text.length).toBeLessThanOrEqual(200);
        if (lang === 'en') expect(text).not.toMatch(cjk);
      }
    }
    const wolf = werewolfUi.peek!(view(s, 10), ctxFor(12, 'zh', 10));
    expect(wolf).toContain('你是狼人（狼人陣營）｜狼隊友：9、11、12 號');
    // 9 picked 5 and confirmed it (✓): the pack sees it before confirming its own.
    expect(wolf).toContain('今晚：9→5 號✓、10→未選、11→未選、12→未選');
    expect(wolf).toContain('再按 ✅；狼人都確定才算數，最後確定的不能平票');
    expect(werewolfUi.peek!(view(s, 5), ctxFor(12, 'zh', 5))).toContain('晚上點的只是懷疑對象');
    expect(werewolfUi.peek!(view(s, 1), ctxFor(12, 'zh', 1))).toContain('點座號＝查驗');
  });

  it('shows the seer every check, the witch the target and her potions, the guard last night', () => {
    let s = night(dealt(TWELVE), {kill: 5, check: 9}).state;
    expect(werewolfUi.peek!(view(s, 1), ctxFor(12, 'zh', 1))).toContain('查驗：9 號狼人');
    s = passSteps(s);
    s = voteAll(endSpeeches(s), {}).state;
    s = pickAt(pickAt(pickAt(pickAt(s, 9, 6).state, 10, 6).state, 11, 6).state, 12, 6).state;
    // The narrator's first question: the antidote (the second live check).
    expect(werewolfUi.peek!(view(s, 2), ctxFor(12, 'zh', 2))).toBe(
      '你是女巫（好人陣營）｜解藥 1・毒藥 1｜今晚被刀：6 號｜解藥：點 6 號＝救，🙅＝不救，再按 ✅（不救就接著問毒藥）',
    );
    // A pick says what it will do before ✅: a tap by mistake shows (the live check).
    s = chooseAt(s, 2, 6).state;
    expect(werewolfUi.peek!(view(s, 2), ctxFor(12, 'zh', 2))).toContain('｜已選：救 6 號');
    s = chooseAt(s, 2, 0).state;
    expect(werewolfUi.peek!(view(s, 2), ctxFor(12, 'zh', 2))).toContain('｜已選：不救');
    // ✅ on 🙅: the second question, the poison.
    s = confirmAt(s, 2).state;
    expect(werewolfUi.peek!(view(s, 2), ctxFor(12, 'zh', 2))).toBe(
      '你是女巫（好人陣營）｜解藥 1・毒藥 1｜今晚被刀：6 號｜毒藥：點一位＝毒，🙅＝不用，再按 ✅',
    );
    s = chooseAt(s, 2, 7).state;
    expect(werewolfUi.peek!(view(s, 2), ctxFor(12, 'zh', 2))).toContain('｜已選：毒 7 號');
    s = confirmAt(s, 2).state;
    expect(werewolfUi.peek!(view(s, 2), ctxFor(12, 'zh', 2))).toContain('｜今晚毒了 7 號');
  });

  it('names the seat the witch saved in her 👁 — herself or another, seeing the target after or not (15 L2)', () => {
    // The two-account live check: "今晚救了 null 號" — the view dropped the target once the antidote was spent.
    for (const [target, sees] of [
      [2, false],
      [4, false],
      [4, true],
    ] as const) {
      let s = dealt(NINE, {witchSelfSave: 'always', witchSeesAfterSave: sees});
      for (const wolf of [7, 8, 9]) s = pickAt(s, wolf, target).state;
      s = pickAt(s, 2, target).state;
      const peek = werewolfUi.peek!(view(s, 2), ctxFor(9, 'zh', 2));
      expect(peek).toContain(`解藥 0・毒藥 1｜今晚救了 ${target} 號`);
      expect(peek).not.toContain('null');
    }
  });

  it('lets the dead see every role at a 上帝視角 table — in the popup, never on the board', () => {
    // Not during their own step (15 L1): their last words and any shot come before it.
    const dying = night(dealt(NINE, {deadSeeAll: true}), {kill: 4}).state;
    expect(dying.step?.seat).toBe(4);
    expect(werewolfUi.peek!(view(dying, 4), ctxFor(9, 'zh', 4))).not.toContain('全部身分');
    const s = passSteps(dying);
    expect(werewolfUi.peek!(view(s, 4), ctxFor(9, 'zh', 4))).toContain(
      '全部身分：1預 2女 3獵 4民 5民 6民 7狼 8狼 9狼',
    );
    expect(werewolfUi.board(view(s, 4), ctxFor(9, 'zh', 4)).text).not.toContain('預言家');
    // Without it, the dead see their own role only.
    const off = passSteps(night(dealt(NINE), {kill: 4}).state);
    expect(werewolfUi.peek!(view(off, 4), ctxFor(9, 'zh', 4))).not.toContain('全部身分');
  });

  it('keeps the role card the same for every role: the setup and the rules, no secret', () => {
    const s = dealt(NINE);
    const cards = seats(9).map((seat) =>
      werewolfUi.roleCard!(view(s, seat), ctxFor(9, 'zh', seat)),
    );
    for (const c of cards) expect(c).toEqual(cards[0]);
    expect(cards[0]!.text).toContain('本局角色：預言家、女巫、獵人、平民×3｜狼人×3');
    expect(cards[0]).toMatchObject({protect: true, silent: true});
  });
});

describe('the day', () => {
  it('tells the dawn in the day section — seat order, never how — not in a message of its own', () => {
    const s = dealt(NINE);
    expect(werewolfUi.sections!(view(s, 1), ctxFor(9))).toEqual([{key: 'day', message: null}]);
    const {state} = night(s, {kill: 6, poison: 4});
    // The live check: a message per dawn and per shot was too many; only the end is announced.
    expect(werewolfUi.announce(view(s, 1), view(state, 1), ctxFor(9))).toEqual([]);
    const [section] = werewolfUi.sections!(view(state, 1), ctxFor(9));
    expect(section!.key).toBe('day');
    expect(section!.message).toMatchObject({
      text: '📊 第 1 天的結果\n\n🌙 第 1 夜出局：4 號 Amy、6 號 小美',
      silent: true,
    });
    const quiet = night(s, {kill: 0}).state;
    expect(werewolfUi.sections!(view(quiet, 1), ctxFor(9, 'en'))[0]!.message!.text).toBe(
      '📊 Day 1: what happened\n\n🌙 Night 1: a quiet night, nobody died',
    );
  });

  it('gives every dying player the same step, and the hunter the confirm once he has aimed', () => {
    let s = night(dealt(NINE), {kill: 3, poison: 4}).state;
    const step3 = werewolfUi.prompt(promptOf(s, 3), view(s, 3), ctxFor(9, 'zh', 3));
    s = play(s, {seat: 3}, {type: 'pass'}).state;
    const step4 = werewolfUi.prompt(promptOf(s, 4), view(s, 4), ctxFor(9, 'zh', 4));
    expect(step3).toEqual(step4);
    expect(step3.text).toContain('💬 遺言時間：直接說給大家聽。');
    let h = night(dealt(NINE), {kill: 3}).state;
    h = play(h, {seat: 3}, {type: 'aim', target: 7}).state;
    const aimed = werewolfUi.prompt(promptOf(h, 3), view(h, 3), ctxFor(9, 'zh', 3));
    expect(aimed.buttons!.flat().at(-1)).toEqual({
      label: '💥 確定開槍 7 號 大雄',
      option: 'ok',
      style: 'danger',
    });
    const shot = play(h, {seat: 3}, {type: 'shoot'}).state;
    expect(werewolfUi.announce(view(h, 1), view(shot, 1), ctxFor(9))).toEqual([]);
    expect(werewolfUi.sections!(view(shot, 1), ctxFor(9))[0]!.message!.text).toBe(
      '📊 第 1 天的結果\n\n🌙 第 1 夜出局：3 號 小王\n💥 3 號 小王（獵人）開槍帶走了 7 號 大雄',
    );
  });

  it('says how to speak at this table: out loud in person, typed online', () => {
    const s = night(dealt(NINE), {kill: 0}).state;
    const speaker = s.speeches!.order[0]!;
    const speech = (mode: RenderContext['mode']) =>
      werewolfUi.prompt(promptOf(s, speaker), view(s, speaker), {...ctxFor(9, 'zh', speaker), mode})
        .text;
    expect(speech('in_person')).toContain('直接說給大家聽。');
    expect(speech('online')).toContain('你打的字會轉給同桌的每個人。');
    expect(speech('online')).not.toContain('直接說');
  });

  it('asks for a ballot, then ✅ — plain until there is a pick — and shows it, without buttons, once confirmed', () => {
    let s = endSpeeches(night(dealt(NINE), {kill: 0}).state);
    const draw = () => werewolfUi.prompt(promptOf(s, 1), view(s, 1), ctxFor(9, 'zh', 1));
    expect(draw().text).toContain('投給你想放逐的人，或按「🙅 棄票」，再按「✅ 確定」。');
    expect(draw().text).not.toMatch(/輸入/);
    expect(draw().buttons!.at(-1)).toEqual([{label: '✅ 確定', option: 'ok'}]);
    s = play(s, {seat: 1}, {type: 'vote', target: 0}).state;
    expect(draw().text).toContain('已選：🙅 棄票');
    expect(draw().buttons!.at(-1)).toEqual([{label: '✅ 確定', option: 'ok', style: 'success'}]);
    s = confirmAt(s, 1).state;
    expect(draw()).toEqual({text: '🗳️ 第 1 天放逐投票\n\n✅ 你投了：🙅 棄票\n（等大家投完…）'});
    // The board: ✅ for a confirmed ballot only.
    s = play(s, {seat: 2}, {type: 'vote', target: 7}).state;
    const board = werewolfUi.board(view(s, 3), ctxFor(9, 'zh', 3)).text;
    expect(board).toContain(' 1 號 小明 🏠　✅');
    expect(board).toContain(' 2 號 阿華　⏳');
    expect(board).toContain('🗳️ 放逐投票中 1/9');
  });

  it('shows the vote seat by seat in the section once revealed, and a tie going to a PK', () => {
    let s = endSpeeches(night(dealt(NINE), {kill: 0}).state);
    s = voteAll(s, {1: 7, 2: 7, 3: 8, 4: 8, 5: 0}).state;
    const [section] = werewolfUi.sections!(view(s, 1), ctxFor(9));
    expect(section!.message!.text).toBe(
      [
        '📊 第 1 天的結果',
        '',
        '🌙 第 1 夜：平安夜，沒有人出局',
        '',
        '🗳️ 放逐投票',
        '7 號 大雄：2 票（1、2）',
        '8 號 Lulu：2 票（3、4）',
        '棄票：5、6、7、8、9 號',
        '→ 7、8 號平票 → PK',
      ].join('\n'),
    );
    s = voteAll(endSpeeches(s), {1: 7, 2: 7, 3: 8}).state;
    const [after] = werewolfUi.sections!(view(s, 1), ctxFor(9));
    expect(after!.message!.text).toContain('⚖️ PK 投票（7、8 號）\n7 號 大雄：2 票（1、2）');
    expect(after!.message!.text).toContain('→ 7 號 大雄 被放逐');
    expect(werewolfUi.board(view(s, 1), ctxFor(9)).text).toContain(
      '⚖️ 第 1 天 PK：7 號 大雄 被放逐',
    );
  });

  it('says an idiot’s reveal, a pick the deadline counted, and a missed vote counted as abstaining', () => {
    let s = endSpeeches(night(dealt(TWELVE, {timers: true}), {kill: 0}).state);
    // 1 and 2 picked 4 without ✅; nobody else voted.
    s = play(s, {seat: 1}, {type: 'vote', target: 4}).state;
    s = play(s, {seat: 2}, {type: 'vote', target: 4}).state;
    const before = view(s, 1);
    s = play(s, 'system', {type: 'timeout', phase: werewolfRules.phase(s)}).state;
    expect(werewolfUi.announce(before, view(s, 1), ctxFor(12))).toEqual([]);
    const section = werewolfUi.sections!(view(s, 1), ctxFor(12))[0]!.message!.text;
    expect(section).toContain('⏰ 1、2 號沒按確定（時間到）：以選好的為準');
    expect(section).toContain('⏰ 3、4、5、6、7、8、9、10、11、12 號沒投票（時間到）：算作棄票');
    expect(section).toContain(
      '→ 4 號 Amy 翻牌：是白痴，免於放逐\n🃏 白痴之後不能投票，也不會再被放逐',
    );
  });
});

describe('the end', () => {
  it('reviews every role and every night’s actions, from the omniscient view', () => {
    let s = night(dealt(NINE), {kill: 4, check: 7, save: true}).state;
    s = passSteps(voteAll(endSpeeches(s), {1: 7, 2: 7, 3: 7}).state);
    s = passSteps(night(s, {kill: 1, check: 8}).state);
    s = passSteps(voteAll(endSpeeches(s), {2: 8, 3: 8, 4: 8}).state);
    s = endSpeeches(night(s, {kill: 0}).state);
    s = voteAll(s, {2: 9, 3: 9, 4: 9}).state;
    expect(s.stage).toBe('over');
    const [review] = werewolfUi.summary(werewolfRules.view(s, 'omniscient'), ctxFor(9));
    expect(review!.text).toContain('🌙 第 1 夜：狼刀 4｜女巫救 4｜驗 7 = 狼');
    expect(review!.text).toContain('☀️ 第 1 天：7 號 大雄 被放逐（3 票）');
    expect(review!.text).toContain('好人陣營：1 號 小明（預言家）');
    expect(review!.text).toContain('🔮 預言家 1 號 小明：查驗 2 次，查到 2 隻狼');
  });

  it('puts an exiled hunter’s shot after the vote that exiled him, in the review and the record', () => {
    let s = passSteps(night(dealt(NINE), {kill: 4, check: 7}).state);
    s = voteAll(endSpeeches(s), {1: 3, 2: 3, 5: 3, 6: 3}).state;
    s = play(s, {seat: 3}, {type: 'aim', target: 7}).state;
    s = passSteps(play(s, {seat: 3}, {type: 'shoot'}).state);
    expect(werewolfUi.sections!(view(s, 1), ctxFor(9))[0]!.message!.text).toContain(
      '→ 3 號 小王 被放逐\n💥 3 號 小王（獵人）開槍帶走了 7 號 大雄',
    );
    s = passSteps(night(s, {kill: 5, poison: 8}).state);
    s = voteAll(endSpeeches(s), {1: 9, 2: 9, 6: 9}).state;
    expect(s.stage).toBe('over');
    const omniscient = werewolfRules.view(s, 'omniscient');
    const [review] = werewolfUi.summary(omniscient, ctxFor(9));
    expect(review!.text).toContain(
      '☀️ 第 1 天：3 號 小王 被放逐（4 票）\n💥 3 號 小王（獵人）開槍帶走了 7 號 大雄\n🌙 第 2 夜',
    );
    const [record] = werewolfUi.history!(omniscient, ctxFor(9));
    expect(record!.text).toContain('  → 3 號 小王 被放逐\n 💥 3 → 7🐺\n');
  });

  it('explains a 同守同救 death in the review, and the guard and the witch are told the rule (15 L4)', () => {
    // The two-account live check: a witch's self-save "didn't work" — the guard had protected her too.
    const TEN_GUARD = [
      'seer',
      'witch',
      'hunter',
      'guard',
      'villager',
      'villager',
      'villager',
      'wolf',
      'wolf',
      'wolf',
    ] as const;
    let s = dealt([...TEN_GUARD]);
    const guardPeek = (st: WerewolfState) => werewolfUi.peek!(view(st, 4), ctxFor(10, 'zh', 4));
    expect(guardPeek(s)).toContain('｜同守同救會死');
    s = pickAt(s, 4, 5).state;
    for (const wolf of [8, 9, 10]) s = pickAt(s, wolf, 5).state;
    const witchPeek = werewolfUi.peek!(view(s, 2), ctxFor(10, 'zh', 2));
    expect(witchPeek).toContain('今晚被刀：5 號｜解藥：點 5 號＝救');
    expect(witchPeek).toContain('｜同守同救會死');
    s = pickAt(pickAt(s, 2, 5).state, 1, 8).state;
    s = dawn(s).state;
    expect(s.deaths).toEqual([{seat: 5, cause: 'wolves', night: 1, day: null}]);
    const over = werewolfRules.evolve(s, {type: 'GameOver', winner: 'good', reason: 'wolves_dead'});
    const [review] = werewolfUi.summary(werewolfRules.view(over, 'omniscient'), ctxFor(10));
    expect(review!.text).toContain('🌙 第 1 夜：守 5｜狼刀 5｜女巫救 5｜同守同救：5 號出局');
    // Under the house rule they survive, and nobody is told of a rule that can't bite.
    const lives = dealt([...TEN_GUARD], {guardSaveClash: 'survives'});
    expect(guardPeek(lives)).not.toContain('同守同救');
    expect(werewolfUi.peek!(view(dealt(NINE), 2), ctxFor(9, 'zh', 2))).not.toContain('同守同救');
  });

  it('shows a game ended early with every role and night (reveal, 15 §5), without an outcome', () => {
    // g143 of the two-account live check: guarded and saved, the witch died — and the host ended the game, so the
    // record (public then) never said why.
    const TEN_GUARD = [
      'seer',
      'witch',
      'hunter',
      'guard',
      'villager',
      'villager',
      'villager',
      'wolf',
      'wolf',
      'wolf',
    ] as const;
    let s = dealt([...TEN_GUARD]);
    s = pickAt(s, 4, 2).state;
    for (const wolf of [8, 9, 10]) s = pickAt(s, wolf, 2).state;
    s = dawn(pickAt(pickAt(s, 2, 2).state, 1, 8).state).state;
    expect(() => werewolfRules.view(s, 'omniscient')).toThrow();
    const ended = werewolfRules.reveal!(s);
    expect(werewolfRules.outcome(ended)).toBeUndefined();
    const [record] = werewolfUi.history!(werewolfRules.view(ended, 'omniscient'), ctxFor(10));
    expect(record!.text).toContain('2 女巫');
    expect(record!.text).toContain('守 2｜狼刀 2｜女巫救 2｜同守同救：2 號出局');
  });

  it('keeps the record to public facts during the game', () => {
    let s = night(dealt(NINE), {kill: 4, check: 7}).state;
    s = voteAll(endSpeeches(passSteps(s)), {1: 7, 2: 7, 3: 8}).state;
    const [record] = werewolfUi.history!(view(s, 5), ctxFor(9, 'zh', 5));
    expect(record!.text).toContain('🌙 第 1 夜：4 號出局');
    expect(record!.text).toContain(
      ' 🗳️ 放逐投票：7 號 2 票（1 2）｜8 號 1 票（3）｜棄票（5 6 7 8 9）',
    );
    expect(record!.text).not.toMatch(/驗|刀|🐺/);
  });
});

describe('the settings and the copy', () => {
  it('describes the lobby: the roles at this count, the win condition, the house rules that differ', () => {
    expect(lobbyLines(DEFAULT_SETTINGS, 9, 'zh')).toEqual([
      '角色（9 人）：預言家、女巫、獵人、平民×3｜狼人×3',
      '勝利條件：屠邊（狼人殺光神職或殺光平民就贏）',
      '⭐ 警長：第一天先選警長（公布昨晚死訊前）',
      '📜 本桌規則：標準（/rules 看細節）',
    ]);
    // P5: the advanced roles under 自訂, a house rule that differs, no sheriff.
    expect(
      lobbyLines(
        {
          ...DEFAULT_SETTINGS,
          roles: 'custom',
          wolves: 4,
          hunter: false,
          guard: true,
          knight: true,
          whiteWolf: true,
          sheriff: false,
          boom: false,
        },
        12,
        'zh',
      ),
    ).toEqual([
      '角色（12 人）：預言家、女巫、守衛、騎士、平民×4｜狼人×3、白狼王',
      '勝利條件：屠邊（狼人殺光神職或殺光平民就贏）',
      '⭐ 警長：不選',
      '📜 本桌規則（和標準不同）：狼人自爆 不行',
    ]);
    const changed = lobbyLines(
      {...DEFAULT_SETTINGS, witchSelfSave: 'never', timers: true},
      12,
      'en',
    );
    expect(changed).toContain('📜 House rules (not the standard): Witch saves herself never');
    expect(changed.at(-1)).toBe(
      '⏱️ Timers: night 1 min · speech 1 min 30 s · vote 45 s · last words 1 min',
    );
  });

  it('keeps every refusal within a popup’s 200 characters, and English free of Chinese', () => {
    const codes = [
      'game_over',
      'not_a_seat',
      'dead',
      'no_task',
      'not_alive',
      'guard_repeat',
      'confirmed',
      'no_pick',
      'wolf_tie',
      'wolf_agree',
      'seer_self',
      'witch_wait',
      'witch_save_only',
      'witch_no_poison',
      'witch_poison_self',
      'not_your_turn',
      'no_ability',
      'poisoned',
      'no_aim',
      'not_speaker',
      'not_voter',
      'idiot_no_vote',
      'vote_target',
      'vote_confirmed',
      'stale',
      'anything else',
    ];
    for (const code of codes) {
      const r = {rejected: code, params: {seat: 12, tied: '0,3,7,11', target: 12}};
      expect(rejectionText(r, 'zh').length).toBeLessThanOrEqual(200);
      expect(rejectionText(r, 'en')).not.toMatch(cjk);
    }
    expect(werewolfUi.rules('en')).not.toMatch(cjk);
    expect(werewolfUi.rules('zh').length).toBeLessThan(4096);
    for (const field of werewolfRules.settings.fields) {
      expect(werewolfUi.settingLabel(field.key, 'en')).not.toMatch(cjk);
      if (field.group) expect(werewolfUi.settingLabel(field.group, 'en')).not.toMatch(cjk);
      for (const value of field.values) {
        expect(werewolfUi.settingValue(field.key, value, 'en')).not.toMatch(cjk);
        expect(werewolfUi.settingValue(field.key, value, 'zh')).not.toBe('');
      }
    }
    for (const code of [
      'too_many_wolves',
      'too_many_roles',
      'sides_needs_god',
      'sides_needs_villager',
    ]) {
      expect(werewolfUi.issue({code, params: {players: 6, wolves: 3, gods: 4}}, 'en')).not.toMatch(
        cjk,
      );
    }
  });

  it('explains ⏭️ to the host without naming anyone at night — what it really does (14 F4)', () => {
    const s = dealt(NINE);
    // The same words from every seat's view, whoever has acted: an unconfirmed pick stands, the witch keeps her turn.
    const text =
      '⏭️ 略過：還沒按確定的人，選好的就算數，沒選的今晚不行動；狼人若還沒決定，以已選的為準（女巫之後仍有她的回合）。\n' +
      '天亮時會告訴大家房主略過了夜晚（不說是誰）。';
    for (const seat of [1, 2, 7]) expect(werewolfUi.skipText!(view(s, seat), ctxFor(9))).toBe(text);
    const picked = chooseAt(s, 7, 4).state;
    expect(werewolfUi.skipText!(view(picked, 7), ctxFor(9))).toBe(text);
    // Without a witch at the table, nothing about her turn.
    const noWitch = dealt(['seer', 'villager', 'villager', 'villager', 'wolf', 'wolf']);
    expect(werewolfUi.skipText!(view(noWitch, 1), ctxFor(6))).not.toContain('女巫');
  });

  it('labels the channels: the wolves, the dead, a speech, last words', () => {
    expect(
      ['wolves', 'dead', 'speech', 'lastwords', 'table'].map((c) => werewolfUi.channel!(c, 'zh')),
    ).toEqual(['🐺 狼人', '👻 出局者', '🗣️', '💬 遺言', '💬']);
  });
});
