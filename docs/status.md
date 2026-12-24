# Status

**Last checked 2026-12-25**, on `main` at `cdba055` (PR #90's merge: the AI players' version 3, not in
prod yet; prod runs `72ab473`, tagged `v0.2.0-alpha.5`). The one page that says what is true
now: the release, what runs where, the gates, the switches and what comes next. Each fact says where it was read, so it
can be read again. A release, a deploy or a phase's merge updates this page in the same pull request, and a phase adds
its own section to [history.md](history.md); nothing else repeats what is here. How the project got here:
[history.md](history.md). Each design's own status: [the analysis index](../.tasks/analysis/README.md).

## Release

| | Now | Read from |
|---|---|---|
| Current release | **`v0.1.0`** (2026-11-02, on `0f6c444`): 阿瓦隆, 狼人殺 and 誰是臥底, in person or online, with statistics, role pictures, staging and the operations to run it ([release notes](release-notes/v0.1.0.md)) | `git tag`, [CHANGELOG.md](../CHANGELOG.md) |
| The open cycle | **`0.2.0`**, opened 2026-11-03 (PR #36): every `package.json` reads `0.2.0` (all ten, `packages/ai-protocol` since N6a, `apps/ai` since N7). It restructures the repository for two contributors ([CONTRIBUTING.md](../CONTRIBUTING.md); the owner builds alone since 2026-12-02), then adds **AI players** in their own service, `apps/ai` ([the plan](../.tasks/analysis/20261103_restructure-and-ai-players/09_implementation-plan.md), phases N6–N8) | the manifests |
| Its last pre-release | **`v0.2.0-alpha.5`** (2026-12-24, on `72ab473`; its GitHub release not published yet): 阿瓦隆's first LLM player, `avalon.steady` version 1, in prod — N8's last game — and a log that no longer names an AI Assassin (PR #86). Before it, `v0.2.0-alpha.4` (2026-12-24, on `e7d3719`): 狼人殺's, `werewolf.steady` version 2, and logs that no longer tell an AI seat's role (PR #80); `v0.2.0-alpha.3` (2026-12-23, on `d5187cb`): 誰是臥底's, `spy.steady` version 2, N8's first game; `v0.2.0-alpha.2` (2026-12-07, on `835a11e`): AI seats end to end, N6–N7; `v0.2.0-alpha.1` (2026-11-04, on `150b22f`): the restructure, N1–N5 | `git tag`, `gh release list`, [releasing.md](releasing.md#current-release-and-the-cycle) |
| The next tag | **`v0.2.0`**, whose condition is met now that N8's three games are in prod. The owner's choice: before it, the other two LLM players say they are AI when asked: merged (version 3, PR #90), and their live check comes in the release's rehearsal (the plan's §5 step 49) | [releasing.md](releasing.md#current-release-and-the-cycle) |

## Hosts

All on the owner's PC.

| Host | Now | Read from |
|---|---|---|
| **prod** (`@BoardlessBot`) | `0.2.0-alpha.5` in two containers, deployed 2026-12-24 20:40 (Taipei): `boardless-bot:latest` and `boardless-ai:latest`, each also `:0.2.0-72ab473`, `:0.2.0-alpha.5` and `:candidate` (one image each, the ones staging built). The bot's `/health` 200: `version 0.2.0`, `revision 72ab473`, `node 24.22.2`, `appEnv prod`, schema 7 (no migration), `telegram: polling`, `ai` reachable with 3 profiles; the AI service's (18092): `status ok`, `appEnv prod`, both LLMs `ok`; 0 handler or Telegram errors, no table opened yet. Last backup: the nightly of 2026-12-24 04:00. `:previous` is `0.2.0-alpha.4` for both images, on the same schema: a rollback needs no backup, but takes `avalon.steady` away: its seats would be played by their fallback | `docker ps`, `docker images boardless-bot`, `docker images boardless-ai`, the boot log, `curl http://127.0.0.1:18090/health` (`lastBackup` too), `:18092/health` |
| **staging** (`@BoardlessTestBot`) | down, as between rehearsals: nothing answers on 18091. Last up on 2026-12-24, on alpha.5's two images, which its launcher built from `72ab473` and which it ran for nine seconds (20:40:00 to 20:40:09, Taipei): both booted, no game was played. Before that, from 15:17 the same day, on `8904a5c` for `avalon.steady`'s live check: one 阿瓦隆 game | `curl http://127.0.0.1:18091/health`, `docker events`, the images' labels |
| **dev** (`@BoardlessTestBot`) | not running: nothing answers on 8090. The owner's dev and staging take turns on the test bot | `curl http://localhost:8090/health` |

## Gates

| Gate | Now | Read from |
|---|---|---|
| `land check` | `PASS` on `main`'s tree at `cdba055` (`6478730d9a`, run on PR #90's branch before its merge), 2026-12-25: build, typecheck, test (**1,332 passed** in 84 files), format:check, docs:check, the git guard's and the planner's tests, both images built and started. It is the gate of the owner's pull requests, and of `main` before each tag ([development.md](development.md#ci)) | its output |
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
   **`spy.steady` lists `prod`** (PR #76), and **`v0.2.0-alpha.3` is in prod** (2026-12-23): its first game there
   the same evening, the owner and five `spy.steady` seats, 10 answers, none failed. **N8's second game is built**
   (`feat/ai-werewolf-llm`, 2026-12-23): `werewolf.steady`, 狼人殺's LLM player, in dev and staging
   ([the records](../.tasks/analysis/20261103_restructure-and-ai-players/records/n8-werewolf-arena.md)): clean and a
   better good player, but a speech's p95 past 9 s and its wolf exiled more often than the baseline's, so Q86 isn't
   cleared yet. Merged as PR #78; **its second round is built** (`feat/ai-werewolf-steady-v2`, version 2,
   [the records](../.tasks/analysis/20261103_restructure-and-ai-players/records/n8-werewolf-steady-v2.md)): clean, its
   speeches in time (p95 6.3–6.8 s), a vote at twelve seats and the badge at the edge, a better good player whose side
   wins more; its wolf's side wins more than the baseline's but its wolves are exiled more (49.5% against 33.3%).
   Merged as PR #79. **Its live check on staging** (2026-12-24, three games, 150 answers, none failed) found that the
   logs told the AI seats' roles by their times, tokens and who was asked; fixed on `fix/ai-log-role-tells`
   (PR #80). The owner read Q86 as cleared the same day, and **the live check passed on staging** on a game with the fix
   ([the record](../.tasks/analysis/20261103_restructure-and-ai-players/records/n8-werewolf-steady-v2-live-check.md)).
   **`werewolf.steady` lists `prod`** (PR #82), and **`v0.2.0-alpha.4` is in prod** (2026-12-24), with PR #80's log fix.
   **Its first 狼人殺 there** the same morning, the owner and eight `werewolf.steady` seats: 51 answers, none failed, no
   line that tells an AI seat's role. **N8's last game is built** (`feat/ai-avalon-llm`, 2026-12-24): `avalon.steady`,
   阿瓦隆's LLM player, in dev and staging ([the records](../.tasks/analysis/20261103_restructure-and-ai-players/records/n8-avalon-arena.md)): clean, and
   better than the baseline on each side at the same tables; in time at seven seats, and at ten in two runs of three (a
   leader's p95 11.1 s in the slow one, why isn't known). **Its live check passed on staging** the same day, on the
   branch's build: one game at eight seats, no LLM answer failed or late
   ([the record](../.tasks/analysis/20261103_restructure-and-ai-players/records/n8-avalon-live-check.md)). Merged as
   PR #86. The owner read Q86 as cleared the same day, and **`avalon.steady` lists `prod`**
   (PR #88): **`v0.2.0-alpha.5` is in prod** (2026-12-24), with PR #86's log fix (the Assassin's seat). Its GitHub release
   is still to be published, and its first 阿瓦隆 there to be played and read. **`werewolf.steady` and
   `spy.steady` say they are AI** when a person asks (`fix/ai-says-it-is-an-ai`, version 3,
   [the records](../.tasks/analysis/20261103_restructure-and-ai-players/records/n8-steady-v3.md)): the same players
   otherwise. Merged as PR #90 (2026-12-25), and the owner read Q86 as cleared for `werewolf.steady` 3 the same day.
   **Next:** version 3's live check on staging before the next deploy (the plan's §5 step 49); `v0.2.0` can come at any
   time.
2. **The guides** ([20261120's plan](../.tasks/analysis/20261120_agent-guides-and-git-grant/06_implementation-plan.md)):
   G0–G7 merged (PR #48–#59), G7 one guide a pull request, before N6b (20261120 Q13); V, the
   verification, merged (PR #60), the 200K try in it; the two stale lines it found fixed (PR #61, 2026-11-27).
   **Done.**
3. **Still open from 0.1.0:** online 阿瓦隆 and 狼人殺 with a table of people, and 20261002's Q6 confirmed in a real
   game; real role art (白痴 not drawn yet: `art/werewolf/roles/idiot/` is empty); the friends' check of their notes;
   P7's H6 and H9, after the release (H4–H5 deferred); 20261002's Q34–Q35 (the dev tools' choices).
4. **CI on again, from 2027-01-01** (the owner): `gh workflow enable ci.yml`, then one run by hand on `main`,
   `gh workflow run ci.yml --ref main`, since the workflow as it is now has never run on GitHub.
