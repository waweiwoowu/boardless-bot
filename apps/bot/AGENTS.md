# apps/bot — AGENTS.md

The one running process. Read the root [`AGENTS.md`](../../AGENTS.md) first; the game contract it runs is in
[`packages/engine/AGENTS.md`](../../packages/engine/AGENTS.md).

## Map

### Layer map (after N3)

```
index.ts   boot: env → config → banner → buildCore → /health → Telegram (getMe, menus, profile)
           → the outbox's transport → recovery of open games → the idle sweep → long polling
  │        (the top keeps the entrypoints and what everything imports: index.ts, health-check.ts — the Docker
  │         probe — config.ts, env.ts, log.ts: stdout, in dev also DATA_DIR/logs/dev-<date>.log)
  │
  ├─ app/           composition, the router and the gate
  │    core.ts        buildCore(config) → {store, games, outbox, runner, tables, dev?, app, metrics}: no grammY;
  │                   gamesFor: Avalon, Werewolf and 誰是臥底 in every profile, the toy game outside prod
  │    app.ts         BoardlessApp: the router — commands, typed input, buttons (the tests drive it too)
  │    access.ts      owner / deny-list / invite gate, the owner's /whitelist — grammY-free
  │    caller.ts      Caller (who sent an update) and Answer (a button's popup)    reply.ts  types only
  ├─ tables/        TableService (service.ts): the facade — codes, joins, leaving, the lobby card, start/end/rematch/
  │                 close, the idle sweep, the presses, /role and 📜 (the record)
  │    shared.ts      the shared context the parts get (TableParts): seated, settingsOf, confirm, the shuffle
  │    menus.ts       the host's menus (settings, steppers, typed settings, seats) and the pickers (games, rules, public)
  │    host.ts        👢 kick, 👑 transfer and claim, 🔔, ⏭️'s grace     talk.ts   table talk     names.ts  /name, ✏️
  │    lobby.ts       the lobby card and the host's menus (pure)        copy.ts   the tables' and runtime's copy
  ├─ runtime/       GameRunner (runner.ts): the facade — start, dispatch, presses, typed moves, the host's controls
  │    live.ts        the shared context the parts get (Runtime): the options, the live games, slot/track/rc
  │    render.ts      the board, the role card, the prompts, the sections, a dispatch's effects, resync
  │    intro-outro.ts the intro (role card first) and the outro (result, review, 📜)
  │    deadlines.ts   timers, the halfway reminder, the countdown       recovery.ts   boot recovery, replay, scrubEnded
  │    role-image.ts  🖼: the dealt picture, its slot and timer          dev.ts        矛盾's row, 🔮's lines
  │    context.ts     a table's seats, names and audience                scheduler.ts  real / manual clock
  │    content.ts     the content sources a deal may need (P6: wordPair)
  ├─ transport/     Outbox (the only way out), callback.ts (codec), transport.ts (interface), memory.ts
  ├─ telegram/      the ONLY folder that imports grammY (and index.ts)
  │    bot.ts         middleware (reach, log, caller + gate) → app; menus, profile, countApiCalls, installAutoRetry
  │    transport.ts   TelegramTransport: UiMessage → sendMessage / editMessageText, errors → outbox kinds
  │    message-limit.ts
  ├─ copy/          grammY-free copy, imported across the bot; it imports no service, store or runtime
  │    i18n.ts        the bot-level copy, langFor(), menus                typo.ts   the edit distance ("did you mean")
  ├─ words/         誰是臥底's words
  │    pairs.ts       the word pairs (P6): the static list synced at boot, the wordPair source and its preparation
  │                   (a custom theme's batch), the 👍/👎's store side   ratings.ts  👍/👎 on the post-game card
  │    pool.ts        the word pool (P6b): every cell refilled in the background from the local LLMs, a theme's batch
  │    llm.ts         the local LLMs from WORDGEN_LLM_* (@boardless/llm's clients and FailoverLlm), the banner line,
  │                   the model check
  ├─ art/           role art: catalog.ts (ART_DIR read at boot, the report), pictures.ts (who gets which picture)
  ├─ stats/         StatsService: /stats, /top (08 §4–§5); rebuild.ts recomputes game_players from the logs
  ├─ ops/           the operator's side
  │    admin.ts       the owner's /admin: the overview (the words too), end a table, maintenance mode, a backup now
  │    backup.ts      nightly SQLite backups into DATA_DIR/backups (from 04:00 in TZ), rotated after BACKUP_KEEP_DAYS
  │    heartbeat.ts   the external heartbeat (P7): HEARTBEAT_URL pinged while /health would answer 200
  │    health.ts      /health                                            metrics.ts, build-info.ts
  ├─ cli/           command-line entries: stats-rebuild.ts (pnpm stats:rebuild), art-check.ts (pnpm art:check);
  │                 in the container node apps/bot/dist/cli/<name>.js
  ├─ dev/           DevTools: fake players, /dev as, /dev role, /dev shield|spear, /dev god, the dv buttons (16) — built only
  │                 outside prod; prefs.ts: the owner's dev preferences (DATA_DIR/dev-prefs.json); lobby.ts: their
  │                 lobby half — fake players, /dev as, /dev role|shield|spear|god, 🧪's menu, what a deal gets
  └─ store/         SQLite, the ONLY folder with SQL, importing nothing of the bot outside it: migrations (v6), users,
                    audit, tables, seats, games (+ events, players), ui-messages, stats (the read-only statistics
                    queries), word-pairs (誰是臥底's pairs — the list's, the LLM's, the custom themes' — games' pairs, ratings)
```

