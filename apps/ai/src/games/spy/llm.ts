import type {ActPrompt, ActRequest, Move, Profile} from '@boardless/ai-protocol';
import {DESCRIBE_MAX, mentions} from '@boardless/game-spy';
import {addUsage, usageOf, type ChatMessage, type Usage} from '@boardless/llm';
import {LlmAnswerError} from '../../core/llm.js';
import type {AiPlayer, CatalogEntry, Decision, PlayerContext} from '../../core/player.js';
import {has, press, seatOptions, waiting} from '../../core/policy.js';
import {loadPrompts} from '../../core/prompts.js';
import {NEUTRAL_LINES, spyBaseline} from './baseline.js';
import {factSheet, spyView} from './facts.js';

/**
 * 誰是臥底's first LLM player (0.2.0's N8, 04 §13): `spy.steady`. It reads the game as a fact sheet built from the
 * seat's view (`facts.ts`), with its prompt files (`apps/ai/prompts/spy/`), and asks the model one thing a turn, in a
 * schema of the game's own: its thinking first, then a description, a vote (the prompt's seats as an enum, or 0) or
 * the 白板's guess. The code makes the moves from that answer — the vote's ✅, a description never saying the seat's
 * word, words never naming it — and the game decides, as for a person.
 *
 * Version 2 (N8's second round, Q86): before a description the model names its side (`side`: civilian, spy or
 * unsure; the 白板 knows its own) and the civilians' word as it guesses it (`civilians`), and then describes that word:
 * the step version 1's spy skipped, describing its own word with a trait only that word has. A description that says
 * the civilians' word it guessed is asked again, as one that says its own: whoever says a word doesn't hold it. A vote
 * names its side too, before the seat.
 *
 * Its thinking is asked for in every environment: an answer the model reasons before is a better one, and the local
 * model writes no reasoning of its own under a schema (N7's trial). It reaches the bot as `note` in dev only (Q73), is
 * never logged or stored, and is shown to the seat on its next turn from its memory (its own, gone with the game), with
 * the side and the word it last judged, so what it worked out carries over. News alone gets no answer: it talks only
 * as it votes.
 */

export const PROMPT_NAMES = [
  'system',
  'describe',
  'describe-blank',
  'pk',
  'retry',
  'vote',
  'guess',
] as const;

const PROMPTS = loadPrompts('spy', PROMPT_NAMES);

/** Where the seat's memory keeps its last thinking, and the side and word it last judged, shown on its next turn. */
const THOUGHT = 'spy.thought';
const JUDGED = 'spy.judged';

/**
 * The longest each field may be, in characters (the schema holds the model to them). The thinking is 200 since
 * version 2 (300 before): the side and the word are fields of their own now, and a long vote's thinking was the slow
 * answer at eight seats.
 */
export const LIMITS = {thinking: 200, civilians: 20, guess: 20} as const;

/**
 * A line the table reads, by the table's language, as long as its prompt asks for and some (under 20 characters in
 * Chinese, under 15 words in English), within the game's `DESCRIBE_MAX`. One limit of 40 for both cut every English
 * description mid-sentence, until N8's second round watched an English table.
 */
export const LINE_LIMITS = {
  zh: {description: 40, say: 40},
  en: {description: 90, say: 80},
} as const;

/** What a seat with a word judges its side to be. */
export const SIDES = ['civilian', 'spy', 'unsure'] as const;
export type Side = (typeof SIDES)[number];

/** The side and the civilians' word a seat last judged: its memory's, for its next turn. */
interface Judged {
  side?: Side;
  civilians?: string;
}

/** A guessed word this short isn't checked against a description: one character is in too many lines. */
const GUESS_CHECKED = 2;

export interface SpyLlmOptions {
  /** Let the model think first too (Q83), with the answer's schema as always. Default off. */
  think?: boolean;
}

type Task = 'describe' | 'describe-blank' | 'vote' | 'guess';

/**
 * One field of the answer's schema. A seat is an integer: asked for as a string enum (`"3"`), the fallback server
 * wrote whitespace after `"vote":` until it ran out of tokens, 4 votes in 46 (the model wants a bare number, and the
 * grammar allows it only whitespace).
 */
