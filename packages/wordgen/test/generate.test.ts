import {describe, expect, it} from 'vitest';
import type {Llm, LlmCompletion, LlmRequest} from '@boardless/llm';
import {
  AnswerError,
  CATEGORY_IDS,
  CATEGORY_PROMPTS,
  EXAMPLES_MAX,
  generatePairs,
  pairKey,
  pairsRequest,
  parsePairs,
  parseReview,
  reviewRequest,
  screenPairs,
  toTaiwan,
  USED_MAX,
  type Known,
} from '../src/index.js';

const none: Known = {keys: new Set(), words: new Set()};

describe('the request (07 §5.3)', () => {
  it('asks for one category and difficulty, in zh-TW, with a JSON schema', () => {
    const request = pairsRequest({
      category: 'drink',
      difficulty: 'easy',
      count: 12,
      examples: [{a: '牛奶', b: '豆漿'}],
      used: ['牛奶', '豆漿', '拿鐵', '卡布奇諾'],
    });
    const [system, user] = request.messages;
    expect(system?.role).toBe('system');
    expect(system?.content).toContain('相似但不同');
    expect(system?.content).toContain('台灣的說法');
    expect(system?.content).toContain('同一種東西');
    expect(system?.content).toContain('2 到 6 個中文字');
    expect(system?.content).toContain('不要只有一個字');
    expect(system?.content).toContain('「白板」「臥底」「平民」');
    expect(user?.content).toBe(
      [
        '類別：飲料',
        '難度：簡單——兩個詞差得比較多，很好描述，第一次玩的人也玩得起來。',
        '例子（已經有了，不要重複）：牛奶／豆漿',
        '已經用過的詞（不要再用）：牛奶、豆漿、拿鐵、卡布奇諾',
        '請出 12 組。',
      ].join('\n'),
    );
    expect(request.response_format?.type).toBe('json_schema');
    expect(request.response_format?.json_schema.schema).toMatchObject({
      required: ['pairs'],
      properties: {pairs: {type: 'array'}},
    });
    expect(request.temperature).toBe(0.9);
    expect(request.max_tokens).toBe(200 + 12 * 40);
  });

  it('asks a table’s theme in its place, says when nothing is used yet, and keeps its lists short', () => {
    const examples = Array.from({length: 20}, (_, i) => ({a: `詞${i}甲`, b: `詞${i}乙`}));
    const used = Array.from({length: 200}, (_, i) => `用過${i}`);
    const user = pairsRequest({theme: '京都旅行', difficulty: 'medium', count: 10, examples, used})
      .messages[1]!.content;
    expect(user).toContain('主題：「京都旅行」');
    expect(user).toContain('難度：普通');
    expect(user.split('／')).toHaveLength(EXAMPLES_MAX + 1);
    expect(user.match(/用過\d+/g)).toHaveLength(USED_MAX);
    const fresh = pairsRequest({
      category: 'tech',
      difficulty: 'hard',
      count: 6,
      examples: [],
      used: [],
    }).messages[1]!.content;
    expect(fresh).toContain('已經用過的詞（不要再用）：無');
    expect(fresh).not.toContain('例子');
  });

  it('has a prompt for every category of the list', () => {
    expect(Object.keys(CATEGORY_PROMPTS).sort()).toEqual([...CATEGORY_IDS].sort());
  });
});

