# packages/game-spy — AGENTS.md

`@boardless/game-spy`: 誰是臥底 (Who's the Spy). It implements the contract in
[`packages/engine/AGENTS.md`](../engine/AGENTS.md): read it first (Claude Code loads it with this guide).

## Map

```
src/roles.ts      平民 · 臥底 · 白板, the two sides (the 白板 with the spies), spies by count, the win check
src/settings.ts   the table's settings (zod): spies, the 白板, the category and difficulty, the house rules (📜), the
                  timers (⏱️); the composition; validation; the ⚙️ menu
src/words.ts      normalize, mentions, sameWord: a description's word-leak check and the 白板's guess
src/rules.ts      the decider: the deal from the content hook's pair, descriptions in turn (speech turns), the vote
                  and its PK, the reveal, the 白板's guess, a seat that leaves, deadlines and defaults, table talk,
                  typed input, autoplay, stats
src/view.ts       what a viewer may know: SpyView (never a seat's side), OutView, and view() (an AI seat's input too)
src/copy.ts       role and category names, settings words, refusals, /rules
src/ui.ts         the screens: the card, 👁, the result, the review, the record; for AI seats' requests only, the role
                  card, the board, the round's section and the prompts
src/index.ts      the GameDef: the rules and the screens (no assets, no art)
```

## Rules

A rule's "Check:" is a file in `test/` and the test, or its `describe`, that holds it; "the bot's" is in
`apps/bot/test/`.

### What every seat sees

- **Nobody is told their side (07 §1):** a seat's view has its own word (`myWord`) and whether it is the 白板
  (`amBlank`, the only role a player knows), never `myRole`, so a civilian and a spy see the same screens but for the
  word. Check: `properties.test.ts`, which of two seats still in holds which role: nobody else can tell; `ui.test.ts`,
  the same screens for every side. Why: working out which side you are on is the game.
- **The word is in the 👁 popup only:** the role card reads the same for every seat, the 白板's too, and no screen
  says a word or a side; the card has 👁 at every step. Check: `ui.test.ts`, the word in 👁 only; `card.test.ts`, the same
  whatever word the seat holds.
- **People play on one card** (`card()`; the engine's rule), the same words for every living seat but for 你 and their own
  turn or vote: who speaks and what has been said, a line per seat online, only who has spoken in person; the vote with a
  button per seat; the last vote, a seat that left and a wrong guess above them, for one round. The board, the section and
  the prompts must go on saying the same: an AI seat reads those. Check: `card.test.ts`, what the card shows; at every step
  of random games.
- **A side is told on the way out only when the table reveals** (`reveal`, on by default), and every role and both
  words at the end (S2); how many of the spies' side are left (`spiesLeft`) only while every exit was told. Check:
  `rules.test.ts`, the views: with the reveal on, and off. Why: the composition is public, so the count would say what
  a hidden exit was.
- **The result says both words, and who the spies' side was** (`result`), who the 🏅 are when the civilians won, and why
  the spies did, which the title can't. Check: `card.test.ts`, the result, once it is over.
- **The deal records the pair the bot drew** through the engine's content hook (`content: 'wordPair'`,
  `SetupInput.content`: `{id, a, b, category, difficulty}`, with `theme` or `missedTheme` for a custom theme, from
  `@boardless/wordgen`'s pairs in SQLite): `Dealt`
  holds the roles, which word is the civilians' (a draw) and the pair's id, category and difficulty; `setup` throws
  without a pair. Check: `rules.test.ts`, records the pair in the deal. Why: a replay never needs the pool again.
- **`Dealt` and `VoteCast` are secret events** (`secret`: their payloads masked): the deal holds every role and word,
  a ballot is secret until the reveal. Check: no test of 誰是臥底's names them; the hook is checked with the toy game's
  (the bot's `runtime.test.ts`, logs one line per dispatch, with event types only).
- **No role pictures:** no `assets`, no `art`, no `roleImage`. Check: the bot's `role-art.test.ts`, which games have
  pictures. Why: a picture of 平民 or 臥底 would tell a player the side the game keeps from them.

### The rounds

- **Round 1 never starts with the 白板** (a common table rule: it has nothing to go on), and `/rules` says so, so who
  starts tells nobody more than the rule does; later rounds start at random, or after last round's first (`order:
  next`). Check:
  `rules.test.ts`, starts round 1 with anyone but the 白板; starts the next round after the last round's first.
- **In person a description is spoken (Q26, 07 §4):** the speaker's ✅ 說完了 ends the turn, and nothing typed is
  read. Check: `rules.test.ts`, in person: each speaker ends their turn in order.
- **Online the speaker's typed text is the description** (`parseText` → `describe`): trimmed, at most 100
  characters; accepted, it is `Described`, stored and public, and everyone's card shows it; ⏭️ passes
  (`TurnEnded`: "（未發言）"). Check: `rules.test.ts`, online: the speaker's text is the description; `ui.test.ts`,
  the round's section relays each description.
- **A description that says the speaker's own word is refused, secretly** (`has_word`, marked `secret`; compared
  normalized, so "牛 奶" and "（牛奶）" too), and never checked against the other word. Check: `rules.test.ts`, refuses a
  description that says the word; never refuses the 白板's. Why: only a seat with a word can be refused (the 白板 never is),
  and a check against the other word would tell the speaker their side.
- **The vote is 狼人殺's:** a pick (another living player, never oneself, or 🙅), changeable until ✅; ✅ is on every
  open prompt (`no_pick` before a pick); the card says who is missing (`voted`), never how anyone voted; the last ✅ reveals.
  Check: `rules.test.ts`, lets each living player vote for another, or abstain.
- **A tie in a round's vote goes to one PK** (`exileTie: pk`): the tied describe again (sorted by seat) and the others
  vote; a second tie, no votes, or nobody left to vote puts nobody out, and the next round begins. Check:
  `rules.test.ts`, the vote and the PK.
- **A phase is each speaker's turn, each vote and the guess:** `describe:<round>:<round|pk>:<speaker>`,
  `vote:<round>:<round|pk>`, `guess:<seat>`, `over`. Check: `rules.test.ts`, in person: each speaker ends their turn.
  Why: only the speaker's prompt is live.
- **誰是臥底's callback namespaces:** `ds` (a description's turn), `v` (a vote), `gs` (the 白板's guess).
- **With `timers` on (the online default), a description is timed from its turn, without the halfway reminder; a vote
  and a guess from their start, with it.** Check: `rules.test.ts`, times a description from its turn. Why: a speaker
  isn't buzzed mid-sentence.
- **Whoever the stage awaits gets its default** at the deadline or the host's ⏭️: a lapsed turn is "（未發言）" (still
  voted for like anyone), a pick made counts and a missing vote abstains, the 白板 guesses nothing; `DefaultsApplied`
  says who and why. `awaited` (public) is the speaker, the voters still to confirm, the 白板 guessing. Check:
  `rules.test.ts`, deadlines and defaults.
- **Table talk online:** nobody talks while a round is described (the speaker's text is the move) or the 白板
  guesses; the vote is the table's to discuss (`table`); those out talk among themselves (`out`). Check:
  `rules.test.ts`, table talk online.

### The 白板's guess, the end and a seat that leaves

- **The 白板 voted out guesses the civilians' word,** with `blankGuess` on (07 §6): typed, in person too
  (`parseText` → `guess`; its prompt has 🙅); the civilians' word, normalized, wins it for the spies' side
  (`blank_guessed`); anything else, and the win check runs as after any exit (the guess comes first, even when the
  白板 was the spies' side's last). One a game. Check: `rules.test.ts`, the 白板's guess. Why: a word can't be a
  button.
- **The guess needs the reveal:** a table with `blankGuess` on and `reveal` off doesn't start (`validate`'s
  `guess_needs_reveal`). Check: `rules.test.ts`, needs the reveal for the 白板's guess. Why: the guess would tell who
  the 白板 was anyway.
- **The win check runs after every exit (07 §1):** none of the spies' side left, the civilians win (`spies_out`);
  else three or fewer left (`endAt: three`, the default) or as many of them as civilians (`parity`), the spies' side
  does. Check: `rules.test.ts`, the win checks.
- **A seat that leaves is out at once (Q22, 07 §6)** (`SeatLeft`; its exit `how: 'left'`), its side told as for
  anyone, the win check run, and the stage goes on without it: the speeches pass its turn, the vote drops it as voter
  and candidate (its ballot and every ballot for it voided, so those voters pick and confirm again; once every voter
  left has confirmed, the vote reveals), a guess it was making is lost. The outcome marks it `left`, with no
  result in the statistics; no host 🚪, since nothing is left to decide. Check: `rules.test.ts`, a seat that leaves.

### Settings, words and the dev tools

- **A new setting follows the engine's Settings** (at the end of `fields`, a `.catch(default)`, a deal recorded
  without it playing as before): a new field goes after `theme`, the last now. Check: `ui.test.ts`, keeps a stored
  theme only when it is one.
- **Categories are wordgen's:** `CATEGORIES` and the static list's category ids agree, so a new category goes in both
  (and in wordgen's `CATEGORY_PROMPTS`). Check: the bot's `spy.test.ts`, reads its categories from the word list.
  Why: a game can't import wordgen.
- **A custom theme** (`theme`, at most 20 characters, null by default) is typed by the host (`text`) and offered only
  by a bot with its local LLMs (`needs: 'llm'`). While set it takes the category's place: the category's stepper is
  hidden (`shown`) and the lobby's 題目 line names it. The game reads nothing of it: the bot deals one of the theme's
  pairs, and the deal records it (`Dealt.pair.theme`, absent otherwise and in every older log), which the review
  names; with none, one of the list's, and `Dealt.pair.missedTheme` says so in 📜 and in the review (the bot, as the game
  starts). Check: `ui.test.ts`, the lobby and the end (a custom theme, a missed one); the bot's `spy-themes.test.ts`.
- **Words are compared folded** (`words.ts`'s `normalize`): the same `VARIANTS` as wordgen's `normalizeWord` (臺 →
  台, …), so a description saying 陽臺 is refused for 陽台 and a guess of 陽臺 is right. No rules-version bump for a
  change: a replay doesn't compare again (the events hold what was decided). Check: `words.test.ts`; the bot's
  `spy.test.ts`, compares words as the word list does. Why: a game can't import wordgen, so the table is written twice.
- **The owner's pinned role** (dev only, 16): `setup` applies `SetupInput.dev.pins` with the engine's `pinRoles` after
  its shuffle and the words' draw; `composition` gives 🎭 its choices, `seatRoles` gives 🔮 透視 who holds what.
  Check: `rules.test.ts`, pins the owner's role after the shuffle.

## Gotchas

- **A deal needs a pair:** `setup` throws without `content`, so a test passes one (`test/helpers.ts`'s `PAIR`, the
  properties' `PAIRS`), as `playRandom` does with `content`.

And every game's: [the engine's](../engine/AGENTS.md#gotchas).

## Tests

`pnpm --filter @boardless/game-spy test` (no database); one file: `pnpm --filter @boardless/game-spy exec vitest run
test/rules.test.ts`. Each `describe` names what it checks:

- `test/rules.test.ts`: 07 §7's matrix — the deal, the views, describing, the vote and the PK, the win checks, the
  白板's guess, deadlines and defaults, a seat that leaves, table talk online, fake players, statistics, the record's
  pair.
- `test/properties.test.ts`: hundreds of random games with fast-check — termination, exact replay, determinism, the
  end's reason; secrecy: a ballot before the reveal, and roles swapped between two seats still in (checked to bite:
  both fail on a leaky view), in the request an AI seat is sent too; the log
  property (a seat's move appends the same event type whatever its role, a secret
  refusal aside); the deal's defaults at every count.
- `test/ui.test.ts`: the same screens for every side, the popups and the copy (within 200 characters, no Chinese in
  English but the words), the round's section, the end, the host's ⏭️ question, the lobby and `/stats`.
- `test/card.test.ts`: the card in each stage, in person and online, and at every step of random games — every option
  once, no word, the same for every living seat, a first line that fits — and the result.
- `test/words.test.ts`: words as the game compares them.

The bot plays 誰是臥底 through the whole core in `apps/bot/test/spy.test.ts`, random games of it on the card in
`spy-card.test.ts`, and its custom themes in `spy-themes.test.ts`.

## Read more

The rules every game keeps: the root's "Things easy to get wrong"
([`AGENTS.md`](../../AGENTS.md#things-easy-to-get-wrong)) and the engine's contract and Gotchas. Design:
[07](../../.tasks/analysis/20261002_party-game-telegram-bot/07_game-whos-the-spy.md) (the rules; §8 and §9 as built);
the word pairs: [`packages/wordgen`](../wordgen/AGENTS.md).
