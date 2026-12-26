import type {ActRequest, News, Profile} from '@boardless/ai-protocol';
import {deriveRng} from '@boardless/engine';
import {ROLES, type AvalonView} from '@boardless/game-avalon';
import {MockLlm, type Llm, type LlmRequest, type MockScript} from '@boardless/llm';
import {describe, expect, it} from 'vitest';
import {ARENA_GAMES} from '../src/arena/players.js';
import {arenaPlayers, playGame, seatMix} from '../src/arena/run.js';
import {Memories} from '../src/core/memory.js';
import type {AiPlayer, PlayerContext} from '../src/core/player.js';
import {loadPrompts} from '../src/core/prompts.js';
import {avalonBaseline} from '../src/games/avalon/baseline.js';
import {factSheet, HEARD_SHOWN, recordOf, type Heard} from '../src/games/avalon/facts.js';
import {
  assassinMessages,
  avalonLlmPlayer,
  avalonSteady,
  LIMITS,
  LINE_LIMITS,
  planFor,
  planText,
  PROMPT_NAMES,
  SPEAKS,
  talkMessages,
  tellsRole,
  votesOtherwise,
  type Plan,
} from '../src/games/avalon/llm.js';

// 阿瓦隆's LLM player (N8, avalon.steady): what the model reads — never the seat's role when it talks — the schema it
// answers in, and the moves, which rules make and never wait for its words. Real requests, captured from arena games
// the baseline plays; the mock LLM, scripted: no test reaches a server. The rules: avalon-rules.test.ts.

const {def} = ARENA_GAMES.avalon!;

interface Captured {
  request: ActRequest;
  view: AvalonView;
}

/** Plays games of the baseline until a request the test wants has been seen, and keeps those of that game. */
async function capture(
  want: (request: ActRequest, view: AvalonView) => boolean,
  opts: {players?: number; settings?: Record<string, unknown>; lang?: 'zh' | 'en'} = {},
): Promise<[Captured, ...Captured[]]> {
  const found: Captured[] = [];
  const profile: Profile = {
    ...avalonSteady().profile,
    id: 'avalon.capture',
    environments: ['dev'],
  };
  const player: AiPlayer = {
    act(request, ctx) {
      const view = request.view as unknown as AvalonView;
      if (want(request, view)) found.push({request, view});
      return avalonBaseline.act(request, ctx);
    },
  };
  for (let n = 1; n <= 80; n++) {
    const players = arenaPlayers([{profile, player}]);
    await playGame({
      def,
      seats: seatMix([{player: 'avalon.capture', count: opts.players ?? 7}], players.profiles),
      seed: `av-capture-${n}`,
      players,
      ...(opts.settings ? {settings: opts.settings} : {}),
      ...(opts.lang ? {lang: opts.lang} : {}),
    });
    if (found.length > 0) return found as [Captured, ...Captured[]];
  }
  throw new Error('no such request in 80 games');
}

const keyed = (key: string) => (r: ActRequest) => r.prompts.some((p) => p.key === key);
const voting = (r: ActRequest, v: AvalonView) =>
  keyed('vote')(r) && v.myVote === null && v.leader !== r.seat;

function context(llm: Llm | undefined, over: Partial<PlayerContext> = {}): PlayerContext {
  return {
    memory: new Memories(() => 0).of('g1', 1),
    rng: deriveRng('t', 'avalon.steady'),
    ...(llm ? {llm} : {}),
    signal: new AbortController().signal,
    appEnv: 'dev',
    ...over,
  };
}

const scripted = (...answers: Array<Record<string, unknown>>): MockLlm =>
  new MockLlm({
    answer: ((_req, call) => JSON.stringify(answers[call - 1] ?? answers.at(-1))) as MockScript,
  });
const line = (say = '先看看這一隊', over: Record<string, unknown> = {}) =>
  scripted({thinking: '想一下', suspect: 0, trust: 0, say, ...over});

const schemaOf = (req: LlmRequest) =>
  req.response_format!.json_schema.schema as {
    properties: Record<string, {type: string; enum?: Array<number | string>; maxLength?: number}>;
    required: string[];
  };

