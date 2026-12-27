import type {ActPrompt, ActRequest, Move, Profile} from '@boardless/ai-protocol';
import type {Seat} from '@boardless/engine';
import {evilCount, type AvalonView} from '@boardless/game-avalon';
import type {ChatMessage, Usage} from '@boardless/llm';
import {askTask, sentences, taskSchema, type Asked, type Field} from '../../core/ask.js';
import {
  answersQuestion,
  hearQuestion,
  questionWaits,
  withAnswer,
  withoutDenial,
} from '../../core/honest.js';
import {LlmAnswerError} from '../../core/llm.js';
import type {AiPlayer, CatalogEntry, Decision, PlayerContext} from '../../core/player.js';
import {
  chance,
  pickThenOk,
  press,
  refusedLast,
  safeMoves,
  seatOptions,
  waiting,
} from '../../core/policy.js';
import {loadPrompts} from '../../core/prompts.js';
import {errorName} from '../../log.js';
import {avalonBaseline} from './baseline.js';
import {beliefOf, merlinOdds, type Read} from './belief.js';
import {avalonView, factSheet, HEARD_KEPT, heardOf, recordOf, type Heard} from './facts.js';
import {
  cardFor,
  knownEvil,
  ladyFor,
  merlinGuess,
  mindOf,
  teamFor,
  voteFor,
  type Mind,
} from './rules.js';

/**
 * 阿瓦隆's first LLM player (0.2.0's N8, 04 §13): `avalon.steady`. As 04 §13 has it, rules play the votes and the cards
 * and an LLM talks and names Merlin: `rules.ts` picks the team, the vote, the card and the Lady's seat from what the
 * seat can work out (`belief.ts`); then the model, when the seat speaks, reads the talk and says a line for that
 * decision; and in the assassination it names Merlin, with the code's own reading of the votes beside it.
 *
 * **The model that talks isn't told the role.** It is handed the public record (`facts.ts`) and the code's plan — whom it
 * sends or how it votes, whom to suspect aloud, whom to trust — and plays an ordinary good player whichever side the
 * seat is on: a secret it doesn't have can't be let slip, and its prompt says nothing of the role by its length.
 *
 * **Its move waits only so long for its words.** A line that fails or comes late is dropped, the move plays, and the
 * answer says what it missed (`Decision.missed`), so the tally and the arena count it.
 *
 * **Asked by a person whether it is an AI, it says so,** and only then, since version 2 (`core/honest.ts`): version 1 left
 * it to the model, which said so in 22 of 48 answers to such a question, and in 5 of 44 to a line that asked nothing.
 * So its system prompt leaves the matter out, a seat that was asked is told, and the code puts in an answer it forgets.
 */

export const PROMPT_NAMES = [
  'system',
  'lead',
  'vote',
  'asked',
  'assassin-system',
  'assassin',
] as const;

const PROMPTS = loadPrompts('avalon', PROMPT_NAMES);

/** Where the seat's memory keeps what it heard, what it made of it, and what it told of the Lady. */
const KEPT = 'avalon.kept';

/** The thinking's limit, in characters, past what each prompt asks for: short, for an answer in time (Q86). */
export const LIMITS = {thinking: {zh: 130, en: 280}, spokenThinking: {zh: 80, en: 160}} as const;

/** A line the table reads: its prompt asks for under 40 characters in Chinese, under 25 words in English. */
export const LINE_LIMITS = {zh: 70, en: 200} as const;

/**
 * How often a voter who isn't the leader says something, in a hundred: about two of six, so a vote isn't a wall of
 * lines. The same for every role. A person who names the seat, or asks whether it is an AI, is always answered.
 */
export const SPEAKS = 35;

/** How long the words may take, and the Assassin's pick, before the code plays on without them, ms. */
export const WAITS = {words: 12_000, pick: 20_000} as const;

/** A lead over chance that makes a seat suspicious enough to be named aloud. */
const SUSPICIOUS = 0.06;

