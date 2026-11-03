# CLAUDE.md

Claude-Code-specific guidance. **The canonical, tool-neutral contributor guide is [`AGENTS.md`](AGENTS.md)**, with
a scoped `AGENTS.md` per package; they are imported below so they load with this file. Operator docs live in
[`docs/`](docs/README.md). This file keeps the quick reference, the Windows/harness notes, the end-of-turn rule and
the release procedure — the same split as `references/another-bot`.

@AGENTS.md
@apps/bot/AGENTS.md
@packages/engine/AGENTS.md
@packages/game-avalon/AGENTS.md
@packages/game-werewolf/AGENTS.md
@packages/game-spy/AGENTS.md
@packages/wordgen/AGENTS.md
@apps/console/AGENTS.md

## What this project is

**Boardless / 免帶桌遊** (`@BoardlessBot`): a Telegram bot for party and social-deduction board games (阿瓦隆,
狼人殺, 誰是臥底, more later), played in person or online, entirely in private chats. The bot deals roles, keeps
every secret, runs votes, acts as the 主持人 for Werewolf and records statistics.

**Status: P0 (foundations) and P1 (tables, the lobby and the game framework) are done (2026-10-02)** — tables with
4-digit codes and the live lobby card, the synchronous dispatch pipeline and the outbox, deadlines, restart recovery,
schema v2, the dev-only toy game, fake players and the multi-seat console. P1 is merged into `main` (PR #3) and passed
the owner's live run on `@BoardlessTestBot` (a table from `/new` to close, with fake players and a restart
mid-game). **P2 (阿瓦隆, the Avalon MVP) is merged** (PR #5, 2026-10-03): `packages/game-avalon`
(rules, views, screens; quest cards never attributed), offered in every profile, with `/role`, `/history` and 📜, the
contract's P2 additions, updates from bot accounts dropped, and two Avalon golden transcripts — 374 tests green and
the image checked. Live (2026-10-03): 5-, 10-, 8- and 6-player games on `@BoardlessTestBot` from the owner's phone
with fake players, a restart mid-game, and the first prod deployment. Since then: typed English votes read, `/lang` (繁體中文 / English / follow Telegram, in `users.lang`; a whole game
played in 繁體中文 through it), and clearer screens — blank lines, Avalon's vote and quest **sections** edited in place
instead of a message per result, finished prompts deleted (checked live), and a `/table` hint wherever typing
splits them; a `/rules` picker; public tables listed by `/join` without a code (schema v3). **`v0.1.0-alpha.1` is
tagged** (`d08020e`) for the friends' in-person test. **P3 (Avalon complete) is merged** (PR #10,
2026-10-03): the Lady of the Lake, deadlines with a halfway reminder and announced defaults (on by
default online), the host's 🔔 and ⏭️, a game that goes on without a seat that left and a quiet host who can be
replaced, table talk at online tables with Avalon's evil channel, `/stats` and `/top` (and `pnpm stats:rebuild`),
nightly backups (`BACKUP_KEEP_DAYS`) and the owner's `/admin` with maintenance mode — 445 tests green, no schema
change ([12 P3](.tasks/analysis/20261002_party-game-telegram-bot/12_implementation-plan.md#p3-outcome-2026-10-03)).
Live on the test bot (2026-10-03, two runs): deadlines, reminders and defaults, 🔔, ⏭️, the Lady, an online game,
`/stats`, `/top`, `/admin` and a backup. Fixed from them: the bot's own "pinned a message" notice (what P1 and P2
logged as "another bot") is deleted; 🔀's 🎲 隨機 and ↩️ 重來 work (they had always answered "expired"); and a new game
opens with **each chat's role card alone** (▶️ 看好了，繼續, or 20 s) before the board and the prompts, without Avalon's
opening line — both confirmed in a third run — and Avalon's board now lists every quest (leader, team, Fails) in place
of the quest section; the vote section is titled 📊 上次投票結果 with the quest's outcome, and a typed move is answered
before what it opens (a fourth run, which also checked maintenance mode) ([12 P3 live checks](.tasks/analysis/20261002_party-game-telegram-bot/12_implementation-plan.md#p3-live-checks-2026-10-03)).
**`v0.1.0-alpha.2` is tagged** (`9d7c717`, the build `@BoardlessBot` ran then), and on 2026-10-04 **six friends played it in
person on `@BoardlessBot`**: three games to the end, two with the Lady, `/stats` for everyone, no failed send or
handler error; both bots took their 04:00 backup ([12](.tasks/analysis/20261002_party-game-telegram-bot/12_implementation-plan.md#the-friends-game-on-boardlessbot-2026-10-04)).
**Their notes are built** (2026-10-05, [12](.tasks/analysis/20261002_party-game-telegram-bot/12_implementation-plan.md#the-friends-notes-built-2026-10-05)): no secret in
any message's text (👁 popups only — a tapped spoiler stays open on a phone); the end one message at a time (▶️ 看復盤),
without the vote track; `/name` with ✏️ 改名字, a character rule and `/name志明`; "did you mean" for a mistyped
command; and Avalon's house rule, the leader taking a team back once (⚙️, on by default). Then their second notes ([12](.tasks/analysis/20261002_party-game-telegram-bot/12_implementation-plan.md#the-friends-second-notes-built-2026-10-05)): the review has
its own ▶️ before the post-game card, the take-back is said in the next vote, the team's ✅ is greyed out until the count
is right, and 📜 on the vote section shows the record in place. Game images are built with placeholders ([12](.tasks/analysis/20261002_party-game-telegram-bot/12_implementation-plan.md#game-images-built-2026-10-05)): each game's
`assets/` (PNG or JPEG, a manifest), and 🖼 on the role card — blurred, deleted after 15 s. All of it is merged (PR #14).
**P4 (狼人殺, the bot as 主持人) is merged** (PR #15, 2026-10-05, [12 P4](.tasks/analysis/20261002_party-game-telegram-bot/12_implementation-plan.md#p4-outcome-2026-10-05)):
`packages/game-werewolf` — presets for 6–12, the house rules as settings, a night played all at once with the same
night prompt for every living player in person and a shortest night, dawn, the same death step for everyone (the
hunter's shot), speeches through the engine's new speech turns, the exile vote with a PK and the idiot, win checks in
action order, the wolves' and the dead's channels online, the review, `/history` and stats — offered in every profile,
with two golden transcripts (nine seats in person, twelve online); no schema change. **The owner's live check**
(2026-10-05, [12](.tasks/analysis/20261002_party-game-telegram-bot/12_implementation-plan.md#p4-live-check-2026-10-05)): six, nine and
twelve seats in person against fake players, to the end — and two changes, on `fix/p4-live-checks`: every night pick
is confirmed with ✅ (the pack decides on the last confirmation, which can't leave a tie; rules version 2), and dawn,
shots and the idiot's card go into one day section edited in place. **A second live check** the same day (the owner
as wolf, hunter and witch; 🔔, ⏭️, typed moves, `/stats`, `/lang en`, [12](.tasks/analysis/20261002_party-game-telegram-bot/12_implementation-plan.md#p4-second-live-check-2026-10-05))
brought five more there: the exile vote is confirmed with ✅ too, the witch is asked about the antidote and then the
poison (rules version 3), Werewolf reads no typed moves, an answered question (⏭️'s "好的。") is deleted, and a
settings submenu with long labels gives each its own row; 565 tests green. A third check played the guard, the idiot
voted out and 自訂 roles; the night prompt now says 👁 keeps up to date and, in person, that everyone ✅s (villagers
too); the dev log is also saved to `data/logs/dev-<date>.log`; the owner confirmed the three open decisions. That
branch is merged (PR #16) and **`v0.1.0-alpha.3` is tagged** on it (`2f78849`). **P5 (Werewolf complete) is merged**
(PR #17, `c0db0cb`, 2026-10-06, [12 P5](.tasks/analysis/20261002_party-game-telegram-bot/12_implementation-plan.md#p5-outcome-2026-10-06)):
the sheriff election before the first night's deaths are told (上警, the campaign and 退水, the vote, its PK), the
sheriff's 1.5 votes, the order of each day's speeches and the badge passed or torn; the self-destruct and the knight's
duel as typed commands (`/boom`, `/duel 5`: the engine's contract gains `commands`); a role registry with 狼王, 白狼王 and
騎士 under 自訂; the day told in order; Werewolf's rules version 4; a golden transcript at twelve seats with the sheriff.
The owner's live check (2026-10-06: the election, 退水, the white wolf king, the wolf king, the knight; every log read
and correct) brought **⚡ 發動技能**: by day every living player's latest message has it, the same for every role, and
the screen it opens offers the opener's own abilities — a werewolf's self-destruct, the knight's duel, or none (`aside`
options in the contract: nobody waits for them); and a shot, a take, a self-destruct or a duel moves the day section
to the bottom of every chat (a section's `bump`: no new message); 616 tests
green ([12](.tasks/analysis/20261002_party-game-telegram-bot/12_implementation-plan.md#p5-live-check-2026-10-06)).
Q19 is decided: online stays without decoys by default, and the owner turns 🌙 夜晚大家都點 on at tables they play at.
P5's live checks passed (the last on 2026-10-06), the branch is merged, and **`v0.1.0-alpha.4` is tagged** on its
merge commit (`c0db0cb`) — the build `@BoardlessBot` runs since the same day (it had been on the branch's `017a476`,
before ⚡). **The review before P6** ([14](.tasks/analysis/20261002_party-game-telegram-bot/14_review-before-p6.md),
2026-10-06) found no rule wrong and the gate green (616 tests in 36 files); its findings are at the edges — the host's
🔔/⏭️ at night following the secret `awaited` set, the confirmed night pick on screen, role-specific refusal alerts,
recovery not isolated per game, seats that leave, online typed votes, Telegram Web's grey buttons — with eleven missing
checks, the owner's questions **Q20–Q26** and what P6 must settle first (a pure engine can't read a word pair: a
content hook). **Q20–Q26 are decided** (the owner, 2026-10-06: the recommendations) and **the fixes are built on
`fix/p5-review`** ([14 §10](.tasks/analysis/20261002_party-game-telegram-bot/14_review-before-p6.md#10-fixed-on-fix-p5-review-2026-10-06)):
each game recovered on its own at boot; no grey buttons (a plain ✅ that says why); a confirmed night pick off the
screen; in person a secret refusal worded alike, its reason in 👁; the host's 🔔/⏭️ at night all night, without a
count, ⏭️ after a grace, a skip told at dawn; no typed votes online; a departed seat recorded — Werewolf's host takes
it out with 🚪, Avalon's evil team names Merlin for a departed Assassin — and left out of the statistics; anyone's aim
at a death step; self-votes a house rule; no election after a decided night; 644 tests in 36 files; the alphas'
images named (`boardless-bot:0.1.0-alpha.1` … `-alpha.4`); merged (PR #19, `7b86295`). **The two-account live
check** (the evening of 2026-10-06, [15](.tasks/analysis/20261002_party-game-telegram-bot/15_two-account-live-check.md)):
the owner's friend hosted from their own phone, 39 games in person, no error — and three bugs for `feat/live-check-2`:
**at a 上帝視角 table a dying player's 👁 shows every role during their own last words, shot or badge** (High: on by
default online; the property test's model shares the assumption), the witch's 👁 reads "今晚救了 null 號" after any save,
and Avalon's record lists a round's ↩️ before its proposals; the witch's "failed" self-save was 同守同救, told nowhere.
Its requests became **Q27–Q31**, decided by the owner on 2026-10-08 (the recommendations), and **everything is built
on the umbrella branch `feat/live-check-2`** (2026-10-09, [15 §8](.tasks/analysis/20261002_party-game-telegram-bot/15_two-account-live-check.md)):
the three fixes and 同守同救 told; **🌙 夜晚兩段**, a two-part night in person (the witch's first pick a suspect, then two
questions for everyone once the wolves decide; no rules-version bump); 📜 on the review and `/history` unlisted; timer
steppers (➖ / ➕) with 不限時 per stage; a countdown in a timed prompt's last 10 seconds; **art styles** (畫風) in a
git-ignored, mounted `art/` (`ART_DIR`, **schema v4**: `tables.art`, `games.art`); an ended game's record with every role
(the engine's `reveal`); the dev banner's revision — 668 tests, nine golden transcripts. Found while building: a game
ended mid-quest keeps its played cards in the log (D10, R26, open). **Merged** (PR #21, `5ca3f37`) and **checked live**
by the owner on 2026-10-09 ([15 §9](.tasks/analysis/20261002_party-game-telegram-bot/15_two-account-live-check.md)):
three changes asked for `fix/live-check-2-followups` — a stepper's middle button sets 不限時 (➖ stops above it), a
countdown tick at 4 s, the two-part night's steps said plainly — and **Q32** decided (the middle button at 不限時
gives back the time set before): **all built on that branch** (669 tests, [15 §10](.tasks/analysis/20261002_party-game-telegram-bot/15_two-account-live-check.md)).
Played in person with real people on 2026-10-11 ([15 §11](.tasks/analysis/20261002_party-game-telegram-bot/15_two-account-live-check.md)):
T2 and T4 pass; the witch stuck twice on a two-part step her potion couldn't be used on (silent refusals) became
**Q33**. The same evening's timed check on Telegram Web passed C1, C2 and **Q20**; the owner decided Q33 (B + C: those
steps are guesses) and asked for 🏁 to ask on the card or board it was pressed on and for the end to wait for each
player's ▶️ (👁 still answering after it) — **all built on the branch** ([15 §12](.tasks/analysis/20261002_party-game-telegram-bot/15_two-account-live-check.md)).
The owner checked those the same night ([15 §13](.tasks/analysis/20261002_party-game-telegram-bot/15_two-account-live-check.md)):
all pass, Q33's guess step included; **an art style is deferred to the next PR**. The branch is merged (PR #22,
`8b31bd9`). **The owner's dev tools** (2026-10-12, [16](.tasks/analysis/20261002_party-game-telegram-bot/16_dev-role-pick-and-shield.md)):
after re-dealing a six-seat 狼人殺 some twenty times to test the witch, **🎭** pins the role a deal gives the owner's seat
(both games: swapped in after the shuffle, `SetupInput.dev`) and **🛡️** keeps the owner in a 狼人殺 game (a rule in
`decide`: nobody else's kill, poison, exile ballot, shot, take or duel can take them out; fake players aim elsewhere),
from **🧪 開發工具** on the owner's lobby card, `/dev role`, `/dev shield` and a toggle on their board — outside prod by
construction; built (699 tests, a tenth golden transcript), committed (`079aaaa`) on the branch now named
`feat/owner-dev-tools` and
checked live the next morning (16 §7: D1–D5, D7, D8 pass from the logs). **The second round** the same day (16 §9):
the shield became **矛盾** — 🛡️ 盾, **🔱 矛** (the fake players' kill, check, poison, shot, take, duel, ballot and badge
aimed at the owner, never the guard or the antidote: to test 獵人 and 狼王) or off, one at a time (`StanceSet`; the
board's 🔱 矛｜🛡️ 盾｜關, `/dev spear`) — and **🔮 透視** lists every fake player's role on the owner's board (both games,
`seatRoles`, `/dev god`); 709 tests (`eaf8472`); checked live that noon (16 §9.6: D10–D14, D16 pass), then the buttons
reordered 矛 before 盾 (§9.7); D6 passed on a second try that afternoon (§9.8); to merge before the friend's-account
checks (D9, D15), which stay open with **Q34** and **Q35**. **Role pictures** (2026-10-12/13,
[20261012_role-images](.tasks/analysis/20261012_role-images/00_overview.md)): the deferred art-style check became a
redesign, **Q36–Q45 all decided** by the owner on 2026-10-13 and **built on `feat/role-images`** (2026-10-13): a folder
per role (`art/<game>/roles/<role>/`, extras beside) holding any number of pictures under any name (the friend's
Gemini names kept; `.jfif` taken, read by its bytes), one picture per player drawn from the game's seed over the roles
dealt — players who share a role get different ones — the placeholder for an empty folder, the host's 🎨 removed
(`tables.art`, `games.art` unused), the folders in git and the pictures not (51 `.gitkeep`; no backup: the friend keeps
the originals), 28 role ids reserved (`RESERVED_ROLES`, `GameDef.art`), uploads named by their content, a boot report
and `pnpm art:check --list`, `docs/role-art.md` (and a 繁體中文 copy) replacing `docs/art-styles.md`; the golden
transcripts unchanged. The friend's set is copied into `art/`, and the owner's live check that evening (phone and
Telegram Web) passed every check, the fix of its one finding included — 🖼 now answers after a finished game, like
👁, and keeps the picture until the next game (734 tests). **Prod runs this branch's build since 2026-10-13** (the
owner's deploy for V11; schema v3 → v4, so the image before can't start on the volume — a rollback means the last nightly
backup from before it). **Merged** (PR #24, `8f74ea6`) and **tagged `v0.1.0-alpha.5`** by the owner (2026-10-13): a
pre-release between phases, so **P6's is `-alpha.6`**; prod runs `8f74ea6` (`/health`, 2026-10-14). **P6a (誰是臥底 with
the static word list) is built on the umbrella branch `feat/p6a-spy`** (2026-10-14,
[12 P6a](.tasks/analysis/20261002_party-game-telegram-bot/12_implementation-plan.md#p6a-outcome-2026-10-14),
[07 §8](.tasks/analysis/20261002_party-game-telegram-bot/07_game-whos-the-spy.md)): **the engine's content hook**
(`GameModule.content`, `SetupInput.content`: the runner's source draws a deal's content before `setup`, from the game's
seed; the deal records it), **`packages/wordgen`** (234 zh-TW pairs in 16 categories, written for the bot — not
collected from websites — and held by tests to 07 §5.3's rules; `pairKey`, `pickPair`), **schema v5** (`word_pairs`
synced from the list at boot, `games.pair_id`, `pair_ratings`), **`packages/game-spy`** (nobody told their side, the
word in 👁 only, no role pictures; descriptions spoken in person and typed online — stored, relayed in the round's
section, refused secretly when they say the speaker's word; the vote and its PK; the 白板 and its guess; leaving; the
timers), offered in every profile, and **👍/👎 on the post-game card** (a pair retired once its 👎 lead by 3); 847
tests in 50 files, twelve golden transcripts (`spy-6p`, `spy-6p-online`), the image booted; **Q46 and Q47** (its choices,
and who writes the list) **kept by the owner** (2026-10-15). **Its live checks** ([17](.tasks/analysis/20261002_party-game-telegram-bot/17_spy-verification.md)):
four friends in person (2026-10-14: two games, a PK, a rematch) and the owner with fake players (2026-10-15, ten
games: restarts mid-vote and mid-round, the 白板 and its guess wrong and right, the reveal off, a lapsed vote,
`/lang en`) — ten of sixteen checks pass; online (S3), `/leave` (S12) and six people still to play. **Q48** (a rating
pressed as the next game starts is lost) kept as built; **Q49** (with a category and a difficulty set, a table
alternated that cell's two or three pairs) **built** (`161e8b5`: wordgen's `pickWidening`; 852 tests), 6b's pool to
fill the small cells first. **Merged** (PR #25, `b422fe8`) and **deployed** (2026-10-15: prod on schema v5). **P6b (the
LLM word pairs) is built on the umbrella branch `feat/p6b-llm-words`** (2026-10-17,
[12 P6b](.tasks/analysis/20261002_party-game-telegram-bot/12_implementation-plan.md#p6b-outcome-2026-10-17),
[07 §9](.tasks/analysis/20261002_party-game-telegram-bot/07_game-whos-the-spy.md)): **Q50** decided first — **local LLMs
only, a primary and a fallback** (`local-chat` at `192.168.1.10`, `.149` behind it; the config refuses an address off
the LAN); the reference's `FailoverLlm` ported into wordgen; the generator — a zh-TW prompt with a JSON schema, OpenCC
(character for character, no phrase table) with a map of mainland words and 臺 → 台 folded (誰是臥底's comparison too), 07 §5.3's rules, no word twice in a
category, and **a review by the model** — shaped by dry runs against the servers; **the pool** (`WordPool`), keeping every
category × difficulty cell stocked with 10 pairs nobody has been dealt, the smallest cells first, in the background
(kicked at boot and after each deal; with the LLMs down a start draws what is stored); `WORDGEN_*`; `/admin`'s words;
**custom themes** (🎨 自訂主題 typed in ⚙️ — the engine's `SettingField.text` and `needs` — ▶️ waiting outside the handler
up to 30 s for one batch, **schema v6** `word_pairs.theme`); 950 tests, the golden transcripts unchanged, the image booted
(v0 → v6). **Q51** (its choices) **kept by the owner** (2026-10-17); its live checks
([18](.tasks/analysis/20261002_party-game-telegram-bot/18_word-generator-verification.md), seven dev sessions on 2026-10-17)
**pass, W1–W12** — the fallback, both servers down (a game still starts at once), custom themes (京都旅行, 量子力學, 股票,
化學, physics, 三國演義) — with their findings fixed on the branch (OpenCC's phrase table gone, no single characters, a
theme's own words with both of a pair in it, `/admin` asking each server, the dry cells kept); **merged** (PR #26,
`cf4cc84`) and **deployed** the same day (W13 ✅: prod on schema v6). Its live checks with the friends on `@BoardlessBot`
([17 §9–§11](.tasks/analysis/20261002_party-game-telegram-bot/17_spy-verification.md)): 2026-10-18 (four friends, a theme
of theirs, a retirement; **Q52** decided and built — a mode switch keeps the host's settings — merged as PR #27, `d73d7ce`,
prod since 2026-10-19) and 2026-10-25 (**ten friends online**: the 白板's guess, the word-leak refusal, the timers'
defaults, the take-back). The owner's solo check the same night ([17 §13](.tasks/analysis/20261002_party-game-telegram-bot/17_spy-verification.md)):
Q52 and the reveal off pass; `/leave` mid-game needed a second person (the table closes when its last person leaves),
and passed with a friend on 2026-10-27 ([17 §14](.tasks/analysis/20261002_party-game-telegram-bot/17_spy-verification.md):
five games, the speaker, the host and mid-vote leaving, no result for a leaver) — **P6's checks are done**, and
**`v0.1.0-alpha.6` is tagged** (on `5378eb8`, `main` with the code prod ran then, `d73d7ce`'s). **P7 (hardening and the first
release) was built on the umbrella branch `feat/p7-hardening`** (2026-10-28,
[19](.tasks/analysis/20261002_party-game-telegram-bot/19_p7-hardening.md)): **staging** — `docker-compose.staging.yml`,
`scripts\staging-up.bat` (`boardless-bot:candidate`, project `boardless-staging`, `127.0.0.1:18091`, refusing while
the dev bot runs), `.env.staging.example`, the release rehearsed there; **an external heartbeat** (`HEARTBEAT_URL`,
`HEARTBEAT_INTERVAL_SECONDS`: pinged while healthy, its host only ever printed; `/health`'s `heartbeat`); **Telegram's
errors by kind** (`metrics.telegramErrorKinds`, each kind logged once per boot; 17 O9); **R26 fixed** (the engine's
`scrubEnded`: an Avalon game ended mid-quest has its cards erased, and the older ones at boot); **`/history` removed**
(Q28); **the log-masking audit** (one leak — a failed delivery named its prompt — fixed); **the load test** (ten tables,
102 people, on a Telegram-like transport: no 429, nothing lost; `load.test.ts`); **a players' guide** in 繁體中文
(`docs/players.zh-TW.md`) — 968 tests in 59 files. The owner's checks ([19 §4](.tasks/analysis/20261002_party-game-telegram-bot/19_p7-hardening.md)):
staging rehearsed with a friend (H1, H2), **prod on P7's build `0895b2e` since 2026-10-28** (H3: the rehearsed image),
R26 with nothing to clean in prod (H7), `/history` gone on prod (H8); the heartbeat's H4–H5 deferred (no monitor for
now), H6 and H9 after the release. Merged (PR #31, `4ce5c3a`). **`v0.1.0` is released** (2026-11-02): the whole plan,
P0–P7, rolling up `-alpha.1` … `-alpha.6` ([release notes](docs/release-notes/v0.1.0.md)). **Still open:** online 阿瓦隆
and 狼人殺 with a table of people (from P3 and P4: table talk, the timers, the channels, the witch's late prompt) and Q6's
confirmation in a real game; real role art (白痴 not drawn yet); the friends' check of their notes; H4–H6 and H9 (19 §2);
Q34–Q35 (the dev tools). **The `0.2.0` cycle is open** (2026-11-03, `chore/open-0.2.0`; every `package.json` reads
`0.2.0`): its analysis ([20261103_restructure-and-ai-players](.tasks/analysis/20261103_restructure-and-ai-players/00_overview.md),
Q64–Q82 all decided, PR #35) retires the console, restructures the repository for two contributors (the owner and a
friend who builds AI players) and adds **AI players**, their own service `apps/ai`, in phases N1–N8. **Next:** N1,
`chore/retire-console`.

## Source of truth

- **Design / decisions:** [`.tasks/analysis/20261002_party-game-telegram-bot/`](.tasks/analysis/20261002_party-game-telegram-bot/)
  — read `00_overview.md` first; the plan is `12_implementation-plan.md` (with each phase's progress and deviations);
  every decision (Q1–Q33 and Q36–Q82 decided, Q34–Q35 open) is in `11_risks-and-open-questions.md` §2;
  the review before P6 is `14_review-before-p6.md`, the two-account live check `15_two-account-live-check.md`, the
  owner's dev tools (🎭, 矛盾, 🔮) `16_dev-role-pick-and-shield.md`, 誰是臥底's checks and their records
  `17_spy-verification.md`, the word generator's (P6b) `18_word-generator-verification.md`. **Role pictures** have their own folder,
  [`.tasks/analysis/20261012_role-images/`](.tasks/analysis/20261012_role-images/00_overview.md) (Q36–Q45 in its `11`,
  summarised in the main plan's). **CI's Actions minutes** too:
  [`.tasks/analysis/20261102_ci-actions-minutes/`](.tasks/analysis/20261102_ci-actions-minutes/00_overview.md) (the
  audit, the planned `verify` job, Q53–Q58, the re-measurement due 2026-11-16). **The October 2026 runtime CVEs**
  (Node2Shell, the eMudhra intermediates; PHP2Shell not applying):
  [`.tasks/analysis/20261030_runtime-cves/`](.tasks/analysis/20261030_runtime-cves/00_overview.md) (every runtime on
  this PC probed, the Node pin built on `fix/node-runtime-pin`, Q59–Q63). **The `0.2.0` cycle:**
  [`.tasks/analysis/20261103_restructure-and-ai-players/`](.tasks/analysis/20261103_restructure-and-ai-players/00_overview.md)
  (the console retired, the names and the layout, AI players, the refactor findings, working as two, planning with a
  page per folder in `artifacts/`; its plan is `09`, phases N0–N9, Q64–Q82). Keep those folders current while their
  phases are implemented; a new initiative gets a new dated folder (`.tasks/analysis/YYYYMMDD_<slug>/`).
- **`references/` is READ-ONLY and git-ignored** — see the hard rules in `AGENTS.md`.

## Ports, bots and endpoints

| Thing | Value |
|---|---|
| Production bot | `@BoardlessBot` (token in `.env.production` only) |
| Test bot | `@BoardlessTestBot` (dev, and staging from P7; token in `.env`) |
| `/health` | dev `http://localhost:8090/health` (loopback only), prod `http://127.0.0.1:18090/health`, staging (P7) `127.0.0.1:18091` — **not** 8080/18080/18081, which another bot already uses on this PC |
| Inbound ports | none (long polling) |
| Database | `DATA_DIR/boardless.db` (SQLite, WAL): dev `.\data\`, prod the `boardless-data` volume at `/data` |
| Node | **24.22.2**, to the patch: `.nvmrc` (CI), both `FROM` lines of `apps/bot/Dockerfile`, at or above `engines` (`>=24.22.1`, refused below by `.npmrc`'s `engine-strict`); the banner and `/health`'s `node` say which runs ([20261030_runtime-cves](.tasks/analysis/20261030_runtime-cves/00_overview.md)) |
| LLM (誰是臥底's word generator, P6b) | **local only** (Q50): primary `http://192.168.1.10:8000/v1` (`.150` when Q50 was decided; every boot banner since 2026-10-17 names `.152`), fallback `http://192.168.1.11:8000/v1`, both `local-chat` (Qwen3 on vLLM, thinking off); `WORDGEN_LLM_*`; optional — unset = the static list only |
| Docker | image `boardless-bot:<version>-<sha>` (`:latest` = prod, `:previous` = the image before the last deploy), each tagged build also named by its tag (`boardless-bot:0.1.0-alpha.4`) so `scripts\docker-up.bat <name>` redeploys it; compose project `boardless`; volume `boardless-data` |

## Git flow (harness rules)

The full conventions (branch names, phase branches, Conventional Commits types and scopes, PRs) are in
[`AGENTS.md`](AGENTS.md#git-workflow). The bootstrap commit (`d73d22c`: `CLAUDE.md`, `.gitignore`, the analysis
folder) was the one commit made directly on `main`; everything since lands through a branch.

**When a turn modifies files, end the response with both:**

> **Check live git state first.** Run `git branch --show-current`, `git status` and `git log --oneline -n <enough>`
> before asserting what is or isn't committed. Don't trust the session-start snapshot; live output wins.

1. **A branch assessment.** On `main`, propose a branch instead of committing to `main`. On a feature branch, keep
   same-concern changes there; recommend a new branch off `main` for an unrelated concern so each PR stays
   single-purpose.
2. **A commit message** in a fenced code block, Conventional Commits, no emojis.

Only create branches, commit, tag or push **when explicitly asked** — otherwise state the recommendation. Never
force-push, never skip hooks, never rewrite history that has been pushed.

## Versioning & releases

SemVer with one shared version string (every `package.json` reads `0.2.0`), tags `vX.Y.Z` on `main`, one root
[`CHANGELOG.md`](CHANGELOG.md) ([Keep a Changelog](https://keepachangelog.com)) whose `[Unreleased]` every PR adds to;
the milestone table is in [`AGENTS.md`](AGENTS.md#versioning--releases).

**Current release: `v0.1.0`** (2026-11-02, [release notes](docs/release-notes/v0.1.0.md)) — the whole plan, P0–P7
(the owner's decision, 2026-10-03), after a pre-release at the end of each phase from P2: `v0.1.0-alpha.1` after P2
(Avalon), `-alpha.2` after P3, `-alpha.3` after P4, `-alpha.4` after P5, `-alpha.5` between P5 and P6 (the role
pictures' merge, `8f74ea6`, tagged by the owner on 2026-10-13) and `-alpha.6` after P6. **Next release target:
`0.2.0`**, opened by step C's `chore/open-0.2.0` (2026-11-03): every `package.json` reads `0.2.0` through its
pre-releases — `v0.2.0-alpha.1` after the restructure (N1–N5), `-alpha.2` after AI seats (N6–N7), `-alpha.3`… with the
LLM players (N8), then `v0.2.0` (Q80; [09](.tasks/analysis/20261103_restructure-and-ai-players/09_implementation-plan.md)).

**Pre-release tags** are numbered from `.1` (never a bare `-alpha`): `-alpha.N` = the end of a plan phase (or a build
between phases worth naming, like `-alpha.5`), tested by
the owner and invited friends, `-beta.N` = the finished plan shared more widely (a trip, a bigger game night),
`-rc.N` = a release candidate.
They sort **below** the final (`0.1.0-alpha.1 < 0.1.0-beta.1 < 0.1.0-rc.1 < 0.1.0`), are tagged directly on a `main`
merge commit, and **do not** bump `version` or close `[Unreleased]`.

### Release procedure (`release vX.Y.Z`)

When the user types **`release vX.Y.Z`**, do the file updates in **A**, then print the deliverables in **B**. Typing
it authorises the **file edits only** — not the branch, commit, tag, push or GitHub release, unless the user asks.

**Pre-release variant** (`release v0.1.0-alpha.1`): a snapshot, not a release. Make **no file changes**. Check that
`main` is clean and green (A.1–A.2), then emit only deliverables 4–5 and the post-merge commands, marked as a GitHub
*pre-release*, and tag the image with the pre-release name so it can be redeployed by name
(`docker tag boardless-bot:<version>-<sha> boardless-bot:0.1.0-alpha.1`).

**A. Update the files.**
1. **Check live git state and scope:** `git branch --show-current`, `git status`, `git log --oneline -n 20`,
   `git tag --sort=-creatordate`. Find the previous stable tag (for `v0.1.0` there is none: the scope is the whole
   history). The release commit belongs on a short-lived `chore/release-vX.Y.Z` branch off an up-to-date `main`. Flag
   unrelated uncommitted work instead of folding it in. Use today's date (`YYYY-MM-DD`, Taipei).
2. **Verify it's green:** `pnpm typecheck`, `pnpm -r test`, `pnpm build`, `pnpm format:check`. A red run **blocks** the
   release — report the failure and stop.
3. **Close `CHANGELOG.md`:** a new empty `## [Unreleased]` above a new `## [X.Y.Z] - YYYY-MM-DD`, with everything that
   was under `[Unreleased]` moved beneath it (keep the `### Added/Changed/Fixed/Removed/…` subsections; don't rewrite
   history). Replace the `[Unreleased]` lead note with a headline paragraph: what the cycle delivered, the pre-release
   tags it rolls up, and a link to the release notes.
4. **Versions:** every `package.json` must read `X.Y.Z` (normally already true since step C opened the cycle). Bump
   only a file that lags; **never** bump to the next minor in the release commit.
5. **Release notes:** `docs/release-notes/vX.Y.Z.md` with operator-facing highlights — what's new by area (tables and
   lobby, each game, statistics, Telegram UX, ops); **upgrade/deploy notes** (SQLite `PRAGMA user_version` and the
   migrations it runs, new or renamed env vars against the `*.example` files, the Docker rebuild); known limitations;
   the pre-release tags rolled up. Link it from the "Releases" list in `docs/README.md` (newest first) and from the
   CHANGELOG headline.
6. **Rewrite every "current release" mention:** the status paragraph and **Current release target** above (the new
   release becomes current; the next minor opens), and the same in `AGENTS.md` and `docs/README.md`. Sweep for
   leftovers with
   `git grep -nE "v?[0-9]+\.[0-9]+\.[0-9]+(-(alpha|beta|rc)\.[0-9]+)?" -- "*.md" ":!references" ":!.tasks" ":!CHANGELOG.md"`.
7. **Format:** `pnpm format:check` again.

**B. Emit the deliverables** — five blocks, each in its own fenced code block, in this order:
1. The release commit message (`chore(release): vX.Y.Z`, with a summary body).
2. The pull-request title for `chore/release-vX.Y.Z` → `main`.
3. The pull-request description: summary, what the release commit touched, the verification run in A.2.
4. The GitHub release title for `vX.Y.Z` (e.g. `v0.1.0 — Avalon on Telegram`).
5. The GitHub release notes, condensed from `docs/release-notes/vX.Y.Z.md`.

Then list the **post-merge commands**. Tag the release PR's **merge commit on `main`**, only after CI is green on it
and after a **rehearsal on staging** — the release image on `@BoardlessTestBot` (stop `scripts\dev.bat` first —
same token) with a short game played end to end ([docs/deployment.md](docs/deployment.md#rehearse-on-staging-first)):

```powershell
git switch main; git pull
scripts\staging-up.bat         # builds boardless-bot:candidate = boardless-bot:X.Y.Z-<sha> (no -dirty), runs it
# play a short game on @BoardlessTestBot, /stats; then:
docker compose -f docker-compose.staging.yml down
git tag -a vX.Y.Z -m "vX.Y.Z"
git push origin vX.Y.Z
```

Publish the GitHub release (Draft a new release → the tag → paste 4 and 5), then deploy **the image that was
rehearsed**, not a new build; its boot line must read `starting boardless X.Y.Z+<sha>` with no `-dirty`:

```powershell
docker tag boardless-bot:X.Y.Z-<sha> boardless-bot:X.Y.Z
scripts\docker-up.bat X.Y.Z    # waits until healthy; /health must show version X.Y.Z
# rollback, if needed:  scripts\docker-up.bat previous
```

Deploy **between game sessions**: a rules change can end games in flight ([03 §6](.tasks/analysis/20261002_party-game-telegram-bot/03_target-architecture.md)).
End with the branch assessment from **Git flow**.

**C. Post-tag step (open the next cycle)** — a separate, later PR (`chore/open-X.Y+1.0`), **only when asked**: bump
every `package.json` to the next minor, give `[Unreleased]` a one-line "heading for `X.Y+1.0`" note, and update
**Current release target**. The version then stays put through that cycle's pre-releases.

## Common commands

Run from the repo root. `pnpm --filter` matches the **package name**, not the directory. Full workflow:
[`docs/development.md`](docs/development.md).

```bash
pnpm install                      # install all workspaces (compiles better-sqlite3)
pnpm build                        # build packages → apps
pnpm typecheck                    # tsc across workspaces, tests included
pnpm -r test                      # every package's vitest suite
pnpm --filter bot exec vitest run test/<file>.test.ts   # one test file
pnpm --filter bot exec vitest run -t "<test name>"      # tests matching a name
pnpm format                       # prettier --write .   (format:check = --check .)
pnpm dev                          # the bot in watch mode on the test bot
pnpm console                      # the multi-seat simulator (dev only; `pnpm console < script.txt` runs unattended)
UPDATE_GOLDEN=1 pnpm --filter console test   # rewrite the golden transcripts after an intended change
pnpm env:check                    # env files vs their *.example templates, by key name only
pnpm db:reset                     # wipe the DEV database (refuses staging/prod; --dry-run lists the files)
pnpm stats:rebuild                # recompute every finished game's statistics from its event log
pnpm art:check --list             # the role pictures in art/ (or a delivery's folder): the report, every folder's files
```

Windows scripts: `scripts\dev.bat` (checks `.env`, builds the workspace packages, runs `pnpm dev` with live logs),
`scripts\console.bat` (builds the packages, runs the console) and `scripts\docker-up.bat` (builds
`boardless-bot:<version>-<sha>` and deploys it as `:latest`, keeping the outgoing image as `:previous`;
`docker-up.bat <tag>` deploys an existing image, `docker-up.bat previous` rolls back) and `scripts\staging-up.bat`
(P7: builds `boardless-bot:candidate`, also `<version>-<sha>`, and runs it on the test bot as project
`boardless-staging`, `127.0.0.1:18091`; refuses while the dev bot runs). `node scripts\image-tag.mjs`
prints the build tag.

## Environment notes

- **Windows + PowerShell 5.1** is the primary shell: `$env:VAR`, `$null`, `;` / `if ($?)` (no `&&`). Bash scripts are
  for Git Bash and CI only. `.bat` files must be **CRLF** (`.gitattributes` enforces it); everything else is LF.
  **Git Bash's `sed -i` rewrites a file with LF line endings** — never use it on a `.bat`: write the file whole
  (`printf '%s\r\n' …`) or edit it in an editor. For Markdown and code, prefer the Edit tool over shell substitutions:
  backslashes and escapes get eaten on the way (a `\b` once landed in a doc as a control character).
- **Config via `.env` at the repo root**, loaded by `loadEnvFile()` whatever the cwd; a variable that is already set
  wins. `config.ts` loads no file. `APP_ENV` is `dev | staging | prod`. Every key: [`docs/configuration.md`](docs/configuration.md).
- **Tokens:** never in docs, commits, logs or chats. The first `@BoardlessBot` token was pasted into a chat on
  2026-10-02; the owner **revoked** it the same day, and only the new one goes into `.env.production`.
- **One bot token = one polling process** (a second one gets HTTP 409): dev and staging share the test bot and take
  turns; prod has its own token.
- **Datastore: SQLite** (better-sqlite3, WAL), one file in `DATA_DIR`, chosen over Postgres on purpose
  ([08 §1a](.tasks/analysis/20261002_party-game-telegram-bot/08_data-model-and-statistics.md)). Schema versioned with
  `PRAGMA user_version` (v1 P0: `users`, `audit`; v2 P1: `tables`, `seats`, `games`, `game_events`, `game_players`,
  `ui_messages`, `users.active_table_id`; v3 after P2's live checks: `tables.public`; v4 after the two-account live
  check, on `feat/live-check-2`: `tables.art`, `games.art`; v5 with P6a: `word_pairs`, `games.pair_id`,
  `pair_ratings`; v6 with P6b: `word_pairs.theme`) and **additive migrations**.
  Dev and prod use separate databases; nightly backups (P3) go to `DATA_DIR/backups`. v2 is in prod (since the first deploy), so a schema
  change is always a new migration; an image older than the database refuses to start, so a rollback across a
  migration needs a backup.
- **Library versions (the Q13 trial, P0):** the newest majors, with no fallback needed — TypeScript 7.0, vitest 5
  (+ vite 8 as its peer), better-sqlite3 13, dotenv 18, grammY 1.46 + auto-retry 2, Prettier 3.9, tsx 4.23, Node 24
  (pinned to 24.22.2 since the runtime CVEs; see the table above);
  since P1 also zod 4.6 (game settings) and fast-check 4.10 (property tests). better-sqlite3 13 **compiles from
  source** at install: this PC has the VS 2022 Build Tools; the image installs `python3 make g++`.
- **The workspace packages are imported built** (`packages/*/dist`): `pnpm build` before `typecheck`/tests and after
  changing the engine or a game; `dev.bat` and `console.bat` build them first, but `pnpm console` alone runs the
  last build (a UI change shows only after `pnpm build`).
- **Formatting:** run Prettier before finishing a change to any `.ts`/`.mjs`/`.json`/`.yml`. Markdown and `.tasks/`
  are ignored on purpose (Prettier would pad every table), and CI starts no run for docs-only changes (but
  `docs/role-art.md` and `art/`, which `role-art.test.ts` reads; see `ci-plan.mjs`'s `TEST_INPUTS`). If
  `format:check` names a file you didn't touch, its copy has CRLF endings: `pnpm format` fixes it.
