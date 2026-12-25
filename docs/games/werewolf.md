# 狼人殺 (Werewolf)

How Werewolf plays on Boardless — for whoever hosts a table, and for the owner preparing a game night. Players get
the rules in their own chat with `/rules 狼人殺` (繁體中文, or English on an English phone); this page is the same
game seen from the outside. Design and rationale:
[06](../../.tasks/analysis/20261002_party-game-telegram-bot/06_game-werewolf.md).

## The game in one paragraph

6–12 players, two sides: **好人陣營** — the **神職** (gods: 預言家 seer, 女巫 witch, 獵人 hunter, 守衛 guard, 白痴 idiot,
騎士 knight) and the **平民** (villagers) — against the **狼人** (werewolves, the 狼王 wolf king and the 白狼王 white
wolf king among them). Each night the wolves kill one player while the gods use their powers; each day the living talk
in turn and vote one player out — with a **警長** (sheriff), elected on the first day, whose vote counts 1.5. Good
wins when every wolf is out; the wolves win once every god **or** every villager is out (**屠邊**, the standard) — or,
at a **屠城** table, once every good player is. **The bot is the 主持人** (the narrator): it deals, runs the night and
the election, counts the votes and announces every result, so nobody sits out to moderate.

## A game, step by step

1. **Open a table:** 🎲 開新桌 (or `/new`), 線上 or 面對面, 🐺 狼人殺; `/new 狼人殺` in one go (also `/new 狼人`, `wolf`,
   `werewolves`); at a table that is open already, 🎮 換遊戲. The lobby card shows who sits where, the roles at its current
   size and only the rules you changed (不同於預設：…); who wins when is on ⚙️:
   ```
   預言家、女巫、獵人、平民×3｜狼人×3
   狼人殺光神職或平民就贏
   ```
2. **Seats matter.** Speeches go round the table, so in person the host taps 🔀 座位 and taps everyone in clockwise
   order, or 🎲 隨機 for a random order (online, seats are shuffled at the start).
3. **Settings (⚙️, the host):** see below. ▶️ starts once 6–12 people are seated and the settings work.
4. **The deal.** Every chat gets **the same role card** with **👁 看身分**: the role — and, for a wolf, the pack — shows
   in a **popup** that closes on OK, so nothing stays on the screen for a neighbour to read. The card says every role
   in the game ("本局角色：…"); `/role` sends it again. It comes alone at first: read it, then press
   **▶️ 看好了，繼續** (or wait 20 seconds) for the **pinned board** and the first night.
