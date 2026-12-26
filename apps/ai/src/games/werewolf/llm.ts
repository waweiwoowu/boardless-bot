import type {ActPrompt, ActRequest, Move, Profile} from '@boardless/ai-protocol';
import type {Rng} from '@boardless/engine';
import {isWolf, type RoleId, type WerewolfView} from '@boardless/game-werewolf';
import {addUsage, type ChatMessage, type Usage} from '@boardless/llm';
import {askTask, sentences, taskSchema, type Asked, type Field} from '../../core/ask.js';
import {answersQuestion, hearQuestion, questionWaits, withoutDenial} from '../../core/honest.js';
import {LlmAnswerError} from '../../core/llm.js';
import type {AiPlayer, CatalogEntry, Decision, PlayerContext} from '../../core/player.js';
import {
  anyOf,
  chance,
  has,
  pickThenOk,
  press,
  refusedLast,
  seatOptions,
  waiting,
} from '../../core/policy.js';
import {loadPrompts} from '../../core/prompts.js';
import {werewolfBaseline} from './baseline.js';
import {factSheet, HEARD_KEPT, heardOf, werewolfView, type Heard, type Kept} from './facts.js';
import {withoutPack} from './pack.js';

/**
 * 狼人殺's first LLM player (0.2.0's N8, 04 §13): `werewolf.steady`. As 04 §13 has it, rules play the night and an LLM
 * the day: the model writes the speeches (the sheriff candidates' and the day's, a PK's), the votes, the last words,
 * the badge's heir, and the witch's poison; each in a schema of its own,
 * its thinking first, over a fact sheet built from the seat's view and what it heard (`facts.ts`), with its prompt
 * files (`apps/ai/prompts/werewolf/`). The code makes the moves from that answer — a vote's ✅, the end of a speech,
 * a shot's 💥 — and the game decides, as for a person.
 *
 * **The night is rules,** read from the seat's view and from what the model last judged by day (an exile vote names
 * the seat it thinks a wolf or, for a wolf, the seat the pack should kill): the pack follows a packmate's pick, else
 * the kill its vote named; the seer checks the seat it suspects, else one it hasn't; the witch saves at her first
 * chance and asks the model before a poison (from the second night); the guard leaves the first night empty, then
 * guards the sheriff. The first night, with nothing said yet, is at random, as a person's would be. **The rest is
 * rules too:** the seer always runs for sheriff, anyone else three times in ten; a candidate never withdraws; the
 * speeches' direction is at random; it never self-destructs nor duels (⚡ waits on nobody); since version 2, a dying
 * hunter or wolf king shoots the seat its last exile vote judged (`death`).
 *
 * **What a seat says it is** is a field of a speech's answer (`claim`): the seer says it is the seer, always; any other
 * good seat its own role, or nothing; a wolf a villager, nothing, or the seer only to counter a seer that named it. It
 * stays in the seat's memory, so its next speech holds to it. What a seat heard, day by day, and what it said itself
 * are kept in its memory too (the request carries news once), with the witch's potions.
 *
 * **Asked by a person whether it is an AI,** it says so in its next line, a wolf too, since version 3 (step 46,
 * `core/honest.ts`): version 2, asked 64 times, never said so, and twice said it was a person.
 * Since version 4 a line that only mentions an AI and its seat is no question.
 *
 * **A wolf never says who its pack is,** since version 5 (`pack.ts`): a sentence that shows it is dropped.
 *
 * Its thinking reaches the bot as `note` in dev only (Q73), is never logged or stored, and is shown to the seat on its
 * next turn, with what it last judged. News alone gets no answer.
 */

export const PROMPT_NAMES = [
  'system',
  'speech',
  'campaign',
  'pk',
  'last-words',
  'vote',
  'sheriff-vote',
  'poison',
  'badge',
  'asked',
] as const;

const PROMPTS = loadPrompts('werewolf', PROMPT_NAMES);

/** Where the seat's memory keeps its last thinking, what it heard and said, and what it last judged. */
const THOUGHT = 'werewolf.thought';
const KEPT = 'werewolf.kept';
const READ = 'werewolf.read';

