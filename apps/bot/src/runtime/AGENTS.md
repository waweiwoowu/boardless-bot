# apps/bot/src/runtime — AGENTS.md

`GameRunner` is a facade over six parts (N4): each gets the shared context (`live.ts`'s `Runtime`) instead of `this`,
and reaches the others through it. The bot and the tests see only the facade; a new concern is a new part, not a new
branch in `runner.ts`.

## Map

Its files: the `runtime/` lines of [the bot's layer map](../../AGENTS.md#layer-map-after-n3).

## Rules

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
  live). `/history` is gone since P7: typed, it is any unknown command.
- **📜 on the last section:** when the game has a `history`, the runtime adds 📜 本局紀錄 (`h:…:rec`) to the last
  section; a press (`showRecord`, answered by state) draws that slot as the record, with ⬅️ (`h:…:sec`) to go back —
  per game and chat, in memory, redrawn with every dispatch like any section; the end draws it back without 📜.
- **Role art** ([20261012_role-images](../../../../.tasks/analysis/20261012_role-images/00_overview.md)): `AssetCatalog`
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

## Gotchas

None of its own; the bot's: [`apps/bot/AGENTS.md`](../../AGENTS.md#gotchas).

## Tests

The bot's: [`apps/bot/AGENTS.md`](../../AGENTS.md#tests).

## Read more

The rest of the bot: [`apps/bot/AGENTS.md`](../../AGENTS.md). The contract it runs:
[`packages/engine/AGENTS.md`](../../../../packages/engine/AGENTS.md).
