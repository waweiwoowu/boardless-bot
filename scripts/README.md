# scripts/

The repository's tooling, by purpose. Every script finds the repository's root from its own place, so it runs from any
folder. `.bat` files are CRLF (`.gitattributes`); never edit one with `sed -i`. A `.ts` script is typechecked with the
workspace (`pnpm typecheck`); a `.mjs` is for what must run before `pnpm install` or without it.

| Script | Run it as | What it does |
|---|---|---|
| `dev/dev.bat` | `scripts\dev\dev.bat` | the bot on this PC on the test bot: checks `.env`, builds the packages, `pnpm dev` with live logs |
| `dev/db-reset.ts` | `pnpm db:reset` (`--dry-run`) | deletes the **dev** database; refuses staging and prod |
| `deploy/docker-up.bat` | `scripts\deploy\docker-up.bat` (`<tag>`, `previous`) | builds `boardless-bot:<version>-<sha>` and deploys it as `:latest`, keeping the outgoing image as `:previous`; `docker-up.bat <tag>` deploys an existing image, `docker-up.bat previous` rolls back |
| `deploy/staging-up.bat` | `scripts\deploy\staging-up.bat` (`<tag>`) | builds `boardless-bot:candidate`, also `<version>-<sha>`, and runs it on the test bot as project `boardless-staging`; refuses while the dev bot runs |
| `deploy/image-tag.mjs` | `node scripts\deploy\image-tag.mjs` | prints the build's `BOT_VERSION`, `BOT_REVISION` and `BOT_BUILD_TAG` (the launchers and CI read it) |
| `check/env-check.mjs` | `pnpm env:check` | compares each env file with its `*.example` template, by key name only |
| `docs/check-links.mjs` | `pnpm docs:check` (`--root <dir>`) | the Markdown's relative links, anchors and cited headings, and the guides' size ([docs/development.md](../docs/development.md#the-docs-check)) |

The bot's own command-line entries (`pnpm stats:rebuild`, `pnpm art:check`) live in `apps/bot/src/cli/`. How to use
them: [docs/development.md](../docs/development.md) and [docs/deployment.md](../docs/deployment.md).
