# Security

## Report a problem

Please don't open a public issue for it. On this repository's page on GitHub, open **Security and quality** and choose
**Report a vulnerability**: only the maintainers see what you write there. Say which version you run (the first line of
the bot's log), what happens, and how to make it happen again. Leave out tokens, and other people's names and ids.

Boardless is a hobby project, so an answer takes days, not hours.

If that button isn't there, open an issue that only asks for a private way to reach us.

## What counts

- **A secret reaches somebody who mustn't know it:** a role, a word, a night action, or a vote before it's open. It can
  be in a message, a button, a popup or a log line, or in anything that looks different from one player to the next.
- **Somebody can do more than they may:** a stranger gets more out of an invite-only bot than their own id, an owner's
  command works for somebody else, or a player can move for another seat.
- **A token or a key gets out:** into a log, an image, `/health` or git.
- **One person can stop the bot for everybody,** or make it lose a game.

A rule that plays wrong is a bug, and so is an AI player that talks nonsense: open an issue for those.

## Which versions

The newest release. A fix goes into the next one, and older versions get none.

## If you run your own bot

- **The token** belongs in `.env.production` and nowhere else. If it gets out, send `/revoke` to
  [@BotFather](https://t.me/BotFather) at once, and use only the new one.
- **Leave the bot invite-only** (`WHITELIST_ENABLED=true`), unless you want strangers on it.
- **`/health` answers on your own computer only.** Leave it so: it says which version runs and how many tables are open.
- **The database and its backups** have your friends' names and Telegram ids in them. Keep every copy to yourself.
