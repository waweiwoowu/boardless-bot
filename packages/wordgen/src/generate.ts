import type {JsonSchemaFormat, Llm, LlmCallOptions, LlmRequest} from '@boardless/llm';
import {toTaiwan} from './taiwan.js';
import {normalizeWord, pairKey, pairProblem, type Difficulty, type PairProblem} from './words.js';

/**
 * Word pairs from an LLM (07 §5.3, 6b): the request — a zh-TW prompt and a JSON schema the server's structured outputs
 * follow (vLLM and SGLang both do) — the answer read tolerantly (a server may ignore the schema, an answer may be cut
 * off), every pair screened by code — in Taiwan's words (`toTaiwan`), by 07 §5.3's rules (`pairProblem`), and new:
 * neither the pair nor, in its category, either of its words already in use — and then reviewed by the model, asked
 * as a judge of 07 §5.1. The model never decides anything a game does (01 §4.9: "a game fact is never the model's to
 * write"); its raw text is never shown to a player.
 */

/** Stored with each pair the LLM wrote (`word_pairs.prompt_version`): bump it when the prompt changes. */
export const PROMPT_VERSION = 4;

/** What each category asks the model for: its name, with a hint of what belongs in it. */
export const CATEGORY_PROMPTS: Readonly<Record<string, string>> = {
  food: '食物（料理、小吃、主食）',
  drink: '飲料',
  produce: '蔬菜和水果',
  snack: '零食和甜點',
  animal: '動物',
  home: '居家用品',
  place: '地點和場所',
  transport: '交通工具和交通',
  job: '職業',
  sport: '運動和休閒活動',
  body: '身體部位',
  school: '學校和辦公用品',
  nature: '自然和天氣',
  tech: '3C 和科技產品',
  festival: '節日和傳統文化',
  clothing: '穿搭（衣服、鞋子、配件）',
};

const DIFFICULTY_PROMPTS: Readonly<Record<Difficulty, string>> = {
  easy: '簡單——兩個詞差得比較多，很好描述，第一次玩的人也玩得起來',
  medium: '普通——兩個詞很像，但說得出明確的差別',
  hard: '困難——兩個詞非常相似，只差一點點，要很仔細才分得出來',
};

/**
 * The writer's instructions. A category asks for everyday words Taiwanese players know; **a theme asks for the theme's
 * own words** — its terms, its people and places, what fans of it know — since a theme like 量子力學 has no everyday
 * words (the owner's live check of 2026-10-17: under the everyday rule the review dropped all twelve of its pairs).
 */
function systemPrompt(theme: boolean): string {
  return [
    theme
      ? '你是派對遊戲《誰是臥底》的出題助手。請照使用者給的主題出「相似但不同」的詞語對：兩個詞都是這個主題裡的東西（主題的專有名詞、人物、地方、作品裡的東西都可以），屬於同一類，熟悉這個主題的人看得懂，有很多共同點，但描述得出差別。'
      : '你是派對遊戲《誰是臥底》的出題助手。請出「相似但不同」的詞語對：兩個詞屬於同一類、日常常見、台灣玩家都熟悉，有很多共同點，但描述得出差別。',
    '',
    '規則：',
    '1. 用台灣的繁體中文和台灣的說法（例如：捷運、機車、計程車、便利商店、鳳梨、番茄、馬鈴薯；不要寫地鐵、摩托車、出租車、便利店、菠蘿、西紅柿、土豆）。',
    '2. 每個詞 2 到 6 個中文字，不要只有一個字（寫「老虎」「小豬」，不要只寫「虎」「豬」），不要英文、數字、注音或符號。',
    theme
      ? '3. 同一組的兩個詞要是主題裡的同一種東西（兩個人物、兩個地方、兩個名詞），不要一個人物配一個地方；兩個詞都要是主題裡的詞，不要拿主題的詞配一個主題外的東西或日常的比喻（「量子躍遷」配「爬樓梯」不行）。難度簡單也一樣：差得多，但兩個都在主題裡。'
      : '3. 同一組的兩個詞要是同一種東西（兩種水果、兩種飲料、兩種職業），不要一種水果配一種蔬菜。',
    '4. 同一組的兩個詞不能一樣，也不能一個包含另一個（「牛奶」和「牛奶糖」不行），也不能只是同義詞或不同寫法（「番茄」和「西紅柿」不行）。',
    '5. 每個詞在答案裡只出現一次，也不要用「已經用過的詞」裡的任何一個詞。',
    theme
      ? '6. 不要政治、宗教、色情、暴力或歧視的詞，也不要「白板」「臥底」「平民」。'
      : '6. 不要政治、宗教、色情、暴力、歧視、疾病或真實人物的詞，也不要「白板」「臥底」「平民」。',
    '7. 只輸出 JSON：{"pairs": [{"a": "詞一", "b": "詞二"}]}',
  ].join('\n');
}