type Field =
  | {type: 'string'; maxLength?: number}
  | {type: 'string'; enum: string[]}
  | {type: 'integer'; enum: number[]};

const SIDE_FIELD: Field = {type: 'string', enum: [...SIDES]};

/** The model's answer to one task, its thinking first, and what it cost. */
interface Asked {
  answer: Record<string, unknown>;
  thinking: string;
  usage?: Usage;
}

export function spyLlmPlayer(opts: SpyLlmOptions = {}): AiPlayer {
  return {
    async act(request, ctx) {
      const prompt = waiting(request);
      // News alone: nothing to decide, and nothing said (it talks as it votes).
      if (!prompt) return {};
      // In person (no AI seat sits there, Q68) and a prompt it doesn't know: the baseline's moves.
      if (request.game.mode !== 'online') return spyBaseline.act(request, ctx);
      switch (prompt.key) {
        case 'describe':
          return describe(request, prompt, ctx, opts);
        case 'vote':
          return vote(request, prompt, ctx, opts);
        case 'guess':
          return guess(request, prompt, ctx, opts);
        default:
          return spyBaseline.act(request, ctx);
      }
    },
  };
}

async function describe(
  request: ActRequest,
  prompt: ActPrompt,
  ctx: PlayerContext,
  opts: SpyLlmOptions,
): Promise<Decision> {
  const view = spyView(request);
  const lang = request.game.lang;
  const fits = (text: string, guessed: string): boolean =>
    text !== '' && !saysAWord(text, view.myWord, guessed);
  // Its side and the civilians' word first (the 白板 knows its side), then the line that describes that word.
  const task = view.amBlank ? 'describe-blank' : 'describe';
  const fields: Record<string, Field> = {
    ...(view.amBlank ? {} : {side: SIDE_FIELD}),
    civilians: {type: 'string', maxLength: LIMITS.civilians},
    description: {type: 'string', maxLength: LINE_LIMITS[lang].description},
  };
  const extra = view.turns?.kind === 'pk' ? [PROMPTS.pk[lang]] : [];
  const first = await ask(request, ctx, opts, task, fields, extra);
  let text = clip(first.answer.description, DESCRIBE_MAX);
  let guessed = clip(first.answer.civilians, LIMITS.civilians);
  let usage = first.usage;
  const thoughts = [first.thinking];
  if (!fits(text, guessed)) {
    // Once more, told why; then a line that fits any word, never the seat's nor the one it guessed.
    const again = await ask(request, ctx, opts, task, fields, [...extra, PROMPTS.retry[lang]]);
    usage = addUsage(usage, again.usage);
    thoughts.push(again.thinking);
    text = clip(again.answer.description, DESCRIBE_MAX);
    guessed = clip(again.answer.civilians, LIMITS.civilians) || guessed;
    if (!fits(text, guessed)) text = NEUTRAL_LINES[lang].find((line) => fits(line, guessed)) ?? '';
  }
  const moves: Move[] = text === '' ? [press(prompt, 'x')] : [{text}];
  return decided(moves, {ctx, thoughts, usage});
}

async function vote(
  request: ActRequest,
  prompt: ActPrompt,
  ctx: PlayerContext,
  opts: SpyLlmOptions,
): Promise<Decision> {
  const view = spyView(request);
  if (view.myVoteConfirmed) return {};
  // A pick made and not confirmed (its ✅ refused, or not sent): confirm it.
  if (view.myVote !== null && has(prompt, 'ok')) return {moves: [press(prompt, 'ok')]};
  const choices = [...seatOptions(prompt), ...(has(prompt, '0') ? [0] : [])];
  if (choices.length === 0) return spyBaseline.act(request, ctx);
  const lang = request.game.lang;
  const t = (a: string, b: string): string => (lang === 'zh' ? a : b);
  const listed =
    t('可以投：', 'You may vote for: ') +
    seatOptions(prompt)
      .map((seat) => prompt.options.find((o) => o.arg === String(seat))?.label ?? String(seat))
      .join(t('、', ', ')) +
    (has(prompt, '0') ? t('；0 = 棄票', '; 0 = abstain') : '');
  const asked = await ask(
    request,
    ctx,
    opts,
    'vote',
    {
      ...(view.amBlank ? {} : {side: SIDE_FIELD}),
      vote: {type: 'integer', enum: choices},
      say: {type: 'string', maxLength: LINE_LIMITS[lang].say},
    },
    [listed],
  );
  const pick = asked.answer.vote;
  if (typeof pick !== 'number' || !choices.includes(pick)) {
    throw new LlmAnswerError('the model’s vote is not one offered');
  }
  const moves: Move[] = has(prompt, 'ok')
    ? [press(prompt, pick), press(prompt, 'ok')]
    : [press(prompt, pick)];
  // Words only where the game lets the seat talk now, and never a word it holds or guessed.
  const said = clip(asked.answer.say, LINE_LIMITS[lang].say);
  const guessed = judgedOf(ctx.memory.data).civilians ?? '';
  const say =
    request.talk && said !== '' && !saysAWord(said, view.myWord, guessed) ? said : undefined;
  return decided(moves, {ctx, thoughts: [asked.thinking], usage: asked.usage, say});
}

