import list from './pairs.zh-TW.json' with {type: 'json'};
import {DIFFICULTIES, type Difficulty, type WordPair} from './words.js';

/**
 * The static word list (07 §5.2): the pairs 誰是臥底 plays offline, with the LLM down, and as the fallback forever — in
 * 繁體中文 with Taiwan's words (Q25: zh-TW only at first, for English clients too). Written for this bot, not copied
 * from a website: every pair follows 07 §5.1 (the same category, everyday, familiar in Taiwan, many shared traits but
 * a difference you can describe), and `pairs.test.ts` checks what code can — lengths, Han characters only, neither
 * word inside the other, no pair twice, no word in two pairs. `pairs.zh-TW.json` is grouped by category, then by
 * difficulty: a pair is two words, `["牛奶", "豆漿"]`.
 */
type Grouped = Readonly<Record<string, Readonly<Partial<Record<Difficulty, readonly string[][]>>>>>;

const grouped = list as Grouped;

/** The categories' ids, in the list's order (誰是臥底's settings name them: their ids must agree). */
export const CATEGORY_IDS: readonly string[] = Object.keys(grouped);

/** Every pair of the static list, in the file's order: category by category, easy to hard. */
export const STATIC_PAIRS: readonly WordPair[] = CATEGORY_IDS.flatMap((category) =>
  DIFFICULTIES.flatMap((difficulty) =>
    (grouped[category]![difficulty] ?? []).map(([a, b]) => ({
      a: a!,
      b: b!,
      category,
      difficulty,
    })),
  ),
);