export interface AvalonLlmOptions {
  /** Let the model think first too (Q83), with the answer's schema as always. Default off. */
  think?: boolean;
  waits?: {words: number; pick: number};
}

/** What the seat tells the table of a player it examined with the Lady. */
interface Claim {
  target: Seat;
  evil: boolean;
}

interface KeptData {
  heard: Heard[];
  /** What it made of the talk, the last time the model read it. */
  read: Read;
  claims: Claim[];
  /** A person named the seat since it last spoke. */
  called: boolean;
}

/** What the code decided, for the model to put in words. */
export interface Plan {
  task: 'lead' | 'vote';
  team: readonly Seat[];
  approve?: boolean;
  suspect?: Seat;
  trust?: Seat;
  claims: readonly Claim[];
}

interface Turn {
  request: ActRequest;
  view: AvalonView;
  prompt: ActPrompt;
  ctx: PlayerContext;
  opts: AvalonLlmOptions;
  kept: KeptData;
  mind: Mind;
}

export function avalonLlmPlayer(opts: AvalonLlmOptions = {}): AiPlayer {
  return {
    async act(request, ctx) {
      const view = avalonView(request);
      // What the request tells it is kept first, whether or not it has a move to make.
      const kept = keep(view, request, ctx);
      const prompt = waiting(request);
      // News alone: nothing to decide, and nothing said.
      if (!prompt) return {};
      if (refusedLast(request)) return avalonBaseline.act(request, ctx);
      const mind: Mind = {view, me: request.seat, read: kept.read, rng: ctx.rng};
      const turn: Turn = {request, view, prompt, ctx, opts, kept, mind};
      switch (prompt.key) {
        case 'team':
          return lead(turn);
        case 'vote':
          return vote(turn);
        case 'quest':
          return {moves: [press(prompt, cardFor(mind) === 'fail' ? 'f' : 's')]};
        case 'lady': {
          if (view.lady?.pick) return {moves: [press(prompt, 'ok')]};
          const seats = seatOptions(prompt);
          return {
            moves: seats.length > 0 ? pickThenOk(prompt, ladyFor(mind, seats)) : safeMoves(prompt),
          };
        }
        case 'assassin':
          return assassinate(turn);
        default:
          return {moves: safeMoves(prompt)};
      }
    },
  };
}

/** The seat's memory: what this request told it, added to what it heard before. */
function keep(view: AvalonView, request: ActRequest, ctx: PlayerContext): KeptData {
  const kept = (ctx.memory.data[KEPT] ??= {
    heard: [],
    read: {},
    claims: [],
    called: false,
  }) as KeptData;
  const heard = heardOf(view, request.news);
  remember(kept, heard);
  hearQuestion(request, ctx.memory);
  kept.called ||= heard.some((h) => callsMe(request, h));
  // What the Lady showed it, told the table: a good seat the truth; an evil one shields its own, and turns half of the
  // others into suspects.
  for (const f of view.lady?.findings ?? []) {
    if (f.holder !== request.seat || kept.claims.some((c) => c.target === f.target)) continue;
    const evil =
      view.myTeam === 'evil' ? f.team !== 'evil' && chance(ctx.rng, 50) : f.team === 'evil';
    kept.claims.push({target: f.target, evil});
  }
  return kept;
}

function remember(kept: KeptData, heard: readonly Heard[]): void {
  kept.heard.push(...heard);
  if (kept.heard.length > HEARD_KEPT) kept.heard.splice(0, kept.heard.length - HEARD_KEPT);
}

/** Whether a person's line names this seat, by its number or its name. */
function callsMe(request: ActRequest, h: Heard): boolean {
  if (request.seats.find((s) => s.seat === h.seat)?.kind !== 'human') return false;
  const me = request.seat;
  const name = (request.seats.find((s) => s.seat === me)?.name ?? '').replace(/^🤖\s*/u, '');
  return (
    new RegExp(`(?<!\\d)${me}\\s*(?:號|号)|#${me}(?!\\d)`).test(h.text) ||
    (name.length > 1 && h.text.includes(name))
  );
}

// --- the moves: rules --------------------------------------------------------------------------------------------------