A new file goes where the map says; a new kind of file is a new folder, not the top level. **The layering is a test**
(`test/architecture.test.ts`): grammY only in `telegram/` and `index.ts`; SQL only in `store/`, which imports nothing
of the bot outside it; `copy/` free of services, the store and the runtime. A failure names the file and the import.

## Rules

A rule's "Check:" is a file in `test/` and the test, or its `describe`, that holds it.

### Config and env loading

- **`env.ts` (`loadEnvFile`) is called by entrypoints only** (`index.ts`, `scripts/dev/db-reset.ts`), before
  `loadConfig()`: it finds the workspace root from its own location and loads `<root>/.env` (or `ENV_FILE`), never
  overriding a variable already set. Check: `env.test.ts`. Why `override: false` is explicit: dotenv ≥ 18 would
  otherwise take its default from a `DOTENV_OVERRIDE` in the shell.
- **`config.ts` stays side-effect free:** it reads `process.env` and nothing else; never `import 'dotenv/config'` (or
  any file loading) in a module the tests import. Why: it would pour the developer's `.env`, with the live token,
  into every test run.
- **Fail loud, never guess:** every helper throws on a value it can't read (`APP_ENV=production`,
  `WHITELIST_ENABLED=ture`, `HEALTH_PORT=80x`, an unknown `TZ`, a non-numeric id, `TABLE_CODE_DIGITS=3`), `boolEnv`
  on a typo, and `DEV_FAKE_PLAYERS=true` with `APP_ENV=prod` is refused too. Check: `config.test.ts`. Why: a mistyped
  `WHITELIST_ENABLED` must not open an invite-only bot.
- **`APP_ENV` is `dev | staging | prod`**; every key, its default and its phase:
  [`docs/configuration.md`](../../docs/configuration.md).
- **`loadConfig({root, platform})` resolves a relative `DATA_DIR` against the root, never the cwd** (both options exist
  for tests); a dev `DATA_DIR=/data` on Windows is refused, since it means `C:\data`. Check: `config.test.ts`, paths
  and the Windows /data guard.
- **A key lands with the phase that reads it** (03 §12): nothing in `BotConfig` is a setting that does nothing yet. A
  key comes with its parsing, a test, `docs/configuration.md`, and both `*.example` files. Check: `pnpm env:check`
  compares them by name.

### The runtime (`runtime/`)

Moved beside the code: [`src/runtime/AGENTS.md`](src/runtime/AGENTS.md) (Claude Code loads it with any file
there).

### The outbox (`transport/outbox.ts`)

- **The only way a message leaves the bot.** Callers enqueue synchronously and return; delivery is asynchronous: one
  FIFO per chat, calls paced globally (`OUTBOX_MAX_CALLS_PER_SEC`), up to 8 chats in flight. Check:
  `transport.test.ts`, Outbox.