5. **The night (🌙), everyone at once.** In person, **every living player gets the same night prompt** — a button per
   living seat, 🙅 不選, **✅ 確定** and 👁 看身分 — and what a tap does is your role's, said only in your 👁 popup.
   **Every pick takes two taps:** a seat (or 🙅), which you can still change, then **✅ 確定**, after which it is
   final (✅ is grey until you have a pick, and once it is confirmed; a tap after that gets "你今晚已經確定了"). Every
   night prompt also says that 👁 keeps up to date — "👁 看身分會隨時更新：狼人看隊友選了誰，女巫看今晚誰被刀（還有解藥時），
   預言家看查驗結果" — the same line for everyone, naming every role, so it gives nobody away. In person **everyone
   must ✅, villagers too** — the night waits for every living player, and without timers only the host's ⏭️ would end
   it; the prompt says so ("每個人都要按「✅ 確定」，平民也是：大家都確定了，天才會亮。"):
   - **狼人** (the 狼王 and the 白狼王 too): the kill. The popup shows the pack's picks as they come, ✓ once confirmed
     ("今晚：3→5 號✓、4→5 號、9→未選"). It's decided once **every wolf has confirmed** — the most picked — and **the
     last wolf to confirm can't leave a tie**: their ✅ is refused with a popup naming the tied picks ("你最後確定，會平
     票（3 號、5 號）：改選其中一個再按 ✅"), and joining one of them decides it. 🙅 is 空刀, and a wolf may pick a
     wolf. Under the 不刀 house rule (the wolves must agree), a wolf can only confirm what a packmate already
     confirmed. The pack knows its seats, not which of them is the wolf king or the white wolf king.
   - **預言家:** checks one player; after ✅ the popup says good or wolf (every kind of werewolf is a wolf).
   - **守衛** (10 players, or 自訂): protects one player, themselves too, never the same one two nights running.
   - **女巫:** waits until the wolves have decided — her prompt and every board then say "🐺 狼人：已經決定了" — then
     gets the narrator's two questions, each a pick and ✅. **The antidote first:** the popup says whom they attacked;
     tap that player to **save** them, or 🙅 and ✅ for no. **Then the poison** (if she said no and still has it):
     tap anyone but herself — the attacked player too — or 🙅. The popup says which question it is and what the pick
     will do ("已選：救 6 號", "已選：毒 3 號"), so a tap by mistake can be fixed before ✅. One antidote and one poison
     a game, one potion a night: she can poison on a night she still holds the antidote, but a save ends her night.
     With no antidote left, the attack a 空刀, or herself attacked where she can't save herself, only the poison is
     asked.
   - **平民, 獵人, 白痴, 騎士:** a "suspect" pick that does nothing (it's kept for the statistics) — so no screen shows
     who has a role.

   **🌙 夜晚兩段 (the two-part night, on by default in person).** In the two-account live check the witch was the one
   player with nothing to do until the wolves decided — hers the one prompt still open while everyone else's said
   "✅ 已確定". With this house rule the night has two parts **for everyone**: first every living player's pick as
   above — **the witch's is a suspect, like a villager's** — and once the pack has decided, every prompt turns at the
   same moment (edited in place: nothing buzzes — the wait before says steps 2 and 3 will appear in that same message)
   into the **second part's two questions**: the witch's antidote, then
   her poison (both every night; a step whose potion she can't use — the antidote spent or not usable tonight, the poison
   on a night she saved or once it's gone — is only a guess, like everyone else's: any seat or 🙅, no effect); a
   guess for anyone else ("猜猜今晚誰被刀了", "你最懷疑誰是狼" — they do nothing). The prompt's title says where you are —
   "🌙 第 1 夜 · 第 2／3 步", then "3 步都完成了 ✅" (the owner's check, 2026-10-09) — the same words for everyone at
   that point; 👁 says what your question is. Dawn comes once
   everyone has answered all three (and after the shortest night). The prompt also asks everyone to keep their eyes
   on the phone until dawn. Without decoys (online) the house rule doesn't apply.

   Online, only the players who act get a night prompt: the wolves, the seer and the guard at once, the witch once the
   wolves have decided; a confirmed pick loses its buttons.
6. **The sheriff election (⭐, the first day — when 警長 is on, the default).** Dawn doesn't tell the night yet: as at a
   real table, the deaths are told **after the election**, so everyone — the night's dead too, who don't know it yet —
   takes part. Every living player gets the same question, **🙋 上警 / 🙅 不上警**, then ✅ (secret until everyone has
   confirmed; the board shows ✅ by who has decided, never what). Then:
   - **The candidates speak** in turn, from one of them at random, one way round the table. While anyone speaks, every
     candidate may **🏳️ 退水** (withdraw), then ✅ 確定退水 — out of the race, and **without a vote**. The others'
     🏳️ prompt comes again with every speaker, silently: only the speaker's turn buzzes.
   - **Everyone who never ran votes** (a tap, then ✅): the most voted is sheriff. A tie goes to **one PK** — the tied
     speak again, the same voters vote — and a second tie leaves no sheriff (**警徽流失**); so do no votes at all,
     nobody running, every candidate withdrawing, or everyone running (nobody left to vote). **One candidate** is
     elected at once.
   - Then **dawn** is told, in the same day section, under the election:
     ```
     📊 第 1 天的結果

     ⭐ 警長競選
     上警：1 號 小明、4 號 Amy、5 號 阿福、12 號 Kiki

     ⭐ 警長投票
     1 號 小明：3 票（3、9、11）
     5 號 阿福：3 票（2、7、8）
     12 號 Kiki：2 票（6、10）
     → 1、5 號平票 → PK

     ⭐ 警長 PK 投票（1、5 號）
     5 號 阿福：6 票（2、3、6、7、8、11）
     1 號 小明：2 票（9、10）
     → 5 號 阿福 當選警長

     🌙 第 1 夜：平安夜，沒有人出局
     ```
   The sheriff shows ⭐ 警長 on every board. Their powers: **1.5 votes** in the exile vote (and its PK); each day they
   **choose where the speeches start** and **speak last** (歸票); and **the badge**: when the sheriff dies — or, as the
   idiot, shows the card — they **pass it to a living player or tear it up** (🗑️ 撕毀警徽), a pick and ✅, before their
   last words. A revealed idiot can't receive it.
7. **Dawn (☀️)** is no message of its own: everyone's **day section** — one message, silent, edited in place every
   day — says who died, never how (the review tells): "📊 第 2 天的結果 / 🌙 第 2 夜出局：8 號 阿福", or "平安夜". The
   night's prompt goes, and the next prompt (a death's step, a speech) is what buzzes. **When an ability is used** —
   a shot, the white wolf king's take, a self-destruct, a duel — the day section moves to the bottom of every chat
   (the old one is deleted), so the news sits just above the next prompt: still one message, still silent. In person, dawn waits for the
   shortest night (20 seconds, plus up to 10 at random) and comes a few seconds after the last ✅, so its timing gives
   nobody away; online it comes with the last move.
8. **Each dead player's step:** every death, one after the other, gets **the same message** — 💀 你出局了, last words
   when the rules give them (the first night's dead, and everyone who dies by vote or by a shot), and a button per
   living seat with **⏭️ 結束**. Anyone may tap a seat, and **💥 確定開槍** then shows — the same screen for everyone —
   but only an ability's 💥 does something: the **hunter** (not if poisoned) and the **wolf king** (only when voted out
   or killed by the pack) shoot, and the day section says it ("💥 5 號 Nova（獵人）開槍帶走了 4 號 Pixel"; the board
   too). Anyone else's 💥 gets a popup; they tap ⏭️ — and so does a hunter who keeps his gun, who looks like everyone
   else. A sheriff hands the badge on first.
9. **Speeches (🗣️):** with a sheriff, **they choose**: "➡️ 從 5 號 Ken 開始（順時針）" or "⬅️ 從 3 號 小王 開始（逆時針）" —
   from beside the lowest-numbered seat that died in the night, or beside the sheriff after a quiet night — and they
   speak last. Without one, clockwise from the seat after the lowest-numbered night death (a random seat after a quiet
   night). The speaker gets "🗣️ 輪到你發言（第 1 天，4/8）" with **⏭️ 結束發言**; the board shows whose turn it is. In
   person, just talk; online, what the speaker types goes to the table as their speech.
10. **Abilities by day: ⚡ 發動技能** — while the self-destruct or the duel could be used, **every living player's
    latest message carries ⚡ 發動技能** (under 上警, a speech, 退水 or a sheriff vote; else a quiet message of its own:
    "🗣️ 現在 5 號 Ken 發言（3/9）"). The button is the same for every role; a tap opens **your own** abilities: a
    werewolf's **💥 自爆**, the knight's **⚔️** per other living player, or why not now (the duel waits for the day's
    speeches, not the election; a duel already used; a table without 自爆) — or "你沒有白天能發動的技能" — and
    **↩️ 返回**. 💥 and ⚔️ do what /boom and /duel do. Opening it is logged the same for everyone, but an opened screen
    shows your role to anyone looking at your phone: open it when you mean to use it. The moves can also be typed:
    - **/boom** (a living werewolf, while the day talks or elects its sheriff — not in the exile vote, nor during
      someone's last words): **自爆**. The wolf is out at once, without last words, and **the day ends** — the night
      falls after the dead's steps. A wolf that self-destructs in the election ends it without a sheriff (or, under
      the house rule 競選時自爆：延到隔天, the election resumes the next morning with its candidates; a second one
      loses the badge for good), and the night's deaths are still told first. **The white wolf king** takes one player
      along: his step offers the seats and **💥 確定帶走**; neither has last words, and a hunter taken still shoots.
    - **/duel 5** (the knight, once a game, during the day's speeches — anyone's, not in the election): a werewolf is
      out — no last words, no shot, not even the wolf king's — and **night falls at once**; anyone else, and **the
      knight is out** (以死謝罪) and the speeches go on.

    Anyone else — or at the wrong moment — gets the same answer ("現在不能自爆：只有活著的狼人，在白天發言或競選警長時可
    以"), so trying it gives nobody away. "/bom" gets "你是要 /boom 嗎？".
11. **The exile vote (🗳️):** like a night pick, two taps — a seat or **🙅 棄票**, which can still change, then
    **✅ 確定** (grey until there is a pick). Once confirmed the prompt says "✅ 你投了：…" without buttons, and the
    board marks the seat ✅ (a pick alone shows nothing). The last ✅ reveals the vote, and the **day section** shows it
    seat by seat under the night's deaths (📜 on the section has the earlier days); the sheriff's
    ballot counts 1.5, marked ⭐:
    ```
    📊 第 3 天的結果

    🌙 第 3 夜出局：1 號 Kiki

    🗳️ 放逐投票
    5 號 Nova：2.5 票（10⭐、12）
    7 號 小美：2 票（5、11）
    棄票：6 號
    → 5 號 Nova 被放逐
    💥 5 號 Nova（獵人）開槍帶走了 4 號 Pixel
    ```
    The most voted is out — with last words, and a shot if it's the hunter or the wolf king. **A tie:** the tied
    players speak again (**PK**) and the others vote among them; another tie and nobody is out. **The idiot**, voted
    out, shows the card and stays — but votes no more (the day section says so), and hands on the badge if he had it.
12. **Win checks** after every death, in the order the deaths happened (the wolves' kill, then the poison, then a
    shot): the game ends the moment a side has won — before any shot a last wolf exiled would have had.
13. **The end:** every role on the final board (🏆 on the winners), and the result alone with **▶️ 看復盤**; the review
    (復盤) follows on the press — every role, every night's actions ("🌙 第 1 夜：狼刀 10｜女巫救
    10｜驗 7 = 狼"), each day's election, exile, shots, badge, self-destruct and duel in order, and highlights (the
    seer's finds, the sheriff elected, the sharpest voter, the wolves still standing) — with **▶️ 繼續**, then the
    post-game card (🔁 再來一局, 🎮 換遊戲, 📜 本局紀錄). Nothing moves on by itself: each player goes on with their own
    ▶️, so the table can talk the game over; 👁 on the role card still answers until the next game.

## Settings (⚙️)

A button that ends in `›` opens a page of its own; the others change with a tap. A new table starts with the rules of the
last game of this kind you hosted to its end, online or in person as your last table was.

| Setting | Values | Default |
|---|---|---|
| 🎭 角色 › (roles) | 標準 (the setup for the count, below) · 自訂 — on the same page: the wolves (依人數, or 1–4, the special wolves included), each god in or out (the knight too), and 狼王 · 白狼王, each in place of a plain wolf; the rest are villagers | 標準 |
| ⭐ 警長 (the sheriff) | 選 · 不選 | 選 |
| 👻 上帝視角 (the dead see all) | 關 · 開 — the dead see every role in their 👁 | 開 online, 關 in person |
| ⏱️ 時限 (timers) | 關 · 開 — each on the same page (⏱️ 時限 ›) with **➖ / ➕** (one step; ➖ stops at the shortest time) and **不限時** on the middle button — pressed again, it gives back the time set before (that stage alone untimed; the host's ⏭️ still works): 夜晚 30 s–3 min, 發言 30 s–4 min, 投票 15 s–1 min 30 s, 遺言技能 30 s–2 min. A timed prompt counts down its last 10 seconds (10, then every second from 5) | 開 online (1 min · 1 min 30 s · 45 s · 1 min), 關 in person |
| 🌙 夜晚 › 夜晚大家都點 (everyone taps at night) | 開 · 關 — every living player gets the night prompt | 開 in person, 關 online |
| 🌙 夜晚 › 夜晚兩段 (the two-part night) | 開 · 關 — with 夜晚大家都點 on: three steps a night for everyone: a pick, then two more questions once the wolves decide (above) | 開 in person |
| 🌙 夜晚 › 夜晚最短 (shortest night) | ➖ / ➕: 10 · 20 · 30 · 45 · 60 · 90 秒, the middle button 關 (and back) — plus up to 10 s at random | 20 秒 in person, 關 online |
| 📜 規則細節 › (the house rules) | the rules groups disagree on, below | standard |

Switching 模式 (面對面 / 線上) keeps every setting the host changed and gives the others that mode's defaults (Q52: the
timers come on for 線上, a house rule set before the switch stays). The **house rules** (📜 規則細節 ›) start at the standard
ones the owner accepted ([06 §3](../../.tasks/analysis/20261002_party-game-telegram-bot/06_game-werewolf.md)); the
lobby card names those the host changed (four of them, then how many there are):

| House rule | Values | Default |
|---|---|---|
| 勝利條件 (to win) | 屠邊 (every god or every villager out) · 屠城 (every good player out) | 屠邊 |
| 女巫自救 (the witch saves herself) | 只有第一晚 · 不行 · 每晚都可以 | 只有第一晚 |
| 解藥後看刀口 (the target, once the antidote is gone) | 看不到 · 看得到 | 看不到 |
| 同守同救 (guarded and saved) | 死亡 · 存活 — at 死亡, a player the guard protected **and** the witch saved on the same night dies (her own self-save too) | 死亡 |
| 夜晚遺言 (last words at night) | 只有第一晚 · 每晚都有 · 都沒有 — the day's dead always have them (but a self-destruct, the white wolf king's take, a duel) | 只有第一晚 |
| 狼人分歧 (the wolves disagree) | 票多的刀 (the most picked; the last to confirm can't leave a tie — at a deadline a tie is no kill) · 不刀 (they must agree: a wolf confirms only what a packmate confirmed — at a deadline, no kill unless they did) | 票多的刀 |
| 放逐平票 (a tied exile vote) | PK 一次 · 沒人出局 | PK 一次 |
| 翻牌的白痴 (a revealed idiot) | 不再放逐 (can't be exiled again) · 可再放逐 | 不再放逐 |
| 狼人自爆 (self-destruct) | 可以 · 不行 | 可以 |
| 競選時自爆 (a self-destruct in the election) | 警徽流失 (no sheriff) · 延到隔天 (the election resumes the next day; a second loses the badge) — shown with the sheriff and self-destruct on | 警徽流失 |
| 投給自己 (voting for yourself, in the exile vote and its PK) | 可以 · 不行 (your own seat isn't among your buttons) | 可以 |

Whatever the rules, a guard doesn't stop the poison, and a player both attacked and poisoned dies once — by poison, so
a hunter (or a wolf king) can't shoot.

The standard setups (the advanced roles come with 自訂):

| Players | 神職 | 平民 | 狼人 |
|---|---|---|---|
| 6 | 預言家、女巫 | 2 | 2 |
| 7 | 預言家、女巫、獵人 | 2 | 2 |
| 8 | 預言家、女巫、獵人 | 3 | 2 |
| 9 | 預言家、女巫、獵人 (預女獵) | 3 | 3 |
| 10 | 預言家、女巫、獵人、守衛 | 3 | 3 |
| 11 | 預言家、女巫、獵人、白痴 | 4 | 3 |
| 12 | 預言家、女巫、獵人、白痴 (預女獵白) | 4 | 4 |

Two well-known twelve-player boards through 自訂 (狼人數 依人數 = 4): **狼王守衛** — 預言家、女巫、獵人、守衛 in, 白痴 out,
狼王 in; **白狼王騎士** — 預言家、女巫、守衛、騎士 in, 獵人 and 白痴 out, 白狼王 in. A custom pick that can't be dealt is
explained on the lobby card and blocks ▶️ ("9 人局最多 4 個狼人，選了 5 個", "屠邊至少要有一個神職", "狼王、白狼王算在狼人數
裡：1 個狼人放不下 2 個").

## Who knows what

| Role | Knows |
|---|---|
| 狼人 Werewolf · 狼王 Wolf King · 白狼王 White Wolf King | the pack's seats (a packmate who died is marked; not who is which kind of wolf), and at night the pack's picks, ✓ once confirmed; by day, that /boom is theirs to type — and the wolf king when he may shoot |
| 預言家 Seer | each night's check: good or wolf |
| 女巫 Witch | whom the wolves attacked, once they have decided — after her antidote is gone, only at a 看得到 table — and which question (antidote, poison) she is on |
| 騎士 Knight | by day, that the duel is theirs — ⚡ 發動技能 or /duel (and once it is used) |
| 守衛 · 獵人 · 白痴 · 平民 | their own role |

All of it is in the 👁 popup, never in a message. At a 上帝視角 table the dead see every role there too — once their
own badge, last words and any shot are over, never during them.

## Role pictures

The role card has **🖼 角色圖** beside 👁: your role's picture, **blurred** (tap to see) and protected, deleted after
**15 seconds** (once the game is over, 🖼 still answers and the picture stays, until the table's next game).
**Each role has a folder of pictures** (`art/werewolf/roles/<role>/`): every game, each player gets
one of their role's, the same all game long; players who share a role (the wolves, the villagers) get different ones
while there are enough. A role whose folder is empty shows its placeholder (a pale card: blue for good, red for the
wolves, in `packages/game-werewolf/assets/roles/`). Adding pictures: [role-art.md](../role-art.md).

## Anti-peek, around one table

- **The board is public:** every seat's board looks the same whatever the role — 💀, ⭐ the sheriff, who shot (and as
  what), a revealed idiot, the knight who duelled, a werewolf that self-destructed or lost a duel, the speaker, who has
  voted.
- **No secret is ever in a message's text:** the role, the pack, the picks, the seer's result, the attacked player
  are in the 👁 popup, which closes on OK. Role cards have `protect_content` (no forwarding).
- **In person every night screen is the same:** the same prompt for every living player, with ✅ grey or live by the
  seat's own pick only, the same toasts ("✅ 已選", "✅ 已確定") and the same edits; a tap after ✅ gets the same
  popup whatever the role; the witch's turn is an edit of the prompt she already has, and an edit doesn't buzz. One
  thing differs: after her ✅ on 🙅 to the antidote, the witch's prompt asks for a pick again (the poison), where
  everyone else's says "✅ 已確定" — someone watching her screen at that moment could tell.
- **Every dead player gets the same step**, so a hunter who doesn't shoot stays hidden.
- **The self-destruct and the duel are never a role-only button:** they are typed, or behind **⚡ 發動技能** — the same
  button for every living player by day — and anyone who tries them at the wrong time gets the same answer as a
  player without the role. (Once opened, ⚡'s screen shows your own abilities: open it when you mean to use it.)
- **Dawn's timing tells nothing** in person (the shortest night, and a few seconds after the last ✅), and **night
  deaths come without their causes** until the review.
- **The logs:** every pick and every ✅ is "seat 3 → NightMove", whatever it was (the witch's two answers are two of
  them); the defaults at a deadline or ⏭️ are one "system → DefaultsApplied", which counts nobody; a refusal that would
  say a role (a wolf's tie, the witch's wait, a /boom or /duel without the role) isn't logged, a typed /boom or
  /duel shows as "(command at a playing table)", opening ⚡ 發動技能 is "seat 3 → AbilityOpened" for anyone, and an aim
  at a death step is "seat 5 → Aimed" for anyone; the host's 🔔 at night logs no count. With 夜晚大家都點 off (online), only the players who act have a night
  prompt, so the owner reading the logs could tell which people acted at night: **at a table the owner plays at online
  with other people, turn 🌙 夜晚大家都點 on** (the owner's decision, Q19 — off stays the online default). An AI
  player's night leaves no line at all, on or off: what the log says of the AI players' night comes at the game's end.

## Commands at a Werewolf table

`/role` (the role card again) · **📜 本局紀錄** on the day section, the review and the post-game card (every vote,
seat by seat, and who died each night; after the game, every role and every night's actions too — `/history` is
retired) · `/table` (the board and your open prompt again) · `/rules` · `/leave`; and the
two typed moves, **/boom** (a werewolf's self-destruct) and **/duel <seat>** (the knight's duel) — also behind
**⚡ 發動技能** on your latest message by day. Every other move is a button: typed text is no move (the owner's live check) — in person the bot points at the buttons, online it is table
talk. The host's board carries 🏁 to end a game early (it asks on the board itself: 🏁 確定結束 or 取消).

## Deadlines, 🔔 and ⏭️

- **With ⏱️ on** (online, by default), the night's, the election's deciding and the votes' prompts end with
  "⏰ 限時 1 分（12:01:20 截止）" and come again halfway (they buzz); a speech, a dead player's step, the badge and the
  sheriff's choice say when they close ("⏰ 12:01:50 截止") without a second buzz. At a deadline:
  - **the night:** a pick made but not confirmed stands (the seer's check is made; the witch's answer taken — a save,
    or a poison if she was on that question — and her night ends there); no pick, no move; the wolves' kill is decided
    from the picks that are in (a tie: no kill); the witch's turn then gets time of its own (half the night's, 15 s
    at least);
  - **the election's deciding:** a choice made stands; no choice is not running;
  - **a vote** (the exile's or the sheriff's): a pick not confirmed counts, a missing vote is an abstention, and the
    day section says both ("⏰ 3 號沒按確定（時間到）：以選好的為準", "⏰ 12 號沒投票（時間到）：算作棄票");
  - **a speech** ends; **a dead player's step** ends — a hunter who had aimed shoots; **the badge** goes where the
    sheriff picked, else it is torn up; **the sheriff's choice** of the order is clockwise.
- **The host's board** has **🔔 提醒** (the players the game waits for get their prompt again) and **⏭️ 略過** (the
  same defaults, now, after a question — never a name), in person or online. The question goes once answered: nothing
  is left in the chat. **At night** (Q21) both stay on the board all night, whoever has moved — **🔔** answers "🔔
  已提醒還沒確定的玩家" with no number — and **⏭️ waits**: the shortest night plus 30 seconds (online, 30 seconds), or 20
  seconds after a 🔔; before that its popup says how long. Then it does what a deadline does, as its question says: a
  pick made but not confirmed stands, no pick is no move, and if the wolves hadn't decided, their picks so far decide
  and **the witch then still gets her turn** (another ⏭️, or her answer, ends it). At dawn the day section tells
  everyone "⏭️ 房主略過了夜晚：還沒確定的人，選好的算數，沒選的今晚不行動。" — naming nobody. A ⏭️ when nobody is left to
  skip looks the same and does nothing.

## When something goes wrong

- **Someone leaves mid-game** (`/leave` asks first): their seat shows 🚪 and the game goes on — whenever it waits only
  for seats that left, their defaults apply at once. The seat stays alive until **the host takes it out**: the host's
  board shows **🚪 讓 3 號 小王 出局**, and after a question the seat is out — like a death, but without last words or an
  ability; its role is told at the end, a sheriff's badge is lost, and the day section says "🚪 3 號 小王
  離開了遊戲，算出局". The game checks who wins, and goes on without the seat: its night move, its speech, its vote (a
  ballot for it is cast again), its candidacy. A player who left gets no result in the statistics, win or loss.
- **Someone blocked the bot**: the seat shows 📵 and the host is told; the game waits for its deadline, or the host's
  ⏭️.
- **The host went quiet** (nothing from them for 10 minutes): everyone else's board offers **👑 接手房主**.
- **The bot restarted**: nothing is lost — a night carries on where it was, an election too, and every board says
  "🔄 已恢復".
- **A short chat:** finished prompts are deleted, and dawn, the election, the shots and the votes go into the day
  section, edited in place (the owner's live check: a message per dawn and per shot was too many), so the chat ends
  with the role card, the latest day and whatever you have to do now; the board, pinned, lists every day's events in
  order. `/table` brings them back to the bottom.
- **A stale button** answers "這個按鈕已過期"; `/table` sends the board and your open prompt again.

## Online: talking

At an **online** table what you type goes where the game says, silently, one message a second at most, never stored:

- **at night** the wolves talk among themselves ("🐺 狼人 12 號 小明：…"); nobody else hears it;
- **by day** only the speaker's text goes to the table, as their speech ("🗣️ 12 號 小明：…") — a candidate's in the
  election too — and a dead player's at their step, as last words (💬);
- **the dead** talk among themselves (👻 出局者).

Anything else — a good player at night, someone out of turn, anyone during a vote or the election's deciding — gets
"💬 現在不能聊天". A voice call is better still. In person, nothing is relayed: people talk out loud.

## Known issues (2026-10-06)

**Found in the two-account live check** (the evening of 2026-10-06,
[15](../../.tasks/analysis/20261002_party-game-telegram-bot/15_two-account-live-check.md)) and fixed on
`feat/live-check-2` — on `@BoardlessBot` since 2026-10-13 (before that, 👻 上帝視角 had to stay off):

- **上帝視角 during one's own last words:** a dead player's 👁 showed every role from the moment of death, so a hunter or
  a wolf king could aim, a white wolf king take and a sheriff pass the badge knowing every role. The sight now begins
  once their own badge, last words and shot are over.
- **The witch's 👁 said "今晚救了 null 號"** after any save (the save itself worked); it names the seat now.
- **"My self-save didn't work"** — it was 同守同救: the guard had protected the witch the same night, and at a 死亡 table
  that kills. The review now says "同守同救：2 號出局", and the guard's and witch's 👁 say "同守同救會死".

[The review before P6](../../.tasks/analysis/20261002_party-game-telegram-bot/14_review-before-p6.md)'s findings are
fixed (`fix/p5-review`, merged as PR #19; 14 §10): no grey ✅ (a ✅ before a pick is plain and says "先點一位玩家"); after ✅ your
night prompt no longer says whom you picked (👁 does); in person a refused tap's popup is the same for everyone —
"這一下沒有作用：按 👁 看為什麼" — and 👁 then says why, once; the host's 🔔/⏭️ at night as above; anyone may aim at a
death step; a player who leaves can be taken out (🚪) and gets no result; self-votes are a house rule; Telegram Web shows every prompt (checked 2026-10-06). What remains:

- **In person, a refused tap at night still tells something**: a villager's pick is never refused, so a neighbour who
  sees "這一下沒有作用" on your screen knows you have a role (not which). Tap carefully — the witch waits for
  "🐺 狼人：已經決定了".
- **🔔 buzzes the phones of whoever hasn't confirmed** — at night, in person, a buzz can be heard. Use it when the table
  agrees someone is stuck.
- **Your vote shows on your prompt until the reveal** ("✅ 你投了：5 號"): lay the phone down after voting.

## Statistics

Every finished game counts (fake players never do). **`/stats`** has a Werewolf line — games and win rate per side,
and the seer's finds; **`/stats 狼人殺`** the whole card: every role you played with its win rate, the days you
survived on average, the first nights you didn't survive, the sheriff's badge (how often you held it, were elected, and
won with it), your exile votes as good and how many hit a wolf, the times you were exiled as good, and each role's
numbers — the seer's checks, the witch's saves and poisons, the guard's blocked kills, the hunter's shots, the
knight's duels, the wolf king's shots and the white wolf king's takes, your self-destructs — and how often your night
"suspect" was a wolf. **`/top 狼人殺`** ranks, by win rate, you and the people you have played with who have five games
or more.