async function lead(turn: Turn): Promise<Decision> {
  const {view, prompt, mind} = turn;
  const team = teamFor(mind);
  const draft = view.draft ?? [];
  // A press toggles a seat: off what the draft has and the team hasn't first, so it never runs over the size.
  const moves: Move[] = [
    ...draft.filter((s) => !team.includes(s)),
    ...team.filter((s) => !draft.includes(s)),
  ].map((s) => press(prompt, s));
  return speak([...moves, press(prompt, 'ok')], turn, planFor(mind, turn.kept.claims, team));
}

async function vote(turn: Turn): Promise<Decision> {
  const {view, prompt, ctx, kept, mind} = turn;
  if (view.myVote !== null) return {};
  const approve = voteFor(mind);
  const moves = [press(prompt, approve ? 'y' : 'n')];
  // Whether it speaks says nothing of its role: the same chance for all, or a person's question.
  const speaks = chance(ctx.rng, SPEAKS) || kept.called || questionWaits(ctx.memory);
  if (!speaks || view.leader === mind.me) return {moves};
  return speak(moves, turn, planFor(mind, kept.claims, view.team, approve));
}

/**
 * The plan the model puts in words: the decision, and whom the seat suspects and trusts aloud, each by what a servant
 * could believe too. A good seat names its own; Merlin an evil player a servant might suspect; an evil seat never a
 * partner. A team it sends or approves holds no one it suspects aloud; one it rejects is suspected for who is on it.
 */
export function planFor(
  mind: Mind,
  claims: readonly Claim[],
  team: readonly Seat[],
  approve?: boolean,
): Plan {
  const {view, me} = mind;
  const servant = beliefOf(view, me, {as: 'servant'});
  const own = mindOf(mind);
  const evil = knownEvil(view, me);
  const merlin = view.myRole === 'merlin';
  const others = Array.from({length: view.players}, (_, i) => i + 1).filter((s) => s !== me);
  // What it told the table of a player it examined, it keeps to.
  const told = (seat: Seat): number => {
    const claim = claims.find((c) => c.target === seat);
    return claim === undefined ? 0 : claim.evil ? 1 : -1;
  };
  const doubt = (seat: Seat): number =>
    told(seat) +
    (view.myTeam === 'evil'
      ? servant.evil(seat) - (evil.includes(seat) ? 1 : 0)
      : merlin
        ? servant.evil(seat) + (own.evil(seat) > 0.5 ? 0.05 : 0)
        : own.evil(seat));
  // Whom it trusts aloud, evil or not, is by the record; Merlin never vouches for an evil player.
  const looks = (seat: Seat): number =>
    told(seat) +
    (merlin && own.evil(seat) > 0.5 ? 1 : (merlin || evil.length > 0 ? servant : own).evil(seat));
  const standing = approve === false ? others.filter((s) => team.includes(s)) : others;
  const suspects =
    approve === false && standing.length > 0 ? standing : others.filter((s) => !team.includes(s));
  const suspect = most(suspects, doubt);
  const trusted = approve === false ? others.filter((s) => !team.includes(s)) : others;
  const trust = most(trusted, (s) => -looks(s));
  const even = evilCount(view.players) / (view.players - 1);
  return {
    task: approve === undefined ? 'lead' : 'vote',
    team,
    ...(approve === undefined ? {} : {approve}),
    ...(suspect !== undefined && doubt(suspect) > even + SUSPICIOUS ? {suspect} : {}),
    ...(trust !== undefined && looks(trust) < even - SUSPICIOUS ? {trust} : {}),
    claims,
  };
}

function most(seats: readonly Seat[], score: (seat: Seat) => number): Seat | undefined {
  let best: Seat | undefined;
  for (const seat of seats) if (best === undefined || score(seat) > score(best)) best = seat;
  return best;
}

// --- the words: the model ----------------------------------------------------------------------------------------------

