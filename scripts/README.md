# scripts/

The repository's tooling, by purpose. Every script finds the repository's root from its own place, so it runs from any
folder. `.bat` files are CRLF (`.gitattributes`); never edit one with `sed -i`. A `.ts` script is typechecked with the
workspace (`pnpm typecheck`); a `.mjs` is for what must run before `pnpm install` or without it.

| Script | Run it as | What it does |
|---|---|---|
| `dev/dev.bat` | `scripts\dev\dev.bat` | the bot on this PC on the test bot: checks `.env`, builds the packages, `pnpm dev` with live logs |
| `dev/db-reset.ts` | `pnpm db:reset` (`--dry-run`) | deletes the **dev** database; refuses staging and prod |
| `dev/card-lab.ts` | `pnpm exec tsx scripts/dev/card-lab.ts` | the phone check of [20261225_chat-ux](../.tasks/analysis/20261225_chat-ux/05_implementation-plan.md) (U0): seven short scenes on the test bot for the owner alone, started by their `/lab`; dev only, and refuses while the dev bot or staging runs. Results in `DATA_DIR/card-lab.json` |
| `deploy/docker-up.bat` | `scripts\deploy\docker-up.bat` (`<tag>`, `previous`) | builds `boardless-bot` and `boardless-ai:<version>-<sha>` (the bot and the AI service, 0.2.0) and deploys them as `:latest`, keeping each outgoing image as `:previous`; `docker-up.bat <tag>` deploys existing images (a tag from before the AI service leaves its image as it is), `docker-up.bat previous` rolls back. It stops before any change when prod's env files lack a setting of that build |
| `deploy/staging-up.bat` | `scripts\deploy\staging-up.bat` (`<tag>`) | builds both images as `:candidate`, also `<version>-<sha>`, and runs them on the test bot as project `boardless-staging`; keeps the log of the containers it replaces in `logs/staging/`, names the settings its env files lack, and refuses while the dev bot runs |
| `deploy/image-tag.mjs` | `node scripts\deploy\image-tag.mjs` | prints the build's `BOT_VERSION`, `BOT_REVISION` and `BOT_BUILD_TAG`, one tag for both images (the launchers and CI read it) |
| `check/env-check.mjs` | `pnpm env:check` | compares each env file with its `*.example` template, by key name only — the AI service's `.env.ai*` too |
| `docs/check-links.mjs` | `pnpm docs:check` (`--root <dir>`) | the Markdown's relative links, anchors and cited headings, and the guides' size ([docs/development.md](../docs/development.md#the-docs-check)) |

The bot's own command-line entries (`pnpm stats:rebuild`, `pnpm art:check`) live in `apps/bot/src/cli/`, and the AI
service's arena (`pnpm --filter ai arena`) in `apps/ai/src/arena/`. How to use them:
[docs/development.md](../docs/development.md) and [docs/deployment.md](../docs/deployment.md).
