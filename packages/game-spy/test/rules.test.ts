import {createRng, isRejection} from '@boardless/engine';
import {describe, expect, it} from 'vitest';
import {composition, spiesFor, spyRules, winner, type RoleId} from '../src/index.js';
import {DEFAULT_SETTINGS} from '../src/settings.js';
import {
  castAt,
  dealt,
  decide,
  describeAll,
  PAIR,
  play,
  SEVEN,
  SIX,
  T0,
  voteAll,
  voteOut,
  WORDS,
} from './helpers.js';

/** 07 §7's matrix: the deal, the views, the descriptions, the votes and the PK, the win checks, the 白板's guess. */

const deal = (players: number, settings = {}, seed = 's') =>
  spyRules.setup({
    players,
    settings: {...DEFAULT_SETTINGS, ...settings},
    mode: 'in_person',
    rng: createRng(seed),
    now: T0,
    content: PAIR,
  });

describe('the deal (07 §2)', () => {
  it('deals the spies by the count: 1 at 4–6, 2 at 7–10, 3 at 11–12', () => {
    expect([4, 5, 6, 7, 10, 11, 12].map(spiesFor)).toEqual([1, 1, 1, 2, 2, 3, 3]);
    for (let n = 4; n <= 12; n++) {
      const roles = composition(DEFAULT_SETTINGS, n)!;
      expect(roles.filter((r) => r === 'spy').length).toBe(spiesFor(n));
      expect(roles).not.toContain('blank');
    }
    expect(composition(DEFAULT_SETTINGS, 3)).toBeNull();
    expect(composition(DEFAULT_SETTINGS, 13)).toBeNull();
  });

  it('adds the 白板 when asked, and refuses a deal without more civilians than the spies’ side', () => {
    const roles = composition({...DEFAULT_SETTINGS, blank: true}, 7)!;
    expect(roles.filter((r) => r === 'blank')).toHaveLength(1);
    expect(roles.filter((r) => r === 'civilian')).toHaveLength(4);
    expect(composition({...DEFAULT_SETTINGS, blank: true}, 4)).toBeNull(); // 2 civilians, 2 against
    expect(composition({...DEFAULT_SETTINGS, spies: 3}, 6)).toBeNull();
    expect(spyRules.settings.validate({...DEFAULT_SETTINGS, spies: 3}, 6, 'in_person')).toEqual([
      {code: 'too_many_spies', params: {players: 6, spies: 3, blank: 0}},
    ]);
  });

  it('needs the reveal for the 白板’s guess (a guess would tell who it was anyway)', () => {
    const s = {...DEFAULT_SETTINGS, blank: true, blankGuess: true, reveal: false};
    expect(spyRules.settings.validate(s, 8, 'in_person')).toEqual([{code: 'guess_needs_reveal'}]);
    expect(spyRules.settings.validate({...s, reveal: true}, 8, 'in_person')).toEqual([]);
    expect(spyRules.settings.validate({...s, blank: false}, 8, 'in_person')).toEqual([]);
  });

  it('gives every player one word — the civilians theirs, the spies theirs, the 白板 none — and draws whose is whose', () => {
    const civilianWords = new Set<string>();
    for (const seed of ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h']) {
      const events = deal(8, {blank: true}, seed);
      const [first] = events;
      if (first?.type !== 'Dealt') throw new Error('no deal');
      expect([first.words.civilian, first.words.spy].sort()).toEqual(['牛奶', '豆漿']);
      civilianWords.add(first.words.civilian);
      const state = events.reduce(spyRules.evolve, spyRules.initial());
      for (let seat = 1; seat <= 8; seat++) {
        const v = spyRules.view(state, {seat});
        const role = state.roles[seat - 1]!;
        expect(v.myWord).toBe(
          role === 'blank' ? null : role === 'civilian' ? first.words.civilian : first.words.spy,
        );
        expect(v.amBlank).toBe(role === 'blank');
      }
    }
    expect([...civilianWords].sort()).toEqual(['牛奶', '豆漿']);
  });

  it('records the pair in the deal, so a replay never needs the pool again (14 §7)', () => {
    const [first] = deal(6);
    expect(first).toMatchObject({
      type: 'Dealt',
      pair: {id: 7, category: 'drink', difficulty: 'easy'},
    });
    expect(() =>
      spyRules.setup({
        players: 6,
        settings: DEFAULT_SETTINGS,
        mode: 'in_person',
        rng: createRng('x'),
        now: T0,
      }),
    ).toThrow(/needs a word pair/);
  });

  it('records a custom theme’s pair with its theme (P6b), and a pair without one as before', () => {
    const [themed] = spyRules.setup({
      players: 6,
      settings: {...DEFAULT_SETTINGS, theme: '京都旅行'},
      mode: 'in_person',
      rng: createRng('s'),
      now: T0,
      content: {
        id: 9,
        a: '金閣寺',
        b: '銀閣寺',
        category: 'theme',
        difficulty: 'medium',
        theme: '京都旅行',
      },
    });
    expect(themed).toMatchObject({
      type: 'Dealt',
      pair: {id: 9, category: 'theme', difficulty: 'medium', theme: '京都旅行'},
    });
    const [missed] = spyRules.setup({
      players: 6,
      settings: {...DEFAULT_SETTINGS, theme: '量子力學'},
      mode: 'in_person',
      rng: createRng('s'),
      now: T0,
      content: {...PAIR, missedTheme: '量子力學'},
    });
    expect((missed as Extract<typeof missed, {type: 'Dealt'}>).pair).toEqual({
      id: 7,
      category: 'drink',
      difficulty: 'easy',
      missedTheme: '量子力學',
    });
    const [plain] = deal(6, {theme: '京都旅行'}); // the bot found none of the theme's: a general pair
    expect((plain as Extract<typeof plain, {type: 'Dealt'}>).pair).toEqual({
      id: 7,
      category: 'drink',
      difficulty: 'easy',
    });
  });

  it('starts round 1 with anyone but the 白板, clockwise', () => {
    for (const seed of 'abcdefghijklmnopqrstuvwxyz'.split('')) {
      const events = deal(7, {blank: true}, seed);
      const state = events.reduce(spyRules.evolve, spyRules.initial());
      const first = state.turns!.order[0]!;
      expect(state.roles[first - 1]).not.toBe('blank');
      expect(state.turns!.order).toHaveLength(7);
      expect(state.turns!.order[1]).toBe((first % 7) + 1);
    }
  });

  it('pins the owner’s role after the shuffle (16)', () => {
    const [first] = spyRules.setup({
      players: 6,
      settings: DEFAULT_SETTINGS,
      mode: 'in_person',
      rng: createRng('s'),
      now: T0,
      content: PAIR,
      dev: {pins: [{seat: 1, role: 'spy'}]},
    });
    if (first?.type !== 'Dealt') throw new Error('no deal');
    expect(first.roles[0]).toBe('spy');
    expect(first.roles.filter((r) => r === 'spy')).toHaveLength(1);
  });
});

