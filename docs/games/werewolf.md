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
   **▶️ 看好了，繼續** (or wait 20 seconds): the game's own card follows ([below](#the-card)), with the first night.
5. **The night (🌙), everyone at once.** In person, **every living player gets the same card** — a button per living seat,
   🙅 不選, **✅ 確定** and 👁 身分 — and what a tap does is your role's, said only in your 👁 popup. **Every pick takes two
   taps:** a seat (or 🙅), which you can still change, then **✅ 確定** (green once you have a pick), after which it is final
   (a tap after that gets "你今晚已經確定了"). 👁 keeps up to date: a wolf sees whom the pack picked, the witch whom they
   attacked, the seer what the check showed. In person **everyone must ✅, villagers too** — the night waits for every living
   player, and without timers only the host's ⏭️ would end it; the card says so ("👉 每人都選一個，再按 ✅（看 👁）"):
   - **狼人** (the 狼王 and the 白狼王 too): the kill. The popup shows the pack's picks as they come, ✓ once confirmed
     ("今晚：3→5 號✓、4→5 號、9→未選"). It's decided once **every wolf has confirmed** — the most picked — and **the
     last wolf to confirm can't leave a tie**: their ✅ is refused with a popup naming the tied picks ("你最後確定，會平
     票（3 號、5 號）：改選其中一個再按 ✅"), and joining one of them decides it. 🙅 is 空刀, and a wolf may pick a
     wolf. Under the 不刀 house rule (the wolves must agree), a wolf can only confirm what a packmate already
     confirmed. The pack knows its seats, not which of them is the wolf king or the white wolf king.
   - **預言家:** checks one player; after ✅ the popup says good or wolf (every kind of werewolf is a wolf).
   - **守衛** (10 players, or 自訂): protects one player, themselves too, never the same one two nights running.
   - **女巫:** waits until the wolves have decided — every card then says "🐺 狼人決定了" — then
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
   player with nothing to do until the wolves decided — hers the one screen still open while everyone else's said
   "✅ 已確定". With this house rule the night has two parts **for everyone**: first every living player's pick as
   above — **the witch's is a suspect, like a villager's** — and once the pack has decided, every card turns at the same
   moment, in place and without a buzz (the wait before says "✅ 選好了，繼續看著手機"), into the **second part's two
   questions**: the witch's antidote, then her poison (both every night; a step whose potion she can't use — the antidote
   spent or not usable tonight, the poison on a night she saved or once it's gone — is only a guess, like everyone else's:
   any seat or 🙅, no effect); a guess for anyone else ("猜猜今晚誰被刀了", "你最懷疑誰是狼" — they do nothing). The card's
   first line says where you are — "🌙 第 1 夜・第 2/3 步", then "3 步都好了 ✅" (the owner's check, 2026-10-09) — the same
   words for everyone at that point; 👁 says what your question is. Dawn comes once everyone has answered all three (and
   after the shortest night). Without decoys (online) the house rule doesn't apply.

   Online, only the players who act are asked at night: the wolves, the seer and the guard at once, the witch once the wolves
   have decided. Everyone else's card says "等天亮…".
6. **The sheriff election (⭐, the first day — when 警長 is on, the default).** Dawn doesn't tell the night yet: as at a
   real table, the deaths are told **after the election**, so everyone — the night's dead too, who don't know it yet —
   takes part. Every living player gets the same question, **🙋 上警 / 🙅 不上警**, then ✅ (secret until everyone has
   confirmed; the card says who hasn't decided yet, never what anyone chose). Then:
   - **The candidates speak** in turn, from one of them at random, one way round the table. While anyone speaks, every
     candidate may **🏳️ 退水** (withdraw), then ✅ 確定退水 — out of the race, and **without a vote**. Every card lists who
     runs and who withdrew.
   - **Everyone who never ran votes** (a tap, then ✅): the most voted is sheriff. A tie goes to **one PK** — the tied
     speak again, the same voters vote — and a second tie leaves no sheriff (**警徽流失**); so do no votes at all,
     nobody running, every candidate withdrawing, or everyone running (nobody left to vote). **One candidate** is
     elected at once.
   - Then **dawn** is told, under the election:
     ```
     ⭐ 1 小明 選順序｜第 1 天

     活著 8/9　⭐ 1 小明　💀 4
     ⭐ 1 小明 當選警長
     1 號（2、3）　7 號（4）
     棄票 5、6、8、9
     🌙 昨晚 4 Amy 出局
     ```
   Every card shows the sheriff (⭐ 1 小明). Their powers: **1.5 votes** in the exile vote (and its PK); each day they
   **choose where the speeches start** and **speak last** (歸票); and **the badge**: when the sheriff dies — or, as the
   idiot, shows the card — they **pass it to a living player or tear it up** (🗑️ 撕掉), a pick and ✅, before their
   last words. A revealed idiot can't receive it.
7. **Dawn** is no message of its own: everyone's card says who died, never how (the review tells): "🌙 昨晚 8 阿福 出局", or
   "🌙 昨晚平安夜". It buzzes for whoever is asked something next: a dead player, a speaker. In person, dawn waits for the
   shortest night (20 seconds, plus up to 10 at random) and comes a few seconds after the last ✅, so its timing gives
   nobody away; online it comes with the last move.
8. **Each dead player's step:** every death, one after the other, gets **the same card** — 💀 你出局了, last words
   when the rules give them (the first night's dead, and everyone who dies by vote or by a shot), and a button per
   living seat with **⏭️ 結束**. Anyone may tap a seat, and **💥 帶走 4 號** then stands beside ⏭️ — the same for everyone —
   but only an ability's 💥 does something: the **hunter** (not if poisoned) and the **wolf king** (only when voted out
   or killed by the pack) shoot, and every card says it ("💥 5 Nova（獵人）帶走 4 Pixel"). Anyone else's 💥 gets a popup;
   they tap ⏭️ — and so does a hunter who keeps his gun, who looks like everyone else. A sheriff hands the badge on first.
9. **Speeches (🗣️):** with a sheriff, **they choose**: "➡️ 5 Ken（順時針）" or "⬅️ 3 小王（逆時針）" —
   from beside the lowest-numbered seat that died in the night, or beside the sheriff after a quiet night — and they
   speak last. Without one, clockwise from the seat after the lowest-numbered night death (a random seat after a quiet
   night). The speaker's card says "🗣️ 輪到你發言" with **⏭️ 說完了**; everyone else's, who speaks and who is next
   ("4/8　接著 6、7、8 號"). In person, just talk; online, what the speaker types goes to the table as their speech.
10. **Abilities by day: ⚡ 發動技能** — while the self-destruct or the duel could be used, **every living player's
    card has ⚡ 發動技能** under its other buttons. The button is the same for every role; a tap opens **your own** abilities: a
    werewolf's **💥 自爆**, the knight's **⚔️** per other living player, or why not now (the duel waits for the day's
    speeches, not the election; a duel already used; a table without 自爆) — or "你沒有白天能用的技能" — and
    **↩️ 返回**. 💥 and ⚔️ do what /boom and /duel do. Opening it is logged the same for everyone, but an opened screen
    shows your role to anyone looking at your phone: open it when you mean to use it. The moves can also be typed:
    - **/boom** (a living werewolf, while the day talks or elects its sheriff — not in the exile vote, nor during
      someone's last words): **自爆**. The wolf is out at once, without last words, and **the day ends** — the night
      falls after the dead's steps. A wolf that self-destructs in the election ends it without a sheriff (or, under
      the house rule 競選時自爆：延到隔天, the election resumes the next morning with its candidates; a second one
      loses the badge for good), and the night's deaths are still told first. **The white wolf king** takes one player
      along: his step offers the seats and **💥 帶走**; neither has last words, and a hunter taken still shoots.
    - **/duel 5** (the knight, once a game, during the day's speeches — anyone's, not in the election): a werewolf is
      out — no last words, no shot, not even the wolf king's — and **night falls at once**; anyone else, and **the
      knight is out** (以死謝罪) and the speeches go on.

    Anyone else — or at the wrong moment — gets the same answer ("現在不能自爆：只有活著的狼人，在白天發言或競選警長時可
    以"), so trying it gives nobody away. "/bom" gets "你是要 /boom 嗎？".
11. **The exile vote (🗳️):** like a night pick, two taps — a seat or **🙅 棄票**, which can still change, then **✅ 確定**.
    Once confirmed your card says "✅ 你投 5 Nova", and the others' that it waits for one player fewer (a pick alone shows
    nothing). The last ✅ reveals the vote, and every card shows it seat by seat under the night's deaths; the sheriff's ballot
    counts 1.5, marked ⭐:
    ```
    💀 5 Nova 說遺言｜第 3 天

    活著 6/12　⭐ 10 阿福
    💀 1、2、3、5、8、9
    🌙 昨晚 1 Kiki 出局
    🗳️ 5 Nova 被放逐
    5 號（10⭐、12）　7 號（5、11）
    棄票 6
    ```
    The most voted is out — with last words, and a shot if it's the hunter or the wolf king. **A tie:** the tied
    players speak again (**PK**) and the others vote among them; another tie and nobody is out. **The idiot**, voted
    out, shows the card and stays — but votes no more (🃏 4 白痴 on every card), and hands on the badge if he had it.
12. **Win checks** after every death, in the order the deaths happened (the wolves' kill, then the poison, then a
    shot): the game ends the moment a side has won — before any shot a last wolf exiled would have had.
13. **The end:** the result alone with **▶️ 看復盤**; the review
    (復盤) follows on the press — every role, every night's actions ("🌙 第 1 夜：狼刀 10｜女巫救
    10｜驗 7 = 狼"), each day's election, exile, shots, badge, self-destruct and duel in order, and highlights (the
    seer's finds, the sheriff elected, the sharpest voter, the wolves still standing) — with **▶️ 繼續**, then the
    post-game card (🔁 再來一局, 🎮 換遊戲, 📜 本局紀錄). Nothing moves on by itself: each player goes on with their own
    ▶️, so the table can talk the game over; 👁 on the role card still answers until the next game.

## The card

After the role card the whole game is **one message, always the last one in the chat**, as in
[誰是臥底](spy.md#the-card) and 阿瓦隆: what is asked, who is still in, the day's last three pieces of news with the latest
vote seat by seat, whom the game waits for ("等 2、4 號"; by night nobody is named), until when (⏰), and your buttons. While a
question is open for you, nothing on it moves because of what somebody else does.

- **It buzzes when it asks you something new.** Online, if you tapped or typed in the last 30 seconds, it changes in place
  without a buzz. In person **nightfall buzzes on every living player's phone**, and then no phone does until dawn, but for a
  reminder, which buzzes on all of them again: one phone alone would tell who acts at night.
- **👁 身分** is the popup with your role, **📜 紀錄** every day so far (your buttons stay under it; press it again to go
  back), and **⋯** has 📖 規則 and 🚪 離開, and for the host 🔔 提醒, ⏭️ 跳過等待, 🚪 for a seat that left, and 🏁 結束本局.
- **What you type at the table is deleted by the bot,** so that nothing pushes the card away. Online everyone's words
  stand in one message right above it, whose first lines say who reads what and when: by day the speaker is heard by all, at
  night the wolves only by the pack (🐺) — and what they said is gone from their chats at dawn — and the dead by the dead (👻).

## Settings (⚙️)

A button that ends in `›` opens a page of its own; the others change with a tap. A new table starts with the rules of the
last game of this kind you hosted to its end, online or in person as your last table was.

| Setting | Values | Default |
|---|---|---|
| 🎭 角色 › (roles) | 標準 (the setup for the count, below) · 自訂 — on the same page: the wolves (依人數, or 1–4, the special wolves included), each god in or out (the knight too), and 狼王 · 白狼王, each in place of a plain wolf; the rest are villagers | 標準 |
| ⭐ 警長 (the sheriff) | 選 · 不選 | 選 |
| 👻 上帝視角 (the dead see all) | 關 · 開 — the dead see every role in their 👁 | 開 online, 關 in person |
| ⏱️ 時限 (timers) | 關 · 開 — each on the same page (⏱️ 時限 ›) with **➖ / ➕** (one step; ➖ stops at the shortest time) and **不限時** on the middle button — pressed again, it gives back the time set before (that stage alone untimed; the host's ⏭️ still works): 夜晚 30 s–3 min, 發言 30 s–4 min, 投票 15 s–1 min 30 s, 遺言技能 30 s–2 min. The card counts down the last 10 seconds (10, then every second from 5) | 開 online (1 min · 1 min 30 s · 45 s · 1 min), 關 in person |
| 🌙 夜晚 › 夜晚大家都點 (everyone taps at night) | 開 · 關 — every living player gets the night card | 開 in person, 關 online |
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

- **The card is the same whatever the role:** 💀, ⭐ the sheriff, who shot (and as what), a revealed idiot, the knight who
  duelled, a werewolf that self-destructed or lost a duel, the speaker, who still has to vote.
- **No secret is ever in a message's text:** the role, the pack, the picks, the seer's result, the attacked player
  are in the 👁 popup, which closes on OK. Role cards have `protect_content` (no forwarding).
- **In person every night screen is the same:** the same card for every living player, with ✅ green by the seat's own pick
  only, the same toasts ("✅ 已選", "✅ 已確定") and the same changes at the same moments; a tap after ✅ gets the same
  popup whatever the role; the witch's turn comes in place, without a buzz. One thing differs in a night of one part:
  after her ✅ on 🙅 to the antidote, the witch's card asks for a pick again (the poison), where everyone else's says
  "✅ 已確定" — someone watching her screen at that moment could tell.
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
  at a death step is "seat 5 → Aimed" for anyone; the host's 🔔 at night logs no count. With 夜晚大家都點 off (online), only the players who act have a question at
  night, so the owner reading the logs could tell which people acted at night: **at a table the owner plays at online
  with other people, turn 🌙 夜晚大家都點 on** (the owner's decision, Q19 — off stays the online default). An AI
  player's night leaves no line at all, on or off: what the log says of the AI players' night comes at the game's end.

## Commands at a Werewolf table

`/role` (the role card again) · **📜 紀錄** on the card, 📜 本局紀錄 on the review and the post-game card (every vote,
seat by seat, and who died each night; after the game, every role and every night's actions too — `/history` is
retired) · `/table` (the card again, at the bottom) · `/rules` · `/leave`; and the
two typed moves, **/boom** (a werewolf's self-destruct) and **/duel <seat>** (the knight's duel) — also behind
**⚡ 發動技能** on your card by day. Every other move is a button: typed text is no move (the owner's live check) — online it
is table talk. 🏁 behind the host's ⋯ ends a game early (it asks on the card itself: 🏁 確定結束 or 取消).

## Deadlines, 🔔 and ⏭️

- **With ⏱️ on** (online, by default), the card ends with the time a question closes ("⏰ 12:01:20") and counts its last ten
  seconds; the night's, the election's deciding and the votes' come again halfway (they buzz), a speech, a dead player's
  step, the badge and the sheriff's choice don't. At a deadline:
  - **the night:** a pick made but not confirmed stands (the seer's check is made; the witch's answer taken — a save,
    or a poison if she was on that question — and her night ends there); no pick, no move; the wolves' kill is decided
    from the picks that are in (a tie: no kill); the witch's turn then gets time of its own (half the night's, 15 s
    at least);
  - **the election's deciding:** a choice made stands; no choice is not running;
  - **a vote** (the exile's or the sheriff's): a pick not confirmed counts, a missing vote is an abstention, and the
    card says both ("⏰ 3 沒按 ✅", "⏰ 12 沒投");
  - **a speech** ends; **a dead player's step** ends — a hunter who had aimed shoots; **the badge** goes where the
    sheriff picked, else it is torn up; **the sheriff's choice** of the order is clockwise.
- **The host's ⋯** has **🔔 提醒** (the players the game waits for get their card again, with a buzz; in person at night every
  living player does) and **⏭️ 跳過等待** (the same defaults, now, after a question on the card — never a name), in person or
  online. **At night** (Q21) both are there all night, whoever has moved — **🔔** answers "🔔
  已提醒還沒確定的玩家" with no number — and **⏭️ waits**: the shortest night plus 30 seconds (online, 30 seconds), or 20
  seconds after a 🔔; before that its popup says how long. Then it does what a deadline does, as its question says: a
  pick made but not confirmed stands, no pick is no move, and if the wolves hadn't decided, their picks so far decide
  and **the witch then still gets her turn** (another ⏭️, or her answer, ends it). At dawn every card says so
  ("🌙 昨晚平安夜（⏭️ 房主略過）"), naming nobody. A ⏭️ when nobody is left to
  skip looks the same and does nothing.

## When something goes wrong

- **Someone leaves mid-game** (`/leave` asks first): their seat shows 🚪 and the game goes on — whenever it waits only
  for seats that left, their defaults apply at once. The seat stays alive until **the host takes it out**: the host's
  ⋯ has **🚪 讓 3 號 小王 出局**, and after a question the seat is out — like a death, but without last words or an
  ability; its role is told at the end, a sheriff's badge is lost, and every card says "🚪 3 小王 離開，算出局". The game checks who wins,
  and goes on without the seat: its night move, its speech, its vote (a ballot for it is cast again), its candidacy. A player who left gets no result in the statistics, win or loss.
- **Someone blocked the bot**: the seat shows 📵 and the host is told; the game waits for its deadline, or the host's
  ⏭️.
- **The host went quiet** (nothing from them for 10 minutes): everyone else's ⋯ offers **👑 接手房主**.
- **The bot restarted**: nothing is lost — a night carries on where it was, an election too, and every card says
  "🔄 已恢復".
- **A stale button** answers "這個按鈕已過期"; `/table` brings the card back to the bottom.

## Online: talking

At an **online** table what you type goes where the game says, as a line in the one message above the card ("3 小王：……",
your own lines too): silent, at most one a second each, never stored. The message's first lines say it too: "💬
輪到你發言時打字，大家都看得到", "🐺 夜裡狼人打字，只有狼隊友看得到".

- **At night** the wolves talk among themselves (🐺 before each line); nobody else hears it, and at dawn it leaves their
  chats (after a restart in the middle of a night, that night's stays).
- **By day** only the speaker's text goes to the table, as their speech — a candidate's in the election too — and a dead
  player's at their step, as last words.
- **The dead** talk among themselves (👻).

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
  "🐺 狼人決定了" (or the night's second part).
- **Your vote shows on your card until the reveal** ("✅ 你投 5 Nova"): lay the phone down after voting.

## Statistics

Every finished game counts (fake players never do). **`/stats`** has a Werewolf line — games and win rate per side,
and the seer's finds; **`/stats 狼人殺`** the whole card: every role you played with its win rate, the days you
survived on average, the first nights you didn't survive, the sheriff's badge (how often you held it, were elected, and
won with it), your exile votes as good and how many hit a wolf, the times you were exiled as good, and each role's
numbers — the seer's checks, the witch's saves and poisons, the guard's blocked kills, the hunter's shots, the
knight's duels, the wolf king's shots and the white wolf king's takes, your self-destructs — and how often your night
"suspect" was a wolf. **`/top 狼人殺`** ranks, by win rate, you and the people you have played with who have five games
or more.
