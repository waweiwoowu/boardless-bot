import type {LlmCallOptions, LlmRequest} from '@boardless/llm';
import {CATEGORY_PROMPTS} from '@boardless/wordgen';
import type {WordLlm} from '../../src/words/pool.js';

/**
 * A mock of the word generator's local LLMs (6b) for the tests: batches answered with fresh pairs (or what a test
 * says), reviews approving every pair, and a record of what was asked.
 */

/** Fresh Han words that are in no list: 甲子一, 乙子一, … (stems × branches × numerals). */
export function wordMaker() {
  const stems = '甲乙丙丁戊己庚辛壬癸';
  const branches = '子寅卯辰午未申酉戌亥';
  const numerals = '一二三四五六七八九十';
  let n = 0;
  return () => {
    const i = n++;
    return (
      stems[i % 10]! + branches[Math.floor(i / 10) % 10]! + numerals[Math.floor(i / 100) % 10]!
    );
  };
}

const DIFFICULTY = {簡單: 'easy', 普通: 'medium', 困難: 'hard'} as const;

/** What a batch request is for, read from its prompt: a cell (`produce/easy`) or a theme (`theme:京都旅行/medium`). */
export function askOf(request: LlmRequest): string {
  const user = request.messages[1]!.content;
  const difficulty = DIFFICULTY[/難度：(簡單|普通|困難)/.exec(user)![1] as keyof typeof DIFFICULTY];
  const theme = /^主題：「(.+)」/m.exec(user)?.[1];
  if (theme !== undefined) return `theme:${theme}/${difficulty}`;
  const name = /^類別：(.+)$/m.exec(user)?.[1];
  const category = Object.entries(CATEGORY_PROMPTS).find(([, prompt]) => prompt === name)?.[0];
  return `${category}/${difficulty}`;
}

/** A batch's answer: the text, an error to throw, or a function of the request (e.g. waiting on its signal). */
export type Answer =
  string | Error | ((request: LlmRequest, opts?: LlmCallOptions) => Promise<string>);

/**
 * The mock: a batch is answered by `batch` (default — or `'fresh'` from it — as many fresh pairs as asked), a review
 * by approving every pair. `asks` records what each batch was for, in order.
 */
export function mockLlm(batch?: (request: LlmRequest, i: number) => Answer) {
  const word = wordMaker();
  const asks: string[] = [];
  let down = false;
  const llm: WordLlm = {
    models: {primary: 'mock-a', fallback: 'mock-b'},
    primaryDown: () => down,
    complete: async (request, opts) => {
      if (request.response_format?.json_schema.name === 'pair_review') {
        const n = (request.messages[1]!.content.match(/^\d+\. /gm) ?? []).length;
        const good = Array.from({length: n}, (_, i) => i + 1);
        return {model: 'mock-a', choices: [{message: {content: JSON.stringify({good})}}]};
      }
      asks.push(askOf(request));
      const count = Number(/請出 (\d+) 組/.exec(request.messages[1]!.content)![1]);
      const fresh = () =>
        JSON.stringify({pairs: Array.from({length: count}, () => ({a: word(), b: word()}))});
      const answer = batch ? batch(request, asks.length - 1) : fresh();
      if (answer instanceof Error) throw answer;
      const content = typeof answer === 'function' ? await answer(request, opts) : answer;
      return {
        model: 'mock-a',
        choices: [{message: {content: content === 'fresh' ? fresh() : content}}],
      };
    },
  };
  return {
    llm,
    asks,
    setDown: (value: boolean) => {
      down = value;
    },
  };
}

/** An answer that never comes, but for a cancel: rejects like the SDK when the call's signal aborts. */
export const hanging = (): Answer => (_request, opts) =>
  new Promise<string>((_resolve, reject) => {
    opts?.signal?.addEventListener('abort', () =>
      reject(Object.assign(new Error('Request was aborted.'), {name: 'APIUserAbortError'})),
    );
  });

/** Let the mock's promises and what follows them run. */
export async function flush(): Promise<void> {
  for (let i = 0; i < 6; i++) await new Promise((resolve) => setImmediate(resolve));
}
