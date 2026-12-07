# apps/ai — AGENTS.md

The AI service (0.2.0's N7): the process that plays the bot's AI seats. The bot sends it what a person in an AI seat
would see, as a request of the contract; it answers the seat's moves, and the bot decides what they do. It has no
token, no database and no Telegram: what it remembers is in memory. Read the root [`AGENTS.md`](../../AGENTS.md)
first, for its secrecy rules and its Words (an **AI player**, an **AI profile**, never "bot"), and the contract's guide,
[`packages/ai-protocol`](../../packages/ai-protocol/AGENTS.md) (Claude Code loads both with any file here). The bot's
side of AI seats: [`apps/bot/src/ai/`](../bot/src/ai/AGENTS.md). Design:
[04](../../.tasks/analysis/20261103_restructure-and-ai-players/04_ai-players.md).

## Map

```
src/index.ts       boot: env (.env.ai) → config → the LLM provider → the catalog → AiService → HTTP; the banner, the
                   LLM's model check and its probe every minute (/health)
src/config.ts      loadConfig: APP_ENV, AI_PORT (8091), AI_LLM_* (@boardless/llm's llmConfig)
src/env.ts         loadEnvFile: <root>/.env.ai or AI_ENV_FILE, never the bot's .env (the bot's env.ts, copied)
src/server.ts      Node's HTTP server: GET /v1/profiles, POST /v1/act, POST /v1/games/:id/end, GET /health
src/service.ts     AiService: one seat's answer (its player, its memory, respondBy, an id answered once), a game's end,
                   /health
src/profiles.ts    PROFILES, and the Catalog of those offered here
src/health-check.ts  the Docker probe        log.ts, build-info.ts
src/core/
  player.ts        AiPlayer, PlayerContext, Decision, CatalogEntry: what an AI player is
  memory.ts        Memories: per game and seat, the last 200 news, forgotten at the end or after a quiet day
  policy.ts        what the baselines share: the prompt that waits, a press, a pick then ✅, the moves after a refusal
  llm.ts           llmPlayer: the generic LLM player (the arena's for now): the request as two messages, the answer's
                   schema from its options
src/games/<game>/
  baseline.ts      <game>.baseline: the game's autoplay behind the contract, read from the seat's view
src/arena/
  run.ts           the arena's table: whole games by the bot's rules, its players asked through AiService
  players.ts       the games' tables and the arena's own LLM profiles (<game>.llm, dev only, never in the catalog)
  report.ts        the numbers per player        args.ts  the command line        cli.ts  its entry point
Dockerfile         the AI image: the bot's base and builder stages, its own prod-deps and runner
```

A new game's player goes in `src/games/<game>/`, its prompt files (N8) in `apps/ai/prompts/<game>/`
([the root's placement table](../../AGENTS.md#architecture)).

## Rules

A rule's "Check:" is a file in `test/` and the test, or its `describe`, that holds it.

### The process

- **Its own env, never the bot's:** `.env.ai` at the root (`AI_ENV_FILE` names another), and in Docker
  `.env.ai.staging` or `.env.ai.production`, which compose reads; the bot's token never reaches this process.
  `config.ts` reads `process.env` only, so a test never pours a file into its run. Check: `config.test.ts`,
  loadEnvFile.
- **Fail loud at boot:** an `APP_ENV` or `AI_PORT` it can't read, an `openai` LLM at an address that isn't local **in
  any environment**, the `mock` LLM in staging or prod, a URL without its model (`@boardless/llm`'s `llmConfig`). Check:
  `config.test.ts`, refuses a non-local openai at boot in every environment, and the mock in staging and prod.
- **Only its entry points build an LLM's clients:** `index.ts` (the service) and `arena/cli.ts` (the arena's `--llm`).
  Check: `architecture.test.ts`, builds an LLM's clients in its entry points only. Why: the tests never reach a server.
- **No app depends on another** (03 §10's rule 7, this app's own copy of the bot's), and nothing here imports grammY,
  SQLite or another app's file. Check: `architecture.test.ts`. Why: the bot and the service share packages only, and
  this test runs when `apps/ai` changes ([09 N3](../../.tasks/analysis/20261103_restructure-and-ai-players/09_implementation-plan.md)).
- **It listens on `127.0.0.1` in dev and on every interface in the container:** compose publishes its `/health` on
  `127.0.0.1:18092` (prod) or `:18093` (staging), and the bot reaches it on compose's network at
  `http://boardless-ai:8091`, which compose pins. Check: the image's boot in CI (`.github/scripts/image.sh`).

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
- **The log says ids, profiles, times and tokens; never a view, a prompt, a move, the LLM's words, a note or a role**
  (04 §8): `[act] <id> <profile>: answered in 812 ms, 1234+56 tokens`, `cancelled after …`, `failed (<the error's
  name>)`, `[end] <game>: forgotten`. Check: `service.test.ts`, carries the note in dev only, and never logs it, a say or
  a move; fails a player that throws, logging the error's name. Why: the owner reads the logs and plays.
- **`/health` is names and states:** the build, its Node (CI compares it with `.nvmrc`), `APP_ENV`, the LLM provider,
  each model and whether it answered at the last probe, the games it remembers; `degraded` while a configured LLM has
  no endpoint that answers — the profiles that need none still play, and the container stays healthy (its probe asks
  only that `/health` answers). Check:
  `service.test.ts`, names its build, Node, environment and LLMs.

### Profiles and players (`profiles.ts`, `core/`, `games/`)

- **A profile is offered where its `environments` list `APP_ENV`, and one that needs an LLM only with one;** the boot
  refuses an id that isn't `<game>.<name>` of its own game, a name over 30 characters (the bot carries it in a button),
  an id twice. Check: `catalog.test.ts`, Catalog.
- **A profile starts in dev and staging, and reaches prod after its numbers:** its arena numbers against the baseline on
  prod's model, then a live check on staging with friends (Q82, N8). The baselines are dev and staging's, as fake
  players are. Check: `catalog.test.ts`, the profiles this build offers. A change to how a profile plays is a new
  `version`, which the bot stores with each seat and `/admin`'s results keep apart (Q71).
- **A player reads the request, never the state:** what a person in that seat would see (04 §6). It answers moves, or
  none ("not yet": the bot asks again once what the seat sees changes), `say`, and `note` in dev; legality is the
  game's. What it keeps between turns is in `memory.data`, its own; its `rng` comes from the request's id and the
  profile, so a run repeats.
- **The baselines are each game's `autoplay` over the view** (`core/policy.ts`): what a fake player does, from the
  prompts; after a refusal, only what the prompt offers; nothing for news alone. Check: `baselines.test.ts`.
- **An LLM player asks with the request's options as the answer's schema** (`answerSchema`: structured outputs, the
  options as enums), thinks only with that schema (Q83, the trial in [the llm guide](../../packages/llm/AGENTS.md#rules)),
  asks for the reason first in dev only, and reads only moves, words and the reason. What it sends the model is the
  request and the seat's news, nothing else. Check: `llm-player.test.ts`.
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
- **Its LLM is the service's, local only:** `--llm openai` reads `AI_LLM_*` from `.env.ai` under dev's rules, `--llm
  mock` the mock; none by default.
- **The report, per player** (a profile, or the fake players): seats, wins by side and by role, answers, failures,
  moves, refusals, fallback turns, words, an answer's time (median, p95, max), tokens. `--out` writes it as JSON with the
  arguments; the exit code is 1 when a game failed, 2 on a wrong argument. Check: `arena-smoke.test.ts`, the arena's
  report.

```
pnpm ai:dev                                             the service in watch mode, on .env.ai (pnpm build first)
pnpm --filter ai arena -- --game werewolf --games 50     the baselines, at the game's usual table
pnpm --filter ai arena -- --game spy --mix llm:4,baseline:2 --llm openai --think --out <file>.json
```

## Gotchas

- **The Dockerfile's `base` and `builder` stages are the bot's, line for line:** built one after the other, the second
  reuses the first's layers. Keep them equal (CI warns when they drift): a new workspace package adds its manifest to
  both. The runner copies the `dist/` of each package the service imports, and a new one needs its `COPY`; CI boots the
  image to catch a miss.
- **`.dockerignore` leaves out every `**/*.md`:** prompt files under `apps/ai/prompts/` (N8) need a
  `!apps/ai/prompts/**` line, and a `COPY` in the runner.
- **The arena's `--mix` reads commas or spaces:** PowerShell splits an unquoted `llm:4,baseline:2` into two words.
- **A fake player in the arena is the game's `autoplay`, as the bot's dev tools play it;** the arena has no Telegram, no
  database and no outbox, so its timings are the players', not the bot's.

## Tests

`pnpm --filter ai test`: no server, no LLM — a scripted player, the engine's toy game or the mock.
`test/helpers.ts`: `toyRequest`, `serviceWith` (a service over given players, with a recorded log and a fixed clock),
`stubProvider` (an LLM that answers nothing, its health as given).

- `config.test.ts` (the config and the env file), `catalog.test.ts`, `service.test.ts`, `server.test.ts` (on a free
  port of `127.0.0.1`), `architecture.test.ts`.
- `baselines.test.ts`: whole games of each game's baseline over many tables, beside fake players, and one request at a
  time.
- `arena.test.ts` (the table's rules) and `arena-smoke.test.ts`: each game with the generic LLM player on the mock LLM,
  the baseline and a fake player; the report and the command line. `llm-player.test.ts`: what the model reads and how
  its answer is read.

## Read more

The contract: [`packages/ai-protocol`](../../packages/ai-protocol/AGENTS.md); the LLM plumbing and its providers:
[`packages/llm`](../../packages/llm/AGENTS.md). Configuration: [docs/configuration.md](../../docs/configuration.md#the-ai-service-020);
deployment: [docs/deployment.md](../../docs/deployment.md#ai-players-020). The design:
[04 §5–§13](../../.tasks/analysis/20261103_restructure-and-ai-players/04_ai-players.md), the plan's
[N7 and N8](../../.tasks/analysis/20261103_restructure-and-ai-players/09_implementation-plan.md).
