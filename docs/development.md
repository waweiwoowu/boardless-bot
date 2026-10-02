# Development

How to build and run Boardless on your machine (the **dev** profile, on the test bot). Windows + PowerShell is the
reference environment; the code is cross-platform and ships in a Linux Docker image.

## Prerequisites

- **Node 24** and **pnpm** (`corepack enable`; the repo pins pnpm through `packageManager`).
- **A C++ toolchain for better-sqlite3**, which compiles its native addon during `pnpm install`: on Windows the
  Visual Studio Build Tools with "Desktop development with C++", and Python 3. The owner's PC has both (VS 2022
  Build Tools).
- **Docker Desktop**, only to build and run the production image.
- **The test bot's token** (below). Never the production one: a token allows one polling process, and a second
  process on the same token gets HTTP 409.

## The test bot (@BotFather, once)

1. In [@BotFather](https://t.me/BotFather): `/newbot` → name `🧪 免帶桌遊（測試）` → username **`BoardlessTestBot`**
   (if it is taken, any `Boardless…TestBot`: only the production username is public-facing).
2. **Bot Settings → Allow Groups → Turn off**, on this bot and on `@BoardlessBot`: the bot plays in private chats
   only, and stays silent in a group anyway.
3. Put the token in `.env` (next section) and nowhere else: not in a doc, a commit, a log or a chat. A token that
   leaks gets `/revoke`d at once.

The bot sets its own name, description and short description at boot (with the 🧪 test-bot texts), and its command
menus, so there is nothing else to configure in @BotFather.

## First run

```powershell
pnpm install                     # all workspaces; compiles better-sqlite3
Copy-Item .env.example .env      # then fill in TELEGRAM_BOT_TOKEN and OWNER_TELEGRAM_ID
pnpm env:check                   # .env has every key .env.example has (names only, never values)
scripts\dev.bat                  # checks .env, builds the workspace packages, runs the bot in watch mode
```

Your Telegram user id: message the bot once and read the log line `[bot] <your id> -> /start`, then put it in
`OWNER_TELEGRAM_ID` and restart. The test bot is invite-only (`WHITELIST_ENABLED=true`): approve a friend with
`/whitelist <their id>` from your own account (they see their id when the bot turns them away, with a copy button).

The first log lines say exactly what was loaded — check them whenever something looks off:

```
starting boardless 0.1.0 (env=dev, TZ=Asia/Taipei, lang=zh)
  env file : C:\…\boardless-bot\.env
  root     : C:\…\boardless-bot
  data     : C:\…\boardless-bot\data
  health   : 127.0.0.1:8090/health
  telegram : token set; owner 123456789, 0 blocked, whitelist on
database C:\…\boardless-bot\data\boardless.db: schema v0 -> v1 (v1 users and audit)
/health listening on 127.0.0.1:8090
telegram @BoardlessTestBot starting long polling
telegram long polling started
```

**Any launcher works:** the bot loads `.env` from the repo root and resolves `./data` against it, whatever folder it
starts in, so `scripts\dev.bat`, `pnpm dev` and `pnpm --filter bot dev` all boot the same dev stack. Saving a source
file restarts the bot (`tsx watch`); **after editing `.env`, restart it yourself** — the watcher ignores dotfiles.

Without a token the bot still boots and serves `/health` (503, `telegram: "disabled"`): handy to check a build.

## Everyday commands

Run from the repo root. `pnpm --filter` matches the **package name** (`bot`), not the directory.

```powershell
pnpm dev                     # the bot in watch mode (what dev.bat runs)
pnpm build                   # tsc build, packages → apps
pnpm typecheck               # tsc across the workspace, tests included
pnpm -r test                 # every package's vitest suite
pnpm --filter bot exec vitest run test/bot.test.ts   # one test file
pnpm format                  # prettier --write .
pnpm format:check            # prettier --check . (the whole repo, as CI checks it)
pnpm env:check               # env files vs their templates, by key name
pnpm db:reset --dry-run      # list the dev database files; without --dry-run, delete them
curl.exe -s http://localhost:8090/health
```

**Formatting:** run Prettier before finishing a change to a `.ts`/`.mjs`/`.json`/`.yml` file. Markdown is left alone
on purpose. If `format:check` names a file you didn't touch, your copy has Windows line endings: `pnpm format` fixes
it, and git stores LF anyway (`.gitattributes`). `.bat` files are the exception: they must stay CRLF.

## Tests

`apps/bot/test/` runs with vitest, with no network and no token:

| Suite | Covers |
|---|---|
| `config`, `env` | every env key, the fail-loud cases, root-relative paths, `.env` loading that never overrides |
| `store` | the `user_version` migration runner (new, current, partial, failed, newer, foreign databases), users, audit |
| `bot`, `bot-setup` | the offline bot: `/start` and `/help` in both languages, fallbacks, the deny-list, groups, the invite gate, `/whitelist`; menus, the profile sync, auto-retry, the API call counter |
| `health`, `access`, `i18n`, `message-limit` | `/health` states, access rules, language choice and copy limits, message splitting |

**The offline bot** (`apps/bot/test/helpers/offline-bot.ts`) is a real grammY `Bot` whose API calls are answered and
recorded in-process: build updates with `textUpdate('/start')`, `callbackUpdate(…)`, `messageUpdate({…})`, feed them
to `bot.handleUpdate()`, and assert on `bot.calls`. A command update needs its `bot_command` entity, which
`textUpdate` adds.

## CI

GitHub Actions runs [`.github/workflows/ci.yml`](../.github/workflows/ci.yml) on every pull request and every push to
`main`, or by hand (Actions → CI → Run workflow) — once the repo has a GitHub remote. It runs the same gate as above,
so **run it locally before pushing**: `pnpm build`, `pnpm typecheck`, `pnpm -r test`, `pnpm format:check`.

| Job | What it does |
|---|---|
| `changes` | Lists the changed files. If every one is Markdown or under `.tasks/`, the other two jobs are skipped (a skipped job still counts as passed, so a docs-only PR can merge). When it can't tell, everything runs |
| `check` | `pnpm install --frozen-lockfile`, `pnpm build`, then `pnpm typecheck`, `pnpm -r test` and `pnpm format:check` on Node 24 — the last three all run even when one fails, so one run lists every problem |
| `image` | Builds `apps/bot/Dockerfile` with the version and revision `docker-up.bat` would pass, boots it once with no token in the prod profile, and checks that `/health` answers for that build with the schema migrated. That catches what only the slim image can get wrong: a runtime import of a devDependency, a file the Dockerfile doesn't copy, the native addon |

CI needs no secrets: no bot token, no LLM, no registry.

## The database (dev)

The dev database is `.\data\boardless.db` (SQLite, WAL), separate from production's `/data` volume. Its schema is
versioned (`PRAGMA user_version`) and only ever moves forward through the migrations in
`apps/bot/src/store/migrations.ts`; the boot log says which ran. The bot **refuses to start** on a database written
by a newer build, or one with tables but no version (another app's file), rather than touch it.

To start over in dev:

```powershell
pnpm db:reset --dry-run      # the files it would delete (the same database the bot opens)
pnpm db:reset                # delete them (stop the bot first); refuses unless APP_ENV=dev and DATA_DIR isn't /data
```

## Layout

- `apps/bot` — the one running process: boot, the grammY adapter (`telegram/`), the store (`store/`), access rules,
  `/health`. Its invariants: [`apps/bot/AGENTS.md`](../apps/bot/AGENTS.md).
- `packages/*` — the game engine and the games, from P1.
- `scripts/` — `dev.bat`, `docker-up.bat`, `image-tag.mjs`, `env-check.mjs`, `db-reset.ts`.