- **A chat's slots are tracked in `ui_messages`, one live row each:** the lobby card, the board, the role card, one
  prompt per key and one section per key (the key in `prompt_key`). `show` edits the live message (or sends a fresh
  one, optionally pinned, deleting or unpinning the old); `retire` edits it into its outcome without buttons; `remove`
  deletes it; `sweep` retires a table's every live message in a chat, and `retireKind` only one kind, leaving the text.
  Outside the slots, `send` and `edit` handle one-off messages, and `delete` removes one known message (the bot's own
  pin notice).
- **An edit still waiting is replaced by a newer one for the same slot,** and an edit that changes nothing is skipped.
- **Errors by kind:** a 403 drops the chat's queue and `onBlocked` marks the seat 📵 (the host is told); "message to
  edit not found" sends a fresh message; "not modified" is fine; a network error is retried 4 times with backoff;
  anything else is one log line, dropped.

### Tables (`tables/`)

Moved beside the code: [`src/tables/AGENTS.md`](src/tables/AGENTS.md) (Claude Code loads it with any file
there).

### Dev tools (`dev/tools.ts`)

Moved beside the code: [`src/dev/AGENTS.md`](src/dev/AGENTS.md) (Claude Code loads it with any file
there).

### Telegram (`telegram/`)

- **Telegram's limits:** callback data ≤ 64 bytes, text ≤ 4096 characters (`message-limit.ts` splits longer output),
  popups ≤ 200 characters, ~30 messages a second overall (the outbox paces itself: `OUTBOX_MAX_CALLS_PER_SEC`). Check:
  `transport.test.ts` (64 bytes) and `message-limit.test.ts`.
- **The middleware runs in order: reach, the log line, the caller,** then the app (`app.text`, `app.press`,
  `app.nonText`). Check: `bot.test.ts`, who reaches the bot and secrets stay out of the log.
  - **Reach:** a sender who isn't on the deny-list and isn't a bot, in a **private** chat; anything else is dropped
    without a reply (another bot can't play, and a reply to it only gets a 403). An update from **the bot itself** is
    Telegram's "pinned a message" notice after a pin: deleted through the outbox (`outbox.delete`), unlogged.
  - **One log line per message or press** ("no `tapped` line = the update never arrived"), masking a game button's
    choice, text typed at a playing table, any command there the bot doesn't read itself (a game's move: "(command at
    a playing table)", `isBotCommand`), and a host's typed setting ("(a typed setting)": a custom theme is words a
    group wrote about itself).
  - **The caller:** `users.seen()`, the language, the invite gate.
- **Never await slow work in a handler.** The app dispatches synchronously and the outbox sends afterwards; a button's
  answer (`answerCallbackQuery`) is the one call a handler makes itself.