describe('the views (07 §7): nobody is told their side', () => {
  it('shows each seat only its own word — never its side, nor anyone else’s word', () => {
    const state = dealt(SIX);
    const spy = spyRules.view(state, {seat: 3});
    const civilian = spyRules.view(state, {seat: 1});
    expect(spy.myWord).toBe('豆漿');
    expect(civilian.myWord).toBe('牛奶');
    for (const v of [spy, civilian, spyRules.view(state, 'public')]) {
      expect(v.roles).toBeNull();
      expect(v.words).toBeNull();
      expect(v.pair).toBeNull();
      expect(JSON.stringify(v)).not.toContain(v.myWord === '牛奶' ? '豆漿' : '牛奶');
    }
    expect(JSON.stringify(spyRules.view(state, 'public'))).not.toMatch(/牛奶|豆漿/);
    expect(() => spyRules.view(state, 'omniscient')).toThrow(/S2/);
  });

  it('tells a side on the way out, and how many of the spies’ side are left — with the reveal on', () => {
    let s = describeAll(dealt(SEVEN, {blank: true}));
    s = voteOut(s, 1, 2).state;
    const v = spyRules.view(s, {seat: 2});
    expect(v.outs).toEqual([{seat: 1, round: 1, how: 'vote', role: 'civilian'}]);
    expect(v.spiesLeft).toBe(3);
  });

  it('tells nothing on the way out with the reveal off — not even the count left', () => {
    let s = describeAll(dealt(SIX, {reveal: false}));
    s = voteOut(s, 1, 2).state;
    const v = spyRules.view(s, {seat: 2});
    expect(v.outs).toEqual([{seat: 1, round: 1, how: 'vote', role: null}]);
    expect(v.spiesLeft).toBeNull();
    // Out, a player still doesn't learn their side.
    expect(spyRules.view(s, {seat: 1}).outs[0]!.role).toBeNull();
  });
});

