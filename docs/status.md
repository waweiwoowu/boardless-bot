# Status

**Last checked 2026-12-25**, on `main` at `2f36cf7` (PR #91's merge), for `v0.2.0`'s release commit; prod still runs
`72ab473`, tagged `v0.2.0-alpha.5`. The one page that says what is true
now: the release, what runs where, the gates, the switches and what comes next. Each fact says where it was read, so it
can be read again. A release, a deploy or a phase's merge updates this page in the same pull request, and a phase adds
its own section to [history.md](history.md); nothing else repeats what is here. How the project got here:
[history.md](history.md). Each design's own status: [the analysis index](../.tasks/analysis/README.md).

## Release

| | Now | Read from |
|---|---|---|
| Current release | **`v0.2.0`** (2026-12-25): AI players 🤖 at an online table, an LLM player for each of the three games, in a service of their own beside the bot ([release notes](release-notes/v0.2.0.md)). **Not tagged or deployed yet:** both come after staging's rehearsal of the release pull request's merge commit (Next, 1). Before it, `v0.1.0` (2026-11-02, on `0f6c444`; [release notes](release-notes/v0.1.0.md)) | [CHANGELOG.md](../CHANGELOG.md), `git tag` |
| Its pre-releases | `v0.2.0-alpha.1` … `v0.2.0-alpha.5` ([the table](releasing.md#current-release-and-the-cycle)); the last, on `72ab473`, is what prod runs, and its GitHub release isn't published | `git tag`, `gh release list` |
| The next cycle | not open: every `package.json` reads `0.2.0` (all ten) until the owner asks for step C, which opens `0.3.0`; its scope is theirs to choose | the manifests, [releasing.md](releasing.md#the-procedure-release-vxyz) |

## Hosts

All on the owner's PC.

| Host | Now | Read from |
|---|---|---|
| **prod** (`@BoardlessBot`) | `0.2.0-alpha.5` in two containers, deployed 2026-12-24 20:40 (Taipei): `boardless-bot:latest` and `boardless-ai:latest`, each also `:0.2.0-72ab473`, `:0.2.0-alpha.5` and `:candidate` (one image each, the ones staging built). The bot's `/health` 200: `version 0.2.0`, `revision 72ab473`, `node 24.22.2`, `appEnv prod`, schema 7 (no migration), `telegram: polling`, `ai` reachable with 3 profiles; the AI service's (18092): `status ok`, `appEnv prod`, both LLMs `ok`; 0 handler or Telegram errors, no table opened yet. Last backup: the nightly of 2026-12-24 04:00. `:previous` is `0.2.0-alpha.4` for both images, on the same schema: a rollback needs no backup, but takes `avalon.steady` away: its seats would be played by their fallback | `docker ps`, `docker images boardless-bot`, `docker images boardless-ai`, the boot log, `curl http://127.0.0.1:18090/health` (`lastBackup` too), `:18092/health` |
| **staging** (`@BoardlessTestBot`) | down, as between rehearsals: nothing answers on 18091. Its last game is `avalon.steady`'s live check below: version 3 of the other two players hasn't sat there yet. Last up on 2026-12-24, on alpha.5's two images, which its launcher built from `72ab473` and which it ran for nine seconds (20:40:00 to 20:40:09, Taipei): both booted, no game was played. Before that, from 15:17 the same day, on `8904a5c` for `avalon.steady`'s live check: one 阿瓦隆 game | `curl http://127.0.0.1:18091/health`, `docker events`, the images' labels, its database's `games` and `seats` |
| **dev** (`@BoardlessTestBot`) | not running: nothing answers on 8090. The owner's dev and staging take turns on the test bot | `curl http://localhost:8090/health` |

## Gates

| Gate | Now | Read from |
|---|---|---|
| `land check` | `PASS` on `main` at `2f36cf7` (tree `e00b06bb01`), 2026-12-25: build, typecheck, test (**1,332 passed** in 84 files), format:check, docs:check, the git guard's and the planner's tests, both images built and started. It is the gate of the owner's pull requests, and of `main` before each tag ([development.md](development.md#ci)) | its output |
| CI (`verify`) | **switched off** on GitHub since 2026-12-24, to save Actions minutes, until 2027-01-01 (Next, 4). Until then the owner runs `land check origin/<branch>` on another person's pull request. Once on, it runs for those and by hand, not for the owner's and not after a merge. The last run, **#121**, 2026-12-24: PR #86's merge (`027fcdb`), success | `gh workflow list --all`, `gh run list` |

## Switches (prod)

| Switch | Now | Read from |
|---|---|---|
| 誰是臥底's word generator | **on**: the local LLMs, `local-chat` at `192.168.1.10`, fallback `192.168.1.11`, a pool of 10 per category and difficulty; at boot 234 static pairs and 172 from the LLM (169 not dealt yet) | the boot banner of 2026-12-24 (`words`, `words: … static pairs`) |
| The external heartbeat | **off** (`HEARTBEAT_URL` unset): P7's H4–H5 deferred by the owner, 2026-11-02 | the boot banner (`heartbeat`) |
| Maintenance mode | **off** | `/health` (`maintenance`) |
| The invite gate (whitelist) | **off**, nobody blocked | the boot banner (`telegram`) |
| AI players | **on, `spy.steady@2`, `avalon.steady@1` and `werewolf.steady@2` offered**: the AI service runs beside the bot with its LLM (`.env.ai.production`: `local-chat` at `.152`, fallback `.149`, 15 s a call), so the host of any online table sees 🤖. At most 12 AI seats across the bot. 誰是臥底's first game with them, 2026-12-23: 10 answers, none failed; 狼人殺's, 2026-12-24: 51 answers, none failed; 阿瓦隆's not played yet. The owner's `/admin ai off` switches them off (in memory) | the bot's `/health` (`ai`), the AI service's boot banner (`llm`, `profiles`) and `/health` (`llms`) |
| The dev tools | **absent** in prod by two guards (`buildCore` doesn't build them, `loadConfig` refuses `DEV_FAKE_PLAYERS=true`) | the code, [AGENTS.md](../AGENTS.md#things-easy-to-get-wrong) |

## Next

1. **`v0.2.0`, once its pull request is merged** (the owner; [the commands](releasing.md#the-procedure-release-vxyz)):
   `land check main`, the rehearsal on staging, the tag, the GitHub release, the deploy. **The rehearsal holds version 3's
   live check,** not done yet: an online 狼人殺 and an online 誰是臥底 with 🤖 seats, a person asking one whether it is an AI
   ([the plan](../.tasks/analysis/20261103_restructure-and-ai-players/09_implementation-plan.md)'s §5, step 49).
2. **After the deploy:** prod's first 阿瓦隆 with AI seats, played and read (step 48); the 0.2.0 analysis's page
   republished from the owner's main account (step 47); `v0.2.0-alpha.5`'s GitHub release, a pre-release.
3. **Still open from 0.1.0:** online 阿瓦隆 and 狼人殺 with a table of people, and 20261002's Q6 confirmed in a real
   game; real role art (白痴 not drawn yet: `art/werewolf/roles/idiot/` is empty); the friends' check of their notes;
   P7's H6 and H9, after the release (H4–H5 deferred); 20261002's Q34–Q35 (the dev tools' choices).
4. **CI on again, from 2027-01-01** (the owner): `gh workflow enable ci.yml`, then one run by hand on `main`,
   `gh workflow run ci.yml --ref main`, since the workflow as it is now has never run on GitHub.
