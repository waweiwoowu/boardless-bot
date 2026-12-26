# Configuration

All configuration is environment variables. Templates: [`.env.example`](../.env.example) (dev, the test bot),
[`.env.staging.example`](../.env.staging.example) (Docker, the test bot) and
[`.env.production.example`](../.env.production.example) (Docker, `@BoardlessBot`); the AI service (0.2.0's N7) has
its own three, [`.env.ai.example`](../.env.ai.example), [`.env.ai.staging.example`](../.env.ai.staging.example) and
[`.env.ai.production.example`](../.env.ai.production.example) ([below](#the-ai-service-020)). `pnpm env:check` compares
each env file with its template, by key name. **Never commit `.env*`** — only the `*.example` templates. The source of
truth for parsing and defaults is [`apps/bot/src/config.ts`](../apps/bot/src/config.ts), and for the AI service
[`apps/ai/src/config.ts`](../apps/ai/src/config.ts).

## Where the env comes from

- **On this machine** the bot loads **`.env` from the repo root**, whatever folder it is started from:
  `scripts\dev\dev.bat`, `pnpm dev`, `pnpm --filter bot dev` and an IDE all get the same file. `ENV_FILE` names a
  different file (absolute, or relative to the repo root); a missing `ENV_FILE` is an error, a missing `.env` is not.
- **In Docker** there is no `.env` in the image: compose injects `.env.production` (`env_file`) and pins the
  container-critical values (`environment:` in [`docker-compose.yml`](../docker-compose.yml)).
- **A variable that is already set always wins** over the file — compose `environment:`, a `set X=…` in a `.bat`,
  CI.
- **Relative paths resolve against the repo root**, not the current folder: `DATA_DIR=./data` is always
  `<repo>\data`.
- The first log lines name the env file, the root and every resolved path, and never a token — so a wrong file
  shows at a glance, even when the boot then fails.
- **The AI service reads its own file**, never `.env`: `.env.ai` on this machine (`AI_ENV_FILE` names another), and in
  Docker compose's `.env.ai.staging` or `.env.ai.production` — optional: without one it runs with no LLM. The arena
  reads `.env.ai.staging`. The bot's token never reaches either.

## Profiles: dev, staging, prod

Same variable names, different **defaults**. The profile is `APP_ENV`: `dev`, `staging` or `prod` (a typo fails the
boot). Unset, it is `prod` inside a Linux container (`/.dockerenv`, or `DATA_DIR=/data`) and `dev` everywhere else,
including any Windows host. **Staging** (P7: `docker-compose.staging.yml`, `scripts\deploy\staging-up.bat`,
`.env.staging`) runs the prod image on the test bot, so it takes prod's defaults
([deployment.md](deployment.md#rehearse-on-staging-first)).

| | Dev | Staging / prod |
|---|---|---|
| `APP_ENV` | `dev` | pinned by compose |
| `DATA_DIR` | `<repo>/data` | `/data` (the `boardless-data-staging` volume in staging, `boardless-data` in prod) |
| `ART_DIR` | `<repo>/art` | `/art` (the repo's `art/` folder, mounted read-only by compose) |
| `/health` listens on | `127.0.0.1` only | every interface; compose publishes it on `127.0.0.1:18091` (staging) or `127.0.0.1:18090` (prod) |
| Bot profile texts | 🧪 test-bot name and texts | prod (`APP_ENV=prod`) or 🧪 (staging) |
| Games offered | 阿瓦隆, 狼人殺, 誰是臥底 and the dev-only toy game (多數決) | 阿瓦隆, 狼人殺 and 誰是臥底 (staging also the toy game); never the toy game in prod |
| Dev tools (fake players, `/dev`, 🎭, 矛盾 and 🔮) | on (`DEV_FAKE_PLAYERS`) | on in staging, pinned by compose; off in prod, which refuses them |

## Boot checks

The bot **refuses to start** (one clear line, exit code 1) when:

- any variable below has a value it can't read: `APP_ENV=production`, `WHITELIST_ENABLED=ture`, `HEALTH_PORT=80x`,
  `TZ=Asia/Taipie`, `DEFAULT_LANG=ja`, `TABLE_CODE_DIGITS=3`, an id that isn't a positive whole number. It never
  guesses a default for a typo — a mistyped `WHITELIST_ENABLED` must not open an invite-only bot;
- `DEV_FAKE_PLAYERS=true` with `APP_ENV=prod`: the dev tools never run in prod;
- a `WORDGEN_LLM_*` base URL that isn't a local address (the word generator's LLMs are local only, Q50), a base URL
  without its model or a model without its base URL, or a fallback without a primary;
- `APP_ENV=dev` on Windows with a drive-less `DATA_DIR` such as `/data` (that is `C:\data`, not the repo's folder);
- the database is at a schema **newer** than this build knows (it was written by a newer build: redeploy that one or
  restore a backup), or has tables but **no schema version** (it isn't Boardless's: check `DATA_DIR`);
- `/health` can't listen (the port is taken — usually another copy of the bot);
- Telegram refuses the token (`getMe` fails: revoked or mistyped), or long polling stops (`409`: another process is
  polling the same token).

It **warns** on the remaining crossovers: `APP_ENV=dev` with `DATA_DIR=/data` on a Linux host, staging/prod with a
`DATA_DIR` other than the `/data` volume, a test bot with `WHITELIST_ENABLED=false`, a token with no
`OWNER_TELEGRAM_ID`, a word-generator primary with no fallback, and a model a server doesn't list.

`pnpm env:check` compares `.env`, `.env.production` and `.env.staging`, and the AI service's `.env.ai`,
`.env.ai.staging` and `.env.ai.production`, with their templates **by key name**, never values: a key the template has
but the file lacks fails the check; a key the file has and the template doesn't (`AI_SERVICE_URL` in a staging or prod
file, from before compose pinned it) is only reported. A deploy looks for missing keys by itself, against the templates
of the build it deploys, and stops when prod's files lack one ([deployment.md](deployment.md#deploy)).

## Environment variables

### Telegram and access

| Variable | Default | Meaning |
|---|---|---|
| `TELEGRAM_BOT_TOKEN` | — | The bot's token: the **test bot** in `.env`, `@BoardlessBot` in `.env.production`. One token allows one polling process. Unset ⇒ no Telegram: only `/health` answers (how CI boots the image). |
| `OWNER_TELEGRAM_ID` | — | The owner's Telegram user id: the owner commands (`/whitelist`, `/admin`), never behind the invite gate. Unset ⇒ nobody has them (logged as a warning). |
| `WHITELIST_ENABLED` | `false` | **Invite-only gate.** `true` ⇒ everyone but the owner must be approved with `/whitelist <id>` before the bot does anything for them; a stranger is told their id, with a copy button. Approvals live in the database. The dev template sets it `true`. |
| `TELEGRAM_BLOCKED_TELEGRAM_IDS` | _(empty)_ | Emergency **deny-list** (comma/space-separated ids): their updates are dropped without a reply. |

The owner's **`/whitelist`**: `/whitelist` lists who is approved; `/whitelist <id>` (or `add <id>`) approves and tells
the user; `/whitelist remove <id>` withdraws. Every change is written to the `audit` table. For anyone else it
answers like an unknown command.

### Process

| Variable | Default | Meaning |
|---|---|---|
| `APP_ENV` | `dev` on a host, `prod` in the container | The profile (above). |
| `DATA_DIR` | dev `<repo>/data`, else `/data` | Where `boardless.db` (SQLite) lives. **Separate databases per environment.** In dev also `logs/` and the owner's `dev-prefs.json` (🎭, 矛盾, 🔮). |
| `HEALTH_PORT` | `8090` | `GET /health`. Not 8080, which another bot uses on this PC. In Docker it stays 8090 inside the container; compose publishes `127.0.0.1:18090`. |
| `TZ` | `Asia/Taipei` | Time zone for timestamps shown to players (e.g. the `/whitelist` list). |
| `DEFAULT_LANG` | `zh` | `zh` or `en`: the language for clients that are neither Chinese nor English, and the default command menu. Chinese clients always get 繁體中文 and English clients English. |
| `ENV_FILE` | `.env` | A different env file for a host run (absolute or repo-relative). |

### Tables and games (P1)

| Variable | Default | Meaning |
|---|---|---|
| `TABLE_CODE_DIGITS` | `4` | Digits in a table code (`4821`), 4–6. 5 if the code space ever gets crowded. |
| `TABLE_IDLE_CLOSE_MINUTES` | `120` | A lobby, or a table between games, with no activity for this long is closed (5–10080). Its players are told. |
| `GAME_IDLE_ABORT_HOURS` | `12` | A game with no activity for this long is ended and its table closed (1–168). The history stays. |
| `DEV_FAKE_PLAYERS` | `true` in dev, `false` elsewhere; staging's compose file sets `true` | The owner's dev tools: `/dev fake <n>` seats fake players who play random moves, `/dev as <seat>` takes a fake player's seat, `/dev role <role>` pins the role every deal gives the owner (🎭, also on 🧪 開發工具 on their lobby card), `/dev shield` keeps them in a 狼人殺 game (🛡️ 盾) and `/dev spear` turns every fake player's attack on them (🔱 矛) — one at a time, switched on their board — and `/dev god` lists the fake players' roles on their board (🔮 透視) — the last three kept in `DATA_DIR/dev-prefs.json`. **Refused in prod** — the bot won't start with it on. |
| `OUTBOX_MAX_CALLS_PER_SEC` | `25` | At most this many Bot API calls start per second (1–30), below Telegram's ~30/s. |

### Operations (P3)

| Key | Default | What it does |
|---|---|---|
| `ART_DIR` | `<repo>/art` (`/art` in the container) | The role pictures: `<game>/roles/<role>/` and `<game>/extras/<name>/`, any number of PNG or JPEG pictures under any names, read once at boot; a missing folder means the placeholders only. Its folders are in git, its pictures are not, and it is never in the image — compose mounts the repo's `art/` read-only. How to add pictures: [role-art.md](role-art.md); `pnpm art:check` reports on it. A relative path resolves against the repo root; on Windows in dev, never `/art` (that is `C:\art`). |
| `BACKUP_KEEP_DAYS` | `14` | Nightly backups of the database — one per day, from 04:00 in `TZ` — go to `DATA_DIR/backups` (`/data/backups` in the volume) and are kept this many days (1–365); the newest always stays. The owner's `/admin backup` takes one at once. |
| `HEARTBEAT_URL` | unset (none) | P7: **the external heartbeat** — a monitor's ping URL (healthchecks.io's `https://hc-ping.com/<uuid>`, or any URL a GET reaches). While the bot is healthy (`/health`'s 200) it is pinged every `HEARTBEAT_INTERVAL_SECONDS`; a monitor that hears nothing alerts the owner — a bot that is down, deaf or on a PC that slept can't message anyone. An unhealthy bot doesn't ping. **Keep it like a token**: in the env file only; the log, the banner and `/health` name its host, never its path ([deployment.md](deployment.md#the-external-heartbeat)). **An https:// URL**, or the boot fails: plain
http to a monitor on the internet is a response anyone on the path can write (`.tasks/analysis/20261030_runtime-cves`). |
| `HEARTBEAT_INTERVAL_SECONDS` | `60` | How often the heartbeat pings (30–3600). Set the monitor's period to match and its grace to a few minutes, so a deploy's restart doesn't alert. |

### 誰是臥底's word generator (P6b)

**Local LLMs only — a primary and a fallback** (the owner's decision, Q50): any OpenAI-compatible server on this
network, never a hosted API. The bot **refuses to start** with a base URL that isn't a local address (loopback; a
private, link-local or CGNAT range — Tailscale's `100.64/10`; a single-label name such as a compose service;
`host.docker.internal`; a name under `.local`, `.lan`, `.internal` or `.home.arpa`), with a URL that has no model or a
model with no URL, and with a fallback but no primary. Both unset ⇒ the static word list only (and the pairs written
before), as in P6a; with the LLMs down, games still start from what is stored.

| Key | Default | What it does |
|---|---|---|
| `WORDGEN_LLM_BASE_URL` | _(unset)_ | The primary server's OpenAI-compatible base URL. The owner's: `http://192.168.1.10:8000/v1` (`.150` until mid-October 2026). |
| `WORDGEN_LLM_MODEL` | _(unset)_ | The model it serves (`local-chat`). The boot asks each server's `/models` and warns about a name it doesn't list. |
| `WORDGEN_LLM_API_KEY` | `not-needed` | A local server ignores it; the client needs one. Never logged. |
| `WORDGEN_LLM_DISABLE_THINKING` | `true` | Sends Qwen3's `chat_template_kwargs: {enable_thinking: false}`, without which it answers nothing. |
| `WORDGEN_LLM_FALLBACK_BASE_URL`, `…_MODEL`, `…_API_KEY`, `…_DISABLE_THINKING` | _(unset)_, `not-needed`, `true` | The second local server (the owner's: `http://192.168.1.11:8000/v1`, `local-chat`). A failed primary sends the request to it, and is skipped for the cooldown while it is checked in the background. |
| `WORDGEN_LLM_TIMEOUT_MS` | `60000` | One request's timeout, for both (5000–600000). |
| `WORDGEN_LLM_FALLBACK_COOLDOWN_MS` | `60000` | How long a failed primary is skipped (1000–3600000). |
| `WORDGEN_POOL_TARGET` | `10` | Pairs **nobody has been dealt yet** kept ready per category and difficulty — 16 × 3 cells — refilled in the background, the smallest cells first, once a cell falls below half (0–100; `0` stops the refills, custom themes still ask). |

### AI players (0.2.0)

**The AI service on this machine or network only** (Q69, as the LLMs are, Q50): the bot refuses to start with an
address that isn't local (the same rule as the word generator's, above; a compose service's name such as
`boardless-ai` counts). Unset ⇒ no AI players. Each AI seat the game waits on is asked for its move after every
dispatch, outside any handler; with no move in time, after three refusals, or with the service down, the game's
fallback plays its turn ([0.2.0's 04 §9](../.tasks/analysis/20261103_restructure-and-ai-players/04_ai-players.md#9-timing-and-failure)).

| Key | Default | What it does |
|---|---|---|
| `AI_SERVICE_URL` | _(unset)_ | The AI service's root (`apps/ai`, from 0.2.0's N7): on this PC `http://127.0.0.1:8091` (`pnpm ai:dev`). In staging and prod compose pins it to `http://boardless-ai:8091`, the service beside the bot, so their env files don't hold it. |
| `AI_TIMEOUT_MS` | `30000` | How long the bot waits for one answer (1000–300000), and never past 5 s before the prompt's deadline. Then the fallback plays the turn. |
| `AI_MAX_CONCURRENT` | `4` | Requests in flight at once across the bot (1–64): the LLM servers are the bottleneck. The rest wait, the seats a game waits on first. |
| `AI_THINK_MS` | `3000-9000` | An AI seat's move lands this long after it was asked for, at the least: `min-max` ms (0–60000, one number for both), drawn per move from the game's seed — never by role, so no role thinks longer. |
| `AI_MAX_SEATS` | `12` | AI seats at open tables across the bot at most (1–500; Q70: low at first, one person against eleven at one Werewolf table). A host's `+1` past it is refused with a popup. |

**Who sees 🤖 on the lobby card:** the host of an **online** table whose game has an AI profile offered here — one that lists
this `APP_ENV` in its `environments` (a profile on trial runs in dev or staging before prod). The bot asks the service
for its profiles at boot and every 5 minutes after (30 s after a failure), and logs the list when it changes
(`[ai] profiles: 3 offered here (spy.steady@2 …)`). 🤖 −1 needs none of this: it is there while an AI player sits at the
table. **The owner's switch:** `/admin ai off` (or 🤖 關掉 AI 玩家 on
`/admin`) stops every request at once — a seat the game waits on falls back, and no host can seat one more — until
`/admin ai on` or a restart (it lives in memory, like maintenance mode). **The log** says when a seat was asked and
answered, `[ai] 4821 g37 seat 3 asked (step 12)` and `answered in 812 ms`, never what it saw, picked or said; nothing
of it at Werewolf's night, where being asked would tell its role. One line at the game's end has the totals, the
night's too: `[ai] 4821 g37 AI seats: 84 asked, the slowest answer in 6519 ms, 0 past the think time; fallback turns: 0;
150 told the news, 0 without an answer`.

### The AI service (0.2.0)

The process that plays the AI seats (`apps/ai`, N7; [its guide](../apps/ai/AGENTS.md)) has its own env file and keys,
never the bot's: `.env.ai` on this machine, `.env.ai.staging` and `.env.ai.production` in Docker (optional: without
one, no LLM). It **refuses to start**, one line naming the key, on a value it can't read, an `openai` server that isn't
a local address **in any environment** (the rule above, Q50, Q69), the fallback too, a URL without its model or a model
without its URL, a fallback without a primary, and the `mock` provider in staging or prod.

| Key | Default | What it does |
|---|---|---|
| `APP_ENV` | `dev` | `dev`, `staging` or `prod`: which profiles are offered (each lists its environments), whether `note` (an answer's reason) reaches the bot (dev only, Q73), whether `mock` is allowed (dev only). Compose pins it. |
| `AI_PORT` | `8091` | `/v1/*` and `/health`: on `127.0.0.1` in dev, every interface in the container; compose publishes `/health` on `127.0.0.1:18092` (prod) or `127.0.0.1:18093` (staging), and pins it. |
| `AI_ENV_FILE` | `.env.ai`; the arena `.env.ai.staging` | A different env file for a host run (absolute or repo-relative); a missing one it names is an error. |
| `AI_LLM_PROVIDER` | _(unset)_ | `openai` (an OpenAI-compatible server on this network), `mock` (made-up answers fitted to the answer's schema, from a seed: dev and the arena only) or unset: no LLM, and only the profiles that need none are offered (the baselines, not N8's `<game>.steady`). |
| `AI_LLM_BASE_URL`, `AI_LLM_MODEL` | _(unset)_ | For `openai`: the primary server and its model (the owner's: `http://192.168.1.10:8000/v1`, `local-chat`). The boot asks each server's `/models` and warns about a name it doesn't list. |
| `AI_LLM_API_KEY` | `not-needed` | A local server ignores it; the client needs one. Never logged. |
| `AI_LLM_DISABLE_THINKING` | `true` | Sends Qwen3's `enable_thinking: false` by default; a profile may ask to think for one call, with an answer schema only (Q83). |
| `AI_LLM_FALLBACK_BASE_URL`, `…_MODEL`, `…_API_KEY`, `…_DISABLE_THINKING` | _(unset)_, `not-needed`, `true` | The second local server (the owner's `http://192.168.1.11:8000/v1`), which takes over while the primary fails; without one the boot warns. |
| `AI_LLM_TIMEOUT_MS` | `30000` | One call's timeout (1000–600000). A request's own `respondBy` cuts it shorter. The templates say `15000`: keep it well under the bot's `AI_TIMEOUT_MS`, which sets `respondBy`, or a primary that hangs uses the whole wait and the fallback server never answers in time (N8's arena, 2026-12-07). |
| `AI_LLM_FALLBACK_COOLDOWN_MS` | `60000` | How long a failed primary is skipped (1000–3600000). |

**Its profiles** (each offered in the environments it lists, and one that needs an LLM only with one):

| Profile | Game | Where | Needs an LLM |
|---|---|---|---|
| `spy.baseline`, `avalon.baseline`, `werewolf.baseline` | each game: its fake players' moves, for testing | dev, staging | no |
| `spy.steady` | 誰是臥底: reads the descriptions, describes without its word, hunts the spy (N8) | dev, staging and prod (since `v0.2.0-alpha.3`: its arena numbers cleared 20261103 Q86, then its live check; Q82) | yes |
| `werewolf.steady` | 狼人殺: rules play its night, the LLM its speeches, votes, poison, shot and badge (N8) | dev, staging and prod (since `v0.2.0-alpha.4`: its arena numbers cleared 20261103 Q86, then its live check; Q82) | yes |
| `avalon.steady` | 阿瓦隆: rules pick its team, vote and card, the LLM says why and names Merlin (N8) | dev, staging and prod (since `v0.2.0-alpha.5`: its arena numbers cleared 20261103 Q86, and its live check passed; Q82) | yes |

**Its `/health`** answers JSON — `protocol`, `status`, `version`, `revision`, `node` (CI's image boot checks it against
`.nvmrc`, as the bot's), `appEnv`, `games` (the games it remembers), `provider` (absent: no LLM), and `llms` (each
model and whether it answered at the last probe, once a minute) — always with **200**: `status` is `degraded` while a
configured LLM answers on no endpoint, and the profiles that need none still play. **Its log** has one line a profile at
each game's end: how many answers, how many the LLM gave, their times and tokens, the failures by reason
(`[end] 37-my0rkp6q spy.steady: 46 answered (23 by the LLM: median 2983 ms, …), 0 failed, 0 cancelled`; for
`avalon.steady`, whose moves wait 12 s at most for their words, also how many went without them, `2 played without the LLM
(Late 2)`); never a view, a move, the LLM's words or a role. A single answer's line (`[act] …`) is dev's only, since its time and tokens can tell a
role; a failing LLM server is logged at once.

## `/health`

`GET /health` answers JSON — `status`, `version`, `revision`, `node` (the Node it runs on, `24.22.2`; CI's image boot
checks it against `.nvmrc`), `appEnv`, `telegram`, `bot`, `lastPollSecAgo`,
`db.schemaVersion`, `uptimeSec`, `tables` (`open`, `playing`), `games` (being played), `outbox` (`queued`,
`inFlight`, `calls`, `failed`, `dropped`), `heartbeat` (P7: `lastOk`, `failures` in a row, `skipped` while unhealthy;
null without `HEARTBEAT_URL`), `ai` (0.2.0: `enabled` — the owner's `/admin ai` —, `reachable`: null before any call to
the AI service, false while its last call failed, `failing` (that failure's kind), `lastAnswer`, `profiles` offered
here, `seats` against `maxSeats`; null without `AI_SERVICE_URL`) and the in-process `metrics` (updates, handler errors, Telegram calls, errors, 429s, and
— P7 — `telegramErrorKinds`: the errors by kind, `<method> <code>: <description>` with its numbers as `#`, the most
frequent first, at most 30 kinds and the rest as `other`; the log says each kind once per boot, `[telegram] first …`).
Most are harmless and handled — `message is not modified`, `message to edit not found` (the outbox sends a fresh
message) — and the kinds tell such a quirk from a fault (`403: Forbidden: bot was blocked by the user`, a network error).
It is **200** only while the bot is long polling and a poll succeeded within 90 s, otherwise **503** with
`status: "degraded"` — so Docker marks a deaf bot unhealthy; the AI service down never does (its seats fall back). `telegram` is `disabled` (no token), `starting`,
`polling` or `stopped`.
