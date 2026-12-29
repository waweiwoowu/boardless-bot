# AGENTS.md

Contributor and agent guide for **Boardless**: the **canonical, tool-neutral** guide, holding the rules that cross
packages. Each app and package (the tree under "Architecture") has its own `AGENTS.md` with that package's rules only:
read it before changing a file there (Claude Code loads it by itself: each folder's `CLAUDE.md` imports it). People,
ownership and setup: [`CONTRIBUTING.md`](CONTRIBUTING.md); Claude Code's notes: [`CLAUDE.md`](CLAUDE.md). Operator docs live
in [`docs/`](docs/README.md). What `03 §5`, `Q50` or `S4` in a comment means: [below](#numbers-in-comments).

## What this is

**Boardless / 免帶桌遊** (`@BoardlessBot`) is a Telegram bot for party and social-deduction board games — **阿瓦隆**
(The Resistance: Avalon), **狼人殺** (Werewolf, Chinese ruleset) and **誰是臥底** (Who's the Spy), more later — played
**in person** or **online**, all in **private chats**: the host's `/new` returns a 4-digit table code, the others
`/join` it, and the bot deals roles, keeps every secret, runs votes, acts as Werewolf's **主持人** and records
statistics. An optional LLM supplies 誰是臥底 word pairs. Node 24 (pinned to the patch: "Things easy to get wrong") +
TypeScript (ESM), a pnpm workspace, one process with long polling, SQLite, Docker on the owner's PC.

## Where we are

**Status: [docs/status.md](docs/status.md)** — the release, what runs where, the gates, what comes next and what may come
later. How it got to `v0.3.0`: [docs/history.md](docs/history.md).

## Hard rules

- **`references/` is READ-ONLY and git-ignored — never modify anything under it, never import from it, never build
  against it.** It holds another live bot of the owner's, our template for infrastructure, conventions and process: what
  we take from it is copied into our own tree.
- **Secrets never enter git, docs, logs or chats:** any `.env*` file (the bot's `.env.staging` and `.env.production`,
  the AI service's `.env.ai.staging` and `.env.ai.production`), bot tokens, `data/` and database files. Only the
  `*.example` templates are committed. A token that leaks anywhere is revoked in @BotFather (`/revoke`) at once.
- **Nothing private enters git either, commit messages included:** the address or model name of an LLM server, a path on
  somebody's PC, a player's real name, Telegram id or words. What the bot needs of these is in the env files, and an
  example is made up (`http://192.168.1.10:8000/v1`, `local-chat`, 志明). Why: git keeps every version.
- **Identity is the Telegram `from.id`**, never a typed name; nicknames are display only. The owner is
  `OWNER_TELEGRAM_ID`; the host is a per-table role (P1).
- **Private chats only** ("Allow Groups" off in @BotFather). The bot stays silent in any group it is added to.
- **One bot token = one polling process** (a second one gets HTTP 409). Prod has its own token, and staging
  `@BoardlessTestBot`'s; another contributor registers a test bot of their own.

## Architecture

```
apps/bot           the process: grammY adapter (private chats only) → app router → TableService (lobby, seats, host
                   powers) → GameRunner.dispatch() (synchronous) → SQLite (event log, snapshots) → Outbox → Bot API
apps/ai            the AI service (N7): plays the bot's AI seats over HTTP, its profiles' players (the baselines, the
                   LLM players), the arena; no token, no database
packages/engine    game contract (decide / evolve / view / prompts / deadlines), seeded RNG, test kit,
                   speech turns, typed game commands, the content hook, the toy game
packages/game-avalon  阿瓦隆: pure rules + views + zh-TW/en screens
packages/game-werewolf 狼人殺: the bot as 主持人, the sheriff, the advanced roles, the same shape
packages/game-spy  誰是臥底: words dealt through the content hook, nobody told their side, the vote
packages/wordgen   誰是臥底 word pairs: the static list + the local LLMs' generator and pool
packages/llm       the LLM plumbing: FailoverLlm, the OpenAI SDK's clients, isLocalHost
packages/ai-protocol  the contract with the AI service (N6a): requests, answers, what an AI seat sees
```

The bot's layer map is in [`apps/bot/AGENTS.md`](apps/bot/AGENTS.md), the contract every game implements and how to
write one in [`packages/engine/AGENTS.md`](packages/engine/AGENTS.md). Key ideas: **pure game engines**; renderers only
ever see `view(state, seat)`; every action goes through one **synchronous** `dispatch()` (validate → append events →
commit), and messages go out **afterwards** through an outbox; open games are rebuilt from the **event log** at boot.

**Where new code goes:**

| It is… | It goes in |
|---|---|
| a process with its own image or launcher | `apps/<name>` |
| used by two processes, or by a process and a game | `packages/<name>`, named `@boardless/<name>` |
| a game | `packages/game-<id>` (rules, views, screens; its placeholders in `assets/`) |
| an AI player for a game (N6) | `apps/ai/src/games/<game>/`, its prompt in `apps/ai/prompts/<game>/` |
| the bot's side of AI seats (N6) | `apps/bot/src/ai/` |
| anything else in the bot | the folder of its kind ([the layer map](apps/bot/AGENTS.md#layer-map-after-n3)) |
| a new role | [many places](docs/adding-a-role.md), half of which neither the compiler nor a test asks for |
| a role picture | `art/<game>/roles/<role>/` |
| repo tooling | `scripts/<purpose>/`, as `.mjs` (it runs without an install; nothing typechecks it) |
| CI, or a new check | `.github/`, and [`land`'s gate](docs/development.md#ci), or the owner's pull requests never run it |
| a plan, what was decided, the proof that it works | the pull request, not a file. A rule that lasts goes in the guide that owns it, with its why |
| what comes next, an idea for later | a line in [`docs/status.md`](docs/status.md#next) |

**Words:** **the bot** is the Telegram process, never a player. A **player** fills a seat; a **person** is a
player with a Telegram account; a **fake player** is the dev tools' random one (🎲 from N6); an **AI player** is a seat
the AI service plays under an **AI profile** (🤖). In code, commits and the UI, "bot" never means a player.

## Build / test / format

Run from the repo root. `pnpm --filter` matches the **package name** (`bot`), not the directory. The full workflow:
[docs/development.md](docs/development.md).

```bash
pnpm install          # install all workspaces (compiles better-sqlite3's native addon)
pnpm build            # build packages → apps, before typecheck and the tests (the apps import the packages built)
pnpm typecheck        # tsc across workspaces, tests included
pnpm -r test          # every package's vitest suite (pnpm test is the same)
pnpm --filter bot exec vitest run test/<file>.test.ts   # one test file
pnpm --filter bot exec vitest run -t "<test name>"      # tests matching a name
pnpm format           # prettier --write .   (pnpm format:check = --check ., what the gate runs)
pnpm docs:check       # the Markdown's links, anchors and cited headings (in the gate; CI doesn't run it)
pnpm --filter ai arena -- --game werewolf   # AI players in whole games, no bot (its options: apps/ai/AGENTS.md)
pnpm env:check        # env files vs their *.example templates, by key name only
pnpm art:check        # the role pictures in art/ (or a delivery's folder) as the bot reads them; --list: every file
```

**To try a change, run it on staging:** `scripts\deploy\staging-up.bat` builds the working tree and runs it on the test
bot, with the dev tools on ([docs/development.md](docs/development.md#playing-a-test-table)). There is no dev server.
What each script does: [`scripts/README.md`](scripts/README.md). `.bat` files are **CRLF** (`.gitattributes` enforces
it); everything else is LF.

**Formatting:** run Prettier before finishing a change to any `.ts`/`.mjs`/`.json`/`.yml`. Markdown is ignored on
purpose (Prettier would pad every table). If `format:check` names a file you didn't touch, its copy has CRLF endings:
`pnpm format` fixes it.

**The gate** is **build + typecheck + test + Prettier** (no ESLint), plus **`pnpm docs:check`**. It is green before a
branch is pushed ([docs/development.md](docs/development.md#ci)):

- **The owner's branches: `land check`**, on the owner's PC. With everything committed,
  `node ../dev-kit/land/land.mjs check` runs the whole gate on the branch merged into GitHub's newest `main`, in a
  clean Linux container, and builds and starts both images (the bot's without a token, the AI service's without an LLM,
  the one reaching the other), in about a minute. Its last line, `PASS`, goes in the pull request, which gets no run on
  GitHub.
- **Anyone else's: the gate's commands, then CI** ([`ci.yml`](.github/workflows/ci.yml)) on the pull request: its job,
  `verify`, runs only what the changed files can affect (`.github/scripts/ci-plan.mjs`: docs start no run, but
  `docs/role-art.md` and `art/` do), never `pnpm docs:check`, and boots both images.

Nothing runs on GitHub after a merge.

## Environments

Two, both in Docker, each with its own token and database: **prod** on `@BoardlessBot`, and **staging**, the prod image
on the test bot, where every change is tried and every release rehearsed. `APP_ENV=dev` has no bot: the tests and the
arena run on it. [docs/configuration.md](docs/configuration.md), [docs/deployment.md](docs/deployment.md).

| Thing | Value |
|---|---|
| Production bot | `@BoardlessBot` (token in `.env.production` only) |
| Test bot | `@BoardlessTestBot` (token in `.env.staging` only) |
| `/health` | prod `http://127.0.0.1:18090/health`, staging `http://127.0.0.1:18091/health` — **not** 8080/18080/18081, which another bot already uses on the owner's PC. The AI service's (N7): prod `127.0.0.1:18092`, staging `127.0.0.1:18093`; the bot reaches it in compose at `http://boardless-ai:8091` |
| Inbound ports | none (long polling) |
| Database | `/data/boardless.db` (SQLite, WAL) in a volume: prod's `boardless-data`, staging's `boardless-data-staging`; nightly backups in `/data/backups` |
| Node | **24.24.0**, to the patch (where it is set and when it moves: [the rule](#things-easy-to-get-wrong)); the banner and `/health`'s `node` say which runs |
| LLM (誰是臥底's word generator, P6b) | **local only** ([the rule](#things-easy-to-get-wrong)): the owner's two servers, a primary and a fallback (Qwen3 on vLLM, thinking off: [`packages/llm`](packages/llm/AGENTS.md)), named in the env files only: `WORDGEN_LLM_*`; optional — unset = the static list only. The AI service's LLM players (N7–N8): the same servers, `AI_LLM_*` in its own `.env.ai*` |
| Docker | images `boardless-bot` and `boardless-ai`, one commit's two, each `:<version>-<sha>` (`:latest` = prod, `:previous` = the one before; a tagged build also by its tag, `boardless-bot:0.1.0-alpha.4`, for `scripts\deploy\docker-up.bat <name>`); compose project `boardless`; volume `boardless-data` (the bot's: the AI service keeps nothing) |

## Git workflow

Trunk-based (**not** GitFlow): **`main` is always releasable**, and work lands through short-lived, single-purpose
branches cut from an up-to-date `main`.

- **Branch names:** `feat/*`, `fix/*`, `hotfix/*`, `docs/*`, `chore/*`, `refactor/*`, `test/*`, `ci/*`, named after
  the change (`fix/avalon-vote-tie`).
- **Small pieces:** a pull request is the smallest change that works from start to end; a bigger piece of work is several,
  each of which leaves `main` releasable. An unrelated fix found on the way gets its own branch off `main`.
- **Commits:** [Conventional Commits](https://www.conventionalcommits.org), **no emojis**, imperative subject ≤ 72
  characters, a body that says why. Types: `feat fix docs chore refactor test ci build perf`. Scopes: `engine`,
  `avalon`, `werewolf`, `spy`, `games` (more than one), `wordgen`, `words`, `tables`, `runtime`, `transport`, `store`,
  `telegram`, `bot`, `dev`, `scripts`, `release`, `deps`, `guides` (the `AGENTS.md` and `CLAUDE.md` files), `agent`
  (`.claude/`), `ai`, `ai-protocol`, `llm`, `art`.
- **Pull requests:** to `main`, with the template, reviewed by a person (the other contributor; the owner while they work
  alone) and merged by its author, a person, after `land check`'s `PASS` (the owner's) or a green `verify` (anyone
  else's): a merge commit, never a squash or a rebase (GitHub has both switched off here), so each one's commits stay
  readable ([CONTRIBUTING.md](CONTRIBUTING.md)).

### What a session may do with git: the standing grant

A session **may always** work on a branch of its own: create it from an up-to-date `main`, commit on it, merge its own
sub-branches into it, push it and open its pull request when it hands over, and push again after the changes a review
asks for. On the owner's PC it may also start and stop staging (`scripts\deploy\staging-up.bat`) while no table is open
there (`tables` in its `/health`), and delete staging's database when a newer build's migration keeps the one it tries
from starting ([when and how](docs/development.md#the-database)). It needs no permission in the prompt. It may **never**:
commit to, merge into or push `main` (its one move there is `git pull --ff-only`); create or push a tag; publish a GitHub
release; merge a pull request; force-push; skip a hook; amend a pushed commit; rewrite history; delete a remote branch;
change a setting on GitHub; deploy to prod (`scripts\deploy\docker-up.bat`, `docker compose`); delete any other database,
or staging's for another reason; or commit a secret (`.env*`, a token, `data/`). Those stay with people even when a
prompt asks for one — a pull request's author merges it, the rest is the owner's ([CONTRIBUTING.md](CONTRIBUTING.md)) —
and the session prints the command for them.
In Claude Code the git guard and `.claude/settings.json`'s deny rules block them
([docs/development.md](docs/development.md#the-git-guard)); neither is a lock: the reviewer is the last word.

**The trigger:** a change the person describes, a line of [status.md's Next](docs/status.md#next), or `release vX.Y.Z`
(its branch and steps: [docs/releasing.md](docs/releasing.md)). The session then:

1. **Reads** the code the change is about, and the guide of every package it will touch.
2. **Checks the live git state** (`git status`, `git log --oneline`) at every turn, before each commit and before
   saying what is committed, and **starts from the remote**: `git fetch --prune origin`; on `main`, or on an earlier
   branch once `git branch --merged origin/main` lists it: `git switch main`, `git pull --ff-only origin main`,
   `git branch -d <that branch>`; on this change's branch with work left: it stays, and merges `origin/main` in if it
   moved; anything else (an earlier branch not merged yet, work it didn't make, someone else's branch): it reports and
   stops.
3. **Takes a branch of its own,** `type/slug` from `main`, one for each pull request.
4. **Commits as it goes:** one concern a commit (a move never shares a commit with a rewording), files staged by path,
   the gate green first (`pnpm build`, `pnpm typecheck`, `pnpm -r test`, `pnpm format:check`, `pnpm docs:check`, each
   exit code read).
5. **Updates the records** on the same branch: `CHANGELOG.md`'s `[Unreleased]`, `docs/status.md` (a line of Next that is
   done goes, a fact that changed is read again), and every doc or guide the change made wrong.
6. **Ends every turn** with the live state (the branch, its commits ahead of `origin/main`, anything uncommitted) and
   what the person it works for does next, as numbered steps, the last one the next prompt.
7. **Hands over** a finished branch: runs [the gate](#build--test--format) on it once more (on the owner's PC
   `land check`, which merges it into the newest `main` by itself; elsewhere the commands, with `origin/main` merged in
   if it moved); once it is green, pushes the branch (`git push -u origin <branch>`) and opens the pull request:
   `gh pr create --base main --head <branch> --title "…" --body-file <file>`, the description a file in its scratchpad,
   with plain paths, not relative links (a pull request doesn't resolve them). People then review, merge and deploy.

A pull request's description has the template's five parts: **summary**, with what was decided on the way; **commits**;
**verification** (`land check`'s last line, what else ran, what did not and why); **what the deploy needs** (a migration,
an env key, an image, or nothing); **what is left**. A session's commits keep their `Co-Authored-By` trailer.

## Versioning & releases

SemVer with **one shared version string** in every `package.json` (the cycle's: [docs/status.md](docs/status.md)),
tags `vX.Y.Z` on `main`, an `-alpha.N` pre-release for a build of the cycle worth deploying, and one root
[`CHANGELOG.md`](CHANGELOG.md) whose `[Unreleased]` **every PR adds to**. The tags' meanings, the cycle's milestones and
the **`release vX.Y.Z`** procedure: [docs/releasing.md](docs/releasing.md).

## Numbers in comments

Comments, guides and commits cite the plans the bot was built from, up to `v0.3.0`: folders of numbered files, which the
owner keeps and which are not published.

| It says | It means |
|---|---|
| `03 §5` | a plan's file, and its section. The plan is the one named beside it or at the top of the file (`20261225's 03`, `0.2.0's 04`), else the one about its subject: `20261103` for AI players, `20261012` for role pictures, `20261225` for a game's card, `20261002`, the first plan, for the rest |
| `P6b`, `N8`, `U3` | a phase of the plan of `0.1.0` (`20261002`), `0.2.0` (`20261103`), `0.3.0` (`20261225`) |
| `Q50`, `R26` | a decision, a risk. Another letter (`D10`, `F12`) is a list of one plan or review |
| `S1` to `S8` | the secrecy rules below, still in force |

**The rule stands where the number is;** the plan only says how it came to be, so nobody needs one to work here. **New
text cites none of them, and no folder is added:** [the table above](#architecture) says where a plan and its reasons go
now.

**The secrecy rules.** S1: a UI gets views only. S2: the view of everything exists only once there is an outcome. S3: what
a seat is told comes from its own views. S4: the same screen for every role. S5: no secret in a message's text, only in
👁; a role's picture comes blurred and can't be forwarded. S6: logs mask secrets. S7: nobody sees the seed. S8: who played
which of Avalon's quest cards is told to nobody, ever.

## Things easy to get wrong

The rules that cross packages, each a sentence, its check and why. A rule of one package lives in that package's guide
only: the bot's runtime, tables, Telegram and store in `apps/bot`'s; the game contract and the UI half in
`packages/engine`'s; each game's secrets in its own.

- **Secrets reach a chat only through `view(state, seat)`.** A game's UI receives views, never the state or an event:
  announcements come from a seat's view before and after a dispatch, and the omniscient view exists only once a game
  has an outcome. Why: the views are the secrecy the property tests prove.
- **No secret is ever in a message's text.** A role, what it knows, a Lady result, the evil team: only in the 👁 popup,
  which closes on OK. Why: a spoiler once tapped stays open on a phone.
- **The card is public:** a seat's own secret never goes on its game card, which a neighbour may read. What a phone shows
  beyond the views — alerts, the host's buttons, log lines — is in the engine's "Look past the views".
- **Same screen for everyone** where alignment could leak: the same buttons, words and toasts for every role; a refused
  pick is a secret popup, never a missing button; a game's first page alike, and 🖼 with `protect_content`. Each game's
  guide says how (Avalon's quest, Werewolf's night, death step and ⚡ 發動技能, 誰是臥底's card).
- **Mask secrets in logs** — the owner plays too. A dispatch logs event types, never payloads; a game button's choice
  (`v:4821:37:*`) and text typed at a playing table or at any online table are masked; a rejection a game marks
  `secret` isn't logged at all. **The event types a seat's dispatch appends are logged with its seat**, so neither they
  nor a system move's event count may name a role (Werewolf's guide: one `NightMove`, `DefaultsApplied`,
  `AbilityOpened`, `Aimed`). **An AI seat's time, tokens, failures or number of requests name one too:** neither
  process logs them by seat where they could; a game's totals come at its end.
- **`dispatch()` is synchronous:** no `await` between reading state and committing its events. **Every message leaves
  through the outbox, after the commit** ("commit, then send"): never the Bot API from a handler or a service, but for
  a button's answer, which comes from the dispatch result. **Never await network or LLM work in a grammY handler.**
  Why: updates are processed one at a time.
- **Every button carries a step token**, and a press only picks an option the seat is offered now: the action never
  comes from the button. A game's step moves **only at a phase change**; a stale press gets a popup, never an action.
- **Rules live only in each game's `decide()`.** The UI may hide an illegal button but never decides legality.
- **The dependency rules are a test** (`apps/bot/test/architecture.test.ts`): a game package imports
  `@boardless/engine` and `zod` only (and `node:url` to name its `assets/`); `packages/ai-protocol` zod and the
  engine's types; no app depends on another; inside the bot, grammY, SQL and `copy/` keep to their folders. Change the
  rule in the test, with a reason, never the code around it. Why: they let two people's pull requests pass each other.
- **Callback namespaces `h`, `pk`, `n`, `l`, `j`, `r`, `rs`, `ad`, `nm`, `dv`, `wp`, `ai` and `st` are the bot's own**
  (table actions, the 👁 peek, 🎲 開新桌's page, `/lang`, a public table from `/join`, `/rules`, a result's 📜, the owner's
  `/admin`, `/name`'s ✏️, the owner's dev buttons, 👍/👎 for a word pair, the host's AI players, the start buttons); a
  game prompt's `ns` must be another one, and the runtime refuses it otherwise (Avalon's Lady of the Lake is `ld`, not
  `l`). Each game's guide lists its own.
- **The apps import the workspace packages built** (`dist/`): `pnpm build` before `typecheck` or the tests, and again
  after changing a package. The arena and the golden transcripts run the last build too.
- **Golden transcripts change only on purpose** (`apps/bot/test/transcripts/`): after an intended change,
  `UPDATE_GOLDEN=1 pnpm --filter bot exec vitest run test/transcripts.test.ts`, then review the diff like code. Why: it
  is every message every player got.
- **An LLM never decides game state.** It supplies 誰是臥底's word pairs, which code validates, and an AI player's
  moves, which the bot checks as a press; games run from the pool or the static list when it is down, and an AI seat's
  fallback plays its turn. **The LLMs are local only** (Q50; Q69 for AI players): each process's `loadConfig` refuses a
  base URL that isn't a local address, in every environment, so no prompt, a table's custom theme included, leaves the
  network; only the entry points build their clients (the bot's `index.ts`, the AI service's and its arena's), so the
  tests never reach one. **Never log a word an LLM wrote, nor a theme, nor what an AI seat saw.**
- **Table talk is relayed, never stored or logged** (04 §8): at an online table, text a seated player sends that the
  game doesn't read goes to the others the game's `talk` names. In person, people talk out loud.
- **Dev-only features** (fake players, `/dev`, the toy game, the owner's 🎭, 矛盾 and 🔮) run on staging and in the tests,
  and are structurally absent in prod, behind two independent guards (`buildCore` doesn't build them, `loadConfig`
  refuses `DEV_FAKE_PLAYERS=true`); a game honours them only through its contract. A person's role is never on another
  chat's screen, dev or not.
- **A test that reads a file outside its own package is registered in CI's planner** (`TEST_INPUTS` in
  `.github/scripts/ci-plan.mjs`), and Markdown a test reads is let back into `ci.yml`'s `paths` filter. Why: CI tests
  a change's packages and their dependents, from the manifests; nothing else tells it that `role-art.test.ts` reads
  `art/` and `docs/role-art.md`, so unregistered, the test doesn't run when only that file changes.
- **The Node is pinned to the patch, in three places that move together:** `.nvmrc` (CI's), the `FROM` lines of both
  Dockerfiles, `apps/bot/Dockerfile`'s and `apps/ai/Dockerfile`'s (`node:24.24.0-trixie-slim`, two each), and `engines`
  in `package.json` when the minimum moves (`>=24.22.1`; `.npmrc`'s `engine-strict` makes pnpm refuse an older Node).
  Check: `land check` and CI start both images and fail when a `/health` says a `node` other than `.nvmrc`'s. Bump the
  pin at each Node security release (both launchers end with a `[node]` line that says when one is out); never install "the
  LTS" ([docs/development.md](docs/development.md)). The launchers build with `--pull`: a copy of a tag in the local
  image store beats Docker Hub's.
- **Role pictures: the folder is the role** (`art/<game>/roles/<role>/`; [docs/role-art.md](docs/role-art.md)). Check:
  look at every delivery with `pnpm art:check --list`. Why: a picture in the wrong folder shows a player the wrong role,
  and nothing in code can catch it. The folders are in git, the pictures are not (Q78 B); a seat's picture is never
  logged, since its path holds its role; a new role takes its reserved id (each game's `RESERVED_ROLES`).
