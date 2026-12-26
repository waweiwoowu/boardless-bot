# Contributing

Boardless is built by **the owner** ([@waweiwoowu](https://github.com/waweiwoowu)), who runs the bot and, since
2026-12-02, builds the AI players too. **[@ChouYangEn](https://github.com/ChouYangEn)** draws role art. This page
is how a change gets in, how to set up, and what holds when someone else joins; the rules of the code are in
[`AGENTS.md`](AGENTS.md) and in each package's own `AGENTS.md`. How two people would split the work:
[the 0.2.0 analysis](.tasks/analysis/20261103_restructure-and-ai-players/06_collaboration.md).

## Who owns what

| Area | Paths | Owner | Reviewer |
|---|---|---|---|
| AI players | `apps/ai/**` (code, prompts, arena) | the owner | — |
| The AI contract | `packages/ai-protocol/**` | the owner | — |
| The LLM plumbing | `packages/llm/**` | the owner | — |
| Role art | the pictures (git-ignored, delivered by hand: Q78 B); in git the `art/**` folders, `docs/role-art*.md`, `art/CREDITS.md` | @ChouYangEn delivers | the owner (`pnpm art:check --list` for each delivery: the folder is the role) |
| The bot, its AI side included | `apps/bot/**` | the owner | — |
| The engine and the games | `packages/engine/**`, `packages/game-*/**`, `packages/wordgen/**` | the owner | — (a change to a view type is announced: AI players read views) |
| Repo-wide | CI, Docker, `scripts/`, the guides, releases, deploys | the owner | — |

`packages/llm` is there since the 0.2.0 plan's N5, `packages/ai-protocol` since N6a and `apps/ai` since N7.
`apps/ai` and `apps/bot` share packages only, never each other's files. [`.github/CODEOWNERS`](.github/CODEOWNERS) says the same for GitHub.

## How a change gets in

1. **An issue or an analysis folder first**, by size: a bug or a small idea is a GitHub issue (the templates ask for
   what's needed); a design is a folder under `.tasks/analysis/` with its page (`AGENTS.md`, "Analysis folders").
2. **A branch off an up-to-date `main`**, one concern: `feat/ai-spy-llm`, `fix/ai-timeout`, `chore/art-werewolf-batch2`.
3. **The gate before pushing:** `pnpm build`, `pnpm typecheck`, `pnpm -r test`, `pnpm format:check`, `pnpm docs:check`
   (the links and cited headings: CI doesn't run it). On the owner's PC `land check` runs all of it, and starts both
   images ([docs/development.md](docs/development.md#ci)).
4. **A pull request** with the template, small enough to review in one sitting.
5. **A person reviews it:** the owner while they work alone, else the other person. A session's own checks don't count
   as a review.
6. **The author merges** after the review and a green `verify`, with a merge commit (GitHub deletes the branch). The
   owner's pull requests get no run on GitHub: the last line of `land check`, `PASS`, is in their description instead.
   While CI is switched off ([docs/status.md](docs/status.md#gates)), the owner runs `land check` on your branch too. A
   Claude Code session never merges: it pushes its branch and opens the pull request, and the person it works for merges
   it ([`AGENTS.md`, the standing grant](AGENTS.md#git-workflow)).
7. **Only the owner deploys** prod, between game sessions, and cuts releases
   ([docs/releasing.md](docs/releasing.md)). Staging is on the owner's PC: their Claude Code sessions may start it too,
   while no table is open there.

On GitHub Free nothing enforces steps 5–7 in a private repository: they hold by agreement (Q77). `CODEOWNERS` asks
for the right reviewer; it can't require one.

## Conventions

- **Branches, commits, pull requests:** [`AGENTS.md`, "Git workflow"](AGENTS.md#git-workflow) — `type/slug` branches
  (no date: the analysis folder has it), Conventional Commits in English with a body that says why, no emojis.
- **`CHANGELOG.md`:** every PR adds to `[Unreleased]`, under `### Added`, `Changed`, `Removed`, `Fixed` or `Security`:
  **one short entry per change** — what changed and its branch — with the detail in the PR and the analysis folder.
- **One home per rule:** a rule you change goes into the `AGENTS.md` that owns it, in the same PR; a package's rule in
  that package's guide, a rule that crosses packages in the root one.
- **Language** (Q74): English for code, comments, commits, guides and `docs/`; an analysis folder and its page in the
  author's language; player-facing pages in 繁體中文.
- **Issues:** one bug, one issue. Labels `area:bot`, `area:ai`, `area:art`, `game:avalon` / `game:werewolf` /
  `game:spy`, `type:bug` / `type:feature` / `type:chore`, `needs:decision`.
- **Never:** a token in a chat, an issue or a commit; anything from `.env*`; a log line with a role, a word or an AI's
  reasoning in an issue.

## Setting up

1. **The repository:** clone it over HTTPS or SSH (the owner adds you as a collaborator).
2. **Node 24.22.2 exactly** (`.nvmrc`; `.npmrc`'s `engine-strict` refuses an older one) and pnpm through
   `corepack enable`. **better-sqlite3 compiles at install**: on Windows that needs the Visual Studio Build Tools
   ("Desktop development with C++") and Python 3. Then `pnpm install` and `pnpm build`.
3. **Your own test bot.** One token allows one polling process (a second gets HTTP 409), and the owner's staging already
   polls `@BoardlessTestBot`. Register your own with @BotFather (Allow Groups off), copy `.env.staging.example` to
   `.env.staging`, put its token there and your own Telegram id as `OWNER_TELEGRAM_ID`, so the dev tools (fake players,
   `/dev`) are yours. `pnpm env:check` compares your file with the template.
4. **Run it** in Docker Desktop: `scripts\deploy\staging-up.bat` (on macOS or Linux `docker compose -f
   docker-compose.staging.yml up -d --build --wait`), then `/new` in your bot's chat and `/dev fake 5` for fake players
   ([docs/development.md](docs/development.md#first-run)). The template names the owner's LLM servers: without your own,
   empty the `WORDGEN_LLM_*` base URLs and models, and your bot deals 誰是臥底 from the static word list and hides
   🎨 自訂主題.
5. **An LLM to develop AI players against** (Q81, Q83; from N7): an OpenAI-compatible server on your own PC or network,
   in the AI service's own `.env.ai.staging` (copy `.env.ai.staging.example`), or the arena's mock (`--llm mock`). Every
   environment accepts a local address only; before a profile reaches prod, the owner runs the arena on prod's model
   (Q82). The service starts beside your bot, whose online tables then have the 🤖 buttons
   ([apps/ai's guide](apps/ai/AGENTS.md)).
6. **Pictures:** not in git (Q78 B). Your bot shows the placeholders until you copy pictures into your own `art/`
   folders — which is also how you see your art in a game before delivering it ([docs/role-art.md](docs/role-art.md)).
7. **Claude Code**, if you use it: the guides load by themselves (`CLAUDE.md`, and each package's when you work there,
   a game's with the engine's: a terminal session's transcript shows `Loaded packages\…\AGENTS.md`, while `/memory`
   lists only the root's and your own files); personal notes go in `CLAUDE.local.md` and personal settings in
   `.claude/settings.local.json`, which git ignores. The shared settings in `.claude/settings.json` allow the gate's commands and read-only git, keep `.env`,
   `.env.production` and `.env.staging` unreadable, deny the usual spellings of what the standing grant leaves to people
   and register the git guard, which blocks it ([docs/development.md](docs/development.md#the-git-guard)); `/analysis`
   starts or updates an analysis folder.

## Where to read next

[`AGENTS.md`](AGENTS.md) (the hard rules, the commands, the rules that cross packages), then the guide of the package
you're changing. For the AI players: [the design](.tasks/analysis/20261103_restructure-and-ai-players/04_ai-players.md)
and [the plan](.tasks/analysis/20261103_restructure-and-ai-players/09_implementation-plan.md).