describe('describing (07 §4)', () => {
  it('in person: each speaker ends their turn in order, then the vote begins', () => {
    let s = dealt(SIX, {}, {start: 4});
    expect(spyRules.phase(s)).toBe('describe:1:round:4');
    expect(spyRules.prompts(s, 4)).toEqual([
      {
        key: 'describe',
        ns: 'ds',
        options: [{arg: 'x', action: {type: 'endTurn'}}],
        context: {round: 1, kind: 'round'},
      },
    ]);
    expect(spyRules.prompts(s, 5)).toEqual([]);
    expect(decide(s, {seat: 5}, {type: 'endTurn'})).toMatchObject({rejected: 'not_speaker'});
    s = play(s, {seat: 4}, {type: 'endTurn'}).state;
    expect(spyRules.phase(s)).toBe('describe:1:round:5');
    s = describeAll(s);
    expect(s.stage).toBe('vote');
    expect(s.descriptions.map((d) => d.seat)).toEqual([4, 5, 6, 1, 2, 3]);
    expect(s.descriptions.every((d) => d.text === null)).toBe(true);
    // Nothing typed is a description in person.
    const typed = dealt(SIX);
    expect(spyRules.parseText!(typed, 1, '早餐喝的')).toBeUndefined();
    expect(decide(typed, {seat: 1}, {type: 'describe', text: '早餐喝的'})).toMatchObject({
      rejected: 'wrong_stage',
    });
  });

  it('online: the speaker’s text is the description — stored, public, and the turn passes (Q26)', () => {
    let s = dealt(SIX, {}, {mode: 'online'});
    expect(spyRules.parseText!(s, 1, '早餐常常會配它')).toEqual({
      type: 'describe',
      text: '早餐常常會配它',
    });
    expect(spyRules.parseText!(s, 2, '我覺得 3 號怪怪的')).toBeUndefined();
    const r = play(s, {seat: 1}, {type: 'describe', text: '  早餐常常   會配它 '});
    expect(r.events).toEqual([
      {type: 'Described', seat: 1, text: '早餐常常 會配它', at: T0 + 1000},
    ]);
    s = r.state;
    expect(spyRules.view(s, 'public').descriptions).toEqual([
      {round: 1, kind: 'round', seat: 1, text: '早餐常常 會配它'},
    ]);
    // ⏭️ passes: a description of nothing ("（未發言）").
    s = play(s, {seat: 2}, {type: 'endTurn'}).state;
    expect(s.descriptions[1]).toEqual({round: 1, kind: 'round', seat: 2, text: null});
  });

  it('refuses a description that says the word — in any spelling — secretly; too long or empty, plainly', () => {
    const s = dealt(SIX, {}, {mode: 'online'});
    for (const text of ['我愛喝牛奶', '牛 奶', '（牛奶）', 'ｍｉｌｋ牛奶']) {
      expect(decide(s, {seat: 1}, {type: 'describe', text})).toEqual({
        rejected: 'has_word',
        secret: true,
      });
    }
    // The other word is not checked: refusing it would tell the speaker which side they are on.
    expect(isRejection(decide(s, {seat: 1}, {type: 'describe', text: '跟豆漿很像'}))).toBe(false);
    expect(decide(s, {seat: 1}, {type: 'describe', text: '  。 '})).toMatchObject({
      rejected: 'empty',
    });
    expect(decide(s, {seat: 1}, {type: 'describe', text: '很'.repeat(101)})).toMatchObject({
      rejected: 'too_long',
      params: {max: 100},
    });
  });

  it('never refuses the 白板’s description: it has no word to say', () => {
    const s = dealt(SEVEN, {blank: true}, {mode: 'online', start: 7});
    expect(isRejection(decide(s, {seat: 7}, {type: 'describe', text: '牛奶豆漿都喝'}))).toBe(false);
  });
});

