# apps/bot/src/words — AGENTS.md

誰是臥底's words on the bot's side: the pairs dealt from SQLite, a custom theme's batch, the pool the local LLMs keep
stocked, and those LLMs. The list, the generator and its rules are `packages/wordgen`'s.

## Map

Its files: the `words/` lines of [the bot's layer map](../../AGENTS.md#layer-map-after-n3).

## Rules

A rule's "Check:" is a file in `apps/bot/test/` and the test, or its `describe`, that holds it.

- **The word-pair source** (`words/pairs.ts`, `WordPairs`) **deals a pair the table and its players haven't had
  lately:** wordgen's static list is synced into `word_pairs` by `buildCore` (`wordSync`, logged at boot as `words: 234
  static pairs`); the candidates of the table's category and difficulty, of its category, of its difficulty and of any
  go to wordgen's `pickWidening` — the first list with a pair neither the table's last `TABLE_WINDOW` (30) games nor a
  seated player's last `PLAYER_WINDOW` (50) had, then one the table hasn't played, then the narrowest's oldest (Q49);
  `games.pair_id`, `times_used`, `last_used_at` written by `record`. Check: `word-pairs.test.ts`, dealing a word pair.
  Why the widening: a setting's two pairs were dealt in turn.
- **Which pair a game got is never logged.**
- **誰是臥底's preparation** (`WordPairs.prepare`) **never rejects:** with a custom theme and none of its pairs left that
  the table hasn't played lately, the pool writes one batch (`WordPool.writeTheme`, 30 s at most). The source then
  deals one of the theme's pairs (`theme` in the content), or the list's when none is left (`missedTheme`, which the
  start says). Check: `spy-themes.test.ts`, the LLMs down or no answer within 30 s.
- **The word pool keeps every cell stocked, in the background** (`words/pool.ts`): with the local LLMs
  (`CoreOptions.wordLlm`, built by `index.ts` only), every category × difficulty cell keeps `WORDGEN_POOL_TARGET` pairs
  nobody has been dealt; below half, a cell is refilled — the smallest first (wordgen's `nextRefill`) — one call at a
  time, a 2 s gap, 1/5/15/60 min of waiting after a failure; a cell whose last batch added nothing waits 6 h. It is
  kicked at boot and after each deal (`onDealt`). `stop()` (the shutdown) cancels the call in flight, writes nothing
  after it, and leaves a theme's waiting start pending for good, so no game starts while the process exits. Its log
  names cells and counts — never a word, never a theme. Check: `word-pool.test.ts`, the word pool.
- **Only `index.ts` builds the local LLMs** (`words/llm.ts`, from `WORDGEN_LLM_*`; `wordLlmFrom`: the OpenAI SDK, no
  retries of its own, thinking off) and hands them to `buildCore`. The banner's `words` line names both servers and the
  pool; a primary without a fallback is a warning; each server's `/models` is asked in the background
  (`checkWordModels`, 5 s probes), and a model it doesn't serve is a `WARNING: [words]` line. `/admin` shows the pairs
  by source, which server answers, and what the pool does. Check: `word-llm.test.ts`. Why: the tests never reach one.

## Gotchas

None of its own; the bot's: [`apps/bot/AGENTS.md`](../../AGENTS.md#gotchas).

## Tests

`word-pairs.test.ts`, `store-word-pairs.test.ts`, `word-pool.test.ts`, `word-llm.test.ts` and `spy-themes.test.ts`;
how to run them: [the bot's Tests](../../AGENTS.md#tests).

## Read more

The rest of the bot: [`apps/bot/AGENTS.md`](../../AGENTS.md). The words and their generator:
[`packages/wordgen/AGENTS.md`](../../../../packages/wordgen/AGENTS.md).
