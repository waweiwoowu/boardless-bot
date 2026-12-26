import {fileURLToPath} from 'node:url';
import {mkdtempSync, mkdirSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import type {ActRequest, Profile} from '@boardless/ai-protocol';
import {deriveRng} from '@boardless/engine';
import {DESCRIBE_MAX, type SpyView} from '@boardless/game-spy';
import {MockLlm, type LlmRequest, type MockScript} from '@boardless/llm';
import {describe, expect, it} from 'vitest';
import {arenaPlayers, playGame, seatMix} from '../src/arena/run.js';
import {ARENA_GAMES} from '../src/arena/players.js';
import {LlmAnswerError} from '../src/core/llm.js';
import {Memories} from '../src/core/memory.js';
import type {AiPlayer, PlayerContext} from '../src/core/player.js';
import {loadPrompts, PROMPTS_DIR} from '../src/core/prompts.js';
import {NEUTRAL_LINES, spyBaseline} from '../src/games/spy/baseline.js';
import {factSheet, TALK_KEPT} from '../src/games/spy/facts.js';
import {
  LIMITS,
  LINE_LIMITS,
  PROMPT_NAMES,
  SIDES,
  spyLlmPlayer,
  spyMessages,
  spySteady,
} from '../src/games/spy/llm.js';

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
    properties: Record<string, {type: string; enum?: Array<number | string>; maxLength?: number}>;
    required: string[];
  };

const PROMPTS = loadPrompts('spy', PROMPT_NAMES);
const blankTable = {players: 8, settings: {blank: true, blankGuess: true}};
const worded = (key: string) => (r: ActRequest) =>
  keyed(key)(r) && !(r.view as unknown as SpyView).amBlank;
const blanked = (key: string) => (r: ActRequest) =>
  keyed(key)(r) && (r.view as unknown as SpyView).amBlank;