/**
 * The thinking's limit, in characters. Before a spoken line it is short (version 2): the line says the reasoning
 * itself, and a speech's answer, the longest, set version 1's p95 past the bar's 9 s (Q86): its prompts ask for two
 * sentences, the schema stops it at this many characters.
 */
export const LIMITS = {thinking: 200, spokenThinking: {zh: 80, en: 160}} as const;

/**
 * A speech or last words, by the table's language: its prompt asks for under 80 characters in Chinese, under 50 words
 * in English, and the schema allows about twice that. One that reaches the limit is cut back to its last full sentence
 * ({@link sentences}): at 120 the first watched game's speeches ran on past it, cut mid-word.
 */
export const LINE_LIMITS = {zh: 150, en: 420} as const;

/** What a seat says it is: nothing, or a good role. */
export const NO_CLAIM = 'none';

/** What a good seat thinks of the table, or a wolf wants of the night: the exile vote's second field. */
interface Read {
  /** A good seat's likeliest wolf. */
  wolf?: number;
  /** A wolf's choice for the pack's kill. */
  kill?: number;
}

/** A speech that says nothing, when the model's is empty. */
export const NEUTRAL_SPEECHES = {
  zh: '我先聽聽大家的說法，目前資訊不多，等投票前再決定，過。',
  en: "I'll hear what everyone says first: there's little to go on yet, so I'll decide before the vote. Pass.",
} as const;

export interface WerewolfLlmOptions {
  /** Let the model think first too (Q83), with the answer's schema as always. Default off. */
  think?: boolean;
}

type Task = Exclude<(typeof PROMPT_NAMES)[number], 'system' | 'pk' | 'asked'>;

/** What a turn hands the tasks: the request, its view, the seat's context and memory. */
interface Turn {
  request: ActRequest;
  view: WerewolfView;
  prompt: ActPrompt;
  ctx: PlayerContext;
  opts: WerewolfLlmOptions;
  kept: KeptData;
}

/** The memory's own record: what it heard and said, the role it claimed, the witch's potions. */
interface KeptData {
  heard: Heard[];
  claim?: RoleId;
  potions: Array<{night: number; save?: number; poison?: number}>;
}

export function werewolfLlmPlayer(opts: WerewolfLlmOptions = {}): AiPlayer {
  return {
    async act(request, ctx) {
      const view = werewolfView(request);
      // What the request tells it is kept first, whether or not it has a move to make.
      const kept = keep(view, request, ctx);
      const prompt = waiting(request);
      // News alone: nothing to decide, and nothing said.
      if (!prompt) return {};
      // In person (no AI seat sits there, Q68) and a prompt it doesn't know: the baseline's moves.
      if (request.game.mode !== 'online') return werewolfBaseline.act(request, ctx);
      const turn: Turn = {request, view, prompt, ctx, opts, kept};
      // A move refused: the baseline's safe moves, but at night, where a wolf joins its pack.
      if (refusedLast(request) && prompt.key !== 'night') return werewolfBaseline.act(request, ctx);
      switch (prompt.key) {
        case 'night':
          return night(turn);
        case 'enlist':
          return enlist(turn);
        case 'campaign':
          // Another candidate speaks: it never withdraws.
          return view.myLeaving ? {moves: [press(prompt, 'ok')]} : {};
        case 'speech':
          return speech(turn);
        case 'vote':
          return vote(turn);
        case 'death':
          return death(turn);
        case 'badge':
          return badge(turn);
        case 'direction':
          return {moves: [press(prompt, ctx.rng.int(2) === 0 ? 'cw' : 'ccw')]};
        default:
          return werewolfBaseline.act(request, ctx);
      }
    },
  };
}

/** The seat's memory: what this request told it, added to what it heard before. */
function keep(view: WerewolfView, request: ActRequest, ctx: PlayerContext): KeptData {
  const kept = (ctx.memory.data[KEPT] ??= {heard: [], potions: []}) as KeptData;
  kept.heard.push(...heardOf(view, request.news));
  if (kept.heard.length > HEARD_KEPT) kept.heard.splice(0, kept.heard.length - HEARD_KEPT);
  hearQuestion(request, ctx.memory);
  return kept;
}

