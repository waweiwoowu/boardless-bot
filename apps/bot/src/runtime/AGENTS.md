# apps/bot/src/runtime — AGENTS.md

`GameRunner` is a facade over ten parts: each gets the shared context (`live.ts`'s `Runtime`) instead of `this`,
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
- **Typed input goes through the game's `parseText`,** which gives an action or a `Rejection` (seat 12 at a ten-seat
  table), and is dispatched like a press but at the step as it is now (`typedMove`). What the player hears of it is the
  card's: "Whatever a player types", below. Check: `avalon.test.ts`, a typed last vote opens the quest.
- **A rejection a game marks `secret` isn't logged at all.** Check: `avalon.test.ts`, a good Fail refused unlogged.
  Why: its seat would say who is good, and even a line without one would follow the presser's own `tapped` line;
  unlogged, a refused secret press looks like any stale tap.
- **In person a secret refusal's words aren't shown either** (`refusalText`): the alert, or the answer to a typed move,
  is "這一下沒有作用：按 👁 看為什麼" for everyone, and the reason waits in `refusals` (in memory, by game and seat)
  for that seat's next 👁, once — gone with the phase or the seat's next accepted move. Online the alert or the answer
  carries the game's words. Check: `werewolf.test.ts`, a secret refusal worded alike.
- **A game's typed commands** (Werewolf's `/boom`, `/duel 5`) **come after the bot's own, never instead of one:** the
  router tries `runner.command()` for a user seated at a game whose `commands` name it; the game's `command` gives the
  action or a refusal, handled like typed input (`typedMove`). Not the game's: the usual unknown-command
  answer, whose "did you mean" also knows the seated game's commands (`commandsOf`). Check: `werewolf.test.ts`, `/boom`
  as a typed move.