describe('the review (the model as a judge of 07 §5.1)', () => {
  it('numbers the screened pairs under their category or theme, with its own schema', () => {
    const request = reviewRequest(
      {category: 'drink', difficulty: 'medium', count: 2, examples: [], used: []},
      [
        {a: '冰咖啡', b: '冰紅茶'},
        {a: '果粒橙', b: '美汁源'},
      ],
    );
    expect(request.messages[0]?.content).toContain('審題員');
    expect(request.messages[0]?.content).toContain('不是品牌或商品名稱');
    expect(request.messages[1]?.content).toBe(
      '類別：飲料；難度：普通\n1. 冰咖啡／冰紅茶\n2. 果粒橙／美汁源',
    );
    expect(request.response_format?.json_schema.name).toBe('pair_review');
    expect(request.temperature).toBe(0.2);
    expect(
      reviewRequest({theme: '京都', difficulty: 'easy', count: 1, examples: [], used: []}, [
        {a: '金閣寺', b: '銀閣寺'},
      ]).messages[1]?.content,
    ).toContain('主題：「京都」；難度：簡單');
  });

  it('asks a theme for its own words — the writer and the judge alike — not everyday ones (量子力學, 2026-10-17)', () => {
    const ask = {theme: '量子力學', difficulty: 'easy' as const, count: 12, examples: [], used: []};
    const writer = pairsRequest(ask).messages[0]!.content;
    expect(writer).toContain('兩個詞都是這個主題裡的東西');
    expect(writer).not.toContain('日常常見');
    const judge = reviewRequest(ask, [{a: '光子', b: '電子'}]).messages[0]!.content;
    expect(judge).toContain('熟悉這個主題的人看得懂');
    expect(judge).not.toContain('日常常用');
    // Both words in the theme — never a term with an everyday analogy (the owner's check: 不確定原理／精確測量身高).
    expect(writer).toContain('不要拿主題的詞配一個主題外的東西或日常的比喻');
    expect(judge).toContain('只要有一個是主題外的東西或日常的比喻');
    // A category's still ask for everyday words.
    const category = {
      category: 'drink',
      difficulty: 'easy' as const,
      count: 8,
      examples: [],
      used: [],
    };
    expect(pairsRequest(category).messages[0]!.content).toContain('日常常見');
    expect(reviewRequest(category, [{a: '紅茶', b: '綠茶'}]).messages[0]!.content).toContain(
      '日常常用',
    );
  });

  it('reads the good numbers, ignores what isn’t one, and is nothing without verdicts', () => {
    expect(parseReview('{"good": [1, 3]}', 3)).toEqual(new Set([1, 3]));
    expect(parseReview('結果：{"good": [2, 9, 0, "1", 2.5]}', 3)).toEqual(new Set([2]));
    expect(parseReview('{"good": []}', 3)).toEqual(new Set());
    expect(parseReview('都不錯', 3)).toBeUndefined();
    expect(parseReview('{"bad": [1]}', 3)).toBeUndefined();
  });
});

describe('reading the answer', () => {
  it('reads the JSON, a bare list, and pairs written as lists', () => {
    expect(parsePairs('{"pairs": [{"a": "牛奶", "b": "豆漿"}]}')).toEqual([{a: '牛奶', b: '豆漿'}]);
    expect(parsePairs('[{"a": "牛奶", "b": "豆漿"}, ["紅茶", "綠茶"]]')).toEqual([
      {a: '牛奶', b: '豆漿'},
      {a: '紅茶', b: '綠茶'},
    ]);
  });

  it('finds the JSON in a code fence or other text, after a <think> block', () => {
    const fenced =
      '好的，以下是題目：\n```json\n{"pairs": [{"a": "包子", "b": "饅頭"}]}\n```\n祝遊戲愉快！';
    expect(parsePairs(fenced)).toEqual([{a: '包子', b: '饅頭'}]);
    const thinking = '<think>先想想 {不是 JSON}</think>\n{"pairs": [{"a": "西瓜", "b": "哈密瓜"}]}';
    expect(parsePairs(thinking)).toEqual([{a: '西瓜', b: '哈密瓜'}]);
  });

  it('keeps every complete pair of an answer cut off mid-list', () => {
    const cut =
      '{"pairs": [{"a": "眉毛", "b": "睫毛"}, {"a": "溜冰", "b": "滑雪"}, {"a": "火鍋", "b": "麻';
    expect(parsePairs(cut)).toEqual([
      {a: '眉毛', b: '睫毛'},
      {a: '溜冰', b: '滑雪'},
    ]);
    expect(parsePairs('{"pairs": [{"a": "引\\"號", "b": "測試"}')).toEqual([
      {a: '引"號', b: '測試'},
    ]);
  });

  it('is nothing for an answer without pairs', () => {
    for (const text of [
      '',
      '   ',
      '抱歉，我不能回答。',
      '{"pairs": []}',
      '{"words": ["牛奶"]}',
      '[1, 2, 3]',
    ]) {
      expect(parsePairs(text)).toBeUndefined();
    }
  });
});

