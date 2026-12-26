import fc from 'fast-check';
import {describe, expect, it} from 'vitest';
import {isRejection, type Actor, type Rejection, type Viewer} from '../src/contract.js';
import {createRng} from '../src/rng.js';
import {
  assertHidden,
  deepEqual,
  playRandom,
  replay,
  TEST_EPOCH,
  viewersOf,
} from '../src/testkit/index.js';
import {
  toyGame,
  toyRules,
  toyUi,
  type ToyAction,
  type ToyChoice,
  type ToyEvent,
  type ToySettings,
  type ToyState,
} from '../src/toy/index.js';

const T0 = TEST_EPOCH;

/** A game just after setup, with the lucky number and the oracle chosen by the test. */
function started(
  players: number,
  settings: Partial<ToySettings> = {},
  deal: {lucky?: ToyChoice; oracle?: number | null} = {},
): ToyState {
  const s: ToySettings = {...toyRules.settings.defaults(players, 'in_person'), ...settings};
  const events: ToyEvent[] = [
    {
      type: 'Dealt',
      players,
      settings: s,
      lucky: deal.lucky ?? 2,
      oracle: deal.oracle === undefined ? (s.oracle ? 1 : null) : deal.oracle,
    },
    {type: 'RoundStarted', round: 1, at: T0},
  ];
  return events.reduce(toyRules.evolve, toyRules.initial());
}

function decide(state: ToyState, actor: Actor, action: ToyAction, now = T0 + 1000) {
  return toyRules.decide(state, {actor, now, action}, createRng('unused'));
}

/** Apply a command that must be accepted. */
function play(state: ToyState, actor: Actor, action: ToyAction, now = T0 + 1000) {
  const result = decide(state, actor, action, now);
  if (isRejection(result)) throw new Error(`rejected: ${result.rejected}`);
  return {state: result.reduce(toyRules.evolve, state), events: result};
}

const vote = (state: ToyState, seat: number, choice: ToyChoice, now?: number) =>
  play(state, {seat}, {type: 'vote', choice}, now);

/** Every seat votes, in seat order. */
function round(state: ToyState, choices: ToyChoice[]) {
  let s = state;
  let events: ToyEvent[] = [];
  choices.forEach((choice, i) => {
    const r = vote(s, i + 1, choice);
    s = r.state;
    events = [...events, ...r.events];
  });
  return {state: s, events};
}

describe('setup', () => {
  it('draws the lucky number and the oracle, and starts round 1', () => {
    const events = toyRules.setup({
      players: 5,
      settings: toyRules.settings.defaults(5, 'in_person'),
      mode: 'in_person',
      rng: createRng('s'),
      now: T0,
    });
    const [dealt, started1] = events;
    expect(dealt?.type).toBe('Dealt');
    if (dealt?.type !== 'Dealt') return;
    expect([1, 2]).toContain(dealt.lucky);
    expect(dealt.oracle).toBeGreaterThanOrEqual(1);
    expect(dealt.oracle).toBeLessThanOrEqual(5);
    expect(started1).toEqual({type: 'RoundStarted', round: 1, at: T0});
  });

  it('deals no oracle when the setting is off', () => {
    const [dealt] = toyRules.setup({
      players: 4,
      settings: {rounds: 3, oracle: false, voteSeconds: 0},
      mode: 'in_person',
      rng: createRng('s'),
      now: T0,
    });
    expect(dealt).toMatchObject({type: 'Dealt', oracle: null});
  });
});

