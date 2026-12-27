# apps/ai — AGENTS.md

The AI service (0.2.0's N7): the process that plays the bot's AI seats. The bot sends it what a person in an AI seat
would see, as a request of the contract; it answers the seat's moves, and the bot decides what they do. It has no
token, no database and no Telegram: what it remembers is in memory. Read the root [`AGENTS.md`](../../AGENTS.md)
first, for its secrecy rules and its Words (an **AI player**, an **AI profile**, never "bot"), and the contract's guide,
[`packages/ai-protocol`](../../packages/ai-protocol/AGENTS.md) (Claude Code loads both with any file here). The bot's
side of AI seats: [`apps/bot/src/ai/`](../bot/src/ai/AGENTS.md).

## Map

```
src/index.ts       boot: env → config → the LLM provider → the catalog → AiService → HTTP; the banner, the LLM's model
                   check and its probe every minute (/health)
src/config.ts      loadConfig: APP_ENV, AI_PORT (8091), AI_LLM_* (@boardless/llm's llmConfig)
src/env.ts         loadEnvFile: the file AI_ENV_FILE names, or the arena's, .env.ai.staging (the bot's env.ts, copied)
src/server.ts      Node's HTTP server: GET /v1/profiles, POST /v1/act, POST /v1/games/:id/end, GET /health
src/service.ts     AiService: one seat's answer (its player, its memory, respondBy, an id answered once), a game's end,
                   /health
src/profiles.ts    PROFILES, and the Catalog of those offered here
src/health-check.ts  the Docker probe        log.ts, build-info.ts
src/core/
  player.ts        AiPlayer, PlayerContext, Decision, CatalogEntry: what an AI player is
  memory.ts        Memories: per game and seat, the last 200 news, forgotten at the end or after a quiet day
  tally.ts         Tally: what a profile answered in one game, its line in the log at the end; times.ts, the quantiles
  policy.ts        what the baselines share: the prompt that waits, a press, a pick then ✅, the moves after a refusal
  llm.ts           llmPlayer: the generic LLM player (the arena's): the request as two messages, the answer's
                   schema from its options
  ask.ts           askTask: one thing asked of the model in a schema (its thinking first), as each game's own player
                   asks; what its words are cut with (clip, sentences, without)
  honest.ts        who a person asked "are you an AI?" (asksIfAi; hearQuestion, until it has answered), and the lines
                   that deny it
  prompts.ts       loadPrompts: a game's prompt files, both languages, read when its player loads
src/games/<game>/
  baseline.ts      <game>.baseline: the game's autoplay behind the contract, read from the seat's view
src/games/spy/
  llm.ts           spy.steady (N8): its schema per task (thinking first; then its side and the civilians' word
                   before a description, since version 2), the moves made of the answer
  facts.ts         the fact sheet the model reads, from the seat's view
src/games/werewolf/
  llm.ts           werewolf.steady (N8): the code plays the night, the model speaks, votes, poisons, shoots and
                   passes the badge, one schema a task (thinking first; a speech's claim from its role's list)
  facts.ts         the fact sheet, from the seat's view, and what it heard, filed by day (heardOf)
  pack.ts          the sentences that would show the table a wolf's pack (showsPack, withoutPack)
src/games/avalon/
  llm.ts           avalon.steady (N8): the code plays; the model says a line for the move, and names Merlin
  rules.ts         the team, the vote, the card, the Lady's pick (TUNING), from the seat's belief
  belief.ts        beliefOf: every evil team the seat's knowledge allows, weighed by the public record (HABITS);
                   merlinOdds, for the Assassin
  facts.ts         the public record as a fact sheet, never the seat's role; what it heard (heardOf)
prompts/<game>/    an LLM player's prompt files: <name>.<lang>.txt (spy: system, describe, describe-blank, pk,
                   retry, vote, guess, asked; werewolf: system, speech, campaign, pk, last-words, vote,
                   sheriff-vote, poison, badge, asked; avalon: system, lead, vote, asked, assassin-system,
                   assassin)
src/arena/
  run.ts           the arena's table: whole games by the bot's rules, its players asked through AiService
  players.ts       the games' tables and the arena's own LLM profiles (<game>.llm, dev only, never in the catalog)
  report.ts        the numbers per player        measures.ts  each game's own numbers
  args.ts          the command line              cli.ts  its entry point
Dockerfile         the AI image: the bot's base and builder stages, its own prod-deps and runner
```

A new game's player goes in `src/games/<game>/`, its prompt files in `apps/ai/prompts/<game>/`
([the root's placement table](../../AGENTS.md#architecture)).

## Rules

A rule's "Check:" is a file in `test/` and the test, or its `describe`, that holds it.

### The process

- **Its own env, never the bot's:** `.env.ai.staging` or `.env.ai.production`, which compose reads; the bot's token
  never reaches this process. Outside Docker it reads no file but the one `AI_ENV_FILE` names. `config.ts` reads
  `process.env` only, so a test never pours a file into its run. Check: `config.test.ts`, loadEnvFile.
- **Fail loud at boot:** an `APP_ENV` or `AI_PORT` it can't read, an `openai` LLM at an address that isn't local **in
  any environment**, the `mock` LLM in staging or prod, a URL without its model (`@boardless/llm`'s `llmConfig`). Check:
  `config.test.ts`, refuses a non-local openai at boot in every environment, and the mock in staging and prod.
- **Only its entry points build an LLM's clients:** `index.ts` (the service) and `arena/cli.ts` (the arena's `--llm`).
  Check: `architecture.test.ts`, builds an LLM's clients in its entry points only. Why: the tests never reach a server.
- **No app depends on another** (03 §10's rule 7, this app's own copy of the bot's), and nothing here imports grammY,
  SQLite or another app's file. Check: `architecture.test.ts`. Why: the bot and the service share packages only, and
  this test runs when `apps/ai` changes.
- **It listens on every interface in the container, and on `127.0.0.1` in dev, outside it:** compose publishes its `/health` on
  `127.0.0.1:18092` (prod) or `:18093` (staging), and the bot reaches it on compose's network at
  `http://boardless-ai:8091`, which compose pins. Check: the image's boot in CI (`.github/scripts/image.sh`). The
  owner's pull requests don't get it, and `land check` starts both images on one localhost, so there a miss shows first
  in [the staging rehearsal](../../docs/deployment.md#rehearse-on-staging-first).

### Answering a seat (`service.ts`, `server.ts`)

- **Each request goes to its profile's player with that seat's memory alone** (04 §8): one per game and seat, never
  another seat's, not even a teammate's; the last 200 news; forgotten at the game's end (`POST /v1/games/:id/end`) or
  after a day without a request; never on disk. A restart forgets every game, and the next request still carries all a
  seat sees (Q84). Check: `service.test.ts`, memory (04 §8).
- **An answer is checked against the contract, and `note` reaches the bot in dev only** (Q73): an answer that isn't the
  contract's fails as `failed`, saying nothing of it. Check: `service.test.ts`, an answer.
- **One request a seat at a time:** an id sent again gets the same answer (kept ten minutes); a newer request for the
  seat cancels the one before (the bot stopped waiting); `respondBy` cancels it (given 1 s at least, 2 minutes at
  most), and so do a closed connection, the game's end and the process stopping. Check: `service.test.ts`, one request
  at a time; `server.test.ts`, cancels the work when the bot stops waiting.
- **A refusal is a code, never what was sent:** `invalid` 400 (a body over 2 MiB or not JSON, a path or method it
  doesn't serve), `unknown_profile` 404 (a profile not offered here), `busy` 503, `failed` 500. Check: `server.test.ts`,
  refuses by code.
- **The log never holds a view, a prompt, a move, the LLM's words, a note or a role** (04 §8). Check: `service.test.ts`,
  carries the note in dev only, and never logs it, a say or a move. Why: the owner reads the logs and plays.
- **Outside dev, nothing of a single answer is logged either: a game's totals come at its end** (`Tally`), one line a
  profile, `[end] <game> <profile>: 202 answered (41 by the LLM: median 2852 ms, p95 …, max …; 86018+4059 tokens, 2665
  in at most), 1 failed (TimeoutError 1), 0 cancelled`, with `3 played without the LLM (Late 3)` when moves went
  without their words; a game the service never heard the end of has none. In dev each
  answer has its line too (`[act] <id> <profile>: answered in 812 ms, 1234+56 tokens`), so don't read that log while
  playing. A failing LLM server is `FailoverLlm`'s line, which names no game. Check: `service.test.ts`, its log outside
  dev names no seat. Why: Gotchas, the witch's tokens.
- **`/health` is names and states:** the build, its Node (CI compares it with `.nvmrc`), `APP_ENV`, the LLM provider,
  each model and whether it answered at the last probe, the games it remembers; `degraded` while a configured LLM has
  no endpoint that answers — the profiles that need none still play, and the container stays healthy (its probe asks
  only that `/health` answers). Check:
  `service.test.ts`, names its build, Node, environment and LLMs.

### Profiles and players (`profiles.ts`, `core/`, `games/`)

- **A profile is offered where its `environments` list `APP_ENV`, and one that needs an LLM only with one;** the boot
  refuses an id that isn't `<game>.<name>` of its own game, a name over 30 characters (the bot carries it in a button),
  an id twice. Check: `catalog.test.ts`, Catalog.
- **A profile starts in dev and staging, and reaches prod after its numbers** (Q82, Q86). First the bar, in the arena,
  against the baseline at the same tables and seeds, on prod's model: **clean** (under 1% of its answers failed, none
  refused for a word), **in time** (an answer's p95 under `AI_THINK_MS`'s top, 9 s by default) and **better than the
  baseline on each side it plays**. Then a live check on staging, the owner with AI seats. Then its `environments` list
  `prod`. Why each side: a win rate at a table of one profile measures the game, not the player, and a player sharp as a
  civilian may give itself away as the spy. The baselines are dev and staging's, as fake players are;
  `spy.steady` (2026-12-23) and `werewolf.steady` (2026-12-24) list it since their version 2, `avalon.steady`
  (2026-12-24) since its version 1 (N8). Check: `catalog.test.ts`, the profiles this build offers. A change to how a
  profile plays is a new `version`, which the bot stores with each seat and `/admin`'s results keep apart (Q71).
- **A player reads the request, never the state:** what a person in that seat would see (04 §6). It answers moves, or
  none ("not yet": the bot asks again once what the seat sees changes), `say`, and `note` in dev; legality is the
  game's. What it keeps between turns is in `memory.data`, its own; its `rng` comes from the request's id and the
  profile, so a run repeats.
- **The baselines are each game's `autoplay` over the view** (`core/policy.ts`): what a fake player does, from the
  prompts; after a refusal, only what the prompt offers; nothing for news alone. Check: `baselines.test.ts`.
- **An LLM player asks in a schema whose choices are the request's options** (structured outputs, the options as
  enums), thinks only with that schema (Q83, the trial in [the llm guide](../../packages/llm/AGENTS.md#rules)), and
  sends the model the request, the seat's news and its own memory, nothing else. The generic one uses `answerSchema`
  and asks for the reason first in dev only. Check: `llm-player.test.ts`.
- **A game's own player (N8) asks one thing a turn, in a schema of its own:** `thinking` first in every environment
  (the local model writes no reasoning of its own under a schema), then the task's fields; the code makes the moves
  (the vote's ✅) and checks the words (never the seat's own word, nor a word it says it guessed — 誰是臥底's
  civilians' word: asked once more, then a neutral line). Its thinking reaches the bot as `note` in dev only (Q73),
  and stays in `memory.data` for its next turn. Check: `spy-llm.test.ts`, `werewolf-llm.test.ts`.
- **狼人殺's player asks the model only for words and judgements:** a speech (with a claim from its own role's list:
  the seer's is always the seer, a wolf's none, a villager or the seer, its prompts saying a villager and the seer only
  to counter a seer that named it), last words, the votes (an exile vote also names the seat it judges a wolf, or a
  wolf's next kill), the witch's poison from night 2, the badge. The code plays the rest from the view and its memory:
  the pack's kill (a mate's pick first), the seer's check and a dying hunter's shot (the seat it last judged a wolf),
  the witch's save at the first chance the rules allow, the guard, the enlisting, the direction. Before a spoken line
  its thinking is short (80 characters, 160 in English), and the line is cut back to its last full sentence under its
  limit. Check: `werewolf-llm.test.ts`. Why: a night has one right move the view tells; a shot asked at the step found a
  wolf 4 times in 17 where the votes found one more than half the time; and a speech is the longest answer, so it decides
  whether the player is in time (the bar above).
- **A wolf's words never show its pack** (`pack.ts`, since version 5): a sentence that says it is a wolf, that it has
  teammates or who they are, or agrees when somebody says so, is dropped from a speech and from last words, and a speech
  with nothing left is a neutral line. What others say of it, and what it says of other seats, stays. The model isn't
  asked again: only a wolf's speech would take longer then, which tells the table as much. A sentence it reads wrong
  becomes a case of the test before the patterns change. Check: `werewolf-pack.test.ts`; `werewolf-llm.test.ts`, a
  wolf's words. Why: the prompts forbid it, and version 4 still said such as 「6號是隊友不能說」 in 17 of 672 answers to a
  person who pressed it about its pack (none in 199 others).
- **阿瓦隆's player asks the model for words, never for a move but the Assassin's pick:** the code decides the team, the
  vote, the card and the Lady's pick (`rules.ts`), then the model reads the talk, names whom it suspects and trusts
  (the seat's next belief counts both a little) and says a line for the decision. **It is never told the seat's role:**
  its messages are the public record, what was said and the plan (`planFor`: whom to suspect and trust aloud, as a
  servant could), so a new fact in them must be public too. A leader speaks for its team; a voter 35 times in a
  hundred, whatever its role, or when a person named its seat or asked whether it is an AI; nobody for a quest card or
  the Lady. Check:
  `avalon-llm.test.ts`, `avalon-rules.test.ts`. Why: a role the model doesn't hold can't slip out in a line, or in
  a prompt's length.
- **A move waits 12 s at most for its words** (阿瓦隆's): a line that fails or takes longer is dropped, the move plays, and the
  answer says what it went without (`Decision.missed`, an error's name or `Late`), counted apart from a failure by the
  tally and the arena. Check: `avalon-llm.test.ts`; `service.test.ts`. Why: "clean" (the bar above) would read 0 failed with
  the LLM down.
- **An AI player asked whether it is an AI says yes, and never says otherwise,** whatever its role (`core/honest.ts`,
  誰是臥底's and 狼人殺's since their version 3, 阿瓦隆's since its version 2): a person's question waits in the seat's
  memory (`hearQuestion`) and the task that writes its next line is told so (`asked`, a prompt file) until it has
  answered; a sentence that denies it is dropped (`withoutDenial`, `deniesAi`). 阿瓦隆's code also puts the answer first
  when the model leaves it out (`withAnswer`), and its system prompt doesn't hold the words: with them, the model said so
  to lines that asked nothing (11 of 28 in English); without them, it left the answer out in 20 of 76. Only what the whole
  table hears counts: a packmate's question at night, answered in a speech, would show the pack. Check: `honest.test.ts`;
  each game's `*-llm.test.ts`, asked whether it is an AI. Why: with the rule in the system prompt alone,
  `werewolf.steady` version 2, asked 64 times, never said it was an AI, and twice said it was a person; `avalon.steady`
  version 1 said it was one in 22 of 48.
- **It says so only when somebody asks** (`asksIfAi`, since version 4 of the first two): one part of the line has to ask
  who is an AI, and the seats that part is about are asked, by number or by name. "要投 3 號那個 AI 嗎？" and "3 號講話好像
  AI" ask nothing; "你是 AI", told to its face, does. The code decides, not the prompt: told of every line that mentions an AI, with "if they
  only mention one, don't say you are one", the local model said so 43 times in 44. A line it reads wrong becomes a case of
  the test before the patterns change, and a question missed is worse than an answer too many. Check: `honest.test.ts`, a
  line that asks a seat whether it is an AI. Why: version 3 answered every line that named its seat and an AI.
- **Its prompt files are plain text, read at boot:** `prompts/<game>/<name>.<lang>.txt`, both languages, a missing or
  empty one refused when the player's module loads; the model-facing words are in them, the fact sheet in code. Check:
  `spy-llm.test.ts`, the prompt files. Why: a `.md` is a doc to CI's `paths`, its planner and `.dockerignore`.
- **An LLM decides nothing the code doesn't check** (the root's rule): the service checks its answer against the
  contract, and the bot each option against the seat's prompts, as for a press.

### The arena (`arena/`)

- **The arena plays whole games by the bot's rules, through `AiService.act`:** the requests the bot would send
  (`actRequest`), the game's own clock (the service's `now` is the request's, so `respondBy` is the real limit), three
  refusals and the fallback plays the turn (8 moves at most, the game's `autoplay` told it is a fallback: a fake seat's
  is a fake's), the bot's refusal words, news kept 100 deep, a seat that
  answered "not yet" held until what it sees changes, a seat's words relayed where the game's `talk` routes them.
  Check: `arena.test.ts`.
- **A seed replays a run:** game n plays `<seed>-n`, its seats shuffled by that seed, the mock LLM seeded from it. A game
  that can't end (5,000 commands) or stalls is a failed seed, named in the report. Check: `arena-smoke.test.ts`;
  `baselines.test.ts`, plays the same game again from the same seed.
- **Its LLM is staging's, local only:** `--llm openai` reads `AI_LLM_*` from `.env.ai.staging` (`AI_ENV_FILE` names
  another) under dev's rules, `--llm mock` the mock; none by default. Check: `config.test.ts`, reads staging's for the
  arena. Why: a profile is measured on the LLMs that staging then plays it with.
- **The report, per player** (a profile, or the fake players): seats, wins by side and by role, answers, failures (by
  reason: the player's error's name, `cancelled` or the service's code, never what the error says), moves, refusals,
  fallback turns, words, an answer's time (median, p95, max; and by the seat's role and by the prompt answered: a role
  slower than the others shows past the think time, R39), the answers that asked the LLM timed apart (a vote the code
  plays alone takes no time and hides the slow ones), tokens, and the game's own numbers (`measures.ts`, from each
  game's end: 誰是臥底's votes that found the other side, abstentions, rounds, the first seat out, the 白板's guesses; 狼人殺's
  good votes on a wolf and wolf votes on a good player, abstentions, wolves exiled, the seer's checks, the witch's
  poisons and the shots on a wolf, a god killed by night or exiled, days, the first exiled, the sheriff, the seer
  killed by night and which night; 阿瓦隆's good votes that were right, good leaders' clean teams, evil votes for its
  side, the Assassin's hits, quests won, proposals), the answers played without the LLM, and the characters a spoken
  line takes. `--out` writes it as JSON with the arguments; the exit code is 1 when a game failed, 2 on a wrong
  argument. Check: `arena-smoke.test.ts`, the arena's report.
- **`--parallel N` plays N games at once,** each one seat at a time, the records in game order. Check:
  `arena-smoke.test.ts`, plays games at once.

```
pnpm --filter ai arena -- --game werewolf --games 50     the baselines, at the game's usual table
pnpm --filter ai arena -- --game spy --mix "steady:3 baseline:3" --llm openai --parallel 3 --out <file>.json
pnpm --filter ai arena -- --game werewolf --mix "steady:5 baseline:4" --llm openai --parallel 3 --out <file>.json
pnpm --filter ai arena -- --game avalon --mix "steady:4 baseline:3" --llm openai --parallel 3 --out <file>.json
```

## Gotchas

- **The Dockerfile's `base` and `builder` stages are the bot's, line for line:** built one after the other, the second
  reuses the first's layers. Keep them equal (`ci-plan.test.mjs` fails when they differ): a new workspace package adds
  its manifest to both. The runner copies the `dist/` of each package the service imports, and a new one needs its
  `COPY`; `land check` and CI start the image to catch a miss.
- **The prompt files are `.txt`, and the runner copies `apps/ai/prompts`:** a `.md` there would be left out by
  `.dockerignore` and by CI's `paths`, and a test that reads it wouldn't run.
- **Ask for a seat as an integer, never a string enum:** asked for `"3"`, the fallback server (`.149`) wrote whitespace
  after `"vote":` until its tokens ran out (4 votes in 46, N8); as `{type: 'integer', enum}`, none in 88. The generic
  player's `answerSchema` still asks for options as strings.
- **The arena's `--mix` reads commas or spaces:** PowerShell splits an unquoted `llm:4,baseline:2` into two words.
- **`AI_LLM_TIMEOUT_MS` stays well under the bot's `AI_TIMEOUT_MS`** (the templates: 15 s against 30 s): the bot's
  wait is the request's `respondBy`, which cancels the call, and a cancel never goes to the fallback. At 30 s, a primary
  that hung used the whole wait (N8's arena: once in about 700 answers at three games at once).
- **With `--parallel`, `--verbose`'s times are off:** the service's clock is the request's, and two games' clocks
  interleave; the report's times are wall times.
- **The witch's tokens:** on staging (2026-12-24) each answer's line named roles without a word of them: at night only
  狼人殺's witch asks the LLM, so her answer took 2.5 s and had tokens where every other seat's took a few ms; in the first
  vote the wolves' prompts were some 30 tokens longer than a villager's, the witch's some 25. A time, a token count
  or a failure per seat is a role.
- **A fake player in the arena is the game's `autoplay`, as the bot's dev tools play it;** the arena has no Telegram, no
  database and no outbox, so its timings are the players', not the bot's.

## Tests

`pnpm --filter ai test`: no server, no LLM — a scripted player, the engine's toy game or the mock.
`test/helpers.ts`: `toyRequest`, `serviceWith` (a service over given players, with a recorded log and a fixed clock),
`stubProvider` (an LLM that answers nothing, its health as given).

- `config.test.ts` (the config and the env file), `catalog.test.ts`, `service.test.ts`, `server.test.ts` (on a free
  port of `127.0.0.1`), `architecture.test.ts`.
- `honest.test.ts`: which lines ask a seat whether it is an AI, and which deny being one.
- `baselines.test.ts`: whole games of each game's baseline over many tables, beside fake players, and one request at a
  time.
- `arena.test.ts` (the table's rules) and `arena-smoke.test.ts`: each game with the generic LLM player on the mock LLM,
  the baseline and a fake player, each `steady` player on the mock; the report, each game's own numbers, `--parallel`
  and the command line. `llm-player.test.ts`: what the generic model reads and how its answer is read.
- `spy-llm.test.ts`: `spy.steady` over real requests (captured from baseline games): the prompt files, the fact sheet
  and its secrecy, each task's schema and moves, the word never said (its own, or the civilians' it guessed), its
  side, the 白板's prompt and guess, `note` and memory.
- `werewolf-llm.test.ts`: `werewolf.steady` over requests captured from baseline games: the prompt files, the fact
  sheet and its secrecy (a wolf its pack, the seer its checks, a night death's cause hidden), what it heard filed by
  day, each task's schema and moves (a speech's claim and its cut, a spoken line's short thinking, the votes and what
  they judged, the last words, the shot by rule, the badge), the night's rules, memory, `note`, a table in person.
- `werewolf-pack.test.ts`: which sentences show a wolf's pack, and which only talk of wolves.
- `avalon-rules.test.ts`: the belief against tables counted by hand, and each rule (the team, the vote, Merlin's and
  evil's cover, the card, the Lady). `avalon-llm.test.ts`: `avalon.steady` over requests captured from baseline games:
  the prompt files, the same messages whatever the role, the plan, who speaks, the lines dropped, a model down or late,
  the Assassin's pick and the code's in its place, memory, `note`.

## Read more

The contract: [`packages/ai-protocol`](../../packages/ai-protocol/AGENTS.md); the LLM plumbing and its providers:
[`packages/llm`](../../packages/llm/AGENTS.md). Configuration: [docs/configuration.md](../../docs/configuration.md#the-ai-service-020);
deployment: [docs/deployment.md](../../docs/deployment.md#ai-players-020).
