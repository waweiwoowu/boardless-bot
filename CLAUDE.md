# CLAUDE.md

Guidance for Claude Code (and any contributor) working in this repository. **Until P0 adds `AGENTS.md` and `docs/`,
this file is the whole contributor guide.** When P0 lands, the tool-neutral rules move to `AGENTS.md` (the canonical
guide, with a scoped `AGENTS.md` per package) and this file keeps the quick reference plus the Windows/harness notes —
the same split as `references/another-bot`.

## What this project is

**Boardless / 免帶桌遊** (`@BoardlessBot`) is a Telegram bot for party and social-deduction board games — **阿瓦隆**
(The Resistance: Avalon), **狼人殺** (Werewolf, Chinese ruleset) and **誰是臥底** (Who's the Spy), more later — played
**in person** (on a trip, without the box) or **online**. Everything happens in **private chats**: the host's `/new`
returns a 4-digit table code, the others `/join` it, and the bot deals roles, keeps every secret, runs votes, acts as
the **主持人** for Werewolf and records statistics. An optional LLM supplies 誰是臥底 word pairs.

**Status: analysis complete (2026-10-02), no code yet.** Every design question is settled. The next step is **P0
(foundations)** in the plan. No release exists yet; the first target is **`v0.1.0` = the Avalon MVP**.

## Source of truth

- **Design / decisions:** [`.tasks/analysis/20261002_party-game-telegram-bot/`](.tasks/analysis/20261002_party-game-telegram-bot/)
  — read `00_overview.md` first; the plan is `12_implementation-plan.md`; every decision (Q1–Q18) is in
  `11_risks-and-open-questions.md` §2. Keep that folder current while its phases are implemented (mark phases done,
  record deviations); a new initiative gets a new dated folder (`.tasks/analysis/YYYYMMDD_<slug>/`).
- **`references/` is READ-ONLY and git-ignored — never modify anything under it, never build against it.**
  `references/another-bot` is the owner's live bot and our template for infrastructure, conventions and
  process. Copy what the reuse map ([01 §7](.tasks/analysis/20261002_party-game-telegram-bot/01_reference-project-analysis.md))
  says into our own tree; never import from `references/`.

## Architecture in one screen (planned)

Node 24 + TypeScript (ESM), pnpm workspace, one running process, long polling, Docker on the owner's PC.

```
apps/bot           the process: grammY adapter (private chats only) → TableService (lobby, seats, host powers)
                   → GameRunner.dispatch() (synchronous) → SQLite (event log, snapshots, stats) → Outbox → Bot API
apps/console       dev-only multi-seat simulator over the same core (never shipped)
packages/engine    game contract (decide / evolve / view / prompts / deadlines), seeded RNG, test kit
packages/game-*    avalon, werewolf, spy: pure rules + views + zh-TW/en copy, one package per game
packages/wordgen   誰是臥底 word pairs: static list + optional LLM pool (phase 6)
```

Key ideas: **pure game engines**; renderers only ever see `view(state, seat)`; every action goes through one
**synchronous** `dispatch()` (validate → append events → commit), and messages go out **afterwards** through an outbox;
open games are rebuilt from the **event log** at boot. Details: [03](.tasks/analysis/20261002_party-game-telegram-bot/03_target-architecture.md).

## Ports, bots and endpoints (planned)

| Thing | Value |
|---|---|
| Production bot | `@BoardlessBot` (token in `.env.production` only) |
| Test bot | `@BoardlessTestBot` (dev and staging share it; token in `.env` / `.env.staging`) |
| `/health` | dev `localhost:8090`, prod `127.0.0.1:18090`, staging `127.0.0.1:18091` — **not** 8080/18080/18081, which another bot already uses on this PC |
| Inbound ports | none (long polling) |
| LLM (誰是臥底 only, P6) | local vLLM `http://192.168.1.11:8000/v1`, model `local-chat` (Qwen3); optional |
| Docker | image `boardless-bot:<version>-<sha>` (`:latest` = prod, `:previous` = rollback); volume `boardless-data` at `/data` |

## Git flow

Trunk-based (**not** the GitFlow `develop`/`release` branch model): **`main` is always releasable**, and work lands
through short-lived, single-purpose branches cut from an up-to-date `main`.

- **Branch names:** `feat/*`, `fix/*`, `hotfix/*`, `docs/*`, `chore/*`, `refactor/*`, `test/*`, `ci/*`, named after
  the change (`fix/avalon-vote-tie`).
- **Phases:** each plan phase runs on one branch, `feat/pN-<slug>` (`feat/p0-foundations`, `feat/p1-framework`,
  `feat/p2-avalon-mvp`, …). Each logical step is its own commit; the branch merges into `main` at the phase's exit
  (gate green, docs and `CHANGELOG.md` updated, playtest notes recorded). An unrelated fix found mid-phase gets its own
  branch off `main`.
- **The bootstrap commit** (`CLAUDE.md`, `.gitignore`, the analysis folder) is the one commit made directly on `main`.
- **Commits:** [Conventional Commits](https://www.conventionalcommits.org), **no emojis**, imperative subject ≤ 72
  characters, a body that says why. Types: `feat fix docs chore refactor test ci build perf`. Scopes: `engine`,
  `avalon`, `werewolf`, `spy`, `wordgen`, `tables`, `runtime`, `store`, `telegram`, `console`, `bot`, `analysis`,
  `release`, `deps`.
- **Pull requests:** once a GitHub remote exists, branches land through PRs to `main`, gated by CI (from P0), merged
  with a merge commit (as the reference does) so each phase's commits stay readable.
- **Secrets never enter git:** `.env`, `.env.production`, `.env.staging`, tokens, the `data/` folder and database files.
  Only `*.example` templates are committed.

**When a turn modifies files, end the response with both:**

> **Check live git state first.** Run `git branch --show-current`, `git status` and `git log --oneline -n <enough>`
> before asserting what is or isn't committed. Don't trust the session-start snapshot; live output wins.

1. **A branch assessment.** On `main`, propose a branch instead of committing to `main` (the bootstrap commit
   excepted). On a feature branch, keep same-concern changes there; recommend a new branch off `main` for an unrelated
   concern so each PR stays single-purpose.
2. **A commit message** in a fenced code block, Conventional Commits, no emojis.

Only create branches, commit, tag or push **when explicitly asked** — otherwise state the recommendation. Never
force-push, never skip hooks, never rewrite history that has been pushed.

## Versioning & releases

SemVer, with **one shared version string**: the root `package.json` and every workspace `package.json` always carry
the same `version` (from P0 they all read `0.1.0`, the open cycle toward the first release). Releases are tags `vX.Y.Z`
on `main`. There is **one** `CHANGELOG.md` at the root ([Keep a Changelog](https://keepachangelog.com), created in P0):
every PR adds to its `[Unreleased]` section.

**Current release target: `0.1.0`** (the Avalon MVP). Nothing has been released yet.

| Version | Milestone | Plan phase |
|---|---|---|
| `0.1.0` | Avalon MVP, in person | P0–P2 |
| `0.2.0` | Avalon complete: Lady of the Lake, online mode, history and stats | P3 |
| `0.3.0` | Werewolf core, the bot as 主持人 | P4 |
| `0.4.0` | Werewolf full: sheriff, self-destruct, advanced roles | P5 |
| `0.5.0` | Who's the Spy, static words then LLM word pairs | P6 |
| `1.0.0` | Hardening, ops, docs | P7 |

**Pre-release tags** are numbered from `.1` (never a bare `-beta`): `-alpha.N` = a closed round (the owner and the test
bot), `-beta.N` = shared with real players (a friends' game night or a trip), `-rc.N` = a release candidate. They sort
**below** the final (`0.1.0-alpha.1 < 0.1.0-beta.1 < 0.1.0-rc.1 < 0.1.0`), are tagged directly on a `main` merge
commit, and **do not** bump `version` or close `[Unreleased]`.

### Release procedure (`release vX.Y.Z`)

When the user types **`release vX.Y.Z`**, do the file updates in **A**, then print the deliverables in **B**. Typing
it authorises the **file edits only** — not the branch, commit, tag, push or GitHub release, unless the user asks.

**Pre-release variant** (`release v0.1.0-beta.1`): a snapshot, not a release. Make **no file changes**. Check that
`main` is clean and green (A.1–A.2), then emit only deliverables 4–5 and the post-merge commands, marked as a GitHub
*pre-release*, and tag the image with the pre-release name so it can be redeployed by name.

**A. Update the files.**
1. **Check live git state and scope:** `git branch --show-current`, `git status`, `git log --oneline -n 20`,
   `git tag --sort=-creatordate`. Find the previous stable tag (for `v0.1.0` there is none: the scope is the whole
   history). The release commit belongs on a short-lived `chore/release-vX.Y.Z` branch off an up-to-date `main`. Flag
   unrelated uncommitted work instead of folding it in. Use today's date (`YYYY-MM-DD`, Taipei).
2. **Verify it's green:** `pnpm typecheck`, `pnpm -r test`, `pnpm build`, `pnpm format:check`. A red run **blocks** the
   release — report the failure and stop.
3. **Close `CHANGELOG.md`:** a new empty `## [Unreleased]` above a new `## [X.Y.Z] - YYYY-MM-DD`, with everything that
   was under `[Unreleased]` moved beneath it (keep the `### Added/Changed/Fixed/Removed/…` subsections; don't rewrite
   history). Replace the `[Unreleased]` lead note with a headline paragraph: what the cycle delivered, the pre-release
   tags it rolls up, and a link to the release notes.
4. **Versions:** every `package.json` must read `X.Y.Z` (normally already true since step C opened the cycle). Bump
   only a file that lags; **never** bump to the next minor in the release commit.
5. **Release notes:** `docs/release-notes/vX.Y.Z.md` with operator-facing highlights — what's new by area (tables and
   lobby, each game, statistics, Telegram UX, ops); **upgrade/deploy notes** (SQLite `PRAGMA user_version` and whether
   the migration is in place, new or renamed env vars against the `*.example` files, the Docker rebuild); known
   limitations; the pre-release tags rolled up. Link it from `docs/README.md` (a "Releases" list, newest first) and
   from the CHANGELOG headline.
6. **Rewrite every "current release" mention:** the status paragraph and **Current release target** above (the new
   release becomes current; the next minor opens), and the same in `AGENTS.md` / `docs/README.md` once they exist.
   Sweep for leftovers with
   `git grep -nE "v?[0-9]+\.[0-9]+\.[0-9]+(-(alpha|beta|rc)\.[0-9]+)?" -- "*.md" ":!references" ":!.tasks" ":!CHANGELOG.md"`.
7. **Format:** `pnpm format:check` again.

**B. Emit the deliverables** — five blocks, each in its own fenced code block, in this order:
1. The release commit message (`chore(release): vX.Y.Z`, with a summary body).
2. The pull-request title for `chore/release-vX.Y.Z` → `main`.
3. The pull-request description: summary, what the release commit touched, the verification run in A.2.
4. The GitHub release title for `vX.Y.Z` (e.g. `v0.1.0 — Avalon on Telegram`).
5. The GitHub release notes, condensed from `docs/release-notes/vX.Y.Z.md`.

Then list the **post-merge commands**. Tag the release PR's **merge commit on `main`**, only after CI is green on it
and after a **rehearsal on the test bot** (the staging profile once P7 adds it; before that, the release build run
against `@BoardlessTestBot` with a short game played end to end):

```powershell
git switch main; git pull
git tag -a vX.Y.Z -m "vX.Y.Z"
git push origin vX.Y.Z
```

Publish the GitHub release (Draft a new release → the tag → paste 4 and 5), then deploy **the image that was
rehearsed** with the deploy script (planned: `scripts\docker-up.bat X.Y.Z`; rollback `scripts\docker-up.bat previous`).
Deploy **between game sessions**: a rules change can end games in flight ([03 §6](.tasks/analysis/20261002_party-game-telegram-bot/03_target-architecture.md)).
End with the branch assessment from **Git flow**.

**C. Post-tag step (open the next cycle)** — a separate, later PR (`chore/open-X.Y+1.0`), **only when asked**: bump
every `package.json` to the next minor, give `[Unreleased]` a one-line "heading for `X.Y+1.0`" note, and update
**Current release target**. The version then stays put through that cycle's pre-releases.

## Common commands (from P0 — not available yet)

Run from the repo root. `pnpm --filter` matches the **package name**, not the directory.

```bash
pnpm install                      # install all workspaces
pnpm build                        # build packages → apps
pnpm typecheck                    # tsc --noEmit across workspaces
pnpm -r test                      # every package's vitest suite
pnpm --filter bot exec vitest run test/<file>.test.ts   # one test file
pnpm format                       # prettier --write .   (format:check = --check .)
pnpm dev                          # the bot in watch mode on the test bot
pnpm env:check                    # env files vs their *.example templates, by key name only
pnpm db:reset                     # wipe the DEV database (refuses staging/prod)
```

There is no ESLint; the gate is `typecheck` + `test` + Prettier, and CI runs it on every PR and push to `main` (a
docs-only change skips it).

## Environment notes

- **Windows + PowerShell 5.1** is the primary shell: `$env:VAR`, `$null`, `;` / `if ($?)` (no `&&`). Bash scripts are
  for Git Bash and CI only. `.bat` files must be **CRLF**. `core.autocrlf=true` on this machine; P0 adds a
  `.gitattributes` so git stores LF.
- **Config via `.env` at the repo root**, loaded by `loadEnvFile()` whatever the cwd; a variable that is already set
  wins. `config.ts` loads no file — **never add `import 'dotenv/config'` to a module the tests import** (it would load
  the live token into every test run). `APP_ENV` is `dev | staging | prod`.
- **Tokens:** never in docs, commits, logs or chats. The first `@BoardlessBot` token was pasted into a chat on
  2026-10-02 and **must be revoked in @BotFather before the first real deployment** (P0).
- **One bot token = one polling process** (a second one gets HTTP 409): dev and staging share the test bot and take
  turns; prod has its own token.
- **Datastore: SQLite** (better-sqlite3, WAL), one file in `DATA_DIR`, chosen over Postgres on purpose
  ([08 §1a](.tasks/analysis/20261002_party-game-telegram-bot/08_data-model-and-statistics.md)). Schema versioned with
  `PRAGMA user_version` and **additive migrations** — never an auto-reset of a prod database. Dev and prod use separate
  databases; nightly backups.
- **Formatting:** run Prettier before finishing a change to any `.ts`/`.json`/`.yml`/`.md`.

## Things easy to get wrong

- **`references/` is read-only.** Copy from it; never edit, import or build against it.
- **Secrets reach a chat only through `view(state, seat)`.** Renderers never receive raw state; the omniscient view
  exists only after a game ends. **Avalon quest cards are never revealed** — not after the game, not in stats; their
  values are erased from the event log when the quest resolves.
- **`dispatch()` is synchronous.** No `await` between reading state and committing its events; Telegram calls happen
  only in the outbox, after the commit ("commit, then send"). Never await network or LLM work inside a grammY handler
  (updates are processed sequentially).
- **Every button carries a step token**; a stale press gets a popup, never an action. One live prompt per kind per seat;
  prompts are retired visibly when their phase ends.
- **Rules live only in each game's `decide()`.** The UI may hide an illegal button but never decides legality.
- **Identity is the Telegram `from.id`**; nicknames are display only. One active table per user.
- **Private chats only** ("Allow Groups" off in @BotFather). Group play is future work, and ephemeral messages are never
  the only copy of a secret (delivery to an offline user isn't guaranteed).
- **Same screen for everyone** where alignment could leak: identical quest buttons, decoy night prompts in person,
  Werewolf self-destruct as a typed `/boom`, spoilered role cards with a 👁 popup and `protect_content`.
- **Engines are pure:** no I/O, no `Date.now()`, no `Math.random()`; a crypto-seeded RNG per game whose seed is never
  shown.
- **The LLM never decides game state.** It only supplies word pairs, which code validates; games run from the pool or
  the static list when the LLM is down. Qwen3 on vLLM needs `chat_template_kwargs: {enable_thinking: false}`.
- **Dev-only features** (fake players, `/dev`, the console) are structurally absent in prod, behind two independent
  guards.
- **Telegram limits:** callback data ≤ 64 bytes, text ≤ 4096 characters (split longer output), popups ≤ 200 characters,
  ~30 messages/s overall. `@grammyjs/auto-retry` with `rethrowHttpErrors: true`, and `sendChatAction` bypassing it.
- **Plain text by default** (no `parse_mode`); spoilers through `entities`; rich messages only as an opt-in alternative.
- **Only three things buzz a phone:** your-turn prompts, results, game over. Everything else is silent.
- **Mask secret event fields in logs** — the owner plays too.