describe('a round', () => {
  it('keeps picks secret and changeable until the last one, then reveals the majority', () => {
    let s = started(3);
    expect(vote(s, 1, 1).events).toEqual([{type: 'Voted', seat: 1, choice: 1}]);
    s = vote(s, 1, 1).state;
    expect(decide(s, {seat: 1}, {type: 'vote', choice: 1})).toEqual([]); // the same pick again
    s = vote(s, 1, 2).state; // changed
    s = vote(s, 2, 1).state;
    const last = vote(s, 3, 1);
    expect(last.events).toEqual([
      {type: 'Voted', seat: 3, choice: 1},
      {type: 'RoundRevealed', round: 1, votes: [2, 1, 1], winner: 1, tie: false},
      {type: 'RoundStarted', round: 2, at: T0 + 1000},
    ]);
    expect(last.state.scores).toEqual([0, 1, 1]);
    expect(last.state.round).toBe(2);
    expect(last.state.votes).toEqual([null, null, null]);
  });

  it('gives a tie to the lucky number, which is then public', () => {
    const s = started(4, {}, {lucky: 2});
    const r = round(s, [1, 1, 2, 2]);
    expect(r.events).toContainEqual({
      type: 'RoundRevealed',
      round: 1,
      votes: [1, 1, 2, 2],
      winner: 2,
      tie: true,
    });
    expect(r.state.scores).toEqual([0, 0, 1, 1]);
    expect(toyRules.view(r.state, {seat: 2}).lucky).toBe(2);
  });

  it('closes on the deadline: a missing pick is no pick', () => {
    let s = started(3, {voteSeconds: 30}, {lucky: 1});
    expect(toyRules.deadlines!(s)).toEqual([
      {key: 'vote', at: T0 + 30_000, from: T0, action: {type: 'timeout', round: 1}},
    ]);
    s = vote(s, 2, 2).state;
    // The round waits for the seats that haven't picked: the reminder and the host's 🔔 go to them.
    expect(toyRules.awaited!(s)).toEqual([1, 3]);
    const closed = play(s, 'system', {type: 'timeout', round: 1}, T0 + 30_000);
    expect(closed.events[0]).toEqual({
      type: 'RoundRevealed',
      round: 1,
      votes: [null, 2, null],
      winner: 2,
      tie: false,
    });
  });

  it('refuses a stale or misplaced timeout', () => {
    const s = started(3, {voteSeconds: 30});
    expect(decide(s, 'system', {type: 'timeout', round: 2})).toEqual({rejected: 'stale_timeout'});
    expect(decide(s, {seat: 1}, {type: 'timeout', round: 1})).toEqual({rejected: 'not_a_seat'});
  });

  it('refuses a vote from outside the game or for something else than 1 or 2', () => {
    const s = started(3);
    expect(decide(s, 'host', {type: 'vote', choice: 1})).toEqual({rejected: 'not_a_seat'});
    expect(decide(s, 'system', {type: 'vote', choice: 1})).toEqual({rejected: 'not_a_seat'});
    expect(decide(s, {seat: 4}, {type: 'vote', choice: 1})).toEqual({rejected: 'not_a_seat'});
    expect(decide(s, {seat: 1}, {type: 'vote', choice: 3 as ToyChoice})).toEqual({
      rejected: 'bad_choice',
    });
  });
});

describe('the end', () => {
  it('ends after the last round: the best score wins, ties share the win', () => {
    let s = started(3, {rounds: 1}, {oracle: 2});
    const r = round(s, [1, 1, 2]);
    s = r.state;
    expect(r.events.at(-1)).toEqual({type: 'GameOver', winners: [1, 2]});
    expect(toyRules.outcome(s)).toEqual({
      winners: [1, 2],
      reason: 'most_points',
      results: [
        {seat: 1, won: true, role: 'villager'},
        {seat: 2, won: true, role: 'oracle'},
        {seat: 3, won: false, role: 'villager'},
      ],
    });
    expect(toyRules.phase(s)).toBe('over');
    expect(toyRules.prompts(s, 1)).toEqual([]);
    expect(decide(s, {seat: 1}, {type: 'vote', choice: 1})).toEqual({rejected: 'game_over'});
    expect(toyRules.stats!(s)).toEqual([
      {seat: 1, stats: {points: 1}},
      {seat: 2, stats: {points: 1}},
      {seat: 3, stats: {points: 0}},
    ]);
  });
});

describe('views (S1, S2)', () => {
  it('shows a seat its own pick and role, never another seat’s pick or the lucky number', () => {
    let s = started(3, {}, {lucky: 1, oracle: 3});
    s = vote(s, 1, 2).state;
    const v1 = toyRules.view(s, {seat: 1});
    expect(v1).toMatchObject({me: 1, myVote: 2, myRole: 'villager', lucky: null, voted: [1]});
    expect(toyRules.view(s, {seat: 2})).toMatchObject({myVote: null, voted: [1], lucky: null});
    expect(toyRules.view(s, {seat: 3})).toMatchObject({myRole: 'oracle', lucky: 1});
    expect(toyRules.view(s, 'public')).toMatchObject({me: null, myRole: null, lucky: null});
  });

  it('has no omniscient view before the end, and one after', () => {
    const s = started(3, {rounds: 1}, {oracle: 2, lucky: 2});
    expect(() => toyRules.view(s, 'omniscient')).toThrow(/S2/);
    const over = round(s, [1, 1, 1]).state;
    expect(toyRules.view(over, 'omniscient')).toMatchObject({oracle: 2, lucky: 2, over: true});
  });

  it('offers each seat the vote prompt while picking, tagged with the round', () => {
    const s = started(3);
    expect(toyRules.prompts(s, 2)).toEqual([
      {
        key: 'vote',
        ns: 'v',
        options: [
          {arg: '1', action: {type: 'vote', choice: 1}},
          {arg: '2', action: {type: 'vote', choice: 2}},
        ],
        context: {round: 1},
      },
    ]);
    expect(toyRules.prompts(s, 4)).toEqual([]);
  });
});