const said = (from: number, text: string, channel = 'table'): News => ({
  kind: 'talk',
  from,
  channel,
  text,
});
const heard = (over: Partial<Heard> = {}): Heard => ({
  round: 1,
  attempt: 1,
  seat: 2,
  channel: 'table',
  text: '這隊我不放心',
  ...over,
});
/** The request with one seat a person's. */
const withPerson = (request: ActRequest, seat: number): ActRequest => ({
  ...request,
  seats: request.seats.map((s) => (s.seat === seat ? {...s, kind: 'human', name: '小明'} : s)),
});

const PROMPTS = loadPrompts('avalon', PROMPT_NAMES);

describe('the prompt files', () => {
  it('reads each of the game’s prompts in both languages, the English free of Chinese', () => {
    for (const p of Object.values(PROMPTS)) {
      expect(p.zh.length).toBeGreaterThan(10);
      expect(p.en.length).toBeGreaterThan(10);
      expect(p.en).not.toMatch(/[一-鿿]/);
    }
  });
});

describe('what the model reads', () => {
  it('a fact sheet of the public record: the setup, the quests, every settled proposal, who did what', async () => {
    const [{request, view}] = await capture((r, v) => voting(r, v) && v.quests.length >= 2);
    const sheet = factSheet(request, []);
    expect(sheet).toContain(
      '7 人：梅林、派西維爾、忠臣×2｜刺客、莫甘娜、奧伯倫（好人 4 個、壞人 3 個）',
    );
    expect(sheet).toContain('五個任務的人數：2、3、3、4、4；第 4 個任務要兩張失敗才算失敗');
    expect(sheet).toContain(`${request.seat} 號 ${request.seats[request.seat - 1]!.name}（你）`);
    for (const q of view.quests) {
      expect(sheet).toContain(
        `任務 ${q.round}：${q.team.join('、')} 號 → ${q.success ? '成功' : '失敗'}`,
      );
    }
    // The proposal being voted on isn't in the record yet: the plan tells it.
    const settled = view.proposals.filter((p) => p.approved !== null);
    expect(settled.length).toBe(view.proposals.length - 1);
    expect(sheet.match(/：隊長 \d+ 號派/g)).toHaveLength(settled.length);
    expect(sheet).not.toContain('不用投票');
  });

  it('nothing of the seat’s own, whatever its role: the same sheet with every secret of its view changed', async () => {
    const all = await capture((r, v) => voting(r, v) && v.quests.length >= 1, {
      players: 8,
      settings: {lady: true},
    });
    const roles = new Set(all.map((c) => c.view.myRole));
    expect(roles.size).toBeGreaterThan(4);
    const plan: Plan = {task: 'vote', team: [1, 2, 3], approve: true, suspect: 4, claims: []};
    for (const {request, view} of all) {
      for (const role of ROLES) {
        const other: AvalonView = {
          ...view,
          myRole: role,
          myTeam: view.myTeam === 'evil' ? 'good' : 'evil',
          seenEvil: [1, 2],
          merlinCandidates: [3, 4],
          evilTeam: [1, 2, 3],
          myVote: true,
          assassin: request.seat,
          ...(view.lady
            ? {
                lady: {
                  ...view.lady,
                  findings: [{round: 2, holder: request.seat, target: 1, team: 'evil' as const}],
                },
              }
            : {}),
        };
        const changed = {...request, view: other as unknown as ActRequest['view']};
        expect(talkMessages(changed, [], plan)).toEqual(talkMessages(request, [], plan));
      }
    }
  });

  it('what people said, and only the last few of the AI players’ lines; the evil channel never', async () => {
    const [{request}] = await capture((r, v) => voting(r, v) && r.seat > 4);
    const table = withPerson(request, 3);
    const lines = [
      heard({seat: 3, text: '我是小明的第一句'}),
      ...Array.from({length: 9}, (_, i) => heard({seat: 2, text: `第 ${i} 句`})),
      heard({seat: 4, channel: 'evil', text: '我們殺誰'}),
    ];
    const sheet = factSheet(table, lines);
    expect(sheet).toContain('3 號：我是小明的第一句');
    expect(sheet.match(/2 號：第 \d 句/g)).toHaveLength(HEARD_SHOWN.others);
    expect(sheet).toContain('第 8 句');
    expect(sheet).not.toContain('我們殺誰');
    // The Assassin reads it all, that channel too.
    const whole = factSheet(table, lines, {whole: true});
    expect(whole.match(/2 號：第 \d 句/g)).toHaveLength(9);
    expect(whole).toContain('4 號（壞人頻道）：我們殺誰');
  });

  it('in English for an English table, no Chinese in it but the names', async () => {
    const [{request, view}] = await capture((r, v) => voting(r, v) && v.quests.length >= 2, {
      lang: 'en',
    });
    const plan: Plan = {
      task: 'vote',
      team: view.team,
      approve: false,
      suspect: view.leader,
      trust: view.quests[0]!.team[0]!,
      claims: [{target: 2, evil: false}],
    };
    const [system, user] = talkMessages(request, [heard({text: 'I reject it'})], plan);
    let text = `${String(system!.content)}\n${String(user!.content)}`;
    for (const s of request.seats) text = text.replaceAll(s.name, '');
    expect(text).not.toMatch(/[一-鿿：；，。]/);
    expect(text).toContain('and you reject it.');
    expect(text).toContain('you tell the table they are good');
  });

  it('the plan, with the reasons the record gives, and itself as “you”', async () => {
    const [{request, view}] = await capture(
      (r, v) => voting(r, v) && v.quests.some((q) => !q.success),
    );
    const failed = view.quests.find((q) => !q.success)!;
    const suspect = failed.team.find((s) => s !== request.seat)!;
    expect(recordOf(view, suspect, 'against', 'zh')).toContain(`在失敗的任務 ${failed.round} 上`);
    const me = request.seat;
    const team = [me, suspect];
    const lead = planText({task: 'lead', team, suspect, claims: []}, view, me, 'zh');
    expect(lead).toContain(`你是 ${me} 號：說到自己時說「我」`);
    expect(lead).toContain(`你派自己和 ${suspect} 號。`);
    expect(lead).toContain(`你最懷疑 ${suspect} 號（他在失敗的任務 ${failed.round} 上`);
    const nobody = planText({task: 'lead', team, claims: []}, view, me, 'zh');
    expect(nobody).toContain('你還沒有特別懷疑誰。');
  });
});

