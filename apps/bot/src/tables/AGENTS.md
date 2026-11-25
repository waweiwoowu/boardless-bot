# apps/bot/src/tables — AGENTS.md

`TableService` is a facade over its parts (N4), as `GameRunner` is: each gets the shared context
(`shared.ts`'s `TableParts`). N6's 🤖 menu is a part of its own (`ai/lobby.ts`), not a branch in `lobbyAction`.

## Map

Its files: the `tables/` lines of [the bot's layer map](../../AGENTS.md#layer-map-after-n3).

## Rules

### Seats and the step

- **One active table per user:** `users.active_table_id` is set and cleared in the same transaction as the seat.
- **The step:** a lobby's step moves on every **seat** change (join, leave, kick, arrangement, fake players), so a
  stale "▶️ 開始遊戲（5 人）" can't start with six; menu navigation and settings don't move it. During a game only the
  runner moves it — a seat leaving mid-game is marked 🚪 and the step stays.
- **Lobby seats are 1…N without gaps** (`seats.remove` renumbers); during a game they are frozen; seats that left are
  removed when the game ends.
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
- Kicks, host transfers, table creation and closing are audited.

### The host's card and menus

- **The host's menus** (⚙️ settings, 🔀 clockwise seats, 👥 players → kick / host transfer) are drawn on the host's own
  lobby card; the menu state is in memory (a restart shows the main card). **Changing the mode keeps what the host
  changed** (Q52, `carrySettings`): a setting still at the old mode's default takes the new mode's (the timers), any other
  stays — until 2026-10-19 every setting went back to the defaults, and the friends lost their house rules on the way to
  線上.
- **The lobby card shows what the game makes of its settings** (`GameUi.lobby`: Avalon's roles and team sizes at the
  current count), only the settings fields that apply (`SettingField.shown`), and every problem `validate` finds for
  this count **and mode**; a tap on a field that no longer applies (a stale menu) changes nothing.
- **A settings group** (`SettingField.group`: Avalon's 自訂 roles) is one blue button on ⚙️ (`g<i>`, the group's
  first field) opening its own menu (`{kind: 'group'}`); a toggle there keeps the menu, ⬅️ goes back to ⚙️. Its
  buttons go two a row only while every label fits half a phone's row (`labelWidth` ≤ 20: a CJK character counts
  two), else one each (`fitted`) — Werewolf's house rules were cut short (the owner's second live check).
- **A stepper** (`SettingField.stepper`, Q29: the timers): a row `➖ (d<i>) · the field (s<i>) · ➕ (u<i>)`. ➖ / ➕ move one
  value along the list and stop at its top and — ➖ — **above its first value** (0, 不限時), which **only the middle
  button sets** (the owner's check, 2026-10-09); pressed again it gives back the value from before (`untimed`, in
  memory, kept across games, forgotten with the mode or the table: Q32), else the mode's default. An unknown stored value stays put under
  ➖ / ➕. A submenu with a stepper gives every field its own row.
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

### Questions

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

### Talk, ratings and public tables

- **Table talk** (`relay`, 04 §8): at an **online** table, plain text the game didn't read (the router asks
  `runner.typed` first) goes to the other seats as "💬 3 號 小王：……", silent, in each reader's language; during a game
  the runner's `talk` routes it (the game's `talk`: Avalon's evil team only hears itself during the assassination,
  labelled by `GameUi.channel`). One message per player per second (a send per seat each), cut at 500 characters,
  never stored, never logged (the middleware masks it). In person the router answers with its usual pointer.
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

## Gotchas

None of its own; the bot's: [`apps/bot/AGENTS.md`](../../AGENTS.md#gotchas).

## Tests

The bot's: [`apps/bot/AGENTS.md`](../../AGENTS.md#tests).

## Read more

The rest of the bot: [`apps/bot/AGENTS.md`](../../AGENTS.md).
