# Boardless — docs

**Boardless / 免帶桌遊** (`@BoardlessBot`) is a Telegram bot for party and social-deduction board games — 阿瓦隆
(Avalon), 狼人殺 (Werewolf) and 誰是臥底 (Who's the Spy) — played in person or online, entirely in private chats.
The bot deals roles, keeps every secret, runs the votes, acts as the 主持人 and records statistics.

This folder is the **task-oriented guide** for running and developing the bot. The contributor rules, each with its why,
are in [`../AGENTS.md`](../AGENTS.md) and in each package's own `AGENTS.md`; Claude Code's notes are in
[`../CLAUDE.md`](../CLAUDE.md).

## Start here

| I want to… | Read |
|---|---|
| Run a bot of my own, for my friends | [the README](../README.md#run-your-own) |
| Set up the test bot, and build, test and try Boardless on my PC | [development.md](development.md) |
| Deploy to the Docker container, check it, roll back | [deployment.md](deployment.md) |
| Know every environment variable and its default | [configuration.md](configuration.md) |
| Add role pictures (角色圖) — a folder per role — or replace the placeholders | [role-art.md](role-art.md) (畫圖的人：[繁體中文](role-art.zh-TW.md)) |
| Build a new role: every place it has to go | [adding-a-role.md](adding-a-role.md) |
| Hand a new player one page (繁體中文): joining, the one message a game is played on, talking online, opening a table, what to do when stuck | [players.zh-TW.md](players.zh-TW.md) (玩家指南) |
| Host an Avalon table: the flow, the settings, who knows what | [games/avalon.md](games/avalon.md) |
| Host a Werewolf table: the night, the day, the house rules | [games/werewolf.md](games/werewolf.md) |
| Host a 誰是臥底 table: the words, the rounds, the vote, the 白板 | [games/spy.md](games/spy.md) |
| Play a test table alone (fake players) | [development.md](development.md#playing-a-test-table) |
| Run the tests, or know what GitHub checks | [development.md](development.md#tests) |
| Know what is true now: the release, what runs where, what comes next | [status.md](status.md) |
| Cut a release, or know what a tag means | [releasing.md](releasing.md) |
| Know how the project got to `v0.3.0`, phase by phase | [history.md](history.md) |

## Where the project is

What is true now — the current release, what runs in prod and staging, the gates, the switches, what comes next — is
on one page, **[status.md](status.md)**, each fact with where it was read. How the project got to `v0.3.0`, phase by
phase: [history.md](history.md). Since then the releases below, [`../CHANGELOG.md`](../CHANGELOG.md) and the pull requests
tell it.

## Releases

Newest first; per-change detail is in [`../CHANGELOG.md`](../CHANGELOG.md).

- [**v0.3.3**](release-notes/v0.3.3.md) — 2026-12-30, one tap lets a friend in: the bot asks its owner about somebody new, and
  `/whitelist` lists who is waiting; a README for running a bot of your own.
- [**v0.3.2**](release-notes/v0.3.2.md) — 2026-12-28, two small fixes: in 狼人殺 the 預言家 can't check the same player twice, and
  at a full table 🤖 +1 reads 🤖 已滿; both images run Node 24.24.0.
- [**v0.3.1**](release-notes/v0.3.1.md) — 2026-12-27, fixes for the AI players: they say 「對，我是 AI」 when somebody asks, and
  only then, and a wolf in 狼人殺 no longer names its teammates; `zod` updated for a security problem.
- [**v0.3.0**](release-notes/v0.3.0.md) — 2026-12-26, an easier chat: a game is one message, always the last one in the
  chat, from the deal to the result; short menus; 🎮 換遊戲 at the same table. It rolls up `v0.3.0-alpha.1` (🎮 and the menus,
  U1–U2), `-alpha.2` (誰是臥底's card, U3) and `-alpha.3` (all three games', U4–U6).
- [**v0.2.0**](release-notes/v0.2.0.md) — 2026-12-25, AI players: the host of an online table seats 🤖 in 阿瓦隆,
  狼人殺 and 誰是臥底, played by a service of its own on the owner's local LLMs. It rolls up `v0.2.0-alpha.1` (the
  restructure, N1–N5), `-alpha.2` (AI seats, N6–N7), `-alpha.3` (誰是臥底's LLM player), `-alpha.4` (狼人殺's) and
  `-alpha.5` (阿瓦隆's).
- [**v0.1.0**](release-notes/v0.1.0.md) — 2026-11-02, the first release: 阿瓦隆, 狼人殺 and 誰是臥底, in person or
  online, with statistics, role pictures and the operations to run it. The whole plan (P0–P7); it rolls up the
  pre-releases `v0.1.0-alpha.1` (Avalon, P2), `-alpha.2` (Avalon complete, P3), `-alpha.3` (Werewolf, P4), `-alpha.4`
  (Werewolf complete, P5), `-alpha.5` (the role pictures, between P5 and P6) and `-alpha.6` (誰是臥底, P6).

Each tagged build can be redeployed by name ([deployment](deployment.md#deploy-a-tagged-build-by-name)). How versions,
tags and releases work, and how one is cut: [releasing.md](releasing.md).

## The one thing to internalise

**A secret reaches a chat only through what that seat may see.** Roles, quest cards, night actions and words live in
each player's private chat and nowhere else; every message is rendered from a per-seat view, never from the raw game
state, and a game's card says nothing a neighbour may not read — a seat's own secret is in its 👁 popup, never in a
message's text. Around that: identity is the Telegram user id, never a typed name, and a bot token never leaves its
git-ignored env file.