/** The answer's shape, for the server's structured outputs. */
export const PAIRS_FORMAT: JsonSchemaFormat = {
  type: 'json_schema',
  json_schema: {
    name: 'word_pairs',
    strict: true,
    schema: {
      type: 'object',
      properties: {
        pairs: {
          type: 'array',
          items: {
            type: 'object',
            properties: {a: {type: 'string'}, b: {type: 'string'}},
            required: ['a', 'b'],
            additionalProperties: false,
          },
        },
      },
      required: ['pairs'],
      additionalProperties: false,
    },
  },
};

/** What to ask for: a category's pairs (the pool) or a table's theme's (a custom theme), at one difficulty. */
export interface PairAsk {
  /** A category id of the list (`drink`). */
  category?: string;
  /** A table's own theme ("京都旅行"), in place of a category. */
  theme?: string;
  difficulty: Difficulty;
  /** How many pairs to ask for. */
  count: number;
  /** A few pairs already there at this difficulty: shown as what is wanted (and not to be repeated). */
  examples: ReadonlyArray<{a: string; b: string}>;
  /** The words already used (the category's, the theme's): the model is told to use none of them. */
  used: readonly string[];
}

/** The most example pairs one request shows. */
export const EXAMPLES_MAX = 6;
/** The most used words one request lists (the prompt stays short; the screening catches the rest). */
export const USED_MAX = 150;

/** The request for one batch (07 §5.3: one difficulty, the words not to use, temperature ~0.9). */
export function pairsRequest(ask: PairAsk): LlmRequest {
  const topic =
    ask.theme !== undefined
      ? `主題：「${ask.theme}」（每個詞都要是這個主題裡的東西；同一組的兩個詞要是同一種東西）`
      : `類別：${CATEGORY_PROMPTS[ask.category ?? ''] ?? ask.category ?? '不限'}`;
  const examples = ask.examples.slice(0, EXAMPLES_MAX).map((p) => `${p.a}／${p.b}`);
  const used = ask.used.slice(0, USED_MAX);
  const user = [
    topic,
    `難度：${DIFFICULTY_PROMPTS[ask.difficulty]}。`,
    ...(examples.length ? [`例子（已經有了，不要重複）：${examples.join('、')}`] : []),
    `已經用過的詞（不要再用）：${used.length ? used.join('、') : '無'}`,
    `請出 ${ask.count} 組。`,
  ].join('\n');
  return {
    messages: [
      {role: 'system', content: systemPrompt(ask.theme !== undefined)},
      {role: 'user', content: user},
    ],
    temperature: 0.9,
    max_tokens: 200 + ask.count * 40,
    response_format: PAIRS_FORMAT,
  };
}

/** A pair as the answer held it, before any check. */
export interface RawPair {
  a: unknown;
  b: unknown;
}

/**
 * The pairs in a model's answer, or undefined when it holds none: the JSON itself (`{"pairs": [...]}`, or a bare list;
 * a pair as `{"a", "b"}` or `["牛奶", "豆漿"]`), else the JSON inside a code fence or other text, else — an answer cut
 * off mid-list — every complete `{"a": …, "b": …}` in it. A Qwen3 `<think>` block a server left in is skipped.
 */