const readOf = (data: Readonly<Record<string, unknown>>): Read => (data[READ] ?? {}) as Read;

const livingSeats = (view: WerewolfView): number[] =>
  view.alive.flatMap((alive, i) => (alive ? [i + 1] : []));

const alive = (view: WerewolfView, seat: number | undefined): seat is number =>
  seat !== undefined && seat > 0 && view.alive[seat - 1] === true;

// --- the night: rules ----------------------------------------------------------------------------------------------

async function night(turn: Turn): Promise<Decision> {
  const {view, prompt, ctx, request} = turn;
  const task = view.task;
  if (task === null || view.myConfirmed) return {};
  // The two-part night is in person only, where no AI seat sits: the baseline's.
  if (view.nightAnswered !== null) return werewolfBaseline.act(request, ctx);
  const me = request.seat;
  const read = readOf(ctx.memory.data);
  const rng = ctx.rng;
  switch (task) {
    case 'kill':
      return wolfNight(view, me, prompt, read, rng, refusedLast(request));
    case 'check': {
      if (view.myPick !== null) return {moves: [press(prompt, 'ok')]};
      const checked = new Set((view.checks ?? []).map((c) => c.target));
      const unchecked = livingSeats(view).filter((s) => s !== me && !checked.has(s));
      const target =
        alive(view, read.wolf) && read.wolf !== me && !checked.has(read.wolf)
          ? read.wolf
          : anyOf(rng, unchecked);
      return {moves: pickThenOk(prompt, target)};
    }
    case 'witch':
      return witchNight(turn);
    case 'guard': {
      if (view.myPick !== null) return {moves: [press(prompt, 'ok')]};
      // The first night empty, so a save isn't lost to 同守同救; then the sheriff, else anyone it doesn't suspect.
      if (view.night === 1) return {moves: pickThenOk(prompt, 0)};
      const may = livingSeats(view).filter((s) => s !== view.guardLast && s !== read.wolf);
      const target =
        view.sheriff !== null && may.includes(view.sheriff) ? view.sheriff : anyOf(rng, may);
      return {moves: pickThenOk(prompt, target)};
    }
    default:
      return werewolfBaseline.act(request, ctx);
  }
}

/**
 * A wolf's pick: a packmate's confirmed pick (the most confirmed), else a packmate's pick, else the kill its last
 * exile vote named, else any seat outside the pack; confirmed once every packmate has picked, so the pack decides
 * together and whoever picks first leads (a person playing a wolf too). After a refusal (`wolf_tie`), a packmate's.
 */
function wolfNight(
  view: WerewolfView,
  me: number,
  prompt: ActPrompt,
  read: Read,
  rng: Rng,
  refused: boolean,
): Decision {
  if (view.wolvesDecided) return {};
  const pack = new Set(view.pack ?? []);
  const shielded = new Set(view.shielded);
  const prey = (seat: number | null | undefined): seat is number =>
    seat !== null &&
    seat !== undefined &&
    alive(view, seat) &&
    !pack.has(seat) &&
    !shielded.has(seat);
  const mates = (view.packPicks ?? []).filter((p) => p.seat !== me);
  const sure = mates.filter((p) => p.confirmed && prey(p.pick)).map((p) => p.pick!);
  const led = mates.find((p) => prey(p.pick))?.pick ?? undefined;
  let want: number;
  if (sure.length > 0) {
    const counts = new Map<number, number>();
    for (const pick of sure) counts.set(pick, (counts.get(pick) ?? 0) + 1);
    want = [...counts].sort((a, b) => b[1] - a[1])[0]![0];
  } else if (led !== undefined && led !== null) {
    want = led;
  } else if (!refused && prey(read.kill)) {
    want = read.kill;
  } else {
    want = anyOf(rng, livingSeats(view).filter(prey));
  }
  const mateWaits = mates.some((p) => p.pick === null);
  if (view.myPick !== want || refused) {
    return {moves: mateWaits ? [press(prompt, want)] : pickThenOk(prompt, want)};
  }
  return mateWaits ? {} : {moves: [press(prompt, 'ok')]};
}

