# Status

**Last checked 2026-11-23**, on `main` at `d76180d` (PR #51's merge). The one page that says what is true now: the
release, what runs where, the gates, the switches and what comes next. Each fact says where it was read, so it can be
read again. A release, a deploy or a phase's merge updates this page in the same pull request, and a phase adds its
own section to [history.md](history.md); nothing else repeats what is here. How the project got here:
[history.md](history.md). Each design's own status: [the analysis index](../.tasks/analysis/README.md).

## Release

| | Now | Read from |
|---|---|---|
| Current release | **`v0.1.0`** (2026-11-02, on `0f6c444`): 阿瓦隆, 狼人殺 and 誰是臥底, in person or online, with statistics, role pictures, staging and the operations to run it ([release notes](release-notes/v0.1.0.md)) | `git tag`, [CHANGELOG.md](../CHANGELOG.md) |
| The open cycle | **`0.2.0`**, opened 2026-11-03 (PR #36): every `package.json` reads `0.2.0` (all ten, `packages/ai-protocol` since N6a, `apps/ai` since N7). It restructures the repository for two contributors ([CONTRIBUTING.md](../CONTRIBUTING.md); the owner builds alone since 2026-12-02), then adds **AI players** in their own service, `apps/ai` ([the plan](../.tasks/analysis/20261103_restructure-and-ai-players/09_implementation-plan.md), phases N6–N8) | the manifests |
| Its last pre-release | **`v0.2.0-alpha.1`** (2026-11-04, on `150b22f`): the restructure, N1–N5 — the console retired, the guides set for two contributors, the layout grouped, the two big classes split into parts, the views checked and in their own modules, `@boardless/llm`. Nothing a player sees | `git tag`, [releasing.md](releasing.md#current-release-and-the-cycle) |
| The next tag | `v0.2.0-alpha.2`, after N6–N7: AI seats end to end, dev and staging only | [releasing.md](releasing.md#current-release-and-the-cycle) |

## Hosts

All on the owner's PC.

| Host | Now | Read from |
|---|---|---|
| **prod** (`@BoardlessBot`) | `boardless-bot:latest` = `0.2.0-alpha.1` (also `:0.2.0-150b22f` and `:candidate`, one image), deployed 2026-11-04, the container last started 2026-11-16. `/health` 200: `version 0.2.0`, `revision 150b22f`, `node 24.22.2`, `appEnv prod`, schema 6, `telegram: polling`, last backup 2026-11-23 04:00 (Taipei). `:previous` is `0.1.0` | `docker ps`, `docker images boardless-bot`, `docker inspect`, `curl http://127.0.0.1:18090/health` |
| **staging** (`@BoardlessTestBot`) | up on 2026-12-07 for staging's AI check, on `3e968ee` (N7's merge): `boardless-bot` and `boardless-ai`, schema 7, the three baselines offered; down between rehearsals | `curl http://127.0.0.1:18091/health`, `:18093/health` |
| **dev** (`@BoardlessTestBot`) | not running: nothing answers on 8090. The owner's dev and staging take turns on the test bot | `curl http://localhost:8090/health` |

## Gates

| Gate | Now | Read from |
|---|---|---|
| The local gate | green on `fix/werewolf-quiet-fallback` at `82d8cea` on 2026-12-07: build, typecheck, test (**1,163 passed** in 79 files), format:check, docs:check, each exit 0. On `feat/ai-service` at `61ab64f` on 2026-12-05 (N7): 1,160 passed. On `main`, last read at `d76180d` on 2026-11-23 (973 passed, 1 skipped) | the gate's exit codes |
| CI (`verify`) | the last run **#89**, 2026-11-23, the push of PR #51's merge to `main`: success. A docs-only change starts no run; `pnpm docs:check` is local only | `gh run list` |
| CI's minutes | the re-measurement of [20261102](../.tasks/analysis/20261102_ci-actions-minutes/00_overview.md) (Q53–Q58), due 2026-11-16, **not done**: its `records/` has nothing after 2026-11-02 | that folder's `records/` |

## Switches (prod)

| Switch | Now | Read from |
|---|---|---|
| 誰是臥底's word generator | **on**: the local LLMs, `local-chat` at `192.168.1.10`, fallback `192.168.1.11`, a pool of 10 per category and difficulty; at boot 234 static pairs and 172 from the LLM (169 not dealt yet) | the boot banner of 2026-11-16 (`words`, `words: … static pairs`) |
| The external heartbeat | **off** (`HEARTBEAT_URL` unset): P7's H4–H5 deferred by the owner, 2026-11-02 | the boot banner (`heartbeat`) |
| Maintenance mode | **off** | `/health` (`maintenance`) |
| The invite gate (whitelist) | **off**, nobody blocked | the boot banner (`telegram`) |
| AI players | **none**: prod runs `0.2.0-alpha.1`, from before N6b, and no `boardless-ai` container. From N7's deploy on, the AI service runs beside the bot but offers no profile in prod until N8's first; the owner's `/admin ai off` switches them off (in memory) | [deployment.md](deployment.md#ai-players-020), `docker ps` |
| The dev tools | **absent** in prod by two guards (`buildCore` doesn't build them, `loadConfig` refuses `DEV_FAKE_PLAYERS=true`) | the code, [AGENTS.md](../AGENTS.md#things-easy-to-get-wrong) |

## Next

1. **AI players** ([the plan](../.tasks/analysis/20261103_restructure-and-ai-players/09_implementation-plan.md)): the
   owner builds them alone, 20261103's Q83–Q85 decided on 2026-12-02 ([its overview](../.tasks/analysis/20261103_restructure-and-ai-players/00_overview.md)).
   PR #62 merged the decisions; **N6a merged** (PR #63, `packages/ai-protocol`: nothing a player sees), and the
   Werewolf ⏰ leak it found is fixed (PR #64). **N6b merged** (PR #66, 2026-12-05: the bot's side of AI
   players against a stub service, schema v7; nothing a player sees until `AI_SERVICE_URL` is set). **N7 merged**
   (PR #68, 2026-12-07: the AI service `apps/ai`, its baselines in dev and staging, the arena, its image beside the
   bot's). **Staging's AI check passed** on 2026-12-07 with one person (a second person at the table not seen yet); its
   finding, a fallback that self-destructed a wolf, is fixed on `fix/werewolf-quiet-fallback`. **Next:** that PR, then
   `v0.2.0-alpha.2`; N8, the first LLM player in prod.
2. **The guides** ([20261120's plan](../.tasks/analysis/20261120_agent-guides-and-git-grant/06_implementation-plan.md)):
   G0–G7 merged (PR #48–#59), G7 one guide a pull request, before N6b (20261120 Q13); V, the
   verification, merged (PR #60), the 200K try in it; the two stale lines it found fixed (PR #61, 2026-11-27).
   **Done.**
3. **Still open from 0.1.0:** online 阿瓦隆 and 狼人殺 with a table of people, and 20261002's Q6 confirmed in a real
   game; real role art (白痴 not drawn yet: `art/werewolf/roles/idiot/` is empty); the friends' check of their notes;
   P7's H6 and H9, after the release (H4–H5 deferred); 20261002's Q34–Q35 (the dev tools' choices).
4. **CI's re-measurement** (Gates, above), overdue since 2026-11-16.
