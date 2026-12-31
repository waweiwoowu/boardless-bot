# Releasing

How versions, tags and releases work, and the procedure for cutting one. **The owner cuts releases and deploys**
(Q77); anyone may prepare one. An agent asked for **`release vX.Y.Z`** follows the procedure below under the standing
grant ([`AGENTS.md`, "Git workflow"](../AGENTS.md#git-workflow)): it makes the file edits on `chore/release-vX.Y.Z`,
commits and checks them, pushes that branch and opens its pull request. The merge, the tag, the GitHub release and the
deploy stay the owner's.

## Versions and tags

- **SemVer with one shared version string:** the root `package.json` and every workspace `package.json` carry the same
  `version`. A cycle's PR (step C below) sets it to the next minor, and it stays there through that cycle's
  pre-releases. A patch (`v0.3.1`) has no cycle: its release commit sets it.
- **Releases are tags `vX.Y.Z`** on a `main` merge commit.
- **Pre-releases** are numbered from `.1` (never a bare `-alpha`): `-alpha.N` is a build of the cycle worth deploying
  and going back to, tested by the owner and invited friends; `-beta.N` shares the finished cycle more widely (a trip, a
  bigger game night); `-rc.N` is a release candidate. They sort **below** the final (`0.1.0-alpha.1 < 0.1.0-beta.1 <
  0.1.0-rc.1 < 0.1.0`), are tagged directly on a `main` merge commit, and **don't** bump `version` or close
  `[Unreleased]`.
- **One root [`CHANGELOG.md`](../CHANGELOG.md)** ([Keep a Changelog](https://keepachangelog.com)): every PR adds to
  `[Unreleased]`, under `### Added`, `Changed`, `Removed`, `Fixed` or `Security`.
- **Each tagged build keeps its name as an image** (`boardless-bot:0.1.0-alpha.4`), so it can be redeployed by name
  ([deployment](deployment.md#deploy-a-tagged-build-by-name)).

## Current release and the cycle

Which release is current, the open cycle and what runs in prod: **[status.md](status.md)**, which a release's step 6
updates. The tables record each cycle's tags. No cycle is open after `0.3.3` until step C opens the next one.

**`v0.3.3`** is a patch on `0.3.2`, so it has one tag: one tap lets a friend into an invite-only bot (2026-12-30,
[release notes](release-notes/v0.3.3.md)), after a staging rehearsal of both images; tagged 2026-12-30 on `871572c`, in prod.

**`v0.3.2`** is a patch on `0.3.1`, so it has one tag: two small fixes and Node 24.24.0 (2026-12-28,
[release notes](release-notes/v0.3.2.md)), after a staging rehearsal of both images; tagged 2026-12-28 on `62115e1`.

**`v0.3.1`** is a patch on `0.3.0`, so it has one tag: fixes for the AI players (2026-12-27,
[release notes](release-notes/v0.3.1.md)), after a staging rehearsal of both images; tagged 2026-12-27 on `581574c`.

`0.3.0`'s tags. It was opened on 2026-12-25 (step C, PR #95), every `package.json` reading `0.3.0` through its
pre-releases; its scope was an easier chat:

| Tag | Milestone | Plan phase |
|---|---|---|
| `v0.3.0-alpha.1` | Change the game, short menus | U1–U2 (tagged 2026-12-25 on `c9545c3`) |
| `v0.3.0-alpha.2` | The game as one card, 誰是臥底 | U3 (tagged 2026-12-25 on `d6a819b`) |
| `v0.3.0-alpha.3` | The card in all three games, from the start to the result | U4–U6 (tagged 2026-12-26 on `3765ac9`) |
| `v0.3.0` | The players' guide, and fixes for what the owner ran into while playing (2026-12-26, [release notes](release-notes/v0.3.0.md)), after a staging rehearsal of both images; the evening with friends comes after it | U7 (tagged 2026-12-26 on `d993666`) |

`0.2.0`'s tags. It was opened on 2026-11-03 (step C, PR #36), every `package.json` reading `0.2.0` through its
pre-releases (Q80):

| Tag | Milestone | Plan phase |
|---|---|---|
| `v0.2.0-alpha.1` | The restructure: the console retired, the guides, the layout, the split, the views and the LLM package — nothing a player sees | N1–N5 (tagged 2026-11-04 on `2300eb9`) |
| `v0.2.0-alpha.2` | AI seats end to end: the contract, the bot's AI side, the AI service with its baseline players (dev and staging only) | N6–N7 (tagged 2026-12-07 on `b5e1fea`) |
| `v0.2.0-alpha.3`… | The first LLM player in prod (誰是臥底), then one alpha per game | N8 (alpha.3, 誰是臥底, tagged 2026-12-23 on `e638993`; alpha.4, 狼人殺, 2026-12-24 on `c969aff`; alpha.5, 阿瓦隆, 2026-12-24 on `4059b9d`) |
| `v0.2.0` | AI players in all three games (2026-12-25, [release notes](release-notes/v0.2.0.md)), after a staging rehearsal of both images with four online games, the owner and AI players | after N8 (tagged 2026-12-25 on `2cc1cd3`) |

`0.1.0`'s tags, for the record — the whole first plan, P0–P7 (the owner's decision, 2026-10-03), with a pre-release at
the end of each phase from P2:

| Tag | Milestone | Plan phase |
|---|---|---|
| `v0.1.0-alpha.1` | Avalon in person: the friends' test | P2 |
| `v0.1.0-alpha.2` | Avalon complete: Lady of the Lake, online mode, history and stats | P3 |
| `v0.1.0-alpha.3` | Werewolf core, the bot as 主持人 | P4 |
| `v0.1.0-alpha.4` | Werewolf full: sheriff, self-destruct, advanced roles | P5 |
| `v0.1.0-alpha.5` | Role pictures (a folder per role), with the review's and the live checks' fixes and the owner's dev tools since alpha.4 | — (between P5 and P6; tagged by the owner on `869ff8e`, 2026-10-13) |
| `v0.1.0-alpha.6` | Who's the Spy, static words then LLM word pairs | P6 |
| `v0.1.0` | Hardening, ops, docs: the first release (2026-11-02, [release notes](release-notes/v0.1.0.md)) | P7 |

No `-beta.N` or `-rc.N` came between P7 and `v0.1.0`: staging's rehearsal took the release candidate's place.

## The procedure (`release vX.Y.Z`)

Do the file updates in **A**, then write the deliverables in **B**.

**Pre-release variant** (`release v0.2.0-alpha.1`): a snapshot, not a release. Make **no file changes**. Check that
`main` is clean and green (A.1–A.2), then write only deliverables 4–5 and the post-merge commands (without the wait for
`main`'s run: A.2 saw it), marked as a GitHub *pre-release*, and tag the image with the pre-release name so it can be
redeployed by name (`docker tag boardless-bot:<version>-<sha> boardless-bot:0.2.0-alpha.1`, and `boardless-ai` the
same). Once it is deployed, the next pull request updates [status.md](status.md) (the pre-release, what prod runs).

**A. Update the files.**

1. **Check live git state and scope:** `git branch --show-current`, `git status`, `git log --oneline -n 20`,
   `git tag --sort=-creatordate`. Find the previous stable tag (for `v0.1.0` there was none: the scope was the whole
   history). The release commit belongs on a short-lived `chore/release-vX.Y.Z` branch off an up-to-date `main`. Flag
   unrelated uncommitted work instead of folding it in. Use today's date (`YYYY-MM-DD`, Taipei).
2. **Verify it's green:** CI's run of `main`'s newest commit, which checks everything
   ([development.md](development.md#ci)): `gh run list --workflow ci.yml --branch main --limit 1`. A red run **blocks**
   the release — report the failure and stop.
3. **Close `CHANGELOG.md`:** a new empty `## [Unreleased]` above a new `## [X.Y.Z] - YYYY-MM-DD`, with everything that
   was under `[Unreleased]` moved beneath it (keep the `### Added/Changed/Fixed/Removed/…` subsections; don't rewrite
   history). Replace the `[Unreleased]` lead note with a headline paragraph: what the cycle delivered, the pre-release
   tags it rolls up, and a link to the release notes.
4. **Versions:** every `package.json` must read `X.Y.Z` (already true since step C opened the cycle; for a patch, set
   it in all of them). Bump only a file that lags; **never** bump to the next minor in the release commit.
5. **Release notes:** `docs/release-notes/vX.Y.Z.md` with operator-facing highlights — what's new by area (tables and
   lobby, each game, statistics, Telegram UX, ops); **upgrade/deploy notes** (SQLite `PRAGMA user_version` and the
   migrations it runs, new or renamed env vars against the `*.example` files, the Docker rebuild); known limitations;
   the pre-release tags rolled up. Link it from the "Releases" list in `docs/README.md` (newest first) and from the
   CHANGELOG headline.
6. **Rewrite every "current release" mention:** [status.md](status.md) (the new release becomes current, the next
   minor opens, every fact read again) and the tag tables of "Current release and the cycle" above. Then look for
   leftovers:
   `git grep -nE "v?[0-9]+\.[0-9]+\.[0-9]+(-(alpha|beta|rc)\.[0-9]+)?" -- "*.md" ":!references" ":!CHANGELOG.md" ":!docs/history.md" ":!docs/release-notes"`.
7. **Format and links:** `pnpm format:check` and `pnpm docs:check` again (step 3 made the cycle's entries history,
   and steps 5–6 added links).

**B. The deliverables** — five blocks, each in its own fenced code block, in this order:

1. The release commit message (`chore(release): vX.Y.Z`, with a summary body): the session commits with it, then runs
   the gate on the branch ([development.md](development.md#ci)).
2. The pull-request title for `chore/release-vX.Y.Z` → `main`.
3. The pull-request description, in the template's five parts: the summary, the release commit, the verification (that
   gate), what the deploy needs (step 5's upgrade notes), what is left (the post-merge steps below). Once the gate is
   green, the session pushes the branch and opens the pull request with 2 and 3.
4. The GitHub release title for `vX.Y.Z` (e.g. `v0.1.0 — Avalon on Telegram`).
5. The GitHub release notes, condensed from `docs/release-notes/vX.Y.Z.md`.

Then list the **post-merge commands**. Tag the release PR's **merge commit on `main`**, only after CI's run of it is
green and after a **rehearsal on staging** — the release image on `@BoardlessTestBot`, with a short game played end to
end ([deployment](deployment.md#rehearse-on-staging-first)):

```powershell
git switch main; git pull --ff-only origin main
$run = gh run list --workflow ci.yml --commit (git rev-parse HEAD) --json databaseId --jq '.[0].databaseId'
gh run watch $run --exit-status       # waits for CI on the merge commit; go on only when it is green
scripts\deploy\staging-up.bat         # builds boardless-bot and boardless-ai:candidate = :X.Y.Z-<sha> (no -dirty), runs them
# play a short game on @BoardlessTestBot, and an online one with AI seats; /stats; then:
docker compose -f docker-compose.staging.yml stop
git tag -a vX.Y.Z -m "vX.Y.Z"
git push origin vX.Y.Z
```

Publish the GitHub release (Draft a new release → the tag → paste 4 and 5), then deploy **the two images that
were rehearsed**, not a new build; both boot lines must read `X.Y.Z+<sha>` with no `-dirty`. Name both: with only the
bot's, `docker-up.bat` keeps the AI service that runs now. When prod's env files lack a setting of the release, it names
it and stops, with prod as it was ([deployment](deployment.md#deploy)).

```powershell
docker tag boardless-bot:X.Y.Z-<sha> boardless-bot:X.Y.Z
docker tag boardless-ai:X.Y.Z-<sha> boardless-ai:X.Y.Z
scripts\deploy\docker-up.bat X.Y.Z    # waits until healthy; both /health must show X.Y.Z and <sha>
# rollback, if needed:  scripts\deploy\docker-up.bat previous
```

Deploy **between game sessions**: a rules change can end games in flight
(`rulesVersion`, [the engine's guide](../packages/engine/AGENTS.md#the-decider)). End by saying which branch the
release commit is on and what is left to do.

**C. Post-tag step (open the next cycle)** — a separate, later PR (`chore/open-X.Y+1.0`), **only when asked**: bump
every `package.json` to the next minor, give `[Unreleased]` a one-line "heading for `X.Y+1.0`" note, and update
[status.md](status.md) and the new cycle's tag table above. The version then stays put through that cycle's
pre-releases.