describe('the vote and the PK (07 §1)', () => {
  it('lets each living player vote for another, or abstain — pick, then ✅', () => {
    let s = describeAll(dealt(SIX));
    const prompt = spyRules.prompts(s, 1)[0]!;
    expect(prompt.options.map((o) => o.arg)).toEqual(['2', '3', '4', '5', '6', '0', 'ok']);
    expect(decide(s, {seat: 1}, {type: 'vote', target: 1})).toMatchObject({rejected: 'vote_self'});
    expect(decide(s, {seat: 1}, {type: 'confirm'})).toMatchObject({rejected: 'no_pick'});
    s = play(s, {seat: 1}, {type: 'vote', target: 3}).state;
    s = play(s, {seat: 1}, {type: 'vote', target: 4}).state; // changed before ✅
    expect(spyRules.view(s, {seat: 1}).myVote).toBe(4);
    expect(spyRules.view(s, {seat: 2}).myVote).toBeNull();
    s = play(s, {seat: 1}, {type: 'confirm'}).state;
    expect(decide(s, {seat: 1}, {type: 'vote', target: 3})).toMatchObject({
      rejected: 'vote_confirmed',
    });
    expect(spyRules.prompts(s, 1)[0]!.options).toEqual([]);
    expect(spyRules.view(s, 'public').vote!.voted).toEqual([1]);
  });

  it('puts the most voted out and tells their side; then round 2 begins', () => {
    let s = describeAll(dealt(SIX));
    const r = voteOut(s, 3, 1);
    s = r.state;
    expect(r.events.find((e) => e.type === 'VotesRevealed')).toMatchObject({top: [3], out: 3});
    // 3 was the only spy: the civilians win.
    expect(s.stage).toBe('over');
    expect(spyRules.outcome(s)).toMatchObject({winners: [1, 2, 4, 5, 6], reason: 'spies_out'});
  });

  it('sends a tie to one PK — the tied describe again, the others vote — and a second tie puts nobody out', () => {
    let s = describeAll(dealt(SIX));
    s = voteAll(s, {1: 2, 2: 1, 3: 1, 4: 2, 5: 0, 6: 0}).state;
    expect(s.stage).toBe('describe');
    expect(s.turns).toMatchObject({round: 1, kind: 'pk', order: [1, 2]});
    s = describeAll(s);
    expect(s.vote).toMatchObject({kind: 'pk', candidates: [1, 2], voters: [3, 4, 5, 6]});
    s = voteAll(s, {3: 1, 4: 2, 5: 0, 6: 0}).state;
    expect(s.reveals.at(-1)).toMatchObject({kind: 'pk', top: [1, 2], out: null});
    expect(s.stage).toBe('describe');
    expect(s.turns).toMatchObject({round: 2, kind: 'round'});
    expect(s.alive.every(Boolean)).toBe(true);
  });

  it('puts nobody out on a tie at a table without the PK, or when everyone abstains', () => {
    let s = describeAll(dealt(SIX, {exileTie: 'none'}));
    s = voteAll(s, {1: 2, 2: 1}).state;
    expect(s.turns).toMatchObject({round: 2, kind: 'round'});
    s = voteAll(describeAll(s), {}).state;
    expect(s.reveals.at(-1)).toMatchObject({top: [], out: null});
    expect(s.round).toBe(3);
  });

  it('starts the next round after the last round’s first, at a table that plays it so', () => {
    let s = describeAll(dealt(SIX, {order: 'next'}, {start: 2}));
    s = voteOut(s, 5, 1).state; // a civilian out
    expect(s.turns!.order).toEqual([3, 4, 6, 1, 2]);
    s = voteOut(describeAll(s), 4, 1).state;
    expect(s.turns!.order[0]).toBe(6);
  });
});