/** The plan as the prompt's last part. */
export function planText(plan: Plan, view: AvalonView, me: Seat, lang: 'zh' | 'en'): string {
  const t = (a: string, b: string): string => (lang === 'zh' ? a : b);
  // Itself is "you": told its own number, the model wrote of itself as of another player.
  const others = plan.team.filter((s) => s !== me);
  const on = others.length < plan.team.length;
  const team =
    lang === 'zh'
      ? `${on ? '自己和 ' : ' '}${others.join('、')} 號`
      : [...(on ? ['yourself'] : []), ...others.map((s) => `#${s}`)].join(', ');
  const named = (seat: Seat, side: 'against' | 'for'): string => {
    const why = recordOf(view, seat, side, lang);
    return why.length === 0
      ? t('（還沒有證據，只是感覺）', ' (no evidence yet, only a feeling)')
      : t(`（他${why.join('；')}）`, ` (they ${why.join('; ')})`);
  };
  const at = t(
    `任務 ${view.round} 第 ${view.attempt} 次提案`,
    `quest ${view.round}, proposal ${view.attempt}`,
  );
  return [
    t(
      `【你的決定】你是 ${me} 號：說到自己時說「我」。`,
      `[Your decision] You are #${me}: call yourself "I".`,
    ),
    plan.task === 'lead'
      ? t(`${at}：你是隊長，你派${team}。`, `${at}: you are the leader and send ${team}.`)
      : t(
          `${at}：隊長 ${view.leader} 號派了 ${plan.team.join('、')} 號（${on ? '有你' : '沒有你'}），你投${plan.approve ? '贊成' : '反對'}。`,
          `${at}: leader #${view.leader} sends ${plan.team.map((s) => `#${s}`).join(', ')} (${on ? 'you among them' : 'not you'}), and you ${plan.approve ? 'approve' : 'reject'} it.`,
        ),
    plan.suspect === undefined
      ? t('你還沒有特別懷疑誰。', 'You suspect nobody in particular yet.')
      : t(
          `你最懷疑 ${plan.suspect} 號${named(plan.suspect, 'against')}。`,
          `You suspect #${plan.suspect} most${named(plan.suspect, 'against')}.`,
        ),
    ...(plan.trust === undefined
      ? []
      : [
          t(
            `你比較相信 ${plan.trust} 號${named(plan.trust, 'for')}。`,
            `You rather trust #${plan.trust}${named(plan.trust, 'for')}.`,
          ),
        ]),
    ...plan.claims.map((c) =>
      t(
        `湖中女神讓你看過 ${c.target} 號：你告訴大家他是${c.evil ? '壞人' : '好人'}。`,
        `The Lady showed you #${c.target}: you tell the table they are ${c.evil ? 'evil' : 'good'}.`,
      ),
    ),
  ].join('\n');
}

/** What the model reads before it talks: nothing of the seat's own but the plan, and a person's question that waits. */
export function talkMessages(
  request: ActRequest,
  heard: readonly Heard[],
  plan: Plan,
  askedIfAi = false,
): ChatMessage[] {
  const lang = request.game.lang;
  return [
    {role: 'system', content: PROMPTS.system[lang]},
    {
      role: 'user',
      content: [
        factSheet(request, heard),
        planText(plan, avalonView(request), request.seat, lang),
        PROMPTS[plan.task][lang],
        ...(askedIfAi ? [PROMPTS.asked[lang]] : []),
      ].join('\n\n'),
    },
  ];
}

