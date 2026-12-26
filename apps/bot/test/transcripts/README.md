# Golden transcripts

Each script in `scripts/` plays a table through the bot's own core — the app router, tables, runtime and outbox, with
the memory transport for chats, an in-memory database and a clock that only moves with `:wait` — and everything it
prints must match `golden/<script>.out` byte for byte: every message, edit, pin and log line every player got. They are
the only test that shows a whole game as each player saw it, and they have caught leaks the views' tests didn't (P1's
toy game showed its oracle the lucky number on the board).

```bash
pnpm --filter bot exec vitest run test/transcripts.test.ts                   # play them
UPDATE_GOLDEN=1 pnpm --filter bot exec vitest run test/transcripts.test.ts   # rewrite them after an intended change
```

After a rewrite, **review the diff like code**: it is every message every player got. A missing `.out` file is written
on a local run and fails in `land check` and in CI. The runner is
[`../helpers/transcript.ts`](../helpers/transcript.ts); the test is
[`../transcripts.test.ts`](../transcripts.test.ts). They ran in `apps/console`, the dev-only simulator, until 0.2.0
retired it ([20261103 02](../../../../.tasks/analysis/20261103_restructure-and-ai-players/02_console-retirement.md)):
a comment in a script that says "console player" means one of the script's players.

## The scripts

Ten players, one private chat each: 1 小明 (the owner, with the dev tools on), 2 阿華, 3 小王, 4 Amy, 5 Ken, 6 小美, 7 大雄,
8 Lulu, 9 阿土, 10 Momo — Amy, Ken and Lulu on English clients. A line is what the current player types (`/new`,
`/join 1000`, `1`, `/dev fake 4`), a comment (`#`), or a meta-command:

