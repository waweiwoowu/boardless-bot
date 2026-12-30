# apps/bot — AGENTS.md

The one running process. The game contract it runs is in
[`packages/engine/AGENTS.md`](../../packages/engine/AGENTS.md).

## Map

### Layer map (after N3)

```
index.ts   boot: env → config → banner → buildCore → /health → Telegram (getMe, menus, profile)
           → the outbox's transport → recovery of open games → the idle sweep → long polling
  │        (the top keeps the entrypoints and what everything imports: index.ts, health-check.ts — the Docker
  │         probe — config.ts, env.ts, log.ts)
  │
  ├─ app/           composition, the router and the gate
  │    core.ts        buildCore(config) → {store, games, outbox, runner, tables, dev?, ai?, app, metrics}: no grammY;
  │                   gamesFor: Avalon, Werewolf and 誰是臥底 in every profile, the toy game outside prod
  │    app.ts         BoardlessApp: the router — commands, typed input, buttons (the tests drive it too)
  │    access.ts      owner / deny-list / invite gate, whom the owner is asked about, /whitelist and its buttons —
  │                   grammY-free
  │    caller.ts      Caller (who sent an update) and Answer (a button's popup)    reply.ts  types only
  ├─ tables/        TableService (service.ts): the facade — codes, joins, leaving, the lobby card, start/end/rematch/
  │                 close, the idle sweep, the presses, /role and 📜 (the record)
  │    shared.ts      the shared context the parts get (TableParts): seated, settingsOf, the shuffle
  │    menus.ts       the host's pages (settings, steppers, typed settings, seats, ⋯) and what is sent as a message (🎲, 📖,
  │                   the rules, the public tables)      entry.ts  the way in: the start buttons, 🎲 開新桌's page (pure)
  │    change.ts      🎮 換遊戲: another game at the same table — the rules it gets, who gives way
  │    result.ts      a finished game on its card: the result, the next game on it, 📜 復盤
  │    host.ts        👢 kick, 👑 transfer and claim, 🔔, ⏭️'s grace     talk.ts   table talk     names.ts  /name, ✏️
  │    lobby.ts       the lobby card and the host's pages (pure)        copy.ts   the tables' and runtime's copy
  │    layout.ts      what fits a line and a row of buttons on a phone
  ├─ runtime/       GameRunner (runner.ts): the facade — start, dispatch, presses, typed moves, the host's controls
  │    live.ts        the shared context the parts get (Runtime): the options, the live games, slot/track/rc
  │    render.ts      a dispatch's effects on every chat (what is announced, then the card), resync
  │    card.ts        a game's one card per chat: when it is sent again or edited, its last lines, its pages
  │    talk.ts        an online game's table talk, in the one message above the card (in memory)
  │    start.ts       the card's first page: your role, ▶️ or 20 s      finished.ts   a game that is over, from its log
  │    deadlines.ts   timers, the halfway reminder, the countdown       recovery.ts   boot recovery, replay, scrubEnded
  │    role-image.ts  🖼: the dealt picture, its slot and timer          dev.ts        矛盾's row, 🔮's lines
  │    context.ts     a table's seats, names, audience and AI seats      scheduler.ts  real / manual clock
  │    content.ts     the content sources a deal may need (P6: wordPair)
  │    ai.ts          an AI seat (N6b): what it reads (a request of the contract), its news, its moves, its think time
  ├─ transport/     Outbox (the only way out), callback.ts (codec), transport.ts (interface), memory.ts
  ├─ telegram/      the ONLY folder that imports grammY (and index.ts)
  │    bot.ts         middleware (reach, log, caller + gate) → app; menus, profile, countApiCalls, installAutoRetry
  │    transport.ts   TelegramTransport: UiMessage → sendMessage / editMessageText, errors → outbox kinds
  │    message-limit.ts                   widen.ts   a message with buttons as wide as a phone lets it be
  ├─ copy/          grammY-free copy, imported across the bot; it imports no service, store or runtime
  │    i18n.ts        the bot-level copy, langFor(), menus                typo.ts   the edit distance ("did you mean")
  ├─ words/         誰是臥底's words
  │    pairs.ts       the word pairs (P6): the static list synced at boot, the wordPair source and its preparation
  │                   (a custom theme's batch), the 👍/👎's store side   ratings.ts  👍/👎 on the result and the lobby card
  │    pool.ts        the word pool (P6b): every cell refilled in the background from the local LLMs, a theme's batch
  │    llm.ts         the local LLMs from WORDGEN_LLM_* (@boardless/llm's clients and FailoverLlm), the banner line,
  │                   the model check
  ├─ ai/            AI players (N6b): the AI service's side of the bot
  │    client.ts      HttpAiClient (AI_SERVICE_URL, built by index.ts only), TrackedAiClient (/health, /admin), AiError
  │    profiles.ts    the AI profiles offered here, cached       players.ts  AiPlayers: ask, wait, fall back, the switch
  │    lobby.ts       the host's 🤖 +1, −1 and 補到 N 人: a part of the table service, the limits, the seats' names
  ├─ art/           role art: catalog.ts (ART_DIR read at boot, the report), pictures.ts (who gets which picture)
  ├─ stats/         StatsService: /stats, /top (08 §4–§5); rebuild.ts recomputes game_players from the logs
  ├─ ops/           the operator's side
  │    admin.ts       the owner's /admin: the overview (the words too), end a table, maintenance mode, a backup now
  │    backup.ts      nightly SQLite backups into DATA_DIR/backups (from 04:00 in TZ), rotated after BACKUP_KEEP_DAYS
  │    heartbeat.ts   the external heartbeat (P7): HEARTBEAT_URL pinged while /health would answer 200
  │    health.ts      /health                                            metrics.ts, build-info.ts
  ├─ cli/           command-line entries: art-check.ts (pnpm art:check), stats-rebuild.ts; in the container
  │                 node apps/bot/dist/cli/<name>.js
  ├─ dev/           DevTools: fake players, /dev as, /dev role, /dev shield|spear, /dev god, the dv buttons (16) — built only
  │                 outside prod; prefs.ts: the owner's dev preferences (DATA_DIR/dev-prefs.json); lobby.ts: their
  │                 lobby half — fake players, /dev as, /dev role|shield|spear|god, 🧪's menu, what a deal gets
  └─ store/         SQLite, the ONLY folder with SQL, importing nothing of the bot outside it: migrations (v7), users,
                    audit, tables, seats, games (+ events, players), ui-messages, stats (the read-only statistics
                    queries), word-pairs (誰是臥底's pairs — the list's, the LLM's, the custom themes' — games' pairs, ratings)
```