describe('Taiwan’s words (OpenCC s2tw, character for character, and the map)', () => {
  it('converts Simplified characters and phrases', () => {
    expect(toTaiwan('豆浆')).toBe('豆漿');
    expect(toTaiwan('软件')).toBe('軟體');
    expect(toTaiwan('出租车')).toBe('計程車');
    expect(toTaiwan('方便面')).toBe('泡麵');
  });

  it('says what OpenCC leaves alone as Taiwan says it, and folds 臺 to 台', () => {
    expect(toTaiwan('地铁')).toBe('捷運');
    expect(toTaiwan('地鐵')).toBe('捷運');
    expect(toTaiwan('摩托车')).toBe('機車');
    expect(toTaiwan('菠萝')).toBe('鳳梨');
    expect(toTaiwan('西红柿')).toBe('番茄');
    expect(toTaiwan('阳台')).toBe('陽台');
    expect(toTaiwan('臺北')).toBe('台北');
  });

  it('keeps a word already in Traditional characters as written — no phrase table (博客來 stayed 博客來)', () => {
    expect(toTaiwan('博客來')).toBe('博客來');
    expect(toTaiwan('博客')).toBe('博客');
    expect(toTaiwan('博客来')).toBe('博客來'); // Simplified too: characters only, no phrase table
    expect(toTaiwan('宏观')).toBe('宏觀'); // not 巨集觀 (s2twp's IT phrases: 宏 as "macro")
    expect(toTaiwan('概率')).toBe('機率');
    // The mainland words the phrase table would have caught, written in Traditional: the map has them.
    expect(toTaiwan('軟件')).toBe('軟體');
    expect(toTaiwan('網絡')).toBe('網路');
    expect(toTaiwan('自行車')).toBe('腳踏車');
  });

  it('drops spaces, punctuation and symbols, and leaves Taiwan’s words as they are', () => {
    expect(toTaiwan(' 牛 奶！')).toBe('牛奶');
    expect(toTaiwan('「捷運」')).toBe('捷運');
    for (const w of ['悠遊卡', '便利商店', '珍珠奶茶', '鹹酥雞', '機車'])
      expect(toTaiwan(w)).toBe(w);
  });
});

describe('screening a batch', () => {
  it('keeps new pairs in Taiwan’s words, with their keys', () => {
    const {pairs, rejected} = screenPairs(
      [
        {a: '豆浆', b: '米浆'},
        {a: '地铁', b: '公交车'},
      ],
      none,
    );
    expect(pairs).toEqual([
      {a: '豆漿', b: '米漿', key: pairKey('豆漿', '米漿')},
      {a: '捷運', b: '公車', key: pairKey('捷運', '公車')},
    ]);
    expect(rejected).toEqual({});
  });

  it('drops what 07 §5.3 rules out — after Taiwan’s words, so 番茄／西紅柿 is the same word', () => {
    const {pairs, rejected} = screenPairs(
      [
        {a: '貓', b: '狗狗'},
        {a: 'KTV', b: '夜店'},
        {a: '白板', b: '黑板'},
        {a: '番茄', b: '西红柿'},
        {a: '牛奶', b: '牛奶糖'},
        {a: '毒品', b: '藥丸'},
        {a: 1, b: '豆漿'},
        {a: '書包', b: null},
      ],
      none,
    );
    expect(pairs).toEqual([]);
    expect(rejected).toEqual({
      length: 1,
      script: 1,
      blocked: 2,
      same: 1,
      contains: 1,
      malformed: 2,
    });
  });

  it('drops a pair already stored, the same pair twice, and a word already in use', () => {
    const known: Known = {keys: new Set([pairKey('牛奶', '豆漿')]), words: new Set(['紅茶'])};
    const {pairs, rejected} = screenPairs(
      [
        {a: '豆漿', b: '牛奶'}, // stored, the other way round
        {a: '紅茶', b: '奶茶'}, // 紅茶 is in another pair
        {a: '可樂', b: '汽水'},
        {a: '汽水', b: '可樂'}, // the same pair again
        {a: '可樂', b: '沙士'}, // 可樂 was just used
        {a: '咖啡', b: '可可'},
      ],
      known,
    );
    expect(pairs.map((p) => `${p.a}／${p.b}`)).toEqual(['可樂／汽水', '咖啡／可可']);
    expect(rejected).toEqual({known: 1, word_used: 2, repeat: 1});
  });
});

/**
 * An LLM that answers with `answers` in turn — the batch, then the review (`{"good": [...]}`; every pair by
 * default) — and records its requests.
 */