describe('the plan it is to put in words', () => {
  it('never suspects a partner aloud, nor vouches for an evil player as Merlin; keeps to what it told of the Lady', async () => {
    const all = await capture((r, v) => voting(r, v) && v.quests.length >= 3, {players: 8});
    for (const {request, view} of all) {
      for (const approve of [true, false, undefined]) {
        const mind = {view, me: request.seat, read: {}, rng: deriveRng('t', 'p')};
        const plan = planFor(mind, [], view.team, approve);
        expect(plan.suspect).not.toBe(request.seat);
        expect(plan.trust).not.toBe(request.seat);
        if (view.myTeam === 'evil' && plan.suspect) {
          expect(view.seenEvil ?? []).not.toContain(plan.suspect);
        }
        if (view.myRole === 'merlin' && plan.trust) {
          expect(view.seenEvil).not.toContain(plan.trust);
        }
        // Whoever it sends or approves, it doesn't suspect aloud.
        if (approve !== false) expect(view.team).not.toContain(plan.suspect);
        const target = plan.trust ?? (request.seat === 1 ? 2 : 1);
        const told = planFor(mind, [{target, evil: true}], [], approve);
        expect(told.trust).not.toBe(target);
        expect(told.suspect).toBe(target);
      }
    }
  });
});

describe('leading and voting', () => {
  it('sends the rules’ team and says a line for it, the model asked in a schema: its thinking short and first', async () => {
    const [{request, view}] = await capture((r, v) => keyed('team')(r) && !v.draft?.length);
    const llm = line('我派這幾個，先看看');
    const got = await avalonLlmPlayer().act(request, context(llm));
    const team = got.moves!.map((m) => ('option' in m ? m.option : ''));
    expect(team.at(-1)).toBe('ok');
    expect(team).toHaveLength(view.sizes[view.round - 1]! + 1);
    expect(team).toContain(String(request.seat));
    expect(got.say).toBe('我派這幾個，先看看');
    expect(got.note).toBe('想一下');
    expect(got.missed).toBeUndefined();
    const schema = schemaOf(llm.calls[0]!);
    expect(schema.required).toEqual(['thinking', 'suspect', 'trust', 'say']);
    expect(schema.properties.thinking!.maxLength).toBe(LIMITS.spokenThinking.zh);
    expect(schema.properties.say!.maxLength).toBe(LINE_LIMITS.zh);
    expect(schema.properties.suspect).toEqual({
      type: 'integer',
      enum: [...[1, 2, 3, 4, 5, 6, 7].filter((s) => s !== request.seat), 0],
    });
  });

  it('votes at once, and speaks as often whatever its role: only its draw decides', async () => {
    const all = await capture(voting);
    const player = avalonLlmPlayer();
    const byTeam = {good: [0, 0], evil: [0, 0]};
    for (const {request, view} of all) {
      for (let n = 0; n < 30; n++) {
        const llm = line();
        const got = await player.act(request, context(llm, {rng: deriveRng('t', `v${n}`)}));
        expect(got.moves).toHaveLength(1);
        const t = byTeam[view.myTeam!];
        t[1]! += 1;
        if (llm.calls.length === 1) t[0]! += 1;
        expect(got.say === undefined).toBe(llm.calls.length === 0);
      }
    }
    for (const [spoke, of] of Object.values(byTeam)) {
      expect(spoke! / of!).toBeGreaterThan(SPEAKS / 100 - 0.12);
      expect(spoke! / of!).toBeLessThan(SPEAKS / 100 + 0.12);
    }
  });

  it('answers a person who names it, by number or name; not an AI player who does', async () => {
    const [{request}] = await capture((r, v) => voting(r, v) && r.seat !== 3);
    const me = request.seat;
    const name = request.seats[me - 1]!.name.replace('🤖', '').trim();
    const player = avalonLlmPlayer();
    // A draw that stays silent on its own.
    const quiet = async (r: ActRequest) => {
      for (let n = 0; ; n++) {
        const rng = () => deriveRng('t', `q${n}`);
        if ((await player.act(request, context(line(), {rng: rng()}))).say === undefined) {
          return player.act(r, context(line(), {rng: rng()}));
        }
      }
    };
    const asks = (text: string, person: boolean) => ({
      ...(person ? withPerson(request, 3) : request),
      news: [said(3, text)],
    });
    expect((await quiet(asks(`${me}號你怎麼看？`, true))).say).toBeDefined();
    expect((await quiet(asks(`${name}你怎麼看？`, true))).say).toBeDefined();
    expect((await quiet(asks('大家怎麼看？', true))).say).toBeUndefined();
    expect((await quiet(asks(`1${me}號你怎麼看？`, true))).say).toBeUndefined();
    expect((await quiet(asks(`${me}號你怎麼看？`, false))).say).toBeUndefined();
  });

  it('keeps its read of the talk for its next move, and its own words beside what it heard', async () => {
    const [{request, view}] = await capture((r, v) => keyed('team')(r) && !v.draft?.length);
    const [a, b] = [1, 2, 3].filter((s) => s !== request.seat);
    const ctx = context(line('先這樣', {suspect: a, trust: b}));
    const player = avalonLlmPlayer();
    await player.act({...request, news: [said(b!, '我信你')]}, ctx);
    expect(ctx.memory.data['avalon.kept']).toMatchObject({
      read: {suspect: a, trust: b},
      heard: [
        {round: view.round, attempt: view.attempt, seat: b, channel: 'table', text: '我信你'},
        {seat: request.seat, text: '先這樣'},
      ],
    });
    // The same seat twice is no read at all.
    const same = context(line('先這樣', {suspect: a, trust: a}));
    await player.act(request, same);
    expect(same.memory.data['avalon.kept']).toMatchObject({read: {}});
  });

  it('drops a line that names a role as its own: the model isn’t told, so it made it up', async () => {
    const [{request}] = await capture((r, v) => keyed('team')(r) && !v.draft?.length);
    const got = await avalonLlmPlayer().act(request, context(line('我是梅林，聽我的')));
    expect(got.say).toBeUndefined();
    expect(got.moves!.length).toBeGreaterThan(1);
    for (const text of [
      '我就是派西維爾',
      "I'm the Assassin",
      'I am evil, obviously',
      '我真的是刺客',
    ]) {
      expect(tellsRole(text)).toBe(true);
    }
    for (const text of [
      '我是好人',
      '我不是刺客',
      '3 號可能是莫甘娜',
      "I'm good",
      "I'm not Merlin",
    ]) {
      expect(tellsRole(text)).toBe(false);
    }
  });
});