export function parsePairs(text: string): RawPair[] | undefined {
  const body = text.replace(/<think>[\s\S]*?<\/think>/g, '').trim();
  const tries = [body];
  const start = body.search(/[[{]/);
  const end = Math.max(body.lastIndexOf('}'), body.lastIndexOf(']'));
  if (start !== -1 && end > start) tries.push(body.slice(start, end + 1));
  for (const t of tries) {
    const pairs = pairsIn(tryJson(t));
    if (pairs) return pairs;
  }
  const salvaged = [
    ...body.matchAll(
      /\{\s*"a"\s*:\s*"((?:[^"\\]|\\.)*)"\s*,\s*"b"\s*:\s*"((?:[^"\\]|\\.)*)"\s*\}/g,
    ),
  ].map((m) => ({a: jsonUnescape(m[1]!), b: jsonUnescape(m[2]!)}));
  return salvaged.length > 0 ? salvaged : undefined;
}

function tryJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

/** A JSON string's body, unescaped (`\"`, `\\`, `\u…`); as is if it isn't one. */
function jsonUnescape(body: string): string {
  const parsed = tryJson(`"${body}"`);
  return typeof parsed === 'string' ? parsed : body;
}

function pairsIn(value: unknown): RawPair[] | undefined {
  const list = Array.isArray(value)
    ? value
    : value !== null &&
        typeof value === 'object' &&
        Array.isArray((value as {pairs?: unknown}).pairs)
      ? ((value as {pairs: unknown[]}).pairs as unknown[])
      : undefined;
  if (!list) return undefined;
  const pairs = list.flatMap((item): RawPair[] => {
    if (Array.isArray(item) && item.length === 2) return [{a: item[0], b: item[1]}];
    if (item !== null && typeof item === 'object' && 'a' in item && 'b' in item) {
      const {a, b} = item as RawPair;
      return [{a, b}];
    }
    return [];
  });
  return pairs.length > 0 ? pairs : undefined;
}

/** Why a pair the model wrote wasn't kept. */
export type ScreenReason =
  /** Not two strings. */
  | 'malformed'
  /** 07 §5.3's rules (`pairProblem`), Taiwan's words applied first. */
  | PairProblem
  /** The pair is already stored (by `pairKey`, whichever word comes first). */
  | 'known'
  /** The same pair twice in one answer. */
  | 'repeat'
  /**
   * A word already in another pair of the same category (or theme) — stored, or earlier in this answer — so a narrow
   * setting never deals one word twice. (07 §5.3 rejects stored pairs only; the static list keeps every word to one
   * pair across the whole list, which the first dry run against the owner's server showed a model can't meet: nine
   * of ten pairs it wrote reused the list's common fruits.)
   */
  | 'word_used';

/** What the bot already has, as a batch is screened against it. */
export interface Known {
  /** Every stored pair's `pairKey`, of every category and theme. */
  keys: ReadonlySet<string>;
  /** The words in use in the batch's category (or theme), normalized (`normalizeWord`). */
  words: ReadonlySet<string>;
}

/** The pairs kept (in Taiwan's words, with their keys) and how many were dropped, by reason. */
export interface Screened {
  pairs: Array<{a: string; b: string; key: string}>;
  rejected: Partial<Record<ScreenReason, number>>;
}

/** Screen a batch: every pair in Taiwan's words, by the list's rules, and new — the pair and both its words. */
export function screenPairs(raw: readonly RawPair[], known: Known): Screened {
  const out: Screened = {pairs: [], rejected: {}};
  const reject = (why: ScreenReason) => (out.rejected[why] = (out.rejected[why] ?? 0) + 1);
  const keys = new Set<string>();
  const words = new Set<string>();
  for (const {a: rawA, b: rawB} of raw) {
    if (typeof rawA !== 'string' || typeof rawB !== 'string') {
      reject('malformed');
      continue;
    }
    const a = toTaiwan(rawA);
    const b = toTaiwan(rawB);
    const problem = pairProblem(a, b);
    if (problem) {
      reject(problem);
      continue;
    }
    const key = pairKey(a, b);
    if (known.keys.has(key)) {
      reject('known');
      continue;
    }
    if (keys.has(key)) {
      reject('repeat');
      continue;
    }
    const [x, y] = [normalizeWord(a), normalizeWord(b)];
    if ([x, y].some((w) => known.words.has(w) || words.has(w))) {
      reject('word_used');
      continue;
    }
    keys.add(key);
    words.add(x);
    words.add(y);
    out.pairs.push({a, b, key});
  }
  return out;
}

/** An answer the bot can't read: no pairs in it (empty, cut off before the first, not JSON), or a review without verdicts. */
export class AnswerError extends Error {
  override readonly name = 'AnswerError';
}

const DIFFICULTY_NAMES: Readonly<Record<Difficulty, string>> = {
  easy: '簡單',
  medium: '普通',
  hard: '困難',
};

/**
 * The judge's instructions: for a category, everyday words Taiwan uses; **for a theme, the theme's own words** — a
 * theme's terms are no everyday words, and the everyday rule dropped every pair of 量子力學 (2026-10-17).
 */
function reviewSystem(theme: boolean): string {
  return [
    '你是派對遊戲《誰是臥底》的審題員。請判斷每一組詞能不能當好題目。',
    '好題目要全部做到：',
    theme
      ? '1. 兩個詞都是這個主題裡的東西，而且是同一種東西（兩個人物、兩個地方、兩個名詞）；只要有一個是主題外的東西或日常的比喻（「量子躍遷」配「爬樓梯」），就不是好題目。'
      : '1. 兩個詞是同一種東西（兩種水果、兩種飲料、兩種職業），都屬於題目的類別。',
    theme
      ? '2. 兩個詞都是真的詞，熟悉這個主題的人看得懂（主題的專有名詞可以）：不是自己造的詞，不是中國大陸的說法。'
      : '2. 兩個詞都是台灣人日常常用、一看就懂的詞：不是品牌或商品名稱，不是中國大陸的說法，不是自己造的詞。',
    '3. 兩個詞有很多共同點，但說得出差別；不是同義詞，也不是幾乎一樣的東西。',
    '只輸出 JSON：{"good": [好題目的編號]}',
  ].join('\n');
}

/** The review's answer: the numbers of the pairs it judged good. */
export const REVIEW_FORMAT: JsonSchemaFormat = {
  type: 'json_schema',
  json_schema: {
    name: 'pair_review',
    strict: true,
    schema: {
      type: 'object',
      properties: {good: {type: 'array', items: {type: 'integer'}}},
      required: ['good'],
      additionalProperties: false,
    },
  },
};

/**
 * The review of a screened batch (6b): the model, asked again as a judge of 07 §5.1 — the same kind of thing, words
 * Taiwan uses every day (no brand, no mainland word, nothing made up), much in common but a difference to describe.
 * The owner's server took under a second for it on the first dry run (2026-10-17) and caught what the screening
 * can't — 藍牙啤酒／台啤, 果粒橙／美汁源, 馬鈴薯／紅豆 — at the price of a few good pairs: the pool asks again.
 */
export function reviewRequest(
  ask: PairAsk,
  pairs: ReadonlyArray<{a: string; b: string}>,
): LlmRequest {
  const topic =
    ask.theme !== undefined
      ? `主題：「${ask.theme}」`
      : `類別：${CATEGORY_PROMPTS[ask.category ?? ''] ?? ask.category ?? '不限'}`;
  const user = [
    `${topic}；難度：${DIFFICULTY_NAMES[ask.difficulty]}`,
    ...pairs.map((p, i) => `${i + 1}. ${p.a}／${p.b}`),
  ].join('\n');
  return {
    messages: [
      {role: 'system', content: reviewSystem(ask.theme !== undefined)},
      {role: 'user', content: user},
    ],
    temperature: 0.2,
    max_tokens: 100 + pairs.length * 8,
    response_format: REVIEW_FORMAT,
  };
}

/** The numbers (1…`count`) a review judged good, or undefined when its answer isn't one. */
export function parseReview(text: string, count: number): Set<number> | undefined {
  const body = text.replace(/<think>[\s\S]*?<\/think>/g, '').trim();
  const start = body.indexOf('{');
  const end = body.lastIndexOf('}');
  const value = tryJson(start !== -1 && end > start ? body.slice(start, end + 1) : body);
  const good = (value as {good?: unknown} | undefined)?.good;
  if (!Array.isArray(good)) return undefined;
  return new Set(
    good.filter(
      (n): n is number => Number.isInteger(n) && (n as number) >= 1 && (n as number) <= count,
    ),
  );
}

/** A batch, screened and reviewed: what was kept, what was dropped, and how the model answered. */
export interface Generated {
  pairs: Array<{a: string; b: string; key: string}>;
  /** Dropped by the screening (its reasons), or by the review (`review`). */
  rejected: Partial<Record<ScreenReason | 'review', number>>;
  /** The model the server says answered. */
  model: string | undefined;
  /** How many pairs the answer held. */
  offered: number;
  /** The answer was cut off (`finish_reason: length`): what came before the cut was still read. */
  truncated: boolean;
}

/**
 * Ask for one batch, screen it, and have the model review what the screening kept. Throws what the LLM throws (a
 * server down, a timeout, a cancel) and an {@link AnswerError} for an answer it can't read; a batch whose every pair
 * was dropped is not an error.
 */
export async function generatePairs(
  llm: Llm,
  ask: PairAsk,
  known: Known,
  opts?: LlmCallOptions,
): Promise<Generated> {
  const completion = await llm.complete(pairsRequest(ask), opts);
  const choice = completion.choices[0];
  const text = choice?.message.content ?? '';
  const raw = parsePairs(text);
  if (!raw) {
    throw new AnswerError(text.trim() === '' ? 'an empty answer' : 'no pairs in the answer');
  }
  const screened = screenPairs(raw, known);
  const out: Generated = {
    ...screened,
    model: completion.model,
    offered: raw.length,
    truncated: choice?.finish_reason === 'length',
  };
  if (screened.pairs.length === 0) return out;
  const review = await llm.complete(reviewRequest(ask, screened.pairs), opts);
  const good = parseReview(review.choices[0]?.message.content ?? '', screened.pairs.length);
  if (!good) throw new AnswerError('a review without verdicts');
  const kept = screened.pairs.filter((_, i) => good.has(i + 1));
  if (kept.length < screened.pairs.length) {
    out.rejected = {...out.rejected, review: screened.pairs.length - kept.length};
  }
  out.pairs = kept;
  return out;
}
