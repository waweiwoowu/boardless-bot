# Deployment

Production runs as two Docker containers on the owner's PC, one compose project: the bot, on the **production** bot
`@BoardlessBot`, with its database in the named volume `boardless-data`; and beside it, from 0.2.0's N7, the AI
service that plays its AI seats (`boardless-ai`: no token, no database, [AI players](#ai-players-020)). Both images
come from one commit and deploy together. There is no registry: images are built locally and kept by tag.

## Once: the production token and `.env.production`

1. **Revoke the first token** (done by the owner, 2026-10-02). The first `@BoardlessBot` token was pasted into a chat:
   in [@BotFather](https://t.me/BotFather), `/revoke` → `@BoardlessBot`, and use only the new token.
2. **Bot Settings → Allow Groups → Turn off** (the bot plays in private chats only; confirmed off on both bots).
3. `Copy-Item .env.production.example .env.production`, then fill in `TELEGRAM_BOT_TOKEN` (the new token) and
   `OWNER_TELEGRAM_ID`. It is git-ignored; the token goes nowhere else. Check it with `pnpm env:check`. The template
   makes the bot [invite-only](#invite-only).
4. **The AI service's `.env.ai.production`** (0.2.0): `Copy-Item .env.ai.production.example .env.ai.production`, then
   name its LLM there: `AI_LLM_PROVIDER=openai`, the server's address and its model (for N8's players: `spy.steady`,
   `werewolf.steady` and `avalon.steady` in prod). Without one the service offers no profile in prod, and without the
   file the launcher says so.

The bot sets its own name, descriptions and command menus at boot.

## Deploy

Deploy **between game sessions**. A restart doesn't lose a game: at boot the bot rebuilds every open game from its
event log, re-arms its timers and marks every card "🔄 已恢復" (the log says `recovery: 1 game(s) resumed`). But a
deploy that changes a game's rules (its `rules_version`) ends that game in flight, with a "⚙️ 系統更新，本局提前結束"
notice, rather than guess.

```powershell
scripts\deploy\docker-up.bat            # build this working tree as boardless-bot and boardless-ai:<version>-<sha>, then deploy them
scripts\deploy\docker-up.bat <tag>      # deploy images that already exist (a rehearsed build, a release tag), no build
scripts\deploy\docker-up.bat previous   # roll back to the images prod ran before
```

What it does:

1. Checks `.env.production` exists, and says so when `.env.ai.production` doesn't (the AI service then has no LLM).
2. Without a tag: works out `<version>-<sha>` (`node scripts\deploy\image-tag.mjs`; `-dirty` when the working tree has
   uncommitted changes — deploy a committed build when you can) and builds both images under it,
   `boardless-bot:<version>-<sha>` and `boardless-ai:<version>-<sha>` (the second reuses the first's layers).
3. **Stops when `.env.production` or `.env.ai.production` lacks a setting** that this build's templates have, and names
   it (below).
4. For each image, keeps the one prod ran until now as `:previous` and points `:latest` at the new one. A tag from
   before the AI service (`0.2.0-alpha.1` and older) has no `boardless-ai` image: the AI service keeps the one it runs,
   and with none at all only the bot starts. Then `docker compose up` (project `boardless`).
5. **Waits until both containers are healthy** — the bot is long polling, the AI service answers — for up to 3
   minutes, then prints both `/health`. If one never gets there, it prints the logs and the rollback command.
6. Asks nodejs.org whether Node has a newer release than the image now running, and warns when it is a security release
   (`scripts/check/node-check.mjs`). It only reminds: without an answer it says so, and the deploy stands.

`:latest` is always the image prod runs, so a plain `docker compose up -d` never changes the version.

**When a setting is missing,** prod runs on as it was. Type `/env-update` in Claude Code, in this repo: it shows what it
would add, and writes it after your yes. Then deploy again. The launcher compares each file, by key name, with the
template of the commit its image was built from, whatever is checked out. A setting you don't want counts as there once
it is in the file with a `#` in front (`pnpm env:check` still names it). A rollback (`docker-up.bat previous`) goes on
and only names what is missing. A tag with no `boardless-ai` image asks about `.env.production` only. The comparing is a
script in the owner's `dev-kit` repo, beside this one; without it, both launchers say that nothing was checked and go
on.

## Rehearse on staging first

**Staging** is the prod image on the **test** bot (`@BoardlessTestBot`): the build prod is about to run, against its
own database, before anyone at a game night sees it. Rehearse every release there, and any deploy that changes a game
or a migration. Every change is tried there too: there is no dev server ([development.md](development.md#first-run)).

Once: `Copy-Item .env.staging.example .env.staging` and fill in the **test** bot's token and
`OWNER_TELEGRAM_ID`; `pnpm env:check` compares it with its template. The AI service's `.env.ai.staging`
(`.env.ai.staging.example`) is optional for the baselines, which need no LLM, and needed for N8's LLM players, 誰是臥底's
`spy.steady`, 狼人殺's `werewolf.steady` and 阿瓦隆's `avalon.steady`, which staging offers only with the local LLMs.

```powershell
scripts\deploy\staging-up.bat           # build this working tree as boardless-bot and boardless-ai:candidate (and :<version>-<sha>), run them
scripts\deploy\staging-up.bat <tag>     # run images that already exist, no build
docker compose -f docker-compose.staging.yml logs -f
docker compose -f docker-compose.staging.yml stop       # stop both, their logs kept; `down` deletes those, `down -v` the staging database too
```

A Claude Code session on this PC may run these too, to try a pull request or what is merged, but `down -v` only when
[a migration stands in the way](development.md#the-database). It looks first whether somebody plays there: `tables` in
`http://127.0.0.1:18091/health`.

What it does:

1. Checks `.env.staging` exists, and says so when it has no token, or when there is no `.env.ai.staging`.
2. Without a tag: builds both images as `:candidate` and names them `<version>-<sha>` too (`-dirty` is warned about).
   With a tag from before the AI service, the AI service runs `boardless-ai:candidate`, or with none only the bot
   starts.
3. Names the settings that `.env.staging` or `.env.ai.staging` lacks, as a [deploy](#deploy) does, and goes on.
4. Keeps the log of each container it is about to replace, since a new container starts a new one: a file in
   `logs\staging\` (git-ignored) named by when that container was created, in UTC as its lines are
   (`2026-12-26T08-59-48Z_boardless-bot.log`). Nothing deletes old ones.
5. Starts them as their own compose project, `boardless-staging` — `APP_ENV=staging`, the volume
   `boardless-data-staging`, the bot's `/health` on `127.0.0.1:18091` and the AI service's on `127.0.0.1:18093` — and
   waits until both are healthy, then prints the boot logs and both `/health`. It never touches prod's containers,
   `:latest` or `boardless-data`, and its own never restart by themselves, so that a crash is seen.
6. Says when Node has a newer release than these images run, as a [deploy](#deploy) does.

**The rehearsal:** on the test bot, `/new`, a short game played to the end (alone with fake players, `/dev fake 5` or 🧪 on
the lobby card, or with a friend), `/stats`; the boot line reads `starting boardless <version>+<sha> (env=staging, …)` with no
`-dirty`, and the AI service's `starting boardless-ai <version>+<sha> (env=staging, …)`. From 0.2.0, an **online**
table with AI seats too: the host's 🤖 +1 offers the three games' baselines (and N8's `spy.steady`,
`werewolf.steady` and `avalon.steady` when `.env.ai.staging` names the LLMs), and a game with them plays to the end ([AI players](#ai-players-020)). If it passes, **deploy those exact images** — `scripts\deploy\docker-up.bat
<version>-<sha>` — not a new build. Staging's database survives a stop, and `down` too, so the next build migrates it as
prod's will be migrated: a migration is rehearsed too.

## Deploy a tagged build by name

Images are named `boardless-bot:<version>-<sha>` when they are built (`0.1.0-c0db0cb`). A release or pre-release tag
(`v0.1.0-alpha.4`) is a git tag, not an image: **give the image built from the tagged commit the tag's name too**, so
it can be redeployed, or rolled back to, by name. `docker tag` only adds a name to an image that exists; nothing that
runs changes. An image built before 2026-12-30 is named after its commit's id in the private repository
([what the numbers mean](../AGENTS.md#numbers-in-comments)).

```powershell
docker images boardless-bot --format "{{.Tag}}  {{.CreatedSince}}"      # what is on this PC
docker tag boardless-bot:0.1.0-c0db0cb boardless-bot:0.1.0-alpha.4       # name the build of the tagged commit
scripts\deploy\docker-up.bat 0.1.0-alpha.4                                      # deploy it by name (no build)
```

From `v0.2.0-alpha.2` a build is two images: name both, `docker tag boardless-ai:<version>-<sha>
boardless-ai:<the tag's name>` too.

The release procedure does this after the rehearsal on the test bot ([releasing.md](releasing.md#the-procedure-release-vxyz)). The builds
of the alphas so far — **named on this PC since 2026-10-06** (`boardless-bot:0.1.0-alpha.1` … `-alpha.4`): alpha.1
`0.1.0-d08020e`, alpha.2 `0.1.0-9d7c717`, alpha.3 `0.1.0-2f78849`, alpha.4 `0.1.0-c0db0cb`. **alpha.5** (the role
pictures) is `0.1.0-8f74ea6` and **alpha.6** (誰是臥底; the tag is on `5c49cb9`, docs only after the build) is
`0.1.0-d73d7ce` — if `docker images` doesn't list them by name yet: `docker tag boardless-bot:0.1.0-8f74ea6
boardless-bot:0.1.0-alpha.5`, the same for alpha.6. **`v0.1.0`**, the first release, is the image built from its release
PR's merge commit and rehearsed on staging, named `boardless-bot:0.1.0` before its deploy. **`v0.2.0-alpha.1`** (the
0.2.0 restructure, 2026-11-04) is `0.2.0-150b22f`, named `boardless-bot:0.2.0-alpha.1` before its deploy.
**`v0.2.0-alpha.2`** (AI seats, 2026-12-07), the first of two images, is `0.2.0-835a11e`, named
`boardless-bot:0.2.0-alpha.2` and `boardless-ai:0.2.0-alpha.2` before its deploy. **`v0.2.0-alpha.3`** (誰是臥底's
first LLM player in prod, 2026-12-23) is `0.2.0-d5187cb`, named `boardless-bot:0.2.0-alpha.3` and
`boardless-ai:0.2.0-alpha.3` before its deploy. **`v0.2.0-alpha.4`** (狼人殺's first LLM player in prod, 2026-12-24) is
`0.2.0-e7d3719`, named `boardless-bot:0.2.0-alpha.4` and `boardless-ai:0.2.0-alpha.4` before its deploy.
**`v0.2.0-alpha.5`** (阿瓦隆's first LLM player in prod, 2026-12-24) is `0.2.0-72ab473`, named
`boardless-bot:0.2.0-alpha.5` and `boardless-ai:0.2.0-alpha.5` before its deploy. **`v0.2.0`** (AI players in
all three games, 2026-12-25) is `0.2.0-8064263`, named `boardless-bot:0.2.0` and `boardless-ai:0.2.0` before its deploy.
**`v0.3.0-alpha.2`** (誰是臥底 on one card, 2026-12-25) is `0.3.0-8840175`, and **`v0.3.0-alpha.3`** (all three games on it,
2026-12-26; the tag is on `3765ac9`, a merge that adds the git guard and docs only) is `0.3.0-9073997`, both images of each
named by its tag. **`v0.3.0`** (an easier chat, 2026-12-26) is `0.3.0-31a7f03`, named `boardless-bot:0.3.0` and
`boardless-ai:0.3.0` before its deploy. **`v0.3.1`** (fixes for the AI players, 2026-12-27) is `0.3.1-123d47c`, named
`boardless-bot:0.3.1` and `boardless-ai:0.3.1` before its deploy. **`v0.3.2`** (two small fixes and Node 24.24.0, 2026-12-28) is
`0.3.2-7b66573`, named `boardless-bot:0.3.2` and `boardless-ai:0.3.2` before its deploy. **`v0.3.3`** (one tap lets a friend
in, 2026-12-30) is `0.3.3-871572c`, named `boardless-bot:0.3.3` and `boardless-ai:0.3.3`.
Releases are tagged with `git tag -a` (alpha.1–6 are lightweight tags; re-creating them would rewrite pushed tags).

## Check it

```powershell
curl.exe -s http://127.0.0.1:18090/health      # this PC only; "status":"ok" and the version/revision you deployed
curl.exe -s http://127.0.0.1:18092/health      # the AI service's: the same version/revision, its LLMs
docker compose logs -f                         # the boot banners, then one line per message (and per AI answer)
docker compose ps                              # "healthy" once long polling runs, and once the AI service answers
```

The boot banner's first line names the build (`starting boardless 0.1.0+3f1c2ab (env=prod, …)`); the database line
says which migrations ran. `/health` is 503 while the bot can't poll Telegram (see
[configuration.md](configuration.md#health)).

## The external heartbeat

A bot that is down can't tell anyone — nor can a PC that slept, lost power or lost its network. With `HEARTBEAT_URL`
set (P7), the bot pings that URL every minute **while it is healthy** (`/health`'s 200: long polling, a poll within
90 s), and a monitor outside this PC alerts the owner when the pings stop. A deaf bot stops pinging too.

Why it matters: Docker's restart policy and `/health` only help while the PC is up, and nobody looks at them. Without a
heartbeat the first sign of a dead bot is a friend at a game night saying "the bot doesn't answer" — on a trip, far from
the PC. A "dead man's switch" outside the PC turns the silence into an email or a Telegram message from someone else's bot.

Once, with [healthchecks.io](https://healthchecks.io) (free for a few checks; any monitor that takes a GET works):

0. **Sign up** at healthchecks.io (email, or "Sign in with Google/GitHub"); it makes a first project, and the address
   you signed up with is already an email integration.
1. **Add Check**: period **1 minute**, grace **5 minutes** (a deploy's restart takes well under that); name it
   `@BoardlessBot`. Under Integrations, add where the alert goes — email, or healthchecks.io's own Telegram bot.
2. Copy the check's ping URL (`https://hc-ping.com/<uuid>`) into `.env.production` as `HEARTBEAT_URL`. It is a secret
   of sorts — anyone with it can ping — so it goes nowhere else: the banner, the log and `/health` name the host only.
3. `scripts\deploy\docker-up.bat`. The banner says `heartbeat: hc-ping.com every 60 s while healthy`; within a minute the
   check turns green, and `/health`'s `heartbeat.lastOk` has a time.

To see it alert: `docker compose stop`, wait past the grace, check the alert came, `docker compose start`. A failing
ping is logged once (`[heartbeat] ping to hc-ping.com failed: …`), and its recovery once. Staging and dev leave it
unset.

## Stop, restart, roll back

```powershell
docker compose down              # stop and remove both containers; the boardless-data volume (the database) stays
docker compose up -d             # start :latest again
docker compose restart boardless-ai     # the AI service alone: its seats fall back meanwhile, then play on
scripts\deploy\docker-up.bat previous   # the images before the last deploy
scripts\deploy\docker-up.bat 0.1.0-alpha.3   # a named build (above)
```

**`previous` is whatever ran before the last deploy** — not necessarily the last release: after a deploy from a
branch it is that branch's build. To go back to a known release, deploy it by name. Rolling back to a build from before
the AI service keeps the AI service's current image running beside it, which that bot doesn't ask (it has no AI side
before N6b); `docker compose stop boardless-ai` if you like. The AI service keeps nothing on disk, so its own rollback
loses only the memory of the games in flight, which the bot's next request makes up for.

**A named build from before 2026-10-28 runs a vulnerable Node** (24.21.0 or 24.22.0: alpha.1–alpha.6 and their
`0.1.0-<sha>` tags) — CVE-2026-111497 in the Brotli decoder, and trust in eMudhra's compromised intermediates.
Don't deploy one by name: rebuild its commit first (a worktree at the tag, `docker compose build --pull` with its
`BOT_VERSION` and `BOT_REVISION`). Its Dockerfile names the floating `node:24-trixie-slim`, so the rebuild gets the newest
24.x. Since `fix/node-runtime-pin` the Dockerfile names the Node to the patch, and `/health`'s `node` says which one an
image runs.

**Roll back only with no game in flight.** A rules-version change already ends a game in flight. But a build that
added an event type *without* one (Avalon's ↩️ take-back, Werewolf's ⚡) is fine going forward, while an older build
doesn't know that event: a game whose log holds one fails its recovery, and is ended ("⚙️ 系統更新，本局提前結束",
`replay_failed`) — each game on its own since the review's fixes (F3), so the boot goes on, but the game is lost. The
review's fixes added three such events (`SeatLeft` in both games, Werewolf's `SeatRemoved`), so rolling back from them
to alpha.4 or earlier ends a game where someone left. Before a rollback, `/admin` shows what is open and
`/admin end <code>` ends it.

The container restarts by itself (`restart: unless-stopped`), also after a fatal error such as a network outage at
boot. **Never** delete the `boardless-data` volume to "fix" a schema problem: the bot refuses a database it can't
safely migrate and says why; restore a backup instead (below).

**A rollback can't cross a migration.** A build that adds one (schema v3: public tables; v4: art styles; v5, P6: 誰是臥底's
word pairs; v6, P6b: a custom theme's pairs; v7, 0.2.0's N6b: AI seats) migrates the volume on its
first boot; the image before it then refuses the newer database ("written by a newer build") and won't start. So
after such a deploy, `docker-up.bat previous` is not a way back: fix forward, or restore the backup taken before the
deploy. The boot line and `/health`'s `db.schemaVersion` say which schema the volume is at.

## 誰是臥底's word generator (P6b)

The bot asks the owner's two **local** LLM servers for word pairs (a primary and a fallback — never a hosted API: it
refuses an address off the LAN). Before the first deploy of a 6b build:

1. **Add the `WORDGEN_*` keys** to `.env.production` from `.env.production.example` (`pnpm env:check` names what is
   missing), and fill in both servers: the address, such as `http://192.168.1.10:8000/v1`, and the model. Without them
   the bot runs as before, on the static word list — nothing breaks.
2. **The container reaches the LAN** through Docker Desktop's NAT: no compose change. Checked on 2026-10-17 from a
   container of the image: both servers' `/v1/models` answered.
3. **Schema v6** (P6b's migration): the deploy moves the volume v5 → v6, so the image before can't start on it
   afterwards (above).

After the deploy, `docker compose logs` shows the banner's `words    : LLM <model> @ …; pool 10 per category
and difficulty`, then — within a few minutes, in the background — `[words] pool: produce/easy +7 (…)` lines as the
thinnest cells fill (a first fill is some forty calls, a few seconds each), and `/admin` the words and what the pool is
doing. `WARNING: [words]` lines name a server that doesn't answer or a model it doesn't serve. The log never shows a
word the LLM wrote, nor a table's custom theme.

## AI players (0.2.0)

The bot's side of AI players came with N6b; the AI service that plays them is N7's `apps/ai`
([its guide](../apps/ai/AGENTS.md)), an image and a compose service of its own, `boardless-ai`, deployed with the bot
by the same launchers. Before the first deploy of a 0.2.0 build (`v0.2.0-alpha.2` on, from prod's `v0.2.0-alpha.1`):

1. **Add the `AI_*` keys** to `.env.production` from `.env.production.example` (`pnpm env:check` names the four
   missing). **`AI_SERVICE_URL` is not one:** compose pins it to `http://boardless-ai:8091`, the service on its
   network, in staging and prod (a value in the env file is ignored, and `env:check` only reports it).
2. **`.env.ai.production`** ([above](#once-the-production-token-and-envproduction)): prod's AI profiles are
   N8's, `spy.steady` (since `v0.2.0-alpha.3`), `werewolf.steady` (since `v0.2.0-alpha.4`) and `avalon.steady` (since
   `v0.2.0-alpha.5`), which need an LLM; the baselines are dev and staging's.
   Without the file, or with no server named in it, prod offers no profile. A deploy recreates `boardless-ai`, so it
   reads the file as it is then.
3. **Schema v7** (N6b's migration, the AI seats): the deploy moves the volume v6 → v7, so the image before can't start
   on it afterwards (above). `/admin backup` first.

The bot asks the service for its profiles at boot, and logs `[ai] profiles: N offered here (…)` when the list changes
(none offered is no change: no line). Only the profiles that list `prod` are offered in prod (`spy.steady`,
`werewolf.steady` and `avalon.steady`, with an LLM); with none offered, nobody sees 🤖, and `/health`'s `ai` says `profiles: 0`. `/admin` shows whether the service answers, the
AI seats against `AI_MAX_SEATS` and each profile's results by role; **`/admin ai off`** stops every request at once,
its seats played by their fallback, until `/admin ai on` or the next restart. The service down or restarting never
fails the bot's `/health` (its seats fall back, and play on once it answers again). Each log sums a game's AI seats up
at its end (the bot's `[ai] … AI seats: …`, the service's `[end] …`: answers, times, tokens, failures, fallback turns);
neither says what a seat saw, picked or said, nor, while a game runs, anything that tells its role
([configuration](configuration.md#the-ai-service-020)).

**Staging's AI check** (each release from `v0.2.0-alpha.2`): an online 誰是臥底 with two people and four AI seats, an
online Werewolf with nine seats and seven AI seats, `docker compose -p boardless-staging -f docker-compose.staging.yml
restart boardless-ai` mid-game (the seats fall back, then play on), and both `/health` (18091 and 18093).

### Both LLM servers look down, but this PC reaches them

Look for a Docker network whose range covers the LAN: a container's call to a server at `192.168.1.10`, say, then never
leaves Docker. It happened on 2026-12-23. Docker had used up its usual ranges and gave another project
`192.168.0.0/20`; in staging and prod alike, AI turns went to their fallback and the word pool stopped growing, until
that network was removed. This lists every network with its range, and none may cover the servers' addresses:

```powershell
docker network ls -q | ForEach-Object { docker network inspect $_ --format "{{.Name}}  {{range .IPAM.Config}}{{.Subnet}} {{end}}" }
```

Then give new networks a range that no LAN of yours uses, with `default-address-pools` in Docker Desktop's settings
(Docker Engine). The owner's PC has one (read 2026-12-29), so there it can only come back with a project that asks for
such a range itself.

## Role pictures

The placeholder role pictures are in the image; **the role pictures are not**: compose mounts the repo's `art/` folder
(its folders in git, its pictures not) read-only at `/art`. Add or change pictures there and restart the container (no
rebuild) — the boot logs what it found (`role art: avalon 8/8 roles (8 pictures), …`, then what is kept for later and
anything left out). `docker compose exec boardless-bot node apps/bot/dist/cli/art-check.js --list` prints the same report
and every folder's pictures. The pictures aren't backed up (Q44: the artist keeps the originals): [role-art.md](role-art.md).

## Backups

Every night — at the first minute after 04:00 in `TZ`, or at boot after a night the bot was off — the bot copies its
database (SQLite's online backup: consistent while it keeps writing) to `/data/backups/boardless-<UTC time>.db`, in
the volume, and deletes those older than `BACKUP_KEEP_DAYS` (14; never the newest). `/health` shows the last one
(`lastBackup`), the owner's `/admin` too, and **`/admin backup`** takes one at once — do that before a deploy that
migrates. The backups share the database's disk, so copy them off this PC now and then:

```powershell
docker compose cp boardless-bot:/data/backups .\boardless-backups   # the whole folder, out of the volume
```

**Restoring** one: stop the bot, put the backup in place of the database (and drop the old WAL files, which belong to
the database being replaced), start again:

```powershell
docker compose stop
docker run --rm -v boardless-data:/data --entrypoint sh boardless-bot:latest -c `
  "cp /data/backups/boardless-20261004T200000Z.db /data/boardless.db && rm -f /data/boardless.db-wal /data/boardless.db-shm"
docker compose up -d
```

## Invite-only

Unless `WHITELIST_ENABLED` says `false`, only the owner and the people they have let in can use the bot. When somebody
else writes to it, the owner gets one silent message with their first name, @username and id, and two buttons:

- **✅ 開通** lets them in, and the bot tells them so.
- **✖️ 忽略** dismisses them. They aren't told.

They hear that the owner has been asked. The bot asks about each person once, ever, also after a restart.

| The owner sends | What it does |
|---|---|
| `/whitelist` | Lists who is in, and under it who is waiting, the latest first, with the same buttons: whoever has written to the bot, isn't in, and was neither dismissed nor taken out |
| `/whitelist <id>` | Lets somebody in by their id, also somebody who was dismissed or taken out |
| `/whitelist remove <id>` | Takes somebody out. The bot doesn't ask about them again, and from then on they get their own id, with a button that copies it |

A bot without `OWNER_TELEGRAM_ID` has nobody to ask, so it gives everybody their id. That's how the owner of a new bot
finds theirs.

**To close a bot that was open,** between game sessions: from the next start on, whoever isn't on the list is turned
away, in the middle of a game too.

1. Send the bot `/whitelist`, and tap ✅ for each friend among those who have used it and aren't in. This works while it is
   still open.

2. Set `WHITELIST_ENABLED=true` in `.env.production`, then start the bot with it. The file alone closes nothing: a
   container keeps the settings it was created with, also through a `docker compose restart`.

   ```powershell
   docker compose up -d --wait                                     # the same images, in a new container
   docker compose logs boardless-bot | Select-String "whitelist"   # must say: whitelist on
   ```

For staging, put `-f docker-compose.staging.yml` after `docker compose`, and change `.env.staging`.

## Maintenance mode

Before a deploy, the owner's **`/admin pause`** (or ⏸️ on `/admin`'s overview) stops new tables and new games —
joining and games in progress go on — so the deploy can wait for the last game to end; `/admin` lists what is still
open, and `/admin end <code>` closes a stuck table (its players are told). `/admin resume` ends it; so does the
restart, since the mode lives in memory.

## Statistics

Every finished game writes its players' results and numbers (`game_players`), which `/stats` and `/top` read. When
a statistic's definition changes in a new build, recompute them all from the event logs — between sessions, though
SQLite's locking keeps it safe beside the running bot:

```powershell
docker compose exec boardless-bot node apps/bot/dist/cli/stats-rebuild.js   # prod; staging: docker compose -f docker-compose.staging.yml exec …
```

It replays each finished game from its first event and rewrites only `game_players`; a game this build can't replay
(another rules version) is skipped, and named.

## Staging beside prod

Staging (`@BoardlessTestBot`, `127.0.0.1:18091`, its AI service on `127.0.0.1:18093`) and prod (`@BoardlessBot`,
`127.0.0.1:18090` and `127.0.0.1:18092`) run side by side: different tokens, ports, images and databases, and each bot
reaches its own AI service. Another bot on the owner's PC keeps `18080`/`18081` and `8080`.
