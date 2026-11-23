# AGENTS.md

Contributor and agent guide for **Boardless**: the **canonical, tool-neutral** guide, holding the rules that cross
packages. Each app and package has its own `AGENTS.md` with the rules of that package only
([`apps/bot`](apps/bot/AGENTS.md), [`packages/engine`](packages/engine/AGENTS.md),
[`packages/game-avalon`](packages/game-avalon/AGENTS.md), [`packages/game-werewolf`](packages/game-werewolf/AGENTS.md),
[`packages/game-spy`](packages/game-spy/AGENTS.md), [`packages/wordgen`](packages/wordgen/AGENTS.md),
[`packages/llm`](packages/llm/AGENTS.md)): read it before
changing a file there (Claude Code loads it by itself: each folder's `CLAUDE.md` imports it). Who owns what, how a
change gets in and how to set up: [`CONTRIBUTING.md`](CONTRIBUTING.md). [`CLAUDE.md`](CLAUDE.md) adds Claude Code's
harness notes. Operator docs live in [`docs/`](docs/README.md); design rationale in
[`.tasks/analysis/`](.tasks/analysis/).

## What this is

**Boardless / 免帶桌遊** (`@BoardlessBot`) is a Telegram bot for party and social-deduction board games — **阿瓦隆**
(The Resistance: Avalon), **狼人殺** (Werewolf, Chinese ruleset) and **誰是臥底** (Who's the Spy), more later —
played **in person** (on a trip, without the box) or **online**. Everything happens in **private chats**: the host's
`/new` returns a 4-digit table code, the others `/join` it, and the bot deals roles, keeps every secret, runs votes,
acts as the **主持人** for Werewolf and records statistics. An optional LLM supplies 誰是臥底 word pairs.

Node 24 (pinned to 24.22.2: `.nvmrc`, the Dockerfile) + TypeScript (ESM), pnpm workspace, one running process with
long polling, SQLite, Docker on the owner's PC.

## Where we are

**`v0.1.0` is the current release** (2026-11-02, [release notes](docs/release-notes/v0.1.0.md)): 阿瓦隆, 狼人殺 and
誰是臥底, in person or online, with statistics, role pictures, staging and the operations to run it. **The `0.2.0` cycle
is open** (every `package.json` reads `0.2.0`): the console retired (N1) and the guides set for two contributors —
the owner and a friend who builds AI players (N2, [CONTRIBUTING.md](CONTRIBUTING.md)) — the layout grouped (N3),
the two big classes split into parts (N4), the views checked and in their own modules and `@boardless/llm` (N5);
**`v0.2.0-alpha.1`**, in prod since 2026-11-04, is that restructure; then **AI players** in their own service, `apps/ai`
([the plan](.tasks/analysis/20261103_restructure-and-ai-players/09_implementation-plan.md), phases N6–N8). **Still open
from 0.1.0:** online 阿瓦隆 and 狼人殺 with a table of people and Q6's confirmation in a real game; real role art (白痴 not
drawn yet); the friends' check of their notes; H4–H6 and H9 (P7's checks); Q34–Q35 (the dev tools). How it got here:
[docs/history.md](docs/history.md). A phase's PR updates this paragraph and adds its own to the history.

## Hard rules

- **`references/` is READ-ONLY and git-ignored — never modify anything under it, never import from it, never build
  against it.** `references/another-bot` is the owner's live bot and our template for infrastructure,
  conventions and process: copy what the reuse map
  ([01 §7](.tasks/analysis/20261002_party-game-telegram-bot/01_reference-project-analysis.md)) says into our own tree.
- **Secrets never enter git, docs, logs or chats:** `.env`, `.env.production`, `.env.staging`, bot tokens, `data/`
  and database files. Only the `*.example` templates are committed. A token that leaks anywhere is revoked in
  @BotFather (`/revoke`) at once.
- **Identity is the Telegram `from.id`**, never a typed name; nicknames are display only. The owner is
  `OWNER_TELEGRAM_ID`; the host is a per-table role (P1).
- **Private chats only** ("Allow Groups" off in @BotFather). The bot stays silent in any group it is added to.
- **One bot token = one polling process** (a second one gets HTTP 409). Prod has its own token; the owner's dev and
  staging share `@BoardlessTestBot` and take turns; another contributor registers a test bot of their own.

## Architecture

