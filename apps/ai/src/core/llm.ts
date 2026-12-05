import {answerSchema, waits, type ActRequest, type Move, type News} from '@boardless/ai-protocol';
import {usageOf, type ChatMessage} from '@boardless/llm';
import type {AiPlayer, Decision, PlayerContext} from './player.js';

/**
 * An AI player that asks the LLM (0.2.0's 03 §5, 04 §11): the seat's screens as a person reads them — the board, the
 * sections, its 👁, the prompt and its buttons — after the game's rules and what the seat was told so far (its
 * memory), and an answer held to the request's own options (`answerSchema`: structured outputs). It decides nothing
 * the bot doesn't check again. N7's is generic, for the arena's smoke and N8's start; N8's players bring their prompt
 * files.
 */
export interface LlmPlayerOptions {
  /** Who the model plays, before the game's rules. */
  persona: {zh: string; en: string};
  /** Whether the answer may be typed text now (誰是臥底's description online, the 白板's guess). */
  text?: (request: ActRequest) => boolean;
  /** Let the model think first (Q83): only with an answer schema, which this always sends. */
  think?: boolean;
  /** The past news in the prompt, newest last. Default 40. */
  history?: number;
  temperature?: number;
  /** Default 400, or 2,000 when it thinks. */
  maxTokens?: number;
}

/** The model's answer could not be read as one. */
export class LlmAnswerError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'LlmAnswerError';
  }
}

export function llmPlayer(opts: LlmPlayerOptions): AiPlayer {
  return {
    async act(request, ctx) {
      // News alone: nothing to decide. N8's players may answer with words.
      if (!waits(request)) return {};
      if (!ctx.llm) throw new Error('this player needs an LLM');
      const schema = answerSchema(request, {
        text: opts.text?.(request) ?? false,
        note: ctx.appEnv === 'dev',
      });
      const completion = await ctx.llm.complete(
        {
          messages: llmMessages(request, ctx, opts),
          response_format: {
            type: 'json_schema',
            json_schema: {name: 'answer', strict: true, schema},
          },
          max_tokens: opts.maxTokens ?? (opts.think ? 2000 : 400),
          ...(opts.think === undefined ? {} : {think: opts.think}),
          ...(opts.temperature === undefined ? {} : {temperature: opts.temperature}),
        },
        {signal: ctx.signal},
      );
      const usage = usageOf(completion);
      return {...readAnswer(completion.choices[0]?.message.content), ...(usage ? {usage} : {})};
    },
  };
}

/** The model's JSON as a decision; the service checks it against the contract. */
export function readAnswer(content: string | null | undefined): Decision {
  if (!content?.trim()) throw new LlmAnswerError('the model answered nothing');
  let data: unknown;
  try {
    data = JSON.parse(content);
  } catch {
    throw new LlmAnswerError('the model’s answer is not JSON');
  }
  if (typeof data !== 'object' || data === null || Array.isArray(data)) {
    throw new LlmAnswerError('the model’s answer is not an object');
  }
  const {moves, say, note} = data as Record<string, unknown>;
  return {
    moves: Array.isArray(moves) ? (moves as Move[]) : [],
    ...(typeof say === 'string' && say.trim() !== '' ? {say} : {}),
    ...(typeof note === 'string' ? {note} : {}),
  };
}

/** What the model reads: who it is and the rules, then what it was told, its screens and what it may do now. */
export function llmMessages(
  request: ActRequest,
  ctx: Pick<PlayerContext, 'memory' | 'appEnv'>,
  opts: Pick<LlmPlayerOptions, 'persona' | 'text' | 'history'>,
): ChatMessage[] {
  const zh = request.game.lang === 'zh';
  const t = (a: string, b: string) => (zh ? a : b);
  const me = request.seats.find((s) => s.seat === request.seat);
  const typed = opts.text?.(request) ?? false;
  const system = [
    zh ? opts.persona.zh : opts.persona.en,
    t(
      `你在一桌線上的桌遊裡，坐 ${request.seat} 號（${me?.name ?? ''}）。你看到的，就是這個座位的真人玩家看到的畫面。`,
      `You play an online board game in seat #${request.seat} (${me?.name ?? ''}). You see exactly what a person in that seat sees.`,
    ),
    t('遊戲規則：', 'The rules:'),
    request.rules,
    t(
      '回答只用 JSON：moves 是你依序要按的按鈕，每個寫 prompt 和 option（只能用列出的選項）。',
      'Answer in JSON only: moves are the buttons you press, in order, each a prompt and an option (only the ones listed).',
    ),
    ...(typed
      ? [
          t(
            '現在也可以用 text 打字（不要說出你的詞）。',
            'You may also type, as text (never your word).',
          ),
        ]
      : []),
    ...(request.talk
      ? [
          t(
            'say 是你想對桌上說的一句話，可以不說。',
            'say is a line for the table, if you want one.',
          ),
        ]
      : []),
    ...(ctx.appEnv === 'dev'
      ? [t('note 先寫你的理由，一兩句。', 'note comes first: your reason, in a sentence or two.')]
      : []),
  ].join('\n\n');

  const name = (seat: number) => request.seats.find((s) => s.seat === seat)?.name ?? '';
  const line = (n: News): string => {
    switch (n.kind) {
      case 'announce':
        return n.text;
      case 'talk':
        return t(
          `${n.from} 號 ${name(n.from)}：${n.text}`,
          `#${n.from} ${name(n.from)}: ${n.text}`,
        );
      case 'refused':
        return t(`（你上一步沒有被接受：${n.text}）`, `(Your last move was refused: ${n.text})`);
    }
  };
  const past = ctx.memory.news.slice(-(opts.history ?? 40)).map(line);
  const {rendered} = request;
  const user = [
    ...(past.length > 0 ? [t('【之前發生的事】', '[What happened]'), past.join('\n')] : []),
    t('【畫面】', '[The board]'),
    rendered.board,
    ...rendered.sections,
    ...(rendered.record ? [t('【本局紀錄】', '[The game so far]'), rendered.record] : []),
    ...(rendered.peek ? [t('【👁 只有你看得到】', '[👁 Only you can see]'), rendered.peek] : []),
    t('【現在要你決定】', '[Your move]'),
    ...request.prompts.map(
      (p) =>
        `${p.text}\n` +
        p.options.map((o) => `- prompt "${p.key}", option "${o.arg}": ${o.label}`).join('\n'),
    ),
  ].join('\n\n');
  return [
    {role: 'system', content: system},
    {role: 'user', content: user},
  ];
}