/** The witch: the antidote at her first chance; the poison only when the model is sure, from the second night. */
async function witchNight(turn: Turn): Promise<Decision> {
  const {view, prompt, request, kept} = turn;
  if (!view.witchTurn) return {};
  if (view.myPick !== null) return {moves: [press(prompt, 'ok')]};
  const me = request.seat;
  if (view.witchAsks === 'save') {
    const kill = view.kill ?? 0;
    const self = kill === me;
    const s = view.settings.witchSelfSave;
    const mayFor = !self || s === 'always' || (s === 'first_night' && view.night === 1);
    const save = kill > 0 && view.potions?.antidote === true && mayFor;
    if (save) kept.potions.push({night: view.night, save: kill});
    return {moves: pickThenOk(prompt, save ? kill : 0)};
  }
  // The poison's question: nothing while she saves tonight, without the poison, or with nothing heard yet.
  if (view.witchSaving !== null || !view.potions?.poison || view.night < 2) {
    return {moves: pickThenOk(prompt, 0)};
  }
  const choices = [...seatOptions(prompt).filter((s) => s !== me), 0];
  if (choices.length === 1) return {moves: pickThenOk(prompt, 0)};
  const asked = await ask(turn, 'poison', {poison: {type: 'integer', enum: choices}}, [
    listed(turn, choices),
  ]);
  const poison = seatOf(asked.answer.poison, choices);
  if (poison > 0) kept.potions.push({night: view.night, poison});
  return decided(pickThenOk(prompt, poison), turn, [asked]);
}

/** 上警: the seer always, to tell its checks; anyone else three times in ten. */
function enlist({view, prompt, ctx}: Turn): Decision {
  if (view.myRunConfirmed) return {};
  if (view.myRun !== null) return {moves: [press(prompt, 'ok')]};
  const run = view.myRole === 'seer' || chance(ctx.rng, 30);
  return {moves: pickThenOk(prompt, run ? 'y' : 'n')};
}

// --- the day: the model ----------------------------------------------------------------------------------------------

/**
 * The roles a seat may say it is: the seer its own, always (a seer that hides lets a wolf's claim stand: the first
 * watched game's seer called itself a villager while two wolves claimed the seer); any other good seat its own, or
 * nothing; a wolf nothing, a villager or the seer, its prompts saying a villager, and the seer only to counter a seer
 * that named it. In 30 mixed games on one seed, version 1's wolves claimed nothing or the seer, never another god, and
 * those that claimed nothing were exiled 15 times in 33; a fake seer planned by the pack (version 2's first draft) 14
 * times in 27, 11 of them on day 1; a wolf that claimed a villager (version 2) 14 times in 41.
 */
export function claimsFor(view: WerewolfView): string[] {
  const role = view.myRole;
  if (!role) return [NO_CLAIM];
  if (role === 'seer') return [role];
  if (!isWolf(role)) return [NO_CLAIM, role];
  const inPlay = new Set(view.inPlay);
  return [NO_CLAIM, ...(['villager', 'seer'] as const).filter((r) => inPlay.has(r))];
}

async function speech(turn: Turn): Promise<Decision> {
  const {view, prompt, request, kept} = turn;
  const me = request.seat;
  const sp = view.speeches;
  if (sp?.speaker !== me) return view.myLeaving ? {moves: [press(prompt, 'ok')]} : {};
  if (view.myLeaving) return {moves: [press(prompt, 'ok')]};
  const lang = request.game.lang;
  const campaign = sp.kind === 'sheriff' || sp.kind === 'sheriffPk';
  const pk = sp.kind === 'pk' || sp.kind === 'sheriffPk';
  const asked = await ask(
    turn,
    campaign ? 'campaign' : 'speech',
    {
      claim: {type: 'string', enum: claimsFor(view)},
      speech: {type: 'string', maxLength: LINE_LIMITS[lang]},
    },
    [...(pk ? [PROMPTS.pk[lang]] : []), ...askedIfAi(turn)],
  );
  const claim = asked.answer.claim;
  if (typeof claim === 'string' && claim !== NO_CLAIM && claimsFor(view).includes(claim)) {
    kept.claim = claim as RoleId;
  }
  const text = heardBy(turn, asked.answer.speech) || NEUTRAL_SPEECHES[lang];
  const say = request.talk ? text : undefined;
  if (say !== undefined) said(turn, say);
  return decided([press(prompt, 'x')], turn, [asked], say);
}

