# packages/wordgen — AGENTS.md

`@boardless/wordgen`: 誰是臥底's word pairs (P6). Read the root [`AGENTS.md`](../../AGENTS.md) first. Design:
[07 §5](../../.tasks/analysis/20261002_party-game-telegram-bot/07_game-whos-the-spy.md).

```
src/pairs.zh-TW.json  the static list (6a): category → difficulty → [["牛奶", "豆漿"], …]
src/pairs.ts          STATIC_PAIRS (flattened, the file's order) and CATEGORY_IDS
src/words.ts          normalizeWord, pairKey, pairProblem (07 §5.3's rules), Difficulty
src/pick.ts           pickPair: the pair a game is dealt, against what its table and players have seen (07 §5.5);
                      pickWidening: the same over lists that widen, narrowest first (Q49)
```

Pure and dependency-free: no I/O, no clock, no `Math.random()` — the picker takes a `Draw` (the engine's `Rng` fits).
The bot keeps the pairs in SQLite (`word_pairs`, schema v5: `apps/bot/src/store/word-pairs.ts`), syncs this list into
it at boot, and hands `pickPair` its candidates; 誰是臥底 gets the pair through the engine's content hook
(`SetupInput.content`), never by importing this package (games depend on the engine only). It is imported **built**
(`dist/`, the JSON copied there by `tsc`): `pnpm build` after a change.

## Invariants

- **The list is written for this bot**, by hand (the AI pairing session, 2026-10-14) against 07 §5.1 — not copied from
  a website: the same category, everyday, familiar to Taiwanese players (捷運, 機車, 便利商店, 悠遊卡 — never 地鐵,
  出租車, 土豆), many shared traits but a difference you can describe. Taste is the curator's; **the owner and the
  friends' 👍/👎 have the last word** (a pair rated down is retired, and the boot's sync never brings it back).
- **What code checks** (`test/pairs.test.ts`): 2–6 characters, Han only, not the same word, neither inside the other
  (牛奶／牛奶糖), written as compared (no stray space or punctuation), no pair twice (by `pairKey`, whichever word comes
  first), **no word in two pairs**, ten pairs or more per category, thirty or more per difficulty.
- **Never a role's name** as a word: 白板, 臥底, 平民 would read as the game's own words.
- **Category ids are 誰是臥底's**: its settings name each category (繁體中文 and English), so a new category is added in
  both places — the bot's `spy.test.ts` checks the two lists agree.
- **A pair's identity is its `pairKey`** (`word_pairs.pair_key`, unique): editing a pair's words makes a new pair (the
  old one is retired at the next sync), moving it to another category or difficulty keeps its id, ratings and history.
- **Words are zh-TW only** (Q25): an English client still gets Chinese words.
- **A setting's few pairs are not dealt in turn** (Q49, the owner's checks of 2026-10-15): 13 of the 48 category ×
  difficulty cells hold two pairs, so the bot hands `pickWidening` the lists narrowest first and it deals from the first
  with a fresh pair (then one the table hasn't played, then the narrowest's oldest) — one draw, from that list, so a
  setting with a fresh pair draws what `pickPair` would. 6b's pool should fill the small cells first.
