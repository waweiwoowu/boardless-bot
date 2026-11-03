# CLAUDE.md

Claude-Code-specific guidance. **The canonical, tool-neutral contributor guide is [`AGENTS.md`](AGENTS.md)**, with
a scoped `AGENTS.md` per package; they are imported below so they load with this file. Operator docs live in
[`docs/`](docs/README.md). This file keeps the quick reference, the Windows/harness notes, the end-of-turn rule and
the release procedure — the same split as `references/another-bot`.

@AGENTS.md
@apps/bot/AGENTS.md
@packages/engine/AGENTS.md
@packages/game-avalon/AGENTS.md
@packages/game-werewolf/AGENTS.md
@packages/game-spy/AGENTS.md
@packages/wordgen/AGENTS.md

## Where we are

In [`AGENTS.md`](AGENTS.md#where-we-are) (imported above); how the project got there, phase by phase, in
[`docs/history.md`](docs/history.md), which nothing imports. A phase's PR updates the first and adds its paragraph to
the second.

## Source of truth

- **Design / decisions:** [`.tasks/analysis/20261002_party-game-telegram-bot/`](.tasks/analysis/20261002_party-game-telegram-bot/)
  — read `00_overview.md` first; the plan is `12_implementation-plan.md` (with each phase's progress and deviations);
  every decision (Q1–Q33 and Q36–Q82 decided, Q34–Q35 open) is in `11_risks-and-open-questions.md` §2;
  the review before P6 is `14_review-before-p6.md`, the two-account live check `15_two-account-live-check.md`, the
  owner's dev tools (🎭, 矛盾, 🔮) `16_dev-role-pick-and-shield.md`, 誰是臥底's checks and their records
  `17_spy-verification.md`, the word generator's (P6b) `18_word-generator-verification.md`. **Role pictures** have their own folder,
  [`.tasks/analysis/20261012_role-images/`](.tasks/analysis/20261012_role-images/00_overview.md) (Q36–Q45 in its `11`,
  summarised in the main plan's). **CI's Actions minutes** too:
  [`.tasks/analysis/20261102_ci-actions-minutes/`](.tasks/analysis/20261102_ci-actions-minutes/00_overview.md) (the
  audit, the planned `verify` job, Q53–Q58, the re-measurement due 2026-11-16). **The October 2026 runtime CVEs**
  (Node2Shell, the eMudhra intermediates; PHP2Shell not applying):
  [`.tasks/analysis/20261030_runtime-cves/`](.tasks/analysis/20261030_runtime-cves/00_overview.md) (every runtime on
  this PC probed, the Node pin built on `fix/node-runtime-pin`, Q59–Q63). **The `0.2.0` cycle:**
  [`.tasks/analysis/20261103_restructure-and-ai-players/`](.tasks/analysis/20261103_restructure-and-ai-players/00_overview.md)
  (the console retired, the names and the layout, AI players, the refactor findings, working as two, planning with a
  page per folder in `artifacts/`; its plan is `09`, phases N0–N9, Q64–Q82). Keep those folders current while their
  phases are implemented; a new initiative gets a new dated folder (`.tasks/analysis/YYYYMMDD_<slug>/`).
- **`references/` is READ-ONLY and git-ignored** — see the hard rules in `AGENTS.md`.

## Ports, bots and endpoints

| Thing | Value |
|---|---|
| Production bot | `@BoardlessBot` (token in `.env.production` only) |
| Test bot | `@BoardlessTestBot` (dev, and staging from P7; token in `.env`) |
| `/health` | dev `http://localhost:8090/health` (loopback only), prod `http://127.0.0.1:18090/health`, staging (P7) `127.0.0.1:18091` — **not** 8080/18080/18081, which another bot already uses on this PC |
| Inbound ports | none (long polling) |
| Database | `DATA_DIR/boardless.db` (SQLite, WAL): dev `.\data\`, prod the `boardless-data` volume at `/data` |
| Node | **24.22.2**, to the patch: `.nvmrc` (CI), both `FROM` lines of `apps/bot/Dockerfile`, at or above `engines` (`>=24.22.1`, refused below by `.npmrc`'s `engine-strict`); the banner and `/health`'s `node` say which runs ([20261030_runtime-cves](.tasks/analysis/20261030_runtime-cves/00_overview.md)) |
| LLM (誰是臥底's word generator, P6b) | **local only** (Q50): primary `http://192.168.1.10:8000/v1` (`.150` when Q50 was decided; every boot banner since 2026-10-17 names `.152`), fallback `http://192.168.1.11:8000/v1`, both `local-chat` (Qwen3 on vLLM, thinking off); `WORDGEN_LLM_*`; optional — unset = the static list only |
| Docker | image `boardless-bot:<version>-<sha>` (`:latest` = prod, `:previous` = the image before the last deploy), each tagged build also named by its tag (`boardless-bot:0.1.0-alpha.4`) so `scripts\docker-up.bat <name>` redeploys it; compose project `boardless`; volume `boardless-data` |

## Git flow (harness rules)

The full conventions (branch names, phase branches, Conventional Commits types and scopes, PRs) are in
[`AGENTS.md`](AGENTS.md#git-workflow). The bootstrap commit (`d73d22c`: `CLAUDE.md`, `.gitignore`, the analysis
folder) was the one commit made directly on `main`; everything since lands through a branch.

**When a turn modifies files, end the response with both:**

> **Check live git state first.** Run `git branch --show-current`, `git status` and `git log --oneline -n <enough>`
> before asserting what is or isn't committed. Don't trust the session-start snapshot; live output wins.

1. **A branch assessment.** On `main`, propose a branch instead of committing to `main`. On a feature branch, keep
   same-concern changes there; recommend a new branch off `main` for an unrelated concern so each PR stays
   single-purpose.
2. **A commit message** in a fenced code block, Conventional Commits, no emojis.

Only create branches, commit, tag or push **when explicitly asked** — otherwise state the recommendation. Never
force-push, never skip hooks, never rewrite history that has been pushed.

## Versioning & releases

SemVer with one shared version string (every `package.json` reads `0.2.0`), tags `vX.Y.Z` on `main`, one root
[`CHANGELOG.md`](CHANGELOG.md) ([Keep a Changelog](https://keepachangelog.com)) whose `[Unreleased]` every PR adds to;
the milestone table is in [`AGENTS.md`](AGENTS.md#versioning--releases).

**Current release: `v0.1.0`** (2026-11-02, [release notes](docs/release-notes/v0.1.0.md)) — the whole plan, P0–P7
(the owner's decision, 2026-10-03), after a pre-release at the end of each phase from P2: `v0.1.0-alpha.1` after P2
(Avalon), `-alpha.2` after P3, `-alpha.3` after P4, `-alpha.4` after P5, `-alpha.5` between P5 and P6 (the role
pictures' merge, `8f74ea6`, tagged by the owner on 2026-10-13) and `-alpha.6` after P6. **Next release target:
`0.2.0`**, opened by step C's `chore/open-0.2.0` (2026-11-03): every `package.json` reads `0.2.0` through its
pre-releases — `v0.2.0-alpha.1` after the restructure (N1–N5), `-alpha.2` after AI seats (N6–N7), `-alpha.3`… with the
LLM players (N8), then `v0.2.0` (Q80; [09](.tasks/analysis/20261103_restructure-and-ai-players/09_implementation-plan.md)).

**Pre-release tags** are numbered from `.1` (never a bare `-alpha`): `-alpha.N` = the end of a plan phase (or a build
between phases worth naming, like `-alpha.5`), tested by
the owner and invited friends, `-beta.N` = the finished plan shared more widely (a trip, a bigger game night),
`-rc.N` = a release candidate.
They sort **below** the final (`0.1.0-alpha.1 < 0.1.0-beta.1 < 0.1.0-rc.1 < 0.1.0`), are tagged directly on a `main`
merge commit, and **do not** bump `version` or close `[Unreleased]`.

### Release procedure (`release vX.Y.Z`)

When the user types **`release vX.Y.Z`**, do the file updates in **A**, then print the deliverables in **B**. Typing
it authorises the **file edits only** — not the branch, commit, tag, push or GitHub release, unless the user asks.

**Pre-release variant** (`release v0.1.0-alpha.1`): a snapshot, not a release. Make **no file changes**. Check that
`main` is clean and green (A.1–A.2), then emit only deliverables 4–5 and the post-merge commands, marked as a GitHub
*pre-release*, and tag the image with the pre-release name so it can be redeployed by name
(`docker tag boardless-bot:<version>-<sha> boardless-bot:0.1.0-alpha.1`).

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
   lobby, each game, statistics, Telegram UX, ops); **upgrade/deploy notes** (SQLite `PRAGMA user_version` and the
   migrations it runs, new or renamed env vars against the `*.example` files, the Docker rebuild); known limitations;
   the pre-release tags rolled up. Link it from the "Releases" list in `docs/README.md` (newest first) and from the
   CHANGELOG headline.
6. **Rewrite every "current release" mention:** the status paragraph and **Current release target** above (the new
   release becomes current; the next minor opens), and the same in `AGENTS.md` and `docs/README.md`. Sweep for
   leftovers with
   `git grep -nE "v?[0-9]+\.[0-9]+\.[0-9]+(-(alpha|beta|rc)\.[0-9]+)?" -- "*.md" ":!references" ":!.tasks" ":!CHANGELOG.md"`.
7. **Format:** `pnpm format:check` again.

**B. Emit the deliverables** — five blocks, each in its own fenced code block, in this order:
1. The release commit message (`chore(release): vX.Y.Z`, with a summary body).
2. The pull-request title for `chore/release-vX.Y.Z` → `main`.
3. The pull-request description: summary, what the release commit touched, the verification run in A.2.
4. The GitHub release title for `vX.Y.Z` (e.g. `v0.1.0 — Avalon on Telegram`).
5. The GitHub release notes, condensed from `docs/release-notes/vX.Y.Z.md`.

Then list the **post-merge commands**. Tag the release PR's **merge commit on `main`**, only after CI is green on it
and after a **rehearsal on staging** — the release image on `@BoardlessTestBot` (stop `scripts\dev.bat` first —
same token) with a short game played end to end ([docs/deployment.md](docs/deployment.md#rehearse-on-staging-first)):

```powershell
git switch main; git pull
scripts\staging-up.bat         # builds boardless-bot:candidate = boardless-bot:X.Y.Z-<sha> (no -dirty), runs it
# play a short game on @BoardlessTestBot, /stats; then:
docker compose -f docker-compose.staging.yml down
git tag -a vX.Y.Z -m "vX.Y.Z"
git push origin vX.Y.Z
```

Publish the GitHub release (Draft a new release → the tag → paste 4 and 5), then deploy **the image that was
rehearsed**, not a new build; its boot line must read `starting boardless X.Y.Z+<sha>` with no `-dirty`:

```powershell
docker tag boardless-bot:X.Y.Z-<sha> boardless-bot:X.Y.Z
scripts\docker-up.bat X.Y.Z    # waits until healthy; /health must show version X.Y.Z
# rollback, if needed:  scripts\docker-up.bat previous
```

Deploy **between game sessions**: a rules change can end games in flight ([03 §6](.tasks/analysis/20261002_party-game-telegram-bot/03_target-architecture.md)).
End with the branch assessment from **Git flow**.

**C. Post-tag step (open the next cycle)** — a separate, later PR (`chore/open-X.Y+1.0`), **only when asked**: bump
every `package.json` to the next minor, give `[Unreleased]` a one-line "heading for `X.Y+1.0`" note, and update
**Current release target**. The version then stays put through that cycle's pre-releases.

## Common commands

Run from the repo root. `pnpm --filter` matches the **package name**, not the directory. Full workflow:
[`docs/development.md`](docs/development.md).

```bash
pnpm install                      # install all workspaces (compiles better-sqlite3)
pnpm build                        # build packages → apps
pnpm typecheck                    # tsc across workspaces, tests included
pnpm -r test                      # every package's vitest suite
pnpm --filter bot exec vitest run test/<file>.test.ts   # one test file
pnpm --filter bot exec vitest run -t "<test name>"      # tests matching a name
pnpm format                       # prettier --write .   (format:check = --check .)
pnpm dev                          # the bot in watch mode on the test bot
UPDATE_GOLDEN=1 pnpm --filter bot exec vitest run test/transcripts.test.ts   # rewrite the golden transcripts after an intended change
pnpm env:check                    # env files vs their *.example templates, by key name only
pnpm db:reset                     # wipe the DEV database (refuses staging/prod; --dry-run lists the files)
pnpm stats:rebuild                # recompute every finished game's statistics from its event log
pnpm art:check --list             # the role pictures in art/ (or a delivery's folder): the report, every folder's files
```

Windows scripts: `scripts\dev.bat` (checks `.env`, builds the workspace packages, runs `pnpm dev` with live logs),
`scripts\docker-up.bat` (builds `boardless-bot:<version>-<sha>` and deploys it as `:latest`, keeping the outgoing image as `:previous`;
`docker-up.bat <tag>` deploys an existing image, `docker-up.bat previous` rolls back) and `scripts\staging-up.bat`
(P7: builds `boardless-bot:candidate`, also `<version>-<sha>`, and runs it on the test bot as project
`boardless-staging`, `127.0.0.1:18091`; refuses while the dev bot runs). `node scripts\image-tag.mjs`
prints the build tag.

## Environment notes

- **Windows + PowerShell 5.1** is the primary shell: `$env:VAR`, `$null`, `;` / `if ($?)` (no `&&`). Bash scripts are
  for Git Bash and CI only. `.bat` files must be **CRLF** (`.gitattributes` enforces it); everything else is LF.
  **Git Bash's `sed -i` rewrites a file with LF line endings** — never use it on a `.bat`: write the file whole
  (`printf '%s\r\n' …`) or edit it in an editor. For Markdown and code, prefer the Edit tool over shell substitutions:
  backslashes and escapes get eaten on the way (a `\b` once landed in a doc as a control character).
- **Config via `.env` at the repo root**, loaded by `loadEnvFile()` whatever the cwd; a variable that is already set
  wins. `config.ts` loads no file. `APP_ENV` is `dev | staging | prod`. Every key: [`docs/configuration.md`](docs/configuration.md).
- **Tokens:** never in docs, commits, logs or chats. The first `@BoardlessBot` token was pasted into a chat on
  2026-10-02; the owner **revoked** it the same day, and only the new one goes into `.env.production`.
- **One bot token = one polling process** (a second one gets HTTP 409): dev and staging share the test bot and take
  turns; prod has its own token.
- **Datastore: SQLite** (better-sqlite3, WAL), one file in `DATA_DIR`, chosen over Postgres on purpose
  ([08 §1a](.tasks/analysis/20261002_party-game-telegram-bot/08_data-model-and-statistics.md)). Schema versioned with
  `PRAGMA user_version` (v1 P0: `users`, `audit`; v2 P1: `tables`, `seats`, `games`, `game_events`, `game_players`,
  `ui_messages`, `users.active_table_id`; v3 after P2's live checks: `tables.public`; v4 after the two-account live
  check, on `feat/live-check-2`: `tables.art`, `games.art`; v5 with P6a: `word_pairs`, `games.pair_id`,
  `pair_ratings`; v6 with P6b: `word_pairs.theme`) and **additive migrations**.
  Dev and prod use separate databases; nightly backups (P3) go to `DATA_DIR/backups`. v2 is in prod (since the first deploy), so a schema
  change is always a new migration; an image older than the database refuses to start, so a rollback across a
  migration needs a backup.
- **Library versions (the Q13 trial, P0):** the newest majors, with no fallback needed — TypeScript 7.0, vitest 5
  (+ vite 8 as its peer), better-sqlite3 13, dotenv 18, grammY 1.46 + auto-retry 2, Prettier 3.9, tsx 4.23, Node 24
  (pinned to 24.22.2 since the runtime CVEs; see the table above);
  since P1 also zod 4.6 (game settings) and fast-check 4.10 (property tests). better-sqlite3 13 **compiles from
  source** at install: this PC has the VS 2022 Build Tools; the image installs `python3 make g++`.
- **The workspace packages are imported built** (`packages/*/dist`): `pnpm build` before `typecheck`/tests and after
  changing the engine or a game; `dev.bat` builds them first, but `pnpm dev` alone runs the last build (a UI change
  shows only after `pnpm build`).
- **Formatting:** run Prettier before finishing a change to any `.ts`/`.mjs`/`.json`/`.yml`. Markdown and `.tasks/`
  are ignored on purpose (Prettier would pad every table), and CI starts no run for docs-only changes (but
  `docs/role-art.md` and `art/`, which `role-art.test.ts` reads; see `ci-plan.mjs`'s `TEST_INPUTS`). If
  `format:check` names a file you didn't touch, its copy has CRLF endings: `pnpm format` fixes it.
