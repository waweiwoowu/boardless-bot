# apps/bot/src/runtime — AGENTS.md

`GameRunner` is a facade over nine parts: each gets the shared context (`live.ts`'s `Runtime`) instead of `this`,
and reaches the others through it. The bot and the tests see only the facade; a new concern is a new part, not a new
branch in `runner.ts`.

## Map

Its files: the `runtime/` lines of [the bot's layer map](../../AGENTS.md#layer-map-after-n3).

## Rules

A rule's "Check:" is a file in `apps/bot/test/` and the test, or its `describe`, that holds it.

### The pipeline

- **`dispatch()` is synchronous from the step check to the commit** (03 §4, §9): the game's `decide`, the events
  appended and — at a phase change — the step bumped and a snapshot written, in one transaction; then `evolve`, then
  the effects. Nothing in it awaits. Timers and fake players re-enter through the same `dispatch` with the step they
  were set at. Check: `runtime.test.ts`, the step token and snapshots. Why: a late timer or fake move is then
  harmlessly stale.
- **A press never carries its action:** `press()` checks the presser's table code and step, then looks the `arg` up in
  the seat's **current** prompts. Check: `runtime.test.ts` (a stale press) and `bot.test.ts` (a forged one).
- **Typed input goes through the game's `parseText`,** which may return a `Rejection`: its words as a quiet reply (seat
  12 at a ten-seat table). An accepted move's reply goes **before** its effects (`dispatch`'s `beforeEffects`), and
  every reply to typed game input ends with the `/table` hint, which `/table` (`resend`) answers by lining the
  sections and the prompt up again. Check: `board.test.ts`, a typed vote answered before what it opens. Why: a typed
  last vote's "✅ 已投票" lands above the prompt it opens, not below it. A game on a card answers otherwise (below).
- **A rejection a game marks `secret` isn't logged at all.** Check: `avalon.test.ts`, a good Fail refused unlogged.
  Why: its seat would say who is good, and even a line without one would follow the presser's own `tapped` line;
  unlogged, a refused secret press looks like any stale tap.
- **In person a secret refusal's words aren't shown either** (`refusalText`): the alert, or a typed command's reply,
  is "這一下沒有作用：按 👁 看為什麼" for everyone, and the reason waits in `refusals` (in memory, by game and seat)
  for that seat's next 👁, once — gone with the phase or the seat's next accepted move. Online the alert or the reply
  carries the game's words. Check: `werewolf.test.ts`, a secret refusal worded alike.
- **A game's typed commands** (Werewolf's `/boom`, `/duel 5`) **come after the bot's own, never instead of one:** the
  router tries `runner.command()` for a user seated at a game whose `commands` name it; the game's `command` gives the
  action or a refusal, handled like typed input (`typedMove`: the same quiet reply and `/table` hint). Not the game's:
  the usual unknown-command answer, whose "did you mean" also knows the seated game's commands (`commandsOf`). Check:
  `werewolf.test.ts`, `/boom` as a typed move.