- **A prompt whose options are all `aside` waits on nobody** (`isOpen`; Werewolf's ⚡ 發動技能): `waiting()` leaves its
  seat out (no fake move), no clock counts for it, and neither the halfway reminder nor 🔔 calls its seat; its buttons
  work like any other's. Check: `werewolf.test.ts`, ⚡ 發動技能 the same for anyone.
- **The runner never changes a table's lobby state:** it sets `playing` at the start and `finished` at the end, and
  calls the table service's `onGameEnded` hook.

### A game on one card (`card.ts`, `talk.ts`; 20261225's U3)

Every game is played on one live message per chat, always the last one, with the talk of an online table in one message
above it. A game's board, sections, prompts and role card are drawn for AI seats alone, whose requests are made of them
(`ai.ts`). Design: [20261225's 03](../../../../.tasks/analysis/20261225_chat-ux/03_the-card.md).

- **A chat is told what changed from its seat's two views only** (`render.ts`'s `effects`): what the game announces
  (`announce(before, after)`), then the card. The start is such a step too, from `initial()` to the deal. Check:
  `runtime.test.ts`, a pick edits the cards quietly; `avalon.test.ts`, the eyes-closed script for the host. Why: a view
  never holds what its seat may not know.
- **The game says what is asked; the runtime puts the card together** (`draw`): the game's title, table, advice and
  option rows, then whom it waits for and the clock (`foot`), then 👁, 📜 and ⋯, alike in every game. **Under the first line
  stands the reader's own seat** (「🪑 你是 7 號」, `cardOwnSeat`), on every page from the first one on: the others are named
  by number all game. A test that compares two seats' cards leaves it out (`withoutSeat`). An option is bound to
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
- **What a game announces and its card says too** (`UiMessage.onCard`) **isn't sent to people,** only to AI seats as
  news. Check: `avalon-card.test.ts`, the assassination.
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
  standing where 🏁 and 🚪 were, so a double tap never answers. A new question closes any page but the first (below); ⏭️'s
  also goes with its phase. ⋯ has the host's 🚪 for a seat that left (`out<N>`) while the game can take it out. Check:
  `card.test.ts`, a card's pages.
- **What a game announces is sent before its card is drawn** (`render.ts`'s `effects`). Check: the same file, comes once,
  below what the game announces. Why: sent after it, the announcement pushes the card up, and the outbox sends it a second
  time, without its buzz.
- **Whatever a player types during a game is deleted** (`typedAt`, before the router reads it; commands too), and words
  turn the first page into the game. A typed move that is accepted gets no reply: the card says it. A refused one gets
  the reason once, with what was typed, **unless the refusal is `secret`** (誰是臥底's word), as the talk's last line, or in
  person as a silent message; the seat's next accepted move takes it back (`answer`, `takeAnswerBack`). Check: the same
  file, what is typed at the table; `bot.test.ts`, 誰是臥底 through Telegram.
- **The talk** (`TalkLog`) is one message per chat and game, sent before the card so that the first line moves nothing:
  a line per thing said, the speaker's own too, the newest last, a second message when one is full (`TALK_MAX`). Over the
  first line, and wherever the game's `chapter` changes, stands a heading after a blank line ("— 第 1 天・⭐ 競選警長 —"); a
  second message says its own again. Lines are flattened (`oneLine`), so nobody can type one that looks like another
  player's; an icon (🐺, 👻, 😈) stands before one that not everyone reads. A `passing` line (the game's `talk`) goes when
  its phase ends (`pass`), with a heading left empty. It goes on after the game, under 賽後 (`hearAfter`), until the chat
  leaves the result (`forgetTalk`). A turn to speak that ends without a word (the game's `turnEnded`) gets a line, under the
  heading it was in (`silent`), but not one that a restart fell into, whose words are forgotten (`LiveGame.spoken`): check,
  `werewolf-card.test.ts`, a turn to speak that ends without a word. **In memory only:** after a restart
  the old message stays and the next line starts a new one. Check: the same file, the talk above the card; `werewolf.test.ts` and `werewolf-card.test.ts`, what the
  wolves said.
- **At a restart, `/lang` or `/dev as`, `catchUp` edits the card in place,** or sends one where there is none: a stop
  between the old card and the new one, or a game begun under a build without cards, whose board and prompts it closes
  (`closeOlder`). Check: the same file, a card after a restart.

### The start (`start.ts`; 20261225's U6)

- **A new game's card begins on its first page** (`CardPage` `start`): 「開始了！先看你的身分」, 👁 and 🖼 right there, what the deal
  is made of and which seats are AI players', the same words for every role, and ▶️ 準備好了 (`h:<code>:<start step>:ready`,
  answered by state, since a fast player may have moved the game on). ▶️ turns the same message into the game. A game
  without `peek` has no such page. Check: `avalon.test.ts`, a new game's first page; `runtime.test.ts`, no page at all
  without 👁.
- **Nobody is hurried past their role:** the page stays while others play. It ends with ▶️, with words typed, with 🔔,
  the halfway reminder or `/table`, with any page opened on it (its 取消 goes back to the game), at a restart, or after 20
  s (`INTRO_MS`; the `introMs` option, 0 in most tests). Then `startsNow` calls whoever the game asks something, with a
  buzz, everyone alike while whom it asks is a secret, and edits the others' cards silently. Check: the same `describe`,
  stays while a fast leader moves the game on.
- **The first deadline counts from the page's end:** `setup` gets `now + INTRO_MS`. Check: the same, the first deadline.
- **What the game announces at its opening is sent at once, above the page** (阿瓦隆's eyes-closed script for the host).

### The end (`finished.ts`)

- **The runner leaves the end to the table service:** it commits, deletes a role picture still shown, and calls `onGameEnded`; that
  turns every card into the result ([its guide](../tables/AGENTS.md#a-finished-game-resultts)), after an
  early end too (`abort`).
- **A game that is over is rebuilt from its log each time somebody asks** (`FinishedGames`): its `result`, its review
  (`summary`) and its record (`history`), with the seats as `game_players` recorded them, since the table may have
  renumbered. So any 📜 opens, after a restart too, while this build can fold the log: another `rulesVersion`, or a game
  it doesn't have, gives undefined, and the press says why. Check: `result.test.ts`, 📜 of the evening's games.
- **Which view it is drawn from:** the omniscient one of a finished game (S2); of one ended early, what its `reveal`
  shows (every role too, 15 §5: nobody plays it on), else the public view. Check: `avalon.test.ts`, a game ended early.
- **Each is one message:** past 4,000 characters a review keeps its start (who was what), a record its latest part.
  Check: `result.test.ts`, cut to one message.
- **👁 and 🖼 end with the game:** the result names every role, so a press from before has expired. Check:
  `avalon.test.ts`, 🖼 has expired once the game is over.

### Deadlines and recovery

- **`arm()` (after every dispatch and at boot) sets one timer per deadline, carrying the step,** and — for a deadline
  with `from` — a reminder halfway, only while halfway is still ahead (so re-arming never reminds twice). A timed
  card's last line says when its question closes (the clock in `TZ`, fixed for the phase, so an edit doesn't change it).
  Check: `runtime.test.ts`, deadlines.
- **A reminder, like the host's 🔔 (`remind`), sends the awaited seats' cards again at the bottom** (`sendAgain`): new
  messages, so they buzz, the old ones deleted. The host's ⋯ has 🔔 and ⏭️ while someone is awaited; ⏭️ (`skip`) asks
  first (the game's `skipText`) and its answer carries the step, so a phase that moved on makes it stale;
  🔔 cools down 30 s per table. Check: `avalon.test.ts`, the host's 🔔 and ⏭️.
- **The countdown** (Q30): `arm()` also sets a tick at 10, 5, 4, 3, 2 and 1 seconds before each deadline
  (`COUNTDOWN_TICKS`, only those still ahead); a tick (`countdown`) records `{step, key, at, left}` and redraws every
  card that shows this deadline, whose last line then counts the seconds (`shown`) while the record still matches the
  deadline — a re-arm after a move keeps it, a moved deadline drops it. Silent edits, every card with the clock alike.
  Check: `avalon.test.ts`, counts down (Q30); `card.test.ts`, the
  last ten seconds.
- **While whom the game awaits is a secret** (its `waitSecret`: Werewolf's night, Avalon's assassination; Q21), **the host's 🔔 and ⏭️ stay the
  whole phase**: 🔔 answers "已提醒還沒確定的玩家" and logs no count (nor does the halfway reminder's line), and a ⏭️
  with nobody left answers like one that skipped (`skip` returns ok, nothing dispatched). **⏭️'s grace**
  (`skipAfter`): before it the table service answers when it can (`skipTooSoon`) — unless a 🔔 of the same step is at
  least 20 s old (`REMIND_GRACE_MS`); checked at the question and at the answer. Check: `werewolf.test.ts`, 🔔 and ⏭️
  alike all night.
- **At boot every game still `playing` is rebuilt, never guessed at** (`recover()`): from its snapshot plus the events
  after it, its deadlines re-armed, and every chat resynced (its card edited with "🔄 已恢復", or sent where it is
  missing). A game whose module is missing or whose `rules_version` changed is ended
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

- **🖼 stands beside 👁 on the card's first page, and on ⋯ after it** (which `/role` opens), when the seat's role has a
  picture (`hasRoleImage`: every role has its placeholder): a press (`pk:…:img`, `roleImage`) shows it in a section slot
  keyed `role-image` — blurred, protected, silent, above the card (the alert says where) — and `outbox.remove`s it after
  `ROLE_IMAGE_MS` (15 s), at the end (`dropImage`) or at a resync. Check: `avalon.test.ts`, 🖼 the role picture.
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

- **What a chat shows outside the store is lost at a restart:** a card's open page, the first one too (the game is back
  on it, or the result), the refusals waiting for 👁, Telegram's `file_id`s, and the talk (the old message stays, with
  what the wolves said that night, and the next line starts a new one).
- **The bot's own:** [`apps/bot/AGENTS.md`](../../AGENTS.md#gotchas).

## Tests

`runtime.test.ts` plays the toy game end to end — the step and snapshots, deadlines, recovery, the first page, fake
players, the erasure hook — `avalon.test.ts`, `werewolf.test.ts` and `spy.test.ts` play each game through the whole
core, `card.test.ts` the card and the talk (when each is sent or edited, the pages, a restart, `fit`),
`spy-card.test.ts`, `avalon-card.test.ts` and `werewolf-card.test.ts` a game in random games on the card (nothing moves
under a finger, one screen; the harness is `helpers/card-games.ts`, a game's own part a `CardGame`), `result.test.ts`
what comes after a game, and `ai.test.ts` an AI seat (what it reads, its moves, its news); how to run them, the world
and the golden transcripts: [the bot's Tests](../../AGENTS.md#tests).

## Read more

The rest of the bot: [`apps/bot/AGENTS.md`](../../AGENTS.md). The contract it runs, which loads with this guide:
[`packages/engine/AGENTS.md`](../../../../packages/engine/AGENTS.md).
