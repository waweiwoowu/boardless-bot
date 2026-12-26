import type {ActRequest, Profile} from '@boardless/ai-protocol';
import {deriveRng} from '@boardless/engine';
import type {WerewolfView} from '@boardless/game-werewolf';
import {MockLlm, type LlmRequest, type MockScript} from '@boardless/llm';
import {describe, expect, it} from 'vitest';
import {ARENA_GAMES} from '../src/arena/players.js';
import {arenaPlayers, playGame, seatMix} from '../src/arena/run.js';
import {sentences} from '../src/core/ask.js';
import {LlmAnswerError} from '../src/core/llm.js';
import {Memories} from '../src/core/memory.js';
import type {AiPlayer, PlayerContext} from '../src/core/player.js';
import {loadPrompts} from '../src/core/prompts.js';
import {werewolfBaseline} from '../src/games/werewolf/baseline.js';
import {factSheet, HEARD_KEPT, heardOf, type Heard} from '../src/games/werewolf/facts.js';
import {
  claimsFor,
  LIMITS,
  LINE_LIMITS,
  NEUTRAL_SPEECHES,
  PROMPT_NAMES,
  werewolfLlmPlayer,
  werewolfMessages,
  werewolfSteady,
} from '../src/games/werewolf/llm.js';

// 狼人殺's LLM player (N8, werewolf.steady): what the model reads, the schema it answers in, the moves made of its
// answer, and the night it plays by rules. Real requests, captured from arena games the baseline plays; the mock LLM,
// scripted: no test reaches a server.

const {def} = ARENA_GAMES.werewolf!;

interface Captured {
  request: ActRequest;
  view: WerewolfView;
}

/** Plays games of the baseline until a request the test wants has been seen, and keeps those of that game. */
async function capture(
  want: (request: ActRequest, view: WerewolfView) => boolean,
  opts: {players?: number; settings?: Record<string, unknown>; lang?: 'zh' | 'en'} = {},
): Promise<[Captured, ...Captured[]]> {
  const found: ActRequest[] = [];
  const profile: Profile = {
    ...werewolfSteady().profile,
    id: 'werewolf.capture',
    environments: ['dev'],
  };
  const player: AiPlayer = {
    act(request, ctx) {
      if (want(request, request.view as unknown as WerewolfView)) found.push(request);
      return werewolfBaseline.act(request, ctx);
    },
  };
  for (let n = 1; n <= 80; n++) {
    const players = arenaPlayers([{profile, player}]);
    const before = found.length;
    await playGame({
      def,
      seats: seatMix([{player: 'werewolf.capture', count: opts.players ?? 9}], players.profiles),
      seed: `ww-capture-${n}`,
      players,
      ...(opts.settings ? {settings: opts.settings} : {}),
      ...(opts.lang ? {lang: opts.lang} : {}),
    });
    const got = found.slice(before).map((request) => ({
      request,
      view: request.view as unknown as WerewolfView,
    }));
    if (got.length > 0) return got as [Captured, ...Captured[]];
  }
  throw new Error('no such request in 80 games');
}

const keyed = (key: string) => (r: ActRequest) =>
  r.prompts.some((p) => p.key === key && p.options.some((o) => !o.aside));
/** The seat's own speech, in a round of the given kind, as the given role. */
const speaking =
  (kind: string, role?: (r: string) => boolean) => (r: ActRequest, v: WerewolfView) =>
    keyed('speech')(r) &&
    v.speeches?.speaker === r.seat &&
    v.speeches.kind === kind &&
    (role === undefined || role(v.myRole ?? ''));
const voting = (kind: string) => (r: ActRequest, v: WerewolfView) =>
  keyed('vote')(r) && v.vote?.kind === kind && v.myVote === null;
const isWolfRole = (r: string) => r === 'wolf';

