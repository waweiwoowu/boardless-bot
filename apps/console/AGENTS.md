# apps/console — AGENTS.md

A **dev-only** multi-seat simulator over the bot's core. Read the root [`AGENTS.md`](../../AGENTS.md) first; how to use
it is in [`docs/development.md`](../../docs/development.md#the-console).

## What it is / isn't

- It drives the bot's own grammY-free core through the `bot/lib` barrel — the same app router, tables, runtime and
  outbox — with the memory transport for chats, an in-memory database and a `ManualScheduler` clock that only moves
  with `:wait`. Ten simulated players (player 1 is the owner, so `/dev` works); Amy, Ken and Lulu use English clients.
- It is **not shipped**: no `build` script (`pnpm build` skips it), excluded from the Docker build context; `typecheck`
  and `test` include it. It never talks to Telegram, so it can run while the dev bot runs.

## Invariants

- **Dev-only guard:** `assertDevStack` refuses to start unless `APP_ENV=dev`. Never relax it: the console turns the
  dev tools on and seats simulated players.
- **Don't re-implement the bot:** a typed line goes to `app.text`, a tap to `app.press`, `:restart` builds a new core
  on the same store and transport and calls `runner.recover` — exactly what a real restart does. A behaviour that
  differs between the console and Telegram is a bug in one of them.
- **Scripted runs are deterministic:** fixed seeds (`console-1`, …), table codes (1000, 1001, …), the clock
  (2026-10-02 12:00 Taipei) and an outbox that delivers at once in a fixed order. Nothing printed may depend on
  wall-clock time or randomness, or the golden transcripts flake.

## Golden transcripts

`test/scripts/*.txt` play through `runScript` and must match `test/golden/*.out` byte for byte: every message, edit,
pin and log line every player got. Twelve so far: a whole five-player Avalon game (`avalon-5p`), ten seats with fake
players (`avalon-10p`), an online seven-seat game with the Lady of the Lake and the timers — a reminder and a
deadline's default included, time moved with `:wait` (`avalon-7p-online`, P3) — Werewolf at nine seats in person,
the owner against eight fakes (`werewolf-9p`, P4), and at twelve online, four console players and eight fakes
(`werewolf-12p-online`, P4; both re-recorded after the live checks: ✅ on night picks and votes, the day section, no
typed moves — and both turn P5's sheriff and self-destruct off in ⚙️, so they stay the core game), Werewolf at twelve
in person with the sheriff and the advanced roles (`werewolf-12p-sheriff`, P5: the election and its PK before the
first dawn, a duel, a self-destruct and its take, the badge twice, 1.5 votes, the sheriff's order on an English
client), Werewolf at six in person with the two-part night (`werewolf-6p-two-part`, the two-account live check's Q27:
the witch's suspect, the pack's decision opening everyone's second part, her antidote and her poison's 🙅), Werewolf at
six with the owner's dev tools (`werewolf-6p-dev-tools`, 16: 🧪's menu pins 女巫, sets 🛡️ 盾 and turns 🔮 on; the seed
that makes the owner a wolf deals them the witch; the fakes' roles under the owner's board; 🛡️ on every board, 矛盾's
buttons on the owner's — 關 and 🛡️ 盾 printed in full while they bring their vote button back and take it away; on day
2 🔱 矛, and every fake ballot gets the owner voted out), 誰是臥底 at six seats in person (`spy-6p`, P6a: ⚙️'s category
stepper, 🔮 on, a civilian out, a PK tied twice, the spy caught in a PK, the post-game 👍) and online (`spy-6p-online`:
two console players, descriptions typed and relayed in the round's section, one with the word refused, the vote's table
talk) — and the toy game's two. A long script prints edits one line each (`:edits off`) where the
full boards add nothing, and in full where they matter (a restart, the final boards). After an intended change: `UPDATE_GOLDEN=1 pnpm --filter console test`, then
review the diff like code. A missing golden file is written on a local run, and fails in CI.

## Gotchas

- `.bat` files must be **CRLF** (`scripts\console.bat`); `.gitattributes` enforces it.
- No `tsx watch`: a restart would drop the session.
- The console runs the games **built**: after changing a game's UI, `pnpm build` (or `scripts\console.bat`) before
  the transcripts show it.
- **After `:tap 開始` every chat is on its role card** (the intro): `:tap 看好了` lines up the current player,
  `:wait 20` everyone — until then `:tap 1` presses the card's 👁, not the prompt.
- **At a game's end every chat is on the result** (the outro): `:tap 看復盤` (`See the review` for English clients)
  for the review, then `:tap 繼續` (`Continue`) for the post-game card — no timer (the owner's check, 2026-10-11), so
  each console player taps their own (`:as 2` first); a chat nobody taps stays on the result until a rematch.
- A picture prints as `🖼 roles/merlin (blurred)` — its asset id, never its file path (which differs per machine).
- **A Werewolf night pick takes two taps:** the seat, then `:tap ✅ 確定` (`✅ Confirm` for English clients). Fake
  wolves (and `:auto` players) follow the latest pick of a packmate and confirm once every wolf has picked, so the
  current player leads the pack — whatever the fakes picked first. **So does a vote** (and the witch's answer to
  each of her two questions), and typed text is no move: `5` or `說完了` is not a vote nor the end of a speech.
- **Fake votes are random** (seeded): a rule change that adds or moves a fake's move — a pick, then ✅ — sends a
  scripted game another way. Steer with the console player's own votes (one vote breaks a tie) and the pack's kill,
  and re-read the whole course before trusting the comments.
- **A Werewolf night in person ends on its own clock:** the shortest night (20 s plus up to 10 at random, drawn at
  nightfall) counts from the night's start — and the first night starts after the intro's 20 s — so a script waits
  `:wait 60` for dawn; on a last night `:wait 30` (dawn comes within 30 s of nightfall), or the outro's 20 s pass too
  and its ▶️ is gone. Online there is no wait: dawn comes with the last move.
- **Werewolf's day section** prints one line per edit with `:edits off`; `/table` sends it again, in full.
- **Table talk is one message a second per player:** a speech typed right after another relayed line gets "慢一點";
  `:wait 1` first. Fake players type nothing, so a script needs a second console player to show a channel.
- **Ten console players make a long transcript** (every chat's edits): a Werewolf script uses four players and fakes
  for the rest, and `:auto on` lets the other three play their turns.
- `:tap` takes the rest of the line: `:tap 2 阿華` is a label with a space in it, `:tap 2` the second button.
- **Typed game commands** (`/boom`, `/duel 5`) are typed as the current player: `:as 3` first to play the knight's
  duel from a console player's seat. `:as` itself doesn't move anyone; the next command settles, and the `:auto`
  players (everyone but the current one) act then — `:auto off` keeps a speech from ending while the knight duels, and
  keeps a console player's night pick their own. To play a fake's seat (the white wolf king's `/boom`), the owner uses
  the bot's own `/dev as 9` (seat 1 plays on as a fake) — before the day that seat should speak first.
- **⚡ 發動技能 is an event:** `:tap 發動技能` then `:tap ⚔️ 12` (or `:tap 💥`) plays the same move as `/duel 12`
  (or `/boom`), but opening ⚡ appends `AbilityOpened`, so every later fake move draws differently and the course
  changes. `werewolf-12p-sheriff` types its duel and self-destruct to keep its reviewed course; the bot's tests press ⚡.
- **The two-part night is on by default in person (Q27):** `werewolf-9p` and `werewolf-12p-sheriff` turn it off in ⚙️
  (`:tap 夜晚兩段`) to keep their reviewed course; `werewolf-6p-two-part` plays it — the owner leads the pack's first
  part, then `/dev as 4` (the witch) before the pack decides, to show her two questions. A console player in a two-part
  night answers three times (the pick, then two questions), each a tap and `:tap ✅ 確定`.
- **The sheriff is on by default (P5):** a script for the core game turns it (⭐ 警長) and 狼人自爆 off in ⚙️; with it
  on, the first dawn opens the election (`:tap 上警` / `:tap 不上警`, then ✅) before the night is told.
- **誰是臥底 online: whatever the speaker types is the description** (Q26) — a console player chatting on their turn
  describes; `:as` to the speaker first. Fake speakers say a line that fits any word at once, and fake voters vote the
  moment the vote opens, so a console player's vote comes last and can break a tie. The pair comes from the static list
  in the in-memory database, drawn from the game's seed (`content`): a script that changes the category or the
  difficulty changes the words.
- **Player 1 is the owner with the dev tools on**, so at 阿瓦隆 and 狼人殺 their lobby card ends with **🧪 開發工具** (a
  last row: the buttons above keep their numbers; the toy game has none). `/dev role …`, `/dev shield …`,
  `/dev spear …` and `/dev god …` work as on the bot; a pin or 矛盾 changes a scripted game's course from the deal on
  (a spear set mid-game, from the fakes' next moves), 🔮 only adds lines to the owner's board (16).