A new file goes where the map says; a new kind of file is a new folder, not the top level. **The layering is a test**
(`test/architecture.test.ts`): grammY only in `telegram/` and `index.ts`; SQL only in `store/`, which imports nothing
of the bot outside it; `copy/` free of services, the store and the runtime. A failure names the file and the import.

## Rules

A rule's "Check:" is a file in `test/` and the test, or its `describe`, that holds it.

### Config and env loading

- **The bot reads no env file it wasn't given:** compose injects its env, and `loadEnvFile` (`env.ts`, called by
  entrypoints only, `index.ts` and `cli/`, before `loadConfig()`) loads the file `ENV_FILE` names, if any, never
  overriding a variable already set. Check: `env.test.ts`. Why: a bot started by hand would else take staging's token
  from under it. Why `override: false` is explicit: dotenv ≥ 18 would otherwise take its default from a
  `DOTENV_OVERRIDE` in the shell.
- **`config.ts` stays side-effect free:** it reads `process.env` and nothing else; never `import 'dotenv/config'` (or
  any file loading) in a module the tests import. Why: it would pour a real env file, with the live token, into every
  test run.
- **Fail loud, never guess:** every helper throws on a value it can't read (`APP_ENV=production`,
  `WHITELIST_ENABLED=ture`, `HEALTH_PORT=80x`, an unknown `TZ`, a non-numeric id, `TABLE_CODE_DIGITS=3`), `boolEnv`
  on a typo, and `DEV_FAKE_PLAYERS=true` with `APP_ENV=prod` is refused too. Check: `config.test.ts`. Why: a mistyped
  `WHITELIST_ENABLED` must not open an invite-only bot.
