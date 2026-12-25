# 誰是臥底 (Who's the Spy)

How 誰是臥底 plays on Boardless — for whoever hosts a table, and for the owner preparing a game night. Players get the
rules in their own chat with `/rules 誰是臥底` (繁體中文, or English on an English phone); this page is the same game
seen from the outside. Design and rationale:
[07](../../.tasks/analysis/20261002_party-game-telegram-bot/07_game-whos-the-spy.md). **P6a** (2026-10-14): the
static word list; **P6b** (2026-10-17): more pairs from the owner's local LLMs, and custom themes (*The words*, below).

## The game in one paragraph

4–12 players. Everyone gets a word: most players — the **平民** (civilians) — the same one, a few — the **臥底**
(spies) — a word close to it (牛奶／豆漿), and there may be one **白板** with no word at all. **Nobody is told which side
they are on**, only the 白板 knows it is one. Each round everyone describes their word in one sentence, without saying
it; then everyone votes, and the most voted is out. The civilians win once every spy and the 白板 are out; the spies'
side — the 白板 is on it — wins if one of them is still in when only three players are left.

## A game, step by step

1. **Open a table:** 🎲 開新桌 (or `/new`), 線上 or 面對面, 🕵️ 誰是臥底; `/new 誰是臥底` in one go (`/new 臥底`, `/new spy`
   work too); at a table that is open already, 🎮 換遊戲. The lobby card shows who sits where, what the table will play at its
   size — a blank, a category or a difficulty only where you set one — and the rules you changed (不同於預設：…):
   ```
   1 位臥底・1 位白板・食物題・簡單難度
   ```
2. **Seats matter** — each round's descriptions go clockwise — so in person the host taps 🔀 座位 and taps everyone in
   clockwise order (online, seats are shuffled at the start).
3. **Settings (⚙️, the host):** see below. ▶️ starts once 4–12 people are seated and the settings work.
4. **The deal.** The bot draws a word pair (below: *The words*) and every chat gets the same card, **🔤 你的詞：按下面的
   「👁 看身分」** — your word is in the **popup** that closes on OK, never in a message (a tapped spoiler stays open on
   a phone). The 白板's popup says "⬜ 你是白板：你沒有詞"; a civilian's and a spy's look alike but for the word. The card
   comes alone first: read it, then **▶️ 看好了，繼續** (or wait 20 seconds) and the **pinned board** follows.
5. **Describing, in person:** the board shows the speaking order (from a random player, clockwise — never the 白板 in
   round 1) with 🗣️ on the speaker and ✓ on those done. The speaker gets **🗣️ 輪到你描述**: say one sentence out
   loud — about your word, without saying it — and tap **✅ 說完了**. (The prompt has 👁 too, to check your word.)