/** What the table hears of the model's words: never that the seat is no AI, nor what a wolf knows of its pack. */
function heardBy({view, request}: Turn, words: unknown): string {
  const text = withoutDenial(sentences(words, LINE_LIMITS[request.game.lang]));
  return view.pack ? withoutPack(text, view.pack) : text;
}

/** What a spoken line's task is told while a person's question whether it is an AI waits. */
const askedIfAi = ({ctx, request}: Turn): string[] =>
  questionWaits(ctx.memory) ? [PROMPTS.asked[request.game.lang]] : [];

async function vote(turn: Turn): Promise<Decision> {
  const {view, prompt, request, ctx} = turn;
  if (view.myVoteConfirmed) return {};
  // A pick made and not confirmed (its ✅ refused, or not sent): confirm it.
  if (view.myVote !== null && has(prompt, 'ok')) return {moves: [press(prompt, 'ok')]};
  const me = request.seat;
  // Never for itself: a self-vote tells nothing and wastes the ballot.
  const choices = [
    ...seatOptions(prompt).filter((s) => s !== me),
    ...(has(prompt, '0') ? [0] : []),
  ];
  if (choices.length === 0) return werewolfBaseline.act(request, ctx);
  if (choices.length === 1) return {moves: pickThenOk(prompt, choices[0]!)};
  const kind = view.vote?.kind;
  const exile = kind === 'day' || kind === 'pk';
  const wolf = isWolf(view.myRole ?? undefined);
  const pack = new Set(view.pack ?? []);
  const others = livingSeats(view).filter((s) => s !== me);
  // The exile vote also asks what the night's rules read: a good seat's likeliest wolf, a wolf's kill.
  const reads: Record<string, Field> = !exile
    ? {}
    : wolf
      ? {kill: {type: 'integer', enum: [...others.filter((s) => !pack.has(s)), 0]}}
      : {wolf: {type: 'integer', enum: [...others, 0]}};
  const asked = await ask(
    turn,
    exile ? 'vote' : 'sheriff-vote',
    {vote: {type: 'integer', enum: choices}, ...reads},
    [listed(turn, choices)],
  );
  const pick = asked.answer.vote;
  if (typeof pick !== 'number' || !choices.includes(pick)) {
    throw new LlmAnswerError('the model’s vote is not one offered');
  }
  if (exile) {
    const read: Read = {...readOf(ctx.memory.data)};
    const field = wolf ? 'kill' : 'wolf';
    const value = asked.answer[field];
    const allowed = reads[field] as {enum: number[]};
    if (typeof value === 'number' && allowed.enum.includes(value)) {
      if (value > 0) read[field] = value;
      else delete read[field];
    }
    ctx.memory.data[READ] = read;
  }
  return decided(pickThenOk(prompt, pick), turn, [asked]);
}

/**
 * A dying seat's step: its last words (the model's), and the shot of a hunter or wolf king, by rule since version 2:
 * the seat it last judged a wolf (a wolf king: the pack's kill it last named), if it is still a target; else none.
 * Version 1 asked the model at the step, and its hunters found a wolf 4 times in 17 where their votes found one more
 * than half the time.
 */
