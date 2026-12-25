# 阿瓦隆 (Avalon)

How Avalon plays on Boardless — for whoever hosts a table, and for the owner preparing a game night. Players get
the rules in their own chat with `/rules 阿瓦隆` (繁體中文, or English on an English phone); this page is the same
game seen from the outside. Design and rationale:
[05](../../.tasks/analysis/20261002_party-game-telegram-bot/05_game-avalon.md).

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
   so you know whether Mordred or Oberon is about); `/role` sends it again. It comes alone at first, so nobody misses it. Read it, then press
   **▶️ 看好了，繼續** (or wait 20 seconds): the **pinned board** follows, with 👑 on the first leader, then your
   prompt if it's your turn. With deadlines on, the first leader's clock starts when the role cards are done.
5. **The leader picks a team:** tap the seats (✓ marks them) or type the numbers — `1 3 4`, `1,3,4`, `１３４`, or
   `134` at up to nine seats — then **✅ 確認隊伍** (green once the team has the right number; before that a press says how many are missing). Everyone else's board says "⏳ 隊長 … 正在選人…".
6. **Everyone votes** (the leader too): ✅ 贊成 / ❌ 反對, or — in person only — type it: 贊成 / 反對, approve / reject, y / n (online, typed words are table talk). A vote can be changed until the
   last one is in (unless the table locked votes). Then the vote prompt goes, and everyone's **vote section** shows
   the result, seat by seat — one message, titled 📊 上次投票結果 so it doesn't look like the next vote, edited in
   place with each new vote and when the quest is over (its 📜 本局紀錄 has the earlier ones):
   ```
   📊 上次投票結果
   第 1 輪・第 1 次提案：通過（3 贊成／2 反對）

   👑 隊長：3 號 小王
   ⚔️ 提名：1 號 小明、4 號 Amy

   ✅ 1 小明　3 小王　4 Amy
   ❌ 2 阿華　5 Ken

   → 1、4 號出任務：❌ 失敗（1 張失敗）
   ```
   A tie rejects. A rejected team passes the lead clockwise; the board counts the round's rejections (●●○○○) and
   warns on the fifth proposal.

   **The leader may take the team back once** (a house rule the friends asked for): under the leader's vote there is
   **↩️ 撤回重選（限一次）**. Until the last vote is in, it sends the team back to the leader to pick again — the votes
   cast on it don't count and are never shown, the proposal keeps its number (no rejection), and the next vote says
   what happened. The next team can't be taken back; the next leader has their own once.
7. **The quest:** every member gets **the same two buttons**, ✅ 成功 / ❌ 失敗. A good player who taps ❌ gets a popup
   ("你是正義方，只能出成功") and taps again. A card is final once tapped, and the prompt then says only "你已出牌" —
   never which card — until the quest resolves and the prompt goes. The **board** then lists the quest under the
   others — "❌ 第 1 輪任務：失敗（1 張失敗）", the leader (👑 隊長) and the team (⚔️ 隊員) — the number of Fails and
   nothing else.
8. **The Lady of the Lake (🌊, if the host switched her on):** she starts with the player to the first leader's right
   ("🌊 湖中女神：…" on the board). After quests 2, 3 and 4 — unless that quest decided the
   game — her holder gets a prompt with every seat that has never held her: tap one, then **🌊 確定查驗**. The result is
   the holder's alone, in the **👁 popup** (a message says whom they examined and points there); everyone else's
   board says only "🌊 3 號 小王 查驗了 5 號 Ken，湖中女神交給 5 號 Ken", under that quest. The holder may tell
   it, truly or not. The review shows every result.
9. **Three successes:** everyone gets the same call; evil players find the whole evil team (Oberon included) in
   their 👁 popup, and the Assassin gets a prompt listing the good seats: tap one (you can change your mind), then **🗡️ 確定刺殺**.
10. **The end:** every role on the final board, and the result alone — who won and how — with **▶️ 看復盤**; the
   review (復盤: every role, the Lady's results, the highlights) follows on the press (nothing moves on by itself: the
   table may want to talk it over, and 👁 on the role card still answers until the next game), with
   **▶️ 繼續** and **📜 本局紀錄**, which turns the review into the vote track in place (⬅️ 回到復盤 turns it back) and
   stays on it until the table moves on; then the post-game card, with 🔁 再來一局 and 🎮 換遊戲 (host) and 📜 本局紀錄
   (everyone).
11. **📜 on the vote section, during the game:** turns that message into the record so far, and ⬅️ 回到最新結果 turns it
   back — in place, no new message.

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

