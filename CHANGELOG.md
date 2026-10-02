# Changelog

All notable changes to this project are documented here. The format is based on
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project adheres to
[Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

Heading for `0.1.0`, the Avalon MVP (plan phases P0–P2): every `package.json` reads `0.1.0` from here on, through the
cycle's `-alpha`/`-beta`/`-rc` tags, until `release v0.1.0` closes this section.

### Added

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