/** The moves with a line for them; without one when the model fails, or is late. */
async function speak(moves: Move[], turn: Turn, plan: Plan): Promise<Decision> {
  const {request, view, kept, ctx, opts} = turn;
  if (!request.talk) return {moves};
  const me = request.seat;
  const lang = request.game.lang;
  const seats = Array.from({length: view.players}, (_, i) => i + 1).filter((s) => s !== me);
  const fields: Record<string, Field> = {
    suspect: {type: 'integer', enum: [...seats, 0]},
    trust: {type: 'integer', enum: [...seats, 0]},
    say: {type: 'string', maxLength: LINE_LIMITS[lang]},
  };
  const asked = await within(turn, (opts.waits ?? WAITS).words, (signal) =>
    askTask(
      {...(ctx.llm ? {llm: ctx.llm} : {}), signal},
      {
        name: plan.task,
        messages: talkMessages(request, kept.heard, plan, questionWaits(ctx.memory)),
        schema: taskSchema(fields, LIMITS.spokenThinking[lang]),
        temperature: 0.7,
        think: opts.think,
      },
    ),
  );
  if (typeof asked === 'string') return {moves, missed: asked};
  const seat = (value: unknown): Seat | undefined =>
    typeof value === 'number' && seats.includes(value) ? value : undefined;
  const suspect = seat(asked.answer.suspect);
  const trust = seat(asked.answer.trust);
  kept.read = {
    ...(suspect !== undefined && suspect !== trust ? {suspect} : {}),
    ...(trust !== undefined && suspect !== trust ? {trust} : {}),
  };
  kept.called = false;
  const text = withoutDenial(sentences(asked.answer.say, LINE_LIMITS[lang]));
  const fit = !tellsRole(text) && !votesOtherwise(text, plan.approve);
  const say = withAnswer(ctx.memory, fit ? text : '', lang) || undefined;
  if (say !== undefined) {
    answersQuestion(ctx.memory, say);
    const {channel} = request.talk;
    remember(kept, [{round: view.round, attempt: view.attempt, seat: me, channel, text: say}]);
  }
  return decided(moves, turn, asked, say);
}

/**
 * Whether a line says what the seat is, beyond "good": the model isn't told, so a role it names is made up — and a
 * table takes "我是梅林" for a claim.
 */
