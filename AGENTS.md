# AGENTS.md

Contributor and agent guide for **Boardless**. This is the **canonical, tool-neutral** guide; each package has its
own `AGENTS.md` with scoped invariants ([`apps/bot`](apps/bot/AGENTS.md), [`packages/engine`](packages/engine/AGENTS.md),
[`packages/game-avalon`](packages/game-avalon/AGENTS.md), [`packages/game-werewolf`](packages/game-werewolf/AGENTS.md),
[`packages/game-spy`](packages/game-spy/AGENTS.md), [`packages/wordgen`](packages/wordgen/AGENTS.md),
[`apps/console`](apps/console/AGENTS.md)).
[`CLAUDE.md`](CLAUDE.md) keeps the Claude-Code harness notes, the quick reference and the release procedure. Operator docs live in
[`docs/`](docs/README.md); design rationale in [`.tasks/analysis/`](.tasks/analysis/).

## What this is

**Boardless / 免帶桌遊** (`@BoardlessBot`) is a Telegram bot for party and social-deduction board games — **阿瓦隆**
(The Resistance: Avalon), **狼人殺** (Werewolf, Chinese ruleset) and **誰是臥底** (Who's the Spy), more later —
played **in person** (on a trip, without the box) or **online**. Everything happens in **private chats**: the host's
`/new` returns a 4-digit table code, the others `/join` it, and the bot deals roles, keeps every secret, runs votes,
acts as the **主持人** for Werewolf and records statistics. An optional LLM supplies 誰是臥底 word pairs.

Node 24 (pinned to 24.22.2: `.nvmrc`, the Dockerfile) + TypeScript (ESM), pnpm workspace, one running process with
long polling, SQLite, Docker on the owner's PC.

**Status:** **P0 (foundations) and P1 (tables, the lobby and the game framework) are done** (2026-10-02): `/new`,
`/join` (a code, a bare `4821`, a deep link), the live lobby card with the host's settings, clockwise seats, kick,
lock and host transfer, the synchronous dispatch pipeline with the outbox, deadlines, restart recovery, the dev-only
toy game, fake players and the multi-seat console; P1 passed its live run on the test bot. **P2, 阿瓦隆 (Avalon), is
built** (2026-10-03, on `feat/p2-avalon`): the first real game, offered in every profile, with role knowledge, team
picks by tap or typed seat numbers, votes, quests whose cards are never attributed, the assassination, `/role`,
`/history` and the review; merged (PR #5) and played live on the test bot (5 to 10 players, a restart mid-game).
`/lang` switches a player's language; results show in sections edited in place; `v0.1.0-alpha.1` is tagged for the
friends' in-person test. **P3, Avalon complete, is merged** (PR #10, 2026-10-03): the Lady of
the Lake, deadlines with a reminder and announced defaults, the host's 🔔 and ⏭️, leaving and a quiet host, table talk
at online tables (Avalon's evil channel), `/stats` and `/top`, nightly backups and the owner's `/admin`; played live
on the test bot and, on 2026-10-04, by six friends in person on `@BoardlessBot`; `v0.1.0-alpha.2` is tagged. The
friends' notes are built (secrets in 👁 popups only, the end one message at a time, `/name`'s ✏️, "did you mean", the
leader's one take-back). Online table talk with real players is still to play. **P4, 狼人殺 (Werewolf) with the bot as
主持人, is merged** (PR #15, 2026-10-05): presets for 6–12, the house rules as settings, a night played all at once
(in person the same night prompt for every living player), dawn, each death's step with the hunter's shot, speeches
round the table (the engine's speech turns), the exile vote with a PK and the idiot, the win checks, the review and
stats — and golden transcripts at nine and twelve seats. The owner's first live check (six and nine seats in person,
twelve with fake players) brought two changes, on `fix/p4-live-checks`: every night pick is confirmed (✅), the pack
deciding on the last confirmation without a tie; and dawn, shots and the idiot's card go into one day section edited
in place. Their second check (the owner as wolf, hunter and witch; 🔔, ⏭️, typed moves, `/stats`, `/lang en`) brought
more there: the exile vote is confirmed too, the witch is asked about the antidote and then the poison, Werewolf reads
no typed moves, an answered question (⏭️'s) is deleted instead of left as "好的。", and a settings submenu with long
labels gives each its own row. A third check played the guard, the idiot voted out and 自訂 roles; since then the
in-person night prompt says every ✅ is awaited (villagers' too) and 👁 keeps up to date, and the dev log is saved to
`data/logs`. The live checks' branch is merged (PR #16) and **`v0.1.0-alpha.3` is tagged** on it (`2f78849`); online
play and one real game (Q6) remain from P4's exit. **P5, Werewolf complete, is merged** (PR #17, `c0db0cb`,
2026-10-06): the sheriff election before the first night's deaths are told (上警, the campaign with 退水,
the vote and its PK), the sheriff's 1.5 votes, their choice of where each day's speeches start and their badge passed
or torn at death; a werewolf's self-destruct and the knight's duel as typed commands (`/boom`, `/duel 5`, the engine's
new `commands`); a role registry and three roles under 自訂 — 狼王, 白狼王, 騎士; the day told in order; and a golden
transcript at twelve seats with the sheriff. The owner's live check of it (2026-10-06) played the election (退水, a
lone candidate, nobody but one running), the white wolf king, the wolf king and the knight, and brought **⚡ 發動技能**:
by day every living player's latest message carries it, the same for every role, and the screen it opens holds the
opener's own abilities — a werewolf's self-destruct, the knight's duel, or none (the engine's options can be `aside`
now: nobody waits for them). Q19 is decided: the online default stays (no decoys), and the owner turns
🌙 夜晚大家都點 on at tables they play at. **`v0.1.0-alpha.4` is tagged** on P5's merge commit and runs on
`@BoardlessBot`. **The review before P6**
([14](.tasks/analysis/20261002_party-game-telegram-bot/14_review-before-p6.md)) found no rule wrong; it lists what
the property tests don't reach — the host's 🔔/⏭️ at night, the night pick and refusal alerts on screen, recovery not
isolated per game, seats that leave, online typed votes, Telegram Web's grey buttons — with the missing checks and the
owner's questions Q20–Q26 — all decided the same day (the recommendations), and **the fixes are built on
`fix/p5-review`** ([14 §10](.tasks/analysis/20261002_party-game-telegram-bot/14_review-before-p6.md#10-fixed-on-fix-p5-review-2026-10-06)):
recovery per game, no grey buttons, the confirmed night pick off the screen, secret refusals worded alike in person,
the host's night controls with a grace, no typed votes online, a departed seat recorded (Werewolf's host takes it out
with 🚪; Avalon's evil team names Merlin for a departed Assassin) and left out of the statistics, self-votes a house
rule — 644 tests; merged (PR #19). **The first live check with two real accounts** (the evening of 2026-10-06,
[15](.tasks/analysis/20261002_party-game-telegram-bot/15_two-account-live-check.md)) found three bugs for
`feat/live-check-2` — at a 上帝視角 table a dying player's 👁 shows every role during their own last words, shot or badge
(High: on by default online); "今晚救了 null 號" in the witch's 👁; Avalon's ↩️ out of order in the record — and Q27–Q31,
decided by the owner (the recommendations). **All of it is built on `feat/live-check-2`** (2026-10-09): the fixes, the
two-part night (🌙 夜晚兩段), 📜 on the review with `/history` unlisted, timer steppers with 不限時, a last-10-seconds
countdown, art styles in a mounted `art/` (schema v4), an ended game's record with every role (`reveal`) — 668 tests.
Merged (PR #21) and checked live (2026-10-09): three small changes asked (the stepper's middle button = 不限時, a
countdown tick at 4 s, the two-part night's steps said plainly) — built on `fix/live-check-2-followups` (669 tests); played in person with real people (2026-10-11): T2 and T4
pass; then a timed check on Telegram Web (C1, C2, Q20 pass), Q33 decided (the witch's unusable steps are guesses), 🏁
asking on the message it was pressed on, and the end waiting for each player's ▶️ — all built there and checked
(an art style deferred to the next PR); merged (PR #22). Next: the deploy, then P6 (誰是臥底); the owner's Telegram
Web check is still to come. **The owner's dev tools** (2026-10-12,
[16](.tasks/analysis/20261002_party-game-telegram-bot/16_dev-role-pick-and-shield.md)): after re-dealing a six-seat
狼人殺 some twenty times to test the witch, **🎭** pins the role a deal gives the owner's seat (both games) and **🛡️**
keeps the owner in a 狼人殺 game — nobody else's kill, poison, exile ballot, shot or duel can take them out — from
**🧪 開發工具** on the owner's lobby card, `/dev role`, `/dev shield` and a toggle on their board; built and checked live
the next morning (D1–D5, D7, D8 pass). The same day the shield became **矛盾** — 🛡️ 盾, **🔱 矛** (every fake player's
kill, ballot, shot and duel aimed at the owner, to test 獵人 and 狼王) or off — and **🔮 透視** lists the fake players'
roles on the owner's board (both games); 709 tests, checked live (D10–D14, D16 pass), the buttons then ordered 矛 before
盾; a friend's-account check, Q34 and Q35 to come. **Role pictures** (2026-10-13,
[20261012_role-images](.tasks/analysis/20261012_role-images/00_overview.md), built on `feat/role-images`): a folder
per role in `art/` (in git; its pictures not), any number of pictures under any name, one per player drawn from the
game's seed — the art styles' 🎨 gone, 28 role ids reserved for later, `pnpm art:check`; merged (PR #24, `8f74ea6`) and
**tagged `v0.1.0-alpha.5`** by the owner — prod runs that build. **P6a, 誰是臥底 with the static word list, is built**
on the umbrella branch `feat/p6a-spy` (2026-10-14, [07 §8](.tasks/analysis/20261002_party-game-telegram-bot/07_game-whos-the-spy.md)):
the engine's content hook, `packages/wordgen` (234 pairs written for the bot), schema v5, `packages/game-spy` (the word
in 👁 only, nobody told their side, descriptions spoken in person and typed online, the vote and its PK, the 白板 and
its guess), 👍/👎 on the post-game card; 847 tests; Q46/Q47 kept by the owner; played in person with four friends and checked with
fake players ([17](.tasks/analysis/20261002_party-game-telegram-bot/17_spy-verification.md)) — a narrow setting's
pairs no longer repeat (Q49); merged (PR #25) and deployed; online and six people still to play. **P6b, the LLM word
pairs, is built** on `feat/p6b-llm-words` (2026-10-17, [07 §9](.tasks/analysis/20261002_party-game-telegram-bot/07_game-whos-the-spy.md)):
**local LLMs only, a primary and a fallback** (Q50), the reference's `FailoverLlm` ported, a generator that screens what
the model writes (OpenCC, Taiwan's words, 07 §5.3's rules) and has it reviewed, a pool that keeps every category ×
difficulty cell stocked in the background — the smallest first — `WORDGEN_*`, `/admin`'s words, and custom themes
(🎨 in ⚙️, the start waiting up to 30 s for one batch; schema v6); 950 tests; Q51 kept by the owner; its live checks
([18](.tasks/analysis/20261002_party-game-telegram-bot/18_word-generator-verification.md)) pass (W1–W12, 2026-10-17), their findings
fixed on the branch; merged (PR #26) and deployed (2026-10-17, schema v6); played on prod with the friends (2026-10-18, four;
2026-10-25, ten online — [17 §10–§11](.tasks/analysis/20261002_party-game-telegram-bot/17_spy-verification.md)), Q52 built
(a mode switch keeps the host's settings, PR #27); the reveal off and Q52 passed on the test bot, and `/leave` mid-game with a friend (2026-10-27, [17 §14](.tasks/analysis/20261002_party-game-telegram-bot/17_spy-verification.md)): P6's checks are done, and `v0.1.0-alpha.6` is tagged. **P7, hardening and the first release, is merged** (PR #31,
`4ce5c3a`; [19](.tasks/analysis/20261002_party-game-telegram-bot/19_p7-hardening.md)): staging
(`scripts\staging-up.bat`, the prod image on the test bot), an external heartbeat (`HEARTBEAT_URL`), Telegram's errors
by kind on `/health`, an ended game's quest cards erased (R26), `/history` removed, the log-masking audit, a load test
and a players' guide in 繁體中文; rehearsed on staging and deployed to prod (2026-10-28). **`v0.1.0`, the first
release, is the whole plan** (P0–P7, 2026-11-02, [release notes](docs/release-notes/v0.1.0.md)), after a pre-release
at the end of each phase from P2 (`v0.1.0-alpha.1` = Avalon, `-alpha.2` = Avalon complete, `-alpha.3` = Werewolf,
`-alpha.4` = Werewolf complete; `-alpha.5`, between phases, = the role pictures with the review's and live checks'
fixes; `-alpha.6` = 誰是臥底). The plan and its progress:
[`12_implementation-plan.md`](.tasks/analysis/20261002_party-game-telegram-bot/12_implementation-plan.md). **The `0.2.0` cycle is
open** (2026-11-03): the console retired, the repository restructured for two contributors, then **AI players** a host
can seat at an online table, played by their own service (`apps/ai`) —
[20261103_restructure-and-ai-players](.tasks/analysis/20261103_restructure-and-ai-players/00_overview.md), phases N1–N8.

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
- **One bot token = one polling process** (a second one gets HTTP 409). Dev uses the test bot `@BoardlessTestBot`,
  prod its own token.

## Architecture

```
apps/bot           the process: grammY adapter (private chats only) → app router → TableService (lobby, seats, host
                   powers) → GameRunner.dispatch() (synchronous) → SQLite (event log, snapshots) → Outbox → Bot API
apps/console       dev-only multi-seat simulator over the same core (never shipped)                ✅ P1
packages/engine    game contract (decide / evolve / view / prompts / deadlines), seeded RNG, test kit,
                   speech turns (P4), typed game commands (P5), the content hook (P6), the toy game ✅ P1
packages/game-avalon  阿瓦隆: pure rules + views + zh-TW/en screens, 05's whole MVP                  ✅ P2
packages/game-werewolf 狼人殺: the bot as 主持人, the sheriff, the advanced roles, the same shape    ✅ P4–P5
packages/game-spy  誰是臥底: words dealt through the content hook, nobody told their side, the vote   ✅ P6a
packages/wordgen   誰是臥底 word pairs: the static list (6a) + the local LLMs' generator and pool (6b)  ✅ P6a–P6b
```

**What exists after P6a** (P5 added no folder; P6a adds `packages/game-spy` and `packages/wordgen`): `apps/bot` runs
tables and games end to end — the grammY-free app router (`app.ts`), `tables/` (TableService and the lobby card, table
talk, 👍/👎 for a pair), `runtime/` (GameRunner: dispatch, effects, deadlines and reminders, recovery, the record, the
content sources), `transport/` (the Outbox, the callback codec, the Transport interface), `telegram/` (the thin grammY
shell and its transport), `stats/` (`/stats`, `/top`, the rebuild), `admin.ts` and `backup.ts` (the owner's `/admin`,
nightly backups), `word-pairs.ts` (誰是臥底's pairs: the boot's sync, the `wordPair` source and its preparation for a
custom theme, the ratings), `word-pool.ts` and `word-llm.ts` (P6b: the pool refilled in the background, a theme's batch,
the local LLMs' clients), `dev/` (fake players, `/dev as`) and `store/` (schema v6). `packages/engine` holds the
contracts every game implements; `packages/game-avalon`, `packages/game-werewolf` and `packages/game-spy` are the games
on it; `packages/wordgen` holds the word list and its rules, and the LLM side — the ported `FailoverLlm`, the request,
the screening and the review, the pool's plan; `apps/console` drives the same core from a terminal. The layer map is in
[`apps/bot/AGENTS.md`](apps/bot/AGENTS.md), the contract in [`packages/engine/AGENTS.md`](packages/engine/AGENTS.md),
each game's invariants in [`packages/game-avalon/AGENTS.md`](packages/game-avalon/AGENTS.md),
[`packages/game-werewolf/AGENTS.md`](packages/game-werewolf/AGENTS.md) and
[`packages/game-spy/AGENTS.md`](packages/game-spy/AGENTS.md), the words' in
[`packages/wordgen/AGENTS.md`](packages/wordgen/AGENTS.md); the target design in
[03](.tasks/analysis/20261002_party-game-telegram-bot/03_target-architecture.md).

Key ideas: **pure game engines**; renderers only ever see `view(state, seat)`; every action goes through one
**synchronous** `dispatch()` (validate → append events → commit), and messages go out **afterwards** through an
outbox; open games are rebuilt from the **event log** at boot.

## Build / test / format

Run from the repo root. `pnpm --filter` matches the **package name** (`bot`), not the directory.

```bash
pnpm install          # install all workspaces (compiles better-sqlite3's native addon)
pnpm build            # build packages → apps (the apps import the packages built: build before typecheck/test)
pnpm typecheck        # tsc across workspaces, tests included
pnpm -r test          # every package's vitest suite (pnpm test is the same)
pnpm format           # prettier --write .   (pnpm format:check = --check ., what CI runs)
pnpm dev              # the bot in watch mode (scripts\dev.bat checks .env first)
pnpm console          # the multi-seat simulator (dev only; a piped script runs unattended)
pnpm env:check        # env files vs their *.example templates, by key name only
pnpm db:reset         # wipe the DEV database (refuses staging/prod; --dry-run lists the files)
pnpm stats:rebuild    # recompute every finished game's statistics from its event log
pnpm art:check        # the role pictures in art/ as the bot reads them (--list: every folder's files)
```

There is no ESLint: the gate is **typecheck + test + Prettier**, and **CI** ([`.github/workflows/ci.yml`](.github/workflows/ci.yml))
runs it on every pull request and every push to `main`, plus a Docker build of the image that it boots once without a
token to check `/health`. One job, `verify`, whose first step (`.github/scripts/ci-plan.mjs`) plans the run from the
changed files: docs start no run (but `docs/role-art.md` and `art/`, which a test reads), a change checks the packages
it can affect, and a merge whose tree its pull request's run verified isn't checked again, so wait for that run before
merging. Run the gate locally before pushing. Details: [docs/development.md](docs/development.md#ci).

## Environments

Separate databases and tokens: **dev** runs on the host on the test bot (`.env`, `./data`, `/health` on
`localhost:8090`); **prod** runs in Docker on `@BoardlessBot` (`.env.production`, the `boardless-data` volume at
`/data`, `/health` on `127.0.0.1:18090`). **Staging** (since P7: the prod image on the test bot, `.env.staging`,
`127.0.0.1:18091`) rehearses every release. Not 8080/18080/18081: another bot already uses them on this PC. Long polling needs no inbound port.
[docs/configuration.md](docs/configuration.md), [docs/deployment.md](docs/deployment.md).

## Git workflow

Trunk-based (**not** GitFlow): **`main` is always releasable**, and work lands through short-lived, single-purpose
branches cut from an up-to-date `main`.

- **Branch names:** `feat/*`, `fix/*`, `hotfix/*`, `docs/*`, `chore/*`, `refactor/*`, `test/*`, `ci/*`, named after
  the change (`fix/avalon-vote-tie`).
- **Phases:** each plan phase runs on one branch, `feat/pN-<slug>` (`feat/p0-foundations`, `feat/p1-framework`, …).
  Each logical step is its own commit; the branch merges into `main` at the phase's exit (gate green, docs and
  `CHANGELOG.md` updated, playtest notes recorded). An unrelated fix found mid-phase gets its own branch off `main`.
- **Commits:** [Conventional Commits](https://www.conventionalcommits.org), **no emojis**, imperative subject ≤ 72
  characters, a body that says why. Types: `feat fix docs chore refactor test ci build perf`. Scopes: `engine`,
  `avalon`, `werewolf`, `spy`, `wordgen`, `tables`, `runtime`, `store`, `telegram`, `console`, `bot`, `analysis`,
  `release`, `deps`.
- **Pull requests** (once a GitHub remote exists): to `main`, gated by CI, merged with a merge commit so each phase's
  commits stay readable.
- Branch, commit, tag or push **only when explicitly asked**. Never force-push, never skip hooks, never rewrite
  pushed history. Check the live state (`git status`, `git log --oneline`) before asserting what is committed.

## Versioning & releases

SemVer with **one shared version string**: the root `package.json` and every workspace `package.json` carry the
same `version` (`0.2.0` since the cycle opened on 2026-11-03; `0.1.0` was the first release). Releases are tags `vX.Y.Z` on `main`;
pre-releases are tagged on `main` and don't bump the version or close the changelog: `-alpha.N` ends a plan phase
for the owner's and friends' tests (or names a build between phases worth going back to: `-alpha.5`, the role pictures),
`-beta.N` shares the finished plan more widely (a trip), `-rc.N` is a release
candidate. Every PR adds to the root [`CHANGELOG.md`](CHANGELOG.md) `[Unreleased]`. Cutting a release follows the
**`release vX.Y.Z`** procedure in [CLAUDE.md](CLAUDE.md#release-procedure-release-vxyz).

**The whole plan is `v0.1.0`** (the owner's decision, 2026-10-03): each phase from P2 ends with an alpha instead of a
minor of its own.

| Tag | Milestone | Plan phase |
|---|---|---|
| `v0.1.0-alpha.1` | Avalon in person: the friends' test | P2 |
| `v0.1.0-alpha.2` | Avalon complete: Lady of the Lake, online mode, history and stats | P3 |
| `v0.1.0-alpha.3` | Werewolf core, the bot as 主持人 | P4 |
| `v0.1.0-alpha.4` | Werewolf full: sheriff, self-destruct, advanced roles | P5 |
| `v0.1.0-alpha.5` | Role pictures (a folder per role), with the review's and the live checks' fixes and the owner's dev tools since alpha.4 | — (between P5 and P6) |
| `v0.1.0-alpha.6` | Who's the Spy, static words then LLM word pairs | P6 |
| `v0.1.0` | Hardening, ops, docs: the first release (2026-11-02, [release notes](docs/release-notes/v0.1.0.md)) | P7 |

P5 and P6 follow the pattern the owner set for P2–P4; `-alpha.5` (tagged by the owner on `8f74ea6`, the role pictures'
merge, 2026-10-13) moved P6's tag to `-alpha.6`. No `-beta.N` or `-rc.N` came between P7 and `v0.1.0`: staging's
rehearsal took the release candidate's place.

**`0.2.0`** (Q80, the owner's decision of 2026-11-03), from the plan in
[20261103 09](.tasks/analysis/20261103_restructure-and-ai-players/09_implementation-plan.md):

| Tag | Milestone | Plan phase |
|---|---|---|
| `v0.2.0-alpha.1` | The restructure: the console retired, the guides, the layout, the split, the views and the LLM package — nothing a player sees | N1–N5 |
| `v0.2.0-alpha.2` | AI seats end to end: the contract, the bot's AI side, the AI service with its baseline players (dev and staging only) | N6–N7 |
| `v0.2.0-alpha.3`… | The first LLM player in prod (誰是臥底), then one alpha per game | N8 |
| `v0.2.0` | Once N8's first game is in prod, after a staging rehearsal of both images and an online game with friends and AI players | — |

## Analysis folders

Design lives in dated folders under `.tasks/analysis/` (`YYYYMMDD_<slug>/`, numbered files, `00_overview.md`
first). **Keep the active one current while its phases are implemented:** mark phases done, record deviations and
decisions. A new initiative gets a new folder. Current:
[`20261002_party-game-telegram-bot/`](.tasks/analysis/20261002_party-game-telegram-bot/00_overview.md), and
[`20261012_role-images/`](.tasks/analysis/20261012_role-images/00_overview.md) (the redesign of role pictures, built on
`feat/role-images`), and [`20261102_ci-actions-minutes/`](.tasks/analysis/20261102_ci-actions-minutes/00_overview.md)
(CI's Actions minutes measured, and the planned `verify` job built on `ci/fewer-actions-minutes`; Q53–Q58), and
[`20261030_runtime-cves/`](.tasks/analysis/20261030_runtime-cves/00_overview.md) (the October 2026 runtime CVEs:
Node2Shell and the eMudhra intermediates, every runtime on the owner's PC probed, the Node pin built on
`fix/node-runtime-pin`; Q59–Q63), and
[`20261103_restructure-and-ai-players/`](.tasks/analysis/20261103_restructure-and-ai-players/00_overview.md) (the
`0.2.0` cycle: the console retired, the layout for two contributors, AI players; phases N0–N9, Q64–Q82). From it on, a
folder's page for people is its `artifacts/index.html`, generated from the markdown (Q75).

## Things easy to get wrong

- **`references/` is read-only.** Copy from it; never edit, import or build against it.
- **Never `import 'dotenv/config'` in a module the tests import.** `loadEnvFile()` is called by entrypoints only;
  `config.ts` reads `process.env` and nothing else. Otherwise the live token pours into every test run.
- **Secrets reach a chat only through `view(state, seat)`.** A game's UI receives views, never the state or an event:
  announcements come from the difference between a seat's view before and after a dispatch. The omniscient view
  exists only once a game has an outcome. **Avalon quest cards are never revealed** — not after the game, not in
  stats, not to the player who played one; their values are erased from the event log when the quest resolves
  (Avalon's `scrub`), or when a game ends early mid-quest (`scrubEnded`, P7), and a card is final on the tap (a second card could only come from an evil seat).
- **`dispatch()` is synchronous.** No `await` between reading state and committing its events. **Every message leaves
  through the outbox**, after the commit ("commit, then send"): never call the Bot API from a handler or a service —
  the one exception is a button's answer, which comes straight from the dispatch result. Never await network or LLM
  work inside a grammY handler: updates are processed one at a time.
- **Every button carries a step token.** A lobby's step moves on every seat change; a game's moves **only at a
  phase change** — moving it for anything else mid-game (a player leaving) would make every live prompt stale. A stale
  press gets a popup, never an action, and a press only picks an option the seat is offered now: the action never
  comes from the button. One live prompt per kind per seat; prompts are retired visibly when their phase ends — or
  deleted, when the game's sections show the outcome (Avalon).
- **Callback namespaces `h`, `pk`, `n`, `l`, `j`, `r`, `ad`, `nm`, `dv` and `wp` are the bot's own** (`nm`: `/name`'s ✏️;
  `dv`: the owner's dev buttons, 🧪 and 矛盾's; `wp`: 👍/👎 for 誰是臥底's pair on the post-game card; table actions, the
  👁 peek, the game picker, the `/lang` picker, a public table from `/join`, the `/rules` picker, the owner's `/admin`); a
  game prompt's `ns` must be another one (the runtime refuses) — Avalon's Lady of the Lake is `ld`, not `l`;
  Werewolf's night is `nt`, a death's step `dt`, a speech `sp`, and P5's 上警 `en`, the campaign's 退水 `cp`, the
  badge `bd`, the sheriff's order `dr`, ⚡ 發動技能's own prompt `ab`; 誰是臥底's turn `ds`, its vote `v`, the 白板's
  guess `gs`.
- **Rules live only in each game's `decide()`.** The UI may hide an illegal button but never decides legality.
- **One active table per user** (`users.active_table_id`, set and cleared with the seat). Identity is `from.id`.
- **Same screen for everyone** where alignment could leak: identical quest buttons (and the same "card played"
  prompt and toast afterwards, whichever card); Werewolf's **night prompt the same for every living player** in person
  (a button per living seat, 🙅, ✅ and 👁 — what a tap does is the role's, said only in 👁; ✅ shows by the seat's own
  pick, never its role; a refused pick is a secret popup, never a missing button; once confirmed the prompt says no
  name and keeps no ✓) and **its death step the same for every death** (anyone may aim, 💥 then shows for all, and
  only an ability's 💥 is accepted: a hunter who doesn't shoot stays hidden, in the log too); Werewolf's self-destruct and the knight's duel behind
  **⚡ 發動技能**, the same button on every living player's latest message by day (the screen it opens is the opener's
  own: their role's abilities, the owner's choice — a glance at an opened screen shows the role), or typed (`/boom`,
  `/duel 5`) — never a wolf-only or knight-only button on a closed screen — refused with the same words to anyone; role
  cards
  the same for every role with
  `protect_content`. **No secret is
  ever in a message's text** — a role, what it knows, a Lady result, the evil team: they are in the 👁 popup, which
  closes on OK (a message marked `peek` gets the button). A spoiler once tapped stays open on a phone, and a borrowed
  phone showed a role that way (the friends' game, 2026-10-04). **The board is public:** a seat's own secret never
  goes on its pinned board (P1's toy game leaked its oracle that way until the console's transcript showed it).
- **No grey buttons** (Q20, 2026-10-06): Telegram Web shows a message with a `disabled` button as "not supported", so
  `UiButton` has none. A button that can't act yet (✅ before a pick) is a plain one whose press the game refuses with
  words that say why — the same words for every role.
- **In person, a secret refusal reads the same for everyone:** the runner answers any rejection a game marks `secret`
  with "這一下沒有作用：按 👁 看為什麼" (an alert stays on screen until OK; a typed reply stays in the chat) and keeps the
  reason for that seat's next 👁, once. Online the game's own words. So mark every refusal that would tell a role
  `secret` — it is unlogged too.
- **A seat that leaves is the game's business too** (Q22): the runner dispatches the game's `leave` at once (the log
  records it; `SeatResult.left` keeps the seat out of the statistics), and offers the host 🚪 for a departed seat the
  game can `remove` (Werewolf: out, as a death) — never a 📵 one, which may come back.
- **Engines are pure:** no I/O, no `Date.now()`, no `Math.random()`; a crypto-seeded RNG per game whose seed is never
  shown. **State and events are plain JSON** — events are stored and the state snapshotted as JSON; the test kit
  checks it.
- **The apps import the workspace packages built** (`@boardless/engine`, `@boardless/game-avalon`,
  `@boardless/game-werewolf`: `dist/`, like
  the reference's packages): run `pnpm build` before `typecheck` or the tests, and again after changing a package —
  the console runs the last build too.
- **Typed input goes through the game's `parseText`**: an action, a `Rejection` that explains why the text can't be
  used (seat 12 at a ten-seat table), or undefined when the text isn't for the game. Never a quest card: typed text
  stays readable in the chat. A game may read none — Werewolf doesn't (the owner's second live check: the buttons do
  it all), so its text is table talk online and gets "請用按鈕操作" in person. **A game's typed commands** (P5: a
  game's `commands` and `command`, Werewolf's `/boom` and `/duel`) are moves no role-only button may show: the router
  tries them after its own, for a seat at that game, and the log masks them there ("(command at a playing table)").
  Werewolf's ⚡ 發動技能 offers the same moves as buttons everyone gets alike.
- **The LLM never decides game state.** It only supplies word pairs, which code validates; games run from the pool or
  the static list when the LLM is down. Qwen3 on vLLM needs `chat_template_kwargs: {enable_thinking: false}`.
- **The word generator's LLMs are local only** (P6b, Q50: a primary and a fallback on the owner's LAN): `loadConfig`
  refuses a `WORDGEN_LLM_*` base URL that isn't a local address, so no prompt — a table's custom theme included — leaves
  the network. **Only `index.ts` builds their clients** (`word-llm.ts`): `buildCore` takes them as `wordLlm`, so the
  console and the tests never reach an LLM (a test hands in a mock). **A start never waits on an LLM** — the deal draws
  from SQLite, the pool refills in the background — except a custom theme's one batch (`runner.prepare`, outside any
  handler, 30 s at most, then the list). **Never log a word the LLM wrote, nor a theme** (the typed theme is masked like
  table talk): the owner reads the logs and plays.
- **A setting may be typed or need the bot** (P6b, the engine's `SettingField.text` and `needs`): a typed one is the
  host's next message after its button (like ✏️ 改名字; a command forgets the wait); one whose need this bot lacks
  (`llm`) is left out of the menu and the settings line and read as its default (`TableService.settingsOf`).
- **A game reads nothing from outside its deal but its `content`** (P6, 14 §7): 誰是臥底's word pair comes from the
  bot's content source of the module's kind (`content: 'wordPair'`), drawn in the runner's `start()` — synchronously,
  from the game's own seed — and recorded in the deal event, so a replay never asks again; the game ↔ pair link is
  `games.pair_id` (schema v5), never the secret event. Which pair a game got is never logged.
- **誰是臥底: nobody is told their side** (07 §1). A seat's view has its word and whether it is the 白板, never
  `myRole`; the card, the board and every prompt are the same for every side (a test swaps them); the word is in 👁
  only; **no role pictures** (a picture of 平民 or 臥底 would tell). Online the speaker's typed text **is** the
  description (Q26: stored, public, relayed in the round's section — not table talk), refused secretly when it says the
  speaker's *own* word — never checked against the other word, which would tell the speaker their side.
- **The word list is written for the bot** (`packages/wordgen/src/pairs.zh-TW.json`, Q47): zh-TW with Taiwan's usage,
  held by tests to 07 §5.3's rules (no word in two pairs). A pair's identity is its two words (`pairKey`): editing them
  makes a new pair, moving it keeps its history; the boot syncs the file into `word_pairs` (and adopts a pair the LLM
  wrote that the list now names). Its category ids are 誰是臥底's `CATEGORIES` (a test checks). **The LLM's pairs** (6b)
  pass the same rules after OpenCC and Taiwan's words, with a word unique per category rather than across the list, and
  a review by the model; words are compared with 臺/台 and the other `VARIANTS` folded — in wordgen and in 誰是臥底 alike.
- **Dev-only features** (fake players, `/dev`, the toy game, the console; the owner's 🎭 pinned role, 矛盾 and 🔮)
  are structurally absent in prod, behind two independent guards: `buildCore` doesn't build them there, and
  `loadConfig` refuses `DEV_FAKE_PLAYERS=true` (the game registry refuses a dev-only game in prod too). Without the dev
  tools `/dev` answers like an unknown command and a `dv` button has expired. A game honours the dev tools only through
  its contract — `SetupInput.dev` (pins swapped in after the shuffle, the deal recorded as dealt), Werewolf's `stance`
  (a system action: the shield's rules live in `decide` like any other, the spear's in its fake players' `autoplay`)
  and `seatRoles` (read for the owner's board only, 🔮) — so a game without them plays as before, the fakes' draws
  included ([16](.tasks/analysis/20261002_party-game-telegram-bot/16_dev-role-pick-and-shield.md)). The owner's
  preferences are kept in `DATA_DIR/dev-prefs.json` (dev only, not the database). 🔮 lists fake players only — a
  person's role is never on another chat's screen, dev or not.
- **Golden transcripts change only on purpose:** after an intended change, `UPDATE_GOLDEN=1 pnpm --filter console
  test`, then review the diff like code — it is every message every player got.
- **A test that reads a file outside its own package is registered in CI's planner** (`TEST_INPUTS` in
  `.github/scripts/ci-plan.mjs`): CI tests a change's packages and their dependents, from the manifests, and nothing
  else tells it that `role-art.test.ts` reads `art/` and `docs/role-art.md`. Unregistered, the test doesn't run when
  only that file changes. Likewise, Markdown a test reads must be let back into `ci.yml`'s `paths` filters.
- **Owner commands answer exactly like an unknown command** for everyone else, so they can't be discovered — and
  "did you mean /stats?" (a mistyped command) only ever suggests a listed command the caller may use.
- **Telegram limits:** callback data ≤ 64 bytes, text ≤ 4096 characters (split longer output), popups ≤ 200
  characters, ~30 messages/s overall. `@grammyjs/auto-retry` with `rethrowHttpErrors: true`, and `sendChatAction`
  bypassing it.
- **Plain text by default** (no `parse_mode`); spoilers through `entities`; rich messages only as an opt-in
  alternative.
- **A new game opens with each chat's role card alone** (the intro: ▶️ 看好了，繼續, or 20 s): the board, the
  sections and the prompts follow, drawn from the state then. Anything sent to a held chat goes through the runner's
  `release`; a game's opening announcement waits for it (P3's live checks: the role card got lost in five messages).
- **A finished game ends the same way round** (the outro: the result alone with ▶️ 看復盤): the review (▶️ 繼續) and the
  post-game card follow, **each only on that chat's own press** — no timer since the owner's check of 2026-10-11 (the
  table may want to talk the game over), and the role card's 👁 keeps answering until the next game starts. The table service skips the card for a chat the runner still holds (`outroHeld`); a rematch
  or a closing table flushes the outro first. The review no longer carries the vote track: its **📜 本局紀錄** turns it
  into the record in place (Q28; `/history`, unlisted since, is removed in P7).
- **Only three things buzz a phone:** your-turn prompts, results, game over. Everything else is silent. A game's
  **sections** (Avalon's last vote, Werewolf's latest day — dawn, shots, the vote; each game's history is on its
  board) are edited in place, so their results don't buzz: the next prompt does. The owner's live check of Werewolf
  (2026-10-05) found a message per dawn and per shot "spamming". **News a section's `bump` marks** (Werewolf's shots,
  takes, duels, self-destructs — P5's live check: edited far up the chat, they went unnoticed) moves that section to
  the bottom instead — the old one deleted, the new one silent: seen, without a message more.
- **A chat shouldn't grow by a message per result.** Status that changes goes in a slot edited in place (the board,
  a game's sections); a prompt goes when its phase is over; a new message is for what needs the player now or happens
  once. Blank lines separate a message's blocks. A reply to something typed mid-game lands between the sections and
  the prompt, so it ends with the `/table` hint (`tableCopy().tableHint()`), which lines them up again.
- **Mask secrets in logs** — the owner plays too. A dispatch logs event types, never payloads; a game button's
  choice (`v:4821:37:*`) and text typed at a playing table — or at any online table, where it is table talk — are
  masked, and a rejection a game marks `secret` isn't logged at all: its seat would say "this player is good", and
  even without one the line would follow the presser's own tap line (P2's live run). **The event types a seat's
  dispatch appends are logged with its seat**, so they must not name a role: every Werewolf night pick and ✅ is one
  `NightMove`, the wolves' decision is folded from the last wolf's confirmation (never a `WolvesDecided` after a
  seat's tap), and dawn comes from the system's own deadline. **Nor may a system move's event count say it:** the
  night's defaults are folded from the one `DefaultsApplied`, not a `NightMove` per seat it confirmed. A game's typed
  command (`/boom`, `/duel 5`) is masked like a move, and its secret refusals aren't logged; opening ⚡ 發動技能 is
  `AbilityOpened` for anyone who taps it, whatever their role; a death step's aim is `Aimed` for anyone (a property
  re-decides every seat's command under each other role and checks the line). While whom a game awaits is a secret
  (`waitSecret`: Werewolf's night), the host's 🔔 keeps no count — not in its answer, not in the log — its 🔔/⏭️ stay
  all phase, and ⏭️ waits for the game's grace (`skipAfter`). With decoys off (online)
  the tap lines still show who acts at night: the owner turns 🌙 夜晚大家都點 on at an online table they play at (Q19,
  decided 2026-10-06; off stays the online default).
- **Table talk is relayed, never stored or logged** (04 §8): at an online table, text a seated player sends that the
  game doesn't read goes to the others, silently, at most one a second per player; the game's `talk` says who hears
  it (Avalon's evil channel during the assassination; Werewolf's pack at night, the speaker and the dying by day, the
  dead among themselves — and nobody, "💬 現在不能聊天", the rest of the time). In person, people talk out loud.
- **Migrations are additive.** A shipped migration is never edited; a change is a new one. A database is never reset
  to fit the code outside dev (`pnpm db:reset` refuses).
- **A new event type replays forward, not back.** Adding one without a rules-version bump (Avalon's `TeamWithdrawn`,
  Werewolf's `AbilityOpened`) is fine for the next deploy, but an older build doesn't know it: roll back only with no
  game in flight. Recovery is per game since the review's fixes (14 F3): a game an older build can't fold or draw is
  ended as `replay_failed` and the boot goes on — so every `evolve` must throw on an event type it doesn't know (the
  test kit's `assertStrictEvolve`, run by `playRandom`).
- **Look past the views.** The secrecy model covers what a view holds; a phone shows more — a refused tap's alert
  (on screen until OK), the host's 🔔/⏭️ while the game waits on a secret, a pick kept in a prompt's text, a log line
  after a role-only event. For a new game, check each of them; 14 §3 lists what Avalon and Werewolf did wrong (all fixed
  on `fix/p5-review`, 14 §10).
- **The Node is pinned to the patch, in three places that move together** (the runtime CVEs, 2026-10-30): `.nvmrc`
  (CI's), both `FROM` lines of `apps/bot/Dockerfile` (`node:24.22.2-trixie-slim`), and `engines` in `package.json` when
  the minimum moves (`>=24.22.1`; `.npmrc`'s `engine-strict` makes pnpm refuse an older Node). CI's image boot fails
  when `/health`'s `node` differs from `.nvmrc`. A floating tag delivered the fix only by a build's timing, and a copy
  of a tag in the local image store beats Docker Hub's: the launchers build with `--pull`. Never install "the LTS" for
  this repo (it is 26 since 2026-10-28); bump the pin at each Node security release.
- **The runner image holds only what the process needs**: anything new read from disk at runtime needs its own `COPY`
  in `apps/bot/Dockerfile`, or it works in dev and fails in the image — a new game package needs its `package.json`
  in the `base` stage, its `dist/` in the runner and, with pictures, its `assets/`, as `game-avalon` and
  `game-werewolf` have.
- **Role pictures live in `art/`, a folder per role** ([20261012_role-images](.tasks/analysis/20261012_role-images/00_overview.md)):
  `art/<game>/roles/<role>/` and `art/<game>/extras/<name>/` (`ART_DIR`, mounted read-only in prod — no `COPY` in the
  Dockerfile, on purpose), any number of PNG or JPEG pictures under **any name**, one level of batch subfolders. **The
  folders are in git, the pictures are not** (`.gitignore`'s whitelist: a `.gitkeep` per folder, `README.md`,
  `CREDITS.md`). The folder decides the role, so a picture in the wrong folder would show a player the wrong role, and
  nothing in code can catch it: look at a delivery with `pnpm art:check --list`. A seat's picture is drawn from the
  game's seed over the roles dealt (`runtime/pictures.ts`) and **never logged** — its path holds its role. There is no
  art style to choose (🎨 is gone: a picture is seen by its own player only). `docs/role-art.md`.
- **A new role takes its reserved id** (each game's `RESERVED_ROLES`, 20261012_role-images 06): its `art/` folder is
  already in git and its pictures may be waiting. A role that was never reserved gets its id first — in
  `RESERVED_ROLES` (or straight in `ROLES`), a folder with a `.gitkeep` under `art/<game>/roles/`, a row in
  `docs/role-art.md` — and `role-art.test.ts` checks the three agree. An id is lowerCamelCase, unique without regard
  to case, and never renamed once pictures exist.
- **Game images live with their game** (`packages/game-<id>/assets/`: `manifest.json`, PNG or JPEG — not WebP): the
  placeholders, in git and in the image — what a role shows while its `art/` folder is empty. Every role a game deals
  must have one (a test checks), so 🖼 is on every role card alike. A UI names a picture by id (`roles/merlin`); the bot
  resolves and uploads it, named by its content (`merlin.jpg`, whatever the file is called). A secret picture (a role)
  is sent blurred and deleted after 15 s: a photo spoiler stays open once tapped, like a text one. Once a game is over
  (finished, not ended early) its 🖼 keeps answering like 👁, and the picture stays — the roles are out — until the
  table's next game or its closing.
