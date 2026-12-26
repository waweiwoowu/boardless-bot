# History

How Boardless got to `v0.3.0`, phase by phase, and there this account ends: from then on the pull requests, the changelog
and the release notes tell the story. It is the account `CLAUDE.md` kept as its status paragraph from P0 to the 0.2.0
cycle (moved here in 0.2.0's N2, its words unchanged but for the paragraph breaks and the links). Nothing imports this
file, and it says what was, not what is: that is [status.md](status.md). Each phase's detail, its
decisions and its live checks are in the analysis folders it links to, as they were at `v0.3.0`
([where they went](../AGENTS.md#numbers-in-comments)); per-change detail is in [`CHANGELOG.md`](../CHANGELOG.md), each
release's summary in [release-notes/](release-notes/).

`AGENTS.md` and `docs/README.md` told the same story more briefly until N2; their versions are in git's history
(`git show 212d7f8:AGENTS.md`, `git show 212d7f8:docs/README.md`).

## P0 and P1: foundations, tables and the framework (2026-10-02)

**Status: P0 (foundations) and P1 (tables, the lobby and the game framework) are done (2026-10-02)** — tables with
4-digit codes and the live lobby card, the synchronous dispatch pipeline and the outbox, deadlines, restart recovery,
schema v2, the dev-only toy game, fake players and the multi-seat console. P1 is merged into `main` (PR #3) and passed
the owner's live run on `@BoardlessTestBot` (a table from `/new` to close, with fake players and a restart mid-game).

The first `@BoardlessBot` token was pasted into a chat on 2026-10-02; the owner **revoked** it the same day, and only
the new one went into `.env.production` (moved here from `CLAUDE.md`'s environment notes in N2).

P1's toy game put a seat's own secret, its oracle, on its pinned board until a golden transcript showed it: the board
is public (the root guide's rule; moved here in the guides audit's G5).

The bootstrap commit (`d73d22c`: `CLAUDE.md`, `.gitignore`, the analysis folder) was the one commit made directly on
`main`; everything since landed through a branch (moved here from `CLAUDE.md` in the guides audit's G4).

## P2: 阿瓦隆, the Avalon MVP (2026-10-03)

**P2 (阿瓦隆, the Avalon MVP) is merged** (PR #5, 2026-10-03): `packages/game-avalon` (rules, views, screens; quest cards
never attributed), offered in every profile, with `/role`, `/history` and 📜, the contract's P2 additions, updates from
bot accounts dropped, and two Avalon golden transcripts — 374 tests green and the image checked. Live (2026-10-03):
5-, 10-, 8- and 6-player games on `@BoardlessTestBot` from the owner's phone with fake players, a restart mid-game,
and the first prod deployment. Since then: typed English votes read, `/lang` (繁體中文 / English / follow Telegram, in
`users.lang`; a whole game played in 繁體中文 through it), and clearer screens — blank lines, Avalon's vote and quest
**sections** edited in place instead of a message per result, finished prompts deleted (checked live), and a `/table`
hint wherever typing splits them; a `/rules` picker; public tables listed by `/join` without a code (schema v3).
**`v0.1.0-alpha.1` is tagged** (`d08020e`) for the friends' in-person test.

## P3: Avalon complete (2026-10-03)

**P3 (Avalon complete) is merged** (PR #10, 2026-10-03): the Lady of the Lake, deadlines with a halfway reminder and
announced defaults (on by default online), the host's 🔔 and ⏭️, a game that goes on without a seat that left and a
quiet host who can be replaced, table talk at online tables with Avalon's evil channel, `/stats` and `/top` (and `pnpm
stats:rebuild`), nightly backups (`BACKUP_KEEP_DAYS`) and the owner's `/admin` with maintenance mode — 445 tests
green, no schema change ([12
P3](https://github.com/waweiwoowu/boardless-bot/blob/v0.3.0/.tasks/analysis/20261002_party-game-telegram-bot/12_implementation-plan.md#p3-outcome-2026-10-03)). Live on the
test bot (2026-10-03, two runs): deadlines, reminders and defaults, 🔔, ⏭️, the Lady, an online game, `/stats`, `/top`,
`/admin` and a backup. Fixed from them: the bot's own "pinned a message" notice (what P1 and P2 logged as "another
bot") is deleted; 🔀's 🎲 隨機 and ↩️ 重來 work (they had always answered "expired"); and a new game opens with **each
chat's role card alone** (▶️ 看好了，繼續, or 20 s) before the board and the prompts, without Avalon's opening line — both
confirmed in a third run — and Avalon's board now lists every quest (leader, team, Fails) in place of the quest
section; the vote section is titled 📊 上次投票結果 with the quest's outcome, and a typed move is answered before what it
opens (a fourth run, which also checked maintenance mode) ([12 P3 live
checks](https://github.com/waweiwoowu/boardless-bot/blob/v0.3.0/.tasks/analysis/20261002_party-game-telegram-bot/12_implementation-plan.md#p3-live-checks-2026-10-03)).

## `v0.1.0-alpha.2` and the friends' game (2026-10-04)

**`v0.1.0-alpha.2` is tagged** (`9d7c717`, the build `@BoardlessBot` ran then), and on 2026-10-04 **six friends played
it in person on `@BoardlessBot`**: three games to the end, two with the Lady, `/stats` for everyone, no failed send or
handler error; both bots took their 04:00 backup
([12](https://github.com/waweiwoowu/boardless-bot/blob/v0.3.0/.tasks/analysis/20261002_party-game-telegram-bot/12_implementation-plan.md#the-friends-game-on-boardlessbot-2026-10-04)).
A spoiler once tapped stays open on a phone, and a borrowed phone showed a role that way: since then no secret is in a
message's text, only in the 👁 popup, which closes on OK (the root guide's first rule; moved here in the guides audit's
G5).

## The friends' notes (2026-10-05)

**Their notes are built** (2026-10-05,
[12](https://github.com/waweiwoowu/boardless-bot/blob/v0.3.0/.tasks/analysis/20261002_party-game-telegram-bot/12_implementation-plan.md#the-friends-notes-built-2026-10-05)):
no secret in any message's text (👁 popups only — a tapped spoiler stays open on a phone); the end one message at a
time (▶️ 看復盤), without the vote track; `/name` with ✏️ 改名字, a character rule and `/name志明`; "did you mean" for a
mistyped command; and Avalon's house rule, the leader taking a team back once (⚙️, on by default). Then their second
notes
([12](https://github.com/waweiwoowu/boardless-bot/blob/v0.3.0/.tasks/analysis/20261002_party-game-telegram-bot/12_implementation-plan.md#the-friends-second-notes-built-2026-10-05)):
the review has its own ▶️ before the post-game card, the take-back is said in the next vote, the team's ✅ is greyed
out until the count is right, and 📜 on the vote section shows the record in place. Game images are built with
placeholders
([12](https://github.com/waweiwoowu/boardless-bot/blob/v0.3.0/.tasks/analysis/20261002_party-game-telegram-bot/12_implementation-plan.md#game-images-built-2026-10-05)):
each game's `assets/` (PNG or JPEG, a manifest), and 🖼 on the role card — blurred, deleted after 15 s. All of it is
merged (PR #14).

## P4: 狼人殺, the bot as 主持人 (2026-10-05)

**P4 (狼人殺, the bot as 主持人) is merged** (PR #15, 2026-10-05, [12
P4](https://github.com/waweiwoowu/boardless-bot/blob/v0.3.0/.tasks/analysis/20261002_party-game-telegram-bot/12_implementation-plan.md#p4-outcome-2026-10-05)):
`packages/game-werewolf` — presets for 6–12, the house rules as settings, a night played all at once with the same
night prompt for every living player in person and a shortest night, dawn, the same death step for everyone (the
hunter's shot), speeches through the engine's new speech turns, the exile vote with a PK and the idiot, win checks in
action order, the wolves' and the dead's channels online, the review, `/history` and stats — offered in every profile,
with two golden transcripts (nine seats in person, twelve online); no schema change. **The owner's live check**
(2026-10-05,
[12](https://github.com/waweiwoowu/boardless-bot/blob/v0.3.0/.tasks/analysis/20261002_party-game-telegram-bot/12_implementation-plan.md#p4-live-check-2026-10-05)): six,
nine and twelve seats in person against fake players, to the end — and two changes, on `fix/p4-live-checks`: every
night pick is confirmed with ✅ (the pack decides on the last confirmation, which can't leave a tie; rules version 2),
and dawn, shots and the idiot's card go into one day section edited in place, since a message per dawn and per shot
was "spamming" (the owner's word; in the engine's guide until the guides audit's G7). **A second live check** the
same day (the owner as wolf, hunter and witch; 🔔, ⏭️, typed moves, `/stats`, `/lang en`,
[12](https://github.com/waweiwoowu/boardless-bot/blob/v0.3.0/.tasks/analysis/20261002_party-game-telegram-bot/12_implementation-plan.md#p4-second-live-check-2026-10-05))
brought five more there: the exile vote is confirmed with ✅ too, the witch is asked about the antidote and then the
poison (rules version 3), Werewolf reads no typed moves, an answered question (⏭️'s "好的。") is deleted, and a settings
submenu with long labels gives each its own row; 565 tests green. A third check played the guard, the idiot voted out
and 自訂 roles; the night prompt now says 👁 keeps up to date and, in person, that everyone ✅s (villagers too); the dev
log is also saved to `data/logs/dev-<date>.log`; the owner confirmed the three open decisions. That branch is merged
(PR #16) and **`v0.1.0-alpha.3` is tagged** on it (`2f78849`).

## P5: Werewolf complete (2026-10-06)

**P5 (Werewolf complete) is merged** (PR #17, `c0db0cb`, 2026-10-06, [12
P5](https://github.com/waweiwoowu/boardless-bot/blob/v0.3.0/.tasks/analysis/20261002_party-game-telegram-bot/12_implementation-plan.md#p5-outcome-2026-10-06)): the sheriff
election before the first night's deaths are told (上警, the campaign and 退水, the vote, its PK), the sheriff's 1.5
votes, the order of each day's speeches and the badge passed or torn; the self-destruct and the knight's duel as typed
commands (`/boom`, `/duel 5`: the engine's contract gains `commands`); a role registry with 狼王, 白狼王 and 騎士 under 自訂;
the day told in order; Werewolf's rules version 4; a golden transcript at twelve seats with the sheriff. The owner's
live check (2026-10-06: the election, 退水, the white wolf king, the wolf king, the knight; every log read and correct)
brought **⚡ 發動技能**: by day every living player's latest message has it, the same for every role, and the screen it
opens offers the opener's own abilities — a werewolf's self-destruct, the knight's duel, or none (`aside` options in
the contract: nobody waits for them); and a shot, a take, a self-destruct or a duel moves the day section to the
bottom of every chat (a section's `bump`: no new message); 616 tests green
([12](https://github.com/waweiwoowu/boardless-bot/blob/v0.3.0/.tasks/analysis/20261002_party-game-telegram-bot/12_implementation-plan.md#p5-live-check-2026-10-06)). Q19 is
decided: online stays without decoys by default, and the owner turns 🌙 夜晚大家都點 on at tables they play at. P5's live
checks passed (the last on 2026-10-06), the branch is merged, and **`v0.1.0-alpha.4` is tagged** on its merge commit
(`c0db0cb`) — the build `@BoardlessBot` runs since the same day (it had been on the branch's `017a476`, before ⚡).

Two moments of that check stayed in Werewolf's guide until the guides audit's G7 moved them here: the owner asked for
the bump in so many words — "there should be some messages after 白狼王, 騎士, or even 獵人 activated their 技能" — without
spamming the room; and on a second look the same day the knight saw only 💥 in the election, so ⚡'s screen became the
opener's own.

## The review before P6 (2026-10-06)

**The review before P6** ([14](https://github.com/waweiwoowu/boardless-bot/blob/v0.3.0/.tasks/analysis/20261002_party-game-telegram-bot/14_review-before-p6.md),
2026-10-06) found no rule wrong and the gate green (616 tests in 36 files); its findings are at the edges — the host's
🔔/⏭️ at night following the secret `awaited` set, the confirmed night pick on screen, role-specific refusal alerts,
recovery not isolated per game, seats that leave, online typed votes, Telegram Web's grey buttons — with eleven
missing checks, the owner's questions **Q20–Q26** and what P6 must settle first (a pure engine can't read a word pair:
a content hook). **Q20–Q26 are decided** (the owner, 2026-10-06: the recommendations) and **the fixes are built on
`fix/p5-review`** ([14
§10](https://github.com/waweiwoowu/boardless-bot/blob/v0.3.0/.tasks/analysis/20261002_party-game-telegram-bot/14_review-before-p6.md#10-fixed-on-fixp5-review-2026-10-06)):
each game recovered on its own at boot; no grey buttons (a plain ✅ that says why); a confirmed night pick off the
screen; in person a secret refusal worded alike, its reason in 👁; the host's 🔔/⏭️ at night all night, without a count,
⏭️ after a grace, a skip told at dawn; no typed votes online; a departed seat recorded — Werewolf's host takes it out
with 🚪, Avalon's evil team names Merlin for a departed Assassin — and left out of the statistics; anyone's aim at a
death step; self-votes a house rule; no election after a decided night; 644 tests in 36 files; the alphas' images
named (`boardless-bot:0.1.0-alpha.1` … `-alpha.4`); merged (PR #19, `7b86295`).

Werewolf's guide listed its fixes by the review's findings until the guides audit's G7 moved the list here, each a
rule of the guide since: the confirmed pick off the prompt (F6), the host's night controls (F2, F4, F5), anyone's aim
(F10), leaving (F9), self-votes (F15) and no election after a decided night (F16). Avalon's listed its own the same
way: no typed votes online (F8); a departed Assassin's call passed on (F9), where the secrecy property caught a first
version that told the whole evil team which of them would name Merlin; `good_must_succeed`'s alert worded alike in
person (F7); `evolve` throwing on an unknown event type (F3); and, left as recommended, the vote prompt showing the
seat's own vote before the reveal (F17). The two-account live check's L3 below, a round's ↩️ listed before its
proposals, stayed there too.

## The two-account live check (2026-10-06 – 2026-10-11)

**The two-account live check** (the evening of 2026-10-06,
[15](https://github.com/waweiwoowu/boardless-bot/blob/v0.3.0/.tasks/analysis/20261002_party-game-telegram-bot/15_two-account-live-check.md)): the owner's friend hosted
from their own phone, 39 games in person, no error — and three bugs for `feat/live-check-2`: **at a 上帝視角 table a dying
player's 👁 shows every role during their own last words, shot or badge** (High: on by default online; the property
test's model shares the assumption), the witch's 👁 reads "今晚救了 null 號" after any save, and Avalon's record lists a
round's ↩️ before its proposals; the witch's "failed" self-save was 同守同救, told nowhere. Its requests became
**Q27–Q31**, decided by the owner on 2026-10-08 (the recommendations), and **everything is built on the umbrella
branch `feat/live-check-2`** (2026-10-09, [15
§8](https://github.com/waweiwoowu/boardless-bot/blob/v0.3.0/.tasks/analysis/20261002_party-game-telegram-bot/15_two-account-live-check.md)): the three fixes and 同守同救 told;
**🌙 夜晚兩段**, a two-part night in person (the witch's first pick a suspect, then two questions for everyone once the
wolves decide; no rules-version bump); 📜 on the review and `/history` unlisted; timer steppers (➖ / ➕) with 不限時 per
stage; a countdown in a timed prompt's last 10 seconds; **art styles** (畫風) in a git-ignored, mounted `art/`
(`ART_DIR`, **schema v4**: `tables.art`, `games.art`); an ended game's record with every role (the engine's `reveal`);
the dev banner's revision — 668 tests, nine golden transcripts. Found while building: a game ended mid-quest keeps its
played cards in the log (D10, R26, open). **Merged** (PR #21, `5ca3f37`) and **checked live** by the owner on
2026-10-09 ([15 §9](https://github.com/waweiwoowu/boardless-bot/blob/v0.3.0/.tasks/analysis/20261002_party-game-telegram-bot/15_two-account-live-check.md)): three changes
asked for `fix/live-check-2-followups` — a stepper's middle button sets 不限時 (➖ stops above it), a countdown tick at 4
s, the two-part night's steps said plainly — and **Q32** decided (the middle button at 不限時 gives back the time set
before): **all built on that branch** (669 tests, [15
§10](https://github.com/waweiwoowu/boardless-bot/blob/v0.3.0/.tasks/analysis/20261002_party-game-telegram-bot/15_two-account-live-check.md)). Played in person with real
people on 2026-10-11 ([15 §11](https://github.com/waweiwoowu/boardless-bot/blob/v0.3.0/.tasks/analysis/20261002_party-game-telegram-bot/15_two-account-live-check.md)): T2
and T4 pass; the witch stuck twice on a two-part step her potion couldn't be used on (silent refusals) became **Q33**.
The same evening's timed check on Telegram Web passed C1, C2 and **Q20**; the owner decided Q33 (B + C: those steps
are guesses) and asked for 🏁 to ask on the card or board it was pressed on and for the end to wait for each player's
▶️ (👁 still answering after it) — **all built on the branch** ([15
§12](https://github.com/waweiwoowu/boardless-bot/blob/v0.3.0/.tasks/analysis/20261002_party-game-telegram-bot/15_two-account-live-check.md)). The owner checked those the
same night ([15 §13](https://github.com/waweiwoowu/boardless-bot/blob/v0.3.0/.tasks/analysis/20261002_party-game-telegram-bot/15_two-account-live-check.md)): all pass,
Q33's guess step included; **an art style is deferred to the next PR**. The branch is merged (PR #22, `8b31bd9`).

## The owner's dev tools (2026-10-12)

**The owner's dev tools** (2026-10-12,
[16](https://github.com/waweiwoowu/boardless-bot/blob/v0.3.0/.tasks/analysis/20261002_party-game-telegram-bot/16_dev-role-pick-and-shield.md)): after re-dealing a six-seat
狼人殺 some twenty times to test the witch, **🎭** pins the role a deal gives the owner's seat (both games: swapped in
after the shuffle, `SetupInput.dev`) and **🛡️** keeps the owner in a 狼人殺 game (a rule in `decide`: nobody else's kill,
poison, exile ballot, shot, take or duel can take them out; fake players aim elsewhere), from **🧪 開發工具** on the
owner's lobby card, `/dev role`, `/dev shield` and a toggle on their board — outside prod by construction; built (699
tests, a tenth golden transcript), committed (`079aaaa`) on the branch now named `feat/owner-dev-tools` and checked
live the next morning (16 §7: D1–D5, D7, D8 pass from the logs). **The second round** the same day (16 §9): the shield
became **矛盾** — 🛡️ 盾, **🔱 矛** (the fake players' kill, check, poison, shot, take, duel, ballot and badge aimed at the
owner, never the guard or the antidote: to test 獵人 and 狼王) or off, one at a time (`StanceSet`; the board's 🔱 矛｜🛡️ 盾｜關,
`/dev spear`) — and **🔮 透視** lists every fake player's role on the owner's board (both games, `seatRoles`, `/dev
god`); 709 tests (`eaf8472`); checked live that noon (16 §9.6: D10–D14, D16 pass), then the buttons reordered 矛 before
盾 (§9.7); D6 passed on a second try that afternoon (§9.8); to merge before the friend's-account checks (D9, D15),
which stay open with **Q34** and **Q35**.

## Role pictures and `v0.1.0-alpha.5` (2026-10-13)

**Role pictures** (2026-10-12/13, [20261012_role-images](https://github.com/waweiwoowu/boardless-bot/blob/v0.3.0/.tasks/analysis/20261012_role-images/00_overview.md)): the
deferred art-style check became a redesign, **Q36–Q45 all decided** by the owner on 2026-10-13 and **built on
`feat/role-images`** (2026-10-13): a folder per role (`art/<game>/roles/<role>/`, extras beside) holding any number of
pictures under any name (the friend's Gemini names kept; `.jfif` taken, read by its bytes), one picture per player
drawn from the game's seed over the roles dealt — players who share a role get different ones — the placeholder for an
empty folder, the host's 🎨 removed (`tables.art`, `games.art` unused), the folders in git and the pictures not (51
`.gitkeep`; no backup: the friend keeps the originals), 28 role ids reserved (`RESERVED_ROLES`, `GameDef.art`),
uploads named by their content, a boot report and `pnpm art:check --list`, `docs/role-art.md` (and a 繁體中文 copy)
replacing `docs/art-styles.md`; the golden transcripts unchanged. The friend's set is copied into `art/`, and the
owner's live check that evening (phone and Telegram Web) passed every check, the fix of its one finding included — 🖼
now answers after a finished game, like 👁, and keeps the picture until the next game (734 tests). **Prod runs this
branch's build since 2026-10-13** (the owner's deploy for V11; schema v3 → v4, so the image before can't start on the
volume — a rollback means the last nightly backup from before it). **Merged** (PR #24, `8f74ea6`) and **tagged
`v0.1.0-alpha.5`** by the owner (2026-10-13): a pre-release between phases, so **P6's is `-alpha.6`**; prod runs
`8f74ea6` (`/health`, 2026-10-14).

## P6a: 誰是臥底 with the static word list (2026-10-14)

**P6a (誰是臥底 with the static word list) is built on the umbrella branch `feat/p6a-spy`** (2026-10-14, [12
P6a](https://github.com/waweiwoowu/boardless-bot/blob/v0.3.0/.tasks/analysis/20261002_party-game-telegram-bot/12_implementation-plan.md#p6a-outcome-2026-10-14), [07
§8](https://github.com/waweiwoowu/boardless-bot/blob/v0.3.0/.tasks/analysis/20261002_party-game-telegram-bot/07_game-whos-the-spy.md)): **the engine's content hook**
(`GameModule.content`, `SetupInput.content`: the runner's source draws a deal's content before `setup`, from the
game's seed; the deal records it), **`packages/wordgen`** (234 zh-TW pairs in 16 categories, written for the bot by
the AI pairing session — not collected from websites — and held by tests to 07 §5.3's rules; `pairKey`, `pickPair`),
**schema v5** (`word_pairs`
synced from the list at boot, `games.pair_id`, `pair_ratings`), **`packages/game-spy`** (nobody told their side, the
word in 👁 only, no role pictures; descriptions spoken in person and typed online — stored, relayed in the round's
section, refused secretly when they say the speaker's word; the vote and its PK; the 白板 and its guess; leaving; the
timers), offered in every profile, and **👍/👎 on the post-game card** (a pair retired once its 👎 lead by 3); 847 tests
in 50 files, twelve golden transcripts (`spy-6p`, `spy-6p-online`), the image booted; **Q46 and Q47** (its choices,
and who writes the list) **kept by the owner** (2026-10-15). **Its live checks**
([17](https://github.com/waweiwoowu/boardless-bot/blob/v0.3.0/.tasks/analysis/20261002_party-game-telegram-bot/17_spy-verification.md)): four friends in person
(2026-10-14: two games, a PK, a rematch) and the owner with fake players (2026-10-15, ten games: restarts mid-vote and
mid-round, the 白板 and its guess wrong and right, the reveal off, a lapsed vote, `/lang en`) — ten of sixteen checks
pass; online (S3), `/leave` (S12) and six people still to play. **Q48** (a rating pressed as the next game starts is
lost) kept as built; **Q49** (with a category and a difficulty set, a table alternated that cell's two or three pairs)
**built** (`161e8b5`: wordgen's `pickWidening`; 852 tests), 6b's pool to fill the small cells first. **Merged** (PR
#25, `b422fe8`) and **deployed** (2026-10-15: prod on schema v5).

## P6b: the LLM word pairs (2026-10-17)

**P6b (the LLM word pairs) is built on the umbrella branch `feat/p6b-llm-words`** (2026-10-17, [12
P6b](https://github.com/waweiwoowu/boardless-bot/blob/v0.3.0/.tasks/analysis/20261002_party-game-telegram-bot/12_implementation-plan.md#p6b-outcome-2026-10-17), [07
§9](https://github.com/waweiwoowu/boardless-bot/blob/v0.3.0/.tasks/analysis/20261002_party-game-telegram-bot/07_game-whos-the-spy.md)): **Q50** decided first — **local
LLMs only, a primary and a fallback** (`local-chat` at `192.168.1.10`, `.149` behind it; the config refuses an
address off the LAN; the primary is `.152` since: every boot banner from 2026-10-17 on names it); the reference's `FailoverLlm` ported into wordgen; the generator — a zh-TW prompt with a JSON
schema, OpenCC (character for character, no phrase table) with a map of mainland words and 臺 → 台 folded (誰是臥底's
comparison too), 07 §5.3's rules, no word twice in a category, and **a review by the model** — shaped by dry runs
against the servers; **the pool** (`WordPool`), keeping every category × difficulty cell stocked with 10 pairs nobody
has been dealt, the smallest cells first, in the background (kicked at boot and after each deal; with the LLMs down a
start draws what is stored); `WORDGEN_*`; `/admin`'s words; **custom themes** (🎨 自訂主題 typed in ⚙️ — the engine's
`SettingField.text` and `needs` — ▶️ waiting outside the handler up to 30 s for one batch, **schema v6**
`word_pairs.theme`); 950 tests, the golden transcripts unchanged, the image booted (v0 → v6). **Q51** (its choices)
**kept by the owner** (2026-10-17); its live checks
([18](https://github.com/waweiwoowu/boardless-bot/blob/v0.3.0/.tasks/analysis/20261002_party-game-telegram-bot/18_word-generator-verification.md), seven dev sessions on
2026-10-17) **pass, W1–W12** — the fallback, both servers down (a game still starts at once), custom themes (京都旅行,
量子力學, 股票, 化學, physics, 三國演義) — with their findings fixed on the branch (OpenCC's phrase table gone, no single
characters, a theme's own words with both of a pair in it, `/admin` asking each server, the dry cells kept);
**merged** (PR #26, `cf4cc84`) and **deployed** the same day (W13 ✅: prod on schema v6). Its live checks with the
friends on `@BoardlessBot` ([17 §9–§11](https://github.com/waweiwoowu/boardless-bot/blob/v0.3.0/.tasks/analysis/20261002_party-game-telegram-bot/17_spy-verification.md)):
2026-10-18 (four friends, a theme of theirs, a retirement; **Q52** decided and built — a mode switch keeps the host's
settings — merged as PR #27, `d73d7ce`, prod since 2026-10-19) and 2026-10-25 (**ten friends online**: the 白板's guess,
the word-leak refusal, the timers' defaults, the take-back). The owner's solo check the same night ([17
§13](https://github.com/waweiwoowu/boardless-bot/blob/v0.3.0/.tasks/analysis/20261002_party-game-telegram-bot/17_spy-verification.md)): Q52 and the reveal off pass;
`/leave` mid-game needed a second person (the table closes when its last person leaves), and passed with a friend on
2026-10-27 ([17 §14](https://github.com/waweiwoowu/boardless-bot/blob/v0.3.0/.tasks/analysis/20261002_party-game-telegram-bot/17_spy-verification.md): five games, the
speaker, the host and mid-vote leaving, no result for a leaver) — **P6's checks are done**, and **`v0.1.0-alpha.6` is
tagged** (on `5378eb8`, `main` with the code prod ran then, `d73d7ce`'s).

## P7: hardening and the first release (2026-10-28)

**P7 (hardening and the first release) was built on the umbrella branch `feat/p7-hardening`** (2026-10-28,
[19](https://github.com/waweiwoowu/boardless-bot/blob/v0.3.0/.tasks/analysis/20261002_party-game-telegram-bot/19_p7-hardening.md)): **staging** —
`docker-compose.staging.yml`, `scripts\staging-up.bat` (`boardless-bot:candidate`, project `boardless-staging`,
`127.0.0.1:18091`, refusing while the dev bot runs), `.env.staging.example`, the release rehearsed there; **an
external heartbeat** (`HEARTBEAT_URL`, `HEARTBEAT_INTERVAL_SECONDS`: pinged while healthy, its host only ever printed;
`/health`'s `heartbeat`); **Telegram's errors by kind** (`metrics.telegramErrorKinds`, each kind logged once per boot;
17 O9); **R26 fixed** (the engine's `scrubEnded`: an Avalon game ended mid-quest has its cards erased, and the older
ones at boot); **`/history` removed** (Q28); **the log-masking audit** (one leak — a failed delivery named its prompt
— fixed); **the load test** (ten tables, 102 people, on a Telegram-like transport: no 429, nothing lost;
`load.test.ts`); **a players' guide** in 繁體中文 (`docs/players.zh-TW.md`) — 968 tests in 59 files. The owner's checks
([19 §4](https://github.com/waweiwoowu/boardless-bot/blob/v0.3.0/.tasks/analysis/20261002_party-game-telegram-bot/19_p7-hardening.md)): staging rehearsed with a friend
(H1, H2), **prod on P7's build `0895b2e` since 2026-10-28** (H3: the rehearsed image), R26 with nothing to clean in
prod (H7), `/history` gone on prod (H8); the heartbeat's H4–H5 deferred (no monitor for now), H6 and H9 after the
release. Merged (PR #31, `4ce5c3a`).

## `v0.1.0` (2026-11-02)

**`v0.1.0` is released** (2026-11-02): the whole plan, P0–P7, rolling up `-alpha.1` … `-alpha.6` ([release
notes](release-notes/v0.1.0.md)). **Still open:** online 阿瓦隆 and 狼人殺 with a table of people (from P3 and P4: table
talk, the timers, the channels, the witch's late prompt) and Q6's confirmation in a real game; real role art (白痴 not
drawn yet); the friends' check of their notes; H4–H6 and H9 (19 §2); Q34–Q35 (the dev tools).

## The `0.2.0` cycle (2026-11-03)

**The `0.2.0` cycle is open** (2026-11-03, PR #36; every `package.json` reads `0.2.0`): its analysis
([20261103_restructure-and-ai-players](https://github.com/waweiwoowu/boardless-bot/blob/v0.3.0/.tasks/analysis/20261103_restructure-and-ai-players/00_overview.md), Q64–Q82
all decided, PR #35) retires the console, restructures the repository for two contributors (the owner and a friend who
builds AI players) and adds **AI players**, their own service `apps/ai`, in phases N1–N8.

- **N1** (PR #37): the console is gone, its twelve golden transcripts are the bot's tests
  (`apps/bot/test/transcripts/`, byte for byte), 961 tests.
- **N2** (PR #38): the guides for two contributors — `CLAUDE.md` imports the root `AGENTS.md` alone and each
  package's guide loads on demand (a session starts on ~23 KB, not ~204); `CONTRIBUTING.md`, the PR and issue
  templates, `CODEOWNERS`; the issue labels; this history and `docs/releasing.md` out of `CLAUDE.md`.
- **N3** (PR #40): the layout — the bot's `src/` in folders by kind, `scripts/` by purpose and typechecked, the
  dependency rules a test (`architecture.test.ts`), CI's planner taught the new folders and `.claude/`; 972 tests.
- **N4** (PR #42): `GameRunner` and `TableService` split into parts behind the same facades (2,469 → 991 and
  1,952 → 998 lines), one commit per part, no test changed.
- **N5** (PR #43): every view checked as plain JSON by the test kit, each game's view in its own `view.ts`, and
  `@boardless/llm` — `FailoverLlm`, the OpenAI SDK's clients and `isLocalHost`, out of wordgen and the bot; 973 tests.
- **N6a** (2026-12-02, `feat/ai-protocol`): `packages/ai-protocol`, the contract between the bot and the AI service — the
  messages as zod schemas and as JSON Schema, `observe()`, the answer's schema for an LLM — with each game's secrecy
  property covering the request an AI seat would be sent; 1,015 tests. Nothing in the bot uses it yet. Merged as PR #63.
- **The night's ⏰** (2026-12-03, `fix/werewolf-night-deadline`): the Werewolf leak N6a's secrecy test turned up, a
  one-part night stretched only for a witch still to act, now stretched for everyone once the wolves decide late.
- **N6b** (2026-12-04, `feat/ai-seats`): the bot's side of AI players against a stub service — schema v7, an AI seat
  rendered as an audience whose screens go to the AI service, asked when the game waits on it and played by the game's
  fallback when it can't answer, its news and table talk (Q85), the host's 🤖 AI 玩家 with Q70's limits, `/admin ai`
  and each profile's results (Q71), `/health`'s `ai`; fake players moved to 🎲; a thirteenth golden transcript;
  1,058 tests. Merged as PR #66.
- **N7** (2026-12-05, `feat/ai-service`): the AI service, `apps/ai` — `@boardless/llm`'s providers (`openai` local
  only in every environment, `mock` in dev only; `think` per call, tried on both servers: with an answer schema only),
  the server and its profiles, a baseline player per game (dev and staging), the arena and its first numbers (the
  baselines: 0 refused in 150 games), its image `boardless-ai` beside the bot's in compose and the launchers, CI
  building and booting both images; 1,160 tests. Merged as PR #68 (2026-12-07).
- **Staging's AI check** (2026-12-07, the owner, with one person): 誰是臥底 and Werewolf online with AI seats, the AI
  service restarted and then stopped for 65 s mid-game, the seats falling back and playing on. It found a fallback that
  self-destructed a wolf: fixed the same day, an AI seat's fallback never self-destructs (PR #69); 1,163 tests.
- **N8, 誰是臥底** (2026-12-07, `feat/ai-spy-llm`): `spy.steady`, the first LLM player — one question a turn in a
  schema of its own, its thinking first and kept for its next turn, a fact sheet from its seat's view, prompt files in
  `apps/ai/prompts/spy/`, the moves and the word check in code — in dev and staging; the arena's numbers for 誰是臥底
  and `--parallel`; its numbers against the baseline on prod's model in the analysis folder's `records/`; 1,186 tests.
  Merged as PR #72 (2026-12-08).
- **N8's live check** (2026-12-23, staging, the owner alone with one and then five `spy.steady` seats): 84 answers,
  none failed, each within 9 s, no secret in a log line. It found a Docker network of another project covering the
  LAN, which cut every container off from the LLMs (20261103 R56); the fallback played on. **Q86** decided (A) the same
  day: `spy.steady` takes a second round before `prod`.
- **N8's second round** (2026-12-23, `feat/ai-spy-steady-v2`): `spy.steady` version 2 names its side and the
  civilians' word before it describes, never says a word it guessed, and thinks shorter; English lines no longer cut at
  40 characters; the arena times answers by role and by prompt. 3,686 answers on prod's model, none failed; two of
  Q86's four met and two at the edge ([records](https://github.com/waweiwoowu/boardless-bot/blob/v0.3.0/.tasks/analysis/20261103_restructure-and-ai-players/records/n8-spy-steady-v2.md)); 1,193 tests.
  Merged as PR #74; the owner read **Q86** as cleared the same day. **Version 2's live check** on staging passed too
  (the owner alone with five `spy.steady@2` seats, three games): 46 answers, none failed, a p95 of 4.5 s, no secret in
  a log line.
- **`spy.steady` in prod** (2026-12-23, `feat/ai-spy-steady-prod`): its environments list `prod`, where it is offered
  with the AI service's LLM; the baselines stay dev and staging's. It reaches prod's players with `v0.2.0-alpha.3`.
- **N8, 狼人殺** (2026-12-23, `feat/ai-werewolf-llm`): `werewolf.steady`, rules by night and the LLM by day —
  speeches with what the seat says it is, last words, votes that carry the night's judgement, the poison, the shot,
  the badge — in dev and staging; the arena's numbers for 狼人殺 and a line's characters. 6,942 answers on prod's
  model, 4 failed; a better good player, but not yet in time for a speech nor as good a wolf as the silent baseline
  ([records](https://github.com/waweiwoowu/boardless-bot/blob/v0.3.0/.tasks/analysis/20261103_restructure-and-ai-players/records/n8-werewolf-arena.md)); 1,224 tests.
- **N8, 狼人殺's second round** (2026-12-24, `feat/ai-werewolf-steady-v2`): `werewolf.steady` version 2 — a short
  thinking before a spoken line, the hunter's shot by rule, a wolf that claims a villager — and the arena's failures
  by reason and how the gods die. 6,951 answers on prod's model, none failed; its speeches in time, a better good
  player whose side wins more; its wolf's side wins more than the baseline's but is exiled more
  ([records](https://github.com/waweiwoowu/boardless-bot/blob/v0.3.0/.tasks/analysis/20261103_restructure-and-ai-players/records/n8-werewolf-steady-v2.md)); 1,225 tests.
- **The AI log's role tells** (2026-12-24, `fix/ai-log-role-tells`): version 2's live check on staging played clean (150
  answers, none failed) but its logs named the witch and the wolves by times, tokens and who was asked; both processes
  now keep that to one line at the game's end; 1,234 tests. Merged as PR #80.
- **`werewolf.steady` version 2's live check** (2026-12-24, staging, the owner alone with eight `werewolf.steady@2`
  seats): passed on a game with that fix — 48 answers, none failed, a p95 of 5.7 s, no line naming an AI seat between
  nightfall and dawn
  ([record](https://github.com/waweiwoowu/boardless-bot/blob/v0.3.0/.tasks/analysis/20261103_restructure-and-ai-players/records/n8-werewolf-steady-v2-live-check.md)). The
  owner read **Q86** as cleared the same day, the wolf's half by its side's wins. Merged as PR #81.
- **`werewolf.steady` in prod** (2026-12-24, `feat/ai-werewolf-steady-prod`): its environments list `prod`, where it is
  offered beside `spy.steady` with the AI service's LLM; the baselines stay dev and staging's; 1,235 tests. Merged as
  PR #82; it reached prod's players with `v0.2.0-alpha.4`.
- **N8, 阿瓦隆** (2026-12-24, `feat/ai-avalon-llm`): `avalon.steady`, rules for the team, the vote and the card and
  the LLM for the talk and the Assassin's pick, in dev and staging. The model that talks is never told the seat's role,
  and a move waits 12 s at most for its words. The arena gains 阿瓦隆's numbers, the answers played without the LLM and the
  LLM's own times; the bot's log no longer names an AI Assassin during the assassination. 10,308 answers on prod's
  model, none failed, 5 moves without their words; better than the baseline on each side at the same tables
  ([records](https://github.com/waweiwoowu/boardless-bot/blob/v0.3.0/.tasks/analysis/20261103_restructure-and-ai-players/records/n8-avalon-arena.md)); 1,275 tests.
- **`avalon.steady`'s live check** (2026-12-24, staging on the branch's build, the owner alone with seven
  `avalon.steady@1` seats): one online game at eight seats, passed on what the logs show — 460 answers, 64 of them the
  LLM's, none failed, none late, a p95 of 4.2 s, no line naming an AI seat during the assassination
  ([record](https://github.com/waweiwoowu/boardless-bot/blob/v0.3.0/.tasks/analysis/20261103_restructure-and-ai-players/records/n8-avalon-live-check.md)). Merged as PR #86,
  and the owner read **Q86** as cleared the same day, one slow ten-seat run of three counted as met.
- **`avalon.steady` in prod** (2026-12-24, `feat/ai-avalon-steady-prod`): its environments list `prod`, so each game has
  an LLM player there, offered with the AI service's LLM; the baselines stay dev and staging's; 1,275 tests. Merged as
  PR #88; it reached prod's players with `v0.2.0-alpha.5`.
- **`spy.steady` and `werewolf.steady` say they are AI** (2026-12-24, `fix/ai-says-it-is-an-ai`): their version 3. Version
  2, asked by a person, dodged, and twice in 64 asks 狼人殺's said it was a person; now the seat that was asked says yes in its
  next line, once (72 of 72 on prod's model). Version 2's eight arena runs again: 10,399 answers, 2 failed when both LLM
  servers did, and the same play
  ([records](https://github.com/waweiwoowu/boardless-bot/blob/v0.3.0/.tasks/analysis/20261103_restructure-and-ai-players/records/n8-steady-v3.md)); 1,332 tests. Merged as
  PR #90 (2026-12-25), and the owner read **Q86** as cleared for `werewolf.steady` 3 the same day.

**`v0.2.0-alpha.1`** (2026-11-04), the restructure: N1–N5, nothing a player sees. Tagged on `150b22f`, rehearsed on
staging and deployed to prod as `boardless-bot:0.2.0-alpha.1` (`0.2.0-150b22f`). **Next, then:** N6a, `feat/ai-protocol`,
the contract between the bot and the AI service (above).

**`v0.2.0-alpha.2`** (2026-12-07), AI seats end to end: N6–N7, the guides audit and Werewolf's two fixes. Tagged on
`835a11e`, a GitHub pre-release, rehearsed on staging and deployed to prod the same day as `boardless-bot` and
`boardless-ai:0.2.0-alpha.2` (`0.2.0-835a11e`); prod's database moved to schema 7. Prod offers no AI profile yet, so its
players see only Werewolf's ⏰ fix. **Next, then:** N8, the first LLM player (誰是臥底, `feat/ai-spy-llm`).

**`v0.2.0-alpha.3`** (2026-12-23), 誰是臥底's first LLM player in prod: N8's first game, `spy.steady` version 2, and
the arena's measures. Tagged on `d5187cb`, a GitHub pre-release, its images booted on staging and deployed to prod
the same day as `boardless-bot` and `boardless-ai:0.2.0-alpha.3` (`0.2.0-d5187cb`); no migration, and only the AI
service changed since alpha.2. The deploy gave prod's AI service its LLM (`.env.ai.production`), so the host of an
online 誰是臥底 table sees 🤖. Its first game in prod the same evening, the owner and five `spy.steady` seats: 10
answers, none failed, every move inside the think time, no secret in a log line. **Next, then:** `v0.2.0`, or first
the next game's LLM player (狼人殺).

**`v0.2.0-alpha.4`** (2026-12-24), 狼人殺's first LLM player in prod: N8's second game, `werewolf.steady` version 2, and
the logs that no longer tell an AI seat's role (PR #80). Tagged on `e7d3719`, a GitHub pre-release, its images built and
run on staging and deployed to prod the same morning as `boardless-bot` and `boardless-ai:0.2.0-alpha.4`
(`0.2.0-e7d3719`); no migration and no env key. The host of an online 狼人殺 table sees 🤖 too; only 阿瓦隆 offers none in
prod. Its first game there the same morning, the owner and eight `werewolf.steady` seats: 51 answers, none failed, no
turn to the fallback, one vote 0.2 s past the think time's top, no line naming an AI seat between nightfall and dawn.
**Next, then:** `v0.2.0`, or first 阿瓦隆's LLM player.

**`v0.2.0-alpha.5`** (2026-12-24), 阿瓦隆's first LLM player in prod: N8's third and last game, `avalon.steady` version 1,
and a log that no longer names an AI Assassin (PR #86). Tagged on `72ab473`, its images built and booted on staging, where
no game was played on them, and deployed to prod the same evening as `boardless-bot` and `boardless-ai:0.2.0-alpha.5`
(`0.2.0-72ab473`); no migration and no env key. Each of the three games now has an LLM player in prod. Its first game there
wasn't played yet when this was written. **Next, then:** an AI player that says it is one in the other two games, or
`v0.2.0`.

**The guides audit** ([20261120_agent-guides-and-git-grant](https://github.com/waweiwoowu/boardless-bot/blob/v0.3.0/.tasks/analysis/20261120_agent-guides-and-git-grant/00_overview.md),
from 2026-11-20; Q1–Q13 decided that day, PR #46–#47): shorter, truer guides, loaded where they are needed, and a
written grant for sessions, with no runtime code changed.

- **G0** (PR #48): the owner's `/doctor prompt-audit` patch, five wrong lines, one a secrecy rule worded looser than
  the code.
- **G1** (PR #49): the standing grant in `AGENTS.md` — a session branches, commits and pushes its own branch without
  asking; `main`, tags, releases, merges and deploys stay with people.
- **G2** (PR #50): the git guard (`.claude/hooks/git-guard.mjs`) and deny rules in `.claude/settings.json` block what
  the grant leaves to people; CI runs the guard's tests.
- **G3** (PR #51): `pnpm docs:check`, the local check of links, anchors and cited headings, in the gate.
- **G4** (PR #52): `docs/status.md`, the one status page; `AGENTS.md`'s "Where we are" a pointer to it;
  `CLAUDE.md` cut to the session protocol and the shell notes.
- **G5** (PR #53): the root guide's history and launcher detail moved to docs, the Node pin and "local only"
  given one home each, and its rules tightened to a sentence, a check and a why; the headings unchanged.
- **G6** (PR #54): `apps/bot`'s guide split by folder (the runtime, the tables, the dev tools), every package guide
  in the same five sections, the engine's guide loaded with every game's, and the docs check failing on a guide over
  30,000 characters.
- **G7**, one guide a pull request: Werewolf's first (PR #55) — its rules grouped and each a
  sentence, a check and a why, its history here, its traps in Gotchas, the root's rules left to the root; then the
  bot's (PR #56), with guides for `words/` and `art/`; then the engine's (PR #57), what a new setting must do said in
  one place; then Avalon's (PR #58), the `fields` rule left to the engine; then 誰是臥底's with `wordgen`'s and
  `llm`'s (PR #59), the last, `FailoverLlm`'s rules moved to `llm`'s guide with its code.
- **V** (`docs/guides-verification`, PR #60): the audits replayed and every rule they placed found at its home on `main`;
  the guard tried again on `main`; the root's two files at 10.0k tokens by `/context all` (10.3k before G1); the
  owner's second `/doctor prompt-audit` found nothing written for older models and one stale path where the first
  found five wrong lines; a 200K-token session loads every guide whole, where before G1 it cut the bot's.

## `v0.2.0` (2026-12-25)

**`v0.2.0` is released** (2026-12-25): AI players in all three games, rolling up `-alpha.1` … `-alpha.5` and version 3 of
誰是臥底's and 狼人殺's players ([release notes](release-notes/v0.2.0.md)). Its release pull request, PR #92, was docs only:
every `package.json` already read `0.2.0`. **The rehearsal on staging** held version 3's live check, which passed: two games
of 狼人殺 and two of 誰是臥底, the owner alone with AI seats, 101 LLM answers, none failed, and all six seats asked in the
chat that had a line left said they were AI
([record](https://github.com/waweiwoowu/boardless-bot/blob/v0.3.0/.tasks/analysis/20261103_restructure-and-ai-players/records/n8-steady-v3-live-check.md)). Tagged on `8064263`, a
GitHub release, and deployed to prod the same night as `boardless-bot` and `boardless-ai:0.2.0` (`0.2.0-8064263`), the
rehearsed images; no migration and no env key since alpha.5. Prod's first 阿瓦隆 with AI seats the same night, the owner and
six `avalon.steady` seats: 37 LLM answers, none failed, no move without its words, no line naming an AI seat during the
assassination. **Still open:** a table of several people with AI players; and what `v0.1.0` left (above).

## The `0.3.0` cycle (2026-12-25)

An easier chat, asked for by the owner the day `v0.2.0` came out
([the plan](https://github.com/waweiwoowu/boardless-bot/blob/v0.3.0/.tasks/analysis/20261225_chat-ux/05_implementation-plan.md), phases U0–U7).

- **The analysis** (PR #97): today's chat measured in 110 simulated games; the game as one card that is always the last
  message, the talk of an online game in one message above it; 🎮 換遊戲; shorter menus and words. Q1–Q7 decided the same
  day, all as recommended.
- **U0, the phone check** (`feat/card-lab`): the owner played seven scenes on their iPhone and on Telegram Web
  ([record](https://github.com/waweiwoowu/boardless-bot/blob/v0.3.0/.tasks/analysis/20261225_chat-ux/records/u0-phone-check.md)). The buttons never moved on either, so the card
  with the talk above it stays. The iPhone lost no tap; on the web 27 of 30 arrived, and whether the others were lost or
  never made isn't known. New from it: the old card is deleted before the new one is sent, and Q8, how a new question
  reaches a player who is looking at the chat.
- **U1, 🎮 換遊戲** (`feat/change-game`): the host changes the table's game in two taps, in the lobby or after a game, where it
  took ten actions by seven people, or 14 to 17 alone with AI players. The code, the seats, the mode and the AI players
  stay, and the rules are the ones the host last finished that game with; `/new` at the host's own table asks instead of
  refusing. Checked without a phone: one person and five AI players, two of them on the local LLMs, played 誰是臥底, 狼人殺
  and 阿瓦隆 at one table, 161 requests to the AI service and no turn by the fallback.
- **U2, short menus** (`feat/short-lobby`): every menu fits a phone's screen, where a lobby took up to 1.4 and ⚙️ up to 1.8;
  `/start` and `/help` have buttons; 🤖 補到 N 人 fills the seats in one tap, and 🤖 −1, asked for in the live check, takes one away; a new table starts with the host's last rules, online
  or in person as last time; and the host's phone buzzes once while friends join. An online game with AI players starts in 5
  taps, where it took a typed command and 13 to 16. Checked without a phone: the taps counted on a simulated one, and a test that
  presses its way through every page and measures it.
- **`v0.3.0-alpha.1`** (2026-12-25, on `b14e812`): U1 and U2, tagged, a pre-release on GitHub and in production the same day.
- **U3, 誰是臥底 on one card** (`feat/card-spy`): the board, the round's section and the prompts gave way to one message, always
  the last in the chat, online with the talk in one message above it; what players type is deleted. Q8 decided first: online, a
  new question turns up in place for whoever tapped or typed in the last 30 seconds, and comes with a buzz for everyone else.
  The other games' transcripts didn't change by a byte. Checked without a phone: random games in which nobody else's move may
  shift an open question's lines, rows or width, one of the tests that found a card sent twice, the second time without its
  buzz. Then the owner played three games on the test bot, on an iPhone and on Telegram Web, and found one thing wrong: the
  buttons were too small. So two stand in a row wherever the screen has room, in the lobby, its pages and the vote, where it was
  up to four; and every message with buttons is as wide as a phone lets it be. In prod the same evening, as
  `v0.3.0-alpha.2`.
- **U4, 阿瓦隆 on one card** (`feat/card-avalon`): the quests, the rejections and the last team's votes stand beside the
  question, where they were on two other messages. The other games' transcripts didn't change by a byte. Two things the design
  hadn't settled: in person the assassination now rings every phone, since the Assassin's alone would tell the table; and what
  the Lady showed has no message of its own any more, only 👁. The random games found a third, a last line that was the card's
  longest and changed the buttons' width at the countdown.
- **U5, 狼人殺 on one card** (`feat/card-werewolf`), so no game people play has a pinned board any more. In person every living
  player's phone rings at nightfall and none after it until dawn; the dead's stay silent, since the whole table knows. Online
  the wolves' words leave their chats in the morning. The random games found a fault again: a night fully answered lost its
  clock line, and its seats moved from three to a row to two.
- **U6, the start and the end on the card** (`feat/one-card`): a game begins on it with 👁 and ▶️ 準備好了 and ends on it as the
  result, two taps from the next game; a finished game leaves one message in the chat, two online. The pinned board is gone for
  people; the AI players' requests are still made of it. The owner played 誰是臥底, 狼人殺 and 阿瓦隆 in a row at one table on the
  test bot, with five AI players, no turn by the fallback.
- **`v0.3.0-alpha.3`** (2026-12-26, on `3701fe5`): U4 to U6, a pre-release on GitHub and in production the same day.
- **U7, the guides** (`docs/chat-ux-release`): the players' page written anew, every other guide brought to the new screens, and
  one fault from the owner's games fixed, an edit that changed nothing. The evening with friends is still to come.
- **What the owner ran into while playing** (PRs #107 to #111, 2026-12-26), on the test bot at online tables: a closed table, and a
  player who left or was removed, were told twice; the talk now has a heading for each phase and a line for a player who said
  nothing in their turn; the card says which seat is yours.

## `v0.3.0` (2026-12-26)

**`v0.3.0` is released** (2026-12-26): a game is one message, always the last one in the chat, in all three games, rolling up
`-alpha.1` … `-alpha.3` ([release notes](release-notes/v0.3.0.md)). Its release pull request, PR #112, was docs only: every
`package.json` already read `0.3.0`. The plan put an evening with friends before it; the owner asked for the release first.
**The rehearsal on staging** passed: the owner and AI players at one online table, 狼人殺 at nine seats and then 誰是臥底 at seven,
each to its end, 113 requests to the AI players, no turn by the fallback. Tagged on `31a7f03`, a GitHub release, and deployed to
prod the same afternoon, the rehearsed images; no migration and no env key. **Still open:** that
evening, in person and online, with an Android phone; and what `v0.2.0` left (above).

## The test count

Moved here from `docs/development.md` in N2: the number of tests at each step.

616 tests in 36 files at `v0.1.0-alpha.4`; **644** after the review's fixes (`fix/p5-review`), whose missing checks are
tests now ([the review before P6](https://github.com/waweiwoowu/boardless-bot/blob/v0.3.0/.tasks/analysis/20261002_party-game-telegram-bot/14_review-before-p6.md) §4,
C1–C10): recovery that meets an unfoldable and an undrawable game (`runtime`), every game's `evolve` refusing an unknown
event (`assertStrictEvolve`, in `playRandom`), the host's board at night and ⏭️'s grace, the refusal alerts in person
and online, a seat that leaves and the host's 🚪, Werewolf online and through two restarts (`werewolf`), the Telegram
keyboard without grey buttons (`bot`), online Avalon's typed "ok" relayed (`avalon`), and a property over what a seat's
move logs whatever its role (`game-werewolf's properties`, through the test kit's `onCommand`). C11, the load test,
is P7's (`load.test.ts`). **669** after the two-account live check and its follow-ups; **699** in 39 files with the owner's 🎭 and 🛡️;
**709** with 矛盾's 🔱 and 🔮 透視; **734** with the role pictures (`v0.1.0-alpha.5`); **847** in 50 files with
誰是臥底 and its word list (P6a, `feat/p6a-spy`); **950** in 57 with the local LLMs' word pairs and custom themes (P6b,
`feat/p6b-llm-words`) — none of which reach a server: the LLMs are mocks (`apps/bot/test/helpers/llm.ts`); **968** in 59
with P7's hardening — the heartbeat, Telegram's errors by kind, R26 and the load test — at `v0.1.0`; **969** with the
Node pin; **961** in 58 once the console was retired (0.2.0's N1: its eight tests of the simulator itself gone, the
twelve golden transcripts moved into the bot's); **972** with the dependency rules (N3), the same after N4's split,
which changed no test; **973** in 60 files with N5 (the view check's own test; `@boardless/llm` took 22 from
wordgen and the bot); **1,015** in 64 with N6a (the contract's 37, the engine's one, the games' three, and rule 6 no
longer skipped); **1,058** in 66 with N6b (`ai` 21, `ai-lobby` 11, `admin` 3, `config` 3, `store-tables` 2, `store`
and `health` one each, and the thirteenth transcript); **1,160** in 79 with N7 (`llm`'s 23 in four new files and the AI
service's 79 in nine); **1,163** with the fallback's fix (Werewolf's, the bot's and the arena's one each), as tagged
`v0.2.0-alpha.2`; **1,186** in 80 with N8's 誰是臥底 (`spy-llm` 19 in a new file, the arena's smoke 3, the catalog
one); **1,193** with its second round (`spy-llm` 7), as tagged `v0.2.0-alpha.3`; **1,224** in 81 with N8's 狼人殺
(`werewolf-llm` 28 in a new file, the arena's smoke 2, the catalog one); **1,225** with its second round; **1,234** with
the logs' fix (the service's 3, the bot's 6); **1,235** with `werewolf.steady` in prod (the catalog one), as tagged
`v0.2.0-alpha.4`; **1,275** in 83 with N8's 阿瓦隆 (`avalon-llm` 22 and `avalon-rules` 11 in two new
files, the arena's smoke 3, the catalog, the service, the bot and 阿瓦隆 one each), as tagged
`v0.2.0-alpha.5`; **1,332** in 84 with the AI players that say they are AI (`honest` 49 in a new file, `werewolf-llm` 5,
`spy-llm` 3), as released in `v0.2.0`; **1,362** in 85 with 🎮 換遊戲 (0.3.0's U1: `change-game` 27 in a new file,
`store-tables` 2, and the fourteenth transcript); **1,408** in 87 with short menus (0.3.0's U2: `menus` 24 and `entry` 11 in
two new files, `ai-lobby` and `tables` 4 each, `change-game` 2, `dev` one), **1,411** as merged with 🤖 −1; **1,478** in 91 with
誰是臥底's card (0.3.0's U3: the bot's `card` 32 and `spy-card` 3, game-spy's `card` 12 and the engine's `phone` 5 in four new
files, `transport` 14, `bot` one); **1,487** in 92 with its bigger buttons (`widen` 5 in a new file, `card` 2, `spy-card` and `bot` one each); **1,528** in 95 with 阿瓦隆's card
(0.3.0's U4: game-avalon's `card` 20 and the bot's `board` 14 and `avalon-card` 7 in three new files, `card` one; `avalon` one fewer); **1,563** in 97 with
狼人殺's (0.3.0's U5: game-werewolf's `card` 24 and the bot's `werewolf-card` 10 in two new files, `avalon-card` one); **1,601** in 97 with
the start and the end on the card (0.3.0's U6: the bot's `result` 32 in a new file, `menus` 12, each game's `card` 3, `runtime` and
the engine's `toy` one each; its `board` 14 gone, and `avalon` 3 fewer); **1,602** with U7's fix (`transport` one); **1,612** as released in `v0.3.0`, with the
owner's five fixes.
