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
| Run the tests, or understand CI | [development.md](development.md#tests) |

## Where the project is

**P0 (foundations) is done:** the bot boots, answers `/start` and `/help` in 繁體中文 and English, keeps an
invite-only test bot with the owner's `/whitelist`, stores its users in SQLite, and runs in Docker with `/health`.
There are no games yet: P1 builds tables and the game framework, P2 the Avalon MVP.
[The plan](../.tasks/analysis/20261002_party-game-telegram-bot/12_implementation-plan.md) tracks every phase.

## Releases

Nothing has been released yet. The first release is **`v0.1.0`, the Avalon MVP** (P0–P2). Release notes will be
listed here, newest first. Per-change detail is in [`../CHANGELOG.md`](../CHANGELOG.md).

## Design analysis (rationale)

[`../.tasks/analysis/20261002_party-game-telegram-bot/`](../.tasks/analysis/20261002_party-game-telegram-bot/00_overview.md)
— read `00_overview.md` first; the architecture is `03`, the plan `12`, every decision `11 §2`.

## The one thing to internalise

**A secret reaches a chat only through what that seat may see.** Roles, quest cards, night actions and words live in
each player's private chat and nowhere else; from P1 every message is rendered from a per-seat view, never from the
raw game state. Around that: identity is the Telegram user id, never a typed name, and a bot token never leaves its
git-ignored `.env` file.