describe('the prompt files', () => {
  it('reads each of a game’s prompts in both languages, and names a file that is missing or empty', () => {
    for (const p of Object.values(PROMPTS)) {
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

  it('names each seat once, where it is in or out, and by its number on every other line', async () => {
    const [{request, view}] = await capture(
      (r) => keyed('vote')(r) && (r.view as unknown as SpyView).round >= 3,
    );
    const sheet = factSheet(request, [{kind: 'talk', from: 2, channel: 'table', text: '嗨'}]);
    // Its own seat once more, on the line that says who it is.
    for (const {seat, name} of request.seats) {
      expect(sheet.split(name)).toHaveLength(seat === request.seat ? 3 : 2);
    }
    const said = sheet.split('\n').filter((line) => /^ {2}\d+ 號(（你）)?：/.test(line));
    // Every description, and the one line of talk.
    expect(said).toHaveLength(view.descriptions.length + 1);
    expect(sheet).toContain('  2 號：嗨');
  });

  it('keeps the table’s last talk only', async () => {
    const [{request}] = await capture(keyed('vote'));
    const heard = Array.from({length: TALK_KEPT + 3}, (_, i) => ({
      kind: 'talk' as const,
      from: 2,
      channel: 'table',
      text: `第${i + 1}句`,
    }));
    const sheet = factSheet(request, heard);
    expect(sheet).toContain(`第${TALK_KEPT + 3}句`);
    expect(sheet).toContain('第4句');
    expect(sheet).not.toContain('第3句');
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
    expect(system!.content).toBe(PROMPTS.system.zh);
    expect(user!.content).toContain('我覺得 3 號怪怪的');
    expect(user!.content).toContain('【你上次的想法】\n我大概是平民');
    expect(user!.content).toContain('（你上一步沒有被接受：不行）');
    expect(user!.content).toContain(PROMPTS.vote.zh);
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
  it('asks for its thinking, its side and the civilians’ word first, then one short line, and types it', async () => {
    const [{request}] = await capture(worded('describe'));
    const llm = scripted({
      thinking: '多半是平民',
      side: 'civilian',
      civilians: '西瓜',
      description: '  夏天常見  ',
    });
    const decision = await spyLlmPlayer().act(request, context(llm));
    expect(decision.moves).toEqual([{text: '夏天常見'}]);
    const [call] = llm.calls;
    const schema = schemaOf(call!);
    expect(schema.required).toEqual(['thinking', 'side', 'civilians', 'description']);
    expect(schema.properties.thinking!.maxLength).toBe(LIMITS.thinking);
    expect(schema.properties.side).toEqual({type: 'string', enum: [...SIDES]});
    expect(schema.properties.civilians!.maxLength).toBe(LIMITS.civilians);
    expect(schema.properties.description!.maxLength).toBe(LINE_LIMITS.zh.description);
    expect(call!.messages[1]!.content).toContain(PROMPTS.describe.zh);
    expect(call!.temperature).toBe(0.8);
    expect(call!.think).toBeUndefined();
    expect(decision.note).toBe('多半是平民');
    expect(decision.usage?.input).toBeGreaterThan(0);
  });

  it('never says its own word: asked once more, then a line that fits any word', async () => {
    const [{request, view}] = await capture(worded('describe'));
    const word = view.myWord!;
    const again = scripted(
      {thinking: 'a', side: 'unsure', civilians: word, description: `就是${word}啦`},
      {thinking: 'b', side: 'unsure', civilians: word, description: '很常見'},
    );
    expect((await spyLlmPlayer().act(request, context(again))).moves).toEqual([{text: '很常見'}]);
    expect(again.calls[1]!.messages[1]!.content).toContain(PROMPTS.retry.zh);

    const stubborn = scripted({thinking: 'a', side: 'unsure', civilians: '', description: word});
    const decision = await spyLlmPlayer().act(request, context(stubborn));
    expect(stubborn.calls).toHaveLength(2);
    const [move] = decision.moves ?? [];
    expect(NEUTRAL_LINES.zh).toContain((move as {text: string}).text);
    expect((move as {text: string}).text).not.toContain(word);
  });

  it('never says the civilians’ word it guessed: whoever says a word doesn’t hold it', async () => {
    const [{request}] = await capture(worded('describe'));
    const llm = scripted(
      {thinking: '我多半是臥底', side: 'spy', civilians: '麵包', description: '麵包店買得到'},
      {thinking: '換一個', side: 'spy', civilians: '麵包', description: '早餐常吃'},
    );
    expect((await spyLlmPlayer().act(request, context(llm))).moves).toEqual([{text: '早餐常吃'}]);
    expect(llm.calls).toHaveLength(2);
    // One character guessed is too short to check: it would be in too many lines.
    const short = scripted({
      thinking: 'x',
      side: 'unsure',
      civilians: '車',
      description: '車上看到',
    });
    expect((await spyLlmPlayer().act(request, context(short))).moves).toEqual([{text: '車上看到'}]);
    expect(short.calls).toHaveLength(1);
  });

  it('at an English table, lines as long as the English prompts ask, within the game’s limit', async () => {
    const line = 'It keeps you warm when you go out on a cold winter day.';
    const [{request}] = await capture(worded('describe'), {lang: 'en'});
    const llm = scripted({thinking: 'x', side: 'unsure', civilians: '', description: line});
    expect((await spyLlmPlayer().act(request, context(llm))).moves).toEqual([{text: line}]);
    expect(schemaOf(llm.calls[0]!).properties.description!.maxLength).toBe(
      LINE_LIMITS.en.description,
    );
    expect(LINE_LIMITS.en.description).toBeGreaterThan(line.length);
    expect(LINE_LIMITS.en.description).toBeLessThanOrEqual(DESCRIBE_MAX);
    const [{request: voting}] = await capture(worded('vote'), {lang: 'en'});
    const voted = scripted({thinking: 'x', side: 'civilian', vote: 0, say: ''});
    await spyLlmPlayer().act(voting, context(voted));
    expect(schemaOf(voted.calls[0]!).properties.say!.maxLength).toBe(LINE_LIMITS.en.say);
  });

  it('a 白板 is asked the civilians’ word and a line, never a side, in a prompt of its own', async () => {
    const [{request}] = await capture(blanked('describe'), blankTable);
    const llm = scripted({thinking: '大概是水果', civilians: '蘋果', description: '有甜有酸'});
    expect((await spyLlmPlayer().act(request, context(llm))).moves).toEqual([{text: '有甜有酸'}]);
    expect(schemaOf(llm.calls[0]!).required).toEqual(['thinking', 'civilians', 'description']);
    const user = llm.calls[0]!.messages[1]!.content;
    expect(user).toContain(PROMPTS['describe-blank'].zh);
    expect(user).not.toContain(PROMPTS.describe.zh);
  });

  it('in a PK, is told it is in one', async () => {
    const [{request}] = await capture(
      (r) => keyed('describe')(r) && (r.view as unknown as SpyView).turns?.kind === 'pk',
    );
    const llm = scripted({
      thinking: 'a',
      side: 'civilian',
      civilians: '',
      description: '我真的是平民',
    });
    await spyLlmPlayer().act(request, context(llm));
    expect(llm.calls[0]!.messages[1]!.content).toContain(PROMPTS.pk.zh);
  });
});

describe('a vote', () => {
  it('picks one of the prompt’s seats (an integer, or 0) and confirms it, saying a line', async () => {
    const [{request}] = await capture(worded('vote'));
    const prompt = request.prompts.find((p) => p.key === 'vote')!;
    const seats = prompt.options.filter((o) => /^[1-9]/.test(o.arg)).map((o) => Number(o.arg));
    const llm = scripted({thinking: 'x', side: 'civilian', vote: seats[0], say: '投他'});
    const decision = await spyLlmPlayer().act(request, context(llm));
    expect(decision.moves).toEqual([
      {prompt: 'vote', option: String(seats[0])},
      {prompt: 'vote', option: 'ok'},
    ]);
    expect(decision.say).toBe('投他');
    const schema = schemaOf(llm.calls[0]!);
    expect(schema.required).toEqual(['thinking', 'side', 'vote', 'say']);
    expect(schema.properties.vote).toEqual({type: 'integer', enum: [...seats, 0]});
    expect(llm.calls[0]!.temperature).toBe(0.3);
  });

  it('a 白板 is asked no side', async () => {
    const [{request}] = await capture(blanked('vote'), blankTable);
    const llm = scripted({thinking: 'x', vote: 0, say: ''});
    await spyLlmPlayer().act(request, context(llm));
    expect(schemaOf(llm.calls[0]!).required).toEqual(['thinking', 'vote', 'say']);
  });

  it('never says its own word nor the one it guessed, and fails on a vote not offered', async () => {
    const [{request, view}] = await capture(worded('vote'));
    const leak = scripted({thinking: 'x', side: 'spy', vote: 0, say: `我的是${view.myWord}`});
    const decision = await spyLlmPlayer().act(request, context(leak));
    expect(decision.say).toBeUndefined();
    expect(decision.moves).toEqual([
      {prompt: 'vote', option: '0'},
      {prompt: 'vote', option: 'ok'},
    ]);
    const ctx = context(scripted({thinking: 'x', side: 'spy', vote: 0, say: '大家都說麵包'}));
    ctx.memory.data['spy.judged'] = {side: 'spy', civilians: '麵包'};
    expect((await spyLlmPlayer().act(request, ctx)).say).toBeUndefined();
    const wrong = scripted({thinking: 'x', side: 'spy', vote: request.seat, say: ''});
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

describe('asked whether it is an AI', () => {
  it('is told a person asked it, as it votes, until it has answered; it reads its answer then', async () => {
    expect(PROMPTS.system.zh).toContain('「對，我是 AI」');
    expect(PROMPTS.system.en).toContain("Yes, I'm an AI");
    const [{request}] = await capture(worded('vote'));
    const from = request.seats.find((s) => s.seat !== request.seat)!.seat;
    const asked: ActRequest = {
      ...request,
      seats: request.seats.map((s) => (s.seat === from ? {...s, kind: 'human' as const} : s)),
      news: [{kind: 'talk', from, channel: 'table', text: `${request.seat} 號你是真人嗎？`}],
    };
    const llm = scripted({thinking: 'x', side: 'civilian', vote: 0, say: '對，我是 AI，投他'});
    const ctx = context(llm);
    const user = (call: number) => llm.calls[call]!.messages.at(-1)!.content;
    // The question comes with news alone; the vote after it is told.
    await spyLlmPlayer().act({...asked, prompts: []}, ctx);
    for (const _ of [0, 1]) await spyLlmPlayer().act({...request, news: []}, ctx);
    expect(user(0)).toContain(PROMPTS.asked.zh);
    expect(user(1)).not.toContain(PROMPTS.asked.zh);
    expect(user(1)).toContain('對，我是 AI，投他');
    // An AI only mentioned is no question (version 3 answered it).
    const mention = {
      ...asked.news[0]!,
      text: `要投 ${request.seat} 號那個 AI 嗎？`,
    } as (typeof asked.news)[0];
    const quiet = scripted({thinking: 'x', side: 'civilian', vote: 0, say: ''});
    await spyLlmPlayer().act({...asked, news: [mention]}, context(quiet));
    expect(quiet.calls[0]!.messages.at(-1)!.content).not.toContain(PROMPTS.asked.zh);
    // A description is about the word alone.
    const [{request: turn}] = await capture(worded('describe'));
    const line = scripted({
      thinking: 'x',
      side: 'unsure',
      civilians: '',
      description: '很多人每天用',
    });
    await spyLlmPlayer().act({...turn, seats: asked.seats, news: asked.news}, context(line));
    expect(line.calls[0]!.messages.at(-1)!.content).not.toContain(PROMPTS.asked.zh);
  });

  it('never says otherwise: a vote goes without the line that denies it', async () => {
    const [{request}] = await capture(worded('vote'));
    const act = (say: string) =>
      spyLlmPlayer().act(
        request,
        context(scripted({thinking: 'x', side: 'civilian', vote: 0, say})),
      );
    const denied = await act('我是真人啦');
    expect(denied.say).toBeUndefined();
    expect(denied.moves).toHaveLength(2);
    expect((await act('對，我是 AI，投他')).say).toBe('對，我是 AI，投他');
  });

  it('a description that denies it is asked again; one of a thing that is no computer is not', async () => {
    const [{request}] = await capture(worded('describe'));
    const answer = (description: string) => ({
      thinking: 'x',
      side: 'unsure',
      civilians: '',
      description,
    });
    const llm = scripted(answer('我是真人'), answer('很多人每天用'));
    const again = await spyLlmPlayer().act(request, context(llm));
    expect(llm.calls).toHaveLength(2);
    expect(again.moves).toEqual([{text: '很多人每天用'}]);
    const thing = scripted(answer('不是電腦，但也能上網'));
    expect((await spyLlmPlayer().act(request, context(thing))).moves).toEqual([
      {text: '不是電腦，但也能上網'},
    ]);
    expect(thing.calls).toHaveLength(1);
  });
});

describe('the 白板’s guess', () => {
  it('types the word it guesses, or passes', async () => {
    const [{request}] = await capture(keyed('guess'), blankTable);
    const llm = scripted({thinking: 'x', guess: ' 蘋果 '});
    expect((await spyLlmPlayer().act(request, context(llm))).moves).toEqual([{text: '蘋果'}]);
    expect(schemaOf(llm.calls[0]!).properties.guess!.maxLength).toBe(LIMITS.guess);
    const none = scripted({thinking: 'x', guess: ''});
    expect((await spyLlmPlayer().act(request, context(none))).moves).toEqual([
      {prompt: 'guess', option: '0'},
    ]);
  });

  it('a 白板 is told it has no word', async () => {
    const [{request}] = await capture(blanked('describe'), blankTable);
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
    const [{request}] = await capture(worded('vote'));
    const ctx = context(
      scripted({thinking: '三號最可疑', side: 'civilian', vote: 0, say: ''}),
      'staging',
    );
    const decision = await spyLlmPlayer().act(request, ctx);
    expect(decision.note).toBeUndefined();
    expect(ctx.memory.data['spy.thought']).toBe('三號最可疑');
  });

  it('shows its next turn the side and the civilians’ word it judged, a vote keeping the word', async () => {
    const [{request: describing}] = await capture(worded('describe'));
    const ctx = context(
      scripted(
        {thinking: '大家說的都是早餐', side: 'spy', civilians: '麵包', description: '早上吃'},
        {thinking: '還是覺得是臥底', side: 'unsure', vote: 0, say: ''},
      ),
    );
    await spyLlmPlayer().act(describing, ctx);
    expect(ctx.memory.data['spy.judged']).toEqual({side: 'spy', civilians: '麵包'});
    const [, user] = spyMessages(describing, ctx, 'vote');
    expect(user!.content).toContain(
      '【你上次的想法】\n大家說的都是早餐\n你的判斷：多半是臥底；平民的詞：「麵包」',
    );
    const [{request: voting}] = await capture(worded('vote'));
    await spyLlmPlayer().act(voting, ctx);
    expect(ctx.memory.data['spy.judged']).toEqual({side: 'unsure', civilians: '麵包'});
  });

  it('thinks only when its profile says so, with a larger budget', async () => {
    const [{request}] = await capture(keyed('vote'));
    const llm = scripted({thinking: 'x', side: 'unsure', vote: 0, say: ''});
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

  it('is spy.steady: an LLM player in every environment', () => {
    const {profile, needsLlm} = spySteady();
    expect(profile).toMatchObject({id: 'spy.steady', game: 'spy', method: 'llm', version: 4});
    expect(profile.environments).toEqual(['dev', 'staging', 'prod']);
    expect(needsLlm).toBe(true);
    expect(new Set(profile.names).size).toBe(profile.names.length);
  });
});
