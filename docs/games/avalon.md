# 阿瓦隆 (Avalon)

How Avalon plays on Boardless — for whoever hosts a table, and for the owner preparing a game night. Players get
the rules in their own chat with `/rules 阿瓦隆` (繁體中文, or English on an English phone); this page is the same
game seen from the outside. Design and rationale:
[05](../../.tasks/analysis/20261002_party-game-telegram-bot/05_game-avalon.md). **0.3.0's U4** (2026-12-25): the whole
game on one card ([20261225](../../.tasks/analysis/20261225_chat-ux/03_the-card.md)).

## The game in one paragraph

5–10 players, two teams: **正義方** (good, Arthur's loyal servants) and **邪惡方** (evil, Mordred's minions). Each
round a **leader** (隊長) picks a team for a quest, everyone votes on it, and an approved team secretly plays
**Success** or **Fail** cards — good can only play Success. One Fail fails the quest (quest 4 with 7+ players needs
two). Three failed quests and evil wins; five rejected teams in one round and evil wins; three successful quests and
the **Assassin** gets one guess at **Merlin** — right, evil wins; wrong, good wins.

## A game, step by step

1. **Open a table:** 🎲 開新桌 (or `/new`), 線上 or 面對面, 🏰 阿瓦隆; `/new 阿瓦隆` in one go; at a table that is open
   already, 🎮 換遊戲. The lobby card shows who sits where, the roles the table will play at its current size and only the
   rules you changed (不同於預設：…); the team size of each quest is on ⚙️:
   ```
   梅林、派西維爾、忠臣×2｜刺客、莫甘娜、奧伯倫
   任務人數 2・3・3・4*・4（* 要 2 張失敗）
   ```
2. **Seats matter.** The leader passes clockwise, so in person the host taps 🔀 座位 and taps everyone in clockwise
   order, or 🎲 隨機 for a random order (online, seats are shuffled at the start).
3. **Settings (⚙️, the host):** see below. ▶️ starts once 5–10 people are seated and the settings work.
4. **The deal.** Every chat gets a **role card** with **👁 看身分**: the role and what it knows show in a **popup**
   that closes on OK, so nothing stays on the screen for a neighbour to read (a tapped spoiler stayed open on a phone
   — the friends' first game). The card itself, the same for everyone, says every role in this game ("本局角色：…",
   so you know whether Mordred or Oberon is about); `/role` sends it again. It comes alone at first, so nobody misses it.
   Read it, then press **▶️ 看好了，繼續** (or wait 20 seconds): the game's own card follows (below). With deadlines on, the
   first leader's clock starts when the role cards are done.
5. **The leader picks a team:** tap the seats (✓ marks them) or type the numbers — `1 3 4`, `1,3,4`, `１３４`, or
   `134` at up to nine seats — then **✅ 確認隊伍（2/2）** (green once the team has the right number; before that a press
   says how many are missing). Everyone else reads **👑 3 小王 選 2 人中｜第 1 輪**.
6. **Everyone votes** (the leader too): ✅ 贊成 / ❌ 反對, or — in person only — type it: 贊成 / 反對, approve / reject,
   y / n (online, typed words are table talk). A vote can be changed until the last one is in (unless the table locked
   votes); yours has a ✓. The card has what a vote is judged on:
   ```
   🗳️ 投票：這隊出任務嗎？｜第 3 輪

   任務 ✅ ❌ ⏳ 3 3　否決 1/5
   上一隊 2、5：否決
   👍 2、5　👎 1、3、4

   👑 3 小王 提名：1 小明、3 小王

   等 2、4 號
   ```
   The quests to come stand there by their size. A tie rejects. A rejected team passes the lead clockwise, and the card
   warns on the round's fifth proposal (⚠️ 再否決一次，邪惡方就贏了！).

   **The leader may take the team back once** (a house rule the friends asked for): under the leader's vote there is
   **↩️ 撤回重選（限一次）**. Until the last vote is in, it sends the team back to the leader to pick again — the votes
   cast on it don't count and are never shown, the proposal keeps its number (no rejection), and everyone's card says
   what happened. The next team can't be taken back; the next leader has their own once.
7. **The quest:** every member gets **the same two buttons**, ✅ 成功 / ❌ 失敗. A good player who taps ❌ gets a popup, in
   person with the same words anyone gets for a tap that did nothing (the reason is in their 👁), and taps again. A card
   is final once tapped, and the member's card then says only "🃏 你已出牌", never which. Then everyone's says how it went,
   "上一隊 1、4：❌ 1 張失敗" — the number of Fails and nothing else — with who voted for that team.