- **The board is public:** every seat's board looks the same whatever the role; nothing on it is a secret.
- **No secret is ever in a message's text:** the role, what it knows, the Lady's result and the evil team are in
  the 👁 popup, which closes on OK (Telegram can't hide a spoiler again once it is tapped). Role cards have
  `protect_content` (no forwarding).
- **The quest prompt is identical** for good and evil; after the card it says the same thing for everyone, and the
  toast is "🃏 已出牌" whichever card it was. Typing a quest card isn't possible (it would stay in the chat).
- **Nobody ever learns who played a Fail** — not after the game, not in the record, not even the owner in the
  database: the values are erased when the quest resolves.

## Commands at an Avalon table

`/role` (the role card again) · `/table` (the board and your open prompt again) · `/rules` (the rules, with this table's settings; away from a table,
a button per game) · `/leave`. The vote track (public facts during the game, every role after it) is a button, **📜
本局紀錄** — on the vote section, the review and the post-game card; `/history` is gone (unlisted since Q28, removed in
P7). Joining: `/join 4821` (or just `4821`); `/join` alone lists the **public** tables as
buttons — the host makes a table public with ⋯ 更多 → 📣 公開 on the lobby card (tables are private by default).
The host's board carries 🏁 to end a game early (it asks on the board itself: 🏁 確定結束 or 取消).

## Deadlines, 🔔 and ⏭️

- **With ⏱️ on** (online, by default), each prompt ends with its deadline: "⏰ 限時 1 分 30 秒（21:43:30 截止）".
  Halfway, whoever hasn't acted gets the prompt again at the bottom of the chat (it buzzes). At the deadline the
  stage's **default** applies, and everyone's vote section (or the board, under the quest) says so ("⏰ 4、5 號沒投票（時間到）：算作不贊成"):
  - the leader's team: their picks, then the leader, then the seats after the leader clockwise — and the vote begins;
  - a missing vote: **not an approval** (it can't help a team pass);
  - a missing quest card: **Success**;
  - the Lady or the Assassin: a pick not yet confirmed stands; with no pick the Lady isn't used this round (she
    stays with her holder) and the assassination misses — good wins.
- **The host's board** has **🔔 提醒** (the players the game waits for get their prompt again — at most every 30 s) and
  **⏭️ 略過** (the same defaults, now — after a question that says exactly what will happen), in person or online.
  ⏭️'s question about a phase that has moved on is stale.

## When something goes wrong

- **Someone leaves mid-game** (`/leave` asks first): their seat shows 🚪 and the game goes on without them —
  whenever it waits only for seats that left, their defaults apply at once ("🚪 2 號沒投票（已離開）：算作不贊成"; as
  leader, their team is filled in). If the **Assassin** has left, the evil team's lowest-numbered seat still at the table names Merlin instead (its 👁 says so); with no evil player left, the three successes win for good. A player who leaves gets no result in the statistics. The host can
  still end the game with 🏁 on the board (after a confirmation); the post-game card offers 🔁 with the seats that are
  left.
- **Someone blocked the bot**: the seat shows 📵 and the host is told; it's back as soon as that player writes again.
  Until then the game waits for its deadline, or the host's ⏭️.
- **The host went quiet** (nothing from them for 10 minutes): everyone else's card or board offers **👑 接手房主**
  (`/table` brings it up); a tap makes you the host, and the table is told.
- **The bot restarted**: nothing is lost — every board says "🔄 已恢復" and the game carries on; a button pressed during
  the downtime still works if its phase hasn't moved on (it counts, though Telegram may no longer let the bot show its
  little ✅ toast).
- **A short chat:** results don't arrive as new messages and finished prompts are deleted, so during a game the chat
  ends with the role card, the vote section (the last vote, nearest your buttons) and whatever you have to do now;
  every quest so far is on the pinned board. `/table` brings the board and the vote section back to the bottom — typing something (a vote, `/role`) puts its reply between them, so the reply
  reminds you of `/table`. Results don't buzz — your next prompt does.
- **The language** follows each phone's Telegram language (繁體中文 for Chinese, English for English); anyone can
  switch with `/lang` (繁體中文, English, or back to Telegram's). A role card already sent stays as it was: `/role`
  sends it again in the new language.
- **A stale button** (from an earlier round, or another game) answers "這個按鈕已過期"; `/table` sends the board and your
  open prompt again.

## Online: talking

At an **online** table (⚙️ 模式：線上) anything a player types that isn't for the game — not a team, a vote or a
target — goes to everyone else at the table as "💬 3 號 小王：……" (silent; at most one message a second each; never
stored). During the **assassination**, what an evil player types reaches only the evil team ("😈 邪惡方 …"), so they
can agree on Merlin; good players still talk to everyone. A voice call is better still. In person, nothing is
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

- **The vote prompt shows your own vote** ("你投了：✅ 贊成") until the reveal: keep your phone to yourself.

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