describe('the win checks (07 §1)', () => {
  it('ends when three are left with a spy among them (why four is the fewest)', () => {
    const roles: RoleId[] = ['civilian', 'spy', 'civilian', 'civilian'];
    let s = describeAll(dealt(roles));
    s = voteOut(s, 1, 2).state;
    expect(spyRules.outcome(s)).toMatchObject({winners: [2], reason: 'three_left'});
  });

  it('or, at a table that plays it so, once the spies’ side is as many as the civilians', () => {
    expect(
      winner(['spy', 'civilian', 'civilian', 'civilian'], [true, true, true, false], 'parity'),
    ).toBeNull();
    expect(
      winner(['spy', 'civilian', 'civilian', 'civilian'], [true, true, false, false], 'parity'),
    ).toEqual({
      winner: 'spies',
      reason: 'parity',
    });
    expect(
      winner(
        ['spy', 'blank', 'civilian', 'civilian', 'civilian'],
        [true, true, true, true, false],
        'parity',
      ),
    ).toEqual({
      winner: 'spies',
      reason: 'parity',
    });
    expect(
      winner(['spy', 'civilian', 'civilian', 'civilian'], [false, true, true, true], 'parity'),
    ).toEqual({
      winner: 'civilians',
      reason: 'spies_out',
    });
  });

  it('counts the 白板 with the spies: the civilians win only once it is out too', () => {
    let s = describeAll(dealt(SEVEN, {blank: true}));
    s = voteOut(s, 3, 1).state;
    s = voteOut(describeAll(s), 6, 1).state;
    expect(s.stage).toBe('describe'); // the 白板 is still in
    s = voteOut(describeAll(s), 7, 1).state;
    expect(spyRules.outcome(s)).toMatchObject({reason: 'spies_out', winners: [1, 2, 4, 5]});
    expect(spyRules.outcome(s)!.results.find((r) => r.seat === 7)).toMatchObject({
      role: 'blank',
      team: 'spies',
      won: false,
    });
  });
});

describe('the 白板’s guess (07 §6)', () => {
  const guessing = () => {
    let s = describeAll(dealt(SEVEN, {blank: true, blankGuess: true}));
    s = voteOut(s, 7, 1).state;
    return s;
  };

  it('asks the 白板 voted out to guess the civilians’ word — typed, in person too', () => {
    const s = guessing();
    expect(s.stage).toBe('guess');
    expect(spyRules.phase(s)).toBe('guess:7');
    expect(spyRules.prompts(s, 7)).toEqual([
      {key: 'guess', ns: 'gs', options: [{arg: '0', action: {type: 'pass'}}]},
    ]);
    expect(spyRules.parseText!(s, 7, '牛奶')).toEqual({type: 'guess', text: '牛奶'});
    expect(spyRules.parseText!(s, 1, '牛奶')).toBeUndefined();
    expect(decide(s, {seat: 1}, {type: 'guess', text: '牛奶'})).toMatchObject({
      rejected: 'not_your_turn',
    });
  });

  it('a right guess — however it is spelled — wins it for the spies’ side', () => {
    const r = play(guessing(), {seat: 7}, {type: 'guess', text: '牛 奶！'});
    expect(r.events).toEqual([
      {type: 'Guessed', seat: 7, text: '牛 奶！', right: true},
      {type: 'GameOver', winner: 'spies', reason: 'blank_guessed'},
    ]);
    expect(spyRules.outcome(r.state)?.winners).toEqual([3, 6, 7]);
  });

  it('a wrong guess, or 🙅, and the game goes on', () => {
    const wrong = play(guessing(), {seat: 7}, {type: 'guess', text: '豆漿'});
    expect(wrong.events[0]).toEqual({type: 'Guessed', seat: 7, text: '豆漿', right: false});
    expect(wrong.state.stage).toBe('describe');
    expect(wrong.state.round).toBe(2);
    const passed = play(guessing(), {seat: 7}, {type: 'pass'});
    expect(passed.state.guess).toEqual({seat: 7, round: 1, text: null, right: false});
  });

  it('isn’t asked without the variant', () => {
    let s = describeAll(dealt(SEVEN, {blank: true}));
    s = voteOut(s, 7, 1).state;
    expect(s.stage).toBe('describe');
  });
});

