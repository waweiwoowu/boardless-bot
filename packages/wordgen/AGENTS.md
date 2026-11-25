# packages/wordgen — AGENTS.md

`@boardless/wordgen`: 誰是臥底's word pairs (P6). Read the root [`AGENTS.md`](../../AGENTS.md) first.

## Map

```
src/pairs.zh-TW.json  the static list (6a): category → difficulty → [["牛奶", "豆漿"], …]
src/pairs.ts          STATIC_PAIRS (flattened, the file's order) and CATEGORY_IDS
src/words.ts          normalizeWord (VARIANTS folded), pairKey, pairProblem (07 §5.3's rules, the blocklist), Difficulty
src/pick.ts           pickPair: the pair a game is dealt, against what its table and players have seen (07 §5.5);
                      pickWidening: the same over lists that widen, narrowest first (Q49)
src/taiwan.ts         6b: toTaiwan — OpenCC s2tw (characters only), the variants folded, TAIWAN_WORDS (mainland → Taiwan)
src/generate.ts       6b: the request (prompt, JSON schema), parsePairs, screenPairs, the review, generatePairs
src/pool.ts           6b: nextRefill — which category × difficulty cell to ask for next, the smallest first
```

Pure but for the LLM it is handed: no network code of its own (an `Llm` from [`@boardless/llm`](../llm/AGENTS.md),
whose `FailoverLlm` and OpenAI SDK clients the bot builds), no clock, no `Math.random()` — the picker takes a `Draw`
(the engine's `Rng` fits). Two dependencies: `@boardless/llm` (the `Llm` types) and `opencc-js` (its Simplified →
Traditional dictionaries, built on first use). The bot keeps the pairs in SQLite
(`word_pairs`, schema v6: `apps/bot/src/store/word-pairs.ts`), syncs the static list into it at boot, runs the pool
(`apps/bot/src/words/pool.ts`) and hands `pickPair` its candidates; 誰是臥底 gets the pair through the engine's content hook
(`SetupInput.content`), never by importing this package (games depend on the engine only). It is imported **built**
(`dist/`, the JSON copied there by `tsc`): `pnpm build` after a change.

## Rules

### The static list and the pick

- **The list is written for this bot**, by hand (the AI pairing session, 2026-10-14) against 07 §5.1 — not copied from
  a website: the same category, everyday, familiar to Taiwanese players (捷運, 機車, 便利商店, 悠遊卡 — never 地鐵,
  出租車, 土豆), many shared traits but a difference you can describe. Taste is the curator's; **the owner and the
  friends' 👍/👎 have the last word** (a pair rated down is retired, and the boot's sync never brings it back).
- **What code checks** (`test/pairs.test.ts`): 2–6 characters, Han only, not blocked, not the same word, neither inside
  the other (牛奶／牛奶糖), written as compared (no stray space or punctuation), no pair twice (by `pairKey`, whichever
  word comes first), **no word in two pairs**, ten pairs or more per category, thirty or more per difficulty.
- **Never a role's name** as a word: 白板, 臥底, 平民 would read as the game's own words (`BLOCKED_WORDS`, with 土豆 — a
  potato across the strait, a peanut in Taiwan — and a few unfit fragments in `BLOCKED_PARTS`).
- **Category ids are 誰是臥底's**: its settings name each category (繁體中文 and English), so a new category is added in
  both places — the bot's `spy.test.ts` checks the two lists agree — and in `CATEGORY_PROMPTS` (a test checks).
- **A pair's identity is its `pairKey`** (`word_pairs.pair_key`, unique): editing a pair's words makes a new pair (the
  old one is retired at the next sync), moving it to another category or difficulty keeps its id, ratings and history.
- **Words are compared folded** (`normalizeWord`): NFKC, no spaces or punctuation, lower-cased, and the characters
  Taiwan writes both ways (`VARIANTS`: 臺 → 台, 裏 → 裡, …) folded. 誰是臥底's `normalize` folds the same table (a game
  can't import this package): the bot's `spy.test.ts` checks they agree. A change to `VARIANTS` is a change to both.
- **Words are zh-TW only** (Q25): an English client still gets Chinese words.
- **A setting's few pairs are not dealt in turn** (Q49, the owner's checks of 2026-10-15): 13 of the 48 category ×
  difficulty cells hold two pairs, so the bot hands `pickWidening` the lists narrowest first and it deals from the first
  with a fresh pair (then one the table hasn't played, then the narrowest's oldest) — one draw, from that list, so a
  setting with a fresh pair draws what `pickPair` would. The pool fills the small cells first (`nextRefill`).

### The LLM's pairs (6b)

- **Local LLMs only** (Q50: a primary and a fallback on the owner's LAN). `FailoverLlm` (`@boardless/llm` since 0.2.0's
  N5) keeps the reference's behaviour:
  a failed primary sends the request to the fallback and is skipped for the cooldown while it is checked in the
  background; **a cancelled call is not a failure** (01 L17: a theme's wait running out, the bot stopping). Its log
  lines say models and errors, never a prompt.
- **The model never decides anything a game does**: it writes candidate pairs, and code decides which are kept —
  `screenPairs` (in Taiwan's words first, then `pairProblem`, then no stored pair and no word already in the category),
  then the model's own review, which can only drop pairs. Its raw text is never shown to a player.
- **No word twice in a category** for the LLM's pairs (`Known.words` is the category's or the theme's) — not across the
  whole list as the static list's rule: a model can't meet that (the first dry run kept nothing).
- **No OpenCC phrase table** (`toTaiwan`; 18 F1, F5: `s2twp` rewrote 博客來 as 部落格來 and 宏观 as 巨集觀): characters only;
  the vocabulary the phrase table fixed (软件 → 軟體, 出租车 → 計程車) is in the map.
- **A theme has its own prompts** (18 F3): the writer and the judge ask for the theme's own words, not everyday ones —
  under the everyday rule 量子力學 kept nothing — and **both words in the theme** (18 F6, prompt v4): at 簡單 the model
  paired a term with an everyday analogy (不確定原理／精確測量身高).
- **`TAIWAN_WORDS` and `VARIANTS` are curated lists**, like the static pairs: a mainland word the review lets through
  (W4 in 18) goes into the map, keyed by OpenCC's output, folded.
- **Bump `PROMPT_VERSION`** when the prompt changes: it is stored with each pair (`word_pairs.prompt_version`), so the
  ratings show which prompt wrote what.
- **The pool's unit is the cell** (`nextRefill`): pairs nobody has been dealt per category × difficulty, refilled below
  half of the target, the smallest first, a batch asking twice what tops it up (8–20).
- **Tests use mock LLMs** (`test/llm.test.ts`, `test/generate.test.ts`): good batches, malformed JSON, a cut-off answer,
  timeouts and aborts, the review. Nothing here calls a server.

## Gotchas

None of its own yet.

## Tests

`pnpm --filter @boardless/wordgen test`: mock LLMs only (Rules, "The LLM's pairs").

## Read more

Design: [07 §5](../../.tasks/analysis/20261002_party-game-telegram-bot/07_game-whos-the-spy.md), as built in §8 (6a) and
§9 (6b).
