# apps/bot — AGENTS.md

The one running process. Read the root [`AGENTS.md`](../../AGENTS.md) first. Design:
[`.tasks/analysis/20261002_party-game-telegram-bot/`](../../.tasks/analysis/20261002_party-game-telegram-bot/)
(03 is the architecture).

## Layer map (after P0)

```
index.ts   boot: env → config → banner → buildCore → /health → Telegram (getMe, menus, profile) → long polling
  │
  ├─ core.ts       buildCore(config) → {config, store, metrics}: everything that is not grammY
  │                  └─ store/   openStore(): WAL, migrations.ts (user_version), users.ts, audit.ts
  ├─ telegram/     the ONLY folder that imports grammY
  │    bot.ts        wireBot (middleware → handlers), sendReply, menus, profile, countApiCalls, installAutoRetry
  │    i18n.ts       messages(lang), langFor(), menus — grammY-free, re-exported by lib.ts
  │    message-limit.ts
  ├─ access.ts     owner / deny-list / invite gate, the owner's /whitelist — grammY-free
  ├─ health.ts     /health (health-check.ts is the Docker probe)
  └─ env.ts, config.ts, build-info.ts, metrics.ts, log.ts, reply.ts
lib.ts = the grammY-free barrel, the `bot/lib` subpath the console (P1) imports.
```

P1 adds `tables/` (TableService), `runtime/` (GameRunner, dispatch, recovery, timers), `transport/` (Transport,
Outbox, PromptRegistry) and `dev/` (fake players, built only outside prod), per
[03 §2](../../.tasks/analysis/20261002_party-game-telegram-bot/03_target-architecture.md).

## Config and env loading

- **`env.ts` (`loadEnvFile`) is called by entrypoints only** (`index.ts`, `scripts/db-reset.ts`, the console from
  P1), before `loadConfig()`. It finds the workspace root from its own location and loads `<root>/.env` (or
  `ENV_FILE`), never overriding a variable that is already set (`override: false` is explicit: dotenv ≥ 18 would
  otherwise take its default from a `DOTENV_OVERRIDE` in the shell).
- **`config.ts` stays side-effect free** — it reads `process.env` and nothing else. Never add `import 'dotenv/config'`
  (or any file loading) to a module the tests import: it would pour the developer's `.env`, with the live token,
  into every test run.
- **Fail loud, never guess:** every helper throws on a value it can't read (`APP_ENV=production`,
  `WHITELIST_ENABLED=ture`, `HEALTH_PORT=80x`, an unknown `TZ`, a non-numeric id). Unlike the reference's, `boolEnv`
  refuses a typo: a mistyped `WHITELIST_ENABLED` must not open an invite-only bot.
- `loadConfig({root, platform})` resolves a relative `DATA_DIR` against the root, never the cwd; both options exist
  for tests. A dev `DATA_DIR=/data` on Windows is refused (it means `C:\data`).
- **Keys land with the phase that reads them** (03 §12): nothing in `BotConfig` is a setting that does nothing yet.
  Add a key with its parsing, a test, `docs/configuration.md`, and both `*.example` files (`pnpm env:check`
  compares them by name).

## Store (SQLite)

- **All SQL lives in `store/`** (08 §1a), so a later database change stays in one folder. The rest of the bot calls
  repositories.
- **Migrations are additive and append-only** (`store/migrations.ts`): one per `user_version`, 1, 2, 3… with no gaps,
  each in its own transaction with its version bump. **A shipped migration is never edited**; a change is a new one.
  P1's tables arrive as v2.
- `migrate()` **refuses** instead of guessing: a database newer than the build (a rollback onto newer data) and a
  database with tables but no version (a wrong `DATA_DIR`). `openStore()` closes the file when it refuses, so the
  operator can move it at once. Never "fix" a prod database by resetting it.
- better-sqlite3 is **synchronous**, which is what makes P1's dispatch lock-free (03 §9). Don't wrap repositories in
  promises.
- Repositories take `now` as an argument (no `Date.now()` inside), so tests are deterministic. Tests use
  `openStore(':memory:')` or a temp file.
- `users.language_code` keeps the client's last known language: from P1 most messages go out **outside** an update
  (fan-out to every seat), and `langFor(user.lang, user.language_code, DEFAULT_LANG)` must still pick the right one.

## Telegram (`telegram/bot.ts`)

- **Middleware order:** (1) reach — a sender, not on the deny-list, in a **private** chat; everything else is dropped
  without a reply; (2) one log line per message or press ("no `tapped` line = the update never arrived"); (3) the
  caller — `users.seen()`, the language, the invite gate. Handlers come after, and read `ctx.caller`.
- **Never await slow work in a handler.** grammY processes updates one at a time; from P1 that is what serializes
  every game action. Network sends go through the outbox (P1).
- **Owner commands answer like an unknown command** for anyone else (`/whitelist` now, `/admin` in P3).
- **`sendReply`** is the one send path for a `Reply`: plain text (no parse mode), split past 4096 characters, buttons
  under the last part, only the first part may buzz.
- **Menus and the profile are set at boot, per token** (`registerCommandMenu`, `registerBotProfile`). The profile
  (name, description, short description from 09 §3) is **compared before it is set**: the setters are rate-limited
  and `tsx watch` restarts the bot on every save. Dev and staging get the 🧪 texts.
- **`countApiCalls` before `installAutoRetry`:** a transformer installed later wraps the earlier ones, so the counter
  sits under auto-retry and sees every attempt (429s included). Auto-retry keeps the reference's config:
  `rethrowHttpErrors: true` (else a network outage leaves long polling deaf for up to an hour), and
  `sendChatAction` bypasses it.
- **Fatal Telegram errors end the process** with one `FATAL:` line and exit code 1: getMe failing (a revoked token,
  no network) and polling stopping (401, or 409 = another poller on the token). Docker's restart policy retries.

## /health

200 only while long polling is alive (`telegram: polling` and a successful `getUpdates` within 90 s), else 503 with
`status: degraded`. The body names the build (`version`, `revision`), `appEnv`, the bot, `db.schemaVersion` and the
metrics. Without a token it is 503 with `telegram: disabled` — exactly what CI's token-less image boot asserts. On a
dev host it listens on `127.0.0.1` only.

## Tests

- **The offline bot** ([`test/helpers/offline-bot.ts`](test/helpers/offline-bot.ts), ported from the reference):
  `new Bot('TEST:TOKEN', {botInfo})` skips getMe, a transformer answers and records every API call, and
  `bot.handleUpdate()` drives the handlers. No network, no token.
- A hand-built command update needs its **`bot_command` entity** (`textUpdate` adds it), or `bot.command()` never
  matches.
- `bot.handleUpdate()` **rethrows** a handler error as a `BotError`; long polling hands it to `bot.catch`. A test of
  that path calls `bot.errorHandler(err)` itself.
- Inject `log` and `now` into `wireBot` instead of spying on stdout or the clock.

## Gotchas

- **better-sqlite3 13 compiles its native addon at install** (node-gyp): Windows needs the Visual Studio Build Tools
  (C++) and Python; the image's `base` stage installs `python3 make g++`.
- **The runner image holds only `node_modules` (prod) and `dist/`.** Anything new the process reads from disk at
  runtime needs its own `COPY` in the [`Dockerfile`](Dockerfile); CI boots the image to catch a miss at boot.
- `reply.ts` is types only; `lib.ts` must stay grammY-free (the console imports it).
