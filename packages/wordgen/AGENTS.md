# packages/wordgen — AGENTS.md

`@boardless/wordgen`: 誰是臥底's word pairs. Read the root [`AGENTS.md`](../../AGENTS.md) first.

## Map

```
src/pairs.zh-TW.json  the static list: category → difficulty → [["牛奶", "豆漿"], …]
src/pairs.ts          STATIC_PAIRS (flattened, the file's order) and CATEGORY_IDS
src/words.ts          normalizeWord (VARIANTS folded), pairKey, pairProblem (07 §5.3's rules, the blocklist), Difficulty
src/pick.ts           pickPair: the pair a game is dealt, against what its table and players have seen (07 §5.5);
                      pickWidening: the same over lists that widen, narrowest first (Q49)
src/taiwan.ts         toTaiwan — OpenCC s2tw (characters only), the variants folded, TAIWAN_WORDS (mainland → Taiwan)
src/generate.ts       the request (prompt, JSON schema), parsePairs, screenPairs, the review, generatePairs
src/pool.ts           nextRefill — which category × difficulty cell to ask for next, the smallest first
```

Pure but for the LLM it is handed: no network code of its own (an `Llm` from [`@boardless/llm`](../llm/AGENTS.md),
whose `FailoverLlm` and OpenAI SDK clients the bot builds), no clock, no `Math.random()` — the picker takes a `Draw`
(the engine's `Rng` fits). Two dependencies: `@boardless/llm` (the `Llm` types) and `opencc-js` (its Simplified →
Traditional dictionaries, built on first use). The bot keeps the pairs in SQLite (`word_pairs`:
`apps/bot/src/store/word-pairs.ts`), syncs the static list into it at boot, runs the pool (`apps/bot/src/words/pool.ts`)
and hands the picker its candidates; 誰是臥底 gets its pair through the engine's content hook (`SetupInput.content`),
never by importing this package (games depend on the engine only). It is imported **built** (`dist/`, the JSON copied
there by `tsc`): `pnpm build` after a change.

## Rules

A rule's "Check:" is a file in `test/` and the test, or its `describe`, that holds it; "the bot's" is in
`apps/bot/test/`.

### The static list and the pick

- **The list is written for this bot** (Q47), by hand against 07 §5.1, not copied from a website: the same category,
  everyday, familiar to Taiwanese players (捷運, 機車, 便利商店, 悠遊卡; never 地鐵, 出租車, 土豆), many shared traits
  but a difference you can describe. Taste is the curator's; the owner's and the friends' 👍/👎 have the last word.
  Check: the bot's `word-pairs.test.ts`, 👍 / 👎 (a pair rated down is retired); `store-word-pairs.test.ts`, never
  brings back a pair its ratings retired.
- **Every pair passes 07 §5.3's rules** (`pairProblem`): 2–6 characters, Han only, not blocked, not the same word,
  neither inside the other (牛奶／牛奶糖). Check: `words.test.ts`, the rules a pair must pass.
- **The list as a whole:** each word written as compared (no stray space or punctuation), no pair twice (by
  `pairKey`, whichever word comes first), **no word in two pairs**, ten pairs or more per category, thirty or more per
  difficulty, two hundred or more in all. Check: `pairs.test.ts`, the static word list.
- **Never a role's name as a word** (`BLOCKED_WORDS`: 白板, 臥底, 平民, and 土豆, a potato across the strait and a
  peanut in Taiwan; a few unfit fragments in `BLOCKED_PARTS`). Check: `words.test.ts`, refuses the game's own words,
  土豆, and what the prompt rules out. Why: a role's name would read as the game's own word.
- **Category ids are 誰是臥底's:** its settings name each category (繁體中文 and English), so a new category goes in
  both places, and in `CATEGORY_PROMPTS`. Check: the bot's `spy.test.ts`, reads its categories from the word list;
  `generate.test.ts`, has a prompt for every category of the list. Why: a game can't import this package.
- **A pair's identity is its `pairKey`** (`word_pairs.pair_key`, unique): editing a pair's words makes a new pair (the
  old one retired at the next sync); moving it to another category or difficulty keeps its id, ratings and history.
  Check: the bot's `store-word-pairs.test.ts`, moves a pair to another category or difficulty, keeping its id.
- **Words are compared folded** (`normalizeWord`): NFKC, no spaces or punctuation, lower-cased, and the characters
  Taiwan writes both ways folded (`VARIANTS`: 臺 → 台, 裏 → 裡, …). 誰是臥底's `normalize` folds the same table, so a
  change to `VARIANTS` is a change to both. Check: `words.test.ts`, a word as words are compared; the bot's
  `spy.test.ts`, compares words as the word list does. Why: a game can't import this package.
- **Words are zh-TW only** (Q25): an English client still gets Chinese words. Check: 誰是臥底's `ui.test.ts`, leaves
  no Chinese in English but the words.
