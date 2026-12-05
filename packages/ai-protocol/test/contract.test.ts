import {describe, expect, it} from 'vitest';
import {
  ActRequest,
  ActResponse,
  ErrorResponse,
  GameEnd,
  Health,
  Move,
  MOVES_MAX,
  NOTE_MAX,
  PATHS,
  Profile,
  Profiles,
  PROTOCOL,
  SAY_MAX,
  TEXT_MAX,
} from '../src/index.js';

const request = {
  protocol: PROTOCOL,
  id: 'g1:4:9:1',
  profile: 'avalon.steady',
  game: {id: 'g1', type: 'avalon', rulesVersion: 2, mode: 'online', lang: 'zh'},
  seat: 4,
  step: 9,
  now: 1_000,
  respondBy: 31_000,
  seats: [{seat: 4, name: '小王', kind: 'ai', status: 'active'}],
  settings: {lady: true},
  view: {me: 4},
  prompts: [{key: 'vote', text: '投票', options: [{arg: '1', label: '👍 贊成'}], deadline: 61_000}],
  talk: {channel: 'table', label: '💬'},
  rendered: {board: '🏰 阿瓦隆', sections: [], peek: '你是梅林'},
  news: [
    {kind: 'announce', text: '隊長提議了隊伍'},
    {kind: 'talk', from: 2, channel: 'table', text: '我贊成'},
    {kind: 'refused', text: '已經投過了'},
  ],
  rules: '規則',
};

describe('a request', () => {
  it('reads back what was sent', () => {
    expect(ActRequest.parse(request)).toEqual(request);
    expect(ActRequest.parse({...request, prompts: [], talk: null}).prompts).toEqual([]);
  });

  it('of another version, or without a part of it, is refused', () => {
    expect(ActRequest.safeParse({...request, protocol: 2}).success).toBe(false);
    for (const key of Object.keys(request)) {
      const {[key as keyof typeof request]: _, ...rest} = request;
      expect(ActRequest.safeParse(rest).success, key).toBe(false);
    }
  });

  it('a prompt has an option, or it is not in the request', () => {
    const prompts = [{key: 'vote', text: '投票', options: []}];
    expect(ActRequest.safeParse({...request, prompts}).success).toBe(false);
  });

  it('a field added later is dropped, not refused', () => {
    const later = {
      ...request,
      mood: 'calm',
      game: {...request.game, hands: 2},
      prompts: [{...request.prompts[0], hint: 'x'}],
    };
    expect(ActRequest.parse(later)).toEqual(request);
  });
});

describe('an answer', () => {
  it('may be nothing at all: no moves yet, or news with nothing to say', () => {
    expect(ActResponse.parse({protocol: PROTOCOL})).toEqual({protocol: PROTOCOL, moves: []});
  });

  it('is a press, a typed move or a command, each whole', () => {
    const moves = [
      {prompt: 'night', option: '3'},
      {prompt: 'night', option: 'ok'},
      {text: '它是白色的'},
      {command: 'duel', args: '5'},
      {command: 'boom'},
    ];
    expect(ActResponse.parse({protocol: PROTOCOL, moves}).moves).toEqual(moves);
  });

  it('refuses a move of no kind, or of two', () => {
    for (const move of [
      {},
      {option: '3'},
      {prompt: 'vote'},
      {prompt: '', option: '3'},
      {prompt: 'vote', option: '3', text: 'x'},
      {text: 'x', command: 'boom'},
      {text: ''},
      {command: '/boom'},
      {command: 'Boom'},
      {action: {type: 'vote', choice: 1}},
    ]) {
      expect(Move.safeParse(move).success, JSON.stringify(move)).toBe(false);
    }
  });

  it('is of a bounded size', () => {
    const answer = (extra: object) => ActResponse.safeParse({protocol: PROTOCOL, ...extra}).success;
    const moves = (n: number) => Array.from({length: n}, () => ({prompt: 'team', option: '1'}));
    expect(answer({moves: moves(MOVES_MAX)})).toBe(true);
    expect(answer({moves: moves(MOVES_MAX + 1)})).toBe(false);
    expect(answer({say: '字'.repeat(SAY_MAX)})).toBe(true);
    expect(answer({say: '字'.repeat(SAY_MAX + 1)})).toBe(false);
    expect(answer({say: ''})).toBe(false);
    expect(answer({note: 'x'.repeat(NOTE_MAX + 1)})).toBe(false);
    expect(answer({moves: [{text: 'x'.repeat(TEXT_MAX + 1)}]})).toBe(false);
    expect(answer({moves: [{command: 'duel', args: 'x'.repeat(TEXT_MAX + 1)}]})).toBe(false);
  });
});

describe('the other messages', () => {
  const profile = {
    id: 'werewolf.steady',
    game: 'werewolf',
    version: 3,
    names: ['阿穩'],
    about: {zh: '穩', en: 'steady'},
    method: 'llm',
    environments: ['dev', 'staging'],
  };

  it('a profile is named by its game, and has a name for its seat', () => {
    expect(Profiles.parse({protocol: PROTOCOL, profiles: [profile]}).profiles).toEqual([profile]);
    for (const bad of [
      {id: 'steady'},
      {id: 'Werewolf.steady'},
      {names: []},
      {names: ['a name far too long for a seat']},
      {environments: ['production']},
    ]) {
      expect(Profile.safeParse({...profile, ...bad}).success, JSON.stringify(bad)).toBe(false);
    }
  });

  it('a game that is over has an outcome, or none when it was ended early', () => {
    const end = {
      protocol: PROTOCOL,
      game: request.game,
      outcome: {
        winners: [1, 2],
        reason: 'quests',
        results: [{seat: 1, won: true, role: 'merlin', team: 'good'}],
      },
      record: '📜',
    };
    expect(GameEnd.parse(end)).toEqual(end);
    expect(GameEnd.parse({...end, outcome: null}).outcome).toBeNull();
  });

  it('health and errors carry names, states and codes: nothing that was sent', () => {
    const health = {
      protocol: PROTOCOL,
      status: 'ok',
      version: '0.2.0',
      games: 1,
      llms: [{model: 'm', ok: true}],
    };
    expect(Health.parse({...health, prompt: 'a secret'})).toEqual(health);
    // N7: what runs and which LLM provider, optional (a field added: a minor change).
    const named = {...health, node: '24.22.2', appEnv: 'staging', provider: 'openai'};
    expect(Health.parse(named)).toEqual(named);
    expect(Health.safeParse({...health, appEnv: 'production'}).success).toBe(false);
    expect(ErrorResponse.parse({error: 'busy', detail: 'a secret'})).toEqual({error: 'busy'});
    expect(ErrorResponse.safeParse({error: 'seat 4 is a wolf'}).success).toBe(false);
  });

  it('the paths are the version’s', () => {
    expect([PATHS.profiles, PATHS.act, PATHS.end('g/1'), PATHS.health]).toEqual([
      `/v${PROTOCOL}/profiles`,
      `/v${PROTOCOL}/act`,
      `/v${PROTOCOL}/games/g%2F1/end`,
      '/health',
    ]);
  });
});