describe('typed picks and fake players', () => {
  it('reads 1 or 2 (full-width too) while picking, and nothing else', () => {
    const s = started(3);
    expect(toyRules.parseText!(s, 1, ' 1 ')).toEqual({type: 'vote', choice: 1});
    expect(toyRules.parseText!(s, 1, '２')).toEqual({type: 'vote', choice: 2});
    expect(toyRules.parseText!(s, 1, '3')).toBeUndefined();
    expect(toyRules.parseText!(s, 1, 'hello')).toBeUndefined();
    expect(toyRules.parseText!(s, 9, '1')).toBeUndefined();
    const over = round(started(2, {rounds: 1, oracle: false}), [1, 2]).state;
    expect(toyRules.parseText!(over, 1, '1')).toBeUndefined();
  });

  it('autoplays one pick a round, then waits', () => {
    const s = started(3);
    expect(toyRules.autoplay!(s, 1, createRng('x'))).toMatchObject({type: 'vote'});
    expect(toyRules.autoplay!(vote(s, 1, 2).state, 1, createRng('x'))).toBeUndefined();
  });
});

describe('settings', () => {
  it('defaults by mode: a timer online, none in person', () => {
    expect(toyRules.settings.defaults(5, 'in_person')).toEqual({
      rounds: 3,
      oracle: true,
      voteSeconds: 0,
    });
    expect(toyRules.settings.defaults(5, 'online')).toEqual({
      rounds: 3,
      oracle: true,
      voteSeconds: 60,
    });
  });

  it('falls back to defaults for values it does not know', () => {
    expect(toyRules.settings.schema.parse({})).toEqual({rounds: 3, oracle: true, voteSeconds: 0});
    expect(toyRules.settings.schema.parse({rounds: 4, oracle: 'yes', voteSeconds: 60})).toEqual({
      rounds: 3,
      oracle: true,
      voteSeconds: 60,
    });
  });

  it('explains a combination that cannot start, and the UI words it', () => {
    const issues = toyRules.settings.validate(
      {rounds: 3, oracle: true, voteSeconds: 0},
      2,
      'in_person',
    );
    expect(issues).toEqual([{code: 'oracle_needs_3', params: {min: 3}}]);
    expect(toyUi.issue(issues[0]!, 'zh')).toBe('先知需要至少 3 位玩家');
    expect(
      toyRules.settings.validate({rounds: 3, oracle: false, voteSeconds: 0}, 2, 'online'),
    ).toEqual([]);
  });

  it('every menu value parses, and the UI can word it', () => {
    for (const field of toyRules.settings.fields) {
      for (const value of field.values) {
        const parsed: Record<string, unknown> = {
          ...toyRules.settings.schema.parse({[field.key]: value}),
        };
        expect(parsed[field.key]).toBe(value);
        expect(toyUi.settingValue(field.key, value, 'zh')).not.toBe('');
      }
      expect(toyUi.settingLabel(field.key, 'en')).not.toBe(field.key);
    }
  });
});

describe('events', () => {
  it('marks the deal and the picks secret', () => {
    const s = started(3);
    expect(toyRules.secret!({type: 'Voted', seat: 1, choice: 1})).toBe(true);
    expect(
      toyRules.secret!({
        type: 'Dealt',
        players: 3,
        settings: s.settings,
        lucky: 1,
        oracle: null,
      }),
    ).toBe(true);
    expect(toyRules.secret!({type: 'RoundStarted', round: 1, at: T0})).toBe(false);
  });
});

// --- properties (03 §14): random legal play, many seeds ----------------------------------------------------