8. **The Lady of the Lake (🌊, if the host switched her on):** she starts with the player to the first leader's right
   ("🌊 湖中女神：…" on the card). After quests 2, 3 and 4 — unless that quest decided the game — her holder gets a button for
   every seat that has never held her: tap one, then **🌊 確定查驗**. The result is the holder's alone, in the **👁
   popup** (their card points there); everyone else's says only "🌊 3 小王 查驗了 5 Ken，女神給 5 號". The
   holder may tell it, truly or not. The review shows every result.
9. **Three successes:** everyone's card says the same, **🗡️ 三個任務成功，刺客在找梅林**, and in person every phone
   buzzes. Evil players find the whole evil team (Oberon included) in their 👁 popup, and the Assassin has a button for
   each good seat: tap one (you can change your mind), then **🗡️ 確定刺殺**.
10. **The end:** the result alone — who won and how — with **▶️ 看復盤**; the review (復盤: every role, the Lady's
   results, the highlights) follows on the press (nothing moves on by itself: the table may want to talk it over, and 👁
   on the role card still answers until the next game), with **▶️ 繼續** and **📜 本局紀錄**, which turns the review into
   the vote track in place (⬅️ 回到復盤 turns it back) and stays on it until the table moves on; then the post-game card,
   with 🔁 再來一局 and 🎮 換遊戲 (host) and 📜 本局紀錄 (everyone).

## The card