- **A setting's few pairs are not dealt in turn** (Q49): 13 of the static list's 48 category × difficulty cells hold
  two pairs, so the bot hands `pickWidening` the lists narrowest first, and it deals from the first with a fresh pair
  (then one the table hasn't played, then the narrowest's oldest): one draw, from that list, so a setting with a fresh
  pair draws what `pickPair` would. Check: `pick.test.ts`, widening when a setting has few pairs; the bot's
  `word-pairs.test.ts`, moves on when a setting's pairs were all seen.

### The LLM's pairs

- **The LLMs are local only** (Q50: a primary and a fallback on the owner's LAN). `FailoverLlm` keeps the
  reference's behaviour: a failed primary sends the request to the fallback and is skipped for the cooldown while it
  is checked in the background; **a cancelled call is not a failure** (01 L17: a theme's wait running out, the bot
  stopping). Its log lines say models and errors, never a prompt. Check: `@boardless/llm`'s `failover.test.ts`.
- **The model writes candidates, and code decides which are kept:** `screenPairs` (in Taiwan's words first, then
  `pairProblem`, then no stored pair and no word already in the category), then the model's own review, which can only
  drop pairs. Its raw text is never shown to a player. Check: `generate.test.ts`, screening a batch; keeps only the
  pairs the review judged good.
- **No word twice in a category** for the LLM's pairs (`Known.words` is the category's or the theme's), not across
  the whole list as for the static list. Check: `generate.test.ts`, drops a pair already stored, the same pair twice,
  and a word already in use. Why: a model can't meet the list's rule; the first dry run kept nothing.
- **No OpenCC phrase table:** `toTaiwan` converts characters only (`s2tw`), and the vocabulary the phrase table fixed
  (软件 → 軟體, 出租车 → 計程車) is in `TAIWAN_WORDS`. Check: `generate.test.ts`, keeps a word already in Traditional
  characters as written. Why: `s2twp` rewrote 博客來 as 部落格來 and 宏观 as 巨集觀.
- **A theme has its own prompts:** the writer and the judge ask for the theme's own words, not everyday ones, and
  both words of a pair in the theme. Check: `generate.test.ts`, asks a theme for its own words — the writer and the
  judge alike. Why: under the everyday rule 量子力學 kept nothing, and at 簡單 the model paired a term with an everyday
  analogy (不確定原理／精確測量身高).
- **`TAIWAN_WORDS` and `VARIANTS` are curated lists,** like the static pairs: a mainland word the review lets through
  goes into the map, keyed by OpenCC's output, folded. Check: `generate.test.ts`, says what OpenCC leaves alone as
  Taiwan says it.
- **Bump `PROMPT_VERSION` when the prompt changes:** it is stored with each pair (`word_pairs.prompt_version`). Check:
  the bot's `store-word-pairs.test.ts`, stores a batch with its model and prompt version. Why: the ratings then show
  which prompt wrote what.
- **The pool's unit is the cell** (`nextRefill`): pairs nobody has been dealt, per category × difficulty, refilled
  below half of the target, the smallest first, a batch asking twice what tops it up (8–20). Check: `pool.test.ts`,
  the pool's plan. Why: a table that set a category and a difficulty still finds pairs it never played.

## Gotchas

- **An edit to `pairs.zh-TW.json` reaches the bot after `pnpm build`:** `tsc` copies the JSON to `dist/`, and the
  boot's sync then adds, moves or retires pairs by their `pairKey`.

## Tests

`pnpm --filter @boardless/wordgen test`; one file: `pnpm --filter @boardless/wordgen exec vitest run
test/pairs.test.ts`. Nothing here calls a server: the generator's tests hand it mock LLMs (a good batch, malformed
JSON, a cut-off answer, timeouts and aborts, the review); `FailoverLlm`'s own are `@boardless/llm`'s
(`failover.test.ts`).

- `test/pairs.test.ts`: the static word list.
- `test/words.test.ts`: a word as words are compared, a pair's key, the rules a pair must pass.
- `test/pick.test.ts`: which pair a game is dealt, and widening when a setting has few pairs.
- `test/generate.test.ts`: the request, the review, reading the answer, Taiwan's words, screening a batch, generating
  a batch with a mock LLM.
- `test/pool.test.ts`: the pool's plan.

The bot stores, deals, rates and pools them in `apps/bot/test/` (`store-word-pairs`, `word-pairs`, `word-pool`).

## Read more

Design: [07 §5](../../.tasks/analysis/20261002_party-game-telegram-bot/07_game-whos-the-spy.md), as built in §8 and
§9; the word generator's live checks:
[18](../../.tasks/analysis/20261002_party-game-telegram-bot/18_word-generator-verification.md). The bot's side of the
words: [`apps/bot/src/words/`](../../apps/bot/src/words/AGENTS.md).
