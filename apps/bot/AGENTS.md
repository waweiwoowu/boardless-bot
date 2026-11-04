# apps/bot — AGENTS.md

The one running process. Read the root [`AGENTS.md`](../../AGENTS.md) first; the game contract it runs is in
[`packages/engine/AGENTS.md`](../../packages/engine/AGENTS.md). Design:
[`.tasks/analysis/20261002_party-game-telegram-bot/`](../../.tasks/analysis/20261002_party-game-telegram-bot/)
(03 is the architecture, 04 the tables and chat UX).

## Layer map (after N3)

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

## Config and env loading

- **`env.ts` (`loadEnvFile`) is called by entrypoints only** (`index.ts`, `scripts/dev/db-reset.ts`), before
  `loadConfig()`. It finds the workspace root from its own location and loads `<root>/.env` (or `ENV_FILE`),
  never overriding a variable that is already set (`override: false` is explicit: dotenv ≥ 18 would otherwise take
  its default from a `DOTENV_OVERRIDE` in the shell).
- **`config.ts` stays side-effect free** — it reads `process.env` and nothing else. Never add `import 'dotenv/config'`
  (or any file loading) to a module the tests import: it would pour the developer's `.env`, with the live token,
  into every test run.
- **Fail loud, never guess:** every helper throws on a value it can't read (`APP_ENV=production`,
  `WHITELIST_ENABLED=ture`, `HEALTH_PORT=80x`, an unknown `TZ`, a non-numeric id, `TABLE_CODE_DIGITS=3`). Unlike the
  reference's, `boolEnv` refuses a typo: a mistyped `WHITELIST_ENABLED` must not open an invite-only bot.
  `DEV_FAKE_PLAYERS=true` with `APP_ENV=prod` is refused too.
- **`APP_ENV` is `dev | staging | prod`**; every key, its default and its phase: [`docs/configuration.md`](../../docs/configuration.md).
- `loadConfig({root, platform})` resolves a relative `DATA_DIR` against the root, never the cwd; both options exist
  for tests. A dev `DATA_DIR=/data` on Windows is refused (it means `C:\data`).
- **Keys land with the phase that reads them** (03 §12): nothing in `BotConfig` is a setting that does nothing yet.
  Add a key with its parsing, a test, `docs/configuration.md`, and both `*.example` files (`pnpm env:check`
  compares them by name).

## The runtime (`runtime/`)

