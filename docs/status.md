# Status

**Last checked 2026-12-07**, on `main` at `835a11e` (PR #69's merge, tagged `v0.2.0-alpha.2`). The one page that says what is true now: the
release, what runs where, the gates, the switches and what comes next. Each fact says where it was read, so it can be
read again. A release, a deploy or a phase's merge updates this page in the same pull request, and a phase adds its
own section to [history.md](history.md); nothing else repeats what is here. How the project got here:
[history.md](history.md). Each design's own status: [the analysis index](../.tasks/analysis/README.md).

## Release

| | Now | Read from |
|---|---|---|
| Current release | **`v0.1.0`** (2026-11-02, on `0f6c444`): 阿瓦隆, 狼人殺 and 誰是臥底, in person or online, with statistics, role pictures, staging and the operations to run it ([release notes](release-notes/v0.1.0.md)) | `git tag`, [CHANGELOG.md](../CHANGELOG.md) |
| The open cycle | **`0.2.0`**, opened 2026-11-03 (PR #36): every `package.json` reads `0.2.0` (all ten, `packages/ai-protocol` since N6a, `apps/ai` since N7). It restructures the repository for two contributors ([CONTRIBUTING.md](../CONTRIBUTING.md); the owner builds alone since 2026-12-02), then adds **AI players** in their own service, `apps/ai` ([the plan](../.tasks/analysis/20261103_restructure-and-ai-players/09_implementation-plan.md), phases N6–N8) | the manifests |
| Its last pre-release | **`v0.2.0-alpha.2`** (2026-12-07, on `835a11e`, a GitHub pre-release): AI seats end to end, N6–N7 — the contract, the bot's side of AI players, the AI service `apps/ai` and its image, baseline AI players in dev and staging only, and Werewolf's two fixes (the night's ⏰, a fallback that self-destructed). In prod, players see only the ⏰ fix. Before it, `v0.2.0-alpha.1` (2026-11-04, on `150b22f`): the restructure, N1–N5 | `git tag`, `gh release view v0.2.0-alpha.2`, [releasing.md](releasing.md#current-release-and-the-cycle) |
| The next tag | `v0.2.0-alpha.3`, after N8's first game: the first LLM player in prod (誰是臥底) | [releasing.md](releasing.md#current-release-and-the-cycle) |

## Hosts

All on the owner's PC.

| Host | Now | Read from |
|---|---|---|
| **prod** (`@BoardlessBot`) | `0.2.0-alpha.2` in two containers, deployed 2026-12-07 17:36 (Taipei): `boardless-bot:latest` and `boardless-ai:latest`, each also `:0.2.0-835a11e`, `:0.2.0-alpha.2` and `:candidate` (one image each). The bot's `/health` 200: `version 0.2.0`, `revision 835a11e`, `node 24.22.2`, `appEnv prod`, schema 7 (migrated from 6 at that boot), `telegram: polling`, `ai` reachable with 0 profiles; the AI service's (18092): `status ok`, `appEnv prod`, no LLM. Last backup: the nightly of 2026-12-07 04:00, the last on schema 6 (no `/admin backup` before the deploy). The bot's `:previous` is `0.2.0-alpha.1`, which can't start on schema 7: a rollback needs that backup; the AI service has no `:previous` | `docker ps`, `docker images boardless-bot`, `docker images boardless-ai`, the boot log, `curl http://127.0.0.1:18090/health`, `:18092/health`, `ls /data/backups` |
| **staging** (`@BoardlessTestBot`) | up since 2026-12-23 19:27 (Taipei) for `spy.steady` version 2's live check, on `19f29a6` (the merged `main`'s tree, PR #74), both images `:candidate`: the bot's `/health` `ok` (schema 7, 0 handler or Telegram errors), the AI service's (18093) `ok` with both LLMs answering. Before: 2026-12-07 for staging's AI check and the rehearsal of `835a11e`; 2026-12-23 for N8's first live check (`c0f9292`) | `curl http://127.0.0.1:18091/health`, `docker images` |
| **dev** (`@BoardlessTestBot`) | not running: nothing answers on 8090. The owner's dev and staging take turns on the test bot | `curl http://localhost:8090/health` |

## Gates

| Gate | Now | Read from |
|---|---|---|
| The local gate | green on `main` at `835a11e` on 2026-12-07, before the tag: build, typecheck, test (**1,163 passed** in 79 files), format:check, docs:check, each exit 0 | the gate's exit codes |
| CI (`verify`) | the last run **#105**, 2026-12-07, the push of PR #69's merge to `main` (`835a11e`): success. A docs-only change starts no run; `pnpm docs:check` is local only | `gh run list` |
| CI's minutes | the re-measurement of [20261102](../.tasks/analysis/20261102_ci-actions-minutes/00_overview.md) (Q53–Q58), due 2026-11-16, **not done**: its `records/` has nothing after 2026-11-02 | that folder's `records/` |

## Switches (prod)

| Switch | Now | Read from |
|---|---|---|
| 誰是臥底's word generator | **on**: the local LLMs, `local-chat` at `192.168.1.10`, fallback `192.168.1.11`, a pool of 10 per category and difficulty; at boot 234 static pairs and 172 from the LLM (169 not dealt yet) | the boot banner of 2026-12-07 (`words`, `words: … static pairs`) |
| The external heartbeat | **off** (`HEARTBEAT_URL` unset): P7's H4–H5 deferred by the owner, 2026-11-02 | the boot banner (`heartbeat`) |
| Maintenance mode | **off** | `/health` (`maintenance`) |
| The invite gate (whitelist) | **off**, nobody blocked | the boot banner (`telegram`) |
| AI players | **on, none offered**: the AI service runs beside the bot, without an LLM (no `.env.ai.production`), and offers no profile in prod until N8's first, so no host sees 🤖; the owner's `/admin ai off` switches them off (in memory) | the bot's `/health` (`ai`), the AI service's boot banner (`llm`, `profiles: none offered here`) |
| The dev tools | **absent** in prod by two guards (`buildCore` doesn't build them, `loadConfig` refuses `DEV_FAKE_PLAYERS=true`) | the code, [AGENTS.md](../AGENTS.md#things-easy-to-get-wrong) |

## Next

1. **AI players** ([the plan](../.tasks/analysis/20261103_restructure-and-ai-players/09_implementation-plan.md)): the
   owner builds them alone, 20261103's Q83–Q85 decided on 2026-12-02 ([its overview](../.tasks/analysis/20261103_restructure-and-ai-players/00_overview.md)).
   PR #62 merged the decisions; **N6a merged** (PR #63, `packages/ai-protocol`: nothing a player sees), and the
   Werewolf ⏰ leak it found is fixed (PR #64). **N6b merged** (PR #66, 2026-12-05: the bot's side of AI
   players against a stub service, schema v7; nothing a player sees until `AI_SERVICE_URL` is set). **N7 merged**
   (PR #68, 2026-12-07: the AI service `apps/ai`, its baselines in dev and staging, the arena, its image beside the
   bot's). **Staging's AI check passed** on 2026-12-07 with one person (a second person at the table not seen yet); its
   finding, a fallback that self-destructed a wolf, is fixed (PR #69). **`v0.2.0-alpha.2` is in prod** (2026-12-07).
   **N8's first game merged** (PR #72, 2026-12-08): `spy.steady`, 誰是臥底's LLM player, in dev and staging, its
   arena numbers on prod's model in the folder's
   [`records/`](../.tasks/analysis/20261103_restructure-and-ai-players/records/n8-spy-arena.md). **Its live check
   passed on staging** (2026-12-23, the owner with AI seats:
   [the record](../.tasks/analysis/20261103_restructure-and-ai-players/records/n8-spy-live-check.md)), and 20261103's
   Q86 is decided (A): the arena's bar its numbers must clear before `prod`, which its spy and its slow answers don't
   yet. **Its second round is built** (`feat/ai-spy-steady-v2`, version 2,
   [the records](../.tasks/analysis/20261103_restructure-and-ai-players/records/n8-spy-steady-v2.md)): clean and a
   better civilian, in time at six seats; at eight seats 9.1 s against 9 s, and its spy 28.8% against the baseline's
   29.2%. Merged as PR #74; the owner read Q86 as cleared the same day, and **version 2's live check passed on staging**
   ([the record](../.tasks/analysis/20261103_restructure-and-ai-players/records/n8-spy-steady-v2-live-check.md)).
   **`spy.steady` lists `prod`** (`feat/ai-spy-steady-prod`). **Next:** `release v0.2.0-alpha.3`, its rehearsal on
   staging and the deploy, which recreates the AI service with `.env.ai.production`'s LLM.
2. **The guides** ([20261120's plan](../.tasks/analysis/20261120_agent-guides-and-git-grant/06_implementation-plan.md)):
   G0–G7 merged (PR #48–#59), G7 one guide a pull request, before N6b (20261120 Q13); V, the
   verification, merged (PR #60), the 200K try in it; the two stale lines it found fixed (PR #61, 2026-11-27).
   **Done.**
3. **Still open from 0.1.0:** online 阿瓦隆 and 狼人殺 with a table of people, and 20261002's Q6 confirmed in a real
   game; real role art (白痴 not drawn yet: `art/werewolf/roles/idiot/` is empty); the friends' check of their notes;
   P7's H6 and H9, after the release (H4–H5 deferred); 20261002's Q34–Q35 (the dev tools' choices).
4. **CI's re-measurement** (Gates, above), overdue since 2026-11-16.
