# Changelog

All notable changes to this project are documented here. The format is based on
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project adheres to
[Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Removed

- **The git guard** (`chore/one-guard`): `.claude/hooks/git-guard.mjs`, its tests and their step in CI. On the owner's PC the
  guard in the `dev-kit` repository does its work, for all projects at once. The deny rules in `.claude/settings.json`
  stay, for everybody ([docs/development.md](docs/development.md#the-deny-rules-and-the-guard)).

### Fixed

- **A slow CI runner no longer fails 狼人殺's longest test** (`test/werewolf-secrecy-limit`). Its secrecy test takes 40 to
  63 s there, and its limit was 60 s: `main` turned red at `v0.3.3`'s merge with nothing wrong. The limit is three
  minutes now, and the test checks as many games as before.

## [0.3.3] - 2026-12-30

**Let a friend in with one tap.** When somebody new writes to an invite-only bot, it asks its owner, who lets them in with a tap. Nobody
has to send a Telegram id any more. The repository is public since the same day, with a README for running a bot of your own. It is a
patch on `v0.3.2`, with no pre-release before it. Release notes: [docs/release-notes/v0.3.3.md](docs/release-notes/v0.3.3.md).

### Added

- **One tap lets a friend into an invite-only bot** (`feat/let-in-with-one-tap`). When somebody new writes to it, the owner
  gets one silent message with their name, @username and id, and ✅ or ✖️ under it. The bot tells them that the owner has
  been asked, so nobody has to send an id any more. `/whitelist` also lists who is waiting, the latest first, with the same
  buttons, people from before this change included. No migration: who was asked about and dismissed is in `audit`.
- **The repository is public** (`docs/public-repository`), since 2026-12-30: a copy of the private one, without the
  old plans. Every commit got a new id on the way, so an image built before that day names the old one
  ([what the numbers mean](AGENTS.md#numbers-in-comments)).
- **A README, the MIT licence and a security page** (`docs/readme-licence-security`): what Boardless is, how to run a
  bot of your own, what it keeps about the people who use it, and how to report a security problem in private.

### Changed

- **GitHub checks every pull request, and `main` after every merge** (`ci/every-pull-request`), whoever opened it. The
  checks now read the guides' links and both compose files too. A change to a guide takes seconds, a change to a game a
  few minutes, and a release is tagged only where `main` is green.
- **A new bot is invite-only** (`docs/readme-licence-security`), by the template and also when `WHITELIST_ENABLED` is
  missing: it plays with nobody but its owner until the owner lets them in. A bot whose settings say `false` stays open
  until its owner [closes it](docs/deployment.md#invite-only).
- **The settings templates name no LLM server** (`chore/generic-examples`): a copy of them starts with the static word
  list and without the AI players that need an LLM, until you name a server of your own. The examples in the guides and
  the tests are made up, and the guides no longer link to the plans up to `v0.3.0`.

### Fixed

- **`CODEOWNERS` and `CONTRIBUTING.md` name the role artist's account by its new name** (`chore/generic-examples`):
  GitHub reported the old one as an unknown owner.

## [0.3.2] - 2026-12-28

**Two small fixes, and a newer Node.** In 狼人殺 the 預言家 can no longer lose a night by checking the same player twice, and at a full
table the host's 🤖 +1 says that it is full. Both images run Node 24.24.0, and the launchers say when Node has a newer release. It
is a patch on `v0.3.1`, with no pre-release before it. Release notes: [docs/release-notes/v0.3.2.md](docs/release-notes/v0.3.2.md).

### Added

- **Both launchers say when Node has a newer release** (`feat/node-release-reminder`) than the image they just started, and
  warn when it is a security release: nobody had noticed the last two. They ask nodejs.org's list, and never stop a deploy.

### Changed

- **At a full table the host's 🤖 +1 reads 🤖 已滿** (`fix/ai-button-full-table`), where it looked as if one more could sit down.
  It isn't grey, since Telegram Web can't show a message with a grey button, and it stays where it was, so that 🤖 −1 doesn't
  move under the finger.

### Fixed

- **The 預言家 in 狼人殺 can't check the same player twice** (`fix/seer-repeat-check`). The bot took a second check of somebody,
  which showed nothing new and cost the night. Now the tap is refused, 「你已經查驗過了」, and the seer picks somebody else or
  nobody. As for every role's refusal, no button is missing, and in person only 👁 says why.

### Security

- **Both images run Node 24.24.0** (`chore/node-24.24.0`), up from 24.22.2, with Node's security releases of 2026-11-11 and
  2026-12-09. None of the problems that Node describes is in a part that the bot or the AI service uses. The libraries inside Node
  that they do use, such as OpenSSL, are newer too. pnpm still accepts 24.22.1 or later.
- **The tests' and scripts' packages have no known problem left** (`chore/dev-tool-updates`). `vite`, which vitest runs on, is
  8.3.8. `rimraf` is gone, and `glob` and `minimatch` with it: `pnpm clean` deletes the `dist` folders with Node itself. Neither
  image holds any of them, so what runs is the same.

## [0.3.1] - 2026-12-27

**Fixes for the AI players.** They say 「對，我是 AI」 when somebody asks, and only then, in all three games, and a wolf in 狼人殺 no longer
names its teammates aloud. `zod` is updated for a security problem, and for the owner, staging replaces the dev server. It is a
patch on `v0.3.0`, with no pre-release before it. Release notes: [docs/release-notes/v0.3.1.md](docs/release-notes/v0.3.1.md).

### Added

- **A page for whoever builds a role** (`chore/retire-tasks`): [docs/adding-a-role.md](docs/adding-a-role.md), every place a
  new role goes, half of which neither the compiler nor a test asks for.
- **The owner's dev tools on staging** (`feat/staging-replaces-dev`): fake players, `/dev`, 🎭, 矛盾 and 🔮, so one person can
  test a whole game there, in person too. Nobody else sees them, and prod still refuses to start with them.
- **Staging's log outlives a new build** (the same branch): `staging-up.bat` writes the log of each container it replaces to
  `logs/staging/`, and the guides stop staging with `stop`, since `down` deletes the log.

### Changed

- **The arena takes its LLM from `.env.ai.staging`** (the same branch), where it read `.env.ai`: the settings that staging
  then plays with. `AI_ENV_FILE` still names another file.
- **A session may delete staging's database** (`chore/retire-dev-server`) when a newer build's migration keeps the one it
  tries from starting, and no table is open there. The git guard lets `down -v` pass on this project's staging file only.

### Fixed

- **The AI players in 誰是臥底 and 狼人殺 say 「對，我是 AI」 only when somebody asks** (`fix/ai-answers-only-when-asked`). They
  said it to any line that named their seat and an AI, such as 「要投 3 號那個 AI 嗎？」, and all of them answered when one was
  asked by its name. Now a line has to ask, and only the seats it asks answer. Both are version 4; they play as before.
- **An AI wolf in 狼人殺 no longer names its teammates aloud** (`fix/werewolf-pack-talk`). Asked who its teammates were, it
  sometimes told the whole table, such as 「6、8是隊友不能幫」. A sentence that would show its pack is now left out of its
  speeches and last words. `werewolf.steady` is version 5; it plays as before.
- **The AI players in 阿瓦隆 answer when somebody asks whether they are an AI** (`fix/avalon-ai-only-when-asked`). They
  dodged more than half of such questions, and said 「對，我是 AI」 to some lines that asked nothing. They now share the other
  two games' check. `avalon.steady` is version 2; it plays as before.

### Security

- **`zod` is 4.6.7** (`fix/zod-security-update`), for CVE-2023-54404: a list longer than its schema allows is refused before
  its items are read. A 2 MB answer with too many moves cost the bot 1.4 GB of memory to refuse, and now costs next to none.

### Removed

- **The analysis folders** (`chore/retire-tasks`): `.tasks/` and the `/analysis` skill. A plan, its decisions and its proof
  go in the pull request; what comes next, and the ideas for later, are in [docs/status.md](docs/status.md#next). What a
  comment that cites one means: [AGENTS.md](AGENTS.md#numbers-in-comments).
- **The dev server** (`chore/retire-dev-server`): `scripts/dev/` (`dev.bat`, `db-reset.ts`, the card lab), `pnpm dev`,
  `pnpm ai:dev`, `pnpm db:reset` and `pnpm stats:rebuild`, `.env.example` and `.env.ai.example`. Every change is tried on
  staging, which a contributor runs with a test bot of their own. `.env`, `.env.ai` and `data/` on a PC can go.
- **What only a dev server used** (the same branch): reading `.env` and `.env.ai` unasked, so a bot started by hand can't
  take staging's token from under it (`ENV_FILE` and `AI_ENV_FILE` still name a file); the dev log file; the revision
  asked of git.

## [0.3.0] - 2026-12-26

**An easier chat: a game is one message, always the last one.** What is asked, the table, whom the game waits for and the buttons
stand on one card, from the first look at the role to the result, in 阿瓦隆, 狼人殺 and 誰是臥底. An online game's talk is one message
above it. The menus fit a phone's screen, and 🎮 換遊戲 plays another game at the same table. It rolls up the pre-releases
`v0.3.0-alpha.1` … `v0.3.0-alpha.3` and, since alpha.3, the guides written anew and fixes for what the owner ran into while
playing. Release notes:
[docs/release-notes/v0.3.0.md](docs/release-notes/v0.3.0.md).

### Added

- **A deploy stops when prod's env files lack a setting** (`feat/deploy-checks-settings`). `docker-up.bat` compares
  `.env.production` and `.env.ai.production`, by key name, with the templates of the commit the images were built from.
  It names what is missing and stops, with prod as it was; `/env-update` in Claude Code adds it. A rollback goes on, and
  `staging-up.bat` only names what staging's files lack. The comparing is a script in the owner's `dev-kit` repo, beside
  this one; without it, both launchers say that nothing was checked and go on
  ([docs/deployment.md](docs/deployment.md#deploy)).
- **The chat analysed, and a plan to make it easier** (`docs/chat-ux-analysis`): what a player gets today, measured on a
  simulated phone; the game as one card that is always the last message; 🎮 換遊戲; shorter menus and words. The
  owner took its seven recommendations.
- **The card lab** (`feat/card-lab`, U0 of that plan): `scripts/dev/card-lab.ts` plays seven short scenes on the test bot,
  in the owner's own chat, and counts whether buttons move and taps get lost while messages are edited. Nothing in the
  bot changes. On the owner's iPhone and on Telegram Web the buttons never moved, so the design stays; the iPhone lost no
  tap, and on the web 27 of 30 arrived.
- **🎮 換遊戲: another game at the same table** (`feat/change-game`, U1 of that plan). Two taps by the host, in the lobby or
  after a game; nobody else does anything. The code, the seats, the mode and the AI players stay: the new game's player of
  the same name plays each AI seat on. The rules are the ones the host last finished that game with. When the new game
  seats fewer, AI players give way first; people never do, and ▶️ waits until everyone fits. `/new` by a host whose table
  is open now asks, where it refused: another game here, or this table closed and another opened.
- **Short menus** (`feat/short-lobby`, U2 of that plan). Every menu fits a phone's screen, where a lobby took up to 1.4 and
  the settings up to 1.8. The lobby seats three players to a line and lists only the rules that differ from the default; ⚙️ is a
  page of its own, two settings to a row; what is used once an evening is behind ⋯ 更多. `/start`, `/help` and every message
  that leaves someone without a table have buttons: 🎲 開新桌, 🌐 公開牌桌, 📖 怎麼玩.
- **An online game with AI players starts in five taps** (the same branch), where it took a typed command and 13 to 16 taps:
  🤖 補到 N 人 fills the seats at once, and 🤖 −1 takes the one who sat down last away again. A new table starts with the rules the host last finished that game with, online or in
  person as their last table was.

### Changed

- **誰是臥底 is played on one message, always the last one in the chat** (`feat/card-spy`, U3 of that plan): who speaks,
  what everyone said, the last vote, whom the game waits for, until when, and your buttons, where there were a pinned board,
  a section for the round and a message per question. 👁 身分, 📜 紀錄 and ⋯ (the rules, 🚪, and the host's 🔔, ⏭️ and 🏁) are on
  it, and what those ask, they ask on it. While a question is open, no button moves because of what somebody else does.
  A new question buzzes; online, if you tapped or typed in the last 30 seconds, the card turns into it without a buzz.
- **阿瓦隆 is played on one message too** (`feat/card-avalon`, U4 of that plan): the quests, how many teams were rejected, the
  last team with who voted for and against it, and your buttons, where the quests were on the pinned board and the votes in a
  message of their own. What the Lady showed you is in 👁 alone; your card says so. In person every phone buzzes when the
  Assassin has to choose, so nobody hears who it is.
- **狼人殺 is played on one message too, by day and by night** (`feat/card-werewolf`, U5 of that plan): who is still in, the sheriff,
  the last news with who voted for whom, and your buttons, where there were a pinned board, a section for the day and a message
  per question. In person every living player has the same words and buttons all night, and their phones ring together at
  nightfall, then none until dawn (a reminder rings them all again), so nobody hears who acts. ⚡ 發動技能 is on every living player's card by day, and no longer a
  message at each speech. Online, what the wolves say at night leaves their chats at dawn. The host's 🚪 for a seat that left is
  behind ⋯.
- **A game starts and ends on that same message** (`feat/one-card`, U6 of that plan). It begins with 👁 看身分, 🖼 and ▶️ 準備好了 in one
  place, where there were a role card, then a board, then a question. At the end it turns into the result, who won and who was
  what, with ▶️ 再來一局 and 🎮 換遊戲 on it: two taps to the next game where it took four. It stays for as long as the table talks
  about it, and nothing moves on by itself. 📜 復盤 opens the review and the record in place, on the results of the evening's
  earlier games too. A finished game leaves one message in the chat, two online: the talk and the result.
- **👁 and 🖼 stop answering when the game is over** (the same branch), since the result names every role. `/role` opens the card's ⋯,
  where 🖼 is, and sends nothing.
- **At a table playing one of these three games the bot deletes what a player types** (these branches), so that nothing pushes the card away.
  Online the talk is one message above the card, a line per thing said; like all table talk it is never stored, and after a
  restart it starts anew. What the game refuses comes back there with the reason.
- **Bigger buttons** (`feat/card-spy`, after the owner's check of it). Telegram decides how tall a button is, and shares a
  message's width out among the buttons of a row. So two stand in a row, in the lobby, its pages and a game's seats, where there were
  up to four; more only where the screen has no room for another row. And every message with buttons, in every game, is as wide
  as a phone lets it be, however short its text.
- **The host's phone buzzes once while friends join** (`feat/short-lobby`): when enough are there to start, not at every
  join. Text the bot has no use for brings the table back, instead of an answer that says to use the buttons.
- **A Claude Code session may start staging** (`chore/guard-staging`), so that the owner finds a pull request running on
  the test bot. The git guard lets `staging-up.bat` and `docker-compose.staging.yml` pass; prod, and staging's database,
  stay the owner's ([docs/development.md](docs/development.md#the-git-guard)).
- **狼人殺's talk says who had their turn and typed nothing** (`feat/silent-turn`): 「7 小王：（未發言）」, for a speech, a campaign speech,
  a PK's and last words, at an online table.
- **Your own seat number is on the game's message** (`feat/own-seat`): 「🪑 你是 7 號」 under the first line, in every game and on every
  page of it, from 👁 看身分 on.
- **The talk of an online game says in which phase something was said** (`feat/talk-phases`): a blank line and a heading such as
  「— 第 1 天・⭐ 競選警長 —」, 「💀 遺言」 or 「⚖️ 放逐 PK」 in 狼人殺, 「— 第 2 輪・👑 第 1 次提案 —」 in 阿瓦隆 and 「— 第 1 輪・🗳️ 投票 —」 in
  誰是臥底, where there was only the day or the round.
- **The guides say what the screens show now** (`docs/chat-ux-release`, U7 of that plan). The players' page
  ([docs/players.zh-TW.md](docs/players.zh-TW.md)) is written anew around the one card; the three games' guides, the role
  pictures' and the developers' follow the new buttons, and their known issues list only what is still true.

### Fixed

- **A closed table says so once** (`fix/table-closed-twice`). The lobby card turned into 「🏁 牌桌 … 已結束，謝謝遊玩！」 and the same
  line came again as a message with 🎲 開新桌. Now the card goes and that message stays, also when a table is closed for
  being idle or by the admin.
- **So does leaving a table, or being removed from one** (`fix/left-table-twice`): 「👋 你已離開牌桌 …」 and 「👢 房主請你離開了牌桌 …」
  came twice in the same way.
- **No edit goes to Telegram that changes nothing** (`docs/chat-ux-release`). When two changes to a card came close together, the
  second could repeat what the first had just shown, and Telegram answered with an error. No player saw it; it cost a call and
  showed up in `/health`.

## [0.2.0] - 2026-12-25

**AI players at an online table, one for each game.** A host seats them from 🤖 AI 玩家; they run in a service of their
own beside the bot (`apps/ai`, a second image), on the owner's local LLMs, and see exactly what a person in their seat
would: `spy.steady` for 誰是臥底, `werewolf.steady` for 狼人殺, `avalon.steady` for 阿瓦隆. Asked by a person, they
say they are AI. Before them the cycle retired the console simulator and restructured the repository for two
contributors, which no player sees. It rolls up the five pre-releases `v0.2.0-alpha.1` … `v0.2.0-alpha.5` and, since
alpha.5, version 3 of 誰是臥底's and 狼人殺's players. Release notes:
[docs/release-notes/v0.2.0.md](docs/release-notes/v0.2.0.md).

### Added

- **`CONTRIBUTING.md`, a PR template, `CODEOWNERS` and issue templates** (bug, idea, art delivery) (`docs/collaboration`).
- **The dependency rules as a test** (`apps/bot/test/architecture.test.ts`, `refactor/layout`): the bot's layering, the
  game packages' imports, no app depending on another.
- **`@boardless/llm` (`refactor/views-and-llm`, N5):** `FailoverLlm`, the OpenAI SDK's clients and `isLocalHost`, out
  of wordgen and the bot, for the bot and the AI service to share. The bot no longer depends on `openai` itself.
- **Every view checked as plain JSON (N5):** the test kit's `playRandom` checks every viewer's view after every
  command, as it did the state and the events.
- **The git guard** (`chore/git-guard`, G2 of the guides audit): a Claude Code hook, `.claude/hooks/git-guard.mjs`, that
  blocks what the standing grant leaves to people — a commit, merge or push on `main`, tags, force-pushes, merging a
  pull request, releases, deploys — in Bash and PowerShell, with deny rules for the usual spellings in
  `.claude/settings.json`. It errs toward blocking and is not a security boundary
  ([docs/development.md](docs/development.md#the-git-guard)). CI runs its tests when `.claude/hooks/` changes.
- **`pnpm docs:check`** (`chore/docs-check`, G3 of the guides audit): every relative link and anchor in the Markdown,
  with the exact case, and the headings other files cite by name; history listed, not failed. Part of the local gate,
  not CI's ([docs/development.md](docs/development.md#the-docs-check)).
- **`docs/status.md`, the one status page** (`docs/status-page`, G4 of the guides audit): the release, what runs where,
  the gates, the switches and what comes next, each fact with where it was read. `AGENTS.md`'s "Where we are",
  `docs/README.md` and the release procedure point at it, and `CLAUDE.md` is cut to the session protocol and the shell
  notes: the two files every session loads go from 29,795 to 27,463 characters.

- **`@boardless/ai-protocol`, the contract between the bot and the AI service** (`feat/ai-protocol`, N6a): requests and
  answers as zod schemas and as JSON Schema (`schema/v1.json`), what an AI seat sees (`observe()`), the answer's schema
  for an LLM, and the request in each game's secrecy property (`assertHidden`'s `see`). No player sees a difference.
- **AI players, the bot's side** (`feat/ai-seats`, N6b): with an AI service (`AI_SERVICE_URL`, a local address only),
  the host of an online table seats AI players from 🤖 AI 玩家 on the lobby card, a `🤖 +1` per AI profile offered in
  this environment, up to the table's seats and `AI_MAX_SEATS` across the bot. An AI seat reads exactly what a person
  in it would, in the host's language; it is asked for its move when the game waits on it, outside any handler, and
  its move lands after a think time drawn from the game's seed, never its role. With no move in time, three refusals
  or the service down, the game's fallback plays its turn. It hears table talk and may answer, but two AI seats alone
  fall silent; every lobby card says the AI players read the chat. The owner's `/admin ai off` switches them off (in
  memory); `/admin` shows the service, the seats and each profile's results by role; `/health` gains `ai`. The log
  says when a seat was asked and answered, never what it saw, picked or said. **Schema v7** (`seats.ai_profile`,
  `game_players.ai_profile`): a rollback can't cross it. A new key, `AI_MAX_SEATS` (12). Until N7's service runs,
  `AI_SERVICE_URL` stays unset and nothing changes for players.
- **The AI service, `apps/ai`** (`feat/ai-service`, N7): the process that plays AI seats, its own image
  (`boardless-ai`) beside the bot's in compose, deployed, tagged and rolled back with it by the launchers. It offers a
  **baseline** AI player per game (each game's fake-player moves, read from what the seat sees) in dev and staging
  only, so prod's hosts see no 🤖 until N8's first LLM player. Its LLM is its own config's (`AI_LLM_*` in its own
  `.env.ai*`, never the bot's file): `openai`, a server on this network only, in every environment, or `mock`, dev
  only. Each seat's memory is its own and in memory only; its log says ids, profiles, times and tokens, never what a
  seat saw or the LLM wrote. Compose pins the bot's `AI_SERVICE_URL` (`http://boardless-ai:8091`), so it leaves the
  staging and prod templates; the AI service's `/health` is on `127.0.0.1:18092` (prod) and `:18093` (staging).
  **The arena** (`pnpm --filter ai arena`) plays AI players in whole games without the bot and reports their numbers.
  **`@boardless/llm`** gains the providers, `think` per call and the tokens a call cost. CI builds and boots both
  images, the bot reaching the AI service.
- **誰是臥底's first LLM player, `spy.steady`** (`feat/ai-spy-llm`, N8): it works out from the others' descriptions
  whether it holds the odd word, describes its word without saying it (as the spy, the civilians' word it worked out),
  votes for the seat that fits least and, as the 白板, guesses the civilians' word. It reads a fact sheet built from what its seat sees, asks the local LLM one thing a
  turn (its thinking first, then a description, a vote or a guess), and its prompt files are
  `apps/ai/prompts/spy/`. Offered with an LLM in dev, staging and **prod** (`.env.ai.staging` and `.env.ai.production` name
  it): in prod since its arena numbers cleared 20261103 Q86's bar (version 2's, read so on 2026-12-23) and its live
  check on staging passed the same day (`feat/ai-spy-steady-prod`); the baselines stay dev and staging's. **The arena** reports 誰是臥底's own numbers (votes that found the other side, abstentions, rounds,
  the 白板's guesses) and plays games at once (`--parallel`). The AI service's env templates set `AI_LLM_TIMEOUT_MS` to
  15 s, half the bot's wait: at 30 s, a primary that hung used all of it, and the fallback server never answered in time.
  **Its second round, version 2** (`feat/ai-spy-steady-v2`): before a description it names its side and the
  civilians' word as it guesses it, then describes that word, and it never says a word it guessed; it judges its side
  by which descriptions fit a similar word better, and doesn't abstain for being unsure; a shorter thinking and fact
  sheet. An English table's lines are no longer cut at 40 characters. The arena times answers by the seat's role and
  by prompt.
- **狼人殺's first LLM player, `werewolf.steady`** (`feat/ai-werewolf-llm`, N8): rules play its night (the pack's kill
  follows a packmate's pick, the seer checks the seat it suspects, the witch saves at her first chance, the guard
  guards the sheriff) and the local LLM its day: the sheriff candidates' and the day's speeches, with what the seat
  says it is (the seer always the seer; a wolf a good role in play, or nothing), the last words, the votes, the
  witch's poison from the second night, the hunter's or wolf king's shot and the badge. It reads a fact sheet built
  from what its seat sees and what it heard day by day, asks one thing a turn (its thinking first), and its prompt
  files are `apps/ai/prompts/werewolf/`. Offered with an LLM in dev, staging and **prod**.
  **The arena** reports 狼人殺's own numbers (good votes on a wolf, wolf votes on a good player, abstentions, wolves
  exiled, the seer's checks, the shots, days, whether the first exiled was a wolf and the sheriff good) and the
  characters a spoken line takes.
  **Its second round, version 2** (`feat/ai-werewolf-steady-v2`): a short thinking before a spoken line and a
  shorter line, so a speech comes in time; a dying hunter or wolf king shoots the seat its last exile vote judged a
  wolf; a wolf claims a villager and follows the table, claiming the seer only to counter a seer who named it, and
  the pack's kill goes to a seer who claimed. The arena counts a failure by its reason, and 狼人殺's gods killed by
  night or exiled, the witch's poisons and the night the seer died. Its numbers were read as clearing 20261103 Q86's
  bar on 2026-12-24, and its live check on staging passed that day, once the logs told no role (Fixed, below), so it lists
  `prod` (`feat/ai-werewolf-steady-prod`): the host of an online 狼人殺 there sees 🤖 too.
- **阿瓦隆's first LLM player, `avalon.steady`** (`feat/ai-avalon-llm`, N8): rules pick its team, its vote, its quest
  card and the Lady's pick, from every evil team its seat's knowledge allows, weighed by the quests, the votes and the
  leaders; the local LLM reads the table's talk, says whom it suspects and trusts, puts the decision in words and, as
  the Assassin, names Merlin. The model that talks is never told the seat's role, so no line can let it slip. A move
  waits 12 s at most for its words, then plays without them. Asked whether it is an AI, it says yes. Its prompt files
  are `apps/ai/prompts/avalon/`. Offered with an LLM in dev, staging and **prod**: its numbers were read as
  clearing 20261103 Q86's bar on 2026-12-24 and its live check on staging passed that day, so it lists `prod`
  (`feat/ai-avalon-steady-prod`), and the host of an online 阿瓦隆 there sees 🤖 too. **The arena** reports 阿瓦隆's own numbers (good
  votes that were right, teams that could fail, evil votes for its side, the Assassin's hits, quests won, proposals),
  the answers played without the LLM, and the LLM's own answers timed apart; the AI service's line at a game's end
  counts the first too.

### Changed

- **The owner's pull requests are checked on the owner's PC, not on GitHub** (`chore/checks-on-this-pc`): `land check`
  runs the whole gate on the branch merged into the newest `main` and starts both images, in about a minute and without
  Actions minutes. CI skips those pull requests, runs for other people's and by hand, and no longer after a merge: a tag
  waits for `land check main` instead. A session opens its pull request itself once the gate is green; people review and
  merge as before ([docs/development.md](docs/development.md#ci)).
- **The AI players' plan for one builder** (`docs/ai-players-decisions`): Q83–Q85 decided (no format for outside LLM
  scripts, one complete request per decision, news sent to AI seats without a prompt), N6–N8 the owner's, the LLMs local
  in every environment; `CONTRIBUTING.md` and `CODEOWNERS` follow.
- **The root guide tightened** (`docs/root-guide`, G5 of the guides audit): its history and the launchers' detail moved
  to docs, the Node pin and the LLMs' "local only" said once, and each rule a sentence, its check and why, every
  heading unchanged. `AGENTS.md` goes from 24,911 to 22,732 characters (the two files every session loads: 25,284).
- **The package guides in one shape** (`docs/package-guides-shape`, G6 of the guides audit): `apps/bot/AGENTS.md`
  (48,382 characters, past the 40,000 a 200K-token session keeps) split by folder, moved word for word into guides for
  `src/runtime/`, `src/tables/` and `src/dev/`; every package guide in five sections, Map, Rules, Gotchas, Tests and
  Read more; each game's `CLAUDE.md`, and the runtime's, also loads the engine's guide; `pnpm docs:check` fails on a
  guide over 30,000 characters.
- **Werewolf's guide tightened** (`docs/tighten-werewolf-guide`, G7 of the guides audit, its first guide): the rules
  grouped by the game's moments, each a bold sentence, the test that checks it and why; the history moved to
  `docs/history.md`, the traps to Gotchas with their symptoms, and the root's rules left to the root. "A new setting
  goes at the end of `fields`" is said once, in the engine's guide, which every game loads.
- **The bot's guides tightened** (`docs/tighten-bot-guides`, G7 of the guides audit): the word pairs', the word pool's
  and the role art's rules leave the runtime's guide for new guides beside their code (`apps/bot/src/words/`,
  `apps/bot/src/art/`), so a session editing them loads them; each rule a bold sentence, its test and why; the history
  and the root's copies out.
- **The engine's guide tightened** (`docs/tighten-engine-guide`, G7 of the guides audit): the contract's rules grouped
  under headings, each a bold sentence, its test and why; its Settings says in one place what a new setting must do —
  at the end of `fields`, a `.catch(default)`, and played as before by a deal recorded without it; the history and
  the root's copies out.
- **Avalon's guide tightened** (`docs/tighten-avalon-guide`, G7 of the guides audit): its rules grouped under
  headings, each a bold sentence, its test and why; its "known gaps" and dated asides moved to `docs/history.md`; its
  copies of the root's and the engine's rules out, the `fields` rule among them (Avalon's points to the engine's, with
  the Lady as its example). The engine's and the runtime's guides no longer say Avalon's role card changes with the
  Lady's result.
- **誰是臥底's, `wordgen`'s and `llm`'s guides tightened** (`docs/tighten-spy-guides`, the last of G7 of the guides
  audit): their rules grouped, each a bold sentence, its test and why; their phase labels and finding numbers out; the
  root's copies out, 誰是臥底's `fields` rule a pointer to the engine's Settings; `FailoverLlm`'s behaviour said in
  `llm`'s guide, where its code is, not in `wordgen`'s, which no longer names a test that moved with it.
- **The guides audit verified on `main`** (`docs/guides-verification`, its phase 4): every link resolves, every audit
  replays, every rule an audit placed is at its home, the guard behaves as on its branch, and a dry read of three
  sessions is right on all nine questions; the guides measured against the audit's start, the root's two files at
  10.0k tokens; the owner's second `/doctor prompt-audit` finds one stale path; a 200K-token session loads every
  guide whole. Records only.
- **CI spends about half the Actions minutes (`ci/fewer-actions-minutes`).** The repository is private, and the
  account's $12 monthly allowance (2,000 Linux minutes, shared by every private repository) ran out on 2026-09-29 and
  2026-10-28. Half of this repository's bill was GitHub rounding each short job up to a minute, and the post-merge runs
  repeated what the PR had just checked.
  - **One job, `verify`,** replaces `changes`, `check` and `image`. Its first step, `.github/scripts/ci-plan.mjs` (no
    dependencies; a dry run with `--base`/`--head`; its own tests), plans the run from the changed files and fails open
    (a manual run, no diff, an unknown file or an error means everything).
  - **What runs:** the tests of the packages a change can affect (its packages and their dependents, from the
    manifests); Prettier on the changed files; and the image only when a file it is built from changes. The image is
    built from the committed tree in the background beside the tests, then booted and checked on `/health` as before.
  - **Docs-only changes start no run.** `docs/role-art.md` and `art/`, which `role-art.test.ts` reads, now run that
    test: until now a PR touching only them skipped it.
  - **A merge whose tree its PR run verified checks nothing more:** the PR run records the tree as an artifact,
    `verified-tree-<hash>`, and the merge's run finds it.
  - **Push runs to `main` no longer share a concurrency group.** In one shared group, a newer push could cancel a
    pending one before its files were checked.
  - **One 10-minute timeout.** The workflow no longer claims a branch protection that GitHub Free can't give a private
    repository.

  `docs/development.md` (CI) says what runs when. Replayed on the first 32 merges, it comes to ~90 billed minutes a
  month, against 180 billed and ~229 at today's test times.
- **The golden transcripts are the bot's tests (`chore/retire-console`).** The twelve scripts and their `.out` files
  moved unchanged to `apps/bot/test/transcripts/`, played by `test/helpers/transcript.ts`; after an intended change to
  what players see, `UPDATE_GOLDEN=1 pnpm --filter bot exec vitest run test/transcripts.test.ts` rewrites them. Their
  scripts and how to write one: `apps/bot/test/transcripts/README.md`.

- **The guides, for two contributors (`docs/collaboration`, N2).** `CLAUDE.md` imports the root `AGENTS.md` alone and
  each package's guide loads when a session works there (a session starts on ~23 KB of guides, not ~204); every rule
  has one home; the history moved to `docs/history.md`, the release procedure to `docs/releasing.md`.
- **The bot's `src/` grouped by kind (`refactor/layout`, N3):** `app/`, `ops/`, `words/`, `art/`, `cli/`, `copy/`;
  five files stay at the top. In the container the CLIs are `node apps/bot/dist/cli/<name>.js`.
- **`scripts/` by purpose (N3):** `scripts\dev\dev.bat`, `scripts\deploy\docker-up.bat` and `staging-up.bat`,
  `scripts\deploy\image-tag.mjs`, `scripts\check\env-check.mjs`, `scripts\dev\db-reset.ts`; `scripts/README.md` lists them.
  `pnpm typecheck` now covers `scripts/` too (`db-reset.ts` never was).
- **`GameRunner` and `TableService` split into parts (`refactor/runner-and-tables`, N4)** behind the same facades:
  `runtime/render.ts`, `intro-outro.ts`, `deadlines.ts`, `recovery.ts`, `role-image.ts`, `dev.ts`; `tables/menus.ts`,
  `host.ts`, `talk.ts`, `names.ts`, `dev/lobby.ts`, `words/ratings.ts`. Nothing a player sees changed.
- **Fake players are 🎲, AI players 🤖** (N6b): the dev tools' fake players' names and a nameless seat's mark moved to
  the die (dev only), and `/admin`'s word-generator line to 🧠. In dev the owner's 🤖 AI 玩家 menu adds fakes too
  (🎲 假玩家（測試）+1), with or without an AI service.
- **Each game's view in its own module (N5):** `src/view.ts` in 阿瓦隆, 狼人殺 and 誰是臥底, the view's type beside
  it: what a seat sees, and what an AI seat will be sent.
- **A standing grant for coding sessions** (`docs/agent-grant`, G1 of the guides audit): `AGENTS.md`'s "Git workflow"
  says once what a session may do with git without asking — branch from `main`, commit, push its own branch at the
  hand-over — and what stays with people: `main`, tags, releases, merges, deploys. It replaces "only when explicitly
  asked" and the grant pasted under every phase's prompt; `CLAUDE.md` ends each turn with the live state and the next
  steps; the scopes list gains the five in use and `guides` and `agent`. The PR template asks for the hand-over's five
  parts: summary, commits, verification, what the deploy needs, what is left. `release vX.Y.Z` lets a session commit
  and push `chore/release-vX.Y.Z`, and the post-merge `git pull` is `--ff-only`.

### Removed

- **The console simulator (`chore/retire-console`, 0.2.0's N1).** `apps/console`, `pnpm console`,
  `scripts\console.bat` and the bot's `bot/lib` export are gone: nobody ran the simulator by hand any more. To play a
  table alone, use the test bot with fake players and `/dev` ([docs/development.md](docs/development.md#playing-a-test-table));
  its golden transcripts live on in the bot's tests (above). 969 → 961 tests: the eight that tested the simulator
  itself went with it.

### Fixed

- **Five wrong lines in the agent guides** (`docs/guides-stale-lines`, G0 of the guides audit): Avalon's guide said a
  secret refusal is logged without its seat — the runner never logs one; three built features were still described as
  plans (誰是臥底's speech turns, `/history`'s removal, 20261002's Q28–Q30); the `/analysis` skill called an older page
  the latest.
- **Two stale lines in the bot's guide** (`docs/fix-guide-drifts`, found by the guides audit's verification): a new
  env key goes in the three `*.example` templates, not "both" (`docs/configuration.md` now names staging's too); the
  golden transcripts' seeds are said without the removed `apps/console`.
- **狼人殺: the night's ⏰ no longer tells whether the witch is done** (`fix/werewolf-night-deadline`, found by N6a). In
  a one-part night (online by default) whose wolves decided late, the deadline every night prompt shows grew by half a
  night only while a living witch hadn't acted, so a seer still picking could tell. It now grows for everyone once the
  wolves decide late, witch or not: such a night may run up to half a night longer when someone hasn't acted.
- **狼人殺: an AI seat's fallback never self-destructs** (`fix/werewolf-quiet-fallback`, found by staging's AI check).
  While the AI service was down, the fallback that played a wolf's turn did what a fake player does now and then: it
  self-destructed, ending the day (in the sheriff election, the badge too), a move its AI player never chose. A fallback now makes every
  other move as before, and the dev tools' fake players still self-destruct.
- **The logs no longer tell an AI player's role** (`fix/ai-log-role-tells`, found by `werewolf.steady`'s live check on
  staging). No line held a role, but the owner, who plays and reads the logs, could work one out: at 狼人殺's night
  only the witch's answer took seconds and had tokens, a wolf's prompt was longer than a villager's, and who was asked,
  and how often, showed who acts, with 夜晚大家都點 on too. The AI service now logs a game's totals at its end (answers,
  times, tokens, failures), and a single answer in dev only; the bot logs nothing of an AI seat, its moves included,
  while whom the game waits on is a secret, nor which seats were told the news, and sums the game's AI seats up in one
  line at its end. People's own lines are as before.
- **阿瓦隆: the log no longer names the AI player who is the Assassin** (`feat/ai-avalon-llm`). During the
  assassination the bot waits on one seat, and its lines said which. It now logs nothing of an AI seat there, as at
  狼人殺's night, and the host's 🔔 answers without a count. A person's own pick is still logged with their seat.
- **誰是臥底's and 狼人殺's AI players say they are AI when a person asks** (`fix/ai-says-it-is-an-ai`): `spy.steady` and
  `werewolf.steady` are version 3. Version 2 never said yes: it dodged, suspected the person who asked and, twice in
  64 asks of 狼人殺's, said it was a person. Now the seat that was asked answers 「對，我是 AI」 in its next line, once,
  whatever its role, and a sentence that denies it never reaches the table. 阿瓦隆's already said so.

### Security

- **The image and CI pin Node 24.22.2 (`fix/node-runtime-pin`).** Node 24.22.1 (2026-10-21) fixed CVE-2026-111497,
  "Node2Shell": an out-of-bounds write in the Brotli decoder, in CISA's KEV since 2026-10-27. Here, both the
  Telegram client (node-fetch) and the word generator's LLM client (Node's `fetch`, over plain HTTP on the LAN) decode
  a `br` response whatever they asked for. The same release fixed nine more CVEs and stopped trusting eMudhra's
  intermediates, whose keys could be recovered (an older Node accepts a forged certificate for `api.telegram.org`).
  Prod was already on a fixed Node (24.22.1 since 2026-10-28, 24.22.2 with `v0.1.0`), but only by the floating
  `node:24-trixie-slim`'s timing. Now:
  - both `FROM` lines name `node:24.22.2-trixie-slim`, and both stages run `apt-get upgrade`;
  - `scripts\docker-up.bat` and `staging-up.bat` build with `--pull`. A copy of a tag in the local image store wins
    over Docker Hub's, which is how another image on the same PC was rebuilt on a vulnerable Node on 2026-10-29;
  - `.nvmrc` (24.22.2) is CI's Node;
  - `engines` is `>=24.22.1`, with `engine-strict` in `.npmrc`, so pnpm refuses to install or run on an older Node.

  The boot banner and `/health` name the Node (`node 24.22.2`), and CI's image boot checks it against `.nvmrc`.
  **`HEARTBEAT_URL` must be https://:** a monitor on the internet over plain http would be a response anyone on the
  path could write, and Node's `fetch` decodes whatever it is sent. No deploy had set one, so nothing breaks.

  PHP2Shell (CVE-2026-109618, -109619) doesn't apply: nothing here runs PHP.

## [0.1.0] - 2026-11-02

**The first release: the whole plan, phases P0–P7.** Tables in private chats with a live lobby card, played in person
or online; **阿瓦隆** (Avalon, 5–10 players) with the Lady of the Lake and quest cards nobody can attribute; **狼人殺**
(Werewolf, 6–12) with the bot as 主持人, the sheriff and three advanced roles; **誰是臥底** (Who's the Spy, 4–12) from a
word list written for the bot and pairs from the owner's local LLMs, custom themes included; `/stats` and `/top`, role
pictures, nightly backups, the owner's `/admin`, staging and an external heartbeat. It rolls up the six pre-releases
`v0.1.0-alpha.1` … `v0.1.0-alpha.6` and P7's hardening; prod has run P7's code since 2026-10-28. Release notes:
[docs/release-notes/v0.1.0.md](docs/release-notes/v0.1.0.md).

### Added

- **Staging: the prod image on the test bot (P7, `feat/p7-hardening`).** `scripts\staging-up.bat` builds
  `boardless-bot:candidate` (also named `<version>-<sha>`) and runs it on `@BoardlessTestBot` as its own compose project
  (`docker-compose.staging.yml`: `boardless-staging`, the volume `boardless-data-staging`, `/health` on
  `127.0.0.1:18091`, `.env.staging` from `.env.staging.example`), waits until it is healthy and prints its boot log;
  it refuses while the dev bot runs (the same token) and never restarts by itself. A release is rehearsed there, then
  `scripts\docker-up.bat <version>-<sha>` deploys that exact image. `docs/deployment.md` ("Rehearse on staging first").
- **An external heartbeat (P7, 10 R-O4).** With `HEARTBEAT_URL` set (a healthchecks.io check, or any monitor a GET
  reaches), the bot pings it every `HEARTBEAT_INTERVAL_SECONDS` (60) while it is healthy — long polling, a poll within
  90 s — so a monitor outside the PC alerts the owner when the bot is down, deaf, or on a PC that slept: a bot that is
  down can't message anyone. A failing ping is logged once, and its recovery; `/health` gains `heartbeat` (`lastOk`,
  `failures`, `skipped`). The URL is kept like a token: only its host is ever printed. `docs/deployment.md` ("The
  external heartbeat").
- **A players' guide in 繁體中文 (P7):** `docs/players.zh-TW.md` (玩家指南), one page to hand a new player — joining (a
  code, `/join`, a link), the role card and 👁, the board and `/table`, in person and online, the end and its 👍/👎,
  `/stats`, `/top`, `/rules`, and how not to give a role away. The 誰是臥底 guide's known issues are brought up to date.
- **A load test (P7, 14 C11).** `apps/bot/test/load.test.ts`: ten tables at once (four 狼人殺 of twelve, three 阿瓦隆 of
  ten, three 誰是臥底 of eight — 102 people) against a transport like Telegram's, on one manual clock: every game ends, no
  flood limit is hit at the default 25 calls a second, nothing is lost; a player waits 0.7 s for their buttons at the
  median, 6 s at p95, 26 s at worst (ten tables starting in the same second). A friends' table gets them within 3 s.
  The numbers are in `19_p7-hardening.md`.
- **Telegram's errors by kind on `/health` (P7, 17 O9).** `metrics.telegramErrorKinds` counts each failed Bot API call
  as `<method> <code>: <description>` (numbers folded to `#`), the most frequent first, at most 30 kinds; the log says
  each kind once per boot (`[telegram] first … since the boot`). The friends' online evening left 114 errors and no
  word on what they were: now a harmless `message is not modified` is told from a fault.
- **誰是臥底's word pairs from the local LLMs (P6b, `feat/p6b-llm-words`).** With `WORDGEN_LLM_*` set, the bot asks the
  owner's two **local** servers — a primary and a fallback (Q50), never a hosted API: the boot refuses an address off
  the LAN — for more pairs, **in the background**: every category × difficulty keeps `WORDGEN_POOL_TARGET` (10) pairs
  nobody has been dealt, refilled once below half, **the thinnest first** (the static list's two-pair cells). The
  reference's `FailoverLlm` is ported (a failed primary hands the request to the fallback and is skipped for a minute).
  What the model writes is checked before it is kept: a zh-TW prompt with a JSON schema; converted to Taiwan's words
  (OpenCC character for character, 臺 → 台, and a map of mainland words: 地鐵 → 捷運, 菠蘿 → 鳳梨, 軟件 → 軟體); 07 §5.3's rules with a blocklist; no pair
  already stored and no word the category already has; then **reviewed by the model** as a judge of 07 §5.1 — about half
  of a batch survives. Those pairs are dealt, rated and retired like the list's; a game never waits for them, and with
  the servers down it deals what is stored. `/admin` shows the pairs by source, which server answers and what the pool
  is doing; the log names cells and counts, never a word. Design: `07_game-whos-the-spy.md` §9; checks: `18_…`.
- **Custom themes for 誰是臥底 (P6b):** 🎨 自訂主題 in ⚙️, on a bot with its local LLMs — tap it, then send the theme
  (京都旅行, 哈利波特, up to 20 characters); it replaces the category. On ▶️ the LLMs write a dozen of the theme's pairs while
  every card says 🎲 AI 正在照主題出題 (30 s at most), and the game deals one of them — the review names the theme; the
  next games deal the others at once. The words are the theme's own (its terms, people, places: 量子力學 → 薛丁格／海森堡) — both words of a pair, never a term beside an everyday analogy; a batch with nothing usable is asked
  again once; with no answer in time, the game starts from the list and says so on the board and in the review. A theme's
  pairs are kept apart from the deck (schema v6) and shared by every table typing the same theme; the typed theme is
  masked in the log like table talk.
- **The engine's settings can be typed and can need the bot** (P6b): `SettingField.text` (the host's next message is
  the value) and `needs` (a field only where the bot offers it: `llm`), with `GameUi.settingHint`.
- **`WORDGEN_*`** (both templates, `docs/configuration.md`): `WORDGEN_LLM_BASE_URL`, `…_MODEL`, `…_API_KEY`,
  `…_DISABLE_THINKING`, their `WORDGEN_LLM_FALLBACK_*` twins, `WORDGEN_LLM_TIMEOUT_MS`,
  `WORDGEN_LLM_FALLBACK_COOLDOWN_MS`, `WORDGEN_POOL_TARGET`. Unset: the static list only, as before.
- **誰是臥底 (Who's the Spy), with a word list (P6a, `feat/p6a-spy`)**, offered in every profile — `/new 誰是臥底`
  (also 臥底, `spy`, `undercover`), 4–12 players. Everyone gets a word: most players the civilians' one, one to three
  spies a word close to it, and an optional **白板** none — and **nobody is told which side they are on**: the card is
  the same for every phone and the word is in 👁 only (no role picture: one would tell a side). Each round everyone
  describes their word in turn, from a random player (never the 白板 in round 1), clockwise: **in person** out loud,
  tapping ✅ 說完了; **online** the speaker's next message *is* the description — kept with the game, relayed in the
  round's section, and sent back when it says the speaker's own word ("描述不能包含你的詞"). Then everyone votes, a pick
  and ✅ as in 狼人殺 (no voting for yourself); the most voted is out and the table is told their side; a tie goes to one
  PK, a second tie puts nobody out. The civilians win once every spy and the 白板 are out; the spies' side — the 白板 with
  them — once three are left with one of them in. House rules (📜): the side told or kept hidden, the spies winning at
  parity instead, the 白板 voted out guessing the civilians' word (right, and the spies' side wins), no PK, the next
  round starting after the last one's first. ⚙️ has the spies (by the count, or 1–3), the 白板, the words' category
  (➖ / ➕ through 16; the middle button 隨機) and difficulty, and the timers (a description 1 min, a vote 45 s, online by
  default). One section per chat holds the latest round — the descriptions, the vote seat by seat, the PK, the exit —
  edited in place and moved to the bottom at each piece of news; the end says both words; the review, 📜 本局紀錄 and
  `/stats 誰是臥底` (as 平民方 and 臥底方, each role, the votes that found a spy, a spy's rounds) follow. A seat that leaves
  is out at once and the game goes on. Host guide: `docs/games/spy.md`.
- **The word list** (`packages/wordgen`): **234 pairs in 16 categories** (食物, 飲料, 蔬果, 零食甜點, 動物, 居家用品, 地點, 交通,
  職業, 運動休閒, 身體, 學校辦公, 自然天氣, 3C 科技, 節日文化, 穿搭), each 簡單, 普通 or 困難, in 繁體中文 with Taiwan's words —
  written for the bot, not collected from websites, and held by tests to 2–6 Han characters, neither word inside the
  other, no pair twice and no word in two pairs. Synced into the database at every boot (`words: 234 static pairs`); a
  game is dealt a pair of its table's category and difficulty that neither the table played in its last 30 games nor a
  seated player saw in their last 50 — and once a narrow setting's few pairs have all been seen, one of its category
  (then its difficulty, then any) instead of the same few in turn (Q49, from the owner's checks). The words are in Chinese for English phones too (Q25).
- **👍 / 👎 for a pair:** after a 誰是臥底 game, the post-game card of everyone who played it says its words and asks
  "好玩嗎？" — 👍 好玩 · 👎 不好玩, ✓ on yours, the same button again takes it back; once a pair's 👎 outnumber its 👍 by
  three, no table is dealt it again.
- **Schema v5:** `word_pairs` (the pairs, their use and ratings), `games.pair_id` (the pair each game was dealt, so a
  table's and a player's recent pairs are a query) and `pair_ratings`. Prod's v4 database migrates on the first boot; the
  image before can't start on it after, so a rollback means the backup from before the deploy.
- **The engine's content hook** (P6, the review before P6's first item): a game names the kind of content its deal
  needs (`GameModule.content`); the bot's source of that kind draws it before the deal, from the game's seed, and `setup`
  gets it (`SetupInput.content`) and records it in the deal, so a replay never needs it again. The test kit's
  `playRandom` takes `content`. The bot's callback namespace `wp` (👍/👎) is reserved.
- **The owner's dev tools for testing one role: 🎭 a pinned role, 矛盾 (🛡️ the shield, 🔱 the spear) and 🔮 透視 (dev
  only, 2026-10-12).** Testing the witch at six seats took some twenty re-deals, and the first night or day often ended
  the test anyway; testing the hunter meant waiting to be killed. **🎭** (阿瓦隆 and
  狼人殺): **🧪 開發工具** on the owner's own lobby card — host or not — lists the roles a deal at this count hands out;
  a tap pins one, and every deal from then on gives it to the owner's seat until **🎲 隨機** (`/dev role 女巫`,
  `/dev role off`). The pin is swapped in after the normal shuffle — two seats change, nothing more is drawn — and the
  deal is recorded as dealt. **矛盾** (狼人殺), one at a time: **🛡️ 盾** — nobody else's kill, poison, exile ballot, shot,
  take or duel can take the owner out — a rule in the game's `decide`, not a filter: a kill decided before it came on
  does nothing at dawn, turning it on takes the seat out of the picks, ballots and aim already on it, and fake players
  aim elsewhere; **🔱 矛** — the fake players' kill, check, poison, shot, take, duel, ballot and badge all go to the owner,
  and the guard and the antidote never cover them, at the rate the fakes act anyway: the owner as the hunter dies to the
  pack the first night and shoots. Both are one system event (`StanceSet`). Set on 🧪's menu (or `/dev shield`,
  `/dev spear` in a lobby), it holds from the start of every game; **🔱 矛｜🛡️ 盾｜關** on the owner's board (or the same
  commands) switches it any time; it follows the owner on `/dev as`, and every board marks the seat 🛡️ or 🔱. **🔮 透視**
  (both games; 🧪's menu or `/dev god`): the owner's board lists every fake player's role, by role, 💀 on the dead —
  never a person's. All kept until changed, across tables and restarts, in `DATA_DIR/dev-prefs.json`; the owner's card
  says what is set. **Absent in prod** behind the dev tools' two guards; the buttons are the bot's own `dv` namespace
  (the owner's presses only). The engine's contract gains `SetupInput.dev` (`DevDeal`), `DevStance`, `pinRoles`,
  `composition`, `stance`/`stances`, `seatRoles` and `GameUi.roleName`; no rules-version bump, and without them the fake
  players draw as before. A tenth golden transcript (`werewolf-6p-dev-tools`); the other Avalon and Werewolf
  transcripts gain the owner's 🧪 row. Checked live the morning after the first round (🎭 and 🛡️) and at noon after the second (🔱 and 🔮); the
  buttons read 🔱 矛 before 🛡️ 盾, as the word does.
- **Role pictures: a folder per role (`feat/role-images`, 2026-10-13).** The 🖼 角色圖 on a role card sends one of
  its role's pictures from the repo's `art/` folder (`ART_DIR`, a new key: dev `<root>/art`, the container `/art`):
  `art/<game>/roles/<role>/` holds any number of PNG or JPEG pictures under **any name** (`.jfif` taken: what a file
  is comes from its bytes), with one level of batch subfolders; `art/<game>/extras/<name>/` holds pictures that aren't
  roles (card backs, the Lady of the Lake, the badge), kept for later. Each game, each player gets one of their role's
  pictures — drawn from the game's seed, the same all game and after a restart; **players who share a role get
  different ones** while there are enough — and a role whose folder is empty shows its placeholder (each game's
  `assets/`, in the image). **The folders are in git, the pictures are not**: a `.gitkeep` in each of the 51 — the 18
  roles, **28 role ids reserved** for roles not built yet (the friend's card page: 善良/邪惡蘭斯洛特, 狼美人, 丘比特, 熊…)
  and 5 extras — with `art/README.md` and `art/CREDITS.md`; never baked into the image: compose mounts `./art`
  read-only, so new pictures need a restart, not a rebuild. The boot logs a report — the roles with pictures, those on
  their placeholder, what is kept for later, what was left out ("did you mean wolfKing?") — and **`pnpm art:check
  [--list] [<folder>]`** prints it, with every folder's pictures, to look a delivery over before it goes in (a card in
  the wrong folder would show a player the wrong role). An upload is named by its content (`merlin.jpg`), never the
  file's own name; which seat got which picture is never logged. Once a game is over (finished, not ended early) 🖼
  keeps answering like 👁 and the picture isn't deleted after 15 seconds — the roles are out — until the table's next
  game or its closing (the owner's live check, 2026-10-13: it had answered 已過期). The engine's `GameDef` gains `art` (`GameArt`: a
  game's roles, reserved ids and extras); each game exports `RESERVED_ROLES` and `EXTRAS`. **This replaces the art
  styles** (畫風, Q31) built on `feat/live-check-2` — a folder per style, the host's 🎨 on ⚙️ — before any release:
  AI-made pictures don't fall into styles, and a picture only its own player sees makes a table-wide style
  meaningless (Q36–Q45, decided 2026-10-13). An old ⚙️ still on screen has expired; **schema v4**'s `tables.art` and
  `games.art` stay, unused. For whoever draws: `docs/role-art.md` (and a 繁體中文 copy).
- **Werewolf: 🌙 夜晚兩段, the two-part night (Q27, `feat/live-check-2`).** In person the witch could do nothing until
  the wolves had decided, so hers was the one prompt still open while everyone else's said "✅ 已確定" — the friend in
  the two-account live check spotted it, and players were tapping confirmed prompts to look busy. With this house rule
  (on by default in person, with decoys) the night has two parts for everyone: first every living player's pick — the
  witch's a suspect, like a villager's — then, once the pack has decided, every prompt turns at the same moment
  (edited in place) into two more questions: the witch's antidote and poison (both every night, a 🙅 where a potion
  can't be used), a guess for anyone else, which does nothing. Every move is still one `NightMove`; dawn, the night's
  record and the decoys' statistics read the first part's picks; the second part has a deadline of its own (half a
  night) when the timers are on. The night prompt also asks everyone to keep their eyes on the phone until dawn, and
  (since the owner's check of the merged branch: "clearer message for the steps flow") its title names the step —
  "🌙 第 1 夜 · 第 2／3 步", then "3 步都完成了 ✅" — and the wait after the first says steps 2 and 3 will appear in that
  same message, without a buzz; 👁 says "第 2 步・解藥…", "第 3 步：你最懷疑誰是狼…". A deal
  without the setting (a game in flight at the deploy) plays as before, so there is no rules-version bump. A new
  golden transcript plays it (`werewolf-6p-two-part`); the other in-person scripts turn it off to keep their course.
- **A countdown in a timed prompt's last 10 seconds (Q30, `feat/live-check-2`).** The line "⏰ 限時 1 分 30 秒（12:03:30
  截止）" turns into "⏳ 剩 10 秒（12:03:30 截止）", then 5, 4, 3, 2 and 1 — silent edits of the prompt itself, no new message,
  on every prompt that shows the line (awaited or not, so a phone never says more than the line does). Six edits
  per chat stay within Telegram's one message a second per chat (the 4 came with the owner's check of the merged
  branch: "from 5 to 1 looks weird"); a restart inside the last ten seconds picks up at
  the next tick. In one timed game of the two-account live check five deadlines passed unnoticed. Every game gets it
  from the runtime.
- **Timer steppers and 不限時 (Q29, `feat/live-check-2`).** In ⏱️ 各階段時限 every timer is a row
  `[ ➖ ] [ 投票：1 分 30 秒 ] [ ➕ ]` — one step down or up a finer list — and **不限時** is the middle button's (the owner's check
  of the merged branch: ➖ stops at the shortest time; the middle button, pressed again, gives back the time set before
  — Q32 — or, after a restart, the mode's default): that stage alone gets no deadline, reminder or countdown, while the
  others keep theirs. Avalon's 湖中女神 row is shown whenever the timers are (it was hidden while she was off, which
  the two-account live check took for a missing setting); Werewolf's 🌙 夜晚最短 is a stepper too (10 s to 90 s). Every
  earlier value is still in its list. Generic: the engine's `SettingField.stepper`.

- **A seat that leaves mid-game (Q22, `fix/p5-review`).** The game now records a departure (the engine's `leave`), and
  **a seat that left gets no result**: neither a win nor a loss, so `/stats`, `/top` and `pnpm stats:rebuild` leave it
  out. **Werewolf:** the departed seat no longer stays a living "ghost" until the table exiles an empty chair — the
  host's board shows **🚪 讓 3 號 小王 出局**, and after a confirmation the seat is out as a death (cause `left`): no
  last words, no ability, its role told at the end, the badge lost if it held it; the win check runs, and the night,
  the speeches, the vote or the election goes on without it. The day section says "🚪 3 號 小王 離開了遊戲，算出局".
  **Avalon:** when the Assassin has left, the evil team's lowest seat still at the table names Merlin (its 👁 says
  so), instead of good winning by default. A 📵 seat (it may come back) is never offered for 🚪.
- **Werewolf house rule 投給自己 (Q24):** whether a voter may vote for themselves in the exile vote and its PK — allowed
  by default, as before; when not, the voter's own seat isn't among their buttons. In 📜 本桌規則.
- **The review of 阿瓦隆 and 狼人殺 before P6** (docs, 2026-10-06): no rule
  found wrong; seventeen findings at the edges the tests miss (the host's 🔔/⏭️ at night, the night pick and
  refusal alerts on screen, recovery not isolated per game, seats that leave, online typed votes, Telegram Web's grey
  buttons), eleven missing checks, the owner's questions Q20–Q26 and what P6 must settle first. Each host guide gains a
  **Known issues** section (`docs/games/avalon.md`, `docs/games/werewolf.md`), and `docs/deployment.md` says how to
  **name a tagged build and deploy it by name** (`docker tag boardless-bot:0.1.0-c0db0cb boardless-bot:0.1.0-alpha.4`,
  then `scripts\docker-up.bat 0.1.0-alpha.4`) and why a rollback waits for the games in flight.
- **The two-account live check** (docs, 2026-10-07): the first live
  check with a second real account (39 games in person, no error), read from the dev log and database: three bugs
  (Werewolf's 上帝視角 shows every role during a dying player's own last words, shot or badge — on by default online;
  "今晚救了 null 號" in the witch's 👁; Avalon's record lists ↩️ before a round's proposals), a "failed" self-save that
  was 同守同救, and designs for the requests — the in-person night's tell, `/history` as buttons, timer steppers with
  不限時, a last-10-seconds countdown, notes, art styles kept out of git — with the owner's questions Q27–Q31. Both host
  guides' **Known issues** say what to avoid until the fixes (keep 上帝視角 off).
- **狼人殺 complete (P5): the sheriff (警長).** On by default (⚙️ ⭐ 警長), the election comes on the first day
  **before the night's deaths are told**, so everyone — the night's dead too — takes part: each player says whether
  they run (🙋 上警 / 🙅 不上警, then ✅), the candidates speak round the table from one of them at random and may
  withdraw at any speech (🏳️ 退水, then ✅: no vote then), those who never ran vote (a tap, then ✅), a tie goes to one
  PK, and a second tie, no votes or every candidate gone leaves no sheriff (警徽流失); a lone candidate is elected. The
  sheriff's exile vote counts **1.5** (⭐ on their ballot in the day section); each day they choose where the speeches
  start — beside the night's dead, or beside themselves after a quiet night — and speak last; when they die (or a
  sheriff idiot shows his card) they pass the badge to a living player or tear it up, before their last words. The day
  section tells the election seat by seat, the night after it.
- **Self-destruct (自爆, P5):** a living werewolf types **/boom** while the day talks or elects its sheriff — typed, so
  no wolf-only button ever shows on a phone. The wolf is out at once, without last words, and the day ends (the
  night's deaths are still told first when it happens in the election, which loses the badge — or, under the 📜 house
  rule 競選時自爆：延到隔天, resumes the next day). Anyone else, or at the wrong moment, gets the same refusal.
- **Three advanced roles under 自訂 (P5):** **狼王** (the Wolf King) shoots one player when exiled or killed by the pack
  — not when poisoned, shot, duelled or self-destructed; **白狼王** (the White Wolf King) takes one player along when he
  self-destructs (neither has last words; a hunter taken still shoots); **騎士** (the Knight) types **/duel 5** once a
  game during the day's speeches (not in the election): a werewolf is out and night falls, else the knight is out and
  the speeches go on. Each with a placeholder picture. A role registry (`ROLE_DEFS`) says what every role is, so the
  rules ask it instead of naming roles.
- **⚡ 發動技能 (the owner's P5 live check):** typing /boom or /duel 5 in time was awkward, so by day — while the
  self-destruct or the duel could be used — every living player's latest message carries **⚡ 發動技能**: under the
  prompt they have (上警, a speech, 退水, a sheriff vote), else in a silent message of its own that says who is
  speaking. The button looks the same for every role; a tap opens **your own** abilities: a werewolf's 💥 自爆 (the
  white wolf king's says he takes one along), the knight's ⚔️ per other living player — or why not now ("決鬥要等白天
  發言時（競選警長時不行）", "你已經決鬥過了", "這桌不能自爆") — or "你沒有白天能發動的技能", and ↩️ 返回. 💥 and ⚔️ do
  exactly what the typed commands do, which still work. The log shows "AbilityOpened" for anyone who opens it, so it
  names no role; an opened screen does show its owner's role to whoever looks at that phone. In the engine, a prompt option may be
  `aside` — a button nobody waits for: fake players, the test kit, reminders and deadlines leave it alone.
- **Abilities you can't miss (the owner's P5 live check):** when a hunter or the wolf king shoots, the white wolf king
  takes someone along, a werewolf self-destructs or the knight duels, the day section moves to the bottom of every
  chat — the old one deleted, the new one silent — so the news sits right above the next prompt instead of being edited
  far up the chat. No message more. (In the engine: a section's `bump`.)
- **The Werewolf day in order (P5):** the board's log, the day section, `/history` and the review tell the election,
  the night's deaths, shots, the badge, a self-destruct, a duel and the votes in the order they happened.
- **Werewolf statistics (P5):** the badge (held, and won with), elections won, self-destructs, the knight's duels, the
  wolf king's shots and the white wolf king's takes, and the average days survived, in `/stats 狼人殺`.
- **Typed game commands (P5):** a game may read commands of its own (`commands`, `command` in the engine's contract);
  the bot tries them after its own for a player seated at that game, suggests them for a typo ("did you mean
  /boom?"), and masks them in its log at a playing table.
- A third Werewolf golden transcript: twelve seats in person with the sheriff and the advanced roles.
- **狼人殺 (Werewolf), with the bot as 主持人 (P4)**, offered in every profile — `/new 狼人殺` (also 狼人, `wolf`,
  `werewolves`). 6–12 players with the standard setups (預言家 and 女巫 from 6, 獵人 from 7, three wolves from 9, 守衛
  at 10, 白痴 at 11 and 12 — 預女獵白 with four wolves) or 自訂 (the number of wolves, each god in or out); 屠邊 or 屠城;
  and the rules groups disagree on as house rules on a menu of their own (📜 本桌規則), at the standard defaults the
  owner accepted: the witch saves herself on the first night only and loses sight of the target with her antidote;
  guarded and saved dies; last words for the first night's dead (the day's always); the most picked kill when the
  wolves split; one PK on a tied exile; a revealed idiot can't be exiled again. The lobby card names the roles at its
  count and any house rule that differs. Guide: `docs/games/werewolf.md`.
- **The night, all at once:** the wolves (their picks live in each wolf's 👁), the seer and the guard together, the
  witch once the wolves have decided; dawn resolves it (同守同救, a poison no guard stops, one death when the kill and
  the poison land on one seat) and says who died, never how. **In person every living player gets the same night
  prompt** — a button per living seat, 🙅, ✅ 確定 and 👁 — and what a tap does is said only in the 👁 popup (a
  villager's is a "suspect", kept for the stats); every pick is confirmed with ✅; the night lasts at least 20 seconds
  plus a few at random, dawn comes a few seconds after the last move, and every pick and confirmation is one
  `NightMove` in the logs: no screen, buzz, timing or log line says who has a role. Online only the players who act
  get a night prompt.
- **The day:** each death's step, the same for everyone (last words when the rules give them, a button per living
  seat and ⏭️ — only the hunter's tap does something: he aims and confirms 💥), speeches round the table from the seat
  after the lowest-numbered night death (⏭️ 結束發言), the exile vote (a tap, then ✅), a tie's PK, and the idiot who
  shows his card and stays without his vote — all of it, with the night's deaths and the shots,
  in one day section edited in place (📊 第 N 天的結果). A win check after every death, in the order the deaths
  happened. The pinned board keeps every night's deaths and every day's exile and shot.
- **Werewolf online:** deadlines on every stage (night 1 min, speech 1 min 30 s, vote 45 s, last words 1 min, each on
  a submenu; the night's and the vote's come again halfway), with defaults said aloud — a pick made stands, else no
  move at night and an abstention in a vote, a speech ended, an aimed hunter's shot standing; the wolves' own channel
  at night (🐺), the
  speaker's and the dying player's text relayed as their speech and last words, the dead among themselves (👻), and
  上帝視角 for the dead. In person the host's 🔔 and ⏭️ move a slow table on, naming nobody at night.
- **The end of a Werewolf game:** every role on the final board, the review with every night's actions (the kill, the
  guard, the witch, the seer), each day's exile and shot and two or three highlights; `/history` with every vote seat
  by seat (and every role and night once it's over); per-seat statistics for `/stats 狼人殺` and `/top 狼人殺` (each
  side and role, the first nights not survived, votes on wolves, the seer's finds, the witch's potions, the guard's
  blocks, the hunter's shots, the night suspects). Fake players play it; placeholder role pictures ship in
  `packages/game-werewolf/assets/`.
- **Speech turns in the engine** (`aroundTable`, `startTurns`, `passTurn`, `speechTalk`, `turnDeadline`, …): the order
  round the table, the current speaker, the speaker's relay and deadline, for any game with speeches (誰是臥底 next). A
  prompt can ask for the 👁 row (`peek`), as Werewolf's night prompt and death step do.
- Two more golden transcripts: Werewolf at nine seats in person and at twelve online.
- **The dev log is saved to a file** too, `data\logs\dev-<date>.log` (the console's masked lines), so a live check's
  log can be read back instead of pasted.
- **Role pictures.** The role card has **🖼 角色圖**: the seat's picture, blurred and protected, deleted again after 15
  seconds (a tapped picture stays visible on a phone). Avalon ships blank placeholders (PNG; JPEG works too) in
  `packages/game-avalon/assets/`, listed in its `manifest.json`, to be replaced with real art; the image copies them.
  A game declares its pictures (`GameDef.assets`) and names them by id; the bot uploads each once per run.
- **The bot boots and answers in its private chat (P0).** `/start` welcomes a player and `/help` lists what works so
  far, in 繁體中文 for Chinese clients and English for English ones (`DEFAULT_LANG` for anyone else). An unknown
  command or plain text is pointed at `/help`, and a sticker, photo or voice note gets a "text and buttons only"
  answer instead of silence. A leftover button press gets a popup, never an action. A `start=…` deep-link payload is
  logged; P1 makes `join_4821` join that table.
- **Private chats only.** The bot answers nothing in a group or channel, and drops every update from an id on the
  emergency deny-list (`TELEGRAM_BLOCKED_TELEGRAM_IDS`) without a reply.
- **An invite-only gate for the test bot** (`WHITELIST_ENABLED`, on in the dev template). A stranger is told their
  Telegram id, with a 📋 button that copies it, to send to the owner. The owner's `/whitelist` lists, approves
  (`/whitelist <id>`, which also tells the user, in their language) and withdraws (`/whitelist remove <id>`); every
  change is audited. For anyone else `/whitelist` answers like an unknown command.
- **The SQLite store.** One file, `DATA_DIR/boardless.db` (better-sqlite3, WAL), with a versioned migration runner on
  `PRAGMA user_version`: each migration runs in its own transaction with its version bump, and the bot refuses — with
  one clear line — a database written by a newer build or one it didn't create, instead of touching it. Schema v1:
  `users` (names and client language refreshed on every update, so later messages sent outside an update speak the
  right language; the invite approval) and `audit`. `pnpm db:reset` wipes the dev database and refuses any other.
- **The bot's profile and menus are set at boot**, per token: the name, description and short description from the
  naming decision (`免帶桌遊 Boardless｜阿瓦隆・狼人殺・誰是臥底`; `🧪 免帶桌遊（測試）` and 🧪 texts on the test bot), in
  繁體中文 and English, each compared before it is set (the setters are rate-limited and the dev bot restarts on every
  save). The command menu is `/start` and `/help` in both languages; the owner's chat also lists `/whitelist`.
- **`/health`** (dev `localhost:8090`, prod `127.0.0.1:18090` — not another bot's ports): 200 only while the bot is
  long polling and a poll succeeded within 90 s, else 503. It names the build (version, git revision), the profile,
  the bot, the database schema version and the in-process counters (updates, handler errors, Telegram calls, errors
  and 429s — counted under auto-retry, so retried attempts show).
- **A boot banner** that names the build, the profile, the env file it loaded (or where it looked), the root, the data
  folder and `/health`, before anything opens, and never a token; and warnings for dev/prod crossovers, an open test
  bot and a missing owner. A revoked token, no network at boot or a second poller on the token (409) ends the process
  with one `FATAL:` line and exit code 1, which Docker's restart policy retries.
- **Configuration that fails loudly** (`.env` from the repo root whatever the cwd; a variable already set always wins):
  `APP_ENV`, `TELEGRAM_BOT_TOKEN`, `OWNER_TELEGRAM_ID`, `TELEGRAM_BLOCKED_TELEGRAM_IDS`, `WHITELIST_ENABLED`,
  `DATA_DIR`, `HEALTH_PORT`, `TZ`, `DEFAULT_LANG`. A value the bot can't read stops the boot instead of falling back
  to a default — `WHITELIST_ENABLED=ture` no longer means "off", unlike the reference's parser. Templates:
  `.env.example`, `.env.production.example`; `pnpm env:check` compares env files with them by key name.
- **Docker:** a multi-stage `apps/bot/Dockerfile` (Node 24, non-root, `/data` owned by `node` before the volume
  mounts) and `docker-compose.yml` (project `boardless`, volume `boardless-data`, `/health` on `127.0.0.1:18090`).
  `scripts\docker-up.bat` builds `boardless-bot:<version>-<sha>` (`-dirty` for uncommitted changes), keeps the
  outgoing image as `:previous`, deploys, and waits until the container is healthy; `docker-up.bat previous` rolls
  back. `scripts\dev.bat` runs the bot in watch mode on the test bot.
- **CI** (`.github/workflows/ci.yml`): typecheck, tests and Prettier on every pull request and every push to `main`,
  and a Docker build that boots the image without a token and checks `/health` for that build and a migrated
  database. A docs-only change skips both.
- **The contributor guide:** `AGENTS.md` (canonical) and `apps/bot/AGENTS.md`, `CLAUDE.md` (Claude Code notes, the
  quick reference and the release procedure; it imports the `AGENTS.md` files), and `docs/` (development,
  configuration, deployment).
- **The toolchain, on the newest majors (decision Q13):** TypeScript 7.0, vitest 5 (with vite 8, now a peer),
  better-sqlite3 13, dotenv 18, grammY 1.46 with `@grammyjs/auto-retry` 2, Prettier 3.9 and tsx 4.23, on Node 24. The
  P0 trial ported the reference's `env.ts`, `config.ts` and offline-bot test harness and kept every newest major — no
  library fell back to the reference's line. Two adjustments: dotenv 18 reads a `DOTENV_OVERRIDE` from the shell as a
  default, so env loading passes `override: false` explicitly; and better-sqlite3 13 compiles its native addon at
  install (Visual Studio Build Tools on Windows; the image installs `python3 make g++`). zod 4.6 passed the same trial
  (schemas, defaults, refinements and inference under TypeScript 7) and is added with its first use in P1.
- **Tables (P1).** `/new` opens a table (a game picker without a name; `/new 多數決`, `/create`, `/open` and the text
  開桌 work too) with a random 4-digit code. Friends join with `/join 4821`, by sending just the code, or through the
  invite link `t.me/<bot>?start=join_4821` (📋 copy and 📤 share on the lobby card). A player sits at one table at a
  time.
- **The live lobby card**, pinned in every seat's chat and edited on every change: the seats (🏠 the host, （你）
  you), the settings, and anything that keeps the game from starting. The host's card carries ⚙️ settings (a tap
  cycles one; switching 面對面/線上 resets them to that mode's defaults), 🔀 seats (tap the players in clockwise order,
  or 🎲 random), 👥 players (remove one, make one host), 🔒 lock, ▶️ start and 🏁 close; everyone else's has 🚪 leave.
  The host hears of every join and leave. Also `/table` (the card or the board again, at the bottom), `/leave` (asks
  first during a game), `/name`, `/rules`, and the host's typed fallbacks `/go`, `/end`, `/kick <seat>`.
- **Games run on the framework every game will share:** a pinned board per seat, edited in place and silent; a
  spoilered, forward-protected role card with a 👁 button that shows it again as a popup; prompts that buzz when it is
  your turn, can be answered by button or by typing, and are edited into what you did when their phase ends; results
  as they happen, a review (復盤) at the end, and a post-game card to play again with the same seats and settings.
  Every button carries a step token: a stale or forged press gets "這個按鈕已過期", never an action. The host can end a
  game early (🏁 on the board, after a confirmation). An online table's seats are shuffled at the start; in person the
  host's clockwise order stands.
- **A restart loses nothing.** Every action is committed to the game's event log before anything is sent; at boot,
  open games are rebuilt from their latest snapshot and log, their timers re-armed, and every board marked
  "🔄 已恢復". A game whose rules changed in the deploy is ended with a notice instead of guessed at.
- **The outbox** sends every message: in order per chat, paced under Telegram's limits (`OUTBOX_MAX_CALLS_PER_SEC`),
  with queued board edits coalesced. A player who blocked the bot is marked 📵 and the host told; they are back as
  soon as they write. Idle tables close after `TABLE_IDLE_CLOSE_MINUTES`, abandoned games end after
  `GAME_IDLE_ABORT_HOURS`, with a notice.
- **多數決 (Majority), a dev-only toy game** that exercises all of the above before Avalon exists (decision Q9): each
  round everyone secretly picks 1 or 2, the majority scores, a tie goes to a lucky number only the oracle knows. It is
  never offered in prod.
- **Dev tools for the owner on the test bot:** `/dev fake <n>` seats fake players who play random legal moves,
  `/dev as <seat>` takes a fake player's seat. Built only outside prod, and `DEV_FAKE_PLAYERS=true` is refused in prod.
- **The console** (`pnpm console`, `scripts\console.bat`): ten simulated players over the bot's own core in one
  terminal, with `:as`, `:tap`, `:new`, `:join`, `:auto`, `:views`, `:wait` and `:restart`. A piped script runs with
  fixed seeds and codes, so its output is a golden transcript: the console's tests replay two of them byte for byte.
- **`packages/engine`:** the contract every game implements — its rules as a pure decider (`decide`, `evolve`,
  `view`, `prompts`, `phase`, `deadlines`, `outcome`) and a UI half that only ever sees views — plus a seeded RNG
  (xoshiro128**), typed seat-list parsing and a test kit; property tests (fast-check 4.10) check that random games
  end, replay exactly and keep every seat's secret. zod 4.6 parses game settings.
- **Schema v2:** tables, seats, games, the append-only event log, game players (results and per-game stats), the
  bot's tracked messages (so edits and pins survive a restart), and each user's active table. A P0 database migrates
  in place.
- **Configuration:** `TABLE_CODE_DIGITS`, `TABLE_IDLE_CLOSE_MINUTES`, `GAME_IDLE_ABORT_HOURS`, `DEV_FAKE_PLAYERS`,
  `OUTBOX_MAX_CALLS_PER_SEC`, in both templates; `pnpm env:check` flags an env file that predates them. `/health`
  also reports the open tables, the games in play and the outbox.
- **阿瓦隆 (Avalon), the first real game (P2)**, offered in every profile — `/new 阿瓦隆` (also `/new avalon`, 抵抗組織,
  `resistance`). 5–10 players; the official team sizes and good/evil split, quest 4 needing two Fails at 7+, five
  rejected teams in a round losing for good, and the Assassin's last guess at Merlin. The host's ⚙️: the standard
  setup for the count, 基本版 (Merlin and the Assassin) or 自訂 (Merlin & Assassin, Percival, Morgana, Mordred, Oberon,
  each in or out); each role card saying what the role knows (the default) or the eyes-closed script for the host to
  read aloud (in person only); the fifth rejection as evil wins or an auto-approved fifth team; the first leader; and
  whether a vote can change before the reveal. The lobby card shows the roles and team sizes at its current count.
- **Playing it:** spoilered, forward-protected role cards that tell Merlin the evil players (not Mordred), Percival
  the Merlin candidates and the evil players their partners (not Oberon); the leader picks a team by tapping seats or
  typing them (`1 3 4`, `1,3,4`, `１３４`, `134`) and confirms; everyone votes (buttons, or typed 贊成/反對/y/n), and
  the result is shown seat by seat; the team plays Success or Fail on **the same buttons for every member**, a good
  player's Fail is refused with a popup, a card is final once played, and only the number of Fails is ever shown —
  **nobody, not even the owner reading the database, can learn who played a Fail**: the values are erased from the
  log when the quest resolves. Three successes open the assassination (the evil team sees itself, Oberon included);
  the end shows every role on the final board, the review and the vote track.
- **`/role`** sends your role card again, and **`/history`** the game's record (Avalon's vote track: public facts
  during the game, every role after it); the post-game card has **📜 本局紀錄** for everyone.
- Each Avalon game stores per-player numbers for the statistics P3 will show (leading, votes, how often a vote
  trusted the right team, quests, the Assassin's hit, Merlin's survival) — built from public facts and the roles
  revealed at the end, never from a quest card.
- **Fake players play Avalon** on the test bot (`/dev fake 9`): they pick teams, vote, play cards (evil ones mostly
  Fail) and guess as the Assassin.
- Two more golden transcripts: a whole five-player Avalon game and ten seats with fake players. The console's
  `:tap` takes a label with spaces (`:tap 2 阿華`).
- **The Lady of the Lake (🌊 湖中女神, P3)**, a table setting (off by default; suggested from 7 players). She starts
  with the player to the first leader's right; after quests 2, 3 and 4 (unless that quest decided the game) her
  holder picks someone who never held her and confirms. What she showed — good or evil — goes to the holder alone,
  spoilered and forward-protected, and onto their role card (edited in place, so `/role` and 👁 have it); everyone
  else's quest section says who examined whom, and the board shows the holder and who has held her. The review
  reveals every result; the record lists each use; stats count each holder's uses and the evil players found.
- **Deadlines (⏱️ 時限, P3)**, on by default at an online table and off in person, each stage's own on a submenu
  (propose 2 min, vote 1 min 30 s, quest 1 min, the Lady 1 min 30 s, the assassination 3 min by default). A timed
  prompt says when it closes ("⏰ 限時 1 分 30 秒（21:43:30 截止）"); halfway, whoever hasn't acted gets it again (it
  buzzes); at the deadline the stage's documented default applies and is told in the sections, never silently — the
  leader's team filled up, a missing vote not an approval, a missing card a Success, an unconfirmed pick standing (no
  pick: the Lady unused, the assassination missed). A restart re-arms them from when the stage began.
- **The host's 🔔 and ⏭️** on the board, in person or online: 🔔 buzzes the players the game waits for (at most every
  30 seconds); ⏭️ applies the same defaults now, after a question that says what will happen. The vote track marks
  a team the system filled in and a quest whose cards defaulted (⏰).
- **A game goes on when someone leaves it:** whenever the game waits only for seats that left, their defaults apply
  at once, and the leave notice says so (before, the game waited for the host to end it).
- **👑 接手房主:** when the host has sent the bot nothing for 10 minutes, everyone else's lobby card or board offers to
  take over (`/table` draws it); the move is audited and the table told.
- **Table talk at an online table:** what a seated player types that the game doesn't read goes to the others
  ("💬 3 號 小王：……", silent, in each reader's language; one message a second at most; never stored or logged — the
  log line is masked). During Avalon's assassination the evil team talks only among itself ("😈 邪惡方 …"), Oberon
  included. The lobby card and the game's start say so.
- **`/stats` and `/top`** (08 §4–§5): `/stats` sums your finished games per game (games, wins, per team, Merlin's
  survivals, the Assassin's hits) and names the people you play with most; `/stats 阿瓦隆` is the whole card
  (winning streaks, every role, leading, voting — and, as good, how often you read the table right — quests, the
  Lady); `/top 阿瓦隆` ranks by win rate you and the people you have played with, from five games. In the menu and
  `/help`. Avalon's review adds two or three highlights. **`pnpm stats:rebuild`** (in the container
  `node apps/bot/dist/stats-rebuild.js`) recomputes every finished game's numbers from its event log.
- **Nightly backups** (`BACKUP_KEEP_DAYS`, default 14): one a day, from 04:00 in `TZ` (or at boot after a night
  off), an online SQLite copy into `DATA_DIR/backups`, rotated (the newest always kept). `/health` shows the last
  one. `docs/deployment.md` says how to copy them off the PC and restore one. `pnpm env:check` flags an env file
  without the new key.
- **The owner's `/admin`**: the build, uptime, every open table (game, state, seats, host, idle time), the outbox,
  maintenance and the backups, with buttons; `/admin end <code>` closes a stuck table (its players told, audited);
  `/admin pause` / `resume` is maintenance mode — no new tables or games while those in progress finish, for a
  deploy between sessions (`/health` shows it); `/admin backup` takes one now. For anyone else it answers like an
  unknown command; it is in the owner's menu.

### Changed

- **Switching 面對面 ↔ 線上 keeps the host's settings (Q52, `fix/p6-live-checks`).** Every setting went back to the new
  mode's defaults, so the friends' house rules (不公布, 人數一樣多) were lost on the way to 線上 (2026-10-18). Now a
  setting the host changed stays, and one still at the old mode's default takes the new mode's — the timers come on for
  線上 as before. The ⚙️ note says so.
- **Schema v6** (P6b): `word_pairs.theme`, a custom theme's pairs kept apart. The deploy migrates prod's v5 volume; the
  image before can't start on it after, so a rollback means the nightly backup from before the deploy.
- **Words are compared with the characters Taiwan writes both ways folded** (P6b: 臺/台, 裏/裡, …), in the word list's
  keys and in 誰是臥底's own checks: a description saying 陽臺 is refused for 陽台, a guess of 陽臺 is right. The static list
  holds none of those characters, so no pair and no game played changes.
- **The static list's sync adopts a pair the LLM wrote** that the list later names (its history kept), instead of
  failing on the duplicate key.
- **The welcome and the bot's profile name 誰是臥底 as a game you can play** (no longer "coming"); the profile is
  synced at the deploy's first boot.
- **`/history` stays answered through P6's `-alpha.6`** (Q28 said `-alpha.5`, which the owner tagged on the role
  pictures), then P7 removes it.
- **The end waits for each player's ▶️ (the owner's check, 2026-10-11).** The result and the review used to move on
  by themselves after 20 seconds each, to the post-game card — while the table was still talking the game over. Now
  each chat goes on only with its own ▶️ 看復盤 and ▶️ 繼續 (a rematch or closing the table still clears them), for
  Avalon and Werewolf alike; and **👁 on the role card keeps answering after the end** — it had expired the moment the
  game ended — until the table's next game starts.
- **🏁 asks on the message it was pressed on (the owner's check, 2026-10-11).** 結束牌桌's question came as a new message
  under a table card usually at the top of the chat, so the host thought the button didn't work and pressed it again
  and again (five times in one game). Now 🏁 結束牌桌 turns the host's own table card into the question (🏁 確定結束牌桌 /
  取消), and 🏁 結束本局 on the board does the same on the board; the typed `/close` and `/end` still ask in a message.
- **Werewolf: the witch can't get stuck on a step she can't use (Q33, the owner's friends in person, 2026-10-11).** In a
  two-part night, a witch who had saved someone tapped seats on the poison's step for a minute and a half — each a
  silent refusal she never opened 👁 for. Now a step whose potion she can't use tonight (the antidote spent or not
  usable, the poison on a night she saves or once it's gone) is a guess like everyone else's: any seat or 🙅 is
  accepted and uses nothing, and her 👁 says so. Steps 2 and 3 also say to everyone "按了沒反應？按「👁 看身分」看為什麼。".
- **A game ended early shows its cards (15 §5, `feat/live-check-2`).** The record of a game the host ended (or an idle
  or closed table ended) was the public view — so in the two-account live check nobody could see why a witch's
  self-save "failed". Nobody plays such a game on, so its record (📜 on the post-game card) now shows every role and,
  for Werewolf, every finished night's actions, like a finished game's; it still has no result and counts in no
  statistics. Generic: the engine's optional `reveal`, given by both games. Quest cards stay unattributed (D10).
- **The dev banner names its commit** (15 §5): on the host, where the image's `BOT_REVISION` is unset, the boot asks git
  — `starting boardless 0.1.0+7b86295-dirty` — and `/health` says the same, so a dev log says which build ran.
- **The game record is a button, not `/history` (Q28, `feat/live-check-2`).** A finished game's review now carries
  **📜 本局紀錄**: it turns the review into the record in place, ⬅️ 回到復盤 turns it back — during the outro beside
  ▶️ 繼續, and after it for as long as the table stays on that game (a new game or closing the table takes the button
  away; after a restart the review is rebuilt from the log on the press). The review's last line says so instead of
  "輸入 /history". `/history` leaves the command menu, `/help`, `/rules` and the "did you mean" hints — it still
  answers, unlisted, until P7 removes it: nobody typed it in the two-account live check, and the sections' 📜 was
  pressed 45 times.

- **No grey buttons (Q20, `fix/p5-review`).** Telegram Web shows a message with a grey (`disabled`) button as "This
  message is currently not supported" (P5's live check), which made Werewolf's night, the 上警 choice, every vote and
  the badge, and Avalon's team, unusable there until a pick. A ✅ that can't do anything yet is now a plain button
  (green once there is a pick) whose press says why — "先點一位玩家（或 🙅），再按 ✅ 確定", or the team's count.
  `UiButton` has no `disabled` kind any more. Checked live on Telegram Web (2026-10-06).
- **The host's 🔔 and ⏭️ at night (Q21).** Whom Werewolf awaits at night is a secret, so the host's controls no longer
  follow it: 🔔 and ⏭️ stay on the host's board all night; 🔔 answers "🔔 已提醒還沒確定的玩家" (no number, in the log
  neither); ⏭️ waits for the shortest night plus 30 s — or 20 s after a 🔔 — and says when it can; a ⏭️ with nobody
  left to skip answers like one that skipped; and dawn tells everyone "⏭️ 房主略過了夜晚", naming nobody. The question
  now says what it does: a pick made stands, the wolves' picks that are in decide, the witch still gets her turn.
- **In person, a refusal that would tell a role reads the same for everyone:** "這一下沒有作用：按 👁 看為什麼" — the
  witch's "wait for the wolves", the guard's "not twice", the seer's "not yourself", a death step's "no ability",
  Avalon's "good plays Success" — and the reason is in that player's next 👁, once. Online the specific words stay.
- **Werewolf: a confirmed night pick is off the prompt.** After ✅ the prompt says "✅ 已確定（選了誰：按 👁 看）" without
  the seat or its ✓ (a glimpsed "已確定：3 號" and 3 dead at dawn told a neighbour who the wolf was); every role's 👁
  has the pick — a villager's now says whom they suspected.
- **Werewolf: anyone may aim at a death step;** 💥 then shows on every dying player's screen, and only an ability's 💥
  is accepted. The log no longer names a hunter who aimed and passed (`seat:5 -> Aimed` was the hunter's alone).
- **Avalon: typed votes are read in person only (Q23).** Online "ok", "好" or "no" is table talk, relayed — no longer
  an approval that could close the vote — and the vote prompt says to vote with the buttons.
- **Werewolf: no sheriff election after a decided night.** When the held night's deaths end the game (a small 自訂
  table), dawn is told at once instead of after an election nobody needed.
- **Werewolf's rules version is 4 (P5):** the sheriff, self-destruct and the advanced roles; a shot's events are
  `Aimed` and `Shot` (the wolf king shoots too). A Werewolf game in progress at the deploy ends with a notice. The two
  P4 golden transcripts turn the sheriff and self-destruct off and play as before.
- **Werewolf: every night pick is confirmed** (the owner's live check, 2026-10-05: a wolf didn't know how to choose,
  ties made empty nights, a witch's tap by mistake was final). A tap picks and can still change; **✅ 確定** makes it
  final — the same for every role, so every prompt still looks alike; a tap after it gets a popup. **The pack decides
  once every wolf has confirmed**, and the last wolf to confirm can't leave a tie: a popup names the tied picks to join
  (under the 不刀 house rule, a wolf confirms only what a packmate confirmed). Each wolf's 👁 shows the pack's picks
  with ✓; the witch's says what her pick will do. At a deadline an unconfirmed pick stands. Fake wolves follow the
  latest pick, so a person playing a wolf leads them. Werewolf's rules version is 2: a game in progress at the deploy
  ends with a notice.
- **Werewolf: dawn, a hunter's shot and the idiot's card are no longer a message each** (the live check: "these
  messages are spamming"). One day section per chat, edited in place and silent — the night's deaths, the shots, the
  vote seat by seat with its PK — replaces the vote section; only the end is announced.
- **Werewolf: the exile vote is confirmed too** (the owner's second live check, 2026-10-05). A candidate or 🙅 can
  change until **✅ 確定**; the board's ✅ is a confirmed ballot, and the last confirmation reveals the vote. At a
  deadline or ⏭️ a pick not confirmed counts, and the day section says so.
- **Werewolf: the witch is asked twice, like the narrator does** (the second live check): the antidote first — save
  tonight's target, or 🙅 — then, if she said no, the poison, on anyone but herself, the target included. She may
  poison on a night she still holds the antidote; a save is the night's one potion. Her 👁 says which question she is
  on. Werewolf's rules version is 3: a game in progress at the deploy ends with a notice.
- **Werewolf's night prompt says what 👁 keeps up to date** (the owner, after the second live check): "👁 看身分會隨時
  更新：狼人看隊友選了誰，女巫看今晚誰被刀（還有解藥時），預言家看查驗結果" — one line for everyone, naming every role.
- **Werewolf in person says the night waits for every ✅** (the owner asked whether a villager has to confirm — yes,
  or only ⏭️ ends the night): "每個人都要按「✅ 確定」，平民也是：大家都確定了，天才會亮。"
- **Werewolf reads no typed moves** (the second live check: the buttons do it all): a seat number, 棄票 or 說完了 is
  no longer a vote or the end of a speech — in person the bot points at the buttons, online it is table talk.
- **An answered question is deleted** (the second live check): after ⏭️ — and ending a game, closing the table,
  leaving — the bot no longer leaves "好的。" in the chat; a cancel says so in a popup.
- **A settings submenu fits its labels:** two buttons a row only while every label fits half a row, else one each, so
  Werewolf's house rules ("解藥用完後看刀口：看不到") are no longer cut short on a phone.
- **The bot names Werewolf as playable:** the welcome and the bot's description ("支援：阿瓦隆、狼人殺、誰是臥底（陸續推出）"),
  and two lines that only fitted Avalon now fit every game — `/history` is "本局紀錄（投票與結果）" in the menu and
  `/help`, and the `/table` hint says it brings back "看板、結果和按鈕".
- **No secret is shown in a message any more** (the friends' game: a tapped spoiler stays open on a phone, and a
  borrowed phone showed a role). The role card reads the same for everyone; **👁 看身分** shows the role, what it
  knows and what to keep in mind in a popup that closes on OK. The Lady's result and, at the assassination, the evil
  team are in the same popup.
- **The end comes one message at a time:** the result alone with **▶️ 看復盤**; the review, with its own
  **▶️ 繼續**, on that press or after 20 seconds; then the post-game card, the same way. The vote track is no longer sent at the end — the review says to send
  `/history`.
- **`/name`:** a name is letters, digits, spaces and `- _ . ·` (no `/`, `*` or emoji); `/name` alone offers
  **✏️ 改名字**, after which the next message is the name; `/name志明` without a space works. A mistyped command gets
  "你是要 /history 嗎？".
- **Avalon: the leader may take a team back once** (a house rule, ⚙️ ↩️ 隊長可撤回一次, on by default): until the last
  vote is in, ↩️ 撤回重選 sends the team back to the leader; the votes cast on it don't count and are never shown,
  and the next vote says what happened.
- **The team's ✅ is greyed out** until the leader has picked the right number.
- **📜 本局紀錄 on the vote section** turns it into the game's record and back (⬅️), in place: no new message.

- **Public tables.** A table is private by default (joined with its code); the host's **📣 公開** on the lobby card
  makes it public (**🙈 改私人** back). **`/join` without a code** lists the public tables you could join now — a button
  each, a tap joins — and says that a private table still needs its code. Schema **v3** adds `tables.public` (an
  additive migration that runs at the next boot; an image from before it then refuses the database, so don't roll
  back across it).
- **`/rules` without a game** offers a button per game, like `/new`, instead of a list of commands to type.

- **`/start` and `/help` list the table commands** instead of "coming soon", and the command menu adds `/new`,
  `/join`, `/table`, `/leave`, `/name` and `/rules`. The owner's chat menu also lists `/dev` where the dev tools run,
  and is set on the owner's first message, so a fresh test bot no longer needs a restart for it.
- Plain text the bot can't read points to `/help` or to joining by a code; a bare code joins that table.
- **Every message now goes out through the outbox** (P0 answered directly from the handlers), and a button press is
  answered at once from the synchronous result.
- **Logs keep game secrets out:** a game button's choice (`v:4821:37:*`) and text typed at a playing table are
  masked, and a dispatch logs event types, never payloads. A refusal whose reason is a secret (Avalon's "good can
  only play Success") isn't logged at all — a line without its seat still followed the presser's own tap line.
- **The welcome** names Avalon as the game to play and the other two as coming; `/help` and the command menu add
  `/role` and `/history`.
- **`/lang`** switches the language the bot speaks to you — 繁體中文, English, or back to your Telegram app's
  (`/lang en`, `/lang 中文`, `/lang auto`, or the buttons of a bare `/lang`); your table is redrawn in it. In the menu
  and `/help`.
- **Avalon's results are sections, edited in place** (P2's live checks: a message per result felt like spam). Each
  chat has a **vote section** (the last vote, seat by seat) and a **quest section** (the last quest's Fail count, its
  team and the track), one message each, updated as the game moves; **finished prompts are deleted** when their
  phase ends, and a member's quest prompt says "🃏 你已出牌…（1/2）" without buttons until the quest resolves. The chat
  no longer grows by a message per result, and `/table` brings the board and the sections back to the bottom.
  Results don't buzz any more; the next prompt does. Since a reply to anything typed mid-game (a vote, `/history`)
  lands between the sections and the prompt, it ends with "💡 輸入 /table…" — `/table` lines them up again — and the
  game's first line and `/help` say so too. The quest section sits above the vote section: the vote changes every
  proposal, so it stays nearest the prompt.
- **Avalon's 自訂 role toggles are a menu of their own** ("🎭 選擇角色 ›" on ⚙️), apart from the table's other settings,
  and left out of the settings line (the roles line says what they come to).
- **The role card lists every role in the game** ("本局角色：…": whether Mordred or Oberon is playing), and `/role`'s
  copy ends with the `/table` hint.
- **Blank lines in Avalon's screens** (the board, prompts, results, the review), the vote prompt's leader and team on
  lines of their own, and a vote track (`/history`) with the quest result on each round's heading and each
  proposal's votes on a line of their own.
- **Typed text a game can't use is explained** (`沒有 9 號：這桌是 1–5 號`) instead of falling through to the generic
  pointer.
- **A new game opens with the role card alone** (P3's live checks: five messages at once, and the role card was the
  one people missed). Each chat gets its role card with **▶️ 看好了，繼續**; the board, the sections and the prompts
  come when the player presses it, or 20 seconds after the start, drawn from the game as it is then. 🔔, `/table`,
  `/lang` and a restart bring them too; the first stage's deadline counts from the end of those 20 seconds. Avalon's
  opening line "🎲 首任隊長：…" is gone: the board shows the leader (👑) and the Lady's holder.
- **Avalon's board lists every quest.** Under the seats, each quest so far: "❌ 第 1 輪任務：失敗（1 張失敗）", who led
  it (👑 隊長) and who went (⚔️ 隊員), with a card the deadline played and the Lady's use after it. The quest section,
  which showed only the last quest, is gone: a game keeps the board and the last vote in the chat (P3's live checks).
- **The vote section says it is the last vote.** Titled 📊 上次投票結果, without the 🗳️ of the vote prompt it looked
  like, and once the quest is over it ends with how it went: "→ 1、2、3 號出任務：✅ 成功（0 張失敗）".

### Removed

- **`/history` (P7, Q28).** Unlisted since the two-account live check — 📜 本局紀錄 on the last section, the review and
  the post-game card shows the record in place — it is removed now; typed, it gets the unknown-command answer.

### Fixed

- **A failed delivery no longer names its prompt in the log (P7, the log-masking audit).** `[outbox] <chat> show
  prompt:assassin failed` would have named the Assassin's chat (and online a night prompt the roles that act): a
  prompt's key is left out of a failure line now. The audit read every log line against the rule that the owner reads
  the logs and plays; nothing else needed changing (`19_p7-hardening.md` P7.6).
- **A quest card left by an Avalon game ended mid-quest (P7, R26).** A 🏁, an idle game or a closing table during a
  quest left the cards already played in the database's log (no screen showed them; the owner could read them there).
  The engine's new `scrubEnded` erases them in the commit that ends the game, and the boot cleans the games ended before
  (`[game] erased what N game(s) ended early still held`).
- **A custom theme typed at an online table is logged as a typed setting (`fix/p6-live-checks`).** The friends'
  games on `@BoardlessBot` (2026-10-18) logged the host's 聖經 as `(text at an online table)`: masked all the same, but
  named as table talk. The log now says `(a typed setting)` whatever the mode.
- **Werewolf: 上帝視角 no longer shows every role during a dying player's own last words (`feat/live-check-2`).** At a
  table where the dead see all (the online default), a dead player's 👁 showed every role from the moment of death — so
  during their badge, their last words, a hunter's or wolf king's aim and a white wolf king's take. The sight now
  begins once the seat's own steps are over. The secrecy property shared the mistake (it treated every dead viewer as
  knowing everything) and now catches it. Found in the two-account live check (2026-10-06).
- **Werewolf: the witch's 👁 names the seat she saved** — it said "今晚救了 null 號" after any save, once the antidote was
  spent and the target no longer shown.
- **Avalon's record lists take-backs in order.** With two ↩️ in one round, every take-back came before the round's
  proposals ("1-1 ↩️ / 1-2 ↩️ / 1-1 否決"); they now come by proposal number, each before the team that took its number —
  in 📜, `/history` and the review's record alike. Found in the two-account live check.
- **Werewolf: a 同守同救 death is explained.** The review's night line ends "同守同救：5 號出局" when the guard's protection
  and the witch's antidote on one seat killed it, and the guard's and the witch's 👁 say "同守同救會死" while the house
  rule can bite — a witch's self-save "didn't work" in the live check because the guard had protected her too.
- **One game can no longer stop the boot (`fix/p5-review`).** Recovery rebuilt each game inside a `try` but redrew its
  chats outside it, so one game whose state couldn't be drawn — a rollback across a new event type — stopped the
  process, and Docker restarted it into the same failure. Each game is now recovered on its own and ended as
  `replay_failed` on any error; every game's `evolve` refuses an event type it doesn't know (the test kit checks it).
- **Werewolf's ✅ refusals read alike for every role.** With ✅ on every open prompt, a wolf whose pack a deadline
  decided got "狼人今晚已經決定了" and the witch before the wolves "狼人還沒決定" where anyone else got "already
  confirmed" or "pick first"; now everyone gets those.
- **A typed English vote is read.** At an Avalon vote, "Approve" or "Reject" (the English buttons' own words) now
  vote, as do approve/reject/ok/accept/nope in any case — before, only 贊成/反對/y/n were read, and "Approve" got the
  "use the buttons" answer (P2's live checks). The English prompt says what can be typed.
- **Updates from other bots are ignored.** In P1's live run another bot reached the test bot and the bot answered it
  (a 403, "the bot can't send messages to the bot") after recording it as a user; now the update is dropped before
  that, with one log line.
- **A press sent while the bot was down no longer logs a handler error.** After a restart its action is applied, but
  Telegram no longer takes its answer (400 "query is too old"): that is now one quiet log line instead of a stack
  trace counted in `/health`'s `handlerErrors` (P2's live run).
- **The "pinned a message" notice is deleted.** Each time the bot pins a lobby card or a board, Telegram adds a
  notice to the chat and sends it to the bot as an update from the bot itself — the "update from bot 8960367049" that
  P1 and P2 took for another bot (P3's live checks: every one came a second after a pin; P1's 403 was the bot
  answering its own notice). The bot now deletes the notice, without a log line; the pin stays, and a chat no longer
  grows a line per game.
- **A typed move is answered before what it opens.** A typed last vote's "✅ 已投票" used to arrive below the quest
  prompt the vote opened; it now comes first.
- **🔀's 🎲 隨機 and ↩️ 重來 work.** Both had been on the seat menu since P1 but answered "這個按鈕已過期": 🎲 now shuffles
  the seats, ↩️ starts the tapped order over (P3's live checks).

[Unreleased]: https://github.com/waweiwoowu/boardless-bot/compare/v0.3.3...HEAD
[0.3.3]: https://github.com/waweiwoowu/boardless-bot/releases/tag/v0.3.3
[0.3.2]: https://github.com/waweiwoowu/boardless-bot/releases/tag/v0.3.2
[0.3.1]: https://github.com/waweiwoowu/boardless-bot/releases/tag/v0.3.1
[0.3.0]: https://github.com/waweiwoowu/boardless-bot/releases/tag/v0.3.0
[0.2.0]: https://github.com/waweiwoowu/boardless-bot/releases/tag/v0.2.0
[0.1.0]: https://github.com/waweiwoowu/boardless-bot/releases/tag/v0.1.0