describe('asked whether it is an AI', () => {
  /** What the model read last. */
  const read = (llm: MockLlm, call = 0) => llm.calls[call]!.messages.at(-1)!.content;
  /** A draw that keeps a voter silent when nothing else has it speak. */
  const silent = async (request: ActRequest) => {
    for (let n = 0; ; n++) {
      const rng = () => deriveRng('t', `s${n}`);
      const got = await avalonLlmPlayer().act(request, context(line(), {rng: rng()}));
      if (got.say === undefined) return rng;
    }
  };

  it('is told a person asked it, as it leads, until it has answered; it reads its answer then', async () => {
    // The words are in what an asked seat reads only: in the system prompt, the model said them to lines that ask nothing.
    expect(PROMPTS.system.zh + PROMPTS.system.en).not.toMatch(/我是 AI|I'm an AI/);
    expect(PROMPTS.asked.zh).toContain('「對，我是 AI」');
    expect(PROMPTS.asked.en).toContain("Yes, I'm an AI");
    const [{request}] = await capture((r, v) => keyed('team')(r) && !v.draft?.length);
    const from = request.seat === 3 ? 4 : 3;
    const asked = {
      ...withPerson(request, from),
      news: [said(from, `${request.seat} 號你是真人嗎？`)],
    };
    const llm = line('對，我是 AI。先看看這一隊');
    const ctx = context(llm);
    // The question comes with news alone.
    await avalonLlmPlayer().act({...asked, prompts: []}, ctx);
    for (const _ of [0, 1]) await avalonLlmPlayer().act({...request, news: []}, ctx);
    expect(read(llm, 0)).toContain(PROMPTS.asked.zh);
    expect(read(llm, 1)).not.toContain(PROMPTS.asked.zh);
    expect(read(llm, 1)).toContain('對，我是 AI。先看看這一隊');
    // An AI only mentioned is no question (version 1 often answered it).
    const quiet = line();
    const mention = [said(from, `要投 ${request.seat} 號那個 AI 嗎？`)];
    await avalonLlmPlayer().act({...asked, news: mention}, context(quiet));
    expect(read(quiet)).not.toContain(PROMPTS.asked.zh);
  });

  it('a voter answers too, whatever its draw: asked by its seat, or with the whole table', async () => {
    const [{request}] = await capture((r, v) => voting(r, v) && r.seat !== 3);
    const rng = await silent(request);
    const told = async (news: News) => {
      const llm = line();
      await avalonLlmPlayer().act(
        {...withPerson(request, 3), news: [news]},
        context(llm, {rng: rng()}),
      );
      return llm.calls.length > 0 && read(llm).includes(PROMPTS.asked.zh);
    };
    const other = [1, 2, 4, 5].find((s) => s !== request.seat)!;
    expect(await told(said(3, `#${request.seat} bot？`))).toBe(true);
    expect(await told(said(3, '誰是 AI？'))).toBe(true);
    expect(await told(said(3, `${other} 號你是 AI 嗎？`))).toBe(false);
    // Answered at the table, a partner's private question would show who asked it.
    expect(await told(said(3, '你們都是 AI 嗎？', 'evil'))).toBe(false);
  });

  it('answers whatever the model writes, and never says it isn’t: the code puts the answer first', async () => {
    const [{request}] = await capture((r, v) => keyed('team')(r) && !v.draft?.length);
    const from = request.seat === 3 ? 4 : 3;
    const asked = {
      ...withPerson(request, from),
      news: [said(from, `${request.seat} 號你是 AI 嗎？`)],
    };
    const rest = await avalonLlmPlayer().act(request, context(line('不是AI。4 號很可疑')));
    expect(rest.say).toBe('4 號很可疑');
    const says = async (text: string, r: ActRequest = asked) =>
      (await avalonLlmPlayer().act(r, context(line(text)))).say;
    expect(await says('先看看這一隊')).toBe('對，我是 AI。先看看這一隊');
    expect(await says('我當然是 AI 啊，先看看')).toBe('我當然是 AI 啊，先看看');
    // A line that can't be said still leaves the answer.
    expect(await says('我是真人啦')).toBe('對，我是 AI。');
    expect(await says('我是梅林')).toBe('對，我是 AI。');
    expect(await says('我是真人啦', request)).toBeUndefined();
    const en = {...asked, game: {...asked.game, lang: 'en' as const}};
    expect(await says('Taking #4 with me.', en)).toBe("Yes, I'm an AI. Taking #4 with me.");
  });
});

describe('a voter’s line', () => {
  it('is dropped when it names the other vote as its own', async () => {
    const [{request}] = await capture(voting);
    for (let n = 0; n < 12; n++) {
      const rng = deriveRng('t', `w${n}`);
      const got = await avalonLlmPlayer().act(request, context(line('風險太高，我投反對'), {rng}));
      const [move] = got.moves!;
      if ('option' in move! && move.option === 'y') expect(got.say).toBeUndefined();
    }
    for (const text of [
      '這隊我反對',
      '風險太高，我先投反對',
      'I reject this team',
      'Rejecting #1’s team',
    ]) {
      expect(votesOtherwise(text, true)).toBe(true);
      expect(votesOtherwise(text, false)).toBe(false);
    }
    for (const text of [
      '4 號上次投反對',
      '我反對過任務 1 那一隊',
      'I approve; #3 rejected quest 1',
    ]) {
      expect(votesOtherwise(text, true)).toBe(false);
    }
    expect(votesOtherwise('我贊成', false)).toBe(true);
    expect(votesOtherwise('我贊成', undefined)).toBe(false);
  });
});

describe('without its words', () => {
  const broken = (fail: (signal: AbortSignal) => Promise<never>): Llm =>
    ({
      complete: (_req: LlmRequest, o?: {signal?: AbortSignal}) => fail(o!.signal!),
    }) as unknown as Llm;
  const hang = broken(
    (signal) =>
      new Promise((_, reject) => signal.addEventListener('abort', () => reject(new Error('gone')))),
  );

  it('plays the rules’ move when the model fails or is late, and says what it missed', async () => {
    const [{request}] = await capture((r, v) => keyed('team')(r) && !v.draft?.length);
    const well = await avalonLlmPlayer().act(request, context(line()));
    const down = broken(() => Promise.reject(new TypeError('fetch failed')));
    const failed = await avalonLlmPlayer().act(request, context(down));
    expect(failed).toEqual({moves: well.moves, missed: 'TypeError'});
    const late = await avalonLlmPlayer({waits: {words: 20, pick: 20}}).act(request, context(hang));
    expect(late).toEqual({moves: well.moves, missed: 'Late'});
  });

  it('stops with the request: one the bot gave up on isn’t answered', async () => {
    const [{request}] = await capture((r, v) => keyed('team')(r) && !v.draft?.length);
    const gone = new AbortController();
    const answer = avalonLlmPlayer().act(request, context(hang, {signal: gone.signal}));
    gone.abort();
    await expect(answer).rejects.toThrow('gone');
  });

  it('needs no words for a card, whichever its side: no call for anyone', async () => {
    const all = await capture(keyed('quest'));
    const llm = line();
    for (const {request, view} of all) {
      const got = await avalonLlmPlayer().act(request, context(llm));
      expect(got.moves).toHaveLength(1);
      if (view.myTeam === 'good') expect(got.moves).toEqual([{prompt: 'quest', option: 's'}]);
      expect(got).not.toHaveProperty('say');
    }
    expect(llm.calls).toHaveLength(0);
  });

  it('answers nothing to news alone, and plays on after a refusal', async () => {
    const [{request}] = await capture(voting);
    expect(await avalonLlmPlayer().act({...request, prompts: []}, context(line()))).toEqual({});
    const refused = {...request, news: [{kind: 'refused', text: '不行'} as News]};
    const llm = line();
    const got = await avalonLlmPlayer().act(refused, context(llm));
    expect(got.moves!.length).toBeGreaterThan(0);
    expect(llm.calls).toHaveLength(0);
  });
});

describe('the Lady of the Lake', () => {
  it('tells the table what she showed: a good holder the truth, an evil one never its own', async () => {
    const all = await capture((r, v) => voting(r, v) && (v.lady?.findings.length ?? 0) > 0, {
      players: 8,
      settings: {lady: true},
    });
    const [{request, view}] = all;
    const [finding] = view.lady!.findings;
    const claimsOf = async (team: 'good' | 'evil', found: 'good' | 'evil', n = 0) => {
      const lady = {...view.lady!, findings: [{...finding!, team: found}]};
      const mine = {...view, myTeam: team, myRole: team === 'evil' ? 'minion' : 'servant', lady};
      const ctx = context(line(), {rng: deriveRng('t', `l${n}`)});
      // The view no longer fits a real game: only what it says of the Lady is read here.
      await avalonLlmPlayer().act(
        {...request, prompts: [], view: mine as unknown as ActRequest['view']},
        ctx,
      );
      return (ctx.memory.data['avalon.kept'] as {claims: Array<{evil: boolean}>}).claims;
    };
    expect(await claimsOf('good', 'evil')).toEqual([{target: finding!.target, evil: true}]);
    expect(await claimsOf('good', 'good')).toEqual([{target: finding!.target, evil: false}]);
    expect(await claimsOf('evil', 'evil')).toEqual([{target: finding!.target, evil: false}]);
    const lies = await Promise.all(
      Array.from({length: 40}, async (_, n) => (await claimsOf('evil', 'good', n))[0]!.evil),
    );
    expect(new Set(lies)).toEqual(new Set([true, false]));
  });
});

describe('the assassination', () => {
  const calling = (r: ActRequest, v: AvalonView) => keyed('assassin')(r) && v.target === null;

  it('names whom the model picks, from the record, the evil team and the votes’ own reading', async () => {
    const [{request, view}] = await capture(calling);
    const good = [1, 2, 3, 4, 5, 6, 7].filter((s) => !view.evilTeam!.includes(s));
    const llm = scripted({thinking: '他都知道', merlin: good[1]});
    const got = await avalonLlmPlayer().act(request, context(llm));
    expect(got.moves).toEqual([
      {prompt: 'assassin', option: String(good[1])},
      {prompt: 'assassin', option: 'ok'},
    ]);
    expect(got.say).toBeUndefined();
    expect(schemaOf(llm.calls[0]!).properties.merlin).toEqual({type: 'integer', enum: good});
    const user = String(assassinMessages(request, [])[1]!.content);
    expect(user).toContain(`【壞人是】${view.evilTeam!.map((s) => `${s} 號`).join('、')}`);
    for (const seat of good) expect(user).toMatch(new RegExp(`${seat} 號 \\d+%`));
  });

  it('falls back on the votes’ own reading when the model fails or names no one offered', async () => {
    const [{request, view}] = await capture(calling);
    const evil = view.evilTeam![0]!;
    const got = await avalonLlmPlayer().act(
      request,
      context(scripted({thinking: '…', merlin: evil})),
    );
    expect(got.missed).toBe('LlmAnswerError');
    expect(got.moves).toHaveLength(2);
    const [pick] = got.moves!;
    expect(view.evilTeam!.map(String)).not.toContain('option' in pick! ? pick.option : '');
  });
});

describe('the profile', () => {
  it('keeps its thinking to dev, and is offered in every environment', async () => {
    const [{request}] = await capture((r, v) => keyed('team')(r) && !v.draft?.length);
    const got = await avalonLlmPlayer().act(request, context(line(), {appEnv: 'staging'}));
    expect(got.say).toBeDefined();
    expect(got).not.toHaveProperty('note');
    const {profile, needsLlm} = avalonSteady();
    expect(profile).toMatchObject({id: 'avalon.steady', version: 2, method: 'llm'});
    expect(profile.environments).toEqual(['dev', 'staging', 'prod']);
    expect(needsLlm).toBe(true);
    expect(new Set(profile.names).size).toBeGreaterThanOrEqual(10);
  });
});
