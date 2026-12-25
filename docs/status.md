# Status

**Last checked 2026-12-25**, on `main` at `a589517` (PR #99's merge); prod runs `8064263`, tagged `v0.2.0`, since
01:59 (Taipei) that day. The one page that says what is true
now: the release, what runs where, the gates, the switches and what comes next. Each fact says where it was read, so it
can be read again. A release, a deploy or a phase's merge updates this page in the same pull request, and a phase adds
its own section to [history.md](history.md); nothing else repeats what is here. How the project got here:
[history.md](history.md). Each design's own status: [the analysis index](../.tasks/analysis/README.md).

## Release

| | Now | Read from |
|---|---|---|
| Current release | **`v0.2.0`** (2026-12-25, on `8064263`): AI players 🤖 at an online table, an LLM player for each of the three games, in a service of their own beside the bot ([release notes](release-notes/v0.2.0.md)). Before it, `v0.1.0` (2026-11-02, on `0f6c444`; [release notes](release-notes/v0.1.0.md)) | `git tag`, `gh release list`, [CHANGELOG.md](../CHANGELOG.md) |
| Its pre-releases | `v0.2.0-alpha.1` … `v0.2.0-alpha.5` ([the table](releasing.md#current-release-and-the-cycle)); the last has no GitHub release | `git tag`, `gh release list` |
| The open cycle | **`0.3.0`**, opened 2026-12-25 (step C): every `package.json` reads `0.3.0` (all ten); no tag yet; its scope is an easier chat (Next, 1) | the manifests, [releasing.md](releasing.md#current-release-and-the-cycle) |

## Hosts

All on the owner's PC.

| Host | Now | Read from |
|---|---|---|
| **prod** (`@BoardlessBot`) | `0.2.0` in two containers, deployed 2026-12-25 01:59 (Taipei): `boardless-bot:latest` and `boardless-ai:latest`, each also `:0.2.0`, `:0.2.0-8064263` and `:candidate` (one image each, the ones rehearsed on staging). The bot's `/health` 200: `version 0.2.0`, `revision 8064263`, `node 24.22.2`, `appEnv prod`, schema 7 (no migration), `telegram: polling`, `ai` reachable with 3 profiles; the AI service's (18092): `status ok`, `appEnv prod`, both LLMs `ok`; 0 handler or Telegram errors after its first game, a 阿瓦隆. Last backup: the nightly of 2026-12-24 04:00. `:previous` is `0.2.0-alpha.5` for both images, on the same schema: a rollback needs no backup, but `spy.steady` and `werewolf.steady` go back to version 2 | `docker ps`, `docker images boardless-bot`, `docker images boardless-ai`, the boot log, `curl http://127.0.0.1:18090/health` (`lastBackup` too), `:18092/health` |
| **staging** (`@BoardlessTestBot`) | down, as between rehearsals: nothing answers on 18091. Last up on 2026-12-25 from 01:25 (Taipei), on `v0.2.0`'s two images, for its rehearsal and version 3's live check: two games of 狼人殺 and two of 誰是臥底 ([the record](../.tasks/analysis/20261103_restructure-and-ai-players/records/n8-steady-v3-live-check.md)) | `curl http://127.0.0.1:18091/health`, its containers' logs before they were removed |
| **dev** (`@BoardlessTestBot`) | not running: nothing answers on 8090. The owner's dev and staging take turns on the test bot | `curl http://localhost:8090/health` |

## Gates

| Gate | Now | Read from |
|---|---|---|
| `land check` | `PASS` on `main`'s tree at `7ca0393` (`8f6ac71335`, run on PR #94's branch before its merge), 2026-12-25: build, typecheck, test (**1,332 passed** in 84 files), format:check, docs:check, the git guard's and the planner's tests, both images built and started. It is the gate of the owner's pull requests, and of `main` before each tag ([development.md](development.md#ci)) | its output |
| CI (`verify`) | **switched off** on GitHub since 2026-12-24, to save Actions minutes, until 2027-01-01 (Next, 5). Until then the owner runs `land check origin/<branch>` on another person's pull request. Once on, it runs for those and by hand, not for the owner's and not after a merge. The last run, **#121**, 2026-12-24: PR #86's merge (`027fcdb`), success | `gh workflow list --all`, `gh run list` |

## Switches (prod)

| Switch | Now | Read from |
|---|---|---|
| 誰是臥底's word generator | **on**: the local LLMs, `local-chat` at `192.168.1.10`, fallback `192.168.1.11`, a pool of 10 per category and difficulty; at boot 234 static pairs and 172 from the LLM (169 not dealt yet) | the boot banner of 2026-12-25 (`words`, `words: … static pairs`) |
| The external heartbeat | **off** (`HEARTBEAT_URL` unset): P7's H4–H5 deferred by the owner, 2026-11-02 | the boot banner (`heartbeat`) |
| Maintenance mode | **off** | `/health` (`maintenance`) |
| The invite gate (whitelist) | **off**, nobody blocked | the boot banner (`telegram`) |
| AI players | **on, `spy.steady@3`, `avalon.steady@1` and `werewolf.steady@3` offered**: the AI service runs beside the bot with its LLM (`.env.ai.production`: `local-chat` at `.152`, fallback `.149`, 15 s a call), so the host of any online table sees 🤖. At most 12 AI seats across the bot. 誰是臥底's first game with them, 2026-12-23: 10 answers, none failed; 狼人殺's, 2026-12-24: 51 answers, none failed (both with version 2); 阿瓦隆's, 2026-12-25: 37 answers, none failed. The owner's `/admin ai off` switches them off (in memory) | the bot's `/health` (`ai`), the AI service's boot banner (`llm`, `profiles`) and `/health` (`llms`) |
| The dev tools | **absent** in prod by two guards (`buildCore` doesn't build them, `loadConfig` refuses `DEV_FAKE_PLAYERS=true`) | the code, [AGENTS.md](../AGENTS.md#things-easy-to-get-wrong) |

## Next

1. **`0.3.0`, an easier chat** (the owner, 2026-12-25): phases U0–U7 of
   [its plan](../.tasks/analysis/20261225_chat-ux/05_implementation-plan.md). Done: U0, the phone check
   ([its record](../.tasks/analysis/20261225_chat-ux/records/u0-phone-check.md)), U1, 🎮 換遊戲, and U2, short menus (the
   owner's five minutes with both on the test bot to come). **Next: `v0.3.0-alpha.1`**, then U3, the card with 誰是臥底, which
   needs an answer to Q8 first.
   Not in it: 3 and 4 below, and [the first plan's later backlog](../.tasks/analysis/20261002_party-game-telegram-bot/12_implementation-plan.md#later-backlog).
2. **Two analysis pages** republished from the owner's main account, each to its own link: 0.2.0's (step 47 of
   [its plan](../.tasks/analysis/20261103_restructure-and-ai-players/09_implementation-plan.md)'s §5) and
   [the chat's](../.tasks/analysis/20261225_chat-ux/00_overview.md), whose published copy is from before Q1–Q7 were
   decided; `v0.2.0-alpha.5`'s GitHub release, a pre-release, if wanted.
3. **The AI players' next version:** a remark that names a seat and an AI, with no question in it, gets 「對，我是 AI」 too
   ([the record](../.tasks/analysis/20261103_restructure-and-ai-players/records/n8-steady-v3-live-check.md)); and a table of
   several people with AI players, not played yet.
4. **Still open from 0.1.0:** online 阿瓦隆 and 狼人殺 with a table of people, and 20261002's Q6 confirmed in a real
   game; real role art (白痴 not drawn yet: `art/werewolf/roles/idiot/` is empty); the friends' check of their notes;
   P7's H6 and H9, after the release (H4–H5 deferred); 20261002's Q34–Q35 (the dev tools' choices).
5. **CI on again, from 2027-01-01** (the owner): `gh workflow enable ci.yml`, then one run by hand on `main`,
   `gh workflow run ci.yml --ref main`, since the workflow as it is now has never run on GitHub.