- **`APP_ENV` is `dev | staging | prod`**; every key, its default and its phase:
  [`docs/configuration.md`](../../docs/configuration.md).
- **`loadConfig({root, platform})` resolves a relative `DATA_DIR` against the root, never the cwd** (both options exist
  for tests); a dev `DATA_DIR=/data` on Windows is refused, since it means `C:\data`. Check: `config.test.ts`, paths
  and the Windows /data guard.
- **A key lands with the code that reads it:** nothing in `BotConfig` is a setting that does nothing yet. A key comes
  with its parsing, a test, `docs/configuration.md`, and both `*.example` files (staging, prod). Check:
  `pnpm env:check` compares each env file with its template by name.

### The runtime (`runtime/`)

Moved beside the code: [`src/runtime/AGENTS.md`](src/runtime/AGENTS.md) (Claude Code loads it with any file
there).

### The outbox (`transport/outbox.ts`)

- **Callers enqueue synchronously and return; delivery is asynchronous:** one FIFO per chat, calls paced globally
  (`OUTBOX_MAX_CALLS_PER_SEC`), up to 8 chats in flight. Check: `transport.test.ts`, Outbox.
- **A chat's slots are tracked in `ui_messages`, one live row each:** the lobby card, a game's card (its result too),
  its talk, and a role picture (a `section`). The kinds `board`, `role` and `prompt` are what a build before 0.3.0's
  cards sent: a chat that still has one gets it closed (`closeOlder`). `show` edits the live message (or sends a fresh
  one, optionally pinned, deleting or unpinning the old); `retire` leaves it in the chat's history, edited or as it is,
  without its buttons unless they are asked for (a result keeps its 📜); `remove` deletes it, or, given `orElse`, edits one
  too old to delete (48 hours) into that, unpinned; `sweep` ends a table's every live message in a chat.
  Outside the slots, `send` and `edit` handle one-off messages, and `delete` removes one known message (the bot's own pin notice, what a player typed during a game).
- **An edit still waiting is replaced by a newer one for the same slot,** and an edit that changes nothing is skipped: compared
  when it is asked for, and again when its turn comes, since the one before it may have shown the same by then. Check:
  `transport.test.ts`, skips an edit that changes nothing by the time it is due. Why: Telegram answers such an edit with an
  error, which `/health` counts.
- **The card stays the chat's last message, and only the outbox sees to it** (20261225's 03): whatever else is sent under
  it (`bury`), or a typed message Telegram wouldn't delete, the card is deleted and sent again below, silently. A caller
  never thinks of it. The old card goes **before** the new one comes: the calmer order in the phone check, and a stop in
  between leaves nothing but a card to send. One too old to delete (48 hours) loses its buttons. Check:
  `transport.test.ts`, the card and the talk.
- **The card's and the talk's edits wait behind everything else in the chat's queue** (`latest`), so only what they show in
  the end is sent; a question that was to buzz still does. With `pace`, an edit nobody there asked for starts at least
  `LIVE_EDIT_MS` (1 s) after the last one. Check: the same `describe`, paces the edits.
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
  `app.nonText`), whose one Bot API call of its own is a button's answer (`answerCallbackQuery`). Check:
  `bot.test.ts`, who reaches the bot and secrets stay out of the log.
  - **Reach:** a sender who isn't on the deny-list and isn't a bot, in a **private** chat; anything else is dropped
    without a reply (another bot can't play, and a reply to it only gets a 403). An update from **the bot itself** is
    Telegram's "pinned a message" notice after a pin: deleted through the outbox (`outbox.delete`), unlogged.
  - **One log line per message or press** ("no `tapped` line = the update never arrived"), masking a game button's
    choice, text typed at a playing table, any command there the bot doesn't read itself (a game's move: "(command at
    a playing table)", `isBotCommand`), and a host's typed setting ("(a typed setting)": a custom theme is words a
    group wrote about itself).
  - **The caller:** `users.seen()`, the language, the invite gate.