- **A command reads its argument without a space when it can't be part of its name** (`/name志明`), and a mistyped
  one gets "did you mean" (`meantCommand`: one edit, two for longer names, adjacent swaps count as one, ties go to the
  command it begins, never a command the caller can't use, never the exact name of one). Check: `tables.test.ts`,
  `/name志明` without a space.
- **`/name` takes letters, marks, digits, spaces and `- _ . · ・ '`, up to 16** (no `/`, `*`, emoji); alone it shows
  the name with ✏️ 改名字 (`nm:0:0:edit`), after which the next text (within 5 minutes, before any command) is the
  name, ahead of a move or table talk; a refused name keeps the wait. Check: `tables.test.ts`, /name.
- **Owner commands answer like an unknown command for anyone else** (`/whitelist`, `/dev`, `/admin`), and the owner's
  `/admin` buttons (`ad:0:0:<verb>`) and dev buttons (`dv:…`, 16) have expired for anyone else. Check: `bot.test.ts`
  and `admin.test.ts`. Why: they can't be discovered.
- **`/lang`** (in `app/app.ts`, buttons in the `l` namespace) **stores `users.lang`, which `langFor` reads before the
  client's `language_code`** for every message, fan-out included; the table service redraws only that user's view.
  The command menu can't follow it: menus are per Telegram language, and a per-chat menu would be a Bot API call from
  a handler. Check: `lang.test.ts`.
- **`TelegramTransport` sends plain text** (no parse mode): spoilers as entities, `protect_content`, silent sends, link
  previews off, buttons as raw inline keyboards (`style`, `copy_text`; never `disabled`, which Telegram Web can't show:
  Q20); an edit without buttons sends an empty keyboard, which removes them. A long text is split; a message with
  spoilers is kept whole. Check: `bot.test.ts`, TelegramTransport.
- **Menus and the profile are set at boot, per token** (`registerCommandMenu`, `registerBotProfile`), and the owner's
  menu again on the owner's first contact (`registerOwnerMenu`; it fails with "chat not found" before that). The
  profile is **compared before it is set**. Check: `bot-setup.test.ts`. Why: the setters are rate-limited, and
  `tsx watch` restarts the bot on every save.
- **`countApiCalls` before `installAutoRetry`:** a transformer installed later wraps the earlier ones, so the counter
  sits under auto-retry and sees every attempt (429s included). Auto-retry keeps the reference's config:
  `rethrowHttpErrors: true`, and `sendChatAction` bypasses it. Check: `bot-setup.test.ts`. Why `rethrowHttpErrors`:
  else a network outage leaves long polling deaf for up to an hour.
- **Fatal Telegram errors end the process** with one `FATAL:` line and exit code 1: getMe failing (a revoked token, no
  network) and polling stopping (401, or 409 = another poller on the token). Why: Docker's restart policy retries.

### Operations

- **A backup is due once per backup day** (`ops/backup.ts`): the minute timer in `index.ts` (and the boot) calls
  `tick()`, and a backup is due when none was taken since the current backup day began (04:00 in `TZ`), read from the
  file names (UTC times). `store.backup()` is better-sqlite3's online backup; rotation deletes those older than
  `BACKUP_KEEP_DAYS`, never the newest. Built only when `buildCore` gets a `backupDir` (the process, not the tests).
  Check: `admin.test.ts`, nightly backups. Why the file names: a restart neither skips a night nor takes two.
- **The external heartbeat pings only while the bot is healthy** (`ops/heartbeat.ts`): with `HEARTBEAT_URL`,
  `index.ts` starts a `Heartbeat` once long polling starts; every `HEARTBEAT_INTERVAL_SECONDS` it GETs the URL **only
  while `isHealthy`** (`/health`'s 200). One ping at a time, 10 s each; the first failure and the recovery are logged,
  never every minute; the URL's host only, anywhere (the path lets anyone ping); `/health`'s `heartbeat`. Check:
  `heartbeat.test.ts`. Why: a deaf bot falls silent and the outside monitor alerts.
- **Telegram's errors by kind** (17 O9): `countApiCalls` names each failure `<method> <code>: <description>` (numbers
  as `#`) into `metrics.telegramErrorKinds` (30 kinds at most, then `other`) and logs a kind the first time it is seen
  since the boot. Check: `bot-setup.test.ts`, countApiCalls.
- **Maintenance mode** (`/admin pause`) **refuses `/new` and starting a game, in memory** (a restart ends it); joining
  and games in progress go on. `/admin end <code>` closes a table as `admin_closed`, audited. Check: `admin.test.ts`.

### Words (`words/`)

- **The word-pair source** (`words/pairs.ts`, `WordPairs`) **deals a pair the table and its players haven't had
  lately:** wordgen's static list is synced into `word_pairs` by `buildCore` (`wordSync`, logged at boot as `words: 234
  static pairs`); the candidates of the table's category and difficulty, of its category, of its difficulty and of any
  go to wordgen's `pickWidening` — the first list with a pair neither the table's last `TABLE_WINDOW` (30) games nor a
  seated player's last `PLAYER_WINDOW` (50) had, then one the table hasn't played, then the narrowest's oldest (Q49);
  `games.pair_id`, `times_used`, `last_used_at` written by `record`. Check: `word-pairs.test.ts`, dealing a word pair.
  Why the widening: a setting's two pairs were dealt in turn.
- **Which pair a game got is never logged.**
- **誰是臥底's preparation** (`WordPairs.prepare`) **never rejects:** with a custom theme and none of its pairs left that
  the table hasn't played lately, the pool writes one batch (`WordPool.writeTheme`, 30 s at most). The source then
  deals one of the theme's pairs (`theme` in the content), or the list's when none is left (`missedTheme`, which the
  start says). Check: `spy-themes.test.ts`.
- **The word pool keeps every cell stocked, in the background** (`words/pool.ts`): with the local LLMs
  (`CoreOptions.wordLlm`, built by `index.ts` only), every category × difficulty cell keeps `WORDGEN_POOL_TARGET` pairs
  nobody has been dealt; below half, a cell is refilled — the smallest first (wordgen's `nextRefill`) — one call at a
  time, a 2 s gap, 1/5/15/60 min of waiting after a failure, 6 h for a cell whose batch added nothing; kicked at boot
  and after each deal (`onDealt`). `stop()` (the shutdown) cancels the call in flight, writes nothing after it, and
  leaves a theme's waiting start pending for good. Its log names cells and counts — never a word, never a theme. Check:
  `word-pool.test.ts`.
- **Only `index.ts` builds the local LLMs** (`words/llm.ts`, from `WORDGEN_LLM_*`; `wordLlmFrom`: the OpenAI SDK, no
  retries of its own, thinking off) and hands them to `buildCore`. The banner's `words` line names both servers and the
  pool; a primary without a fallback is a warning; each server's `/models` is asked in the background
  (`checkWordModels`, 5 s probes), and a model it doesn't serve is a `WARNING: [words]` line. `/admin` shows the pairs
  by source, which server answers, and what the pool does. Check: `word-llm.test.ts`. Why: the tests never reach one.

### Role art (`art/`)

- **`AssetCatalog` (`art/catalog.ts`) reads `config.artDir` (`ART_DIR`) at boot, and nothing in it is fatal:**
  `<game>/roles/<id>/` and `<game>/extras/<id>/` for every id a game's `GameDef.art` names (its roles, reserved roles
  and extras), a folder id compared without regard to case, files under any name and one level of batch subfolders,
  what a file is from its bytes (`sniffImage`: PNG or JPEG, `.jfif` taken). `pool(game, asset)` is a role's pictures
  in code-point order of their paths (`byCodePoint`: the same on Windows and in the container); `file(game, asset)`
  its placeholder; `has()` either. Check: `assets.test.ts`, role art.
- **What can't be used is collected and reported, never seats:** `report()` — logged at boot by `index.ts`, printed by
  `pnpm art:check` (`cli/art-check.ts`, with `listing()` for `--list`) — says the roles with pictures, those on their
  placeholder, what is kept for later and what was left out ("did you mean wolfKing?", from the id or a
  Chinese/English name: `copy/typo.ts`), files and folders. No `ART_DIR` on disk: placeholders only, nothing reported.
- **The pictures are never baked into the image** (`.dockerignore`); compose mounts `./art`.

### Store (SQLite)

- **All SQL lives in `store/`:** SQLite (better-sqlite3, WAL), one file in `DATA_DIR`, chosen over Postgres on purpose
  (08 §1a), dev, staging and prod each their own; the rest of the bot calls repositories, and
  `store.transaction(fn)` groups writes. Why: a later database change stays in one folder.
- **Migrations are additive and append-only** (`store/migrations.ts`): one per `user_version`, 1, 2, 3… with no gaps,
  each in its own transaction with its version bump. **A shipped migration is never edited**; a change is a new one.
  Check: `store.test.ts`, migrate.
- **The schema, by version:** v1 is `users` and `audit`; v2 adds tables, seats, games, `game_events`, `game_players`,
  `ui_messages` and `users.active_table_id`; v3 `tables.public`; v4 `tables.art` and `games.art` — unused since the
  role-images redesign removed the art styles: nothing writes or reads them, they stay (additive); v5 `word_pairs`,
  `games.pair_id` (the pair a 誰是臥底 game was dealt) and `pair_ratings` (👍/👎 per player and game); v6
  `word_pairs.theme` — a custom theme's pairs, which every query of the general deck leaves out.
- **`game_events` is append-only** but for one documented exception: `games.rewrite()`, through a game's `scrub`
  (D10), inside the commit that resolves the secret. Check: `runtime.test.ts`, the erasure hook.
- **`migrate()` refuses instead of guessing:** a database newer than the build (a rollback onto newer data) and a
  database with tables but no version (a wrong `DATA_DIR`). So an image older than the database refuses to start, and a
  rollback across a migration needs the last nightly backup from before it; `openStore()` closes the file when it
  refuses, so the operator can move it at once. Never "fix" a prod database by resetting it. Check: `store.test.ts`.
- **better-sqlite3 is synchronous; don't wrap repositories in promises.** Why: it is what makes dispatch lock-free
  (03 §9).
- **Repositories take `now` as an argument** (no `Date.now()` inside), and tests use `openStore(':memory:')` or a temp
  file. Why: tests are deterministic.
- **`users.language_code` keeps the client's last known language.** Why: most messages go out **outside** an update
  (fan-out to every seat), and `langFor(user.lang, user.language_code, DEFAULT_LANG)` must still pick the right one.

### /health

200 only while long polling is alive (`telegram: polling` and a successful `getUpdates` within 90 s), else 503 with
`status: degraded`. The body names the build (`version`, `revision`) and its runtime (`node`, which CI's boot check
compares with `.nvmrc`; the boot banner says it too), `appEnv`, the bot, `db.schemaVersion`, the open tables and games,
the outbox (`queued`, `inFlight`, `calls`, `failed`, `dropped`), `maintenance` and `lastBackup`, and the metrics.
Without a token it is 503 with `telegram: disabled` — exactly what CI's token-less image boot asserts. On a dev host it
listens on `127.0.0.1` only. Check: `health.test.ts`.

## Gotchas

- **better-sqlite3 13 compiles its native addon at install** (node-gyp): Windows needs the Visual Studio Build Tools
  (C++) and Python; the image's `base` stage installs `python3 make g++`.
- **The runner image holds only `node_modules` (prod) and the `dist/` folders** (the bot's and each package's).
  Anything new the process reads from disk at runtime needs its own `COPY` in the [`Dockerfile`](Dockerfile), and a new
  workspace package its `package.json` in the `base` stage; CI boots the image to catch a miss.
- **`app/reply.ts` is types only.**
- The bot imports `@boardless/engine` **built**: after changing the engine, `pnpm build` before the bot's tests.

## Tests

No database to set up: the world opens SQLite in memory. One file: `pnpm --filter bot exec vitest run
test/<file>.test.ts`.

- **The world** ([`test/helpers/world.ts`](test/helpers/world.ts)): the whole core over an in-memory database, the
  memory transport and a `ManualScheduler`, with fixed seeds and codes and an outbox that delivers at once. `say`,
  `tap` (by button label), `pressData`, `settle`, `texts`, `pinned`: a test reads like a player's chat. A second world
  on the same store and transport is the bot after a restart.
- **The golden transcripts** ([`test/transcripts/`](test/transcripts/README.md), `transcripts.test.ts`): twelve scripts
  played through the whole core by [`test/helpers/transcript.ts`](test/helpers/transcript.ts) — ten players, `:tap`,
  `:as`, `:wait`, `:restart` — each printing every message, edit, pin and log line every player got, compared byte for
  byte with its `.out` file. A change to what any player sees changes one: rewrite them only on purpose
  (`UPDATE_GOLDEN=1 pnpm --filter bot exec vitest run test/transcripts.test.ts`) and review the diff like code. The
  runner keeps the seeds they had in `apps/console` (`console-1`, …), so the deals stay.
- **The offline bot** ([`test/helpers/offline-bot.ts`](test/helpers/offline-bot.ts)): `new Bot('TEST:TOKEN',
  {botInfo})` skips getMe, a transformer answers and records every API call, and `bot.handleUpdate()` drives the
  handlers. `bot.test.ts` wires it to the full core and the Telegram transport.
- **A hand-built command update needs its `bot_command` entity** (`textUpdate` adds it).
- **`bot.handleUpdate()` rethrows a handler error** as a `BotError`; long polling hands it to `bot.catch`. A test of
  that path calls `bot.errorHandler(err)` itself.
- **Inject `log`, `now` and the scheduler** instead of spying on stdout or the clock.

## Read more

Design: [`.tasks/analysis/20261002_party-game-telegram-bot/`](../../.tasks/analysis/20261002_party-game-telegram-bot/)
(03 is the architecture, 04 the tables and chat UX); the role pictures:
[20261012_role-images](../../.tasks/analysis/20261012_role-images/00_overview.md).