async function guess(
  request: ActRequest,
  prompt: ActPrompt,
  ctx: PlayerContext,
  opts: SpyLlmOptions,
): Promise<Decision> {
  const asked = await ask(request, ctx, opts, 'guess', {
    guess: {type: 'string', maxLength: LIMITS.guess},
  });
  const word = clip(asked.answer.guess, LIMITS.guess);
  const moves: Move[] = word !== '' ? [{text: word}] : has(prompt, '0') ? [press(prompt, '0')] : [];
  return decided(moves, {ctx, thoughts: [asked.thinking], usage: asked.usage});
}

/** The decision: its moves and words, its thinking as `note` in dev only (Q73), what it cost. */
function decided(
  moves: Move[],
  r: {ctx: PlayerContext; thoughts: string[]; usage: Usage | undefined; say?: string | undefined},
): Decision {
  const note = r.thoughts.filter((x) => x !== '').join('\n');
  return {
    moves,
    ...(r.say === undefined ? {} : {say: r.say}),
    ...(r.ctx.appEnv === 'dev' && note !== '' ? {note: note.slice(0, 2000)} : {}),
    ...(r.usage ? {usage: r.usage} : {}),
  };
}

/**
 * Whether a line says the seat's word or the civilians' word it guessed. Either marks the seat: nobody may say the word
 * they hold, so whoever says one holds another.
 */
function saysAWord(text: string, myWord: string | null, guessed: string): boolean {
  return (
    (myWord !== null && mentions(text, myWord)) ||
    ([...guessed].length >= GUESS_CHECKED && mentions(text, guessed))
  );
}

const judgedOf = (data: Readonly<Record<string, unknown>>): Judged =>
  (data[JUDGED] ?? {}) as Judged;

/** A field's text, trimmed and cut to `max`; '' for anything else. */
function clip(value: unknown, max: number): string {
  return typeof value === 'string' ? value.trim().slice(0, max).trim() : '';
}