async function death(turn: Turn): Promise<Decision> {
  const {view, prompt, request, kept, ctx} = turn;
  const me = request.seat;
  if (view.step?.seat !== me) return {moves: [press(prompt, 'x')]};
  const shoots = view.ability === 'shoot' || view.ability === 'take';
  if (view.aim !== null) return {moves: [press(prompt, shoots && has(prompt, 'ok') ? 'ok' : 'x')]};
  const speaks = view.step.lastWords && request.talk !== null;
  const read = readOf(ctx.memory.data);
  const aim = isWolf(view.myRole ?? undefined) ? read.kill : read.wolf;
  const shot =
    shoots && aim !== undefined && aim !== me && seatOptions(prompt).includes(aim) ? aim : 0;
  // The aim, then 💥: the second press is looked up once the first has offered it.
  const moves: Move[] =
    shot > 0 ? [press(prompt, shot), press(prompt, 'ok')] : [press(prompt, 'x')];
  if (!speaks) return {moves};
  const lang = request.game.lang;
  const zh = lang === 'zh';
  const asked = await ask(
    turn,
    'last-words',
    {words: {type: 'string', maxLength: LINE_LIMITS[lang]}},
    [
      ...(shot > 0 ? [zh ? `你會開槍帶走 ${shot} 號。` : `You shoot #${shot}.`] : []),
      ...askedIfAi(turn),
    ],
  );
  const words = heardBy(turn, asked.answer.words);
  const say = words !== '' ? words : undefined;
  if (say !== undefined) said(turn, say);
  return decided(moves, turn, [asked], say);
}

/** The sheriff's badge at their death: to a seat, or torn (0). */
async function badge(turn: Turn): Promise<Decision> {
  const {view, prompt} = turn;
  if (view.myBadgePick !== null) return {moves: [press(prompt, 'ok')]};
  const choices = [...seatOptions(prompt), 0];
  const asked = await ask(turn, 'badge', {badge: {type: 'integer', enum: choices}}, [
    listed(turn, choices),
  ]);
  return decided(pickThenOk(prompt, seatOf(asked.answer.badge, choices)), turn, [asked]);
}

// --- asking ----------------------------------------------------------------------------------------------------------

/** The seats a task may name, as a line: "可以選：2 號、5 號；0 = …". */
function listed(turn: Turn, choices: readonly number[]): string {
  const zh = turn.request.game.lang === 'zh';
  const seats = choices.filter((c) => c > 0);
  return (
    (zh ? '可以選：' : 'You may pick: ') +
    seats.map((s) => (zh ? `${s} 號` : `#${s}`)).join(zh ? '、' : ', ') +
    (choices.includes(0) ? (zh ? '；0 = 都不選' : '; 0 = none') : '')
  );
}

/** A seat the model named, if it is one of the choices; else 0 (none). */
function seatOf(value: unknown, choices: readonly number[]): number {
  if (typeof value !== 'number' || !choices.includes(value)) {
    throw new LlmAnswerError('the model’s pick is not one offered');
  }
  return value;
}

/** What the seat said itself, kept beside what it heard; it may answer whether it is an AI. */
function said({view, request, kept, ctx}: Turn, text: string): void {
  kept.heard.push({day: view.day, seat: request.seat, channel: request.talk!.channel, text});
  if (kept.heard.length > HEARD_KEPT) kept.heard.splice(0, kept.heard.length - HEARD_KEPT);
  answersQuestion(ctx.memory, text);
}

/** The decision: its moves and words, its thinking as `note` in dev only (Q73), what it cost. */
function decided(moves: Move[], turn: Turn, asked: readonly Asked[], say?: string): Decision {
  const note = asked
    .map((a) => a.thinking)
    .filter((x) => x !== '')
    .join('\n');
  const usage = asked.reduce<Usage | undefined>((sum, a) => addUsage(sum, a.usage), undefined);
  return {
    moves,
    ...(say === undefined ? {} : {say}),
    ...(turn.ctx.appEnv === 'dev' && note !== '' ? {note: note.slice(0, 2000)} : {}),
    ...(usage ? {usage} : {}),
  };
}

