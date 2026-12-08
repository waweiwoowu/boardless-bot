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
 * Its thinking is asked for in every environment: an answer the model reasons before is a better one, and the local
 * model writes no reasoning of its own under a schema (N7's trial). It reaches the bot as `note` in dev only (Q73), is
 * never logged or stored, and is shown to the seat on its next turn from its memory (its own, gone with the game), so
 * what it worked out about its side carries over. News alone gets no answer: it talks only as it votes.
 */

const PROMPTS = loadPrompts('spy', ['system', 'describe', 'pk', 'retry', 'vote', 'guess']);

/** Where the seat's memory keeps its last thinking, shown to it on its next turn. */
const THOUGHT = 'spy.thought';

/** The longest each field may be, in characters (the schema holds the model to them). */
export const LIMITS = {thinking: 300, description: 40, say: 40, guess: 20} as const;

export interface SpyLlmOptions {
  /** Let the model think first too (Q83), with the answer's schema as always. Default off. */
  think?: boolean;
}

type Task = 'describe' | 'vote' | 'guess';

/**
 * One field of the answer's schema. A seat is an integer: asked for as a string enum (`"3"`), the fallback server
 * wrote whitespace after `"vote":` until it ran out of tokens, 4 votes in 46 (the model wants a bare number, and the
 * grammar allows it only whitespace).
 */
type Field = {type: 'string'; maxLength?: number} | {type: 'integer'; enum: number[]};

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
  const fits = (text: string): boolean =>
    text !== '' && (view.myWord === null || !mentions(text, view.myWord));
  const fields = {description: {type: 'string', maxLength: LIMITS.description}} as const;
  const extra = view.turns?.kind === 'pk' ? [PROMPTS.pk[lang]] : [];
  const first = await ask(request, ctx, opts, 'describe', fields, extra);
  let text = clip(first.answer.description, DESCRIBE_MAX);
  let usage = first.usage;
  const thoughts = [first.thinking];
  if (!fits(text)) {
    // Once more, told why; then a line that fits any word, never the seat's.
    const again = await ask(request, ctx, opts, 'describe', fields, [
      ...extra,
      PROMPTS.retry[lang],
    ]);
    usage = addUsage(usage, again.usage);
    thoughts.push(again.thinking);
    text = clip(again.answer.description, DESCRIBE_MAX);
    if (!fits(text)) text = NEUTRAL_LINES[lang].find(fits) ?? '';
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
      vote: {type: 'integer', enum: choices},
      say: {type: 'string', maxLength: LIMITS.say},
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
  // Words only where the game lets the seat talk now, and never its own word.
  const said = clip(asked.answer.say, LIMITS.say);
  const say =
    request.talk && said !== '' && (view.myWord === null || !mentions(said, view.myWord))
      ? said
      : undefined;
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
  const thought = ctx.memory.data[THOUGHT];
  const user = [
    factSheet(request, ctx.memory.news),
    ...(typeof thought === 'string' && thought !== ''
      ? [(lang === 'zh' ? '【你上次的想法】\n' : '[What you thought last time]\n') + thought]
      : []),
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
  const usage = usageOf(completion);
  return {answer: record, thinking, ...(usage ? {usage} : {})};
}

/** The profile: offered with an LLM, in dev and staging until its numbers and a live check take it to prod (Q82). */
export const SPY_STEADY_PROFILE: Profile = {
  id: 'spy.steady',
  game: 'spy',
  version: 1,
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
  environments: ['dev', 'staging'],
};

export function spySteady(opts: SpyLlmOptions = {}): CatalogEntry {
  return {profile: SPY_STEADY_PROFILE, player: spyLlmPlayer(opts), needsLlm: true};
}