/** What the model reads for a task: the system prompt, then the fact sheet, a refusal, the task and its extras. */
export function spyMessages(
  request: ActRequest,
  ctx: Pick<PlayerContext, 'memory'>,
  task: Task,
  extra: readonly string[] = [],
): ChatMessage[] {
  const lang = request.game.lang;
  const refused = request.news.findLast((n) => n.kind === 'refused');
  const last = lastThought(ctx.memory.data, lang);
  const user = [
    factSheet(request, ctx.memory.news),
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

const SIDE_WORDS: Readonly<Record<Side, Readonly<Record<'zh' | 'en', string>>>> = {
  civilian: {zh: '多半是平民', en: 'probably a civilian'},
  spy: {zh: '多半是臥底', en: 'probably a spy'},
  unsure: {zh: '還看不出來', en: 'not sure yet'},
};

/** What it thought on its last turn, and the side and word it judged then: '' before its first. */
function lastThought(data: Readonly<Record<string, unknown>>, lang: 'zh' | 'en'): string {
  const zh = lang === 'zh';
  const kept = data[THOUGHT];
  const thought = typeof kept === 'string' ? kept : '';
  const judged = judgedOf(data);
  const parts = [
    ...(judged.side ? [SIDE_WORDS[judged.side][lang]] : []),
    ...(judged.civilians
      ? [zh ? `平民的詞：「${judged.civilians}」` : `the civilians' word: "${judged.civilians}"`]
      : []),
  ];
  if (thought === '' && parts.length === 0) return '';
  const judgement =
    parts.length === 0
      ? ''
      : (zh ? '你的判斷：' : 'Your judgement: ') + parts.join(zh ? '；' : '; ');
  return [zh ? '【你上次的想法】' : '[What you thought last time]', thought, judgement]
    .filter((line) => line !== '')
    .join('\n');
}

/** The answer's schema: the thinking first, then the task's fields, all required (the local model skips the rest). */
export function spySchema(fields: Readonly<Record<string, Field>>): Record<string, unknown> {
  return {
    type: 'object',
    properties: {thinking: {type: 'string', maxLength: LIMITS.thinking}, ...fields},
    required: ['thinking', ...Object.keys(fields)],
    additionalProperties: false,
  };
}

async function ask(
  request: ActRequest,
  ctx: PlayerContext,
  opts: SpyLlmOptions,
  task: Task,
  fields: Readonly<Record<string, Field>>,
  extra: readonly string[] = [],
): Promise<Asked> {
  if (!ctx.llm) throw new Error('this player needs an LLM');
  const completion = await ctx.llm.complete(
    {
      messages: spyMessages(request, ctx, task, extra),
      response_format: {
        type: 'json_schema',
        json_schema: {name: task, strict: true, schema: spySchema(fields)},
      },
      // A description wants some variety; a vote and a guess, the likeliest answer.
      temperature: task === 'describe' ? 0.8 : 0.3,
      max_tokens: opts.think ? 3000 : 800,
      ...(opts.think === undefined ? {} : {think: opts.think}),
    },
    {signal: ctx.signal},
  );
  const content = completion.choices[0]?.message.content;
  if (!content?.trim()) throw new LlmAnswerError('the model answered nothing');
  let answer: unknown;
  try {
    answer = JSON.parse(content);
  } catch {
    throw new LlmAnswerError('the model’s answer is not JSON');
  }
  if (typeof answer !== 'object' || answer === null || Array.isArray(answer)) {
    throw new LlmAnswerError('the model’s answer is not an object');
  }
  const record = answer as Record<string, unknown>;
  const thinking = typeof record.thinking === 'string' ? record.thinking.trim() : '';
  // Kept for the seat's next turn: its own, in memory only, gone with the game (04 §8).
  if (thinking !== '') ctx.memory.data[THOUGHT] = thinking;
  const judged: Judged = {...judgedOf(ctx.memory.data)};
  if (SIDES.includes(record.side as Side)) judged.side = record.side as Side;
  const civilians = clip(record.civilians, LIMITS.civilians);
  if (civilians !== '') judged.civilians = civilians;
  ctx.memory.data[JUDGED] = judged;
  const usage = usageOf(completion);
  return {answer: record, thinking, ...(usage ? {usage} : {})};
}

/**
 * The profile: offered with an LLM, in every environment: in prod since its arena numbers cleared 20261103 Q86's
 * bar and its live check on staging passed (Q82; N8, 2026-12-23).
 * Version 2: N8's second round (its side and the civilians' word before a description, a shorter thinking and fact
 * sheet).
 */
export const SPY_STEADY_PROFILE: Profile = {
  id: 'spy.steady',
  game: 'spy',
  version: 2,
  names: [
    '小晴',
    '阿哲',
    '小雅',
    '阿翔',
    '小琪',
    '阿彬',
    '小婷',
    '阿宏',
    '小萱',
    '阿誠',
    '小真',
    '阿威',
  ],
  about: {zh: 'LLM 玩家：看描述找臥底', en: 'LLM player: reads the descriptions, hunts the spy'},
  method: 'llm',
  environments: ['dev', 'staging', 'prod'],
};

export function spySteady(opts: SpyLlmOptions = {}): CatalogEntry {
  return {profile: SPY_STEADY_PROFILE, player: spyLlmPlayer(opts), needsLlm: true};
}