- **A prompt whose options are all `aside` waits on nobody** (`isOpen`; Werewolf's ⚡ 發動技能): `waiting()` leaves its
  seat out (no fake move), it gets no deadline note, and neither the halfway reminder nor 🔔 sends it again; its
  buttons work like any other's. Check: `werewolf.test.ts`, ⚡ 發動技能 the same for anyone.
- **The runner never changes a table's lobby state:** it sets `playing` at the start and `finished` at the end, and
  calls the table service's `onGameEnded` hook.

### A game on one card (`card.ts`, `talk.ts`; 20261225's U3)

A game whose UI has `card` (every one but the toy game) is played on one live message per chat, always the
last one, with the talk of an online table in one message above it. The board, the sections and the prompts of the next
section are then never sent: they are drawn for AI seats alone. `rt.card.on(live)` is the one question that tells the
two ways apart. Design: [20261225's 03](../../../../.tasks/analysis/20261225_chat-ux/03_the-card.md).

- **The game says what is asked; the runtime puts the card together** (`draw`): the game's title, table, advice and
  option rows, then whom it waits for and the clock (`foot`), then 👁, 📜 and ⋯, alike in every game. An option is bound to
  its prompt at this step, so a press goes through `press()` like any other; a button of a prompt that isn't there throws.
  Check: `card.test.ts`, a game on one card.
- **A question that newly opens for a seat sends the card again, with a buzz; everything else edits it, silently**
  (`effects`). New is a prompt key that is open now and wasn't before, or any after a phase change, unless the game marks
  it silent. **Online, whoever tapped or typed within `JUST_HERE_MS` (30 s, `users.last_seen_at`) gets it in place**
  (20261225's Q8): no buzz, and no new message to make the chat jump. Never in person, where the others hear whose phone
  buzzes. 🔔 and the halfway reminder always send it again. Check: the same file, sent again or edited.
- **While whom the game awaits is a secret, no phone rings alone in person** (`alike`: the game's `waitSecret`; 狼人殺's
  night, 阿瓦隆's assassination): such a phase begins with the card again and a buzz for everyone; 🔔 and the halfway reminder
  send everyone's again; a question that opens later in it, for one seat (the witch's, the call an Assassin who left passes
  on), only edits their card. Not a seat the whole table knows to be out (`GameCard.out`, `rings`): its card is edited.
  **Online**, where nobody hears a phone, the phase rings whom it asks, and everyone where the game announces its start with
  an `onCard` message (the assassination), in place for whoever was just here. Check: `avalon-card.test.ts` and
  `werewolf-card.test.ts`, what the phones on one table must not tell. Why: at one table, whose phone buzzes is heard.
- **What a game announces and its card says too** (`UiMessage.onCard`) **isn't sent to people,** only to AI seats as news.
  Check: `avalon.test.ts`, the evil channel.
- **Nobody else's move may shift a button:** while a seat has an open question, its card keeps its place, its number of
  lines, its rows and its longest line. So `foot`, which changes as others answer and as the clock counts down, is never the
  longest: it names who is missing only where that fits, and counts them otherwise; and where it could still get too long, the
  seat's own part (`mine`) has a line of its own, from what the question can come to and not from what it is now. 📜 is
  measured by its own lines. Check: the three `<game>-card.test.ts`, over random games. Why: the longest line sets the
  buttons' width, and a moved button is a wrong tap.
- **A card fits a phone's screen** (`fit`, by the engine's `phone.ts`): the blank lines go when that is all it takes, else the
  table's long lines are cut alike, never the title or the tail. 📜's record alone may be longer; past Telegram's limit it
  keeps its latest part. Check: `card.test.ts`, fits a phone's screen; `spy-card.test.ts`, twelve seats.
- **A game's `choices` stand two to a row** (`columns`) while the card still says everything, three while every line of its
  table is there, else four (誰是臥底's vote online: three from eleven seats, or over long descriptions). Counted from the game's
  own page, so 📜 leaves them where they are, always with a last line, since 狼人殺's clock stops once its night is answered,
  and never from what changes while the question is open. Check: `card.test.ts`, two choices to a row;
  `spy-card.test.ts`, the vote's buttons. Why: the wider a button, the easier the tap.
- **📜, ⋯ and the questions of 🏁, ⏭️ and 🚪 are pages of the card** (`turn`, `CardPage`), by game and chat, in memory: no
  question is a message of its own. 📜 changes the text and leaves the options; ⋯ and a question replace the options, 取消
  standing where 🏁 and 🚪 were, so a double tap never answers. A new question closes any page; ⏭️'s also goes with its
  phase. ⋯ has the host's 🚪 for a seat that left (`out<N>`) while the game can take it out. Check: `card.test.ts`, a card's pages.
- **What a game announces is sent before its card is drawn** (`render.ts`'s `effects`). Check: the same file, comes once,
  below what the game announces. Why: sent after it, the announcement pushes the card up, and the outbox sends it a second
  time, without its buzz.
- **Whatever a player types at such a table is deleted** (`typedAt`, before the router reads it; commands too), and words
  end their intro. A typed move that is accepted gets no reply: the card says it. A refused one gets the reason once, with
  what was typed, **unless the refusal is `secret`** (誰是臥底's word), as the talk's last line, or in person as a silent
  message; the seat's next accepted move takes it back. Check: the same file, what is typed at the table; `bot.test.ts`,
  誰是臥底 through Telegram.
- **The talk** (`TalkLog`) is one message per chat and game, sent before the card so that the first line moves nothing: a
  line per thing said, the speaker's own too, the newest last, a heading where the game's `chapter` changes, a second
  message when one is full (`TALK_MAX`). Lines are flattened (`oneLine`), so nobody can type one that looks like another
  player's; an icon (🐺, 👻, 😈) stands before one that not everyone reads. A `passing` line (the game's `talk`) goes when its
  phase ends (`pass`), with a heading left empty. **In memory only:** after a restart the old message stays and the next line
  starts a new one. Check: the same file, the talk above the card; `werewolf.test.ts` and `werewolf-card.test.ts`, what the
  wolves said.
- **At a restart, `/lang` or `/dev as`, `catchUp` edits the card in place,** or sends one where there is none: a stop
  between the old card and the new one, or a game begun under a build without cards, whose board and prompts it closes.
  Check: the same file, a card after a restart.

### What a seat sees

For a game without a card; one on a card keeps the role card, the announcements and the review of these. Since 20261225's
U5 only the toy game is played this way; what is said of 狼人殺 here is how an AI seat reads it.

- **Effects are computed from views only**, per seat, in this order: the board (silent, edited in place); the role card
  (edited in place when the game's `roleCard` of the view before and after differ, but not at the end); the prompts that
  closed (edited into their outcome by the game's `retired`, or **deleted** when it returns null); the game's
  **sections** (`GameUi.sections`: silent, edited in place, sent the first time one has something to show); the
  announcements (`announce(before, after)`); the review at the end (the omniscient view, asked for only once the game
  has an outcome); the prompts that opened. Check: `runtime.test.ts`, a pick edits the prompt and the boards quietly.
- **A phase change renews every prompt; within a phase a prompt is edited in place.** A prompt without options is a
  part done: no buttons, and nobody waits on it (`waiting()` skips it).
- **Sections are redrawn wherever the board is** (`refresh`; `resync` — a restart, `/lang`, `/dev as`; `resend`, which
  sends them again at the bottom) **and retired as they are when a game ends** (`retireKind`, an early end too), so a
  rematch starts its own instead of editing the last game's. A section whose `bump` changed between the seat's two
  views is sent again at the bottom (`fresh`, the old one deleted), the sections after it below it, then the prompts
  that open. Check: `board.test.ts`, the vote section edited in place.
- **A message the game marks `peek` gets the 👁 row** (`withPeek`; the role card has it anyway), a **prompt** too,
  under its options and after its deadline note. Why: Werewolf's night prompt and
  death step, whose meaning is the seat's role, are answered from 👁 without leaving the prompt.
- **A prompt can open mid-phase without moving the step** (Werewolf's witch, once the wolves have decided): in person
  she already has the night prompt, so it is edited (no buzz); online, where she had none, it is a new message in her
  chat only. Check: `werewolf.test.ts`, the witch's turn as a new message. Why: the game's `phase` keeps the whole
  night one phase, so nobody's buttons go stale.

### The start and the end

- **The start is a dispatch from `initial()`:** the effects compare each seat's view of the initial state with its
  first view. Why: a game can announce its opening (Avalon's eyes-closed script for the host).
- **A game with a role card opens with each chat's role card alone** (the intro), with ▶️ 看好了，繼續
  (`h:<code>:<start step>:ready`, answered by state, since fake leaders move the step meanwhile) and a line saying the
  board comes in 20 s (`INTRO_MS`; the `introMs` option, 0 in most tests). While a chat is held, `render` gives it only
  role-card edits and keeps its announcements; `release` (the press, the timer, 🔔 and the halfway reminder, `/table`,
  `resync` — `/lang`, `/dev as` — or a game that finishes) edits the card without ▶️, then sends the board (pinned,
  the last game's kept), the sections, the kept announcements and the prompts, from the state as it is then. `setup`
  gets `now + INTRO_MS`, so the first stage's deadline counts from the intro's end; an early end (`abort`) sends a held
  chat only the reason. A game on a card gets its talk and its card in place of the board, the sections and the prompts
  (`card.begin`). Check: `avalon.test.ts`, the intro.
- **A finished game shows its result alone, then the review, each on a press** (the outro): the last announcement with
  ▶️ 看復盤 (`h:<code>:<step>:outro`, answered by state) in a `section` slot keyed `outro`; the review is held and the
  table service skips the post-game card (`outroHeld`) until the press. `advanceOutro` from `result` edits the result
  without ▶️ and sends the review with ▶️ 繼續 (`outro2`, slot `review`); from `review` it takes that ▶️ off and calls
  `onOutroDone` → `tables.outroDone` (the card, unpinned). A press for a step already past does nothing; a rematch or a
  closing table calls `flushOutro` (the review, no buttons, no card). The `outro` option is off in most tests. Check:
  `avalon.test.ts`, the outro. Why **no timer**: one moved a table that was still talking the game over on to the
  post-game card.
- **👁 after the end answers from the game rebuilt from its log** (`peekFinished`, `lastFinished`), with the seat the
  player had then, until the table's next game starts; a game ended early still has an expired 👁.
- **The review's last message carries 📜 本局紀錄** (`h:…:rvrec`; Q28: the button instead of `/history`) when the game
  has a `history`: beside ▶️ 繼續 during the outro, alone after it, also without an outro. A press
  (`showReviewRecord`, answered by state) draws the slot as the record of the table's last game (omniscient: it is
  over), ⬅️ 回到復盤 (`rvback`) back (`drawReview`, `reviews` in memory); after a restart a press rebuilds the review
  from the log (`lastFinished`). `flushOutro` (a new game, closing) retires every review without its button
  (`retireReviews`). Typed, `/history` is any unknown command. Check: `avalon.test.ts`, 📜 on the review (Q28).
- **The last section carries 📜 本局紀錄 too** (`h:…:rec`) when the game has a `history`: a press (`showRecord`,
  answered by state) draws that slot as the record, ⬅️ (`h:…:sec`) back — per game and chat, in memory, redrawn with
  every dispatch like any section; the end draws it back without 📜. Check: `board.test.ts`, 📜 on the vote section.
- **The record** (`history()`, for 📜) **is the live game from the seat's view**; else the table's last game rebuilt
  from its snapshot and log — the omniscient view once it has an outcome (S2); one ended early (aborted) shows every
  role too, through the game's `reveal` (15 §5: nobody plays it on); else the public view — drawn with the seats as
  `game_players` recorded them (the table may have renumbered since). `role()` sends the role card again and deletes
  the old one. Check: `avalon.test.ts`, a game ended early (15 §5).

### Deadlines and recovery

- **`arm()` (after every dispatch and at boot) sets one timer per deadline, carrying the step,** and — for a deadline
  with `from` — a reminder halfway, only while halfway is still ahead (so re-arming never reminds twice). A timed
  prompt ends with "⏰ 限時 1 分 30 秒（12:03:30 截止）" (the clock in `TZ`, fixed for the phase, so an edit doesn't
  change it). Check: `runtime.test.ts`, deadlines.
- **A reminder, like the host's 🔔 (`remind`), sends the awaited seats' open prompts (or their card) again at the bottom**
  — new messages, so they buzz — with the old ones deleted. The host's board, or their card's ⋯, has 🔔 and ⏭️ while
  someone is awaited; ⏭️
  (`skip`) asks first (the game's `skipText`) and its answer carries the step, so a phase that moved on makes it stale;
  🔔 cools down 30 s per table. Check: `avalon.test.ts`, the host's 🔔 and ⏭️.
- **The countdown** (Q30): `arm()` also sets a tick at 10, 5, 4, 3, 2 and 1 seconds before each deadline
  (`COUNTDOWN_TICKS`, only those still ahead); a tick (`countdown`) records `{step, key, at, left}` and redraws every
  open prompt of that key, whose line then reads "⏳ 剩 5 秒（…截止）" while the record still matches the deadline — a
  re-arm after a move keeps it, a moved deadline drops it. Silent edits, every prompt with the line alike; on a card the
  clock at its end counts (`shown` gives both the time). Check: `avalon.test.ts`, counts down (Q30); `card.test.ts`, the
  last ten seconds.
- **While whom the game awaits is a secret** (its `waitSecret`: Werewolf's night, Avalon's assassination; Q21), **the host's 🔔 and ⏭️ stay the
  whole phase**: 🔔 answers "已提醒還沒確定的玩家" and logs no count (nor does the halfway reminder's line), and a ⏭️
  with nobody left answers like one that skipped (`skip` returns ok, nothing dispatched). **⏭️'s grace**
  (`skipAfter`): before it the table service answers when it can (`skipTooSoon`) — unless a 🔔 of the same step is at
  least 20 s old (`REMIND_GRACE_MS`); checked at the question and at the answer. Check: `werewolf.test.ts`, 🔔 and ⏭️
  alike all night.
- **At boot every game still `playing` is rebuilt, never guessed at** (`recover()`): from its snapshot plus the events
  after it, its deadlines re-armed, and every chat resynced (role card if missing, board or card edited with "🔄 已恢復",
  exactly the prompts the seat has now). A game whose module is missing or whose `rules_version` changed is ended
  (`rules_changed`, `game_unavailable`, `replay_failed`). Check: `runtime.test.ts`, recovery after a restart.
- **Each game recovers on its own** (`resume`): any throw from the rebuild to the resync and the re-arm ends that game
  as `replay_failed` (whatever got into memory is dropped first), ending it is guarded too, and the boot goes on.
  Check: the same `describe`, a game it cannot fold or draw.

### Content

- **A game's content is drawn in `start()`, before `setup`, synchronously** (`runtime/content.ts`): a game whose
  module names a `content` kind (誰是臥底's `wordPair`) gets it from the runner's source of that kind — given the table,
  its seated users, the parsed settings, the mode and an RNG derived from the game's seed (`content`) — as
  `SetupInput.content`, and the source's `record(gameId)` runs inside the start's transaction. A kind without a source
  throws before anything is written (`buildCore` wires every kind). Check: `word-pairs.test.ts`, a game's content
  through the core. Why the seed: the golden transcripts' runs deal the same pair.
- **A kind may have a preparation** (`ContentPrepare`), which the table service asks through `runner.prepare` before a
  start: a promise to wait on **outside any handler**; then the start goes on and the source draws as usual,
  synchronously. Check: `spy-themes.test.ts`, ▶️ waits for one batch outside the handler.
- **The word-pair source and its preparation** are `words/`'s: [`src/words/AGENTS.md`](../words/AGENTS.md).

### AI seats

- **An AI seat is an audience whose screens go to the AI service, never the outbox** (`ai.ts`, `AiView`; 0.2.0's N6b):
  `tableContext` lists it in `ai`, not `audience`, and `request` builds what it reads with `@boardless/ai-protocol`'s
  `actRequest` — exactly what a person in that seat would read, from its view and prompts through the game's own UI,
  in the table's language (the host's: a request's `game.lang` is one per game). Asking the service, waiting and falling back are `src/ai/`'s
  ([its guide](../ai/AGENTS.md)). Check: `ai.test.ts`, an AI seat in the runtime.
- **What a dispatch announces to an AI seat is news** (`effects`, from the same views as a person's announcements →
  the `onAiNews` option), never at the end: there `ended` (a finish or an early end, before the table service's
  `onGameEnded`) gives `onAiEnded` the outcome and the record with every role, or neither for a game ended early.
  Check: `ai.test.ts`, tells the seat what the game announced.
- **Its moves are a person's** (`aiMove` → `move`): a press looked up in the seat's **current** prompt of that key,
  typed text through the game's `parseText`, a command through its `command`, dispatched at the step it was asked at —
  a step gone by is `stale`; a refusal carries the words the seat is told (the game's, as online) and `secret` as the
  game marks it, so `src/ai/` logs nothing of it. Check: `ai.test.ts`, applies its moves as a person's.
- **Its own moves aren't logged while whom the game awaits is a secret** (`dispatch`'s `hushed`: Werewolf's night), nor
  a refusal there; a person's are, as ever. Check: `ai.test.ts`, names no AI seat between nightfall and dawn. Why: AI
  seats move on the bot's clock, so with decoys on a wolf still picks and confirms apart, where the others do both at
  once, and the witch moves last.
- **Its think time is drawn from the game's seed, the seat, the step and the attempt** (`think`), never its role: a
  witch's AI isn't slower than a villager's, and a scripted run replays. Check: `ai.test.ts`, thinks for a time drawn
  from the game's seed.
- **A game's id on the wire is its row's and its start's** (`gameKey`: `37-<started_at in base 36>`), so a dev
  database reset that reuses an id never hands the service another game's memory; a stored profile
  (`spy.steady@1`) is named without its version (`profileId`).

### The role picture (🖼)

- **The role card gets 🖼 beside 👁 when the seat's role has a picture** (`hasRoleImage`: every role has its
  placeholder): a press (`pk:…:img`, `roleImage`) shows it in a section slot keyed `role-image` — blurred, protected,
  silent, above a game's card (the alert says where) — and `outbox.remove`s it after `ROLE_IMAGE_MS` (15 s), at the end (`dropImage`) or at a resync. Check:
  `avalon.test.ts`, 🖼 the role picture.
- **After a finished game a press is answered like 👁's `peekFinished`** (`roleImageFinished`): the game rebuilt from
  its log (`lastFinished`), the same draw, the picture sent into the same slot but **kept** (no timer, "🖼 你的角色
  （點一下顯示）"), and removed by `flushOutro` when the table's next game starts or the table closes; a game ended early
  has an expired 🖼, like its 👁.
- **Which picture** (`roleImageFile`, `art/pictures.ts`'s `pickPicture`): its role's pool shuffled from the game's seed
  (`art:<game>/<asset>`), the seats dealt that role taking the pictures in turn in seat order — different ones while the
  pool lasts (Q43), the same at every press and after a restart, nothing stored. The deal is `dealtOf`: the first role
  each seat's view named, folded from the start of the log once per game (`dealtArt`, dropped with the game); a seat
  whose role has changed since draws on its own (`art:<seat>:<asset>`), so nobody else's moves. An empty pool, or a
  picture gone from disk, gives the placeholder. Check: `pictures.test.ts`, and `avalon.test.ts`, 🖼 from `ART_DIR`.
- **The pick is never logged.** Why: a path holds its role.
- **`TelegramTransport` sends a `photo` with `sendPhoto`, uploading the file once** — named by its content
  (`uploadName`: `merlin.jpg` for a `.jfif`) — and reusing Telegram's `file_id` (in memory); a file gone from disk
  fails with a neutral message, never its path. Check: `assets.test.ts`, a picture through Telegram.

## Gotchas

- **What a chat shows outside the store is lost at a restart:** the intro (recovery lines every chat up, and `resync`
  edits the role card in place, which removes a ▶️ the restart left); a pending outro's review (the post-game card's 📜
  has the record); the reviews and 📜's state; the refusals waiting for 👁; Telegram's `file_id`s; a card's open page (the
  game is back on it) and the talk (the old message stays, with what the wolves said that night, and the next line starts a new one). A review the restart
  forgot keeps a 📜 that has expired: its slot isn't live.
- **The bot's own:** [`apps/bot/AGENTS.md`](../../AGENTS.md#gotchas).

## Tests

`runtime.test.ts` plays the toy game end to end — the step and snapshots, deadlines, recovery, the intro, fake players,
the erasure hook — `avalon.test.ts`, `werewolf.test.ts` and `spy.test.ts` play each game through the whole core,
`card.test.ts` the card and the talk (when each is sent or edited, the pages, a restart, `fit`), `spy-card.test.ts`,
`avalon-card.test.ts` and `werewolf-card.test.ts` a game in random games on the card (nothing moves under a finger, one screen; the harness is
`helpers/card-games.ts`, a game's own part a `CardGame`), `board.test.ts` a game without one (阿瓦隆 with its card taken off,
until U6), and `ai.test.ts` an AI seat (what it reads, its moves, its news);
how to run them, the world and the golden transcripts: [the bot's Tests](../../AGENTS.md#tests).

## Read more

The rest of the bot: [`apps/bot/AGENTS.md`](../../AGENTS.md). The contract it runs, which loads with this guide:
[`packages/engine/AGENTS.md`](../../../../packages/engine/AGENTS.md).