function context(
  llm: MockLlm | undefined,
  appEnv: PlayerContext['appEnv'] = 'dev',
  seat = 1,
): PlayerContext {
  return {
    memory: new Memories(() => 0).of('g1', seat),
    rng: deriveRng('t', 'werewolf.steady'),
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

const PROMPTS = loadPrompts('werewolf', PROMPT_NAMES);
const heard = (over: Partial<Heard> = {}): Heard => ({
  day: 1,
  seat: 2,
  channel: 'speech',
  text: '我覺得 4 號怪怪的',
  ...over,
});

describe('the prompt files', () => {
  it('reads each of the game’s prompts in both languages, the English free of Chinese', () => {
    for (const p of Object.values(PROMPTS)) {
      expect(p.zh.length).toBeGreaterThan(10);
      expect(p.en.length).toBeGreaterThan(10);
      // English but for the game's own name.
      expect(p.en.replaceAll('狼人殺', '')).not.toMatch(/[一-鿿]/);
    }
  });
});

describe('what the model reads', () => {
  it('a fact sheet from the seat’s view: its role, the table, who is alive, every vote revealed', async () => {
    const [{request, view}] = await capture(
      (r, v) => voting('day')(r, v) && v.reveals.some((x) => x.kind === 'day'),
    );
    const sheet = factSheet(request, {heard: []});
    expect(sheet).toContain(`【你】${request.seat} 號`);
    expect(sheet).toContain('9 人：預言家、女巫、獵人、平民×3｜狼人×3');
    expect(sheet).toContain('屠邊');
    expect(sheet).toContain('有警長');
    expect(sheet).toContain(`【還活著：${view.alive.filter(Boolean).length} 人】`);
    for (const r of view.reveals) {
      const voter = r.voters.find((v) => (r.ballots[v - 1] ?? 0) > 0);
      if (voter) expect(sheet).toContain(`${voter} 號→${r.ballots[voter - 1]} 號`);
    }
    // Each seat's name once (its own once more, on the line that says who it is), where it is alive or out.
    for (const {seat, name} of request.seats) {
      expect(sheet.split(name)).toHaveLength(seat === request.seat ? 3 : 2);
    }
  });

  it('what only the seat knows: a wolf its pack, the seer its checks; a night death’s cause stays hidden', async () => {
    const [{request: wolf, view}] = await capture(
      (r, v) => keyed('vote')(r) && v.myRole === 'wolf' && v.day >= 2,
    );
    const mates = view.pack!.filter((s) => s !== wolf.seat);
    expect(factSheet(wolf, {heard: []})).toContain(
      `【你的狼隊友】${mates.map((s) => `${s} 號`).join('、')}`,
    );
    const [{request: seer, view: seen}] = await capture(
      (r, v) => keyed('vote')(r) && v.myRole === 'seer' && (v.checks?.length ?? 0) >= 2,
    );
    const sheet = factSheet(seer, {heard: []});
    for (const c of seen.checks!) {
      expect(sheet).toContain(`第 ${c.night} 夜：${c.target} 號是${c.wolf ? '狼人' : '好人'}`);
    }
    const [{request: villager, view: v2}] = await capture(
      (r, v) => keyed('vote')(r) && v.myRole === 'villager' && v.deaths.some((d) => d.night),
    );
    const other = factSheet(villager, {heard: []});
    expect(other).not.toContain('狼隊友');
    expect(other).not.toContain('你的查驗');
    expect(other).toContain('夜裡怎麼死的，遊戲結束才公布');
    for (const d of v2.deaths.filter((x) => x.night !== null)) {
      expect(other).not.toContain(`第 ${d.night} 夜被狼人殺死`);
      expect(other).not.toContain(`第 ${d.night} 夜被女巫毒死`);
    }
  });

  it('what was said, day by day, its own words beside the others’', async () => {
    const [{request}] = await capture(voting('day'));
    const sheet = factSheet(request, {
      heard: [
        heard(),
        heard({seat: request.seat, text: '我是平民'}),
        heard({day: 2, seat: 3, channel: 'lastwords', text: '我是好人'}),
      ],
    });
    expect(sheet).toContain('【發言】\n第 1 天\n  2 號：我覺得 4 號怪怪的');
    expect(sheet).toContain(`  ${request.seat} 號（你）：我是平民`);
    expect(sheet).toContain('第 2 天\n  3 號（遺言）：我是好人');
  });

  it('files a speech under the day it was heard, and last words under their speaker’s death', async () => {
    const [{view}] = await capture(
      (r, v) => keyed('night')(r) && v.night >= 2 && v.deaths.some((d) => d.day !== null),
    );
    const exiled = view.deaths.find((d) => d.day !== null)!;
    const got = heardOf(view, [
      {kind: 'talk', from: 2, channel: 'speech', text: '過'},
      {kind: 'talk', from: exiled.seat, channel: 'lastwords', text: '再見'},
      {kind: 'announce', text: '天亮了'},
    ]);
    // A night's request carries the day before: `day` moves at dawn.
    expect(got).toEqual([
      {day: view.day, seat: 2, channel: 'speech', text: '過'},
      {day: exiled.day, seat: exiled.seat, channel: 'lastwords', text: '再見'},
    ]);
  });

  it('the seat’s refusal, its last thinking and what it judged, then the task', async () => {
    const [{request}] = await capture(voting('day'));
    const ctx = context(undefined);
    ctx.memory.data['werewolf.thought'] = '我覺得 3 號是狼';
    const alive = (request.view as unknown as WerewolfView).alive;
    const suspect = alive.findIndex((a, i) => a && i + 1 !== request.seat) + 1;
    ctx.memory.data['werewolf.read'] = {wolf: suspect};
    const refused: ActRequest = {...request, news: [{kind: 'refused', text: '不行'}]};
    const [system, user] = werewolfMessages(refused, ctx, 'vote', ['可以選：…']);
    expect(system!.content).toBe(PROMPTS.system.zh);
    expect(user!.content).toContain(
      `【你上次的想法】\n我覺得 3 號是狼\n你的判斷：你上次最懷疑 ${suspect} 號是狼`,
    );
    expect(user!.content).toContain('（你上一步沒有被接受：不行）');
    expect(user!.content).toContain(PROMPTS.vote.zh);
    expect(user!.content.endsWith('可以選：…')).toBe(true);
  });

  it('in English at an English table', async () => {
    const [{request}] = await capture(voting('day'), {lang: 'en'});
    const [system, user] = werewolfMessages(request, context(undefined), 'vote');
    expect(system!.content).toContain('Werewolf');
    expect(user!.content).toContain(`[You] #${request.seat}`);
    expect(user!.content).not.toMatch(/【|你的/);
  });
});

describe('a speech', () => {
  it('asks for its thinking, a claim and a speech; says it, then ends its turn', async () => {
    const [{request}] = await capture(speaking('day'));
    const llm = scripted({thinking: '4 號可疑', claim: 'none', speech: '  我懷疑 4 號。  '});
    const decision = await werewolfLlmPlayer().act(request, context(llm));
    expect(decision.say).toBe('我懷疑 4 號。');
    expect(decision.moves).toEqual([{prompt: 'speech', option: 'x'}]);
    const [call] = llm.calls;
    const schema = schemaOf(call!);
    expect(schema.required).toEqual(['thinking', 'claim', 'speech']);
    // A line to say: a short thinking (version 2: a speech's time).
    expect(schema.properties.thinking!.maxLength).toBe(LIMITS.spokenThinking.zh);
    expect(schema.properties.speech!.maxLength).toBe(LINE_LIMITS.zh);
    expect(call!.messages[1]!.content).toContain(PROMPTS.speech.zh);
    expect(call!.temperature).toBe(0.7);
    expect(decision.note).toBe('4 號可疑');
  });

  it('the seer always claims the seer; another good seat its own role or none; a wolf none, a villager or the seer', async () => {
    const [{view: seer}] = await capture(speaking('day', (r) => r === 'seer'));
    expect(claimsFor(seer)).toEqual(['seer']);
    const [{view: villager}] = await capture(speaking('day', (r) => r === 'villager'));
    expect(claimsFor(villager)).toEqual(['none', 'villager']);
    const [{request, view: wolf}] = await capture(speaking('day', isWolfRole));
    expect(claimsFor(wolf)).toEqual(['none', 'villager', 'seer']);
    const llm = scripted({thinking: 'x', claim: 'seer', speech: '我是預言家，查殺 2 號。'});
    const ctx = context(llm);
    await werewolfLlmPlayer().act(request, ctx);
    expect(schemaOf(llm.calls[0]!).properties.claim!.enum).toEqual(claimsFor(wolf));
    // Its claim and its own words are kept, and its next sheet holds them.
    const kept = ctx.memory.data['werewolf.kept'] as {claim?: string; heard: Heard[]};
    expect(kept.claim).toBe('seer');
    expect(kept.heard.at(-1)).toMatchObject({seat: request.seat, text: '我是預言家，查殺 2 號。'});
    expect(factSheet(request, kept as never)).toContain('你說過自己是預言家：前後要一致');
  });

  it('a candidate’s speech in the election is the campaign’s, and a PK’s is told so', async () => {
    const [{request}] = await capture(speaking('sheriff'));
    const llm = scripted({thinking: 'x', claim: 'none', speech: '選我'});
    const decision = await werewolfLlmPlayer().act(request, context(llm));
    expect(llm.calls[0]!.messages[1]!.content).toContain(PROMPTS.campaign.zh);
    expect(decision.moves).toEqual([{prompt: 'speech', option: 'x'}]);
    const [{request: pk}] = await capture(speaking('pk'));
    const again = scripted({thinking: 'x', claim: 'none', speech: '我是好人'});
    await werewolfLlmPlayer().act(pk, context(again));
    expect(again.calls[0]!.messages[1]!.content).toContain(PROMPTS.pk.zh);
  });

  it('an empty speech says a neutral line; one at its limit is cut back to its last sentence', async () => {
    const [{request}] = await capture(speaking('day'));
    const empty = scripted({thinking: 'x', claim: 'none', speech: '   '});
    expect((await werewolfLlmPlayer().act(request, context(empty))).say).toBe(NEUTRAL_SPEECHES.zh);
    const long = '我懷疑 4 號。'.repeat(30);
    expect(sentences(long, LINE_LIMITS.zh)).toMatch(/。$/);
    expect(sentences(long, LINE_LIMITS.zh).length).toBeLessThanOrEqual(LINE_LIMITS.zh);
    expect(sentences('短的一句', LINE_LIMITS.zh)).toBe('短的一句');
    // No sentence ends past a third of it: the text as it is.
    expect(sentences('好'.repeat(200), LINE_LIMITS.zh)).toBe('好'.repeat(LINE_LIMITS.zh));
    expect(sentences(`${'I suspect seat four. '.repeat(30)}`, LINE_LIMITS.en)).toMatch(/four\.$/);
  });
});

describe('asked whether it is an AI', () => {
  const day = async () => (await capture(speaking('day')))[0].request;
  const human = (r: ActRequest, from: number): ActRequest['seats'] =>
    r.seats.map((s) => (s.seat === from ? {...s, kind: 'human' as const} : s));
  const someone = (r: ActRequest) => r.seats.find((s) => s.seat !== r.seat)!.seat;
  const asking = (r: ActRequest, over: {channel?: string; text?: string} = {}): ActRequest => ({
    ...r,
    seats: human(r, someone(r)),
    news: [
      ...r.news,
      {
        kind: 'talk',
        from: someone(r),
        channel: over.channel ?? 'speech',
        text: over.text ?? `${r.seat} 號你是 AI 嗎？`,
      },
    ],
  });
  const speech = {thinking: 'x', claim: 'none', speech: '對，我是 AI。我投 4 號。'};
  const told = (llm: MockLlm, call = 0) =>
    llm.calls[call]!.messages.at(-1)!.content.includes(PROMPTS.asked.zh);

  it('is told a person asked it, until it has answered', async () => {
    const request = await day();
    const ctx = context(scripted(speech));
    const llm = ctx.llm as MockLlm;
    await werewolfLlmPlayer().act(asking(request), ctx);
    expect(told(llm)).toBe(true);
    await werewolfLlmPlayer().act({...request, news: []}, ctx);
    expect(told(llm, 1)).toBe(false);
  });

  it('is asked still when the question came with news alone, or its answer denied it', async () => {
    const request = await day();
    const denied = {...speech, speech: '我是真人。我投 4 號。'};
    const ctx = context(scripted(denied, speech));
    const llm = ctx.llm as MockLlm;
    await werewolfLlmPlayer().act({...asking(request), prompts: []}, ctx);
    expect(llm.calls).toHaveLength(0);
    for (const call of [0, 1]) {
      await werewolfLlmPlayer().act({...request, news: []}, ctx);
      expect(told(llm, call)).toBe(true);
    }
  });

  it('is not told so when another seat was asked, by an AI player, or where the table can’t hear', async () => {
    const request = await day();
    const other = request.seats.find(
      (s) => s.seat !== request.seat && s.seat !== someone(request),
    )!;
    for (const not of [
      request,
      asking(request, {text: `${other.seat} 號你是 AI 嗎？`}),
      // It is named, and so is an AI, but nobody asks (version 3 answered "yes, I'm an AI").
      asking(request, {text: `${other.seat} 號是 AI，${request.seat} 號你怎麼看？`}),
      {...asking(request), seats: request.seats},
      // The pack's night: answered in a speech, it would show who asked, and so the pack.
      asking(request, {channel: 'wolves'}),
      asking(request, {channel: 'dead'}),
    ]) {
      const llm = scripted(speech);
      await werewolfLlmPlayer().act(not, context(llm));
      expect(told(llm)).toBe(false);
    }
  });

  it('its prompts have every role say so, a wolf too, and hold the question against nobody', () => {
    expect(PROMPTS.system.zh).toContain('「對，我是 AI」');
    expect(PROMPTS.system.zh).toContain('狼人也一樣');
    expect(PROMPTS.system.zh).toContain('隊友在狼隊私聊裡問的，發言時絕不回答');
    expect(PROMPTS.system.en).toContain("Yes, I'm an AI");
    expect(PROMPTS.system.en).toContain('a werewolf too');
    // Version 2's speeches were asked for "as a person would talk".
    expect(PROMPTS.speech.zh).not.toContain('真人');
    expect(PROMPTS.speech.en).not.toContain('as a person');
  });

  it('never says otherwise: the sentence that denies it is left out of a speech and of last words', async () => {
    const [{request}] = await capture(speaking('day'));
    const answer = (speech: string) => scripted({thinking: 'x', claim: 'none', speech});
    const act = (speech: string) => werewolfLlmPlayer().act(request, context(answer(speech)));
    expect((await act('我是真人。我懷疑 4 號，這輪投 4 號。')).say).toBe(
      '我懷疑 4 號，這輪投 4 號。',
    );
    expect((await act('我才不是機器人')).say).toBe(NEUTRAL_SPEECHES.zh);
    expect((await act('對，我是 AI。我投 4 號。')).say).toBe('對，我是 AI。我投 4 號。');

    const [dying] = await capture(
      (r, v) => keyed('death')(r) && v.step?.seat === r.seat && v.step.lastWords === true,
    );
    const last = (words: string) =>
      werewolfLlmPlayer().act(dying.request, context(scripted({thinking: 'x', words})));
    expect((await last('我是真人。4 號是狼。')).say).toBe('4 號是狼。');
    expect((await last('我是真人')).say).toBeUndefined();
  });
});

describe('a wolf’s words', () => {
  const leaks = (mate: number) => `我懷疑 4 號。${mate} 號是隊友不能幫，大家投他。`;

  it('never show its pack: the sentence is left out of a speech, and of what it remembers saying', async () => {
    const [{request, view}] = await capture(speaking('day', isWolfRole));
    const mate = view.pack!.find((s) => s !== request.seat)!;
    const speech = (text: string) => scripted({thinking: 'x', claim: 'villager', speech: text});
    const ctx = context(speech(leaks(mate)));
    expect((await werewolfLlmPlayer().act(request, ctx)).say).toBe('我懷疑 4 號。');
    const kept = ctx.memory.data['werewolf.kept'] as {heard: Heard[]};
    expect(kept.heard.at(-1)!.text).toBe('我懷疑 4 號。');
    // Asked once: a second question would make a wolf's speech the slow one. Nothing left: a neutral line.
    expect((ctx.llm as MockLlm).calls).toHaveLength(1);
    const alone = context(speech(`${mate} 號是我隊友`));
    expect((await werewolfLlmPlayer().act(request, alone)).say).toBe(NEUTRAL_SPEECHES.zh);
  });

  it('nor in its last words; a good seat, which knows no pack, says what it likes', async () => {
    const [{request, view}] = await capture(
      (r, v) =>
        keyed('death')(r) && v.step?.seat === r.seat && v.step.lastWords && v.myRole === 'wolf',
    );
    const words = (text: string) => context(scripted({thinking: 'x', words: text}));
    const mate = view.pack!.find((s) => s !== request.seat)!;
    expect((await werewolfLlmPlayer().act(request, words(leaks(mate)))).say).toBe('我懷疑 4 號。');
    expect((await werewolfLlmPlayer().act(request, words('我是狼人，加油'))).say).toBeUndefined();
    const [{request: good}] = await capture(speaking('day', (r) => r === 'villager'));
    const text = '我懷疑 4 號。2 號是隊友不能幫，大家投他。';
    const villager = context(scripted({thinking: 'x', claim: 'none', speech: text}));
    expect((await werewolfLlmPlayer().act(good, villager)).say).toBe(text);
  });
});

describe('a vote', () => {
  it('an exile vote: one of the prompt’s seats but its own (an integer, or 0), confirmed; a good seat names its wolf', async () => {
    const [{request, view}] = await capture((r, v) => voting('day')(r, v) && v.myTeam === 'good');
    const prompt = request.prompts.find((p) => p.key === 'vote')!;
    const seats = prompt.options
      .filter((o) => /^[1-9]/.test(o.arg))
      .map((o) => Number(o.arg))
      .filter((s) => s !== request.seat);
    const ctx = context(scripted({thinking: 'x', vote: seats[0], wolf: seats[0]}));
    const decision = await werewolfLlmPlayer().act(request, ctx);
    expect(decision.moves).toEqual([
      {prompt: 'vote', option: String(seats[0])},
      {prompt: 'vote', option: 'ok'},
    ]);
    const call = (ctx.llm as MockLlm).calls[0]!;
    const schema = schemaOf(call);
    expect(schema.required).toEqual(['thinking', 'vote', 'wolf']);
    expect(schema.properties.vote).toEqual({type: 'integer', enum: [...seats, 0]});
    const living = view.alive.flatMap((a, i) => (a && i + 1 !== request.seat ? [i + 1] : []));
    expect(schema.properties.wolf).toEqual({type: 'integer', enum: [...living, 0]});
    expect(schema.properties.thinking!.maxLength).toBe(LIMITS.thinking);
    expect(call.temperature).toBe(0.3);
    expect(ctx.memory.data['werewolf.read']).toEqual({wolf: seats[0]});
  });

  it('a wolf names the pack’s kill instead, never a packmate', async () => {
    const [{request, view}] = await capture((r, v) => voting('day')(r, v) && v.myRole === 'wolf');
    const living = view.alive.flatMap((a, i) => (a ? [i + 1] : []));
    const prey = living.filter((s) => !view.pack!.includes(s));
    const ctx = context(scripted({thinking: 'x', vote: 0, kill: prey[0]}));
    await werewolfLlmPlayer().act(request, ctx);
    const schema = schemaOf((ctx.llm as MockLlm).calls[0]!);
    expect(schema.required).toEqual(['thinking', 'vote', 'kill']);
    expect(schema.properties.kill).toEqual({type: 'integer', enum: [...prey, 0]});
    expect(ctx.memory.data['werewolf.read']).toEqual({kill: prey[0]});
  });

  it('a sheriff vote asks for the vote alone; a vote not offered fails', async () => {
    const [{request}] = await capture(voting('sheriff'));
    const llm = scripted({thinking: 'x', vote: 0});
    await werewolfLlmPlayer().act(request, context(llm));
    expect(schemaOf(llm.calls[0]!).required).toEqual(['thinking', 'vote']);
    expect(llm.calls[0]!.messages[1]!.content).toContain(PROMPTS['sheriff-vote'].zh);
    const wrong = scripted({thinking: 'x', vote: 99});
    await expect(werewolfLlmPlayer().act(request, context(wrong))).rejects.toBeInstanceOf(
      LlmAnswerError,
    );
  });

  it('asks nothing once it has voted, and confirms a pick it made', async () => {
    const [{request, view}] = await capture(voting('day'));
    const llm = new MockLlm();
    const confirmed = {...request, view: {...view, myVote: 2, myVoteConfirmed: true}};
    expect(await werewolfLlmPlayer().act(confirmed, context(llm))).toEqual({});
    const picked = {...request, view: {...view, myVote: 2, myVoteConfirmed: false}};
    expect((await werewolfLlmPlayer().act(picked, context(llm))).moves).toEqual([
      {prompt: 'vote', option: 'ok'},
    ]);
    expect(llm.calls).toHaveLength(0);
  });
});

describe('a death, the badge', () => {
  it('a dying hunter says its last words and shoots: the aim, then 💥', async () => {
    const [{request}] = await capture(
      (r, v) => keyed('death')(r) && v.ability === 'shoot' && v.step?.lastWords === true,
    );
    const prompt = request.prompts.find((p) => p.key === 'death')!;
    const target = prompt.options.find(
      (o) => /^[1-9]/.test(o.arg) && o.arg !== String(request.seat),
    )!;
    // The shot is a rule (version 2): the seat it last judged a wolf; the model writes the last words only.
    const llm = scripted({thinking: 'x', words: '我是獵人，帶走他。'});
    const ctx = context(llm);
    ctx.memory.data['werewolf.read'] = {wolf: Number(target.arg)};
    const decision = await werewolfLlmPlayer().act(request, ctx);
    expect(schemaOf(llm.calls[0]!).required).toEqual(['thinking', 'words']);
    expect(schemaOf(llm.calls[0]!).properties.thinking!.maxLength).toBe(LIMITS.spokenThinking.zh);
    expect(llm.calls[0]!.messages[1]!.content).toContain(`你會開槍帶走 ${target.arg} 號。`);
    expect(decision.say).toBe('我是獵人，帶走他。');
    expect(decision.moves).toEqual([
      {prompt: 'death', option: target.arg},
      {prompt: 'death', option: 'ok'},
    ]);
    // Without a judgement (or one no longer a target): no shot.
    const holds = scripted({thinking: 'x', words: '我是好人'});
    const decided = await werewolfLlmPlayer().act(request, context(holds));
    expect(decided.moves).toEqual([{prompt: 'death', option: 'x'}]);
    expect(holds.calls[0]!.messages[1]!.content).not.toContain('你會開槍帶走');
  });

  it('a dying hunter without last words shoots by rule, asking nothing', async () => {
    const [{request}] = await capture(
      (r, v) => keyed('death')(r) && v.ability === 'shoot' && v.step?.lastWords === false,
    );
    const prompt = request.prompts.find((p) => p.key === 'death')!;
    const target = prompt.options.find(
      (o) => /^[1-9]/.test(o.arg) && o.arg !== String(request.seat),
    )!;
    const llm = new MockLlm();
    const ctx = context(llm);
    ctx.memory.data['werewolf.read'] = {wolf: Number(target.arg)};
    expect((await werewolfLlmPlayer().act(request, ctx)).moves).toEqual([
      {prompt: 'death', option: target.arg},
      {prompt: 'death', option: 'ok'},
    ]);
    expect(llm.calls).toHaveLength(0);
  });

  it('a death without last words nor a shot passes, asking nothing', async () => {
    const [{request}] = await capture(
      (r, v) => keyed('death')(r) && v.ability === null && v.step?.lastWords === false,
    );
    const llm = new MockLlm();
    expect((await werewolfLlmPlayer().act(request, context(llm))).moves).toEqual([
      {prompt: 'death', option: 'x'},
    ]);
    expect(llm.calls).toHaveLength(0);
  });

  it('a dying sheriff passes the badge or tears it', async () => {
    const [{request}] = await capture((r, v) => keyed('badge')(r) && v.myBadgePick === null);
    const llm = scripted({thinking: 'x', badge: 0});
    expect((await werewolfLlmPlayer().act(request, context(llm))).moves).toEqual([
      {prompt: 'badge', option: '0'},
      {prompt: 'badge', option: 'ok'},
    ]);
  });
});

describe('the night, by rules', () => {
  it('the seer checks the seat it last suspected, unless it checked it already', async () => {
    const [{request, view}] = await capture(
      (r, v) => keyed('night')(r) && v.task === 'check' && v.myPick === null && v.night >= 2,
    );
    const checked = new Set(view.checks!.map((c) => c.target));
    const suspect =
      view.alive.findIndex((a, i) => a && i + 1 !== request.seat && !checked.has(i + 1)) + 1;
    const ctx = context(new MockLlm());
    ctx.memory.data['werewolf.read'] = {wolf: suspect};
    expect((await werewolfLlmPlayer().act(request, ctx)).moves).toEqual([
      {prompt: 'night', option: String(suspect)},
      {prompt: 'night', option: 'ok'},
    ]);
    expect((ctx.llm as MockLlm).calls).toHaveLength(0);
  });

  it('a wolf follows a packmate’s pick, else the kill its vote named', async () => {
    const [{request, view}] = await capture(
      (r, v) =>
        keyed('night')(r) &&
        v.task === 'kill' &&
        v.myPick === null &&
        (v.packPicks ?? []).every((p) => p.pick === null),
    );
    const prey = view.alive.flatMap((a, i) => (a && !view.pack!.includes(i + 1) ? [i + 1] : []));
    const ctx = context(undefined);
    ctx.memory.data['werewolf.read'] = {kill: prey.at(-1)};
    const moves = (await werewolfLlmPlayer().act(request, ctx)).moves!;
    expect(moves[0]).toEqual({prompt: 'night', option: String(prey.at(-1))});
    const led = {
      ...request,
      view: {
        ...view,
        packPicks: view.packPicks!.map((p) =>
          p.seat === request.seat ? p : {...p, pick: prey[0]!, confirmed: true},
        ),
      },
    };
    expect((await werewolfLlmPlayer().act(led, context(undefined))).moves).toEqual([
      {prompt: 'night', option: String(prey[0])},
      {prompt: 'night', option: 'ok'},
    ]);
  });

  it('the witch saves at her first chance, keeping it for her sheet', async () => {
    const [{request, view}] = await capture(
      (r, v) =>
        keyed('night')(r) &&
        v.witchAsks === 'save' &&
        v.myPick === null &&
        (v.kill ?? 0) > 0 &&
        v.kill !== r.seat,
    );
    const ctx = context(new MockLlm());
    expect((await werewolfLlmPlayer().act(request, ctx)).moves).toEqual([
      {prompt: 'night', option: String(view.kill)},
      {prompt: 'night', option: 'ok'},
    ]);
    const kept = ctx.memory.data['werewolf.kept'] as {potions: unknown[]};
    expect(kept.potions).toEqual([{night: view.night, save: view.kill}]);
    expect(factSheet(request, kept as never)).toContain(`第 ${view.night} 夜救了 ${view.kill} 號`);
  });

  it('the witch asks the model before a poison, from the second night only', async () => {
    const poisonQuestion = (night: (n: number) => boolean) => (r: ActRequest, v: WerewolfView) =>
      keyed('night')(r) &&
      v.witchAsks === 'poison' &&
      v.myPick === null &&
      v.witchSaving === null &&
      v.potions?.poison === true &&
      night(v.night);
    const [{request}] = await capture(poisonQuestion((n) => n >= 2));
    const target = request.prompts[0]!.options.find(
      (o) => /^[1-9]/.test(o.arg) && o.arg !== String(request.seat),
    )!;
    const llm = scripted({thinking: '他被查殺', poison: Number(target.arg)});
    const ctx = context(llm);
    expect((await werewolfLlmPlayer().act(request, ctx)).moves).toEqual([
      {prompt: 'night', option: target.arg},
      {prompt: 'night', option: 'ok'},
    ]);
    expect(schemaOf(llm.calls[0]!).properties.poison!.enum).not.toContain(request.seat);
    const [{request: first}] = await capture(poisonQuestion((n) => n === 1));
    const none = new MockLlm();
    expect((await werewolfLlmPlayer().act(first, context(none))).moves).toEqual([
      {prompt: 'night', option: '0'},
      {prompt: 'night', option: 'ok'},
    ]);
    expect(none.calls).toHaveLength(0);
  });

  it('the seer always runs for sheriff', async () => {
    const [{request}] = await capture(
      (r, v) => keyed('enlist')(r) && v.myRole === 'seer' && v.myRun === null,
    );
    expect((await werewolfLlmPlayer().act(request, context(undefined))).moves).toEqual([
      {prompt: 'enlist', option: 'y'},
      {prompt: 'enlist', option: 'ok'},
    ]);
  });
});

describe('the player', () => {
  it('keeps what a request tells it, even news alone, which it answers with nothing', async () => {
    const [{request}] = await capture(voting('day'));
    const llm = new MockLlm();
    const ctx = context(llm);
    const news = {
      ...request,
      prompts: [],
      news: [{kind: 'talk' as const, from: 2, channel: 'speech', text: '過'}],
    };
    expect(await werewolfLlmPlayer().act(news, ctx)).toEqual({});
    expect(llm.calls).toHaveLength(0);
    expect((ctx.memory.data['werewolf.kept'] as {heard: Heard[]}).heard).toHaveLength(1);
    // Kept at most HEARD_KEPT lines.
    const many = {
      ...news,
      news: Array.from({length: HEARD_KEPT + 5}, (_, i) => ({
        kind: 'talk' as const,
        from: 2,
        channel: 'speech',
        text: `第${i}句`,
      })),
    };
    await werewolfLlmPlayer().act(many, ctx);
    expect((ctx.memory.data['werewolf.kept'] as {heard: Heard[]}).heard).toHaveLength(HEARD_KEPT);
    await expect(werewolfLlmPlayer().act(request, context(undefined))).rejects.toThrow(
      'needs an LLM',
    );
  });

  it('keeps its thinking for its next turn, and sends it as note in dev only', async () => {
    const [{request}] = await capture(voting('day'));
    const ctx = context(scripted({thinking: '三號最可疑', vote: 0, wolf: 0, kill: 0}), 'staging');
    const decision = await werewolfLlmPlayer().act(request, ctx);
    expect(decision.note).toBeUndefined();
    expect(ctx.memory.data['werewolf.thought']).toBe('三號最可疑');
  });

  it('thinks only when its profile says so, with a larger budget', async () => {
    const [{request}] = await capture(voting('day'));
    const llm = scripted({thinking: 'x', vote: 0, wolf: 0, kill: 0});
    await werewolfLlmPlayer({think: true}).act(request, context(llm));
    expect(llm.calls[0]!.think).toBe(true);
    expect(llm.calls[0]!.max_tokens).toBe(3000);
  });

  it('plays the baseline’s moves at a table in person', async () => {
    const [{request}] = await capture(speaking('day'));
    const inPerson = {...request, game: {...request.game, mode: 'in_person' as const}};
    const llm = new MockLlm();
    await werewolfLlmPlayer().act(inPerson, context(llm));
    expect(llm.calls).toHaveLength(0);
  });

  it('is werewolf.steady: an LLM player in every environment', () => {
    const {profile, needsLlm} = werewolfSteady();
    expect(profile).toMatchObject({
      id: 'werewolf.steady',
      game: 'werewolf',
      method: 'llm',
      version: 5,
    });
    expect(profile.environments).toEqual(['dev', 'staging', 'prod']);
    expect(needsLlm).toBe(true);
    expect(new Set(profile.names).size).toBe(profile.names.length);
    expect(profile.names.length).toBeGreaterThanOrEqual(11);
  });
});