After the role card the whole game is **one message, always the last one in the chat**, as in
[誰是臥底](spy.md#the-card): what is asked, the table as you need it now, whom the game waits for ("等 2、4 號"), until when
(⏰), and your buttons. While a question is open for you, nothing on it moves because of what somebody else does.

- **It buzzes when it asks you something new.** Online, if you tapped or typed in the last 30 seconds, it changes in place
  without a buzz. In person the assassination buzzes on every phone, since one alone would tell who the Assassin is.
- **👁 身分** is the popup with your role, **📜 紀錄** every vote so far (your buttons stay under it; press it again to go
  back), and **⋯** has 📖 規則 and 🚪 離開, and for the host 🔔 提醒, ⏭️ 跳過等待 and 🏁 結束本局.
- **What you type at the table is deleted by the bot,** so that nothing pushes the card away. Online everyone's words
  stand in one message right above it.

## Settings (⚙️)

A button that ends in `›` opens a page of its own; the others change with a tap. A new table starts with the rules of the
last game of this kind you hosted to its end, online or in person as your last table was.

| Setting | Values | Default |
|---|---|---|
| 🎭 角色 › (roles) | 標準 (the standard setup for the count) · 基本版 (Merlin and the Assassin only) · 自訂 (pick below) | 標準 |
| 梅林與刺客 · 派西維爾 · 莫甘娜 · 莫德雷德 · 奧伯倫 | 有 / 無 — under 自訂 only, on the same page; the rest are Loyal Servants and Minions | Merlin, Percival, Morgana |
| 🌊 湖中女神 (Lady of the Lake) | 關 · 開 — used after quests 2–4; suggested from 7 players | 關 |
| ⏱️ 時限 (timers) | 關 · 開 — every stage gets a deadline; each one on the same page (⏱️ 時限 ›) with **➖ / ➕** (one step; ➖ stops at the shortest time) and **不限時** on the middle button — pressed again, it gives back the time set before (that stage alone untimed; the host's ⏭️ still works): 選隊伍 30 s–10 min, 投票 15 s–3 min, 出任務 15 s–2 min, 湖中女神 30 s–5 min (its row is there even with her off), 刺殺 1–15 min. A timed prompt counts down its last 10 seconds (10, then every second from 5) | 開 online (2 min · 1 min 30 s · 1 min · 1 min 30 s · 3 min), 關 in person |
| 改票 (changing a vote) | 可以 (until the last vote) · 不行 (final on the tap) | 可以 |
| 首任隊長 (first leader) | 隨機 · 1 號 | 隨機 |
| 📜 規則細節 › (finer rules) | the three below | |
| 身分資訊 (role info) | 機器人說 (each role card says what the role knows) · 閉眼唸稿 (role only; the host gets the eyes-closed script to read aloud — in person only) | 機器人說 |
| 第五次否決 (5th rejection) | 邪惡方勝 (official) · 自動通過 (the round's fifth team goes without a vote) | 邪惡方勝 |
| 隊長撤回一次 (take a team back) | 可以 · 不行 — a house rule: until the last vote is in, the leader may take the team back and pick again, once per turn | 可以 |

The standard setups:

| Players | 正義方 | 邪惡方 |
|---|---|---|
| 5 | 梅林、派西維爾、忠臣 | 刺客、莫甘娜 |
| 6 | 梅林、派西維爾、忠臣×2 | 刺客、莫甘娜 |
| 7 | 梅林、派西維爾、忠臣×2 | 刺客、莫甘娜、奧伯倫 |
| 8 | 梅林、派西維爾、忠臣×3 | 刺客、莫甘娜、爪牙 |
| 9 | 梅林、派西維爾、忠臣×4 | 刺客、莫甘娜、莫德雷德 |
| 10 | 梅林、派西維爾、忠臣×4 | 刺客、莫甘娜、莫德雷德、奧伯倫 |

A custom pick that can't be dealt is explained on the lobby card and blocks ▶️ ("派西維爾需要梅林", "5 人局只有 2 個邪惡方…").

## Who knows what

| Role | Sees at the start |
|---|---|
| 梅林 Merlin | every evil player except Mordred (Oberon included), as "evil" |
| 派西維爾 Percival | Merlin and Morgana as two candidates (Merlin alone without Morgana) |
| 亞瑟的忠臣 Loyal Servant | nothing |
| 刺客 · 莫甘娜 · 莫德雷德 · 爪牙 | the fellow evil players, except Oberon |
| 奧伯倫 Oberon | nothing — and the others don't see Oberon; Merlin does |

With the Lady of the Lake, each holder also learns one player's loyalty (good or evil — Mordred and Oberon show as
evil), and only they see it until the end.

## Role pictures

The role card has **🖼 角色圖** beside 👁: it sends your role's picture, **blurred** (tap to see) and protected, and
deletes it after **15 seconds** — a tapped picture stays visible on a phone, so it doesn't stay. Once the game is
over, 🖼 still answers (like 👁) and the picture stays, until the table's next game. **Each role has a
folder of pictures** (`art/avalon/roles/<role>/`): every game, each player gets one of their role's, the same all game
long; players who share a role (the servants, the minions) get different ones while there are enough. A role whose
folder is empty shows its placeholder (a pale card: blue for good, red for evil, in `packages/game-avalon/assets/roles/`).
Adding pictures: [role-art.md](../role-art.md).

## Anti-peek, around one table

- **The card is the same for everyone** but for 你 and what you are asked: the same words whatever the role; nothing on it is
  a secret. While the Assassin chooses, it names nobody as waited for.
- **No secret is ever in a message's text:** the role, what it knows, the Lady's result and the evil team are in
  the 👁 popup, which closes on OK (Telegram can't hide a spoiler again once it is tapped). Role cards have
  `protect_content` (no forwarding).
- **The quest is asked in the same words** for good and evil; after the card is in it says the same thing for everyone, and
  the toast is "🃏 已出牌" whichever card it was. Typing a quest card isn't possible.
- **Nobody ever learns who played a Fail** — not after the game, not in the record, not even the owner in the
  database: the values are erased when the quest resolves.

## Commands at an Avalon table

`/role` (the role card again) · `/table` (the card again, at the bottom) · `/rules` (the rules, with this table's settings; away from a table,
a button per game) · `/leave`. The vote track (public facts during the game, every role after it) is a button, **📜** —
on the card, the review and the post-game card; `/history` is gone (unlisted since Q28, removed in
P7). Joining: `/join 4821` (or just `4821`); `/join` alone lists the **public** tables as
buttons — the host makes a table public with ⋯ 更多 → 📣 公開 on the lobby card (tables are private by default).
Behind ⋯ on the host's card is 🏁, to end a game early (it asks on the card itself: 🏁 確定結束 or 取消).

## Deadlines, 🔔 and ⏭️

- **With ⏱️ on** (online, by default), the card says until when ("⏰ 21:43:30") to whoever is asked, and counts down the last
  ten seconds. Halfway, whoever hasn't acted gets it again (it buzzes). At the deadline the stage's **default** applies,
  and everyone's card says so ("⏰ 4、5 沒投"):
  - the leader's team: their picks, then the leader, then the seats after the leader clockwise — and the vote begins;
  - a missing vote: **not an approval** (it can't help a team pass);
  - a missing quest card: **Success**;
  - the Lady or the Assassin: a pick not yet confirmed stands; with no pick the Lady isn't used this round (she
    stays with her holder) and the assassination misses — good wins.
- **Behind ⋯ the host has** **🔔 提醒** (the players the game waits for get their card again — at most every 30 s) and
  **⏭️ 跳過等待** (the same defaults, now — after a question that says exactly what will happen), in person or online.
  ⏭️'s question about a phase that has moved on is stale.

## When something goes wrong

- **Someone leaves mid-game** (`/leave` asks first): their seat shows 🚪 and the game goes on without them —
  whenever it waits only for seats that left, their defaults apply at once ("🚪 2 沒投"; as
  leader, their team is filled in). If the **Assassin** has left, the evil team's lowest-numbered seat still at the table names Merlin instead (its 👁 says so); with no evil player left, the three successes win for good. A player who leaves gets no result in the statistics. The host can
  still end the game with 🏁 behind ⋯ (after a confirmation); the post-game card offers 🔁 with the seats that are
  left.
- **Someone blocked the bot**: the seat shows 📵 and the host is told; it's back as soon as that player writes again.
  Until then the game waits for its deadline, or the host's ⏭️.
- **The host went quiet** (nothing from them for 10 minutes): everyone else finds **👑 接手房主** on the lobby card, and
  during a game behind ⋯ (`/table` brings it up); a tap makes you the host, and the table is told.
- **The bot restarted**: no move is lost — every card says "🔄 已恢復" and the game carries on, the talk of an online table
  starting anew (it is never stored); a button pressed during
  the downtime still works if its phase hasn't moved on (it counts, though Telegram may no longer let the bot show its
  little ✅ toast).
- **A short chat:** nothing arrives as a message of its own but that somebody left or can't be reached, above the card.
  Results don't buzz; the next question does.
- **The language** follows each phone's Telegram language (繁體中文 for Chinese, English for English); anyone can
  switch with `/lang` (繁體中文, English, or back to Telegram's). A role card already sent stays as it was: `/role`
  sends it again in the new language.
- **A stale button** (from an earlier round, or another game) answers "這個按鈕已過期"; `/table` sends the card again.

## Online: talking

At an **online** table (⚙️ 模式：線上) anything a player types that isn't for the game — not a team, a vote or a
target — goes to everyone at the table, as a line in the one message above the card ("3 小王：……", your own lines too;
silent; at most one a second each; never stored). During the **assassination**, what an evil player types reaches only the
evil team (😈), so they can agree on Merlin; good players still talk to everyone. A voice call is better still. In person, nothing is
relayed: people talk out loud.

## Known issues (2026-10-06)

**Found in the two-account live check** (the evening of 2026-10-06,
[15](../../.tasks/analysis/20261002_party-game-telegram-bot/15_two-account-live-check.md)) and fixed on
`feat/live-check-2`: 📜's record listed a round's ↩️ 撤回 lines before its proposals; they now come in order, each before
the team that took its number. The 湖中女神's timer is in ⏱️ whether she is on or not (it was there only once she was), and every timer has ➖ / ➕ and 不限時.

[The review before P6](../../.tasks/analysis/20261002_party-game-telegram-bot/14_review-before-p6.md)'s findings are
fixed (`fix/p5-review`, merged as PR #19; 14 §10): **online, a typed "ok" or "好" is table talk**, never a vote — vote with the buttons
(in person typing still votes); the team's ✅ is never grey (plain until the team is full; a press says how many are
missing); in person a good player's ❌ gets the popup anyone gets for a refused tap — "這一下沒有作用：按 👁 看為什麼" — and
👁 then says why, once; **a departed Assassin's call passes** to the evil team's lowest-numbered seat still at the table
(its 👁 says so), and a player who leaves gets no result in the statistics; Telegram Web shows every prompt. What remains:

- **The card shows your own vote** ("✅ 你投贊成") until the reveal: keep your phone to yourself.

## Statistics

Every finished game counts (an ended-early one doesn't; fake players never do). **`/stats`** gives your record in
every game — games, wins and win rate, per team, Merlin's survivals and the Assassin's hits — and the people you
play with most; **`/stats 阿瓦隆`** the whole card: your current and best winning streaks, every role you played
with its win rate, how your teams fared as leader (approved, with yourself on them), how you vote (approvals, and as
good how often you read the table right: approving clean teams, rejecting teams with evil), your quests and the
Lady's finds. **`/top 阿瓦隆`** ranks, by win rate, you and the people you have played with who have five games or
more. The review at the end of a game adds two or three highlights ("👑 最會組隊", "🎯 最會看人", "🙅 最常被否決").
None of it ever uses who played a quest card: the bot doesn't know
([08 §4](../../.tasks/analysis/20261002_party-game-telegram-bot/08_data-model-and-statistics.md)).