`GameRunner` is a facade over six parts (N4): each gets the shared context (`live.ts`'s `Runtime`) instead of `this`,
and reaches the others through it. The bot and the tests see only the facade; a new concern is a new part, not a new
branch in `runner.ts`.

- **`dispatch()` is synchronous from the step check to the commit** (03 §4, §9): the game's `decide`, the events
  appended and — at a phase change — the step bumped and a snapshot written, all in one transaction; then `evolve`,
  then the effects. Nothing in it awaits. Timers and fake players re-enter through the same `dispatch` with the step
  they were set at, so a late one is harmlessly stale.
- **Effects are computed from views only**, per seat: the board (silent, edited in place), the role card (edited
  in place when the game's `roleCard` of the view before and after differ — Avalon's Lady result — but not at the
  end), the prompts that closed
  (edited into their outcome by the game's `retired`, or **deleted** when it returns null), the game's **sections**
  (`GameUi.sections`: silent, edited in place, sent the first time one has something to show), the announcements
  (`announce(before, after)`), the review at the end (the omniscient view, asked for only once the game has an
  outcome), then the prompts that opened. A phase change renews every prompt; within a phase a prompt is edited in
  place (a prompt without options is a part done: no buttons, and nobody waits on it — `waiting()` skips it).
- **Sections are redrawn wherever the board is** (`refresh`, `resync` — a restart, `/lang`, `/dev as` — and
  `resend`, which sends them again at the bottom) and **retired as they are when a game ends** (`retireKind`, also
  on an early end), so a rematch starts its own instead of editing the last game's. A section whose `bump` changed
  between the seat's two views is sent again at the bottom (`fresh`, the old one deleted) instead of edited, and the
  sections after it follow below it; the prompts that open come after them.
- **A press never carries its action:** `press()` checks the presser's table code and step, then looks the `arg` up
  in the seat's **current** prompts. Typed input goes through the game's `parseText`, which may also return a
  `Rejection`: the player gets its words as a quiet reply (seat 12 at a ten-seat table). An accepted move's reply is
  sent **before** its effects (`dispatch`'s `beforeEffects`), so a typed last vote gets "✅ 已投票" above the prompt it
  opens, not below it (P3's live checks). Every reply to typed game
  input ends with the `/table` hint: it lands between the sections and the prompt, and
  `/table` (`resend`) lines them up again.
- **A game's typed commands** (P5: Werewolf's `/boom`, `/duel 5`): the router tries `runner.command()` after the bot's
  own commands (never instead of one), for a user seated at a game whose `commands` name it; the game's `command` gives
  the action or a refusal, handled like typed input (`typedMove`: the same quiet reply and `/table` hint). Not the
  game's: the usual unknown-command answer, whose "did you mean" also knows the seated game's commands
  (`commandsOf`). A refusal the game marks `secret` is never logged.
- **Aside options** (P5's live check: Werewolf's ⚡ 發動技能): a prompt whose options are all `aside` waits on nobody
  (`isOpen`): `waiting()` leaves its seat out (no fake move), it gets no deadline note, and the halfway reminder and
  🔔 don't send it again. Its buttons work like any other's.
- **Content (P6, `runtime/content.ts`):** a game whose module names a `content` kind (誰是臥底's `wordPair`) gets it from
  the runner's source of that kind, asked in `start()` **before `setup`** and synchronously — the table, its seated
  users, the parsed settings, the mode and an RNG derived from the game's seed (`content`, so the golden transcripts'
  runs deal the same pair) — and passed on as `SetupInput.content`; the source's `record(gameId)` runs inside the
  start's transaction. A kind without a source throws before anything is written (`buildCore` wires every kind).
  **The word-pair source** (`words/pairs.ts`, `WordPairs`): wordgen's static list synced into `word_pairs` by
  `buildCore` (`wordSync`, logged at boot as `words: 234 static pairs`); the candidates of the table's category and
  difficulty, of its category, of its difficulty and of any, handed to wordgen's `pickWidening` — the first list with
  a pair neither the table's last `TABLE_WINDOW` (30) games nor a seated player's last `PLAYER_WINDOW` (50) had, then
  one the table hasn't played, then the narrowest's oldest (Q49: a setting's two pairs were dealt in turn); `games.pair_id`,
  `times_used`, `last_used_at` written by `record`. **Never logged:** which pair a game got.
- **What a deal needs before its start (P6b, `ContentPrepare`):** a kind may also have a preparation, which the table
  service asks through `runner.prepare` before a start — a promise to wait on **outside any handler**, then the start goes
  on and the source draws as usual, synchronously. 誰是臥底's (`WordPairs.prepare`): with a custom theme and none of its
  pairs left that the table hasn't played lately, the pool writes one batch (`WordPool.writeTheme`, 30 s at most);
  never rejects. The source then deals one of the theme's pairs (`theme` in the content), or the list's when none is
  left (`missedTheme`, which the start says).
- **The word pool (P6b, `words/pool.ts`):** with the local LLMs (`CoreOptions.wordLlm`, built by `index.ts` only), every
  category × difficulty cell keeps `WORDGEN_POOL_TARGET` pairs nobody has been dealt; below half, a cell is refilled —
  the smallest first (wordgen's `nextRefill`) — one call at a time, a 2 s gap, 1/5/15/60 min of waiting after a failure,
  6 h for a cell whose batch added nothing; kicked at boot and after each deal (`onDealt`). `stop()` (the shutdown)
  cancels the call in flight, writes nothing after it, and leaves a theme's waiting start pending for good. Its log names
  cells and counts — never a word, never a theme.
- **The start is a dispatch from `initial()`:** the effects compare each seat's view of the initial state with its
  first view, so a game can announce its opening (Avalon's eyes-closed script for the host).
- **The intro** (after P3's live checks): a game with a role card opens with **each chat's role card alone**, with
  ▶️ 看好了，繼續 (`h:<code>:<start step>:ready`) and a line saying the board comes in 20 s (`INTRO_MS`; the
  `introMs` option, 0 in most tests). While a chat is held, `render` gives it only role-card edits and keeps its
  announcements; `release` (the press, the timer, 🔔 and the halfway reminder, `/table`, `resync` — `/lang`,
  `/dev as` — or a game that finishes) edits the card without ▶️, then sends the board (pinned, the last game's kept),
  the sections, the kept announcements and the prompts, from the state as it is then. The press is answered by state
  (fake leaders move the step meanwhile). `setup` gets `now + INTRO_MS`, so the first stage's deadline counts from
  the intro's end. An early end (`abort`) sends a held chat only the reason. The intro lives in memory: recovery
  lines every chat up, and `resync` edits the role card in place, which removes a ▶️ left by the restart.
- **The record** (`history()`, for 📜 — `/history` until P7): the live game from the seat's view; else the table's last game
  rebuilt from its snapshot and log — the omniscient view once it has an outcome (S2); one ended early (aborted) shows
  every role too, through the game's `reveal` (15 §5: nobody plays it on), else the public view — drawn with the seats
  as `game_players` recorded them (the table may have renumbered since). `role()` sends
  the role card again and deletes the old one.
- **A rejection a game marks `secret` isn't logged at all**: its seat would say who is good, and even a line without
  one would follow the presser's own `tapped` line. Unlogged, a refused secret press looks like any stale tap. **In
  person its words aren't shown either** (`refusalText`, the review's F7): the alert — or a typed command's reply —
  is "這一下沒有作用：按 👁 看為什麼" for everyone, and the reason waits in `refusals` (in memory, by game and seat) for
  that seat's next 👁, once; gone with the phase or the seat's next accepted move. Online the game's words.
- **The outro** (the friends' game, 2026-10-04): when a game finishes, each chat gets the game's last announcement
  alone, with ▶️ 看復盤 (`h:<code>:<step>:outro`, answered by state) in a `section` slot keyed `outro`; the review is
  held and the table service skips the post-game card (`outroHeld`) until the press — **no timer** since the owner's
  check of 2026-10-11 (it moved a table that was still talking the game over on to the post-game card); the `outro`
  option is off in most tests. Two steps per chat, each on its own press: `advanceOutro` from `result`
  edits the result without ▶️ and sends the review with ▶️ 繼續 (`outro2`, slot `review`); from `review` it takes that
  ▶️ off and calls `onOutroDone` → `tables.outroDone` (the card, unpinned). A press for a step already past does
  nothing. A rematch or a closing table calls `flushOutro`: the review, no buttons, no card. In memory: a restart
  loses a pending review (the post-game card's 📜 has the record).
- **👁 after the end** (the owner's check, 2026-10-11: "看身分" expired the moment a game ended): the role card's 👁 on
  a finished game answers from the game rebuilt from its log (`peekFinished`, `lastFinished`), with the seat the
  player had then, until the table's next game starts; a game ended early still has an expired 👁.
- **📜 on the review** (Q28, the two-account live check: the button instead of `/history`): with a `history`, the
  review's last message (slot `review`) carries 📜 本局紀錄 (`h:…:rvrec`) — beside ▶️ 繼續 during the outro, alone
  after it, also without an outro. A press (`showReviewRecord`, answered by state) draws the slot as the record of the
  table's last game (omniscient: it is over), ⬅️ 回到復盤 (`rvback`) back (`drawReview`, `reviews` in memory). After a
  restart a press rebuilds the review from the log (`lastFinished`). `flushOutro` (a new game, closing) retires every
  review without its button (`retireReviews`); one the restart forgot keeps a button that has expired (the slot isn't
  live). `/history`, unlisted since (menu, `/help`, "did you mean"), is removed in P7: typed, it is any unknown command.
- **📜 on the last section:** when the game has a `history`, the runtime adds 📜 本局紀錄 (`h:…:rec`) to the last
  section; a press (`showRecord`, answered by state) draws that slot as the record, with ⬅️ (`h:…:sec`) to go back —
  per game and chat, in memory, redrawn with every dispatch like any section; the end draws it back without 📜.
- **Role art** ([20261012_role-images](../../.tasks/analysis/20261012_role-images/00_overview.md)): `AssetCatalog`
  (`art/catalog.ts`) reads `config.artDir` (`ART_DIR`) at boot — `<game>/roles/<id>/` and `<game>/extras/<id>/` for every
  id a game's `GameDef.art` names (its roles, reserved roles and extras), a folder id compared without regard to case,
  files under any name and one level of batch subfolders, what a file is from its bytes (`sniffImage`: PNG or JPEG,
  `.jfif` taken). `pool(game, asset)` is a role's pictures in code-point order of their paths (`byCodePoint`: the same
  on Windows and in the container); `file(game, asset)` its placeholder; `has()` either. Nothing is fatal: what can't
  be used is collected, and `report()` — logged at boot by `index.ts`, printed by `pnpm art:check` (`cli/art-check.ts`,
  with `listing()` for `--list`) — says the roles with pictures, those on their placeholder, what is kept for later
  and what was left out ("did you mean wolfKing?", from the id or a Chinese/English name: `copy/typo.ts`), files and
  folders, never seats. No `ART_DIR` on disk: placeholders only, nothing reported. Never baked into the image
  (`.dockerignore`); compose mounts `./art`.
- **The 🖼 role picture**: the role card gets 🖼 beside 👁 when the seat's role has a picture (`hasRoleImage`: every
  role has its placeholder); a press (`pk:…:img`, `roleImage`) shows it in a section slot keyed `role-image` — blurred,
  protected, silent — and `outbox.remove`s it after `ROLE_IMAGE_MS` (15 s), at the end (`dropImage`) or at a resync. **After a finished
  game** (the owner's live check of role pictures, 2026-10-13: it said 已過期 while 👁 answered) a press is answered
  like 👁's `peekFinished` — `roleImageFinished`: the game rebuilt from its log (`lastFinished`), the same draw, the
  picture sent into the same slot but **kept** (no timer, "🖼 你的角色（點一下顯示）"), and removed by `flushOutro` when
  the table's next game starts or the table closes; a game ended early has an expired 🖼, like its 👁.
  **Which picture** (`roleImageFile`, `art/pictures.ts`'s `pickPicture`): its role's pool shuffled from the game's
  seed (`art:<game>/<asset>`), the seats dealt that role taking the pictures in turn in seat order — different ones
  while the pool lasts (Q43), the same at every press and after a restart, nothing stored. The deal is `dealtOf`: the
  first role each seat's view named, folded from the start of the log once per game (`dealtArt`, dropped with the
  game); a seat whose role has changed since draws on its own (`art:<seat>:<asset>`), so nobody else's moves. An empty
  pool, or a picture gone from disk, gives the placeholder. **The pick is never logged** (a path holds its role).
  `TelegramTransport` sends a `photo` with `sendPhoto`, uploading the file once — named by its content
  (`uploadName`: `merlin.jpg` for a `.jfif`) — and reusing Telegram's `file_id` (in memory); a file gone from disk
  fails with a neutral message, never its path.
- **The 👁 row on any message:** a message the game marks `peek` gets the row (`withPeek`); the role card has it
  anyway. No secret goes in a message's text. A **prompt** marked `peek` gets it too (P4), under its options and
  after its deadline note: Werewolf's night prompt and death step, whose meaning is the seat's role, are answered
  from 👁 without leaving the prompt.
- **A prompt can open mid-phase** (Werewolf's witch, once the wolves have decided): in person she already has the
  night prompt, so it is edited (no buzz); online, where she had none, it is a new message in her chat only. Neither
  moves the step: the game's `phase` keeps the whole night one phase, so nobody's buttons go stale.
- **Deadlines (P3):** `arm()` (after every dispatch and at boot) sets one timer per deadline, carrying the step, and
  — for a deadline with `from` — a reminder halfway, only while halfway is still ahead (so re-arming never reminds
  twice). A timed prompt ends with "⏰ 限時 1 分 30 秒（12:03:30 截止）" (the clock in `TZ`; fixed for the phase, so an edit
  doesn't change it). A reminder, like the host's 🔔 (`remind`), sends the **awaited** seats' open prompts again at the
  bottom — new messages, so they buzz — with the old ones deleted. The host's board has 🔔 and ⏭️ while someone is
  awaited; ⏭️ (`skip`) asks first (the game's `skipText`) and its answer carries the step, so a phase that moved on
  makes it stale; 🔔 cools down 30 s per table. **The countdown** (Q30): `arm()` also sets a tick at 10, 5, 4, 3, 2 and 1
  seconds before each deadline (`COUNTDOWN_TICKS`, only those still ahead); a tick (`countdown`) records
  `{step, key, at, left}` and redraws every open prompt of that key, whose line then reads "⏳ 剩 5 秒（…截止）" — while
  the record still matches the deadline, so a re-arm after a move keeps it and a moved deadline drops it. Silent
  edits, every prompt with the line alike. **While whom the game awaits is a secret** (its `waitSecret`:
  Werewolf's night; Q21, the review's F2 and F5) the host's 🔔 and ⏭️ stay the whole phase, 🔔 answers "已提醒還沒確定的
  玩家" and logs no count (nor does the halfway reminder's line), and a ⏭️ with nobody left answers like one that
  skipped (`skip` returns ok, nothing dispatched). **⏭️'s grace** (`skipAfter`): before it the table service answers
  when it can (`skipTooSoon`) — unless a 🔔 of the same step is at least 20 s old (`REMIND_GRACE_MS`); checked at the
  question and at the answer.
- **Recovery** (`recover()`, at boot): every game still `playing` is rebuilt from its snapshot plus the events after
  it, its deadlines re-armed, and every chat resynced (role card if missing, board edited with "🔄 已恢復", exactly the
  prompts the seat has now). A game whose module is missing or whose `rules_version` changed is ended
  (`rules_changed`, `game_unavailable`, `replay_failed`), never guessed at. **Each game on its own** (`resume`, the
  review's F3): any throw from the rebuild to the resync and the re-arm ends that game as `replay_failed` (whatever got
  into memory is dropped first), ending it is guarded too, and the boot goes on.
- The runner never changes a table's lobby state: it sets `playing` at the start and `finished` at the end, and calls
  the table service's `onGameEnded` hook.

## The outbox (`transport/outbox.ts`)

- **The only way a message leaves the bot.** Callers enqueue synchronously and return; delivery is asynchronous: one
  FIFO per chat, calls paced globally (`OUTBOX_MAX_CALLS_PER_SEC`), up to 8 chats in flight.
- **Slots:** a chat's lobby card, board, role card, one prompt per key and one section per key are tracked in
  `ui_messages` (one live row per slot; the key in `prompt_key`). `show` edits the live message (or sends a fresh
  one, optionally pinned, deleting or unpinning the old); `retire` edits it into its outcome without buttons;
  `remove` deletes it; `sweep` retires a table's every live message in a chat, and `retireKind` only one kind,
  leaving the text. Outside the slots, `send` and `edit` handle one-off messages, and `delete` removes one known
  message (the bot's own pin notice).
- **Coalescing:** an edit still waiting in the queue is replaced by a newer one for the same slot; an edit that changes
  nothing is skipped.
- **Errors by kind:** 403 → the chat's queue is dropped and `onBlocked` marks the seat 📵 (the host is told); "message
  to edit not found" → a fresh message; "not modified" → fine; a network error → retried 4 times with backoff; anything
  else → one log line, dropped.

## Tables (`tables/`)

`TableService` is a facade over its parts (N4), as `GameRunner` is: each gets the shared context
(`shared.ts`'s `TableParts`). N6's 🤖 menu is a part of its own (`ai/lobby.ts`), not a branch in `lobbyAction`.

- **One active table per user:** `users.active_table_id` is set and cleared in the same transaction as the seat.
- **Table talk** (`relay`, 04 §8): at an **online** table, plain text the game didn't read (the router asks
  `runner.typed` first) goes to the other seats as "💬 3 號 小王：……", silent, in each reader's language; during a game
  the runner's `talk` routes it (the game's `talk`: Avalon's evil team only hears itself during the assassination,
  labelled by `GameUi.channel`). One message per player per second (a send per seat each), cut at 500 characters,
  never stored, never logged (the middleware masks it). In person the router answers with its usual pointer.
- **The step:** a lobby's step moves on every **seat** change (join, leave, kick, arrangement, fake players), so a
  stale "▶️ 開始遊戲（5 人）" can't start with six; menu navigation and settings don't move it. During a game only the
  runner moves it — a seat leaving mid-game is marked 🚪 and the step stays.
- **Lobby seats are 1…N without gaps** (`seats.remove` renumbers); during a game they are frozen; seats that left are
  removed when the game ends.
- **The host's menus** (⚙️ settings, 🔀 clockwise seats, 👥 players → kick / host transfer) are drawn on the host's own
  lobby card; the menu state is in memory (a restart shows the main card). **Changing the mode keeps what the host
  changed** (Q52, `carrySettings`): a setting still at the old mode's default takes the new mode's (the timers), any other
  stays — until 2026-10-19 every setting went back to the defaults, and the friends lost their house rules on the way to
  線上.
- **🏁 asks where it was pressed** (the owner's check, 2026-10-11: a question sent as a new message under a card at the
  top of the chat went unseen, and 🏁 was pressed five times): 🏁 結束牌桌 on the lobby or post-game card turns the
  host's own card into the question (`{kind: 'close'}`, ✅ `closeyes`, 取消 back to the card), and 🏁 結束本局 on the
  host's board turns the board into it (`runner.askEnd`, `ending` by game and chat, ✅ `endyes`, 取消 `endno`) —
  both answered by state; the typed `/close` and `/end` still ask in a message.
- **Confirmations** (leave mid-game, end the game, close the table) are answered by state, not step: a game's phase
  may move on while the player reads the question. So is 📜 本局紀錄 (`h:…:hist`) on the post-game card, for anyone at
  the table: a record doesn't go stale with the seats, and ▶️ on a new game's role card (`h:…:ready`). The exception is ⏭️'s question (`skipok`): it is about
  this phase, so it carries the step. **An answered question is deleted** (`settle`; the owner's second live check:
  "好的。" after every ⏭️ was spam) — what it did shows on the board, the card or a message of its own; a cancel is a
  popup, and a ⏭️ question its phase overtook goes too, with the expired popup.
- **A seat that leaves mid-game** is marked 🚪, and the runner (`seatLeft`) first dispatches the game's `leave` as the
  system (Q22: the log records it; Avalon passes a departed Assassin's call on), then redraws and re-arms: in a game with
  defaults (`skip`), whenever everyone it waits for has left, their defaults apply at once — the game goes on, and
  everyone is told so. A 📵 seat might come back, so it waits for the deadline or the host's ⏭️ instead. **The host's
  🚪** (`removable`, `removeSeat`): for each departed seat the game can `remove` now (Werewolf: a living one), a row
  "🚪 讓 3 號 小王 出局" on the host's board (`h:…:out3`, step-checked) asks first (`outok3`, answered by state); the
  leave notice tells the host. A seat that left gets no result: the outcome marks it `left`, `game_players.won` stays
  NULL, and the statistics skip it.
- **A host who went quiet** (no update for `HOST_CLAIM_AFTER_MS`, 10 minutes, from `users.last_seen_at`): everyone
  else's lobby card and board get 👑 接手房主 when drawn (`/table` draws it); a press is answered by state (the host
  still quiet now), moves the host (audited `host_claim`) and tells the table.
- **👍 / 👎 for 誰是臥底's pair** (07 §5.5, P6a): at a finished table whose last game finished with a pair
  (`games.pair_id`), the post-game card of **each player who played it** says the words ("🔤 上一局的詞：牛奶／豆漿——
  好玩嗎？") and carries 👍 好玩 · 👎 不好玩 (`wp:<code>:<gameId>:u|d`, answered by state: the game must still be the
  table's latest, and the presser in its `game_players`), ✓ on their rating; the same button again takes it back.
  `WordPairs.rate` keeps one rating per player and game (`pair_ratings`) and retires the pair once its 👎 lead by
  three (`[words] pair 37 retired by its ratings`), bringing it back if they change their minds.
- **Public tables:** private by default; the host's 📣 / 🙈 (`pub` / `priv`, audited, no step move) sets
  `tables.public`. `/join` without a code lists the joinable public ones (`tables.listed()`, then not full; at most
  eight) as `j:<code>:<table id>:` buttons — the id, because codes are reused — and a press re-checks it is still that
  table and still public. `/rules` alone, away from a table, is a picker (`r:0:0:<game>`) like `/new`'s.
- **A typed setting** (`SettingField.text`, P6b: 誰是臥底's 🎨 自訂主題): its button (`s<i>`) draws the question on the
  host's card (`{kind: 'text'}`, the game's `settingHint` under it, 🗑️ `x<i>` to clear) and the host's next message
  within 5 minutes is the value (`settingTyped`, before a move or table talk; trimmed, one line, at most `max`
  characters, else refused with why and the wait kept); a command or leaving the question forgets the wait; the
  middleware logs that message as `(a typed setting)`. **What a setting needs** (`SettingField.needs`): the table service
  offers `capabilities` (core: `llm` with the local LLMs); a field whose need is missing is left out (`shownFields`) and
  read as its default (`settingsOf`).
- **A start that waits** (P6b): when `runner.prepare` returns a promise (a custom theme's batch), ▶️ is answered at once,
  every card says `🎲 AI 正在照主題出題…` (`preparing`, in memory), a second ▶️ is told to wait, and when the promise
  settles the game starts (`afterPrepare` → `start(…, prepared)`) — **only if the table is as the host left it**: the same
  step (no seat change), the same settings, still theirs, still between games; else the card is drawn again. The start's
  lobby text adds `🎨 主題「…」這局沒出成題，改用一般題庫。` when the theme has no pair to deal (`missedTheme`).
- **A stepper** (`SettingField.stepper`, Q29: the timers): a row `➖ (d<i>) · the field (s<i>) · ➕ (u<i>)`. ➖ / ➕ move one
  value along the list and stop at its top and — ➖ — **above its first value** (0, 不限時), which **only the middle
  button sets** (the owner's check, 2026-10-09); pressed again it gives back the value from before (`untimed`, in
  memory, kept across games, forgotten with the mode or the table: Q32), else the mode's default. An unknown stored value stays put under
  ➖ / ➕. A submenu with a stepper gives every field its own row.
- **A settings group** (`SettingField.group`: Avalon's 自訂 roles) is one blue button on ⚙️ (`g<i>`, the group's
  first field) opening its own menu (`{kind: 'group'}`); a toggle there keeps the menu, ⬅️ goes back to ⚙️. Its
  buttons go two a row only while every label fits half a phone's row (`labelWidth` ≤ 20: a CJK character counts
  two), else one each (`fitted`) — Werewolf's house rules were cut short (the owner's second live check).
- **The lobby card shows what the game makes of its settings** (`GameUi.lobby`: Avalon's roles and team sizes at the
  current count), only the settings fields that apply (`SettingField.shown`), and every problem `validate` finds for
  this count **and mode**; a tap on a field that no longer applies (a stale menu) changes nothing.
- Kicks, host transfers, table creation and closing are audited.

## Dev tools (`dev/tools.ts`)

Fake players and `/dev as <seat>` for the owner. **Two independent guards keep them out of prod**: `buildCore`
builds `DevTools` only when `APP_ENV !== 'prod'` and `DEV_FAKE_PLAYERS` is on, and `loadConfig` refuses
`DEV_FAKE_PLAYERS=true` in prod. Without them, `/dev` answers like an unknown command. A fake seat moves after a short
delay through the same `dispatch`, using the game's `autoplay` (once per phase for a game without one).

**🎭 a pinned role, 矛盾 (🛡️ the shield, 🔱 the spear) and 🔮 透視** (2026-10-12, [16](../../.tasks/analysis/20261002_party-game-telegram-bot/16_dev-role-pick-and-shield.md)),
built with the same guards — `buildCore` makes the preferences (`DevPrefs`), the table service's `dev` and the runner's
`devOwner` and `devSight` only alongside `DevTools`:
- **The owner's preferences** (`dev/prefs.ts`): a role pinned per game, the 矛盾 狼人殺 games start with (`stance`:
  `shield`, `spear` or null) and 🔮 (`sight`), kept until changed — in `DATA_DIR/dev-prefs.json` when `index.ts` gives
  the file (`CoreOptions.devPrefsFile`; the first build's `shield: true` reads as the shield), in memory in the tests.
- **The lobby card** (`dev/lobby.ts`, `tables/lobby.ts`): the owner's own card — host or not — at a game with a pin
  (`composition` + `roleName`), a 矛盾 (`stance`) or roles to see (`seatRoles`) ends with **🧪 開發工具** and, when
  something is set, a line ("🧪 開發：你會拿到 女巫｜🛡️ 開局：盾｜🔮 透視"); 🧪 opens a menu on that card (`LobbyView`
  `dev`, `LobbyDev`): the roles at the table's count — the game's limits while it has fewer or more — ✓ on the pinned
  one, 🎲 隨機; `🔱 矛｜🛡️ 盾｜關` (a game with `stance`, ✓ on the next games'); `🔮 透視：開／關`; ⬅️.
- **The deal** (`start`): `devDeal` puts the owner's seat's pin and stance in the runner's `start(…, dev)` →
  `setup({…, dev})`, after an online table's seats are dealt; the runner logs which seats ("seat 1 shielded", "seat 1
  speared"), never the role.
- **The game** (`runner`): the owner's board carries **🔱 矛｜🛡️ 盾｜關** once their seat has a stance set in the game
  (`stanceRow`, `devOwner`); `stanceOf` / `setStance` read and dispatch the game's `stance` as the system. With 🔮 on
  (`devSight`) the owner's board ends with the fake players' roles while the game runs (`sightLines`: `seatRoles`, a line
  per role, 💀 out; never a person's seat or the owner's own). `/dev as` moves the stance with the owner (off where they
  were, as it was where they sit now).
- **The buttons** are the bot's own namespace `dv` (`dv:<code>:<step>:<arg>`: `menu`, `back`, `r_<role>`, `rx`; `sh`,
  `sp`, `sn` (矛盾 for the next games), `sg` (🔮) on the lobby card; `gs`, `gp`, `gn` (矛盾 now) on the board), passed by
  the app to `DevTools.press` only for the owner (anyone else's has expired) and answered by state.
- **The commands:** `/dev role [<role>|off]` (a role of this deal, by name in either language, id or a unique part of a
  name; alone, what is set and what can be); `/dev shield [on|off]` and `/dev spear [on|off]` (also `/dev 盾`, `/dev 矛`:
  in a lobby the preference, during a game the stance now; `on` sets that one, `off` turns 矛盾 off, alone it turns
  over); `/dev god [on|off]` (also `/dev 透視`: 🔮, for every game; a game in progress is redrawn at once).

## Telegram (`telegram/`)

- **Telegram's limits:** callback data ≤ 64 bytes, text ≤ 4096 characters (`message-limit.ts` splits longer output),
  popups ≤ 200 characters, ~30 messages a second overall (the outbox paces itself: `OUTBOX_MAX_CALLS_PER_SEC`).
- **Middleware order:** (1) reach — a sender who isn't on the deny-list and isn't a bot, in a **private** chat;
  everything else is dropped without a reply (another bot can't play, and a reply to it only gets a 403: P1's live
  run). An update from **the bot itself** is Telegram's "pinned a message" notice after a pin: deleted through the
  outbox (`outbox.delete`), unlogged — P1 and P2 logged it as "another bot"; (2) one log line per message or press ("no `tapped` line = the update never arrived"), with a game
  button's choice, text typed at a playing table, and any command there the bot doesn't read itself (a game's move:
  "(command at a playing table)", `isBotCommand`) masked — and a host's typed setting ("(a typed setting)", P6b: a custom
  theme is words a group wrote about itself); (3) the caller — `users.seen()`, the language, the invite
  gate. Then the app (`app.text`, `app.press`, `app.nonText`).
- **Never await slow work in a handler.** The app dispatches synchronously and the outbox sends afterwards; a button's
  answer (`answerCallbackQuery`) is the one call a handler makes itself.
- **Commands:** an argument may follow the command without a space when it can't be part of its name (`/name志明`);
  a mistyped one gets "did you mean" (`meantCommand`: one edit, two for longer names, adjacent swaps count as one,
  ties go to the command it begins, never a command the caller can't use, never the exact name of one).
- **`/name`** refuses anything but letters, marks, digits, spaces and `- _ . · ・ '` (no `/`, `*`, emoji) up to 16;
  alone it shows the name with ✏️ 改名字 (`nm:0:0:edit`), after which the next text (within 5 minutes, before any
  command) is the name — ahead of a move or table talk; a refused name keeps the wait.
- **Owner commands answer like an unknown command** for anyone else (`/whitelist`, `/dev`, `/admin`), and the
  owner's `/admin` buttons (`ad:0:0:<verb>`) and dev buttons (`dv:…`, 16) have expired for anyone else.
- **`/lang`** (in `app/app.ts`, buttons in the `l` namespace) stores `users.lang`; `langFor` reads it before the client's
  `language_code` for every message, fan-out included. The table service redraws only that user's view. The command
  menu can't follow it: menus are per Telegram language (a per-chat menu would be a Bot API call from a handler).
- **`TelegramTransport`:** plain text (no parse mode), spoilers as entities, `protect_content`, silent sends, link
  previews off, buttons as raw inline keyboards (`style`, `copy_text`; never `disabled`: Telegram Web can't show it,
  Q20); an edit without buttons sends an
  empty keyboard, which removes them. A long text is split; a message with spoilers is kept whole.
- **Menus and the profile are set at boot, per token** (`registerCommandMenu`, `registerBotProfile`), and the owner's
  menu again on the owner's first contact (`registerOwnerMenu`; it fails with "chat not found" before that). The
  profile is **compared before it is set**: the setters are rate-limited and `tsx watch` restarts the bot on every save.
- **`countApiCalls` before `installAutoRetry`:** a transformer installed later wraps the earlier ones, so the counter
  sits under auto-retry and sees every attempt (429s included). Auto-retry keeps the reference's config:
  `rethrowHttpErrors: true` (else a network outage leaves long polling deaf for up to an hour), and
  `sendChatAction` bypasses it.
- **Fatal Telegram errors end the process** with one `FATAL:` line and exit code 1: getMe failing (a revoked token,
  no network) and polling stopping (401, or 409 = another poller on the token). Docker's restart policy retries.

## Operations (P3)

- **Backups** (`ops/backup.ts`): the minute timer in `index.ts` (and the boot) calls `tick()`; a backup is due when none
  was taken since the current backup day began (04:00 in `TZ`), read from the file names (UTC times), so a restart
  neither skips a night nor takes two. `store.backup()` is better-sqlite3's online backup. Rotation deletes those
  older than `BACKUP_KEEP_DAYS`, never the newest. Built only when `buildCore` gets a `backupDir` (the process,
  not the tests).
- **The external heartbeat** (P7, `ops/heartbeat.ts`): with `HEARTBEAT_URL`, `index.ts` starts a `Heartbeat` once long
  polling starts; every `HEARTBEAT_INTERVAL_SECONDS` it GETs the URL **only while `isHealthy`** (`/health`'s 200), so a
  deaf bot falls silent and the outside monitor alerts. One ping at a time, 10 s each; the first failure and the
  recovery are logged, never every minute; the URL's host only, anywhere (the path lets anyone ping). `/health`'s
  `heartbeat`. **Telegram's errors by kind** (P7, 17 O9): `countApiCalls` names each failure `<method> <code>:
  <description>` (numbers as `#`) into `metrics.telegramErrorKinds` (30 kinds at most, then `other`) and logs a kind the
  first time it is seen since the boot.
- **Maintenance mode** (`/admin pause`): the table service refuses `/new` and starting a game, in memory (a restart
  ends it); joining and games in progress go on. `/admin end <code>` closes a table as `admin_closed`, audited.
- **The local LLMs (P6b, `words/llm.ts`):** `index.ts` builds them from `WORDGEN_LLM_*` (`wordLlmFrom`: the OpenAI SDK,
  no retries of its own, thinking off) and hands them to `buildCore` — nothing else does, so the tests never reach
  one. The banner's `words` line names both servers and the pool; a primary without a fallback is a
  warning; each server's `/models` is asked in the background (`checkWordModels`, 5 s probes) and a model it doesn't
  serve is a `WARNING: [words]` line. `/admin` shows the pairs by source, which server answers, and what the pool does.

## Store (SQLite)

- **SQLite** (better-sqlite3, WAL), one file in `DATA_DIR`, chosen over Postgres on purpose (08 §1a); dev, staging and
  prod have their own. **All SQL lives in `store/`**, so a later database change stays in one folder. The rest of the bot calls
  repositories; `store.transaction(fn)` groups writes.
- **Migrations are additive and append-only** (`store/migrations.ts`): one per `user_version`, 1, 2, 3… with no gaps,
  each in its own transaction with its version bump. **A shipped migration is never edited**; a change is a new one.
  v1 (P0) is `users` and `audit`; v2 (P1) adds tables, seats, games, `game_events`, `game_players`, `ui_messages` and `users.active_table_id`;
  v3 (after P2's live checks) `tables.public`; v4 (the two-account live check's Q31) `tables.art` and `games.art` —
  unused since the role-images redesign removed the art styles: nothing writes or reads them, they stay (additive);
  v5 (P6a) `word_pairs`, `games.pair_id` (the pair a 誰是臥底 game was dealt) and `pair_ratings` (👍/👎 per player and
  game); v6 (P6b) `word_pairs.theme` — a custom theme's pairs, which every query of the general deck leaves out.
- **`game_events` is append-only** but for one documented exception: `games.rewrite()`, through a game's `scrub`
  (D10), inside the commit that resolves the secret.
- `migrate()` **refuses** instead of guessing: a database newer than the build (a rollback onto newer data) and a
  database with tables but no version (a wrong `DATA_DIR`): an image older than the database refuses to start, so a
  rollback across a migration needs the last nightly backup from before it. `openStore()` closes the file when it refuses, so the
  operator can move it at once. Never "fix" a prod database by resetting it.
- better-sqlite3 is **synchronous**, which is what makes dispatch lock-free (03 §9). Don't wrap repositories in
  promises.
- Repositories take `now` as an argument (no `Date.now()` inside), so tests are deterministic. Tests use
  `openStore(':memory:')` or a temp file.
- `users.language_code` keeps the client's last known language: most messages go out **outside** an update (fan-out
  to every seat), and `langFor(user.lang, user.language_code, DEFAULT_LANG)` must still pick the right one.

## /health

200 only while long polling is alive (`telegram: polling` and a successful `getUpdates` within 90 s), else 503 with
`status: degraded`. The body names the build (`version`, `revision`) and its runtime (`node`, which CI's boot check
compares with `.nvmrc`; the boot banner says it too), `appEnv`, the bot, `db.schemaVersion`, the open
tables and games, the outbox (`queued`, `inFlight`, `calls`, `failed`, `dropped`), `maintenance` and `lastBackup`
(P3), and the metrics. Without a token it
is 503 with `telegram: disabled` — exactly what CI's token-less image boot asserts. On a dev host it listens on
`127.0.0.1` only.

## Tests

- **The world** ([`test/helpers/world.ts`](test/helpers/world.ts)): the whole core over an in-memory database, the
  memory transport and a `ManualScheduler`, with fixed seeds and codes and an outbox that delivers at once. `say`,
  `tap` (by button label), `pressData`, `settle`, `texts`, `pinned`: a test reads like a player's chat. A second world
  on the same store and transport is the bot after a restart.
- **The golden transcripts** ([`test/transcripts/`](test/transcripts/README.md), `transcripts.test.ts`): twelve scripts
  played through the whole core by [`test/helpers/transcript.ts`](test/helpers/transcript.ts) — ten players, `:tap`,
  `:as`, `:wait`, `:restart` — each printing every message, edit, pin and log line every player got, compared byte for
  byte with its `.out` file. A change to what any player sees changes one: rewrite them only on purpose
  (`UPDATE_GOLDEN=1 pnpm --filter bot exec vitest run test/transcripts.test.ts`) and review the diff like code. They
  ran in `apps/console` until 0.2.0 retired it; the runner keeps its seeds (`console-1`, …), so the deals stay.
- **The offline bot** ([`test/helpers/offline-bot.ts`](test/helpers/offline-bot.ts), ported from the reference):
  `new Bot('TEST:TOKEN', {botInfo})` skips getMe, a transformer answers and records every API call, and
  `bot.handleUpdate()` drives the handlers. `bot.test.ts` wires it to the full core and the Telegram transport.
- A hand-built command update needs its **`bot_command` entity** (`textUpdate` adds it).
- `bot.handleUpdate()` **rethrows** a handler error as a `BotError`; long polling hands it to `bot.catch`. A test of
  that path calls `bot.errorHandler(err)` itself.
- Inject `log`, `now` and the scheduler instead of spying on stdout or the clock.

## Gotchas

- **better-sqlite3 13 compiles its native addon at install** (node-gyp): Windows needs the Visual Studio Build Tools
  (C++) and Python; the image's `base` stage installs `python3 make g++`.
- **The runner image holds only `node_modules` (prod) and the `dist/` folders** (the bot's and each package's).
  Anything new the process reads from disk at runtime needs its own `COPY` in the [`Dockerfile`](Dockerfile), and a
  new workspace package its `package.json` in the `base` stage; CI boots the image to catch a miss.
- `app/reply.ts` is types only.
- The bot imports `@boardless/engine` **built**: after changing the engine, `pnpm build` before the bot's tests.