```
apps/bot           the process: grammY adapter (private chats only) → app router → TableService (lobby, seats, host
                   powers) → GameRunner.dispatch() (synchronous) → SQLite (event log, snapshots) → Outbox → Bot API
packages/engine    game contract (decide / evolve / view / prompts / deadlines), seeded RNG, test kit,
                   speech turns (P4), typed game commands (P5), the content hook (P6), the toy game ✅ P1
packages/game-avalon  阿瓦隆: pure rules + views + zh-TW/en screens, 05's whole MVP                  ✅ P2
packages/game-werewolf 狼人殺: the bot as 主持人, the sheriff, the advanced roles, the same shape    ✅ P4–P5
packages/game-spy  誰是臥底: words dealt through the content hook, nobody told their side, the vote   ✅ P6a
packages/wordgen   誰是臥底 word pairs: the static list (6a) + the local LLMs' generator and pool (6b)  ✅ P6a–P6b
packages/llm       the LLM plumbing: FailoverLlm, the OpenAI SDK's clients, isLocalHost (local only)   ✅ N5
```

The layer map — what each folder of `apps/bot` holds — is in [`apps/bot/AGENTS.md`](apps/bot/AGENTS.md); the contract
every game implements, and how to write one, in [`packages/engine/AGENTS.md`](packages/engine/AGENTS.md); each game's
invariants in its own guide ([阿瓦隆](packages/game-avalon/AGENTS.md), [狼人殺](packages/game-werewolf/AGENTS.md),
[誰是臥底](packages/game-spy/AGENTS.md)); the word list and the LLM side in
[`packages/wordgen/AGENTS.md`](packages/wordgen/AGENTS.md); the target design in
[03](.tasks/analysis/20261002_party-game-telegram-bot/03_target-architecture.md).

Key ideas: **pure game engines**; renderers only ever see `view(state, seat)`; every action goes through one
**synchronous** `dispatch()` (validate → append events → commit), and messages go out **afterwards** through an
outbox; open games are rebuilt from the **event log** at boot.

