# Development

How to build, test and try Boardless on your machine. There is no dev server: a change is tried on **staging**, the prod
images on the test bot with the dev tools on. Windows + PowerShell is the reference environment; the code is
cross-platform and ships in a Linux Docker image.

## Prerequisites

- **Node 24.22.1 or later on the 24 line** (`.nvmrc` names the one the image and CI run, 24.22.2) and **pnpm**
  (`corepack enable`; the repo pins pnpm through `packageManager`). Older Nodes have CVE-2026-111497, the Brotli
  decoder's remote code execution, and trust eMudhra's compromised intermediates: pnpm refuses them (`engines` with
  `engine-strict` in `.npmrc`, `ERR_PNPM_UNSUPPORTED_ENGINE`). Install a 24.x from `https://nodejs.org/dist/`, not
  "the LTS", which is 26 since 2026-10-28. Moving the pin means `.nvmrc`, the two `FROM` lines in each Dockerfile
  (`apps/bot/Dockerfile` and, since 0.2.0's N7, `apps/ai/Dockerfile`), and `engines` if the minimum moves.
- **A C++ toolchain for better-sqlite3**, which compiles its native addon during `pnpm install`: on Windows the
  Visual Studio Build Tools with "Desktop development with C++", and Python 3. The owner's PC has both (VS 2022
  Build Tools).
- **The libraries** are the newest majors, with no fallback needed (the Q13 trial, P0): TypeScript 7.0, vitest 5 (+ vite 8
  as its peer), better-sqlite3 13, dotenv 18, grammY 1.46 + auto-retry 2, Prettier 3.9, tsx 4.23; since P1 also zod 4.6
  (game settings) and fast-check 4.10 (property tests). The image installs `python3 make g++` for better-sqlite3.
