import type {GameDef, Prompt, RenderContext, Viewer} from '@boardless/engine';
import {toyGame, toyRules, toyUi, type ToyState} from '@boardless/engine/toy';
import {assertHidden, assertPlainJson, playRandom} from '@boardless/engine/testkit';
import {describe, expect, it} from 'vitest';
import {ActRequest, announced, observe, waits} from '../src/index.js';
import {sampleRequest, sampleTable} from '../src/testkit/index.js';
import {toy, toyRequest, toyState, voted} from './toy.js';

const {table} = sampleTable({players: 3});

/** The toy game with parts of its rules or its screens replaced. */
const toyWith = (module: object, ui: object = {}): GameDef =>
  ({module: {...toyRules, ...module}, ui: {...toyUi, ...ui}}) as unknown as GameDef;

const VOTE: Prompt<unknown> = {
  key: 'vote',
  ns: 'v',
  options: [
    {arg: '1', action: {}},
    {arg: '2', action: {}},
  ],
};
const ASIDE = [{arg: 'ab', action: {}, aside: true}];

describe('a request', () => {
  it('is what the seat sees, with what the bot knows of the table', () => {
    const state = toyState();
    const view = toyRules.view(state, {seat: 2});
    const ctx = {...table, me: 2};
    const request = toyRequest({news: [{kind: 'refused', text: '已經投過了'}]});
    expect(request).toEqual({
      protocol: 1,
      id: 'g7:2:4:2',
      profile: 'toy.random',
      game: {id: 'g7', type: 'toy', rulesVersion: 1, mode: 'online', lang: 'zh'},
      seat: 2,
      step: 4,
      now: 1_500,
      respondBy: 31_500,
      seats: [
        {seat: 1, name: 'P1', kind: 'human', status: 'active'},
        {seat: 2, name: 'P2', kind: 'ai', status: 'active'},
        {seat: 3, name: 'P3', kind: 'human', status: 'active'},
      ],
      settings: {rounds: 1},
      news: [{kind: 'refused', text: '已經投過了'}],
      view,
      prompts: [
        {
          key: 'vote',
          text: toyUi.prompt(toyRules.prompts(state, 2)[0]!, view, ctx).text,
          options: [
            {arg: '1', label: '1'},
            {arg: '2', label: '2'},
          ],
          deadline: 61_000,
        },
      ],
      talk: {channel: 'table', label: '💬'},
      rendered: {
        board: toyUi.board(view, ctx).text,
        sections: [],
        roleCard: toyUi.roleCard!(view, ctx).text,
        peek: '你是先知：幸運數字是 1',
        record: '📜 紀錄\n還沒有結果',
      },
      rules: toyUi.rules('zh'),
    });
    expect(ActRequest.parse(request)).toEqual(request);
    assertPlainJson(request);
  });

  it('is in the table’s language and mode', () => {
    const en = toyRequest({table: {...table, lang: 'en', mode: 'in_person'}});
    expect(en.game).toMatchObject({lang: 'en', mode: 'in_person'});
    expect(en.rules).toBe(toyUi.rules('en'));
    expect(en.rendered.peek).toBe('You are: Oracle: the lucky number is 1');
  });
});

describe('what a seat may do', () => {
  const promptsOf = (def: GameDef) => observe(def, toyState(), 2, table).prompts;

  it('its options have the labels of the buttons people press', () => {
    expect(toyRequest({state: voted(toyState(), 2, 1)}).prompts[0]!.options).toEqual([
      {arg: '1', label: '1 ✓'},
      {arg: '2', label: '2'},
    ]);
  });

  it('an option the screen does not draw is offered by its arg, as a press of it would work', () => {
    expect(promptsOf(toyWith({}, {prompt: () => ({text: '🗳️'})}))[0]!.options).toEqual([
      {arg: '1', label: '1'},
      {arg: '2', label: '2'},
    ]);
  });

  it('a prompt without options is a part done: not in the request', () => {
    const def = toyWith({
      prompts: () => [
        {...VOTE, options: []},
        {...VOTE, key: 'lady'},
      ],
    });
    expect(promptsOf(def).map((p) => p.key)).toEqual(['lady']);
  });

  it('an untimed stage has no deadline, nor has a prompt that waits on nobody', () => {
    expect(observe(toy, toyState({voteSeconds: 0}), 2, table).prompts[0]).not.toHaveProperty(
      'deadline',
    );
    const [prompt] = promptsOf(toyWith({prompts: () => [{...VOTE, options: ASIDE}]}));
    expect(prompt).not.toHaveProperty('deadline');
    expect(prompt!.options).toEqual([{arg: 'ab', label: 'ab', aside: true}]);
  });

  it('tells a decision from news: a seat is waited on by an option that is not aside', () => {
    const waiting = (...prompts: Prompt<unknown>[]) =>
      waits({prompts: promptsOf(toyWith({prompts: () => prompts}))});
    expect(waiting(VOTE)).toBe(true);
    expect(waiting({...VOTE, options: [...VOTE.options, ...ASIDE]})).toBe(true);
    expect(waiting({...VOTE, options: ASIDE})).toBe(false);
    expect(waiting({...VOTE, options: []})).toBe(false);
    expect(waiting()).toBe(false);
  });
});