| Meta-command | What it does |
|---|---|
| `:as <n\|name>` | act as another player |
| `:new <game> [n]` | the current player opens a table; players 2…n join it |
| `:join <code> [n]` | the next n players not seated join the table (default 1) |
| `:tap <n>` · `:tap <msg>.<n>` · `:tap <label>` | button n of your newest message with buttons (or of message #msg), or the newest button whose label contains the text (spaces allowed) |
| `:auto [on\|off]` | everyone but you plays their turns (the game's `autoplay`) |
| `:views` | every seat's board at your table, fake players' too (at a game on a card only an AI seat reads it) |
| `:wait <seconds>` | let time pass (deadlines fire) |
| `:restart` | the bot restarts on the same database and chats: open games are recovered |
| `:edits [on\|off]` | print edits in full (default) or one line each |
| `:ai steady` | before any table: the bot starts again with an AI service, the tests' stub as a steady player (`test/helpers/ai-stub.ts`); from then on `:wait` moves the clock timer by timer, so an answer lands at its think time (N6b) |

**Deterministic:** fixed seeds (`console-1`, …: the names they were recorded with), table codes (1000, 1001, …), the
clock (2026-10-02 12:00 Taipei) and an outbox that delivers at once in a fixed order. Nothing printed may depend on
wall-clock time or randomness, or the transcripts flake.

| Script | What it plays |
|---|---|
| `avalon-5p` | a whole five-player 阿瓦隆 game, on one card (0.3.0's U4) |
| `avalon-10p` | ten seats with fake players |
| `avalon-7p-online` | online, seven seats, the Lady of the Lake and the timers — a reminder and a deadline's default (P3) |
| `werewolf-9p` | 狼人殺 at nine seats in person, on one card as in every 狼人殺 script (0.3.0's U5), the owner against eight fakes (P4) |
| `werewolf-12p-online` | twelve online, four script players and eight fakes (P4) |
| `werewolf-12p-sheriff` | twelve in person with the sheriff and the advanced roles: the election and its PK before the first dawn, a duel, a self-destruct and its take, the badge twice, 1.5 votes, the sheriff's order on an English client (P5) |
| `werewolf-6p-two-part` | six with the two-part night (Q27): the witch's suspect, the pack's decision opening everyone's second part, her antidote and her poison's 🙅 |
| `werewolf-6p-dev-tools` | six with the owner's dev tools (16): 🧪 pins 女巫, 🛡️ 盾, 🔮; on day 2 🔱 矛 |
| `spy-6p` | 誰是臥底 at six in person, on one card (0.3.0's U3): the category stepper, 🔮 on ⋯, 📜, a civilian out, a PK tied twice, the spy caught in a PK, 👍 (P6a) |
| `spy-6p-online` | online, on one card with the talk above it: descriptions typed and then deleted, one refused for its word, the vote's table talk |
| `spy-6p-online-ai` | online with four AI players (N6b): seated by 🤖 補到 6 人, their descriptions and votes, table talk as their news, `/admin`'s results by role |
| `change-game-6p-online-ai` | 🎮 換遊戲: the same table online with four AI players plays 誰是臥底 to its end, then 狼人殺 and 阿瓦隆, each ended early, goes back to 誰是臥底 with its host's rules, and answers `/new` both ways (0.3.0's U1) |
| `toy-3p`, `toy-fakes` | the dev-only toy game: the framework, a restart mid-round, fake players |

`werewolf-9p` and `werewolf-12p-online` turn P5's sheriff and self-destruct off in ⚙️, so they stay the core game.

## Writing one

- A long script prints edits one line each (`:edits off`) where the full boards add nothing, and in full where they
  matter (a restart, the final boards).
- **After `:tap 開始` every chat is on its role card** (the intro): `:tap 看好了` lines up the current player, `:wait 20`
  everyone — until then `:tap 1` presses the card's 👁, not the prompt.
- **At a game's end every chat is on the result** (the outro): `:tap 看復盤` (`See the review` on an English client) for
  the review, then `:tap 繼續` (`Continue`) for the post-game card — no timer, so each player taps their own (`:as 2`
  first); a chat nobody taps stays on the result until a rematch.
- A picture prints as `🖼 roles/merlin (blurred)` — its asset id, never its path (which differs per machine).
- **A Werewolf night pick takes two taps:** the seat, then `:tap ✅ 確定` (`✅ Confirm`). Fake wolves (and `:auto`
  players) follow the latest pick of a packmate and confirm once every wolf has picked, so the current player leads the
  pack. **So does a vote** (and the witch's answer to each of her questions), and typed text is no move: `5` or `說完了`
  is not a vote nor the end of a speech.
- **Fake votes are random** (seeded): a rule change that adds or moves a fake's move sends a script another way. Steer
  with the script player's own votes (one vote breaks a tie) and the pack's kill, and re-read the whole course before
  trusting the comments.
- **A Werewolf night in person ends on its own clock:** the shortest night (20 s plus up to 10 at random, drawn at
  nightfall) counts from the night's start — the first night after the intro's 20 s — so a script waits `:wait 60` for
  dawn; on a last night `:wait 30`. Online there is no wait: dawn comes with the last move.
- **Werewolf's day section** prints one line per edit with `:edits off`; `/table` sends it again, in full.
- **Table talk is one message a second per player:** a speech typed right after another relayed line gets "慢一點";
  `:wait 1` first. Fake players type nothing, so a channel needs a second script player.
- **Ten script players make a long transcript** (every chat's edits): a Werewolf script uses four and fakes for the
  rest, and `:auto on` lets the other three play their turns.
- **A tap that finds no button fails the test:** the script has lost its game, most often because an AI seat's think time
  moved (it is drawn from the game's step, so a seat change more or less before the start moves it). Give the `:wait`
  before it more room.
- **What a player types can be deleted** (a game on a card, 0.3.0's U3): `🗑` with the text itself, not a number; typed
  messages have no number, so they change nobody else's.
- **On a card a player's name has no 號, 🎲 or 🤖** (`:tap 3 小美`); 👁 is `:tap 身分`, the record `:tap 紀錄` (again to
  close it), and what the host's board had is behind `:tap ⋯`.
- `:tap` takes the rest of the line: `:tap 2 阿華` is a label with a space in it, `:tap 2` the second button.
- **Typed game commands** (`/boom`, `/duel 5`) are typed as the current player: `:as 3` first. `:as` itself moves
  nobody; the next command settles, and the `:auto` players act then — `:auto off` keeps a speech from ending while the
  knight duels. To play a fake's seat, the owner uses the bot's `/dev as 9` before the day that seat speaks first.
- **⚡ 發動技能 is an event:** `:tap 發動技能` then `:tap ⚔️ 12` plays the same move as `/duel 12`, but opening ⚡ appends
  `AbilityOpened`, so every later fake move draws differently. `werewolf-12p-sheriff` types its duel and self-destruct
  to keep its reviewed course.
- **The two-part night is on by default in person (Q27):** `werewolf-9p` and `werewolf-12p-sheriff` turn it off in ⚙️
  (`:tap 夜晚兩段`); a script player in a two-part night answers three times, each a tap and `:tap ✅ 確定`.
- **The sheriff is on by default (P5):** a script for the core game turns it (⭐ 警長) and 狼人自爆 off in ⚙️.
- **誰是臥底 online: whatever the speaker types is the description** (Q26): `:as` to the speaker first. Fake speakers
  describe at once and fake voters vote the moment the vote opens, so a script player's vote comes last. The pair comes
  from the static list, drawn from the game's seed: a change of category or difficulty changes the words.
- **Player 1 is the owner with the dev tools on**, so at 阿瓦隆 and 狼人殺 their lobby card ends with **🧪 開發工具** (a
  last row: the buttons above keep their numbers). A pin or 矛盾 changes a script's course from the deal on; 🔮 only adds
  lines to the owner's board.