- **Docker Desktop**, which runs staging ([First run](#first-run)) and builds the production images.
- **The test bot's token** (below). Never the production one: a token allows one polling process, and a second
  process on the same token gets HTTP 409.

## The test bot (@BotFather, once)

1. In [@BotFather](https://t.me/BotFather): `/newbot` → name `🧪 免帶桌遊（測試）` → username **`BoardlessTestBot`**
   (if it is taken, any `Boardless…TestBot`: only the production username is public-facing).
2. **Bot Settings → Allow Groups → Turn off**, on this bot and on `@BoardlessBot`: the bot plays in private chats
   only, and stays silent in a group anyway.
3. Put the token in `.env.staging` (next section) and nowhere else: not in a doc, a commit, a log or a chat. A token
   that leaks gets `/revoke`d at once.

The bot sets its own name, description and short description at boot (with the 🧪 test-bot texts), and its command
menus, so there is nothing else to configure in @BotFather.

## First run

```powershell
pnpm install                                        # all workspaces; compiles better-sqlite3
pnpm build; pnpm -r test                            # needs no token and no network
Copy-Item .env.staging.example .env.staging         # then fill in TELEGRAM_BOT_TOKEN and OWNER_TELEGRAM_ID
Copy-Item .env.ai.staging.example .env.ai.staging   # the AI players' LLM; without this file only the baselines play
pnpm env:check                                      # both have every key of their templates (names only, never values)
scripts\deploy\staging-up.bat                       # builds both images from this working tree, runs them on the test bot
```

**After a change, run `staging-up.bat` again:** it builds what changed and waits until the bot polls, in under half a
minute as a rule ([what it does](deployment.md#rehearse-on-staging-first)). A game in progress resumes. Run it after
editing `.env.staging` too: a container reads its env file when it is created, not at a restart. On macOS or Linux:
`docker compose -f docker-compose.staging.yml up -d --build --wait`.

Your Telegram user id: message the bot once and read the log line `[bot] <your id> -> /start`, then put it in
`OWNER_TELEGRAM_ID` and start staging again. The template makes the test bot invite-only (`WHITELIST_ENABLED=true`):
approve a friend with `/whitelist <their id>` from your own account (they see their id when the bot turns them away,
with a copy button).

The first log lines say exactly what was loaded — check them whenever something looks off:

```
starting boardless 0.3.0+31a7f03 (env=staging, node 24.22.2, TZ=Asia/Taipei, lang=zh)
  env file : none (the env comes from compose or the shell)
  root     : /app
  data     : /data
  health   : *:8090/health
  telegram : token set; owner 123456789, 0 blocked, whitelist on
  tables   : 4-digit codes, idle close 120 min, idle game end 12 h, outbox 25/s
  ai       : http://boardless-ai:8091, 30000 ms an answer, 4 at once, think 3000-9000 ms
games: avalon, werewolf, spy, toy; dev tools on (fake players, /dev)
database /data/boardless.db (schema v7)
/health listening on *:8090
telegram @BoardlessTestBot starting long polling
telegram long polling started
```

After a restart with a game in progress, a `recovery: 1 game(s) resumed, 0 ended` line follows.

**The log:** `docker compose -f docker-compose.staging.yml logs -f` follows it, and `staging-up.bat` keeps the last
build's in `logs\staging\` (git-ignored). After a live check, point the agent at them instead of pasting the console — a
long log gets cut off in a chat. The lines are masked.

Without a token the bot still boots and serves `/health` (503, `telegram: "disabled"`), which is how `land check` and CI
start it.

## Playing a test table

Staging offers prod's three games, **阿瓦隆** ([how it plays](games/avalon.md)), **狼人殺**
([how it plays](games/werewolf.md)) and **誰是臥底** ([how it plays](games/spy.md)), and **多數決** (Majority), the
toy the framework was built with, never in prod. The steps below are Avalon's. A 誰是臥底 table is the same from four seats
(`/dev fake 5`): fake players describe with a line that fits any word, and vote. A Werewolf table is the same up to ▶️
(`/new 狼人殺`, `/dev fake 8` for nine seats or `/dev fake 11` for twelve): fake players pick and confirm at night, pass
their steps, end their speeches and vote at once. Your own night pick is a seat, then ✅ 確定.
As a wolf you lead the fake wolves: they follow your pick (👁 shows theirs, ✓ once confirmed), and your ✅, the last,
decides. In person the night lasts at least 20 seconds, so dawn comes on its own a little after your ✅. With the
sheriff on (the default) the first dawn opens the election — fake players run now and then, withdraw and vote — and
by day ⚡ 發動技能 on your card opens your own abilities (the knight's and the special wolves come with
⚙️ 角色 自訂); `/dev as 9` puts you in a fake's seat to play its role.

1. In the test bot's chat: `/start` → 🎲 開新桌 → 🏰 阿瓦隆 (or `/new 阿瓦隆`, `/new avalon`). The lobby card is pinned, with
   your host buttons and the roles at the current size.
2. Friends join with `/join <code>`, by sending just the code, or through the invite link (📤 on the card, 📋 behind
   ⋯ 更多).
3. Alone? **`/dev fake 9`** seats nine fake players, and 🧪 → 🎲 補到 N 人 on the card as many as it takes (owner only, dev
   tools on). They play their turns at once: a fake leader picks a random team, fakes vote, good fakes play Success and
   evil ones mostly Fail, a fake Assassin guesses. **`/dev as 3`** swaps you into fake player #3's seat, to see the game
   from there.
4. ⚙️ settings (the roles, how roles learn what they know, the fifth rejection, the first leader, vote changes; the
   mode), 🔀 seats (tap players in clockwise order), ⋯ 更多 (👥 players: remove, make host; 📣 public, 🔒 lock, 🏁 close),
   then ▶️ 開始遊戲.
5. Every seat gets one card, always the last message of its chat. It first asks you to look at your role: 👁 is the popup
   with the secret, 🖼 your role's picture (from `art/`, else its placeholder: [role-art.md](role-art.md)). ▶️ 準備好了 (or 20
   seconds) turns the same message into the game: the leader taps or types seats (`1 3 4`), everyone votes (in person also
   typed: 贊成/反對, approve/reject), the team plays its cards. 👁 and 📜, the vote track, stay on the card, 🖼 goes behind ⋯;
   `/table` sends the card again; `/leave` asks first during a game.
6. At the end the card turns into the result: ▶️ 再來一局 plays again, 🎮 換遊戲 changes the game at the same table, 📜 復盤
   opens the review.
7. Restart the bot mid-game (`docker compose -f docker-compose.staging.yml restart boardless-bot`): the game resumes,
   every card marked "🔄 已恢復".

`/dev` with no argument prints its usage. The dev tools exist only outside prod (`DEV_FAKE_PLAYERS`, which staging's
compose file switches on); for anyone but the owner `/dev` answers like an unknown command.

### Testing one role: 🎭, 矛盾 and 🔮

Testing the witch at six seats used to take a re-deal per try — one deal in six — and then a first night or day she
might not survive; testing the hunter meant waiting for someone to kill him
([16](../.tasks/analysis/20261002_party-game-telegram-bot/16_dev-role-pick-and-shield.md)). Owner-only dev tools save
the re-deals and the waiting:

- **🎭 Pin your role** (阿瓦隆 and 狼人殺). Your own lobby card — host or not — ends with **🧪 開發工具**: it opens a menu
  on the card with the roles a deal at this count hands out (at the game's minimum while fewer sit, so you can pick
  before `/dev fake`). Tap one (✓) and every deal from then on gives it to your seat, until **🎲 隨機** — rematches,
  other tables and restarts included; the card says "🧪 開發：你會拿到 女巫". Typed: `/dev role 女巫` (or `witch`, or a
  part of a name), `/dev role` to see the choices, `/dev role off`. The rest of the deal stays random.
- **矛盾** (狼人殺): one of two, or neither. On the same menu, **🛡️ 盾** starts every game with you shielded: nobody else's
  kill, poison, exile vote, hunter's or wolf king's shot, white wolf king's take or knight's duel can take you out — a
  kill decided before you turned it on does nothing at dawn — and fake players aim elsewhere, so the game goes on
  around you. **🔱 矛** is the opposite: every fake player's kill, check, poison, shot, take, duel, vote and badge goes to
  you, and the guard and the antidote never cover you — so as the hunter you die to the pack the first night and shoot,
  as 狼王 the pack or the day takes you, as the idiot you are voted out. During the game **🔱 矛｜🛡️ 盾｜關** behind your
  card's ⋯ switches it (🛡️ 盾 through the night and 🔱 矛 during the day's speeches gets you voted out, not killed);
  `/dev shield [on|off]` and `/dev spear [on|off]` do the same typed (in a lobby they set the preference; `off` turns
  either off). It follows you on `/dev as`, and every card marks your seat 🛡️ or 🔱. Your own moves stay yours, and a
  real player's are theirs: the spear moves fake players only.
- **🔮 透視** (both games). On the same menu, or `/dev god [on|off]`: while a game runs, your card's ⋯ lists every fake
  player's role, a line per role, 💀 on the dead — never a real player's. (Not "上帝視角": that is 狼人殺's house rule
  for the dead.)

They are kept in `dev-prefs.json`, beside staging's database in its volume, so a new build keeps them. They are rigged
games — keep them off when a friend's account plays a check with you.

## Golden transcripts

The bot's tests include **fourteen golden transcripts** (`apps/bot/test/transcripts/`): each script plays a table through
the bot's own core — ten simulated players (小明, 阿華, 小王, Amy, Ken, …; player 1 is the owner), an in-memory database,
the memory transport and a clock that only moves when told — and everything it prints is compared byte for byte with
its `.out` file: every message, edit and pin each player got (spoilers marked `‖like this‖`, 🔕 silent, 🔒 protected)
and every log line. They play a whole five-player Avalon game, ten seats with fake players, seven online with the Lady
and the timers, Werewolf at nine seats in person, at twelve online and at twelve in person with the sheriff and the
advanced roles, at six in person with the two-part night (🌙 夜晚兩段: the other in-person scripts turn it off in ⚙️), at
six with the owner's dev tools (the witch pinned, 🔮 on, 🛡️ 盾 toggled, then 🔱 矛 and the owner voted out), 誰是臥底 at
six seats in person (a PK tied twice, the spy caught in a PK, the result's 👍) and online (descriptions typed and
relayed, one with the word refused) and online with four AI players (0.2.0: seated with 🤖 補到 6 人, played by a stub
AI service), one such table changing its game twice and back, then closed from `/new` (0.3.0: 🎮), and the toy game's two.

A script is what each player types (`/new 阿瓦隆`, `1000`, `1 3 4`, `/dev fake 4`) and meta-commands (`:as`, `:tap`,
`:wait`, `:restart`, …): [`apps/bot/test/transcripts/README.md`](../apps/bot/test/transcripts/README.md) lists them,
and what to know when writing one. After an intended change to what players see, rewrite them and review the diff like
code (`pnpm build` first: the tests play the games built):

```powershell
$env:UPDATE_GOLDEN = '1'; pnpm --filter bot exec vitest run test/transcripts.test.ts; Remove-Item Env:UPDATE_GOLDEN
git diff apps/bot/test/transcripts/golden
```

To try a table by hand, use the test bot with fake players ([above](#playing-a-test-table)).

## Everyday commands

Run from the repo root. `pnpm --filter` matches the **package name** (`bot`), not the directory.

```powershell
scripts\deploy\staging-up.bat   # this working tree on the test bot
pnpm build                   # tsc build, packages → apps (the apps import the packages built: build first)
pnpm typecheck               # tsc across the workspace, tests included
pnpm -r test                 # every package's vitest suite
pnpm --filter bot exec vitest run test/bot.test.ts   # one test file
pnpm format                  # prettier --write .
pnpm format:check            # prettier --check . (the whole repo, as the gate checks it)
pnpm docs:check              # the Markdown's links, anchors and cited headings (in the gate; CI doesn't run it)
pnpm env:check               # env files vs their templates, by key name
pnpm art:check --list        # the role pictures in art/: the boot's report, then every folder's pictures
curl.exe -s http://127.0.0.1:18091/health   # staging's bot; its AI service is on 18093
pnpm --filter ai arena -- --game werewolf --games 50   # AI players in whole games, no bot: the numbers per profile
```

**AI players on staging** (0.2.0): an online table's host has 🤖 +1, with each game's baseline and, when
`.env.ai.staging` names the local LLMs, its `steady` player (N8's `spy.steady`, `werewolf.steady` and
`avalon.steady`), and 🤖 補到 N 人, which seats the `steady` one. **The arena** plays whole games with no bot, Telegram or database — the profiles of a
`--mix` against each other, `fake` players too, on the mock LLM or the local ones (`--llm mock|openai`), several at once
with `--parallel` — and prints each profile's wins by side and role, the game's own numbers (誰是臥底's votes that found
the spy, 狼人殺's votes on a wolf, 阿瓦隆's votes that were right), its refusals and fallbacks, its answers' times and tokens; its options and rules:
[apps/ai's guide](../apps/ai/AGENTS.md#the-arena-arena).

**Formatting:** run Prettier before finishing a change to a `.ts`/`.mjs`/`.json`/`.yml` file. Markdown is left alone
on purpose. If `format:check` names a file you didn't touch, your copy has Windows line endings: `pnpm format` fixes
it, and git stores LF anyway (`.gitattributes`). `.bat` files are the exception: they must stay CRLF.

## Tests

Every package's tests run with vitest, with no network and no token (`pnpm build` first: the apps import the
packages built).

| Package · suite | Covers |
|---|---|
| engine · `toy`, `testkit`, `rng`, `helpers` | the toy game's rules table; **properties** with fast-check over hundreds of seeds — every random game ends, a replayed log rebuilds the same state, the same seed plays the same game, and no viewer can tell another seat's secret; a game's scrub applied as the store does; the pinned RNG; seat-list parsing; the registry |
| game-avalon · `rules`, `properties`, `ui`, `card` | 05 §11's matrix: the tables and presets, who knows what, team picks, vote math, five rejections and the auto-approve variant, the two-Fail quest, the Lady of the Lake (eligibility, a result the holder alone sees), deadlines and every default, the assassination, table talk, typed input, fake players' moves, the D10 erasure, stats; **properties** over hundreds of random games — termination, exact replay of the erased log (with deadlines passing too), determinism, and secrecy (votes; quest cards, hidden from everyone; the leader's draft; the Lady's pick and findings; the Assassin's pick; roles a viewer can't tell apart); the board and role cards the same for every role, popups ≤ 200 characters, English with no Chinese left, the record and the highlights |
| game-werewolf · `rules`, `properties`, `ui`, `card` | 06 §13's matrix: the dawn table (guard × save × poison × target, 空刀, 同守同救 both ways, the poisoned hunter), the witch's two questions (the antidote, then the poison), self-save, potions and sight, the guard's nights, the wolves' decision, ties and the "agree" rule, one `NightMove` per move, the shortest night, the death steps, speeches, the vote and its ✅, the PK, the idiot, the hunter, the win checks in action order, deadlines and defaults (one `DefaultsApplied` at night; a pick standing, an unconfirmed ballot counting), table talk, no typed input, stats; **properties** over hundreds of random games — termination, exact replay, determinism, consistent deaths, secrecy (a pick, the witch's potions, last night's guard, a ballot, roles a viewer can't tell apart) and the same night prompt and death step for everyone; the board, the prompts and the role card the same for every role, popups ≤ 200 characters at twelve seats, English with no Chinese left, the record and the review; the card at each question and at every step of random games (every option once, the same words for every living seat, the same table on every card) |
| game-werewolf · `full`, `ui-full` | P5: the role registry and 自訂's special wolves; the sheriff election (held before the dawn, secret choices, 退水, the PK, every way it ends, its deadline); the sheriff's order, 1.5 votes and the badge (an idiot sheriff's too); the self-destruct (refusals, the badge lost or the election deferred, the white wolf king's take); the wolf king's shots; the knight's duel both ways and as sheriff; the new stats; their screens, ⚡'s included, alike for everyone and within 200 characters |
| engine · `speech` | the speech turns: the order round the table, passing, the speaker's relay and deadline |
| bot · `werewolf` | Werewolf through the whole core, on its card since 0.3.0's U5: the lobby and its page of finer rules, the same night card with ✅ and 👁 in every chat, picks and ✅ edited in place without moving the step, the last wolf's tie refused with a popup and no log line, a log that names no role at night, dawn after the shortest night on the card (no message of its own), ⏭️'s question on it too, a death's step, speeches, votes by tap and ✅ (typing is no move), the wolves' channel online, its words gone at dawn, a night across a restart, a whole nine-seat game against fake players with the review, the record and `/stats`; P5's `/boom` refused alike and unlogged then accepted, ⚡ 發動技能 alike for everyone, and the election before the first dawn |
| bot · `runtime` | a game end to end with exact chat contents; stale presses; the step token and snapshots; deadlines; **recovery** after a restart (same state, 🔄 cards, nothing sent twice); the first page; fake players and `/dev`; the D10 erasure hook |
| bot · `avalon` | Avalon through the whole core, on its card since 0.3.0's U4: the lobby's roles line and settings, the deal, team picks (taps, typed, refused), votes, a quest with a good player's Fail refused and both cards erased from the log and the snapshot, five rejections, `/role`, `/history` and 📜, a restart mid-quest, a rematch, the Lady with the owner as holder, an online game timed, reminded and defaulted (and across a restart), the host's 🔔 and ⏭️, a seat that left, a quiet host taken over, the evil channel, a whole ten-seat game against nine fake players |
| bot · `relay`, `stats`, `admin` | table talk at an online table (and none in person, the one-a-second guard, never logged); `/stats` and `/top` against fixture games, the stats rebuild; nightly backups (backup days across time zones, rotation) and the owner's `/admin` (maintenance mode, ending a table, a backup now, AI players switched off and each profile's results by role) |
| bot · `tables` | `/new`, joins (command, bare code, deep link), the lobby card, leaving, host powers, starting, idle sweeps, `/name`, `/rules`, 403 → 📵 |
| bot · `entry` | 0.3.0's U2, the way in: `/start`'s buttons and 📖; 🎲's page, set as the host's last table was; 🎲 under what a table leaves behind; the card back for text nobody reads |
| bot · `menus` | 0.3.0's U2: every page behind a lobby card, found by pressing its buttons, at each game's largest table, in both languages and modes and under every value of every rule, no taller than a phone's screen, no label cut and no row of three buttons where two fit (`helpers/phone.ts`, the ruler) |
| bot · `widen` | 0.3.0's U3: a message with buttons made as wide as a phone lets it be, and its buttons with it — the blanks, where they go, what is left alone, a spoiler still over its words |
| bot · `change-game` | 0.3.0's U1, 🎮: two taps by the host and what stays, for the host alone and between games, an old ⚙️ button expired; whose rules come back (the defaults, the last finished game's, the other mode's, a typed theme at its own table only), for a new table too (U2); the last game drawn as its own; AI seats taken over by the new game's player of their name; more people than the new game seats, the seats without a person that leave, and why; `/new` by the host of an open table: the question, both its answers, who is still refused |
| bot · `card`, `spy-card` | 0.3.0's U3: a game on one card — when it is sent again with a buzz and when it is only edited (Q8's 30 seconds), its pages (📜, ⋯, the questions), the talk above it, what is typed deleted, a restart (one between the old card and the new one too), cut to a phone's screen; and random games of 誰是臥底 in which nobody else's move may shift an open question's place, lines, rows or width |
| bot · `result` | 0.3.0's U6: a finished game on its card — what is on it for the host and the others, 📜 and back, a game ended early; the taps to a rematch and to another game, a friend who joins or leaves, ⚙️ and `/end` under it, a quiet host replaced; the 📜 of an evening's games, after a restart too, or why not; what is typed there; all that a finished game leaves in a chat; a phone's screen at each game's largest table |
| bot · `avalon-card` | 0.3.0's U4: random games of 阿瓦隆 held to the same (the harness: `helpers/card-games.ts`), and what the phones on one table must not tell — a refused Fail, whom the assassination waits for, at its start, at 🔔, when the Assassin leaves, after a restart |
| bot · `werewolf-card` | 0.3.0's U5: random games of 狼人殺 held to the same, and what the phones on one table must not tell — which ring at nightfall, at 🔔 and halfway, how often each card changes in a night, the witch's turn, a dead player's phone, ⚡ on every living player's card, the wolves' words gone at dawn |
| bot · `transport` | the callback codec (≤ 64 bytes, forged data refused) and the outbox (FIFO, coalescing, retire/sweep, pins, 403, 400s, network retries, pacing; the card, always last, and the talk above it) |
| bot · `bot`, `bot-setup` | the offline bot over the full core: `/start`, `/help`, fallbacks, the deny-list, other bots, groups, the invite gate, `/whitelist`, a table played through Telegram, an Avalon team typed as `1 3 4` and voted on, log masking, `TelegramTransport`; menus, the profile sync, auto-retry, the API call counter |
| bot · `config`, `env`, `store`, `store-tables`, `health`, `access`, `i18n`, `copy`, `message-limit` | every env key and its fail-loud cases, env file loading, the migration runner and every repository, `/health`, access rules, copy limits and translations, message splitting |
| engine · `dev`, game-werewolf · `dev`, bot · `dev` | the owner's 🎭, 矛盾 and 🔮 ([16](../.tasks/analysis/20261002_party-game-telegram-bot/16_dev-role-pick-and-shield.md)): `pinRoles` (a swap after the shuffle, nothing more drawn); Werewolf's shield move by move — the wolves and the poison refused secretly, harmless picks passing, dawn sparing a kill decided before, the vote, a death step's aim, the duel, turning it on mid-phase, off again — with a property over 150 random games (the pinned, shielded seat 1 is always the witch and never dies of anyone else's move); the spear — the fake wolves, seer, guard and witch on it or off it, shots, ballots, duels — with a property over 120 random games (every fake aim, duel, ballot and badge it can draw goes to seat 1); `seatRoles`; through the bot: 🧪 on the owner's card only, the menu, a pin dealt and dealt again, `/dev role`, an Avalon pin, the board's 矛盾 buttons, `/dev as`, a restart, a whole nine-seat game with the owner shielded and one with the owner a speared hunter (killed the first night, shooting), 🔮 at both games, `dev-prefs.json` |
| game-spy · `rules`, `properties`, `ui`, `card` | 07 §7's matrix (P6a): the deal and its counts, one word each, the civilians' word drawn, round 1 never the 白板, the pin; nobody's side in a view; descriptions in person and online, the word-leak check (secret, own word only); the vote, the PK and its second tie; the win checks both ways, the 白板 with the spies; the guess; deadlines and defaults; a seat leaving at each stage; table talk; fake players; stats; **properties** — termination, exact replay, determinism, and secrecy (a ballot, the roles of two seats still in), each checked to fail on a leaky view, and C3's log property; the card, the board, the prompts and the section the same for every side, no word but in 👁, popups ≤ 200 at twelve seats, English with no Chinese but the words; the card in each stage and at every step of random games (every option once, no word, the same for every living seat) |
| wordgen · `pairs`, `words`, `pick` | the static list held to 07 §5.3's rules (2–6 Han characters, neither inside the other, no pair twice, no word in two pairs, none blocked, enough per category and difficulty); `normalizeWord` (the variants folded), `pairKey`, `pairProblem`; `pickPair`'s fresh, table and oldest picks |
| llm · `failover`, `local` | P6b, moved in 0.2.0's N5: the ported `FailoverLlm` (pass-through, failover with its cooldown, the background check, HTTP statuses, a cancel that isn't a failure, both failing) and `modelNameWarnings`; `isLocalHost`'s local and hosted addresses (Q50) |
| ai-protocol · `contract`, `observe`, `answer`, `schema` | 0.2.0's N6a: what each message takes and refuses, the limits; a request field by field (options and labels, deadlines, talk, news, what isn't in it) and secrecy over random games of the toy game; the LLM's answer schema, each answer it takes read as an `ActResponse`; `schema/v1.json` equal to the contract. Each game's `properties` compares the request too |
| wordgen · `generate`, `pool` | P6b: the request (prompt, schema, the lists kept short); the tolerant parse (fences, `<think>`, a cut-off answer); OpenCC and Taiwan's words; the screening's every reason; the review; `generatePairs` against a mock LLM (good batch, malformed, empty, cut off, timeout, abort); the pool's plan (smallest first, ties, a skipped cell, a batch's bounds) |
| bot · `word-pool`, `word-llm`, `spy-themes` | P6b: the pool against a mock LLM — the static list's thirteen two-pair cells first, what is stored (`source`, `model`, `prompt_version`), no word in the log, the waits after a malformed answer and a server down, a stale cell, a cancel at shutdown, a target of 0, a game starting with the LLMs down; the clients from the config and the banner line; custom themes through the core — typed in ⚙️ (refused when too long, forgotten on a command, cleared with 🗑️), ▶️ waiting for a batch and dealing from it, a rematch without waiting, the LLMs down, the 30 s deadline, a table changed meanwhile, a second ▶️, a shutdown, no theme without the LLMs; the typed theme masked in the log (`bot`) |
| bot · `spy`, `word-pairs`, `store-word-pairs` | 誰是臥底 through the core: the categories agree, a deal from SQLite linked to its game, the card and 👁 (no word in any message or log line), a six-player game in person to the end with `/stats`, online descriptions relayed and refused, leaving, 👍/👎 on the result (✓, taken back, retired after three 👎, expired after a rematch or for someone who didn't play); the content source (category and difficulty, falling back, the table's and the players' recent pairs, the same pair for the same seed, a kind without a source refused); schema v5's repository (the boot's sync, candidates, recent pairs, ratings) |
| bot · `load` | P7's load test (14 C11): ten tables at once — four 狼人殺 of twelve, three 阿瓦隆 of ten, three 誰是臥底 of eight, every seat a person played by the runner's `autoplay` after a think time — against a transport like Telegram's (an 80 ms round trip, a 429 costing a second above 30 calls in a second), on one manual clock the driver moves to the next thing due: every game ends, no 429, nothing failed or dropped, at most 25 calls in a second, and how long a player waits for their buttons (`test/helpers/load.ts`; `LOAD_REPORT=1` prints the numbers) |
| bot · `ai`, `ai-lobby` | 0.2.0's N6b, against a stub AI service: what an AI seat reads (a request of the contract, in the host's language, never a person's seat) and its moves applied as a person's (a press, typed text, a refusal and why, a stale step), its think time from the seed; asking a seat the game waits on once, the fallback at `respondBy`, after three refusals and with the service down, "nothing yet" asked again only on a change, `AI_MAX_CONCURRENT`, the news and the game's end told, a restart; the client over HTTP (failures by kind, never a body); table talk as news, an AI seat's words relayed and two AI seats alone falling silent (Q85); a log that tells no AI seat's role, its totals at the game's end; whole online games of 誰是臥底 and 狼人殺 with AI seats; the host's 🤖 (+1, 補到 N 人 and who it seats, the profiles offered here, the names, 👢, the limits and `AI_MAX_SEATS`, host only, in person refused), the profiles' cache (the environments, a name too long, a failure kept quiet) |
| bot · `transcripts` | the golden transcripts ([above](#golden-transcripts)): fourteen scripts played through the core, every player's chat compared byte for byte with its `.out` file |
| llm · `provider`, `think`, `usage`, `mock` | 0.2.0's N7: the providers a config names (`openai` local only in every environment, `mock` in dev only, none), `think` per call, the tokens a server reports, the mock fitted to a schema from a seed |
| ai · `config`, `catalog`, `service`, `server`, `architecture` | 0.2.0's N7, the AI service: its own env file and the boot's refusals; the profiles offered per environment; an answer checked against the contract, `note` in dev only and never logged, outside dev a game's totals at its end and no answer's line, an id answered once, a newer request cancelling the one before, `respondBy`, each seat's own memory forgotten at the end or after a quiet day; the HTTP server, refusals by code; its dependency rules (no app imports another; LLM clients in its entry points only) |
| ai · `baselines`, `arena`, `arena-smoke`, `llm-player`, `honest`, `spy-llm`, `werewolf-llm`, `avalon-rules`, `avalon-llm` | each game's baseline in whole games over many tables, beside fake players, by seed, and one request at a time (after a refusal, waiting for the pack, 誰是臥底's words); the arena's table (the bot's fallback rules, news, talk, tokens, names, content) and its report (each game's own numbers, the answers played without the LLM), `--parallel` and command line, the generic LLM player and each game's `steady` on the mock LLM; what the model reads and how its answer is read; which lines ask a seat whether it is an AI, and which deny it; the `steady` players' prompt files, fact sheets, schemas and moves over real requests; 阿瓦隆's rules (who may be evil, by hand-counted tables) and its model that is never told the role |

The table is a map, not a count: how many tests there are is what `pnpm -r test` prints (961 in 58 files after
0.2.0's N1); how the number grew is in [history.md](history.md#the-test-count). Each package's `AGENTS.md` keeps its
suites' rules and helpers.

**The world** (`apps/bot/test/helpers/world.ts`) is the whole core over an in-memory database, the memory transport
and a hand-driven clock: `await w.say(ming, '/new toy')`, `await w.tap(hua, '開始')`, `w.texts(wang)`,
`w.pinned(ming)`. A second world on the same store and transport is the bot after a restart.

**The offline bot** (`apps/bot/test/helpers/offline-bot.ts`) is a real grammY `Bot` whose API calls are answered and
recorded in-process: build updates with `textUpdate('/start')`, `callbackUpdate(…)`, `messageUpdate({…})`, feed them
to `bot.handleUpdate()`, and assert on `bot.calls`. A command update needs its `bot_command` entity, which
`textUpdate` adds.

## CI

The gate is `pnpm build`, `pnpm typecheck`, `pnpm -r test`, `pnpm format:check` and
[`pnpm docs:check`](#the-docs-check). Where it runs depends on whose branch it is:

- **The owner's: `land check`**, on the owner's PC, before the push. GitHub skips the pull request.
- **Anyone else's: those five commands before the push, then `verify`** on GitHub, on the pull request.

Nothing runs after a merge: of 58 such runs, 2026-10-02 to 12-24, three failed, all on one flaky test. `main` gets a
`land check` of its own before each tag ([releasing.md](releasing.md)).

### `land check`, on the owner's PC

In the repository, with everything committed:

```powershell
node ../dev-kit/land/land.mjs check        # this branch, before its push
node ../dev-kit/land/land.mjs check main   # main, before a tag
```

It merges the branch into GitHub's newest `main`, in a copy of its own, and checks the result. In a clean Linux
container on the images' Node it runs the whole gate, the git guard's tests and the CI planner's. Beside that it reads
both compose files with the example settings, builds both images and starts them. It takes about a minute, and a second
check waits for the first. It sees committed files only, and changes nothing in the repository or on GitHub. Its last
line goes in the pull request: `PASS in 51 s. boardless-bot: <branch> <commit> merged into main <commit>, …`.

**The started images** have no network, no open port, no token and no LLM, so no bot reaches Telegram, and prod on the
same PC notices nothing. Both `/health` must name this build and `.nvmrc`'s Node; the bot's must also say that the
database is migrated and the AI service reached. That catches what only the slim images can get wrong: a runtime import
of a devDependency, a file a Dockerfile doesn't copy, the native addon, a migration that fails on a new database.

**What it can't see** shows first in [the staging rehearsal](deployment.md#rehearse-on-staging-first): a missing file
that is only read later, such as a role picture; a migration of a database with games in it; Telegram, a real token and
an LLM; the launchers' `scripts/deploy/image-tag.mjs`; and the bot reaching the AI service over compose's network (here
the two share one localhost).

**It runs no `.bat` file.** After a change to `docker-up.bat` or `staging-up.bat`, run `dev-kit`'s test of both, with
made-up values and a stand-in for Docker:
`node --test ../dev-kit/skills/env-update/env-update.test.mjs`. It takes every checkout beside
`dev-kit`, a worktree too.

**Someone else's branch:** `git fetch origin`, then `check origin/<branch>`. The owner does this for each of their pull
requests while CI is switched off ([status.md](status.md#gates) says whether it is).

### `verify`, on GitHub

GitHub Actions runs [`.github/workflows/ci.yml`](../.github/workflows/ci.yml), one job, `verify`, on every pull request
but the owner's, or by hand (Actions → CI → Run workflow). On the owner's the job is skipped, which bills nothing. It
runs the same gate, except `pnpm docs:check` (a docs-only change starts no run).

The repository is private, so every minute counts against the account's monthly allowance, and GitHub bills each job
rounded up to a whole minute. So the job's first step, [`.github/scripts/ci-plan.mjs`](../.github/scripts/ci-plan.mjs),
plans the run from the changed files, and the other steps run only what it asks for:

| Change | What runs |
|---|---|
| Only Markdown or `.tasks/` (but `docs/role-art.md` and `art/`) | nothing: no run starts |
| A package (`packages/*`, `apps/*`) | `pnpm build` and `pnpm typecheck` (every package), the tests of that package and of every package that depends on it, Prettier on the changed files, and the images when the file goes into them |
| `docs/role-art.md`, `art/` | the bot's tests (`role-art.test.ts` reads them) |
| `apps/bot/Dockerfile`, `apps/ai/Dockerfile`, `.dockerignore`, `scripts/deploy/image-tag.mjs` | the images |
| The formatter's config (`.prettierrc.json`, `.prettierignore`, `.gitignore`, `.gitattributes`) | Prettier on every file |
| `scripts/**/*.bat`, `.env*.example` | nothing (no check reads them); a run still starts, for a minute |
| Another script (`scripts/**/*.mjs`), `docker-compose*.yml`, `.claude/settings.json` | Prettier on the changed files |
| `.claude/hooks/` ([the git guard](#the-git-guard)) | its tests and Prettier on the changed files |
| The toolchain (`package.json`, the lockfile, `tsconfig.base.json`, `.github/`) or a file the planner doesn't know | everything, with the planner's own tests and the git guard's |

**The images** (`.github/scripts/image.sh`): the job builds both, `apps/bot/Dockerfile` then `apps/ai/Dockerfile`,
from the committed tree in the background while the Node checks run, with the version and revision `docker-up.bat`
would pass; the second reuses the first's layers, since both Dockerfiles share their `base` and `builder` stages (here
a difference is a warning; `ci-plan.test.mjs` fails on it). Then it boots both in the prod profile on a network of their
own: the AI service with no LLM, under compose's name `boardless-ai`, and the bot with no token, pointed at it. It
checks that each `/health` answers for that build on `.nvmrc`'s Node, the bot's with the schema migrated, and that the
bot reached the AI service (the two images of one commit speak the same protocol). It catches what `land check`'s start
of them does. The typecheck, the tests, Prettier and the images all report even when one of them fails, so one run lists
every problem. To run it on this PC beside prod: `IMAGE_HEALTH_PORT`, `IMAGE_AI_HEALTH_PORT` and `IMAGE_CONTAINER` move
it off 18090, 18092 and the names `bot` and `bot-ai`, with `RUNNER_TEMP` a scratch folder.

- **A full run:** Actions → CI → Run workflow, on any branch. A manual run always runs everything.
- **What a change would run:** `node .github/scripts/ci-plan.mjs --base origin/main --head HEAD`. The planner's tests
  are `node --test .github/scripts/ci-plan.test.mjs`.
- **A new check goes in two places:** a step in `ci.yml`, and `land`'s own list, in the owner's `dev-kit` repository, or
  the owner's pull requests never run it. There a command goes in `land/gates/boardless-bot.sh`, a question to a started
  image in `land/gates/boardless-bot.mjs`, and a new Dockerfile also in `REPOS` in `land/land.mjs`. A new test in a
  package's suite needs neither.
- **A test that reads a file outside its own package** (as `role-art.test.ts` reads `art/` and `docs/role-art.md`)
  must be registered in the planner's `TEST_INPUTS`. Otherwise CI won't run it when only that file changes.
- **A pull request of more than 300 files**, the first 300 of them docs, may start no run: GitHub's path filters read
  300 files at most. Run the workflow by hand on its branch.
- **Nothing can be a required check** (GitHub Free can't protect a private repository's branch), which is what lets
  docs-only changes start no run. If checks ever become required, remove the workflow's `paths` filter.

CI needs no secrets: no bot token, no LLM, no registry. The design and its measurements:
[`.tasks/analysis/20261102_ci-actions-minutes/`](../.tasks/analysis/20261102_ci-actions-minutes/00_overview.md) (its run
after a merge, and the skip of a merge already verified, ended on 2026-12-24).

## The git guard

Claude Code runs [`.claude/hooks/git-guard.mjs`](../.claude/hooks/git-guard.mjs) before every command a session gives
its Bash or PowerShell tool: a PreToolUse hook, registered in [`.claude/settings.json`](../.claude/settings.json) beside
deny rules for the usual spellings. It blocks what the standing grant
([AGENTS.md](../AGENTS.md#what-a-session-may-do-with-git-the-standing-grant)) leaves to people:

- **On `main`:** a commit, merge, rebase, cherry-pick, revert or `am`; a push; `git pull` without `--ff-only`, with
  `--rebase`, or of another branch.
- **Anywhere:** a push of `main` or of a tag, by force, deleting, `--all` or `--mirror`; a fetch that moves `main`;
  creating or deleting a tag; deleting, moving or forcing `main`; skipping hooks (`--no-verify`, `commit -n`,
  `core.hooksPath`); amending a commit already on the remote; `gh pr merge`, a release created, edited, deleted or
  uploaded to, `gh repo edit` and writes through `gh api`; prod's launcher (`scripts\deploy\docker-up.bat`) and
  `docker compose` `up`, `down`, `stop`, `restart` and the like.

**Staging passes:** `scripts\deploy\staging-up.bat`, and `docker compose` `up`, `down`, `start`, `stop` and
`restart` when the line names `docker-compose.staging.yml` and no other file. A line that also names prod's project, an
env file or a variable that compose reads (`COMPOSE_PROJECT_NAME`, `BOT_IMAGE_TAG`) is blocked. `down -v`, which deletes
staging's database, passes on this project's own file only: the owner's other projects have one of the same name. The
guard sees neither an open table nor the reason: the session looks in `/health` first, and keeps
[the rule](#the-database).

It splits a command into its parts in either shell's quoting, follows `cd`, `Set-Location`, `pushd` and `git -C`,
reads inside `bash -c`, `powershell -Command` (and `-EncodedCommand`), `cmd /c`, `iex`, `$(…)` and each line of a
heredoc or a here-string, and asks git which branch is checked out. **It errs toward blocking:** a branch it can't tell
counts as `main` (a `git switch` earlier in the same command, a folder it can't resolve), and a guard that fails or
takes over 10 seconds blocks the call (`onFailure: "block"`). So a session switches in one command and commits in the
next, and writes a commit message to a file (`git commit -F <file>`).

**A block is a reason to stop and ask, never to spell the command another way:** the person the session works for runs
it. **It is not a security boundary.** It reads text, not a shell: a script that runs git, a git alias or Node's
`child_process` passes it, and the deny rules too, and GitHub Free can't protect `main`. The reviewer who merges is the
last word.

- **Its tests:** `node --test .claude/hooks/git-guard.test.mjs` (git stubbed, every case in both shells). `land check`
  runs them every time, CI when `.claude/hooks/` changes and on every full run.
- **What it says about a command,** without running it: pipe the tool call to it as Claude Code does. Exit 2, with the
  reason, is a block; 0 lets the command run.

  ```powershell
  '{"tool_name":"Bash","tool_input":{"command":"git push origin main"},"cwd":"."}' | node .claude/hooks/git-guard.mjs; $LASTEXITCODE
  ```

- **If it blocks what it shouldn't:** the person runs the command; the fix is a case in its tests, then the guard, on
  a branch. To switch it off in a session of your own, `"disableAllHooks": true` in `.claude/settings.local.json`.
- **The design:** [20261120's 05 §8](../.tasks/analysis/20261120_agent-guides-and-git-grant/05_target.md#8-enforcement).

## The docs check

`pnpm docs:check` ([`scripts/docs/check-links.mjs`](../scripts/docs/check-links.mjs), Node, no install) reads every
Markdown file in the working tree, tracked or new and not ignored, and fails (exit 1) on:

- **A relative link that reaches nothing**, or a file or folder by the wrong case: Windows forgives it, GitHub and
  CI's Linux don't.
- **A `#fragment` that is no heading** of its target, by GitHub's rules (lower case, punctuation and symbols such as
  `§`, `&` and `/` dropped, spaces to hyphens), or an `<a id>` there.
- **A cited heading gone:** `CITED` in the script lists the headings that other files, the git guard's message and
  past analysis folders cite by name, such as `AGENTS.md`'s "Where we are" and "Build / test / format". Rename one
  only with every citation of it, and keep a stub under the old heading when its text moves.

History is listed and never failed: `.tasks/`, `CHANGELOG.md`'s released sections (`[Unreleased]` is checked),
`docs/history.md` and `docs/release-notes/`, where a link stays as it was written. A guide (`AGENTS.md`, `CLAUDE.md`)
over 30,000 characters fails it: past 40,000, a 200K-token session keeps only the start of one. The first line says how many files and links it read: if a
wrapper passed it the wrong root, that number is what shows it. It is part of the gate, so `land check` runs it; CI
doesn't (20261120's Q10).

## The database

Staging and prod each have their own: `/data/boardless.db` (SQLite, WAL) in the volume `boardless-data-staging` or
`boardless-data`. Its schema is versioned (`PRAGMA user_version`; what each version brought:
[the bot's guide](../apps/bot/AGENTS.md#store-sqlite)) and only ever moves forward through the migrations in
`apps/bot/src/store/migrations.ts`; the boot log says which ran. The bot **refuses to start** on a database written by a
newer build, or one with tables but no version (another app's file), rather than touch it.

So once a branch with a migration has run on staging, a build without that migration doesn't start there. To go back,
delete staging's database and start again:

```powershell
docker compose -f docker-compose.staging.yml down -v   # both containers and the volume: the database, its backups
scripts\deploy\staging-up.bat                          # starts with a new, empty one
```

It holds test data only: tables, statistics, who is approved, the word pairs the LLM wrote, the dev tools' settings. A
session may do this by itself for one reason: the boot log says `the database is at schema v…, newer than this build
knows`, and no table was open there before it started the build. It tells the owner that it did. **Never prod's:** a
rollback there restores a backup ([deployment.md](deployment.md#stop-restart-roll-back)).

## Layout

- `apps/bot` — the one running process: boot, the app router, tables, the game runtime, the outbox, the grammY adapter
  (`telegram/`), the store (`store/`), the dev tools, `/health`. Its invariants:
  [`apps/bot/AGENTS.md`](../apps/bot/AGENTS.md), and the runtime's, the tables', the dev tools', the words' and role
  art's in their folders ([`src/runtime/`](../apps/bot/src/runtime/AGENTS.md),
  [`src/tables/`](../apps/bot/src/tables/AGENTS.md), [`src/dev/`](../apps/bot/src/dev/AGENTS.md),
  [`src/words/`](../apps/bot/src/words/AGENTS.md), [`src/art/`](../apps/bot/src/art/AGENTS.md)).
- `packages/engine` — the game contract, the RNG, the speech turns, the test kit and the toy game
  ([`packages/engine/AGENTS.md`](../packages/engine/AGENTS.md)).
- `packages/game-avalon` — 阿瓦隆: rules, views and screens
  ([`packages/game-avalon/AGENTS.md`](../packages/game-avalon/AGENTS.md)).
- `packages/game-werewolf` — 狼人殺: rules, views and screens
  ([`packages/game-werewolf/AGENTS.md`](../packages/game-werewolf/AGENTS.md)); 誰是臥底 joins as `packages/game-spy`
  (P6).
- `packages/ai-protocol` — the contract between the bot and the AI service, and what an AI seat sees of a game
  ([`packages/ai-protocol/AGENTS.md`](../packages/ai-protocol/AGENTS.md)).
- `packages/llm` — the LLM plumbing: `FailoverLlm`, the providers (`openai`, `mock`), `isLocalHost`
  ([`packages/llm/AGENTS.md`](../packages/llm/AGENTS.md)).
- `apps/ai` — the AI service (0.2.0's N7): plays the bot's AI seats, its profiles' players, the arena
  ([`apps/ai/AGENTS.md`](../apps/ai/AGENTS.md)).
- `scripts/` — by purpose: `deploy/` (`docker-up.bat`, `staging-up.bat`, `image-tag.mjs`), `check/`
  (`env-check.mjs`), `docs/` (`check-links.mjs`); one line each in [`scripts/README.md`](../scripts/README.md).