const settingsArb = fc.record({
  rounds: fc.constantFrom<ToySettings['rounds']>(1, 3, 5),
  oracle: fc.boolean(),
  voteSeconds: fc.constantFrom<ToySettings['voteSeconds']>(0, 30, 60, 120),
});

/** Player counts and settings the game accepts (the oracle needs 3 players). */
const gameArb = fc
  .record({
    players: fc.integer({min: 2, max: 10}),
    settings: settingsArb,
    seed: fc.string({minLength: 1, maxLength: 24}),
  })
  .map((g) => (g.players < 3 ? {...g, settings: {...g.settings, oracle: false}} : g));

describe('properties', () => {
  it('every random game ends, and replaying its log rebuilds the same state', () => {
    fc.assert(
      fc.property(gameArb, ({players, settings, seed}) => {
        const result = playRandom(toyGame, {players, settings, seed, timeouts: 0.2});
        expect(result.outcome.winners.length).toBeGreaterThan(0);
        expect(deepEqual(replay(toyGame, result.events), result.state)).toBe(true);
      }),
      {numRuns: 200},
    );
  });

  it('the same seed plays the same game', () => {
    fc.assert(
      fc.property(gameArb, ({players, settings, seed}) => {
        const a = playRandom(toyGame, {players, settings, seed});
        const b = playRandom(toyGame, {players, settings, seed});
        expect(b.events).toEqual(a.events);
      }),
      {numRuns: 50},
    );
  });

  it('no viewer can tell another seat’s pick, the lucky number or the oracle (S1)', () => {
    fc.assert(
      fc.property(gameArb, ({players, settings, seed}) => {
        const states: ToyState[] = [];
        playRandom(toyGame, {
          players,
          settings,
          seed,
          onEvent: (state) => states.push(state as ToyState),
        });
        for (const state of states) {
          if (state.over || state.round === 0) continue;
          const viewers = viewersOf(toyGame, state, players);
          const others = (...except: number[]): Viewer[] =>
            viewers.filter((v) => typeof v !== 'object' || !except.includes(v.seat));
          // A seat's pick, flipped, changes nothing anyone else sees.
          state.votes.forEach((choice, i) => {
            if (choice === null) return;
            const flipped = {...state, votes: state.votes.with(i, choice === 1 ? 2 : 1)};
            assertHidden(toyGame, state, flipped, others(i + 1));
          });
          // Another lucky number changes nothing, except for the oracle, until it is revealed.
          if (!state.luckyRevealed) {
            const other: ToyState = {...state, lucky: state.lucky === 1 ? 2 : 1};
            assertHidden(toyGame, state, other, others(...(state.oracle ? [state.oracle] : [])));
          }
          // Another oracle changes nothing for anyone but the two seats concerned.
          if (state.oracle !== null) {
            const moved = (state.oracle % players) + 1;
            assertHidden(toyGame, state, {...state, oracle: moved}, others(state.oracle, moved));
          }
        }
      }),
      {numRuns: 100},
    );
  });
});

