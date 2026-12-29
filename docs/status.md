# Status

**Last checked 2026-12-28**, on `main` at `7b66573` (PR #131's merge), tagged `v0.3.2`; prod runs it since 13:37 (Taipei) that
day. The one page that says what is true now: the release, what runs where, the
gates, the switches, what comes next and what may come later. Each fact says where it was read, so it can be read again.
The pull request that changes one of them updates this page; nothing else repeats what is here. How the project got to
`v0.3.0`: [history.md](history.md).

## Release

| | Now | Read from |
|---|---|---|
| Current release | **`v0.3.2`** (2026-12-28, on `7b66573`): in 狼人殺 the 預言家 can't check the same player twice, at a full table 🤖 +1 reads 🤖 已滿, and both images run Node 24.24.0 ([release notes](release-notes/v0.3.2.md)). Before it, `v0.3.1` (2026-12-27, on `123d47c`): the AI players say that they are AI when somebody asks, and only then, a wolf in 狼人殺 no longer names its teammates, and `zod` is updated for a security problem ([release notes](release-notes/v0.3.1.md)), `v0.3.0` (2026-12-26, on `31a7f03`): a game is one message, always the last one in the chat, in all three games; short menus; 🎮 換遊戲 ([release notes](release-notes/v0.3.0.md)), `v0.2.0` (2026-12-25, on `8064263`): AI players 🤖 at an online table, an LLM player for each of the three games, in a service of their own beside the bot ([release notes](release-notes/v0.2.0.md)), and `v0.1.0` (2026-11-02, on `0f6c444`; [release notes](release-notes/v0.1.0.md)) | `git tag`, `gh release list`, [CHANGELOG.md](../CHANGELOG.md) |
| Its pre-releases | none: it is a patch. `v0.3.0`'s: `v0.3.0-alpha.1` (2026-12-25, on `b14e812`), `v0.3.0-alpha.2` (2026-12-25, on `8840175`) and `v0.3.0-alpha.3` (2026-12-26, on `3701fe5`), all on GitHub ([the table](releasing.md#current-release-and-the-cycle)) | `git tag`, `gh release list` |
| The open cycle | none: every `package.json` reads `0.3.2` (all ten) until step C opens the next one | the manifests, [releasing.md](releasing.md#current-release-and-the-cycle) |

## Hosts

All on the owner's PC.

| Host | Now | Read from |
|---|---|---|
| **prod** (`@BoardlessBot`) | `v0.3.2` in two containers, the bot's and the AI service's, the images rehearsed on staging, deployed 2026-12-28 13:37 (Taipei). The bot's `/health` 200: `version 0.3.2`, `revision 7b66573`, `node 24.24.0`, `appEnv prod`, schema 7 (no migration), `telegram: polling`, `ai` reachable with 3 profiles; the AI service's (18092): `status ok`, the same version and revision, `appEnv prod`, both LLM servers `ok`; 0 handler or Telegram errors, and nobody had used it yet when read a minute after the deploy. Last backup: the nightly of 2026-12-28 04:00. The version before, `v0.3.1`, is on the same schema: a rollback needs no backup | `curl http://127.0.0.1:18090/health` (`lastBackup` too), `:18092/health`, the boot banner |
| **staging** (`@BoardlessTestBot`) | the branch of the pull request being tried, or of the last one (`revision` says which), with the owner's dev tools on. `v0.3.2` was rehearsed there on 2026-12-28 by one person: 狼人殺 in person as the seer, with eight fake players, and an online 誰是臥底 with five AI players, each to its end; 🤖 已滿 at a table of twelve; 64 AI answers, 0 failed, 0 handler or Telegram errors (PR #131's comment) | `curl http://127.0.0.1:18091/health`, `docker logs boardless-staging-boardless-bot-1`, `logs/staging/` |

## Gates

| Gate | Now | Read from |
|---|---|---|
| `land check` | `PASS` on `main` at `7b66573` (tree `5b13374923`), 2026-12-28: build, typecheck, test, format:check, docs:check, the git guard's and the planner's tests, both images built and started. **1,736 tests** pass. It is the gate of the owner's pull requests, and of `main` before each tag ([development.md](development.md#ci)) | its output |
| CI (`verify`) | **switched off** on GitHub since 2026-12-24, to save Actions minutes, until 2027-01-01 (under Next). Until then the owner runs `land check origin/<branch>` on another person's pull request. Once on, it runs for those and by hand, not for the owner's and not after a merge. The last run, **#121**, 2026-12-24: PR #86's merge (`027fcdb`), success | `gh workflow list --all`, `gh run list` |

## Switches (prod)

| Switch | Now | Read from |
|---|---|---|
| 誰是臥底's word generator | **on**: the two local LLM servers that `.env.production` names (both answered at the boot of 2026-12-28 13:37), a pool of 10 per category and difficulty; at boot 234 static pairs and 172 from the LLM (169 not dealt yet) | the boot banner of 2026-12-28 (`words`, `words: … static pairs`), the AI service's `/health` (`llms`) |
| The external heartbeat | **off** (`HEARTBEAT_URL` unset): P7's H4–H5 deferred by the owner, 2026-11-02 | the boot banner (`heartbeat`) |
| Maintenance mode | **off** | `/health` (`maintenance`) |
| The invite gate (whitelist) | **off**, nobody blocked | the boot banner (`telegram`) |
| AI players | **on, `spy.steady@4`, `avalon.steady@2` and `werewolf.steady@5` offered**: the AI service runs beside the bot with its LLM (`.env.ai.production`: the same two servers, 15 s a call), so the host of any online table sees 🤖. At most 12 AI seats across the bot. 誰是臥底's first game with them, 2026-12-23: 10 answers, none failed; 狼人殺's, 2026-12-24: 51 answers, none failed (both with version 2); 阿瓦隆's, 2026-12-25: 37 answers, none failed. The owner's `/admin ai off` switches them off (in memory) | the bot's `/health` (`ai`), the AI service's boot banner (`llm`, `profiles`) and `/health` (`llms`) |
| The dev tools | **absent** in prod by two guards (`buildCore` doesn't build them, `loadConfig` refuses `DEV_FAKE_PLAYERS=true`); on in staging, for the owner only | the code, [AGENTS.md](../AGENTS.md#things-easy-to-get-wrong), [`docker-compose.staging.yml`](../docker-compose.staging.yml) |

## Next

One line each; a line goes when it is done.

1. **An evening with friends** (the owner) on `@BoardlessBot`, in person and online, somebody on Android:
   [what to look at](#the-evening-with-friends). What they trip over goes in a `v0.3.3`.
2. **A picture for 白痴**, the one role without any (`art/werewolf/roles/idiot/`).
3. **CI on again, from 2027-01-01** (the owner): `gh workflow enable ci.yml`, then one run by hand on `main`,
   `gh workflow run ci.yml --ref main`, since the workflow as it is now has never run on GitHub.
4. **The repository public:** CI on every pull request first; then the owner publishes a copy whose history leaves the
   old plans out, and switches on GitHub's private vulnerability reporting there, which `SECURITY.md` points to.
5. **The bot invite-only before that** (the owner): the friends approved, then the switch
   ([how](deployment.md#invite-only)). The test bot too: both env files still say `WHITELIST_ENABLED=false`.

## The evening with friends

- On Android: does a button move away under a finger while the others talk? Does anybody ask what to do next? Does a phone
  ring at night, in person, when it shouldn't?
- Not played yet: 阿瓦隆 and 狼人殺 online with a table of people, and several people at one table with AI players.
- Tested by code only, as far as anybody noted: in 狼人殺, somebody leaves in the middle of a game and the host takes the
  seat out ([⋯ → 🚪](games/werewolf.md#when-something-goes-wrong)).
- Would the friends play 狼人殺 by [its default house rules](games/werewolf.md#settings-️)?
- Give [the players' page](players.zh-TW.md) to somebody who has never played: is it enough?
- Afterwards, `metrics.telegramErrorKinds` in prod's `/health`: a 403 is a player who has blocked the bot.

## Later

Ideas, in no order, promised to nobody. One that gets a date moves to Next.

- **More games:** 一夜終極狼人, Spyfall, The Chameleon, 海龜湯, Codenames, Coup.
- **More roles** ([how](adding-a-role.md)): 狼人殺's 隱狼, 石像鬼, 攝夢人, 丘比特 and the other reserved ones, 阿瓦隆's two
  蘭斯洛特; and 阿瓦隆's variant in which the leader also chooses the quest.
- **Around the table:** a QR code for the invite link; somebody else taking over a seat in the middle of a game; spectators;
  the host approving who joins an online table.
- **AI players:** an answer to a person between turns (today only at their own turn); in 阿瓦隆, evil partners who talk while
  the Assassin chooses.
- **Beyond private chats:** a group that mirrors a table; a board as a Telegram Mini App.
- **The card as a [Telegram widget](https://core.telegram.org/bots/widgets),** a real panel in the chat, if Telegram allows them
  again. It has refused every ordinary bot's since 2026-11-13, after security holes, whatever that page says (tried 2026-12-28:
  `INPUT_MEDIA_WIDGET_NOT_ALLOWED`). News of it: [the issue at Telegram](https://github.com/tdlib/telegram-bot-api/issues/947).
- **For players:** hints in somebody's first games; notes on a seat (never in the event log); achievements; a
  leaderboard for one trip; `/forgetme`; in `/stats`, how often you win with a friend and against them, and the word pairs
  you liked in 誰是臥底.
- **For the owner:** in `/whitelist`, who has knocked, with a button that lets them in; how balanced each preset is (the
  data is recorded, nothing shows it); a script that replays a game from its log.
- **Tidying up:** `/role` out of the menu, since 👁 is on every card; Telegram's `file_id`s kept across a restart, once there
  are many pictures.
- **Running it:** the external heartbeat (built, off until `HEARTBEAT_URL` is set); this repo's two Docker networks pinned to
  a range of their own ([why](deployment.md#both-llm-servers-look-down-but-this-pc-reaches-them)); role pictures in Git LFS;
  TLS to the LLM servers.