describe('deadlines and defaults (03 §7, 07 §6)', () => {
  it('starts no turn before the round began: a move during the intro leaves the next speaker the whole time', () => {
    // The round's first turn begins at the intro's end (T0 here); a fake speaker moves at once, 20 s "before" it.
    const s = dealt(SIX, {timers: true}, {mode: 'online'});
    const early = play(s, {seat: 1}, {type: 'describe', text: '常見的東西'}, T0 - 20_000).state;
    expect(early.turns!.since).toBe(T0);
    expect(spyRules.deadlines!(early)[0]).toMatchObject({key: 'describe', at: T0 + 60_000});
  });

  it('times a description from its turn, without the halfway reminder; a vote and a guess with it', () => {
    const s = dealt(SIX, {timers: true}, {mode: 'online'});
    expect(spyRules.deadlines!(s)).toEqual([
      {key: 'describe', at: T0 + 60_000, action: {type: 'timeout', phase: 'describe:1:round:1'}},
    ]);
    const v = describeAll(s, () => '常見的東西');
    expect(spyRules.deadlines!(v)).toEqual([
      {
        key: 'vote',
        at: v.since + 45_000,
        from: v.since,
        action: {type: 'timeout', phase: 'vote:1:round'},
      },
    ]);
    expect(spyRules.deadlines!(dealt(SIX, {timers: true, describeSeconds: 0}))).toEqual([]);
    expect(spyRules.deadlines!(dealt(SIX))).toEqual([]);
  });

  it('a speaker who never describes is skipped — "（未發言）" — and can still be voted for', () => {
    const s = dealt(SIX, {timers: true}, {mode: 'online'});
    const r = play(s, 'system', {type: 'timeout', phase: 'describe:1:round:1'}, T0 + 60_000);
    expect(r.events).toEqual([
      {
        type: 'DefaultsApplied',
        stage: 'describe',
        round: 1,
        by: 'timeout',
        seats: [1],
        at: T0 + 60_000,
      },
      {type: 'TurnEnded', seat: 1, at: T0 + 60_000},
    ]);
    expect(r.state.descriptions[0]).toEqual({round: 1, kind: 'round', seat: 1, text: null});
  });

  it('a vote at its deadline: a pick made counts, a missing one abstains', () => {
    let s = describeAll(dealt(SIX, {timers: true}));
    s = castAt(s, 1, 3).state;
    s = play(s, {seat: 2}, {type: 'vote', target: 3}).state; // picked, not confirmed
    const r = play(s, 'system', {type: 'timeout', phase: 'vote:1:round'}, s.since + 45_000);
    expect(r.events[0]).toMatchObject({
      type: 'DefaultsApplied',
      stage: 'vote',
      seats: [2, 3, 4, 5, 6],
    });
    expect(r.state.reveals[0]).toMatchObject({out: 3, late: [2, 3, 4, 5, 6]});
  });

  it('the host’s ⏭️ applies the same defaults; a stale phase does nothing', () => {
    const s = dealt(SIX);
    expect(spyRules.skip!(s)).toEqual({type: 'skip', phase: 'describe:1:round:1'});
    expect(decide(s, {seat: 1}, {type: 'skip', phase: 'describe:1:round:1'})).toMatchObject({
      rejected: 'not_a_seat',
    });
    expect(decide(s, 'host', {type: 'skip', phase: 'vote:1:round'})).toMatchObject({
      rejected: 'stale',
    });
    const r = play(s, 'host', {type: 'skip', phase: 'describe:1:round:1'});
    expect(r.events[0]).toMatchObject({type: 'DefaultsApplied', by: 'host', seats: [1]});
  });

  it('the 白板 at its deadline guesses nothing', () => {
    let s = describeAll(dealt(SEVEN, {blank: true, blankGuess: true, timers: true}));
    s = voteOut(s, 7, 1).state;
    const r = play(s, 'system', {type: 'timeout', phase: 'guess:7'}, s.since + 60_000);
    expect(r.events.slice(0, 2)).toEqual([
      {
        type: 'DefaultsApplied',
        stage: 'guess',
        round: 1,
        by: 'timeout',
        seats: [7],
        at: s.since + 60_000,
      },
      {type: 'Guessed', seat: 7, text: null, right: false},
    ]);
  });

  it('waits for whom it says: the speaker, the voters still to confirm, the 白板 guessing', () => {
    const s = dealt(SIX);
    expect(spyRules.awaited!(s)).toEqual([1]);
    let v = describeAll(s);
    v = castAt(v, 2, 3).state;
    expect(spyRules.awaited!(v)).toEqual([1, 3, 4, 5, 6]);
  });
});

