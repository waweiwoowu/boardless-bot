# apps/bot/src/dev — AGENTS.md

Fake players, `/dev as <seat>`, and the owner's 🎭 a pinned role, 矛盾 (🛡️ the shield, 🔱 the spear) and 🔮 透視: dev
only.

## Map

Its files: the `dev/` lines of [the bot's layer map](../../AGENTS.md#layer-map-after-n3).

## Rules

A rule's "Check:" is a file in `apps/bot/test/` and the test, or its `describe`, that holds it.

- **`buildCore` builds `DevTools` only when `APP_ENV !== 'prod'` and `DEV_FAKE_PLAYERS` is on** — the root's first
  guard; `loadConfig` refusing `DEV_FAKE_PLAYERS=true` in prod is the second. Without them, `/dev` answers
  like an unknown command. Check: `runtime.test.ts`, fake players and /dev; `config.test.ts`, refuses
  `DEV_FAKE_PLAYERS=true` in prod.
- **A fake seat moves through the same `dispatch`,** after a short delay, with the game's `autoplay` (once per phase
  for a game without one). Check: `runtime.test.ts`, fills seats with fake players.
- **A fake player is 🎲, never 🤖** (🎲 阿福, 🎲 Nova…; a seat without a name `🎲 3`), which N6b's AI players are; the
  owner adds them with `/dev fake <n>` or, in the lobby, from 🧪's first row: 🎲 假玩家 +1, and 🎲 補到 N 人, to the game's
  next usual size (`addFakes`). Check: `dev.test.ts`, seats fake players.
- **🎭, 矛盾 and 🔮 are built with the same guards:** `buildCore` makes the preferences (`DevPrefs`), the table service's
  `dev` and the runner's `devOwner` and `devSight` only alongside `DevTools`.
- **The owner's preferences last until changed** (`dev/prefs.ts`): a role pinned per game, the 矛盾 狼人殺 games start
  with (`stance`: `shield`, `spear` or null) and 🔮 (`sight`) — in `DATA_DIR/dev-prefs.json` when `index.ts` gives the
  file (`CoreOptions.devPrefsFile`), in memory in the tests. Check: `dev.test.ts`, the owner's dev preferences.
- **🧪 開發工具 ends the owner's own lobby card, and no one else's** (`dev/lobby.ts`, `tables/lobby.ts`), host or not,
  with a line when something is set ("🧪 開發：你會拿到 女巫｜🛡️ 開局：盾｜🔮 透視"). 🧪 opens a page on that card (`LobbyView`
  `dev`, `LobbyDev`): 🎲 fake players; the roles (a game with `composition` and `roleName`) at the table's count — the
  game's limits while it has fewer or more — ✓ on the pinned one, 🎲 隨機; `🔱 矛｜🛡️ 盾｜關` (a game with `stance`, ✓ on
  the next games'); `🔮 透視：開／關` (one with `seatRoles`); ⬅️. Check: `dev.test.ts`, 🧪 on the lobby card.
- **The deal gets the owner's pin and stance, and the log never the role:** `devDeal` puts the owner's seat's pin and
  stance in the runner's `start(…, dev)` → `setup({…, dev})`, after an online table's seats are dealt; the runner logs
  which seats ("seat 1 shielded", "seat 1 speared"). Check: `dev.test.ts`, 🎭 a pinned role.
- **In a game, the owner's board carries 🔱 矛｜🛡️ 盾｜關** once their seat has a stance set (`stanceRow`, `devOwner`);
  `stanceOf` / `setStance` read and dispatch the game's `stance` as the system. `/dev as` moves the stance with the
  owner (off where they were, as it was where they sit now). Check: `dev.test.ts`, 矛盾.
- **🔮 shows the fake players' roles on the owner's board alone** while the game runs (`devSight`; `sightLines`:
  `seatRoles`, a line per role, 💀 out) — never a person's seat or the owner's own. Check: `dev.test.ts`, 🔮 透視.
- **In a game on a card both are behind ⋯** (`runtime/card.ts`, `moreRows` and `draw`), the texts still saying 看板:
  狼人殺, the one game with stances, comes to the card in 20261225's U5.
- **The buttons are the bot's own namespace `dv`** (`dv:<code>:<step>:<arg>`: `menu`, `back`, `fk`, `f_<size>`,
  `r_<role>`, `rx`; `sh`, `sp`, `sn` (矛盾 for the next games), `sg` (🔮) on the lobby card; `gs`, `gp`, `gn` (矛盾 now) on the board), passed
  by the app to `DevTools.press` only for the owner and answered by state; anyone else's has expired. Check:
  `dev.test.ts`, has expired for anyone but the owner.
- **The commands:** `/dev role [<role>|off]` (a role of this deal, by name in either language, id or a unique part of a
  name; alone, what is set and what can be); `/dev shield [on|off]` and `/dev spear [on|off]` (also `/dev 盾`, `/dev
  矛`: in a lobby the preference, during a game the stance now; `on` sets that one, `off` turns 矛盾 off, alone it
  turns over); `/dev god [on|off]` (also `/dev 透視`: 🔮, for every game; a game in progress is redrawn at once).
  Check: `dev.test.ts`, typed too.

## Gotchas

- **A preferences file from the first build says `shield: true`,** and still reads as the shield.
- **The bot's own:** [`apps/bot/AGENTS.md`](../../AGENTS.md#gotchas).

## Tests

`dev.test.ts` (🧪, 🎭, 矛盾, 🔮, the preferences) and `runtime.test.ts` (fake players, `/dev as`); how to run them:
[the bot's Tests](../../AGENTS.md#tests).

## Read more

Design: [16](../../../../.tasks/analysis/20261002_party-game-telegram-bot/16_dev-role-pick-and-shield.md). The rest
of the bot: [`apps/bot/AGENTS.md`](../../AGENTS.md).