6. **Describing, online:** the speaker's next message **is** the description — typed, at most 100 characters, without
   the word ("描述不能包含你的詞：換個說法再送出" sends it back). It goes to everyone in the round's section (below) and
   is kept with the game; **⏭️ 跳過** says nothing ("（未發言）"). Nobody else can talk during the round ("💬 現在不能聊
   天").
7. **The vote:** every living player gets **🗳️ 第 N 輪投票** — a button per other player and 🙅 棄票, then **✅ 確定**
   (green once there is a pick; a pick can change until then; you can't vote for yourself). The board shows who has
   confirmed (✅), never how. The last ✅ reveals the votes, seat by seat.
8. **Out:** the most voted is out, and the table is told their side — 🙂 平民, 🕵️ 臥底 or ⬜ 白板 (a house rule can keep
   it hidden until the end) — with how many of the spies' side are left. **A tie** goes to one **PK**: the tied
   describe again (⚖️) and the others vote; a second tie — or no votes — and nobody is out this round.
9. **The end:** the winner and **both words** ("🔤 平民的詞：牛奶｜臥底的詞：豆漿"), then each player's ▶️ 看復盤 (every
   side, each round's exit, a highlight or two), ▶️ 繼續, and the post-game card — where **everyone who played rates
   the pair 👍 好玩 or 👎 不好玩**.

**The round's section** (📊 第 N 輪) is one message, edited in place: online each description as it is typed, then the
vote seat by seat, the PK, who is out and their side; in person the vote onwards (the descriptions were said out loud).
It **moves to the bottom** of every chat at each new description or vote — news to read without a message more — and
its 📜 本局紀錄 turns it into the whole game's record.

## Settings (⚙️)

A button that ends in `›` opens a page of its own; the others change with a tap. A new table starts with the rules of the
last game of this kind you hosted to its end, online or in person as your last table was.

| Setting | Values | Default |
|---|---|---|
| 🕵️ 臥底 (spies) | 依人數 (1 at 4–6, 2 at 7–10, 3 at 11–12) · 1 · 2 · 3 | 依人數 |
| ⬜ 白板 (blank) | 無 · 有 — one player with no word, on the spies' side | 無 |
| 題目 › 類別 (category) | **➖ / ➕** through 16 categories (食物, 飲料, 蔬果, 零食甜點, 動物, 居家用品, 地點, 交通, 職業, 運動休閒, 身體, 學校辦公, 自然天氣, 3C 科技, 節日文化, 穿搭); the middle button sets **隨機** and, pressed again, gives the category back | 隨機 |
| 題目 › 🎨 自訂主題 (custom theme, 6b) | typed: tap it, then send the theme (up to 20 characters); 🗑️ 不用了 clears it. In the category's place while set. Only on a bot with its local LLMs | 無 |
| 難度 (difficulty) | 不限 · 簡單 · 普通 · 困難 | 不限 |
| ⏱️ 時限 (timers) | 關 · 開 — each stage on the same page (⏱️ 時限 ›) with ➖ / ➕ and 不限時 on the middle button: 描述 30 s–2 min, 投票 15 s–1 min 30 s, 白板猜詞 30 s–2 min | 開 online (1 min · 45 s · 1 min), 關 in person |
| 📜 規則細節 › (finer rules) | **出局公布身分** 公布 / 不公布 · **臥底獲勝** 剩 3 人 / 人數一樣多 · **白板出局猜詞** 不行 / 可以 (with the 白板; needs 公布) · **平票** PK 一次 / 沒人出局 · **每輪發言** 隨機 / 接著輪 (from the player after last round's first) | 公布 · 剩 3 人 · 不行 · PK 一次 · 隨機 |

The civilians must outnumber the spies' side, or the game would be over at once: a deal that can't ("6 人放 3 位臥底，
平民要比臥底方多") blocks ▶️ with the reason on the lobby card. When the category and difficulty have no pair the table and its players haven't seen lately
(most pairings hold two or three), the bot widens the choice — the category at any difficulty, then the difficulty in
any category, then any pair — before it deals one of them again.

**At four players** the game is short: one spy, and with 剩 3 人 the first civilian voted out hands the spy the win; a
three-way tie leaves a PK with a single voter. For more rounds, set 臥底獲勝 to 人數一樣多 (the four friends' games of
2026-10-14 each ended in two rounds or fewer).

## Who knows what

| Who | Knows |
|---|---|
| 平民 · 臥底 | their own word — not which side it is |
| 白板 | that it has no word |
| Everyone | the composition (how many spies, whether there is a 白板), who has spoken and voted, every revealed vote, and each exit's side (with the reveal on) |

At the end every side and both words are told to everyone.

## No role pictures

誰是臥底 has no 🖼: a picture of a 平民 or a 臥底 would tell a player the side the game keeps from them. The word is the
card.

## Anti-peek, around one table

- **The board, the card and the prompts are the same** for a civilian, a spy and the 白板: only 👁 differs, and it
  closes on OK. Role cards have `protect_content` (no forwarding).
- **No word in any message:** not on the board, the card, a prompt or the section; online a description that says the
  speaker's own word is refused — never one that says the *other* word, which would tell the speaker their side.
- **The vote's toast is the same for every pick**, and the board shows who has confirmed, never for whom.

## Commands at a 誰是臥底 table

`/role` (the card again) · `/table` (the board, the section and your open prompt again, at the bottom) · `/rules` · `/leave`.
The record is **📜 本局紀錄** on the round's section, the review and the post-game card.

## The 白板's guess (a house rule)

With **白板出局猜詞** on, a 白板 voted out gets **⬜ 你出局了，你是白板！** — type a guess for the civilians' word (in person
too: a word can't be a button), one try; right (however it is spelled: "牛 奶" counts) and the spies' side wins at
once; wrong, or 🙅 不猜, and the game goes on. It needs 出局公布身分 on: the guess would show who the 白板 was anyway.

## Deadlines, 🔔 and ⏭️

- **With ⏱️ on** (online by default): the speaker's prompt says when their turn closes ("⏰ 12:01:00 截止"; no reminder
  halfway — a speaker isn't buzzed mid-sentence); a vote's says how long ("⏰ 限時 45 秒（…截止）") and the prompt comes
  again halfway to whoever hasn't confirmed; every timed prompt counts down its last 10 seconds. At the deadline the
  **default** applies, and the section says so: a speaker says nothing ("（未發言）", and can still be voted for); in a
  vote **a pick made counts, a missing one abstains**; the 白板 doesn't guess.
- **The host's board** has **🔔 提醒** (whoever the game waits for gets their prompt again) and **⏭️ 略過** (the same
  defaults now, after a question that says what will happen: "⏭️ 略過：結束 3 號 小王 的描述，換下一位。").

## When something goes wrong

- **Someone leaves mid-game** (`/leave` asks first): they are **out at once**, their side told as for anyone out, and the
  game goes on — their turn passes, they leave the vote (a ballot for them is cast again), a guess they were making is
  lost. If they were the last spy, the civilians win. A player who leaves gets no result in the statistics.
- **Someone blocked the bot**: the seat shows 📵 and the host is told; the game waits for its deadline, or ⏭️.
- **The host went quiet** (10 minutes): everyone else's card or board offers **👑 接手房主**.
- **The bot restarted**: nothing is lost — "🔄 已恢復" on every board, and the game carries on.
- **A stale button** answers "這個按鈕已過期"; `/table` sends the board and your open prompt again.

## Online: describing and talking

At an **online** table (⚙️ 模式：線上): during a round only the speaker's text counts, and it is their description —
"打一句話描述你的詞", so **don't chat while it's your turn**: your next message is your move. Everyone else can't talk
until the vote. During the vote, anything typed goes to the table ("💬 3 號 小王：……", silent, one a second each, never
stored) — discuss who the spy is. Those already out talk among themselves (👻 出局者). On a voice call a speaker may
describe out loud instead and tap ⏭️ 跳過 — the section then says "（未發言）" for them, and the record keeps nothing.

## The words

**The static list** (6a) is 234 pairs in 16 categories, tagged 簡單 / 普通 / 困難, written for this bot in 繁體中文 with
Taiwan's words (捷運, 機車, 悠遊卡…) — `packages/wordgen/src/pairs.zh-TW.json`. Every pair is two everyday things of
the same kind with a difference you can describe (水餃／鍋貼, 眉毛／睫毛); a test checks the rest (2–6 characters, no
word inside the other, no pair twice, no word in two pairs). The words are in Chinese only, for English phones too.

**Which pair:** of the table's category and difficulty, one the table hasn't played in its last 30 games and no seated
player has seen in their last 50 (at any table); when everything was seen, the pair dealt longest ago. **👍 / 👎** on
the post-game card: once a pair's 👎 outnumber its 👍 by three, no table is dealt it again. To change the list, edit the
JSON (a pair's identity is its two words: editing them makes a new pair, moving it to another category keeps its
ratings) and restart: the boot syncs it ("words: 234 static pairs (2 new, …)").

**The LLM's pairs** (6b, 2026-10-17): with `WORDGEN_LLM_*` set ([configuration](../configuration.md)), the bot asks the
owner's two **local** servers — a primary and a fallback, never a hosted API — for more pairs, in the background: every
category and difficulty keeps 10 pairs nobody has played yet, the thinnest first (the list's easy and hard ones hold
two or three). What the model writes is checked before it is kept: converted to Taiwan's words (OpenCC, and a short list
of mainland words — 地鐵 becomes 捷運), the list's rules, no pair or word the category already has, and then judged
again by the model; about half survives. Those pairs are dealt like the list's, rated and retired the same way, and
nothing on screen tells them apart. With the servers down nothing changes for a game: it deals from what is stored.
`/admin` shows how many there are and what the pool is doing.

**A custom theme** (🎨 自訂主題 in ⚙️, only with the LLMs): tap it, then send the theme as a message — 京都旅行, 哈利波特,
我們公司, up to 20 characters. While set it replaces the category (the lobby says `題目：主題「京都旅行」…`). On ▶️ the bot
asks the LLMs for a dozen pairs on the theme while every card says **🎲 AI 正在照主題出題，好了就開始（最多 30 秒）…**, and
the game starts with one of them (the review names the theme); the next games deal the others without waiting. If no
pair comes in 30 seconds (the bot asks twice if the first answer has nothing usable), the game starts from the list and
says so — as it starts, and on the board for the whole game and in the review ("🎨 主題「…」這局沒出成題，用的是一般題庫的詞").
The theme's words are its own: 量子力學 gets 薛丁格／海森堡 and 電子／光子, not everyday words. A very specialised theme at 簡單
may still come back empty: try 普通. Every table
that types the same theme shares its pairs. 🗑️ 不用了 on 🎨's question takes the theme back.

## Known issues (2026-10-28)

- **Checked live** ([17](../../.tasks/analysis/20261002_party-game-telegram-bot/17_spy-verification.md), P6's checks
  done 2026-10-27): friends in person (four, then six and more) and **ten online** on `@BoardlessBot`, the 白板's guess,
  the word-leak refusal, the timers, the reveal off, `/leave` mid-round and mid-vote; **the LLM's pairs and custom
  themes** ([18](../../.tasks/analysis/20261002_party-game-telegram-bot/18_word-generator-verification.md), W1–W13).
- **Big online games are long** (17 O8): nine or ten players typing with 三人局 took 22 and 32 minutes. For shorter games:
  📜 臥底獲勝 → 人數一樣多, fewer spies, or in person.
- **The LLM's taste:** about one pair in ten that survives the checks is still odd (a word few Taiwanese use, two things
  not quite alike). 👎 them: three net 👎 retire a pair.
- **A 👍/👎 pressed just as the host starts the next game is lost** (it answers "expired"): rate before the rematch
  (Q48: kept so).
- **Online, a speaker can't chat during their turn:** whatever they type is the description (07 §4's design). Say
  "我想一下" out loud on a call, or let the deadline pass.
- **The word-leak check is literal:** it catches the word in any spacing or punctuation, not a hint, a homophone or
  simplified characters (豆浆).

## Statistics

Every finished game counts (an ended-early one doesn't; fake players never do). **`/stats`** gives your 誰是臥底 record
— games, wins, as 平民方 and 臥底方 — and how often your votes as a civilian found the spies' side; **`/stats 誰是臥底`**
the whole card: each role with its win rate, how many rounds you last as a spy and how often you were caught in round
1, the 白板's guesses, the descriptions you typed online. **`/top 誰是臥底`** ranks you and the people you played with,
from five games. The review adds "🎯 最會抓臥底" and the spy who lasted longest
([08 §4.4](../../.tasks/analysis/20261002_party-game-telegram-bot/08_data-model-and-statistics.md)).