describe('a seat that leaves (Q22, 07 §6)', () => {
  it('is out at once, its side told, and the round goes on without it', () => {
    let s = dealt(SIX, {}, {start: 1});
    s = play(s, 'system', {type: 'left', seat: 1}).state;
    expect(s.outs).toEqual([{seat: 1, round: 1, how: 'left'}]);
    expect(spyRules.view(s, {seat: 2}).outs[0]!.role).toBe('civilian');
    expect(spyRules.phase(s)).toBe('describe:1:round:2');
    s = play(s, 'system', {type: 'left', seat: 4}).state; // still to speak: skipped
    s = describeAll(s);
    expect(s.descriptions.map((d) => d.seat)).toEqual([2, 3, 5, 6]);
    expect(s.vote!.voters).toEqual([2, 3, 5, 6]);
    expect(decide(s, {seat: 1}, {type: 'vote', target: 3})).toMatchObject({rejected: 'out'});
  });

  it('leaves the vote — a ballot for it is cast again — and the last ✅ reveals', () => {
    let s = describeAll(dealt(SIX));
    for (const seat of [2, 4, 5, 6]) s = castAt(s, seat, seat === 5 ? 1 : 3).state;
    s = castAt(s, 3, 5).state;
    // 1 hasn't voted; 3 voted for 5, who leaves: 3 votes again.
    s = play(s, 'system', {type: 'left', seat: 5}).state;
    expect(s.vote!.ballots[2]).toBeNull();
    expect(s.vote!.confirmed[2]).toBe(false);
    s = castAt(s, 1, 3).state;
    s = castAt(s, 3, 1).state;
    expect(s.reveals[0]).toMatchObject({out: 3});
  });

  it('ends the game when it was the last spy — and its result isn’t counted', () => {
    const s = play(dealt(SIX), 'system', {type: 'left', seat: 3});
    expect(s.events.at(-1)).toEqual({type: 'GameOver', winner: 'civilians', reason: 'spies_out'});
    expect(spyRules.outcome(s.state)!.results.find((r) => r.seat === 3)).toMatchObject({
      left: true,
    });
  });

  it('ends a guess the 白板 leaves', () => {
    let s = describeAll(dealt(SEVEN, {blank: true, blankGuess: true}));
    s = voteOut(s, 7, 1).state;
    const r = play(s, 'system', {type: 'left', seat: 7});
    expect(r.events.slice(0, 2)).toEqual([
      {type: 'SeatLeft', seat: 7, at: expect.any(Number)},
      {type: 'Guessed', seat: 7, text: null, right: false},
    ]);
    expect(r.state.stage).toBe('describe');
  });

  it('is recorded once, from the system only', () => {
    const s = dealt(SIX);
    expect(decide(s, {seat: 2}, {type: 'left', seat: 1})).toMatchObject({rejected: 'not_a_seat'});
    const left = play(s, 'system', {type: 'left', seat: 2}).state;
    expect(play(left, 'system', {type: 'left', seat: 2}).events).toEqual([]);
    expect(spyRules.leave!(left, 2)).toEqual({type: 'left', seat: 2});
  });
});