describe('what a seat may say', () => {
  it('goes to the table in a game without talk rules of its own', () => {
    expect(observe(toy, toyState(), 2, table).talk).toEqual({channel: 'table', label: '💬'});
  });

  it('goes where the game sends it, and the request never says who hears it', () => {
    const def = toyWith({talk: () => ({channel: 'wolves', to: [1, 3]})}, {channel: () => '🐺'});
    expect(observe(def, toyState(), 2, table).talk).toEqual({channel: 'wolves', label: '🐺'});
  });

  it('is nothing when nobody would hear it', () => {
    expect(observe(toyWith({talk: () => null}), toyState(), 2, table).talk).toBeNull();
  });
});

describe('what a seat has seen', () => {
  it('its screens: the sections in order, the record, only the parts the game has', () => {
    const def = toyWith(
      {},
      {
        sections: () => [
          {key: 'a', message: {text: '第一'}},
          {key: 'b', message: null},
          {key: 'c', message: {text: '第二'}},
        ],
        history: () => [{text: '📜 一'}, {text: '二'}],
        roleCard: undefined,
        peek: undefined,
      },
    );
    expect(observe(def, toyState(), 2, table).rendered).toEqual({
      board: expect.any(String) as string,
      sections: ['第一', '第二'],
      record: '📜 一\n\n二',
    });
  });

  it('the news of a dispatch, from its views before and after', () => {
    const before = voted(voted(toyState(), 1, 1), 2, 2);
    const news = announced(toy, before, voted(before, 3, 1), 2, table);
    expect(news).toEqual([
      {kind: 'announce', text: expect.stringContaining('1 勝出（2 對 1）') as string},
      {kind: 'announce', text: expect.stringContaining('遊戲結束') as string},
    ]);
    expect(announced(toy, before, before, 2, table)).toEqual([]);
  });
});

describe('secrecy (04 §8)', () => {
  it('asks the game for this seat’s view and prompts only, never for another’s or the omniscient one', () => {
    const asked: unknown[] = [];
    const def = toyWith(
      {
        view: (state: ToyState, viewer: Viewer) => {
          asked.push(viewer);
          return toyRules.view(state, viewer);
        },
        prompts: (state: ToyState, seat: number) => {
          asked.push({seat});
          return toyRules.prompts(state, seat);
        },
      },
      {
        board: (_: unknown, ctx: RenderContext) => {
          asked.push({seat: ctx.me});
          return {text: ''};
        },
      },
    );
    observe(def, toyState(), 2, table);
    announced(def, toyState(), voted(toyState(), 1, 1), 2, table);
    expect(asked.length).toBe(5);
    expect(asked).toEqual(asked.map(() => ({seat: 2})));
  });

  it('two states a seat can’t tell apart give it the same request, news included', () => {
    for (let i = 0; i < 20; i++) {
      const players = 3 + (i % 4);
      const see = sampleRequest(toy, {players});
      const seats = Array.from({length: players}, (_, n) => n + 1);
      const hidden = (a: ToyState, b: ToyState, from: number[]) =>
        assertHidden(
          toyGame,
          a,
          b,
          from.map((seat) => ({seat})),
          see,
        );
      playRandom(toyGame, {
        players,
        seed: `toy/${i}`,
        timeouts: 0.2,
        settings: {rounds: 3, oracle: true, voteSeconds: 60},
        onEvent: (state) => {
          const s = state as ToyState;
          if (s.round === 0 || s.over) return;
          if (!s.luckyRevealed) {
            const other: ToyState = {...s, lucky: s.lucky === 1 ? 2 : 1};
            hidden(
              s,
              other,
              seats.filter((seat) => seat !== s.oracle),
            );
          }
          s.votes.forEach((vote, n) => {
            if (vote === null) return;
            const other: ToyState = {...s, votes: s.votes.with(n, vote === 1 ? 2 : 1)};
            hidden(
              s,
              other,
              seats.filter((seat) => seat !== n + 1),
            );
          });
        },
      });
    }
  });

  it('the check would notice: the seat that knows a secret is sent another request', () => {
    const see = sampleRequest(toy, {players: 3});
    const s = toyState();
    const other: ToyState = {...s, lucky: 2};
    expect(see(s, 1)).toEqual(see(other, 1));
    expect(see(s, 2)).not.toEqual(see(other, 2));
  });

  it('the test kit keeps a state’s requests, each for its own seat', () => {
    const see = sampleRequest(toy, {players: 3});
    const s = toyState();
    expect(see(s, 1)).toBe(see(s, 1));
    expect([see(s, 1).seat, see(s, 2).seat, see(s, 1).seat]).toEqual([1, 2, 1]);
  });
});