describe('the UI', () => {
  const ctx = {
    lang: 'zh' as const,
    code: '4821',
    mode: 'in_person' as const,
    seats: [
      {seat: 1, name: '小明', host: true, fake: false, status: 'active' as const},
      {seat: 2, name: '阿華', host: false, fake: false, status: 'active' as const},
      {seat: 3, name: '小王', host: false, fake: false, status: 'left' as const},
    ],
  };

  it('draws the board for a seat: who has picked, scores, and the lucky number once public', () => {
    let s = started(3, {}, {lucky: 1, oracle: 2});
    s = vote(s, 1, 2).state;
    const board = toyUi.board(toyRules.view(s, {seat: 1}), {...ctx, me: 1});
    expect(board.silent).toBe(true);
    expect(board.text).toContain('🧪 多數決（測試）｜桌號 4821');
    expect(board.text).toContain('🗳️ 投票中 1/3');
    expect(board.text).toContain('1 號 小明 🏠（你）　0 分 ✅');
    expect(board.text).toContain('2 號 阿華　0 分 ⏳');
    expect(board.text).toContain('3 號 小王 🚪　0 分 ⏳');
    expect(board.text).toContain('幸運數字：？');
    const tie = round(started(4, {}, {lucky: 2}), [1, 1, 2, 2]).state;
    expect(toyUi.board(toyRules.view(tie, {seat: 1}), {...ctx, me: 1}).text).toContain(
      '幸運數字：2',
    );
  });

  it('shows the oracle the same board as everyone else: the board is public (S4)', () => {
    const s = started(3, {}, {lucky: 1, oracle: 2});
    const without = (seat: number) =>
      toyUi.board(toyRules.view(s, {seat}), {...ctx, me: seat}).text.replace('（你）', '');
    expect(without(2)).toBe(without(3));
    expect(without(2)).toContain('幸運數字：？');
  });

  it('marks the current pick on the prompt and on the card', () => {
    let s = started(3, {}, {lucky: 1});
    s = vote(s, 1, 2).state;
    const [p] = toyRules.prompts(s, 1);
    const msg = toyUi.prompt(p!, toyRules.view(s, {seat: 1}), {...ctx, me: 1});
    expect(msg.buttons).toEqual([
      [
        {label: '1', option: '1'},
        {label: '2 ✓', option: '2'},
      ],
    ]);
    expect(msg.text).toContain('你目前選：2');
    expect(toyUi.card(toyRules.view(s, {seat: 1}), [p!], {...ctx, me: 1})).toEqual({
      title: '選 1 或 2｜第 1 輪',
      table: ['1 你 0', '2 阿華 0', '3 小王 0'],
      waits: [2, 3],
      rows: [
        [
          {label: '1 號球', prompt: 'vote', option: '1'},
          {label: '✓ 2 號球', prompt: 'vote', option: '2'},
        ],
      ],
      chapter: '第 1 輪',
    });
    s = round(s, [2, 2, 1]).state;
    expect(toyUi.history!(toyRules.view(s, {seat: 1}), ctx)[0]!.text).toBe(
      '📜 紀錄\n第 1 輪：2 勝出（投 1：3 號 小王；投 2：1 號 小明、2 號 阿華）',
    );
  });

  it('announces a result from the views before and after', () => {
    const s = started(3, {rounds: 1}, {lucky: 2, oracle: 1});
    const before = toyRules.view(s, {seat: 2});
    const after = toyRules.view(round(s, [1, 2, 2]).state, {seat: 2});
    const texts = toyUi.announce(before, after, {...ctx, me: 2}).map((m) => m.text);
    expect(texts).toEqual([
      '🗳️ 第 1 輪結果：2 勝出（2 對 1）\n投 1：1 號 小明\n投 2：2 號 阿華、3 號 小王',
      '🏆 遊戲結束！贏家：2 號 阿華、3 號 小王（1 分）',
    ]);
  });

  it('turns the card into the result: the best score, and everyone’s', () => {
    const over = toyRules.view(
      round(started(3, {rounds: 1}, {lucky: 2, oracle: 1}), [1, 2, 2]).state,
      'omniscient',
    );
    expect(toyUi.result(over, {...ctx, me: 2})).toEqual({
      title: '🏆 遊戲結束｜最高 1 分',
      table: ['1 小明 0', '2 你 1 🏆', '3 小王 1 🏆'],
    });
  });

  it('spoilers the role on a card that looks the same for every role (S4, S5)', () => {
    const s = started(3, {}, {lucky: 2, oracle: 1});
    const oracle = toyUi.roleCard!(toyRules.view(s, {seat: 1}), {...ctx, me: 1});
    const villager = toyUi.roleCard!(toyRules.view(s, {seat: 2}), {...ctx, me: 2});
    expect(oracle.protect).toBe(true);
    const visible = (m: typeof oracle) => {
      const [r] = m.spoilers!;
      return m.text.slice(0, r!.offset) + m.text.slice(r!.offset + r!.length);
    };
    expect(visible(oracle)).toBe(visible(villager));
    expect(oracle.text).toContain('先知：幸運數字是 2');
    expect(toyUi.peek!(toyRules.view(s, {seat: 2}), {...ctx, me: 2})).toBe(
      '你是村民：你不知道幸運數字',
    );
  });

  it('words rejections and the ack', () => {
    const rejection: Rejection = {rejected: 'game_over'};
    expect(toyUi.rejection(rejection, 'en')).toBe('The game is over');
    expect(toyUi.rejection({rejected: 'whatever'}, 'zh')).toBe('現在不能這樣做');
    expect(toyUi.ack!({type: 'vote', choice: 1}, 'zh')).toBe('✅ 已投票');
    expect(toyUi.rules('en')).toContain('Majority');
  });
});