- **The gate asks the owner about each person once, ever** (`turnAway`, `app/access.ts`): a silent message with ✅ and ✖️
  (`wl:0:0:in_<id>` and `no_<id>`; in `/whitelist` the step is the list's page). `audit` is the only record of it:
  `whitelist_ask`, `whitelist_dismiss` and `whitelist_remove`, written before the message is queued, so these rows are
  never deleted. Somebody dismissed or taken out isn't asked about again. Without an owner to ask, a stranger gets their
  id. Check: `access.test.ts`, and `bot.test.ts`, the invite-only gate. Why no column in `users`: it would be a
  migration, and then the way back to an older version needs a backup. Why the id: a new bot's owner finds theirs so
  (step 4 of the README's "Run your own").
- **A typed message goes to `app.text` with its own id,** which a game and its result delete; nothing else a person
  sends is ever deleted. Check: `bot.test.ts`, 誰是臥底 through Telegram.
- **`/start` and `/help` are a few lines with buttons under them** (`tables/entry.ts`): 🎲 開新桌, 🌐 公開牌桌, 📖 怎麼玩
  (`st:0:0:new|join|help`), each doing what the command of that name does, typed. They stand under every answer that says
  there is no table, and 🎲 alone under what a leave, a removal or a closed table leaves behind. At a table `/start`
  brings it back, as `/table` does. Check: `entry.test.ts`.
- **Text nobody reads brings the table back** (`app.text`: not a move, not table talk): the lobby card, the game's or
  its result, at the bottom, never "use the buttons". Check: `entry.test.ts`, text nobody reads.
- **A command reads its argument without a space when it can't be part of its name** (`/name志明`), and a mistyped
  one gets "did you mean" (`meantCommand`: one edit, two for longer names, adjacent swaps count as one, ties go to the
  command it begins, never a command the caller can't use, never the exact name of one). Check: `tables.test.ts`,
  `/name志明` without a space.
- **`/name` takes letters, marks, digits, spaces and `- _ . · ・ '`, up to 16** (no `/`, `*`, emoji); alone it shows
  the name with ✏️ 改名字 (`nm:0:0:edit`), after which the next text (within 5 minutes, before any command) is the
  name, ahead of a typed setting, a move or table talk; a refused name keeps the wait. Check: `tables.test.ts`, /name.
- **Owner commands answer like an unknown command for anyone else** (`/whitelist`, `/dev`, `/admin`), and the owner's
  `/admin` buttons (`ad:0:0:<verb>`), the gate's (`wl:…`) and dev buttons (`dv:…`, 16) have expired for anyone else. Check:
  `bot.test.ts` and `admin.test.ts`. Why: they can't be discovered.
- **`/lang`** (in `app/app.ts`, buttons in the `l` namespace) **stores `users.lang`, which `langFor` reads before the
  client's `language_code`** for every message, fan-out included; the table service redraws only that user's view.
  The command menu can't follow it: menus are per Telegram language, and a per-chat menu would be a Bot API call from
  a handler. Check: `lang.test.ts`.
- **`TelegramTransport` sends plain text** (no parse mode): spoilers as entities, `protect_content`, silent sends, link
  previews off, buttons as raw inline keyboards (`style`, `copy_text`; never `disabled`, which Telegram Web can't show:
  Q20); an edit without buttons sends an empty keyboard, which removes them. A long text is split; a message with
  spoilers is kept whole. Check: `bot.test.ts`, TelegramTransport.
- **A message with buttons is widened as it leaves** (`widen.ts`): Telegram makes a message as wide as its longest line and
  shares that width out among a row's buttons, so that line gets blanks at its end (U+3000, then U+2800, which no app trims),
  up to 17 full-width characters. Only Telegram sees them: the store, the transcripts and the other tests have the text
  without. So a test through the offline bot matches a line's start, not its end. Check: `widen.test.ts`. Why: short lines
  made small buttons, on the phone and on the web.
- **Menus and the profile are set at boot, per token** (`registerCommandMenu`, `registerBotProfile`), and the owner's
  menu again on the owner's first contact (`registerOwnerMenu`; it fails with "chat not found" before that). The
  profile is **compared before it is set**. Check: `bot-setup.test.ts`. Why: the setters are rate-limited, and staging's
  bot starts again for every change tried.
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
- **`/admin ai off` switches AI players off, in memory** (Q70; a restart turns them on): no request goes to the AI
  service, a seat the game waits on falls back at once (logged per turn), and no host can seat one more; audited
  (`ai_on`, `ai_off`), and a button on the overview. The overview says whether the service answers, the AI seats
  against `AI_MAX_SEATS`, and **each AI profile's results by role** (Q71: `stats.aiResults`, the AI seats of finished
  games, a version apart from another); 🧠 marks 誰是臥底's word generator, 🤖 AI players. Check: `admin.test.ts`, AI
  players in /admin.

### Words (`words/`)

Beside the code: [`src/words/AGENTS.md`](src/words/AGENTS.md) (Claude Code loads it with any file there).

### AI players (`ai/`)

Beside the code: [`src/ai/AGENTS.md`](src/ai/AGENTS.md) (Claude Code loads it with any file there, and the contract's
guide with it).

### Role art (`art/`)

Beside the code: [`src/art/AGENTS.md`](src/art/AGENTS.md) (Claude Code loads it with any file there).

### Store (SQLite)

- **All SQL lives in `store/`:** SQLite (better-sqlite3, WAL), one file in `DATA_DIR`, chosen over Postgres on purpose
  (08 §1a), staging and prod each their own; the rest of the bot calls repositories, and
  `store.transaction(fn)` groups writes. Why: a later database change stays in one folder.
- **Migrations are additive and append-only** (`store/migrations.ts`): one per `user_version`, 1, 2, 3… with no gaps,
  each in its own transaction with its version bump. **A shipped migration is never edited**; a change is a new one.
  Check: `store.test.ts`, migrate.
- **The schema, by version:** v1 is `users` and `audit`; v2 adds tables, seats, games, `game_events`, `game_players`,
  `ui_messages` and `users.active_table_id`; v3 `tables.public`; v4 `tables.art` and `games.art` — unused since the
  role-images redesign removed the art styles: nothing writes or reads them, they stay (additive); v5 `word_pairs`,
  `games.pair_id` (the pair a 誰是臥底 game was dealt) and `pair_ratings` (👍/👎 per player and game); v6
  `word_pairs.theme` — a custom theme's pairs, which every query of the general deck leaves out; v7 (N6b) AI seats:
  `seats.ai_profile` and `game_players.ai_profile` (the profile and its version, `spy.steady@1`, for a seat of kind
  `ai`, whose name is in `fake_name` — since v7 the name of any seat without a user).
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
the outbox (`queued`, `inFlight`, `calls`, `failed`, `dropped`), `maintenance` and `lastBackup`, `ai` (N6b: the
switch, whether the AI service answers, its profiles, the AI seats against `AI_MAX_SEATS`; null without one — it never
turns the status 503), and the metrics.
Without a token it is 503 with `telegram: disabled` — exactly what CI's token-less image boot asserts. With
`APP_ENV=dev`, outside the container, it listens on `127.0.0.1` only. Check: `health.test.ts`.

## Gotchas

- **better-sqlite3 13 compiles its native addon at install** (node-gyp): Windows needs the Visual Studio Build Tools
  (C++) and Python; the image's `base` stage installs `python3 make g++`.
- **The runner image holds only `node_modules` (prod) and the `dist/` folders** (the bot's and each package's).
  Anything new the process reads from disk at runtime needs its own `COPY` in the [`Dockerfile`](Dockerfile), and a new
  workspace package its `package.json` in the `base` stage — of both Dockerfiles: the AI image's `base` and `builder`
  are this one's, line for line ([apps/ai's guide](../ai/AGENTS.md#gotchas)); CI starts both images to catch a miss.
- **`app/reply.ts` is types only.**

## Tests

No database to set up: the world opens SQLite in memory. One file: `pnpm --filter bot exec vitest run
test/<file>.test.ts`.

- **The world** ([`test/helpers/world.ts`](test/helpers/world.ts)): the whole core over an in-memory database, the
  memory transport and a `ManualScheduler`, with fixed seeds and codes and an outbox that delivers at once. `say`,
  `tap` (by button label), `setRule` (a rule in ⚙️, by its page and label), `pressData`, `settle`, `texts`, `pinned`, and
  `transport.screen(chatId)`, everything in a chat now, what its player typed included: a
  test reads like a player's chat. A second world
  on the same store and transport is the bot after a restart.
- **The golden transcripts** ([`test/transcripts/`](test/transcripts/README.md), `transcripts.test.ts`): fourteen
  scripts played through the whole core by [`test/helpers/transcript.ts`](test/helpers/transcript.ts) — ten players,
  `:tap`, `:as`, `:wait`, `:restart`, `:ai` (a stub AI service) — each printing every message, edit, pin and log line
  every player got, compared byte for byte with its `.out` file. A change to what any player sees changes one: how to rewrite them is the root's
  "Golden transcripts change only on purpose". The runner's seeds are `console-1`, `console-2`, … (the names from the
  removed console simulator): renaming them deals every script differently and changes every `.out` file.
- **No menu is taller than a phone's screen** (`menus.test.ts`, with the ruler of 20261225's measurements in
  [`test/helpers/phone.ts`](test/helpers/phone.ts)): every page behind a lobby card, found by pressing its buttons, at
  each game's largest table, in both languages and both modes, under every value of every rule; no label is cut, and no row
  has three buttons where two would fit. A new page is measured by itself; a new button that *does* something goes in the
  test's `ACTS`. The ruler itself is the engine's `phone.ts`, since the runtime cuts a card with it.
