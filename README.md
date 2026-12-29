# Boardless · 免帶桌遊

**Board games with friends, on your phones. The bot is the host.**

A Telegram bot for party and social-deduction games: **阿瓦隆** (Avalon), **狼人殺** (Werewolf) and **誰是臥底** (Who's the
Spy). It deals the roles, keeps every secret, runs the nights and the votes, and remembers who won. Nobody has to bring
the game, and nobody has to sit out to run it.

不用帶桌遊，拿手機就能和朋友玩，機器人當主持人。怎麼玩：[玩家指南](docs/players.zh-TW.md)

One of you sends `/new`, picks a game and gets a table with a four-digit code. The others send that code to the bot, and
you're all in. From then on the game is one message, always the last one in your chat with the bot. A vote in Avalon:

```
🗳️ Send this team?｜Round 2
🪑 You are #4

Quests ❌ ⏳ 2 3 3  Rejected 1/5
Last team 2, 3, 4: rejected
👍 2, 4  👎 1, 3, 5

👑 5 Ken named: 1 Ming, 4 you, 5 Ken

waiting for #3, #4, #5
[ ✅ Approve ]  [ ❌ Reject ]
[ 👁 Role ]  [ 📜 Record ]  [ ⋯ ]
```

And one in Who's the Spy, online, in 繁體中文, with what everybody said about their word:

```
🗳️ 投票：誰是臥底？｜第 1 輪
🪑 你是 6 號

1 Nova：很多人喜歡
2 大雄：跟生活很有關係
3 小美：有很多種
4 阿福：大家應該都看過
5 阿華：橘色的，兔子很愛
6 你：煮湯常常會放

等 5、6 號　⏰ 12:01:05
[ 1 Nova ]  [ 2 大雄 ]
[ 3 小美 ]  [ 4 阿福 ]
[ 5 阿華 ]  [ 🙅 棄票 ]
[ ✅ 確定 ]
[ 👁 身分 ]  [ 📜 紀錄 ]  [ ⋯ ]
```

- **Three games:** [Avalon](docs/games/avalon.md) for 5 to 10 people, [Werewolf](docs/games/werewolf.md) by the Chinese
  rules for 6 to 12, and [Who's the Spy](docs/games/spy.md) for 4 to 12. The host sets the roles, the house rules and
  the time limits.
- **In one room, or each at home.** In one room you talk, and the bot deals, counts and keeps the time. Online you write
  to each other at the table.
- **Secrets stay secret.** Your role is behind 👁, in a small window that closes when you tap OK, and never in a
  message. In one room everybody's screen looks the same, whatever their role.
- **Nobody gets stuck.** With time limits, the bot reminds whoever is slow, and then goes on without them. A game goes
  on when somebody leaves, when the host disappears, and when the bot restarts.
- **AI players:** online, the host can fill empty seats with 🤖. A language model on your own network plays them, and
  gets only what its seat may see.
- **繁體中文 or English,** for each person. Only the words of Who's the Spy are always Chinese.

## Run your own

[@BoardlessBot](https://t.me/BoardlessBot) is invite-only, for its owner's friends. For yours, run a bot of your own.
You need a computer that stays on, with Docker (Compose 2.24 or newer), but no domain and no open port.

1. Send `/newbot` to [@BotFather](https://t.me/BotFather), which gives you a token. Then send it `/setjoingroups` and
   turn groups off: Boardless plays in private chats only.
2. Clone this repository, copy `.env.production.example` to `.env.production`, and put the token in it.
3. Start the bot: `docker compose up -d --build --wait`. The first time takes a few minutes.
4. Press START in its chat. It tells you your Telegram id.
5. Put that id in `.env.production` as `OWNER_TELEGRAM_ID`, start the bot again as in step 3, and send it `/new`.

It's your bot now, and plays with nobody else. When a friend presses START, it gives them their id. They send it to you,
you send the bot `/whitelist 123456789`, and it tells them that they're in.

- **Fresh words and AI players need a language model** on your own network, on a server with an OpenAI-compatible API.
  Boardless was built with Qwen3 on vLLM. Name the server in `.env.production` for the words, and in
  `.env.ai.production`, a copy of its `.example`, for the AI players ([the settings](docs/configuration.md)). An
  address outside your network is refused. Without a model you play with the built-in words, and without 🤖.
- **Pictures of the roles** go in `art/`, in a folder per role ([how](docs/role-art.md)). Until then the cards are
  plain.
- **The clock** on the cards shows Taipei's time. For yours, change `TZ` in `docker-compose.yml`.
- **To update it,** `git pull` and start it again as in step 3, between two games. The
  [deployment guide](docs/deployment.md) has the backups, the way back to an older version, and a second bot to try
  changes on.

## What it keeps

All of it is in one SQLite file on your own computer, in a Docker volume, with a backup every night that is kept for two
weeks:

- **Of each person who wrote to it:** their Telegram id, name, username and language, the nickname they chose, when they
  first and last wrote, and whether you let them in.
- **Of each game:** who sat where, every move and the result. In Who's the Spy also what people typed (their
  descriptions, a blank's guess, a theme for the words) and who liked the words. That's how a game survives a restart,
  and what `/stats` and 📜 are made of.

What people write to each other at a table is passed on and not kept. The container's log has a line for each message to
the bot, with the sender's Telegram id and, outside a game, the text. It gives away no role and no word, and the next
update starts a new one. What the bot knows goes to Telegram and to your own language model, if you have one, and
nowhere else.

## For developers

TypeScript on Node 24, SQLite and Docker, in a pnpm workspace. `apps/` has the two processes, the bot and its AI
players, and `packages/` the games and what they share.

- **A game is a package of pure functions.** `decide` says what a move does, `evolve` applies it, and `view` is what one
  seat may see. The screens are made from views only, and the tests play random games to check that no view tells
  another seat's secret.
- **Every move is an event in a log.** After a restart the bot rebuilds each open game from it.
- **The AI players are a service of their own.** It gets what its seat sees and answers over HTTP, and the bot checks
  the answer like any tap on a button.

```
corepack enable
pnpm install
pnpm build
pnpm -r test
```

This needs Node 24.22.1 or a later 24, and a C++ compiler and Python 3 for SQLite, but no token. The
[development guide](docs/development.md) goes on from there: a test bot of your own, and fake players, so that you can
play a whole table alone. [AGENTS.md](AGENTS.md) has the architecture and the rules, for people and coding agents alike,
and [docs/](docs/README.md) has the other guides.

For a bug or an idea, open an issue. [CONTRIBUTING.md](CONTRIBUTING.md) says how a change gets in, and
[SECURITY.md](SECURITY.md) how to report a security problem.

## Licence and credits

The code, the guides and the plain cards are under the [MIT licence](LICENSE).
[@ChouYangEn](https://github.com/ChouYangEn) makes the role pictures of @BoardlessBot. They aren't in this repository
([credits](art/CREDITS.md)).

Avalon is *The Resistance: Avalon*, designed by Don Eskridge and published by Indie Boards & Cards. Werewolf and Who's
the Spy are party games that people play in many versions. Boardless is a hobby, with no tie to them, to any other
publisher or to Telegram, and has none of their artwork.
