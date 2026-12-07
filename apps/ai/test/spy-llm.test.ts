import {fileURLToPath} from 'node:url';
import {mkdtempSync, mkdirSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import type {ActRequest, Profile} from '@boardless/ai-protocol';
import {deriveRng} from '@boardless/engine';
import type {SpyView} from '@boardless/game-spy';
import {MockLlm, type LlmRequest, type MockScript} from '@boardless/llm';
import {describe, expect, it} from 'vitest';
import {arenaPlayers, playGame, seatMix} from '../src/arena/run.js';
import {ARENA_GAMES} from '../src/arena/players.js';
import {LlmAnswerError} from '../src/core/llm.js';
import {Memories} from '../src/core/memory.js';
import type {AiPlayer, PlayerContext} from '../src/core/player.js';
import {loadPrompts, PROMPTS_DIR} from '../src/core/prompts.js';
import {NEUTRAL_LINES, spyBaseline} from '../src/games/spy/baseline.js';
import {factSheet} from '../src/games/spy/facts.js';
import {LIMITS, spyLlmPlayer, spyMessages, spySteady} from '../src/games/spy/llm.js';

// 誰是臥底's LLM player (N8, spy.steady): what the model reads, the schema it answers in, the moves made of its answer.
// Real requests, captured from arena games the baseline plays; the mock LLM, scripted: no test reaches a server.

const {def} = ARENA_GAMES.spy!;

interface Captured {
  request: ActRequest;
  view: SpyView;
  /** The game's words, from its end: what no request may hold but its own seat's. */
  words: {civilian: string; spy: string};
}

/** Plays games of the baseline until each prompt kind asked for has been seen, and keeps the requests. */
async function capture(
  want: (request: ActRequest) => boolean,
  opts: {players?: number; settings?: Record<string, unknown>; lang?: 'zh' | 'en'} = {},
): Promise<[Captured, ...Captured[]]> {
  const found: ActRequest[] = [];
  const profile: Profile = {...spySteady().profile, id: 'spy.capture', environments: ['dev']};
  const player: AiPlayer = {
    act(request, ctx) {
      if (want(request)) found.push(request);
      return spyBaseline.act(request, ctx);
    },
  };
  for (let n = 1; n <= 40; n++) {
    const players = arenaPlayers([{profile, player}]);
    const before = found.length;
    const record = await playGame({
      def,
      seats: seatMix([{player: 'spy.capture', count: opts.players ?? 6}], players.profiles),
      seed: `capture-${n}`,
      players,
      ...(opts.settings ? {settings: opts.settings} : {}),
      ...(opts.lang ? {lang: opts.lang} : {}),
    });
    const words = (record.final as SpyView).words!;
    const got = found.slice(before).map((request) => ({
      request,
      view: request.view as unknown as SpyView,
      words,
    }));
    if (got.length > 0) return got as [Captured, ...Captured[]];
  }
  throw new Error('no such request in 40 games');
}

const keyed = (key: string) => (r: ActRequest) => r.prompts.some((p) => p.key === key);

function context(
  llm: MockLlm | undefined,
  appEnv: PlayerContext['appEnv'] = 'dev',
  seat = 1,
): PlayerContext {
  return {
    memory: new Memories(() => 0).of('g1', seat),
    rng: deriveRng('t', 'spy.steady'),
    ...(llm ? {llm} : {}),
    signal: new AbortController().signal,
    appEnv,
  };
}

const scripted = (...answers: Array<Record<string, unknown>>): MockLlm =>
  new MockLlm({
    answer: ((_req, call) => JSON.stringify(answers[call - 1] ?? answers.at(-1))) as MockScript,
  });

const schemaOf = (req: LlmRequest) =>
  req.response_format!.json_schema.schema as {
    properties: Record<string, {type: string; enum?: number[]; maxLength?: number}>;
    required: string[];
  };

describe('the prompt files', () => {
  it('reads each of a game’s prompts in both languages, and names a file that is missing or empty', () => {
    const prompts = loadPrompts('spy', ['system', 'describe', 'pk', 'retry', 'vote', 'guess']);
    for (const p of Object.values(prompts)) {
      expect(p.zh.length).toBeGreaterThan(10);
      expect(p.en.length).toBeGreaterThan(10);
      // English but for the game's own name.
      expect(p.en.replaceAll('誰是臥底', '')).not.toMatch(/[一-鿿]/);
    }
    const dir = mkdtempSync(join(tmpdir(), 'prompts-'));
    mkdirSync(join(dir, 'g'));
    writeFileSync(join(dir, 'g', 'a.zh.txt'), '說\r\n話\r\n');
    writeFileSync(join(dir, 'g', 'a.en.txt'), '   \n');
    const url = new URL(`file:///${dir.replace(/\\/g, '/')}/`);
    expect(() => loadPrompts('g', ['a'], url)).toThrow('prompt file g/a.en.txt is empty');
    expect(() => loadPrompts('g', ['b'], url)).toThrow('prompt file g/b.zh.txt is missing');
    writeFileSync(join(dir, 'g', 'a.en.txt'), 'talk\n');
    expect(loadPrompts('g', ['a'], url).a).toEqual({zh: '說\n話', en: 'talk'});
  });

  it('are the folder the image copies', () => {
    expect(fileURLToPath(PROMPTS_DIR).replace(/\\/g, '/')).toMatch(/apps\/ai\/prompts\/$/);
  });
});

describe('what the model reads', () => {
  it('a fact sheet from the seat’s view: its word, the table, every description and vote', async () => {
    const [{request, view}] = await capture(
      (r) => keyed('vote')(r) && (r.view as unknown as SpyView).round >= 2,
    );
    const sheet = factSheet(request, []);
    if (view.amBlank) expect(sheet).toContain('你是白板');
    else expect(sheet).toContain(`你的詞是「${view.myWord}」`);
    expect(sheet).toContain('6 人・1 位臥底・沒有白板');
    expect(sheet).toContain('只剩 3 人時臥底方還有人在');
    for (const d of view.descriptions) if (d.text) expect(sheet).toContain(`「${d.text}」`);
    for (const r of view.reveals) {
      const voter = r.voters.find(
        (v) => typeof r.ballots[v - 1] === 'number' && r.ballots[v - 1]! > 0,
      );
      if (voter) expect(sheet).toContain(`${voter} 號→${r.ballots[voter - 1]} 號`);
    }
    expect(sheet).toContain(`【還在場：${view.alive.filter(Boolean).length} 人】`);
  });

  it('never the other side’s word, nor a side the table didn’t reveal', async () => {
    const seen = await capture(keyed('vote'), {settings: {reveal: false}});
    for (const {request, view, words} of seen) {
      const sheet = factSheet(request, []);
      const other = view.myWord === words.civilian ? words.spy : words.civilian;
      expect(sheet).not.toContain(other);
      for (const o of view.outs) expect(o.role).toBeNull();
      const outs = sheet.split('\n').filter((l) => /被投出|離開了/.test(l));
      expect(outs).toHaveLength(view.outs.length);
      for (const line of outs) {
        expect(line).toContain('身分沒有公布');
        expect(line).not.toMatch(/是(平民|臥底|白板)/);
      }
    }
  });

  it('the table’s talk, its own refusal and what it thought last turn, then the task', async () => {
    const [{request}] = await capture(keyed('vote'));
    const ctx = context(undefined);
    ctx.memory.news.push({kind: 'talk', from: 2, channel: 'table', text: '我覺得 3 號怪怪的'});
    ctx.memory.data['spy.thought'] = '我大概是平民';
    const refused: ActRequest = {...request, news: [{kind: 'refused', text: '不行'}]};
    const [system, user] = spyMessages(refused, ctx, 'vote', ['可以投：…']);
    expect(system!.content).toBe(loadPrompts('spy', ['system']).system.zh);
    expect(user!.content).toContain('我覺得 3 號怪怪的');
    expect(user!.content).toContain('【你上次的想法】\n我大概是平民');
    expect(user!.content).toContain('（你上一步沒有被接受：不行）');
    expect(user!.content).toContain(loadPrompts('spy', ['vote']).vote.zh);
    expect(user!.content.endsWith('可以投：…')).toBe(true);
  });

  it('in English at an English table', async () => {
    const [{request, view}] = await capture(keyed('describe'), {lang: 'en'});
    const [system, user] = spyMessages(request, context(undefined), 'describe');
    expect(system!.content).toContain("Who's the Spy");
    expect(user!.content).toContain(`Your word is "${view.myWord}"`);
    expect(user!.content).not.toContain('你的詞');
  });
});

describe('a description', () => {
  it('asks for its thinking first, then one short line, and types it', async () => {
    const [{request}] = await capture(keyed('describe'));
    const llm = scripted({thinking: '多半是平民', description: '  夏天常見  '});
    const decision = await spyLlmPlayer().act(request, context(llm));
    expect(decision.moves).toEqual([{text: '夏天常見'}]);
    const [call] = llm.calls;
    const schema = schemaOf(call!);
    expect(schema.required).toEqual(['thinking', 'description']);
    expect(schema.properties.description!.maxLength).toBe(LIMITS.description);
    expect(call!.temperature).toBe(0.8);
    expect(call!.think).toBeUndefined();
    expect(decision.note).toBe('多半是平民');
    expect(decision.usage?.input).toBeGreaterThan(0);
  });

  it('never says its own word: asked once more, then a line that fits any word', async () => {
    const [{request, view}] = await capture(
      (r) => keyed('describe')(r) && !(r.view as unknown as SpyView).amBlank,
    );
    const word = view.myWord!;
    const again = scripted(
      {thinking: 'a', description: `就是${word}啦`},
      {thinking: 'b', description: '很常見'},
    );
    expect((await spyLlmPlayer().act(request, context(again))).moves).toEqual([{text: '很常見'}]);
    expect(again.calls[1]!.messages[1]!.content).toContain(loadPrompts('spy', ['retry']).retry.zh);

    const stubborn = scripted({thinking: 'a', description: `${word}`});
    const decision = await spyLlmPlayer().act(request, context(stubborn));
    expect(stubborn.calls).toHaveLength(2);
    const [move] = decision.moves ?? [];
    expect(NEUTRAL_LINES.zh).toContain((move as {text: string}).text);
    expect((move as {text: string}).text).not.toContain(word);
  });

  it('in a PK, is told it is in one', async () => {
    const [{request}] = await capture(
      (r) => keyed('describe')(r) && (r.view as unknown as SpyView).turns?.kind === 'pk',
    );
    const llm = scripted({thinking: 'a', description: '我真的是平民'});
    await spyLlmPlayer().act(request, context(llm));
    expect(llm.calls[0]!.messages[1]!.content).toContain(loadPrompts('spy', ['pk']).pk.zh);
  });
});

describe('a vote', () => {
  it('picks one of the prompt’s seats (an integer, or 0) and confirms it, saying a line', async () => {
    const [{request}] = await capture(keyed('vote'));
    const prompt = request.prompts.find((p) => p.key === 'vote')!;
    const seats = prompt.options.filter((o) => /^[1-9]/.test(o.arg)).map((o) => Number(o.arg));
    const llm = scripted({thinking: 'x', vote: seats[0], say: '投他'});
    const decision = await spyLlmPlayer().act(request, context(llm));
    expect(decision.moves).toEqual([
      {prompt: 'vote', option: String(seats[0])},
      {prompt: 'vote', option: 'ok'},
    ]);
    expect(decision.say).toBe('投他');
    const schema = schemaOf(llm.calls[0]!);
    expect(schema.required).toEqual(['thinking', 'vote', 'say']);
    expect(schema.properties.vote).toEqual({type: 'integer', enum: [...seats, 0]});
    expect(llm.calls[0]!.temperature).toBe(0.3);
  });

  it('never says its own word, and fails on a vote not offered', async () => {
    const [{request, view}] = await capture(
      (r) => keyed('vote')(r) && !(r.view as unknown as SpyView).amBlank,
    );
    const leak = scripted({thinking: 'x', vote: 0, say: `我的是${view.myWord}`});
    const decision = await spyLlmPlayer().act(request, context(leak));
    expect(decision.say).toBeUndefined();
    expect(decision.moves).toEqual([
      {prompt: 'vote', option: '0'},
      {prompt: 'vote', option: 'ok'},
    ]);
    const wrong = scripted({thinking: 'x', vote: request.seat, say: ''});
    await expect(spyLlmPlayer().act(request, context(wrong))).rejects.toBeInstanceOf(
      LlmAnswerError,
    );
  });

  it('asks nothing once it has voted, and confirms a pick it made', async () => {
    const [{request}] = await capture(keyed('vote'));
    const llm = new MockLlm();
    const view = request.view as unknown as SpyView;
    const confirmed = {...request, view: {...view, myVote: 2, myVoteConfirmed: true}};
    expect(await spyLlmPlayer().act(confirmed, context(llm))).toEqual({});
    const picked = {...request, view: {...view, myVote: 2, myVoteConfirmed: false}};
    expect((await spyLlmPlayer().act(picked, context(llm))).moves).toEqual([
      {prompt: 'vote', option: 'ok'},
    ]);
    expect(llm.calls).toHaveLength(0);
  });
});

describe('the 白板’s guess', () => {
  const blank = {players: 8, settings: {blank: true, blankGuess: true}};

  it('types the word it guesses, or passes', async () => {
    const [{request}] = await capture(keyed('guess'), blank);
    const llm = scripted({thinking: 'x', guess: ' 蘋果 '});
    expect((await spyLlmPlayer().act(request, context(llm))).moves).toEqual([{text: '蘋果'}]);
    expect(schemaOf(llm.calls[0]!).properties.guess!.maxLength).toBe(LIMITS.guess);
    const none = scripted({thinking: 'x', guess: ''});
    expect((await spyLlmPlayer().act(request, context(none))).moves).toEqual([
      {prompt: 'guess', option: '0'},
    ]);
  });

  it('a 白板 is told it has no word', async () => {
    const [{request}] = await capture(
      (r) => keyed('describe')(r) && (r.view as unknown as SpyView).amBlank,
      blank,
    );
    const sheet = factSheet(request, []);
    expect(sheet).toContain('你是白板：你沒有詞');
    expect(sheet).toContain('8 人・');
    expect(sheet).toContain('白板被投出時可以猜平民的詞');
  });
});

describe('the player', () => {
  it('answers news alone with nothing, asking no LLM; needs an LLM for a decision', async () => {
    const [{request}] = await capture(keyed('vote'));
    const llm = new MockLlm();
    expect(await spyLlmPlayer().act({...request, prompts: []}, context(llm))).toEqual({});
    expect(llm.calls).toHaveLength(0);
    await expect(spyLlmPlayer().act(request, context(undefined))).rejects.toThrow('needs an LLM');
  });

  it('keeps its thinking for its next turn, and sends it as note in dev only', async () => {
    const [{request}] = await capture(keyed('vote'));
    const ctx = context(scripted({thinking: '三號最可疑', vote: 0, say: ''}), 'staging');
    const decision = await spyLlmPlayer().act(request, ctx);
    expect(decision.note).toBeUndefined();
    expect(ctx.memory.data['spy.thought']).toBe('三號最可疑');
  });

  it('thinks only when its profile says so, with a larger budget', async () => {
    const [{request}] = await capture(keyed('vote'));
    const llm = scripted({thinking: 'x', vote: 0, say: ''});
    await spyLlmPlayer({think: true}).act(request, context(llm));
    expect(llm.calls[0]!.think).toBe(true);
    expect(llm.calls[0]!.max_tokens).toBe(3000);
  });

  it('plays the baseline’s moves at a table in person', async () => {
    const [{request}] = await capture(keyed('describe'));
    const inPerson = {...request, game: {...request.game, mode: 'in_person' as const}};
    const llm = new MockLlm();
    expect((await spyLlmPlayer().act(inPerson, context(llm))).moves).toEqual([
      {prompt: 'describe', option: 'x'},
    ]);
    expect(llm.calls).toHaveLength(0);
  });

  it('is spy.steady: an LLM player in dev and staging', () => {
    const {profile, needsLlm} = spySteady();
    expect(profile).toMatchObject({id: 'spy.steady', game: 'spy', method: 'llm', version: 1});
    expect(profile.environments).toEqual(['dev', 'staging']);
    expect(needsLlm).toBe(true);
    expect(new Set(profile.names).size).toBe(profile.names.length);
  });
});