function fakeLlm(
  batch: string,
  review: string | ((count: number) => string) = (n) =>
    JSON.stringify({good: Array.from({length: n}, (_, i) => i + 1)}),
  extra: Partial<LlmCompletion['choices'][number]> = {},
) {
  const requests: LlmRequest[] = [];
  const signals: Array<AbortSignal | undefined> = [];
  const llm: Llm = {
    complete: async (request, opts) => {
      requests.push(request);
      signals.push(opts?.signal);
      const reviewing = request.response_format?.json_schema.name === 'pair_review';
      const listed = (request.messages[1]?.content.match(/^\d+\. /gm) ?? []).length;
      const text = !reviewing ? batch : typeof review === 'string' ? review : review(listed);
      return {
        model: 'local-chat',
        choices: [{message: {content: text}, ...(reviewing ? {} : extra)}],
      };
    },
  };
  return {llm, requests, signals};
}

describe('generating a batch with a mock LLM', () => {
  const ask = {category: 'drink', difficulty: 'easy' as const, count: 3, examples: [], used: []};

  it('a good batch: screened, then reviewed, with the model and the count offered', async () => {
    const {llm, requests, signals} = fakeLlm(
      JSON.stringify({
        pairs: [
          {a: '紅茶', b: '綠茶'},
          {a: '可乐', b: '雪碧'},
          {a: '咖啡', b: '咖啡'},
        ],
      }),
    );
    const aborter = new AbortController();
    const out = await generatePairs(llm, ask, none, {signal: aborter.signal});
    expect(out.pairs.map((p) => `${p.a}／${p.b}`)).toEqual(['紅茶／綠茶', '可樂／雪碧']);
    expect(out).toMatchObject({
      model: 'local-chat',
      offered: 3,
      truncated: false,
      rejected: {same: 1},
    });
    expect(requests[0]?.messages[1]?.content).toContain('請出 3 組。');
    // The review lists what the screening kept, and gets the same signal.
    expect(requests[1]?.messages[1]?.content).toBe(
      '類別：飲料；難度：簡單\n1. 紅茶／綠茶\n2. 可樂／雪碧',
    );
    expect(signals).toEqual([aborter.signal, aborter.signal]);
  });

  it('keeps only the pairs the review judged good', async () => {
    const {llm} = fakeLlm(
      JSON.stringify({
        pairs: [
          {a: '冰咖啡', b: '冰紅茶'},
          {a: '果粒橙', b: '美汁源'},
          {a: '可可', b: '奶茶'},
        ],
      }),
      '{"good": [1, 3]}',
    );
    const out = await generatePairs(llm, ask, none);
    expect(out.pairs.map((p) => `${p.a}／${p.b}`)).toEqual(['冰咖啡／冰紅茶', '可可／奶茶']);
    expect(out.rejected).toEqual({review: 1});
  });

  it('asks no review when the screening kept nothing', async () => {
    const {llm, requests} = fakeLlm(JSON.stringify({pairs: [{a: '茶', b: '咖啡'}]}));
    const out = await generatePairs(llm, ask, none);
    expect(out).toMatchObject({pairs: [], rejected: {length: 1}, offered: 1});
    expect(requests).toHaveLength(1);
  });

  it('a cut-off answer: what came before the cut, flagged', async () => {
    const {llm} = fakeLlm('{"pairs": [{"a": "紅茶", "b": "綠茶"}, {"a": "可', undefined, {
      finish_reason: 'length',
    });
    const out = await generatePairs(llm, ask, none);
    expect(out.pairs).toHaveLength(1);
    expect(out.truncated).toBe(true);
  });

  it('malformed JSON, an empty answer or a review without verdicts is an AnswerError', async () => {
    await expect(generatePairs(fakeLlm('我想一下……').llm, ask, none)).rejects.toThrow(
      new AnswerError('no pairs in the answer'),
    );
    await expect(generatePairs(fakeLlm('').llm, ask, none)).rejects.toThrow(
      new AnswerError('an empty answer'),
    );
    const batch = JSON.stringify({pairs: [{a: '紅茶', b: '綠茶'}]});
    await expect(generatePairs(fakeLlm(batch, '都很好').llm, ask, none)).rejects.toThrow(
      new AnswerError('a review without verdicts'),
    );
  });

  it('a timeout or an abort is the LLM’s own error, passed on', async () => {
    const timeout: Llm = {
      complete: async () => {
        throw Object.assign(new Error('Request timed out.'), {name: 'APIConnectionTimeoutError'});
      },
    };
    await expect(generatePairs(timeout, ask, none)).rejects.toThrow('Request timed out.');
    const aborted: Llm = {
      complete: async () => {
        throw Object.assign(new Error('Request was aborted.'), {name: 'APIUserAbortError'});
      },
    };
    await expect(generatePairs(aborted, ask, none)).rejects.toMatchObject({
      name: 'APIUserAbortError',
    });
  });
});
