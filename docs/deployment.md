# Deployment

Production runs as one Docker container on the owner's PC, on the **production** bot `@BoardlessBot`, with its
database in the named volume `boardless-data`. There is no registry: images are built locally and kept by tag.

## Once: the production token and `.env.production`

1. **Revoke the first token** (done by the owner, 2026-10-02). The first `@BoardlessBot` token was pasted into a chat:
   in [@BotFather](https://t.me/BotFather), `/revoke` → `@BoardlessBot`, and use only the new token.
2. **Bot Settings → Allow Groups → Turn off** (the bot plays in private chats only; confirmed off on both bots).
3. `Copy-Item .env.production.example .env.production`, then fill in `TELEGRAM_BOT_TOKEN` (the new token) and
   `OWNER_TELEGRAM_ID`. It is git-ignored; the token goes nowhere else. Check it with `pnpm env:check`.

The bot sets its own name, descriptions and command menus at boot.

## Deploy

Deploy **between game sessions**. A restart doesn't lose a game: at boot the bot rebuilds every open game from its
event log, re-arms its timers and marks every board "🔄 已恢復" (the log says `recovery: 1 game(s) resumed`). But a
deploy that changes a game's rules (its `rules_version`) ends that game in flight, with a "⚙️ 系統更新，本局提前結束"
notice, rather than guess.

```powershell
scripts\docker-up.bat            # build this working tree as boardless-bot:<version>-<sha>, then deploy it
scripts\docker-up.bat <tag>      # deploy an image that already exists (a rehearsed build, a release tag), no build
scripts\docker-up.bat previous   # roll back to the image prod ran before
```

What it does:

1. Checks `.env.production` exists.
2. Without a tag: works out `<version>-<sha>` (`node scripts\image-tag.mjs`; `-dirty` when the working tree has
   uncommitted changes — deploy a committed build when you can) and builds `boardless-bot:<version>-<sha>`.
3. Keeps the image prod ran until now as `boardless-bot:previous`, points `:latest` at the new one, and starts it
   with `docker compose up` (project `boardless`).
4. **Waits until the container is healthy** — the bot is long polling — for up to 3 minutes, then prints `/health`.
   If it never gets there, it prints the container's log and the rollback command.

`:latest` is always the image prod runs, so a plain `docker compose up -d` never changes the version.

## Check it

```powershell
curl.exe -s http://127.0.0.1:18090/health      # this PC only; "status":"ok" and the version/revision you deployed
docker compose logs -f                         # the boot banner, then one line per message
docker compose ps                              # "healthy" once long polling runs
```

The boot banner's first line names the build (`starting boardless 0.1.0+3f1c2ab (env=prod, …)`); the database line
says which migrations ran. `/health` is 503 while the bot can't poll Telegram (see
[configuration.md](configuration.md#health)).

## Stop, restart, roll back

```powershell
docker compose down              # stop and remove the container; the boardless-data volume (the database) stays
docker compose up -d             # start :latest again
scripts\docker-up.bat previous   # the image before the last deploy
```

The container restarts by itself (`restart: unless-stopped`), also after a fatal error such as a network outage at
boot. **Never** delete the `boardless-data` volume to "fix" a schema problem: the bot refuses a database it can't
safely migrate and says why; restore a backup instead (below).

**A rollback can't cross a migration.** A build that adds one (schema v3: public tables) migrates the volume on its
first boot; the image before it then refuses the newer database ("written by a newer build") and won't start. So
after such a deploy, `docker-up.bat previous` is not a way back: fix forward, or restore the backup taken before the
deploy. The boot line and `/health`'s `db.schemaVersion` say which schema the volume is at.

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
docker compose exec boardless-bot node apps/bot/dist/stats-rebuild.js   # prod; dev: pnpm stats:rebuild
```

It replays each finished game from its first event and rewrites only `game_players`; a game this build can't replay
(another rules version) is skipped, and named.

## Dev beside prod

The dev bot (`scripts\dev.bat`, the test bot's token, `localhost:8090`) and the prod container (`@BoardlessBot`,
`127.0.0.1:18090`) run side by side: different tokens, ports and databases. Another bot's containers keep
`18080`/`18081` and its dev bot `8080`.