describe('table talk online (04 §8)', () => {
  it('is silent while the round goes on and the 白板 guesses; the vote is the table’s to discuss', () => {
    const s = dealt(SIX, {}, {mode: 'online'});
    expect(spyRules.talk!(s, 2)).toBeNull();
    const v = describeAll(s, () => '常見');
    expect(spyRules.talk!(v, 2)).toEqual({channel: 'table', to: [1, 3, 4, 5, 6]});
    const out = voteAll(v, {1: 2, 3: 2, 4: 2, 5: 2, 6: 2, 2: 1}).state;
    expect(spyRules.talk!(out, 2)).toEqual({channel: 'out', to: []});
  });
});

describe('fake players (dev)', () => {
  it('speak, vote another and confirm, and never guess', () => {
    const rng = createRng('fake');
    const s = dealt(SIX);
    expect(spyRules.autoplay!(s, 1, rng)).toEqual({type: 'endTurn'});
    expect(spyRules.autoplay!(s, 2, rng)).toBeUndefined();
    const online = dealt(SIX, {}, {mode: 'online'});
    expect(spyRules.autoplay!(online, 1, rng)).toMatchObject({type: 'describe'});
    const v = describeAll(s);
    const pick = spyRules.autoplay!(v, 1, rng)!;
    expect(pick.type).toBe('vote');
    if (pick.type === 'vote') expect(pick.target).not.toBe(1);
    expect(spyRules.autoplay!(play(v, {seat: 1}, pick).state, 1, rng)).toEqual({type: 'confirm'});
  });
});

describe('statistics (08 §4.4)', () => {
  it('counts the rounds lived through, round 1 exits, the votes on the spies’ side, the descriptions, the guess', () => {
    let s = describeAll(dealt(SEVEN, {blank: true, blankGuess: true}, {mode: 'online'}), (seat) =>
      seat === 1 ? '早上喝的' : '常見',
    );
    s = voteOut(s, 7, 1).state;
    s = play(s, {seat: 7}, {type: 'guess', text: '果汁'}).state;
    s = voteOut(
      describeAll(s, () => '好喝'),
      3,
      1,
    ).state;
    s = voteOut(
      describeAll(s, () => '冰的'),
      6,
      1,
    ).state;
    expect(s.stage).toBe('over');
    const stats = Object.fromEntries(spyRules.stats!(s).map((x) => [x.seat, x.stats]));
    expect(stats[7]).toMatchObject({
      rounds: 0,
      votedOut: 1,
      outRound1: 1,
      guesses: 1,
      guessesRight: 0,
    });
    expect(stats[3]).toMatchObject({rounds: 1, votedOut: 1, outRound1: 0});
    expect(stats[2]).toMatchObject({rounds: 3, votes: 3, votesOnSpies: 3, described: 3});
    // Voted out, 7 and then 3 voted for 1: a civilian.
    expect(stats[1]).toMatchObject({votes: 3, votesOnSpies: 3});
    expect(stats[7]).toMatchObject({votes: 1, votesOnSpies: 0});
    expect(stats[3]).toMatchObject({votes: 2, votesOnSpies: 1});
  });
});

describe('the record’s pair', () => {
  it('is told at the end, with both words', () => {
    let s = describeAll(dealt(SIX));
    s = voteOut(s, 3, 1).state;
    const v = spyRules.view(s, {seat: 1});
    expect(v.words).toEqual(WORDS);
    expect(v.pair).toEqual({id: 7, category: 'drink', difficulty: 'easy'});
    expect(v.roles).toEqual(SIX);
  });

  it('a game ended early shows every word and role, without an outcome (15 §5)', () => {
    const shown = spyRules.reveal!(dealt(SIX));
    expect(spyRules.outcome(shown)).toBeUndefined();
    expect(spyRules.view(shown, 'omniscient')).toMatchObject({roles: SIX, words: WORDS});
  });
});