/** What the model reads for a task: the system prompt, then the fact sheet, its last turn, a refusal, the task. */
export function werewolfMessages(
  request: ActRequest,
  ctx: Pick<PlayerContext, 'memory'>,
  task: Task,
  extra: readonly string[] = [],
): ChatMessage[] {
  const lang = request.game.lang;
  const data = ctx.memory.data;
  const kept = (data[KEPT] ?? {heard: [], potions: []}) as Kept;
  const refused = request.news.findLast((n) => n.kind === 'refused');
  const last = lastThought(data, werewolfView(request), lang);
  const user = [
    factSheet(request, kept),
    ...(last === '' ? [] : [last]),
    ...(refused?.kind === 'refused'
      ? [
          lang === 'zh'
            ? `（你上一步沒有被接受：${refused.text}）`
            : `(Your last move was refused: ${refused.text})`,
        ]
      : []),
    PROMPTS[task][lang],
    ...extra,
  ].join('\n\n');
  return [
    {role: 'system', content: PROMPTS.system[lang]},
    {role: 'user', content: user},
  ];
}

/** What it thought on its last turn, and what it judged then: '' before its first. */
function lastThought(
  data: Readonly<Record<string, unknown>>,
  view: WerewolfView,
  lang: 'zh' | 'en',
): string {
  const zh = lang === 'zh';
  const kept = data[THOUGHT];
  const thought = typeof kept === 'string' ? kept : '';
  const read = readOf(data);
  const judged = [
    ...(alive(view, read.wolf)
      ? [zh ? `你上次最懷疑 ${read.wolf} 號是狼` : `you last suspected #${read.wolf} most`]
      : []),
    ...(alive(view, read.kill)
      ? [zh ? `你上次想讓狼隊殺 ${read.kill} 號` : `you last wanted the pack to kill #${read.kill}`]
      : []),
  ];
  if (thought === '' && judged.length === 0) return '';
  return [
    zh ? '【你上次的想法】' : '[What you thought last time]',
    thought,
    ...(judged.length === 0
      ? []
      : [(zh ? '你的判斷：' : 'Your judgement: ') + judged.join(zh ? '；' : '; ')]),
  ]
    .filter((line) => line !== '')
    .join('\n');
}

/** Words the table hears want some variety; a pick, the likeliest answer. */
const SPOKEN: readonly Task[] = ['speech', 'campaign', 'last-words'];

async function ask(
  turn: Turn,
  task: Task,
  fields: Readonly<Record<string, Field>>,
  extra: readonly string[] = [],
): Promise<Asked> {
  const {request, ctx, opts} = turn;
  // A line to say: a short thinking; a pick alone: the whole.
  const spoken = 'speech' in fields || 'words' in fields;
  const thinking = spoken ? LIMITS.spokenThinking[request.game.lang] : LIMITS.thinking;
  const asked = await askTask(ctx, {
    name: task.replace('-', '_'),
    messages: werewolfMessages(request, ctx, task, extra),
    schema: taskSchema(fields, thinking),
    temperature: SPOKEN.includes(task) ? 0.7 : 0.3,
    think: opts.think,
  });
  // Kept for the seat's next turn: its own, in memory only, gone with the game (04 §8).
  if (asked.thinking !== '') ctx.memory.data[THOUGHT] = asked.thinking;
  return asked;
}

/**
 * The profile: offered with an LLM, in every environment: in prod since its arena numbers cleared 20261103 Q86's bar
 * and its live check on staging passed (Q82; N8, 2026-12-24).
 * Version 3: it says it is an AI when a person asks (step 46); version 4: only then.
 * Version 5: a wolf's sentence that shows its pack is never said.
 */
export const WEREWOLF_STEADY_PROFILE: Profile = {
  id: 'werewolf.steady',
  game: 'werewolf',
  version: 5,
  names: [
    '阿月',
    '小森',
    '阿嵐',
    '小晨',
    '阿岩',
    '小楓',
    '阿澄',
    '小霧',
    '阿野',
    '小星',
    '阿樹',
    '小雨',
  ],
  about: {zh: 'LLM 玩家：聽發言找狼', en: 'LLM player: listens to the speeches, hunts the wolves'},
  method: 'llm',
  environments: ['dev', 'staging', 'prod'],
};

export function werewolfSteady(opts: WerewolfLlmOptions = {}): CatalogEntry {
  return {profile: WEREWOLF_STEADY_PROFILE, player: werewolfLlmPlayer(opts), needsLlm: true};
}
