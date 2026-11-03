# Boardless — docs

**Boardless / 免帶桌遊** (`@BoardlessBot`) is a Telegram bot for party and social-deduction board games — 阿瓦隆
(Avalon), 狼人殺 (Werewolf) and 誰是臥底 (Who's the Spy) — played in person or online, entirely in private chats.
The bot deals roles, keeps every secret, runs the votes, acts as the 主持人 and records statistics.

This folder is the **task-oriented guide** for running and developing the bot. For *why* things are the way they
are, read the design analysis; for the contributor rules, [`../AGENTS.md`](../AGENTS.md) (and
[`../CLAUDE.md`](../CLAUDE.md) for Claude Code).

## Start here

| I want to… | Read |
|---|---|
| Set up the test bot and run Boardless on my PC | [development.md](development.md) |
| Deploy to the Docker container, check it, roll back | [deployment.md](deployment.md) |
| Know every environment variable and its default | [configuration.md](configuration.md) |
| Add role pictures (角色圖) — a folder per role — or replace the placeholders | [role-art.md](role-art.md) (畫圖的人：[繁體中文](role-art.zh-TW.md)) |
| Hand a new player one page (繁體中文): joining, 👁, `/table`, the end, `/stats`, anti-peek | [players.zh-TW.md](players.zh-TW.md) (玩家指南) |
| Host an Avalon table: the flow, the settings, who knows what | [games/avalon.md](games/avalon.md) |
| Host a Werewolf table: the night, the day, the house rules | [games/werewolf.md](games/werewolf.md) |
| Host a 誰是臥底 table: the words, the rounds, the vote, the 白板 | [games/spy.md](games/spy.md) |
| Play a test table alone (fake players), or simulate ten players in the console | [development.md](development.md#playing-a-test-table) |
| Run the tests, or understand CI | [development.md](development.md#tests) |

## Where the project is

**P0 (foundations) and P1 (tables and the game framework) are done**, P1 checked live on the test bot: players open a
table with `/new`, friends join with the code or an invite link, the host arranges seats and settings on the live
lobby card and starts; every seat gets its role card, a pinned board and its prompts, a restart resumes games in
flight, and the owner can fill seats with fake players or simulate ten players at once in the console.

**P2 brings 阿瓦隆 (Avalon), the first real game**, in every profile ([how it plays](games/avalon.md)): role cards that
tell each role what it knows, team picks by tap or typed seat numbers, votes revealed seat by seat, identical quest
prompts with Fail cards never attributed, the assassination, the review and the vote track (📜 本局紀錄; `/history` until its retirement). It is built
and tested, and has been played live on the test bot (5 to 10 players, across a restart); `/lang` switches a player between 繁體中文
and English, and the results show in messages edited in place (since P3's live checks the last vote, with every quest on the
board); `v0.1.0-alpha.1` is tagged for one
in-person game with friends.

**P3 completes Avalon** (`v0.1.0-alpha.2`; played by six friends in person on the production bot, online table
talk still to play): the Lady of the Lake; deadlines on every stage — on by default
online — with a reminder halfway and the defaults said aloud; the host's 🔔 and ⏭️; a game that goes on when someone
leaves, and a quiet host who can be replaced; table talk at online tables (the evil team's own channel during the
assassination); `/stats` and `/top`; nightly backups and the owner's `/admin` ([deployment](deployment.md)).

**P4 brings 狼人殺 (Werewolf), with the bot as 主持人** ([how it plays](games/werewolf.md)), merged (PR #15): 6–12
players with the standard setups or a custom pick, the house rules groups disagree on as settings, a night played all
at once (in person, the same night prompt for every living player, each pick confirmed with ✅), dawn, each death's
step with the hunter's shot, speeches round the table, the exile vote with a PK and the idiot — each day in one
section edited in place — the review and the statistics. The owner's first live check on the test bot (six to twelve
seats with fake players) brought the ✅ and the day section; `v0.1.0-alpha.3` is tagged. Still to come from it:
online play and one real game.

**P5 completes Werewolf** ([how it plays](games/werewolf.md)), merged (PR #17): the sheriff (警長) — elected on the
first day before the night's deaths are told, 1.5 votes, the order of each day's speeches, the badge passed or torn —
a werewolf's self-destruct and the knight's duel, behind **⚡ 發動技能** (the same button for everyone by day; it opens
your own abilities) or typed (`/boom`, `/duel 5`), so no role-only button ever shows, and three advanced roles under
自訂: 狼王, 白狼王 and 騎士. `v0.1.0-alpha.4` is tagged and runs on `@BoardlessBot`.

**The review's fixes are merged** (`fix/p5-review`, PR #19, 2026-10-06) after
[the review of both games](../.tasks/analysis/20261002_party-game-telegram-bot/14_review-before-p6.md): no grey
buttons, a confirmed night pick off the screen, refusals worded alike in person, the host's 🔔/⏭️ at night with a
grace, no typed votes online, a seat that leaves recorded (Werewolf's host takes it out with 🚪; Avalon's evil team
names Merlin for a departed Assassin) and left out of the statistics, self-votes a house rule. Each game's guide
lists what remains ([Avalon](games/avalon.md#known-issues-2026-10-06),
[Werewolf](games/werewolf.md#known-issues-2026-10-06)). **The first live check with two real accounts** (the
evening of 2026-10-06, [15](../.tasks/analysis/20261002_party-game-telegram-bot/15_two-account-live-check.md)) found
three bugs — above all, a dying player's 👁 showed every role during their own last words at a 上帝視角 table — and five
requests the owner decided (Q27–Q31). **All of it is built on `feat/live-check-2`**: the fixes; Werewolf's two-part
night (🌙 夜晚兩段, on in person); the game record as a button on the review (`/history` unlisted); timers with ➖ / ➕ and
不限時, and a countdown in their last 10 seconds; art styles (since replaced by a folder of pictures per role:
[role-art.md](role-art.md)). It runs on `@BoardlessBot` since 2026-10-13 (with
`feat/role-images`' build); before that, 👻 上帝視角 had to stay off. It is merged and the owner checked it on the test bot (2026-10-09): three small changes followed
(a timer's middle button sets 不限時 and gives the time before back, a countdown tick at 4 s, the two-part night's
steps said plainly), and friends played it in person (2026-10-11): from it, the witch's steps she can't use became
guesses (Q33), 🏁 asks on the message it was pressed on, and the end waits for each player's ▶️ —
checked on the test bot (an art style comes with the next PR). **Role pictures** followed — a folder of pictures per
role ([role-art.md](role-art.md)) — merged (PR #24) and tagged `v0.1.0-alpha.5`. **Then P6, 誰是臥底 (Who's the
Spy)** ([how it plays](games/spy.md)): **6a is built** on `feat/p6a-spy` — everyone gets a word, nobody is told their
side, descriptions round the table (out loud in person, typed and relayed online), the vote with a PK, the 白板 and its
guess, from a word list of 234 pairs written for the bot, with 👍/👎 after each game — merged (PR #25) and on
`@BoardlessBot` since 2026-10-15. **6b is built** on `feat/p6b-llm-words`: more pairs from the owner's two local LLM
servers (a primary and a fallback), written in the background, checked and reviewed before any table gets them, and
custom themes (🎨 自訂主題: 京都旅行, 哈利波特…) — [the words](games/spy.md#the-words); keys in
[configuration](configuration.md). Both were checked live and played by the friends on `@BoardlessBot` — ten of them
online — and `v0.1.0-alpha.6` is tagged.

**P7 hardened it for the first release**: [staging](deployment.md#rehearse-on-staging-first) (the prod image on the
test bot, where every release is rehearsed), [an external heartbeat](deployment.md#the-external-heartbeat), Telegram's
errors by kind on `/health`, a game's quest cards erased when it ends mid-quest, `/history` removed, an audit of every
log line, a load test (ten tables at once) and [a players' guide](players.zh-TW.md). **`v0.1.0`, the first release, is
the whole plan** (P0–P7): [its release notes](release-notes/v0.1.0.md). **The `0.2.0` cycle is open** (2026-11-03):
the console retired, the repository restructured for two contributors, then AI players a host can seat at an online
table ([its plan](../.tasks/analysis/20261103_restructure-and-ai-players/09_implementation-plan.md)).
[The plan](../.tasks/analysis/20261002_party-game-telegram-bot/12_implementation-plan.md) tracks every phase.

## Releases

Newest first; per-change detail is in [`../CHANGELOG.md`](../CHANGELOG.md).

- [**v0.1.0**](release-notes/v0.1.0.md) — 2026-11-02, the first release: 阿瓦隆, 狼人殺 and 誰是臥底, in person or
  online, with statistics, role pictures and the operations to run it. The whole plan (P0–P7); it rolls up the
  pre-releases `v0.1.0-alpha.1` (Avalon, P2), `-alpha.2` (Avalon complete, P3), `-alpha.3` (Werewolf, P4), `-alpha.4`
  (Werewolf complete, P5), `-alpha.5` (the role pictures, between P5 and P6) and `-alpha.6` (誰是臥底, P6).

Each tagged build can be redeployed by name ([deployment](deployment.md#deploy-a-tagged-build-by-name)). The next
cycle, `0.2.0`, opens with its own pull request.

## Design analysis (rationale)

[`../.tasks/analysis/20261002_party-game-telegram-bot/`](../.tasks/analysis/20261002_party-game-telegram-bot/00_overview.md)
— read `00_overview.md` first; the architecture is `03`, the plan `12`, every decision `11 §2`.

## The one thing to internalise

**A secret reaches a chat only through what that seat may see.** Roles, quest cards, night actions and words live in
each player's private chat and nowhere else; every message is rendered from a per-seat view, never from the raw game
state, and what sits on a pinned board is public — a seat's own secret is in its 👁 popup, never in a message's
text. Around that:
identity is the Telegram user id, never a typed name, and a bot token never leaves its git-ignored `.env` file.
