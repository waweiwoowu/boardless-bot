# apps/bot/src/tables — AGENTS.md

`TableService` is a facade over its parts, as `GameRunner` is: each gets the shared context
(`shared.ts`'s `TableParts`). N6b's 🤖 is a part of its own (`ai/lobby.ts`), not a branch in `lobbyAction`: its
rules are in [`src/ai/AGENTS.md`](../ai/AGENTS.md#the-lobby-lobbyts).

## Map

Its files: the `tables/` lines of [the bot's layer map](../../AGENTS.md#layer-map-after-n3).

## Rules

A rule's "Check:" is a file in `apps/bot/test/` and the test, or its `describe`, that holds it.

### Seats and the step

- **One active table per user:** `users.active_table_id` is set and cleared in the same transaction as the seat.
  Check: `tables.test.ts`, keeps a player at one table.
- **A lobby's step moves on every seat change and on a change of game (🎮), and nothing else:** a join, a leave, a
  kick, an arrangement, fake players, an AI player — not menu navigation, not settings. During a game only the runner
  moves it; a seat leaving mid-game is marked 🚪 and the step stays. Check: `tables.test.ts`, the step only moves on
  seat changes; `change-game.test.ts`, makes a button from before the change expire. Why: a stale "▶️ 開始遊戲（5 人）"
  can't start with six, and a ⚙️ button carries its field's number in the game's own list.
- **Lobby seats are 1…N without gaps** (`seats.remove` renumbers); during a game they are frozen, and seats that left
  are removed when it ends. Check: `tables.test.ts`, closes the gap.
- **A seat that leaves mid-game is marked 🚪, and the game is told first:** the runner (`seatLeft`) dispatches the
  game's `leave` as the system (Q22: the log records it; Avalon passes a departed Assassin's call on), then redraws
  and re-arms. In a game with defaults (`skip`), whenever everyone it waits for has left, their defaults apply at once
  — the game goes on, and everyone is told so; a 📵 seat might come back, so it waits for the deadline or the host's
  ⏭️ instead. Check: `avalon.test.ts`, goes on without a seat that left.
- **The host's 🚪 takes a departed seat out where the game can** (`removable`, `removeSeat`; Werewolf: a living one): a
  row "🚪 讓 3 號 小王 出局" behind ⋯ on the host's card (`h:…:out3`) asks first, on the card itself (`outyes3`, answered by
  state); the leave notice tells the host. A seat that left gets no result: the outcome marks it `left`,
  `game_players.won` stays NULL, and the statistics skip it. Check: `werewolf.test.ts`, an empty chair until 🚪.
- **A host who went quiet can be replaced** (no update for `HOST_CLAIM_AFTER_MS`, 10 minutes, from
  `users.last_seen_at`): everyone else's lobby card, result and ⋯ get 👑 接手房主 when drawn (`/table` draws it); a press is
  answered by state (the host still quiet now), moves the host (audited `host_claim`) and tells the table. Check:
  `avalon.test.ts`, take over a host who has been quiet.
- **A leave, a removal and a closed table are said once in a chat** (`farewell`): the lobby card is deleted, and the notice
  comes at the bottom with 🎲 under it. Only a card too old to delete (48 hours) stays, saying the same, without its
  buttons and its pin. Check: `entry.test.ts`, left without a table; `tables.test.ts`, leaves a lobby card too old to
  delete. Why: the card used to be edited into the notice as well, and the chat showed it twice.
- **Kicks, host transfers, changes of game, table creation and closing are audited.** Check: `tables.test.ts`, host
  powers; `change-game.test.ts`, takes the host two taps.

### The host's card and menus

- **The lobby card is short** (20261225's 04 §2; `lobby.ts`): the game and the code, the mode and the count, the seats
  three to a line, what the settings come to, only the rules that differ from the default (the first four by name), and
  what keeps ▶️ from starting; after a game, how the last one ended, with its rating and 📜. The host has eight buttons
  at most (and 📜 after a game), a friend three. What is used once an evening (👥, 📣, 🔒, 📋, 🏁) is behind ⋯ 更多. Check:
  `tables.test.ts`, the lobby card; `menus.test.ts`.
- **Two buttons to a row** (the owner's check, 2026-12-25: "buttons are too small on both mobile and web"; Telegram sets a
  button's height, only its width is ours). Three only for a stepper, the owner's 矛盾, and the host's 🤖 at a table so full that
  one more row would be past the screen even without the card's blank lines. 🤖 補到 N stands above 🤖 +1 and 🤖 −1: it comes and
  goes, and a card grows upwards, so the two that are pressed again and again stay put. Check: `menus.test.ts`;
  `ai-lobby.test.ts`, 🤖 −1.
- **A page of the host's is drawn on the host's own lobby card, alone,** without the lobby above it (⚙️ settings and its
  groups, 🔀 clockwise seats, ⋯, 👥 players → kick / host transfer, 🎮, 🏁's question); their state is in memory, so a
  restart shows the card. Their buttons carry the lobby's step, and a seat change redraws an open page with the new one:
  an arrangement starts over, a chosen player goes back to the list (`seatsChanged`). A start that waits for its words
  closes the pages, so the card can say so (`dropMenus`).
- **What fits a phone is in `layout.ts`:** two buttons to a row while each label fits half of it (`labelWidth` ≤ 20: a CJK
  character counts two), else one (`fitted` for a list of like things, `packed` for a page of settings); a stepper's
  middle button gets a third (`fitsThird`). Check: `menus.test.ts`.
- **A ⚙️ button carries its field's index in the game's `fields`** (`s<i>`, `g<i>`, `d<i>`, `u<i>`, `x<i>`): so a
  game adds a setting at the end of `fields` (the engine's rule, in its Settings).
- **Changing the mode keeps what the host changed** (Q52, `carrySettings`): a setting still at the old mode's default
  takes the new mode's (the timers), any other stays. Check: `tables.test.ts`, a mode switch (Q52). Why: going back to
  the defaults cost the friends their house rules on the way to 線上.
- **The lobby card shows what the game makes of its settings** (`GameUi.lobby`: Avalon's roles at the current count; with
  `detail`, on ⚙️ and in `/rules`, its team sizes too), only the settings fields that apply (`SettingField.shown`), and
  every problem `validate` finds for this count **and mode**; a tap on a field that no longer applies (a stale menu)
  changes nothing. Check: `avalon.test.ts`, the setup on the lobby card.
- **A settings group** (`SettingField.group`: the roles, the timers, 📜 規則細節) **is one button on ⚙️**, ending in `›`
  (`g<i>`, the group's first field), opening a page of its own (`{kind: 'group'}`); it says the value of the group's
  `lead` field, if it has one (`⏱️ 時限：開 ›`). A toggle there keeps the page, ⬅️ goes back to ⚙️. ⚙️'s order is the
  game's `menu`, never the order of `fields`, whose numbers the buttons carry.
- **A stepper** (`SettingField.stepper`, Q29: the timers) **is a row `➖ (d<i>) · the field (s<i>) · ➕ (u<i>)`:** ➖ / ➕
  move one value along the list and stop at its top and — ➖ — **above its first value** (0, 不限時), which **only the
  middle button sets**; pressed again it gives back the value from before (`untimed`, in memory, kept across games,
  forgotten with the mode or the table: Q32), else the mode's default. An unknown stored value stays put under ➖ / ➕.
  The middle button says the value in short (`settingValue`'s `short`: `投票 1:30`); when one of the field's values is too
  long for a third of a row, ➖ and ➕ stand under the button, whatever its value now. Check: `avalon.test.ts`, steps each
  timer (Q29, Q32); `menus.test.ts`, a stepper.
- **A typed setting** (`SettingField.text`: 誰是臥底's 🎨 自訂主題) **is the host's next message:** its button (`s<i>`)
  draws the question on the host's card (`{kind: 'text'}`, the game's `settingHint` under it, 🗑️ `x<i>` to clear),
  and the host's next message within 5 minutes is the value (`settingTyped`: after `/name`'s ✏️ wait, before a move or
  table talk; trimmed, one line, at most `max` characters, else refused with why and the wait kept); a command or
  leaving the question forgets the wait; the middleware logs that message as `(a typed setting)`. Check:
  `spy-themes.test.ts`, typed by the host in ⚙️.
- **A setting the bot can't offer is left out and read as its default** (`SettingField.needs`): the table service
  offers `capabilities` (core: `llm` with the local LLMs); a field whose need is missing is left out (`shownFields`)
  and read as its default (`settingsOf`). Check: `spy-themes.test.ts`, without the LLMs there is no 🎨.
- **A start that waits starts only if the table is as the host left it:** when `runner.prepare` returns a promise (a
  custom theme's batch), ▶️ is answered at once, every card says `🎲 AI 正在照主題出題…` (`preparing`, in memory), a
  second ▶️ is told to wait, and when the promise settles the game starts (`afterPrepare` → `start(…, prepared)`) if
  the step (no seat change) and the settings are the same, the table still theirs and still between games; else the
  card is drawn again. The start's lobby text adds `🎨 主題「…」這局沒出成題，改用一般題庫。` when the theme has no pair
  to deal (`missedTheme`). Check: `spy-themes.test.ts`, a table that changed while the batch was written.

### Another game at the same table (🎮, `change.ts`)

- **The host changes the game between games, in two taps, and nobody else does anything** (20261225's Q3): 🎮 換遊戲 on
  their card (`mg`) lists the other games (`{kind: 'game'}`: only the question, not the lobby above it), and a game
  (`to_<id>`, step-checked) changes it. The table and its code, the seats and their order, the host, the mode, the
  lock and whether it is public stay; everyone's card is edited in place, silent. No 🎮 with one game registered; while
  a start waits for its words (`isPreparing`) it is told to wait. Check: `change-game.test.ts`, 🎮 換遊戲.
- **The rules are the host's own from the last time they finished that game** (`games.lastSettings`, `rulesFor`), at any
  table they host, and **a new table starts with them too**, online or in person as their last table was
  (`tables.lastMode`; 🎲's page can say otherwise); the first time, the game's defaults. Last played in the other mode,
  they come through `carrySettings`, as at a mode switch. **A typed setting comes back only at the table it was typed
  at.** Check: the same file, the rules after a change of game. Why the last: a custom theme is words a group wrote about itself, and another table may be other
  people.
- **People never leave with a change; a seat without a person may.** An AI seat is taken over by the new game's player
  of its name, keeping its number and its own name, and leaves when the game has none here
  ([the AI players' guide](../ai/AGENTS.md#the-lobby-lobbyts)); then, while the new game seats fewer, the last ones
  seated go first (`joined_at`: an online start shuffles the numbers). The card says who left and why (`notes`, in
  memory, until the step moves). With more people than it seats, the game still changes, the card says so and ▶️ refuses.
  Check: the same file, a new game that seats fewer; AI players after a change of game.
- **The last game is drawn as the game it was,** by its own `games.game_type`, never the table's: its name beside the
  result, its record and 👍/👎; the lobby card's ▶️ says 開始遊戲, not 再來一局. Check: the same file, the last game after a
  change of game.
- **What the host was in the middle of goes with the old game:** the open menus, the timers' values from before 不限時
  (the games share their timers' names) and a typed setting's wait. Check: the same file, leave behind.
- **`/new` by the host of an open table, between games, asks instead of refusing** (`ask`; an old picker's button too):
  another game here (`qg_<game>`), or this table closed and another opened (`qn`, `qn_<game>`). With a game named, only
  that one is offered. At a result the lobby card comes under it first, then the question; after a change from here the
  host's card comes again at the bottom (`to`'s `fresh`). In maintenance the table isn't closed, since no other could
  open. A guest, or a host mid-game, is told where they sit, as before. Check: the same file, /new by the host of an
  open table.

### The way in (`entry.ts`)

- **🎲 開新桌's page is one message** (`n:0:<1|2>:<game>`, the step being the mode): 線上 / 面對面, set as the host's last
  table was, marked in place by `n:0:<mode>:` alone, and the games. A pick opens the table and deletes the page; refused
  (maintenance), the page stays. A step of 0 is a button from before the page had modes. Check: `entry.test.ts`.
- **The host's phone buzzes once while friends join** (20261225's Q6): for the one who makes them enough to start
  (`toldEnough`, in memory; a start, a close or a change of game begins anew). Every other join shows on the card, and a
  leave is a notice without a sound. Check: `tables.test.ts`, buzzes the host once.

### A finished game (`result.ts`)

20261225's U6; the design is [03 §7](../../../../.tasks/analysis/20261225_chat-ux/03_the-card.md). Its checks are in
`result.test.ts`.

- **The game's card turns into its result, with the next game on it, and nothing moves on by itself** (`Results.open`,
  from the runner's `onGameEnded`): the game's own words (`GameUi.result`), then for the host ▶️ 再來一局 and 🎮 換遊戲,
  ⚙️ 設定 and ⋯ 更多; for the others 🚪 and a line that the host starts the next one; for everyone 📜 復盤 and, for those
  who played 誰是臥底, 👍 / 👎. A game ended early says why, with 📜 本局紀錄 and nothing to rate. It comes with a buzz, or
  online in place for whoever was just here (Q8). Check: a finished game on its card. Why no timer and no button in
  between: a table talks about a game for as long as it likes, and the result is what it talks about.
- **It is the chat's card until the table moves on:** a join, a leave or a change of game puts the lobby card under
  every result, pinned and silent; a page of the host's (⚙️, ⋯, 🎮, `/end`) under the host's alone; the next game's card
  under whatever is there. `refreshLobby` asks `keep` for every chat, so nobody else decides it. Check: from the result
  to the next game.
- **What is left in the chat is the result with 📜 復盤 alone** (`leave`: the outbox's `retire` with its buttons), above
  it the talk of an online game: that is all a finished game leaves. Its other buttons have expired. Check: all that a
  finished game leaves in a chat; the old buttons of a result that is history.
- **📜 names its game, not the table's step** (`rs:<code>:<game id>:<rs|rv|rc>`, the result, the review, the record), so
  it opens on any result of the evening, in place, for whoever played that game, wherever they sit now, after a restart
  too. A game this build can't rebuild answers why (`pastGone`). Check: 📜 of the evening's games.
- **Which chat is on a result is in memory** (`shown`), and after a restart read from the card's row in `ui_messages`: a
  card whose game is over is a result, or was about to be one (`recover`, which `index.ts` calls after the runner's).
  Check: a result after a restart.
- **What is typed at a result is deleted, as during a game** (`typedAt`): table talk goes on above it, under 賽後, in the
  same message (`hear`), and a command's short answer goes there too (`answer`). A chat already back on the lobby card
  gets talk as one message a line, as in any lobby. Check: what is typed at a result.
- **It fits a phone's screen** at the largest tables with the longest names. Check: a result fits a phone's screen.

### Questions

- **Every question is asked on a card, never in a message of its own** (but `/new`'s at the host's own table): 🏁 結束牌桌
  and `/end` between games turn the host's lobby card into it (`{kind: 'close'}`, ✅ `closeyes`, 取消 back to the card);
  during a game 🏁 and `/end` (✅ `endyes`), `/leave` and 🚪 (`leaveyes`), ⏭️ (`skipyes`) and the host's 🚪 for a seat that
  left (`outyes<N>`) are pages of the game's card (`runner.turnCard`); ⋯ is `cm`, and `cb` the way back from it and from
  any question. Check: `card.test.ts`, a card's pages; `result.test.ts`, /end asks under the host's result. Why: a
  question sent as a new message under a card at the top of the chat went unseen, and 🏁 was pressed five times.
- **A question is answered by state, not by step** — leaving mid-game, ending the game, closing the table, `/new` at the
  host's own table — and so are 📜 on the lobby card after a game (`h:…:hist`, the record as a message), for anyone at
  the table, and ▶️ on a new game's first page (`h:…:ready`). The exception is ⏭️'s (`skipyes`): it is about this phase,
  so it carries the step, and the page goes with the phase. Check: `tables.test.ts`, asks first during a game. Why: a
  game's phase may move on while the player reads the question, and a record doesn't go stale with the seats.
- **`/new`'s question is deleted once answered** (`settle`); a cancel is a popup.

### Talk, ratings and public tables

- **Table talk** (`relay`, 04 §8): at an **online** table, plain text the game didn't read (the router asks
  `runner.typed` first) goes to the other seats as "💬 3 號 小王：……", silent, in each reader's language; during a game the
  runner's `talk` routes it (the game's `talk`: Avalon's evil team only hears itself during the assassination, labelled
  by `GameUi.channel`). One message per player per second (a send per seat each), cut at 500 characters, masked in the
  log by the middleware. In person, and in an online lobby where nobody else is a person, it isn't talk: the router
  brings the table back. Check: `relay.test.ts`. **During a game** it is a line of the talk above the card, the
  speaker's own too (`runner.hear`), and what can't be said is answered there (`runner.answer`):
  [the runtime's guide](../runtime/AGENTS.md#a-game-on-one-card-cardts-talkts-20261225s-u3); at a result it goes on
  there.
- **AI seats hear table talk and talk back the same way** (N6b, Q85): during a game, what the route lets an AI seat
  hear goes to it as news (`onAiTalk`, saying whether a person spoke), and an AI seat's words come back through
  `aiSay` — online only, on the channel its request named and only while the game still routes it there, one a second
  per seat, cut alike, as "💬 2 號 🤖 阿狼：……". Neither is stored or logged. Check: `ai.test.ts`, news, table talk
  and an AI seat's words.
- **Every lobby card at an online table with AI seats says they read the table's chat** (`onlineTalk`), so nobody
  types there what they wouldn't say to the AI service. Check: `ai-lobby.test.ts`, seats AI players.
- **👍 / 👎 for 誰是臥底's pair go to those who played it** (07 §5.5): at a finished table whose last game finished with
  a pair (`games.pair_id`), the result of each of them, and the lobby card that comes under it, says the words
  and carries 👍 好題 · 👎 不好題 (`wp:<code>:<gameId>:u|d`, answered by state: the game must still be the table's
  latest, and the presser in its `game_players`), ✓ on their rating; the same button again takes it back.
  `WordPairs.rate` keeps one rating per player and game (`pair_ratings`) and retires the pair once its 👎 lead by three
  (`[words] pair 37 retired by its ratings`), bringing it back if they change their minds. Check: `spy.test.ts`, rate
  the pair.
- **A table is private until its host makes it public** (📣 / 🙈: `pub` / `priv`, audited, no step move;
  `tables.public`). `/join` without a code lists the joinable public ones (`tables.listed()`, then not full; at most
  eight) as `j:<code>:<table id>:` buttons — the id, because codes are reused — and a press re-checks it is still that
  table and still public. `/rules` alone, away from a table, is a button per game (`r:0:0:<game>`), as under 📖. Check:
  `tables.test.ts`, public tables.

## Gotchas

None of its own; the bot's: [`apps/bot/AGENTS.md`](../../AGENTS.md#gotchas).

## Tests

`tables.test.ts` (the lobby, joining, leaving, the host's powers, public tables), `entry.test.ts` (the way in: `/start`,
🎲, 📖, text nobody reads), `menus.test.ts` (every page fits a phone), `change-game.test.ts` (🎮, a new table's rules, and
`/new` at the host's own table), `result.test.ts` (a finished game on its card, and the way to the next),
`relay.test.ts` (table talk), `ai-lobby.test.ts` (the host's 🤖), and the games' tables through the core in
`avalon.test.ts`, `werewolf.test.ts`, `spy.test.ts` and `spy-themes.test.ts`; how to run them:
[the bot's Tests](../../AGENTS.md#tests).

## Read more

The rest of the bot: [`apps/bot/AGENTS.md`](../../AGENTS.md).
