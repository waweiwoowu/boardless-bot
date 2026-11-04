# Boardless — docs

**Boardless / 免帶桌遊** (`@BoardlessBot`) is a Telegram bot for party and social-deduction board games — 阿瓦隆
(Avalon), 狼人殺 (Werewolf) and 誰是臥底 (Who's the Spy) — played in person or online, entirely in private chats.
The bot deals roles, keeps every secret, runs the votes, acts as the 主持人 and records statistics.

This folder is the **task-oriented guide** for running and developing the bot. For *why* things are the way they
are, read the design analysis; for the contributor rules, [`../AGENTS.md`](../AGENTS.md) (and
[`../CLAUDE.md`](../CLAUDE.md) for Claude Code).

## Start here

| I want to… | Read |
|---|---|
| Set up the test bot and run Boardless on my PC | [development.md](development.md) |
| Deploy to the Docker container, check it, roll back | [deployment.md](deployment.md) |
| Know every environment variable and its default | [configuration.md](configuration.md) |
| Add role pictures (角色圖) — a folder per role — or replace the placeholders | [role-art.md](role-art.md) (畫圖的人：[繁體中文](role-art.zh-TW.md)) |
| Hand a new player one page (繁體中文): joining, 👁, `/table`, the end, `/stats`, anti-peek | [players.zh-TW.md](players.zh-TW.md) (玩家指南) |
| Host an Avalon table: the flow, the settings, who knows what | [games/avalon.md](games/avalon.md) |
| Host a Werewolf table: the night, the day, the house rules | [games/werewolf.md](games/werewolf.md) |
| Host a 誰是臥底 table: the words, the rounds, the vote, the 白板 | [games/spy.md](games/spy.md) |
| Play a test table alone (fake players) | [development.md](development.md#playing-a-test-table) |
| Run the tests, or understand CI | [development.md](development.md#tests) |
| Cut a release, or know what a tag means | [releasing.md](releasing.md) |
| Know how the project got here, phase by phase | [history.md](history.md) |

## Where the project is

**`v0.1.0`**, the first release (2026-11-02), plays [阿瓦隆](games/avalon.md), [狼人殺](games/werewolf.md) and
[誰是臥底](games/spy.md), in person or online, entirely in private chats ([release notes](release-notes/v0.1.0.md)).
The **`0.2.0` cycle** restructures the repository for two contributors and adds AI players a host can seat at an online
table ([its plan](../.tasks/analysis/20261103_restructure-and-ai-players/09_implementation-plan.md)); prod runs its first
pre-release, `v0.2.0-alpha.1` (the restructure, nothing a player sees), since 2026-11-04. How the project got
here, phase by phase: [history.md](history.md).

## Releases

Newest first; per-change detail is in [`../CHANGELOG.md`](../CHANGELOG.md).

- [**v0.1.0**](release-notes/v0.1.0.md) — 2026-11-02, the first release: 阿瓦隆, 狼人殺 and 誰是臥底, in person or
  online, with statistics, role pictures and the operations to run it. The whole plan (P0–P7); it rolls up the
  pre-releases `v0.1.0-alpha.1` (Avalon, P2), `-alpha.2` (Avalon complete, P3), `-alpha.3` (Werewolf, P4), `-alpha.4`
  (Werewolf complete, P5), `-alpha.5` (the role pictures, between P5 and P6) and `-alpha.6` (誰是臥底, P6).

Each tagged build can be redeployed by name ([deployment](deployment.md#deploy-a-tagged-build-by-name)). How versions,
tags and releases work, and how one is cut: [releasing.md](releasing.md).

## Design analysis (rationale)

[`../.tasks/analysis/20261002_party-game-telegram-bot/`](../.tasks/analysis/20261002_party-game-telegram-bot/00_overview.md)
— read `00_overview.md` first; the architecture is `03`, the plan `12`, every decision `11 §2`.

## The one thing to internalise

**A secret reaches a chat only through what that seat may see.** Roles, quest cards, night actions and words live in
each player's private chat and nowhere else; every message is rendered from a per-seat view, never from the raw game
state, and what sits on a pinned board is public — a seat's own secret is in its 👁 popup, never in a message's
text. Around that:
identity is the Telegram user id, never a typed name, and a bot token never leaves its git-ignored `.env` file.