- **The offline bot** ([`test/helpers/offline-bot.ts`](test/helpers/offline-bot.ts)): `new Bot('TEST:TOKEN',
  {botInfo})` skips getMe, a transformer answers and records every API call, and `bot.handleUpdate()` drives the
  handlers. `bot.test.ts` wires it to the full core and the Telegram transport.
- **A hand-built command update needs its `bot_command` entity** (`textUpdate` adds it).
- **`bot.handleUpdate()` rethrows a handler error** as a `BotError`; long polling hands it to `bot.catch`. A test of
  that path calls `bot.errorHandler(err)` itself.
- **Inject `log`, `now` and the scheduler** instead of spying on stdout or the clock.
- **The AI service is a stub** ([`test/helpers/ai-stub.ts`](test/helpers/ai-stub.ts), `AiStub`), which the world
  takes (`ai`, its debounce 0): a profile per game, every request checked against the contract and kept (`of(seat)`),
  answers scripted per test (`firstOption` by default; `'hang'`; a failure; `down`), the transcripts' `steady`. No test
  reaches a service: only `index.ts` builds `HttpAiClient`.

## Read more

The rules every package keeps: the root's "Things easy to get wrong"
([`AGENTS.md`](../../AGENTS.md#things-easy-to-get-wrong)) — the outbox, `dispatch()`, no slow work in a handler, the
packages imported built.