**Where new code goes** (0.2.0's [03 §9](.tasks/analysis/20261103_restructure-and-ai-players/03_names-and-layout.md)):

| It is… | It goes in |
|---|---|
| a process with its own image or launcher | `apps/<name>` |
| used by two processes, or by a process and a game | `packages/<name>`, named `@boardless/<name>` |
| a game | `packages/game-<id>` (rules, views, screens; its placeholders in `assets/`) |
| an AI player for a game (N6) | `apps/ai/src/games/<game>/`, its prompt in `apps/ai/prompts/<game>/` |
| the bot's side of AI seats (N6) | `apps/bot/src/ai/` |
| anything else in the bot | the folder of its kind ([the layer map](apps/bot/AGENTS.md#layer-map-after-n3)) |
| a role picture | `art/<game>/roles/<role>/` |
| repo tooling | `scripts/<purpose>/` (`.ts` typechecked; `.mjs` for what runs before `pnpm install`) |
| CI | `.github/` |
| a design or a plan | `.tasks/analysis/<date>_<slug>/` |

**Words** (03 §3): **the bot** is the Telegram process, never a player. A **player** fills a seat; a **person** is a
player with a Telegram account; a **fake player** is the dev tools' random one (🎲 from N6); an **AI player** is a seat
the AI service plays under an **AI profile** (🤖). In code, commits and the UI, "bot" never means a player.

## Build / test / format

Run from the repo root. `pnpm --filter` matches the **package name** (`bot`), not the directory. The full workflow:
[docs/development.md](docs/development.md).

```bash
pnpm install          # install all workspaces (compiles better-sqlite3's native addon)
pnpm build            # build packages → apps (the apps import the packages built: build before typecheck/test)
pnpm typecheck        # tsc across workspaces, tests and scripts/ included
pnpm -r test          # every package's vitest suite (pnpm test is the same)
pnpm --filter bot exec vitest run test/<file>.test.ts   # one test file
pnpm --filter bot exec vitest run -t "<test name>"      # tests matching a name
pnpm format           # prettier --write .   (pnpm format:check = --check ., what CI runs)
pnpm docs:check       # the Markdown's links, anchors and cited headings (local only: CI doesn't run it)
pnpm dev              # the bot in watch mode on the test bot (scripts\dev\dev.bat checks .env and builds first)
pnpm env:check        # env files vs their *.example templates, by key name only
pnpm db:reset         # wipe the DEV database (refuses staging/prod; --dry-run lists the files)
pnpm stats:rebuild    # recompute every finished game's statistics from its event log
pnpm art:check        # the role pictures in art/ (or a delivery's folder) as the bot reads them; --list: every file
```

**Windows scripts** ([`scripts/`](scripts/README.md), by purpose): `scripts\dev\dev.bat` (checks `.env`, builds the
workspace packages, runs `pnpm dev` with live logs), `scripts\deploy\docker-up.bat` (builds
`boardless-bot:<version>-<sha>` and deploys it as `:latest`, keeping the outgoing image as `:previous`;
`docker-up.bat <tag>` deploys an existing image, `docker-up.bat previous` rolls back) and
`scripts\deploy\staging-up.bat` (builds `boardless-bot:candidate`, also `<version>-<sha>`, and runs it on the test bot
as project `boardless-staging`; refuses while the dev bot runs). `node scripts\deploy\image-tag.mjs` prints the build
tag. `.bat` files are **CRLF** (`.gitattributes` enforces it); everything else is LF.

**Formatting:** run Prettier before finishing a change to any `.ts`/`.mjs`/`.json`/`.yml`. Markdown and `.tasks/` are
ignored on purpose (Prettier would pad every table). If `format:check` names a file you didn't touch, its copy has CRLF
endings: `pnpm format` fixes it.

There is no ESLint: the gate is **typecheck + test + Prettier**, and **CI** ([`.github/workflows/ci.yml`](.github/workflows/ci.yml))
runs it on every pull request and every push to `main`, plus a Docker build of the image that it boots once without a
token to check `/health`. One job, `verify`, whose first step (`.github/scripts/ci-plan.mjs`) plans the run from the
changed files: docs start no run (but `docs/role-art.md` and `art/`, which a test reads), a change checks the packages
it can affect, and a merge whose tree its pull request's run verified isn't checked again, so wait for that run before
merging. Run the gate locally before pushing, with **`pnpm docs:check`**, which CI leaves to you: a docs-only change
starts no run. Details: [docs/development.md](docs/development.md#ci).

## Environments

Separate databases and tokens: **dev** runs on the host, on a test bot (`.env`, `./data`); **prod** in Docker on
`@BoardlessBot` (`.env.production`, the `boardless-data` volume); **staging** (since P7) is the prod image on the test
bot (`.env.staging`), where every release is rehearsed. [docs/configuration.md](docs/configuration.md),
[docs/deployment.md](docs/deployment.md).

| Thing | Value |
|---|---|
| Production bot | `@BoardlessBot` (token in `.env.production` only) |
| Test bot | `@BoardlessTestBot` (the owner's dev and staging; token in `.env`) |
| `/health` | dev `http://localhost:8090/health` (loopback only), prod `http://127.0.0.1:18090/health`, staging `127.0.0.1:18091` — **not** 8080/18080/18081, which another bot already uses on the owner's PC |
| Inbound ports | none (long polling) |
| Database | `DATA_DIR/boardless.db` (SQLite, WAL): dev `.\data\`, prod the `boardless-data` volume at `/data`; nightly backups in `DATA_DIR/backups` |
| Node | **24.22.2**, to the patch: `.nvmrc` (CI), both `FROM` lines of `apps/bot/Dockerfile`, at or above `engines` (`>=24.22.1`, refused below by `.npmrc`'s `engine-strict`); the banner and `/health`'s `node` say which runs ([20261030_runtime-cves](.tasks/analysis/20261030_runtime-cves/00_overview.md)) |
| LLM (誰是臥底's word generator, P6b) | **local only** (Q50): primary `http://192.168.1.10:8000/v1` (`.150` when Q50 was decided; every boot banner since 2026-10-17 names `.152`), fallback `http://192.168.1.11:8000/v1`, both `local-chat` (Qwen3 on vLLM, thinking off); `WORDGEN_LLM_*`; optional — unset = the static list only |
| Docker | image `boardless-bot:<version>-<sha>` (`:latest` = prod, `:previous` = the image before the last deploy), each tagged build also named by its tag (`boardless-bot:0.1.0-alpha.4`) so `scripts\deploy\docker-up.bat <name>` redeploys it; compose project `boardless`; volume `boardless-data` |

## Git workflow

Trunk-based (**not** GitFlow): **`main` is always releasable**, and work lands through short-lived, single-purpose
branches cut from an up-to-date `main`.

- **Branch names:** `feat/*`, `fix/*`, `hotfix/*`, `docs/*`, `chore/*`, `refactor/*`, `test/*`, `ci/*`, named after
  the change (`fix/avalon-vote-tie`).
- **Phases:** each plan phase runs on one branch, named in its plan (`feat/p2-avalon`, `chore/retire-console`, …).
  Each logical step is its own commit; the branch merges into `main` at the phase's exit (gate green, docs and
  `CHANGELOG.md` updated, playtest notes recorded). An unrelated fix found mid-phase gets its own branch off `main`.
- **Commits:** [Conventional Commits](https://www.conventionalcommits.org), **no emojis**, imperative subject ≤ 72
  characters, a body that says why. Types: `feat fix docs chore refactor test ci build perf`. Scopes: `engine`,
  `avalon`, `werewolf`, `spy`, `games` (more than one), `wordgen`, `words`, `tables`, `runtime`, `transport`, `store`,
  `telegram`, `bot`, `dev`, `scripts`, `analysis`, `release`, `deps`, `guides` (the `AGENTS.md` and `CLAUDE.md` files),
  `agent` (`.claude/`), and for 0.2.0's AI players `ai`, `ai-protocol`, `llm`, `art`.
- **Pull requests:** to `main`, with the template, reviewed by the other contributor and merged by its author, a
  person, after a green `verify`: a merge commit, never a squash or a rebase (GitHub has both switched off here), so
  each phase's commits stay readable ([CONTRIBUTING.md](CONTRIBUTING.md)).

### What a session may do with git: the standing grant

A session **may always** work on a branch of its own: create it from an up-to-date `main`, commit on it, merge its own
sub-branches into it, and push it when it hands over and after the changes a review asks for. It needs no permission in
the prompt. It may **never**: commit to, merge into or push `main` (its one move there is `git pull --ff-only`); create
or push a tag; publish a GitHub release; merge a pull request; force-push; skip a hook; amend a pushed commit; rewrite
history; delete a remote branch; change a setting on GitHub; deploy (`scripts\deploy\`, `docker compose`); or commit a
secret (`.env*`, a token, `data/`). Those stay with people, even when a prompt asks for one: a pull request is merged by
its author, the rest is the owner's ([CONTRIBUTING.md](CONTRIBUTING.md)); the session prints the command for them to
run. In Claude Code, the git guard and the deny rules in `.claude/settings.json` block them
([docs/development.md](docs/development.md#the-git-guard)); neither is a lock, and the reviewer is the last word.

**The trigger:** `proceed with <phase> in <plan file>`, a described fix, or `release vX.Y.Z` (its branch and steps:
[docs/releasing.md](docs/releasing.md)). The session then:

1. **Reads** the phase, the plan's overview, and the guide of every package it will touch.
2. **Checks the live git state** (`git status`, `git log --oneline`) at every turn, before each commit and before
   saying what is committed, and **starts from the remote**: `git fetch --prune origin`; on `main`, or on an earlier
   phase's or fix's branch once `git branch --merged origin/main` lists it: `git switch main`, `git pull --ff-only
   origin main`, `git branch -d <that branch>`; on this phase's branch with work left: it stays, and merges
   `origin/main` in if it moved; anything else (an earlier branch not merged yet, work it didn't make, someone else's
   branch): it reports and stops.
3. **Takes the branch** the plan names for the phase (`type/slug`, from `main`); a described fix gets its own. An
   umbrella with sub-branches only when the plan names one, each sub-branch merged into it with `git merge --no-ff`.
4. **Commits as it goes:** one concern a commit (a move never shares a commit with a rewording), files staged by path,
   the gate green first (`pnpm build`, `pnpm typecheck`, `pnpm -r test`, `pnpm format:check`, `pnpm docs:check`, each
   exit code read).
5. **Updates the records** on the same branch: the plan's phase, `CHANGELOG.md`'s `[Unreleased]`, "Where we are" if
   something it says changed, and every doc or guide the change made wrong.
6. **Ends every turn** with the live state (the branch, its commits ahead of `origin/main`, anything uncommitted) and
   what the person it works for does next, as numbered steps, the last one the next prompt.
7. **Hands over** a finished branch: `git fetch origin`, and if `origin/main` moved, merges it in and runs the gate
   again; pushes the branch (`git push -u origin <branch>`); prints the pull request's title and description in two
   fenced blocks, the description with plain paths, not relative links (a pull request doesn't resolve them); saves the
   description to a file; and gives the one command that opens the pull request, `gh pr create --base main --head
   <branch> --title "…" --body-file <the file's full path>`. People then review, merge and deploy.

A pull request's description has five parts, the template's headings: **summary; commits; verification** (what ran,
what did not and why); **what the deploy needs** (a migration, an env key, an image, or nothing); **what is left**. An
umbrella keeps one `--no-ff` merge per sub-branch, as `main` keeps one merge commit per pull request, so each step's
commits stay readable. A session's commits keep their `Co-Authored-By` trailer.

## Versioning & releases

SemVer with **one shared version string** in every `package.json` (`0.2.0` through this cycle; `v0.1.0` is the current
release), tags `vX.Y.Z` on `main`, an `-alpha.N` pre-release at the end of each plan phase, and one root
[`CHANGELOG.md`](CHANGELOG.md) whose `[Unreleased]` **every PR adds to**. The tags' meanings, the cycle's milestones and
the **`release vX.Y.Z`** procedure: [docs/releasing.md](docs/releasing.md).

## Analysis folders

Design lives in dated folders under `.tasks/analysis/` (`YYYYMMDD_<slug>/`, numbered files, `00_overview.md` first).
**Keep the active one current while its phases are implemented:** mark phases done, record deviations and decisions; a
new initiative gets a new folder, from [the template](.tasks/analysis/_template/README.md). **Each folder numbers its
own decisions (Q1, Q2…) and risks (R1, R2…)** in its decisions file; from outside it, cite one with the folder's date
(`20261120 Q3`). The folders before 2026-11-20 keep the global numbers they were given (Q1–Q85, R1–R54), and `11 §2` is
the first plan's own register. Since 0.2.0, a folder's
page for people is its `artifacts/index.html`, generated from the markdown and published as a Claude artifact (Q75).
**The folders, their status and their pages:** [`.tasks/analysis/README.md`](.tasks/analysis/README.md).

## Things easy to get wrong

The rules that cross packages. A rule of one package lives in that package's guide only: the bot's runtime, tables,
Telegram and store in [`apps/bot/AGENTS.md`](apps/bot/AGENTS.md); the game contract, the UI half and how to write a
game in [`packages/engine/AGENTS.md`](packages/engine/AGENTS.md); each game's secrets in its own guide.

- **Secrets reach a chat only through `view(state, seat)`.** A game's UI receives views, never the state or an event:
  announcements come from the difference between a seat's view before and after a dispatch. The omniscient view
  exists only once a game has an outcome. **No secret is ever in a message's text** — a role, what it knows, a Lady
  result, the evil team: they are in the 👁 popup, which closes on OK (a spoiler once tapped stays open on a phone, and
  a borrowed phone showed a role that way: the friends' game, 2026-10-04). **The board is public:** a seat's own secret
  never goes on its pinned board (P1's toy game leaked its oracle that way until a golden transcript showed it). What a
  phone shows beyond the views — alerts, the host's buttons, log lines — is in the engine's "Look past the views".
- **Same screen for everyone** where alignment could leak: the same buttons, words and toasts for every role, a refused
  pick a secret popup (never a missing button), role cards alike with `protect_content`. Each game's guide says how
  (Avalon's quest prompt, Werewolf's night prompt, death step and ⚡ 發動技能, 誰是臥底's card).
- **Mask secrets in logs** — the owner plays too. A dispatch logs event types, never payloads; a game button's choice
  (`v:4821:37:*`) and text typed at a playing table — or at any online table, where it is table talk — are masked, and
  a rejection a game marks `secret` isn't logged at all. **The event types a seat's dispatch appends are logged with its
  seat**, so they must not name a role, nor may a system move's event count say one (Werewolf's guide: one `NightMove`,
  `DefaultsApplied`, `AbilityOpened`, `Aimed`).
- **`dispatch()` is synchronous.** No `await` between reading state and committing its events. **Every message leaves
  through the outbox**, after the commit ("commit, then send"): never call the Bot API from a handler or a service —
  the one exception is a button's answer, which comes straight from the dispatch result. Never await network or LLM
  work inside a grammY handler: updates are processed one at a time.
- **Every button carries a step token**, and a press only picks an option the seat is offered now: the action never
  comes from the button. A game's step moves **only at a phase change**; a stale press gets a popup, never an action.
- **Rules live only in each game's `decide()`.** The UI may hide an illegal button but never decides legality.
- **The dependency rules are a test** (`apps/bot/test/architecture.test.ts`, 0.2.0's 03 §10): a game package imports
  `@boardless/engine` and `zod` only (and `node:url` to name its `assets/`); `packages/ai-protocol` zod and the
  engine's types; no app depends on another (`apps/ai` and `apps/bot` share packages only); inside the bot, grammY,
  SQL and `copy/` keep to their folders ([`apps/bot/AGENTS.md`](apps/bot/AGENTS.md)). They are what let two people's
  pull requests pass each other: change the rule in the test, with a reason, never the code around it.
- **Callback namespaces `h`, `pk`, `n`, `l`, `j`, `r`, `ad`, `nm`, `dv` and `wp` are the bot's own** (table actions,
  the 👁 peek, the game picker, `/lang`, a public table from `/join`, `/rules`, the owner's `/admin`, `/name`'s ✏️, the
  owner's dev buttons, 👍/👎 for a word pair); a game prompt's `ns` must be another one (the runtime refuses) — Avalon's
  Lady of the Lake is `ld`, not `l`. Each game's guide lists its own.
- **The apps import the workspace packages built** (`dist/`): run `pnpm build` before `typecheck` or the tests, and
  again after changing a package; `scripts\dev\dev.bat` builds them first, `pnpm dev` alone runs the last build, and so do
  the golden transcripts.
- **Golden transcripts change only on purpose** (`apps/bot/test/transcripts/`): after an intended change,
  `UPDATE_GOLDEN=1 pnpm --filter bot exec vitest run test/transcripts.test.ts`, then review the diff like code — it is
  every message every player got.
- **An LLM never decides game state.** It supplies 誰是臥底's word pairs, which code validates, and games run from the
  pool or the static list when it is down. **The LLMs are local only** (Q50; Q69 for AI players): `loadConfig` refuses
  a base URL that isn't a local address, so no prompt — a table's custom theme included — leaves the network, and only
  `index.ts` builds their clients, so the tests never reach one. **Never log a word an LLM wrote, nor a theme.** Qwen3 on
  vLLM needs `chat_template_kwargs: {enable_thinking: false}`.
- **Table talk is relayed, never stored or logged** (04 §8): at an online table, text a seated player sends that the
  game doesn't read goes to the others the game's `talk` names. In person, people talk out loud.
- **Dev-only features** (fake players, `/dev`, the toy game, the owner's 🎭, 矛盾 and 🔮) are structurally absent in
  prod, behind two independent guards (`buildCore` doesn't build them, `loadConfig` refuses `DEV_FAKE_PLAYERS=true`);
  a game honours them only through its contract. A person's role is never on another chat's screen, dev or not.
- **A test that reads a file outside its own package is registered in CI's planner** (`TEST_INPUTS` in
  `.github/scripts/ci-plan.mjs`): CI tests a change's packages and their dependents, from the manifests, and nothing
  else tells it that `role-art.test.ts` reads `art/` and `docs/role-art.md`. Unregistered, the test doesn't run when
  only that file changes. Likewise, Markdown a test reads must be let back into `ci.yml`'s `paths` filters.
- **The Node is pinned to the patch, in three places that move together** (the runtime CVEs, 2026-10-30): `.nvmrc`
  (CI's), both `FROM` lines of `apps/bot/Dockerfile` (`node:24.22.2-trixie-slim`), and `engines` in `package.json` when
  the minimum moves (`>=24.22.1`; `.npmrc`'s `engine-strict` makes pnpm refuse an older Node). CI's image boot fails
  when `/health`'s `node` differs from `.nvmrc`. The launchers build with `--pull` (a copy of a tag in the local image
  store beats Docker Hub's). Never install "the LTS" for this repo (it is 26 since 2026-10-28); bump the pin at each
  Node security release.
- **Role pictures: the folder is the role** (`art/<game>/roles/<role>/`; [docs/role-art.md](docs/role-art.md)). A
  picture in the wrong folder shows a player the wrong role, and nothing in code can catch it: look at every delivery
  with `pnpm art:check --list`. The folders are in git, the pictures are not (Q78 B), and a seat's picture is never
  logged — its path holds its role. A new role takes its reserved id (each game's `RESERVED_ROLES`).
