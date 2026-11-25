# packages/game-spy — AGENTS.md

`@boardless/game-spy`: 誰是臥底 (Who's the Spy), P6. Read the root [`AGENTS.md`](../../AGENTS.md) and the contract in
[`packages/engine/AGENTS.md`](../engine/AGENTS.md) first.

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
```

It depends on `@boardless/engine` (and zod) only, and is imported **built** (`dist/`): `pnpm build` after a change,
before the bot sees it. **The word pair comes from the bot** — the engine's content hook
(`content: 'wordPair'`, `SetupInput.content`: `{id, a, b, category, difficulty}`), drawn from `@boardless/wordgen`'s list
in SQLite — never imported (games depend on the engine only).

## Rules

### What every seat sees

- **Nobody is told their side (07 §1).** A seat's view has its own word (`myWord`) and whether it is the 白板
  (`amBlank`, the only role a player knows) — **never `myRole`**: a civilian and a spy see the same screens, differing
  only in the word. A side is told on the way out when the table reveals (`reveal`, on by default), and every role and
  both words at the end (S2). How many of the spies' side are left (`spiesLeft`) only while every exit was told: the
  composition is public, so the count would say what a hidden exit was.
- **The deal records the pair** (`Dealt`: the roles, which word is the civilians' — a draw — and the pair's id,
  category and difficulty); `setup` throws without content. `Dealt` and `VoteCast` are secret (log masking).
- **No role pictures:** a picture of 平民 or 臥底 would tell a player the side the game keeps from them — no `assets`,
  no `art`, no `roleImage`.

### The rounds

- **Round 1 never starts with the 白板** (a common table rule: it has nothing to go on); everyone knows the rule, so
  it says only that. Later rounds start at random, or after last round's first (`order: next`).
- **Descriptions (Q26, 07 §4):** in person they are spoken — the speaker's ✅ 說完了 ends the turn, nothing typed is
  read. Online the speaker's typed text **is** the description (`parseText` → `describe`): trimmed, ≤ 100 characters,
  **refused when it says the speaker's own word** (normalized: "牛 奶", "（牛奶）") — `has_word`, **secret**: never logged,
  as only a seat with a word can get it (the 白板 never does) — never checked against the other word (that would tell
  the speaker their side). Accepted, it is `Described` — stored, public, the board's section shows it. ⏭️ passes
  (`TurnEnded`: "（未發言）").
- **The vote is 狼人殺's**: a pick (another living player — never oneself — or 🙅), changeable until ✅; ✅ is on every
  open prompt (Q20), `no_pick` before a pick; the board's ✅ shows who has confirmed (`voted`), never how; the last ✅
  reveals. A tie in a round's vote goes to one PK (`exileTie: pk`): the tied describe again (sorted by seat), the others
  vote; a second tie, no votes, or nobody left to vote puts nobody out and the next round begins.
- **Phases:** `describe:<round>:<round|pk>:<speaker>` (each speaker a phase, so only the speaker's prompt is live),
  `vote:<round>:<round|pk>`, `guess:<seat>`, `over`. Callback namespaces: `ds` (a description's turn), `v` (a vote),
  `gs` (the 白板's guess).
- **Deadlines and defaults** (timers on online): a description from its turn (no halfway reminder), a vote and a guess
  from their start (with it); a lapsed turn is "（未發言）", a pick made counts and a missing vote abstains, the 白板
  guesses nothing — `DefaultsApplied` says who and why. `awaited` (public): the speaker, the voters still to confirm,
  the 白板 guessing.
- **Table talk online:** nobody talks while a round is described (the speaker's text is the move) or the 白板 guesses;
  the vote is the table's to discuss (`table`); those out talk among themselves (`out`).

### The 白板's guess, the end and a seat that leaves

- **The 白板's guess (07 §6):** voted out with `blankGuess` on, the 白板 types a guess (in person too — a word can't be
  a button; `parseText` → `guess`, its prompt has 🙅): the civilians' word, normalized, wins it for the spies' side
  (`blank_guessed`); else the game goes on as after any exit. One a game. The variant needs the reveal
  (`guess_needs_reveal`): the guess would tell who the 白板 was anyway.
- **The win check, after every exit (07 §1):** none of the spies' side left → the civilians (`spies_out`); else three or
  fewer left (`endAt: three`, the default) or as many of them as civilians (`parity`) → the spies' side.
- **A seat that leaves (Q22, 07 §6)** is out at once (`SeatLeft`: `how: 'left'`), its side told as for anyone, the win
  check runs, and the stage goes on without it — the speeches pass its turn, the vote drops it as voter and candidate
  (a ballot for it is cast again), a guess it was making is lost. No host 🚪 (nothing to decide). The outcome marks it
  `left`: no result in the statistics.

### Settings and words

- **A new setting goes at the end of `fields`:** a ⚙️ button carries its field's index. **Categories are wordgen's**:
  `CATEGORIES` and the static list's category ids must agree (the bot's `spy.test.ts` checks).
- **A custom theme (P6b, 07 §9):** `theme` (20 characters at most, null by default) is the last field — typed by the
  host (`text`) and offered only by a bot with its local LLMs (`needs: 'llm'`). While set it takes the category's place:
  the category's stepper is hidden (`shown`) and the lobby's 題目 line names the theme. The game itself reads nothing of
  it: the bot's source deals one of the theme's pairs (or, with none, one of the list's) and the deal records the
  pair's theme (`Dealt.pair.theme`, absent otherwise and in every older log), which the review names.
- **Words are compared folded** (`words.ts`'s `normalize`): the same `VARIANTS` as wordgen's `normalizeWord` (臺 → 台, …),
  so a description saying 陽臺 is refused for 陽台 and a guess of 陽臺 is right; the bot's tests check the two tables
  agree. No rules-version bump: a replay doesn't compare again (the events hold what was decided).

## Gotchas

None of its own; every game's: [the engine's](../engine/AGENTS.md#gotchas).

## Tests

`test/rules.test.ts` is 07 §7's matrix (the deal and its counts, one word each, the civilians' word drawn, round 1 not
the 白板, the pin; the views; descriptions in person and online, the word-leak check; the vote, the PK and its second
tie, abstentions, the `next` order; the win checks both ways and the 白板 with the spies; the guess right, wrong and
passed; deadlines and defaults; a seat leaving at each stage; table talk; fake players; stats; the record).
`test/properties.test.ts` plays hundreds of random games with fast-check — termination, exact replay, determinism, the
end's reason — and secrecy: a ballot before the reveal, and roles swapped between two seats still in (checked to bite:
both fail on a leaky view); and the log property (a seat's move appends the same event type whatever its role, a
secret refusal aside).

## Read more

Design: [07](../../.tasks/analysis/20261002_party-game-telegram-bot/07_game-whos-the-spy.md) (the rules, §8 as built in
6a).