export function tellsRole(text: string): boolean {
  return (
    /我(?:就|才|其實|真的)?是(?:梅林|派西維爾|刺客|莫甘娜|莫德雷德|奧伯倫|壞人|邪惡)/.test(text) ||
    /\bI(?:['’]m| am)\s+(?:the\s+|an?\s+)?(?:merlin|percival|assassin|morgana|mordred|oberon|minion|evil)\b/i.test(
      text,
    )
  );
}

/** Whether a voter's line names the other vote as its own: "我投反對" from a seat that approves. */
export function votesOtherwise(text: string, approve: boolean | undefined): boolean {
  if (approve === undefined) return false;
  const zh = approve ? '反對' : '贊成';
  const en = approve ? 'reject' : 'approve';
  return (
    new RegExp(`我(?:也|還是|先|就|會|要|這次|選擇|決定)*投?${zh}(?!過|的)`).test(text) ||
    new RegExp(
      `\\bI(?:['’]ll|['’]m| will| am)?\\s+(?:still\\s+)?${en}|^${en}(?:ing)?\\b`,
      'i',
    ).test(text)
  );
}

// --- the assassination -------------------------------------------------------------------------------------------------

/** The Assassin's pick: the model's, over what everyone said and did; the code's own when it fails. */
async function assassinate(turn: Turn): Promise<Decision> {
  const {view, prompt, ctx, kept, opts, request} = turn;
  if (view.target !== null) return {moves: [press(prompt, 'ok')]};
  const choices = seatOptions(prompt);
  const evilTeam = view.evilTeam ?? knownEvil(view, request.seat);
  const guess = merlinGuess(view, evilTeam, ctx.rng);
  const asked = await within(turn, (opts.waits ?? WAITS).pick, async (signal) => {
    const got = await askTask(
      {...(ctx.llm ? {llm: ctx.llm} : {}), signal},
      {
        name: 'assassin',
        messages: assassinMessages(request, kept.heard),
        schema: taskSchema(
          {merlin: {type: 'integer', enum: choices}},
          LIMITS.thinking[request.game.lang],
        ),
        temperature: 0.3,
        think: opts.think,
      },
    );
    if (!choices.includes(got.answer.merlin as number)) {
      throw new LlmAnswerError('the model’s pick is not one offered');
    }
    return got;
  });
  if (typeof asked === 'string') return {moves: pickThenOk(prompt, guess), missed: asked};
  return decided(pickThenOk(prompt, asked.answer.merlin as number), turn, asked);
}

/** What the model reads to name Merlin: the record and the talk, the evil team, and the code's reading of the votes. */
export function assassinMessages(request: ActRequest, heard: readonly Heard[]): ChatMessage[] {
  const lang = request.game.lang;
  const t = (a: string, b: string): string => (lang === 'zh' ? a : b);
  const view = avalonView(request);
  const evilTeam = view.evilTeam ?? knownEvil(view, request.seat);
  const num = (seat: Seat): string => t(`${seat} 號`, `#${seat}`);
  const ranked = [...merlinOdds(view, evilTeam)].sort((a, b) => b[1] - a[1]);
  return [
    {role: 'system', content: PROMPTS['assassin-system'][lang]},
    {
      role: 'user',
      content: [
        factSheet(request, heard, {whole: true}),
        [
          t(
            `【壞人是】${evilTeam.map(num).join('、')}。其他人都是好人，梅林在他們之中。`,
            `[The evil players] ${evilTeam.map(num).join(', ')}. Everyone else is good, and Merlin is one of them.`,
          ),
          t(
            '【從投票和隊伍算出來有多像梅林】',
            '[How like Merlin, by their votes and teams alone] ',
          ) + ranked.map(([seat, p]) => `${num(seat)} ${Math.round(p * 100)}%`).join(t('、', ', ')),
        ].join('\n'),
        PROMPTS.assassin[lang],
        t('可以選：', 'You may pick: ') +
          ranked
            .map(([seat]) => seat)
            .sort((a, b) => a - b)
            .map(num)
            .join(t('、', ', ')),
      ].join('\n\n'),
    },
  ];
}

// --- asking ------------------------------------------------------------------------------------------------------------

/**
 * Asks, for at most `ms` and never past the request's own time; what failed, by its name, when the model did or was
 * late (`Late`). A request the bot gave up on, or the service stopping, throws as ever: nobody waits for the move.
 */
async function within(
  turn: Turn,
  ms: number,
  ask: (signal: AbortSignal) => Promise<Asked>,
): Promise<Asked | string> {
  const {ctx, request} = turn;
  const left = Math.max(1, Math.min(ms, request.respondBy - request.now - 1_000));
  const late = AbortSignal.timeout(left);
  try {
    return await ask(AbortSignal.any([ctx.signal, late]));
  } catch (err) {
    if (ctx.signal.aborted) throw err;
    return late.aborted ? 'Late' : errorName(err);
  }
}

/** The decision: its moves and words, its thinking as `note` in dev only (Q73), what it cost. */
function decided(moves: Move[], turn: Turn, asked: Asked, say?: string): Decision {
  const usage: Usage | undefined = asked.usage;
  return {
    moves,
    ...(say === undefined ? {} : {say}),
    ...(turn.ctx.appEnv === 'dev' && asked.thinking !== '' ? {note: asked.thinking} : {}),
    ...(usage ? {usage} : {}),
  };
}

/**
 * The profile: offered with an LLM, in every environment: in prod since its arena numbers cleared 20261103 Q86's bar
 * and its live check on staging passed (Q82; N8, 2026-12-24).
 * Version 2: it says it is an AI when a person asks, and only then.
 */
export const AVALON_STEADY_PROFILE: Profile = {
  id: 'avalon.steady',
  game: 'avalon',
  version: 2,
  names: [
    '小湖',
    '阿劍',
    '小棠',
    '阿盾',
    '小鈴',
    '阿洛',
    '小葵',
    '阿雷',
    '小荷',
    '阿原',
    '小岑',
    '阿亞',
  ],
  about: {zh: 'LLM 玩家：看投票找壞人', en: 'LLM player: reads the votes, hunts the evil players'},
  method: 'llm',
  environments: ['dev', 'staging', 'prod'],
};

export function avalonSteady(opts: AvalonLlmOptions = {}): CatalogEntry {
  return {profile: AVALON_STEADY_PROFILE, player: avalonLlmPlayer(opts), needsLlm: true};
}
