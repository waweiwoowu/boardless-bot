# apps/bot/src/dev — AGENTS.md

Fake players and `/dev as <seat>` for the owner. **Two independent guards keep them out of prod**: `buildCore`
builds `DevTools` only when `APP_ENV !== 'prod'` and `DEV_FAKE_PLAYERS` is on, and `loadConfig` refuses
`DEV_FAKE_PLAYERS=true` in prod. Without them, `/dev` answers like an unknown command. A fake seat moves after a short
delay through the same `dispatch`, using the game's `autoplay` (once per phase for a game without one).

## Map

Its files: the `dev/` lines of [the bot's layer map](../../AGENTS.md#layer-map-after-n3).

## Rules

**🎭 a pinned role, 矛盾 (🛡️ the shield, 🔱 the spear) and 🔮 透視** (2026-10-12, [16](../../../../.tasks/analysis/20261002_party-game-telegram-bot/16_dev-role-pick-and-shield.md)),
built with the same guards — `buildCore` makes the preferences (`DevPrefs`), the table service's `dev` and the runner's
`devOwner` and `devSight` only alongside `DevTools`:
- **The owner's preferences** (`dev/prefs.ts`): a role pinned per game, the 矛盾 狼人殺 games start with (`stance`:
  `shield`, `spear` or null) and 🔮 (`sight`), kept until changed — in `DATA_DIR/dev-prefs.json` when `index.ts` gives
  the file (`CoreOptions.devPrefsFile`; the first build's `shield: true` reads as the shield), in memory in the tests.
- **The lobby card** (`dev/lobby.ts`, `tables/lobby.ts`): the owner's own card — host or not — at a game with a pin
  (`composition` + `roleName`), a 矛盾 (`stance`) or roles to see (`seatRoles`) ends with **🧪 開發工具** and, when
  something is set, a line ("🧪 開發：你會拿到 女巫｜🛡️ 開局：盾｜🔮 透視"); 🧪 opens a menu on that card (`LobbyView`
  `dev`, `LobbyDev`): the roles at the table's count — the game's limits while it has fewer or more — ✓ on the pinned
  one, 🎲 隨機; `🔱 矛｜🛡️ 盾｜關` (a game with `stance`, ✓ on the next games'); `🔮 透視：開／關`; ⬅️.
- **The deal** (`start`): `devDeal` puts the owner's seat's pin and stance in the runner's `start(…, dev)` →
  `setup({…, dev})`, after an online table's seats are dealt; the runner logs which seats ("seat 1 shielded", "seat 1
  speared"), never the role.
- **The game** (`runner`): the owner's board carries **🔱 矛｜🛡️ 盾｜關** once their seat has a stance set in the game
  (`stanceRow`, `devOwner`); `stanceOf` / `setStance` read and dispatch the game's `stance` as the system. With 🔮 on
  (`devSight`) the owner's board ends with the fake players' roles while the game runs (`sightLines`: `seatRoles`, a line
  per role, 💀 out; never a person's seat or the owner's own). `/dev as` moves the stance with the owner (off where they
  were, as it was where they sit now).
- **The buttons** are the bot's own namespace `dv` (`dv:<code>:<step>:<arg>`: `menu`, `back`, `r_<role>`, `rx`; `sh`,
  `sp`, `sn` (矛盾 for the next games), `sg` (🔮) on the lobby card; `gs`, `gp`, `gn` (矛盾 now) on the board), passed by
  the app to `DevTools.press` only for the owner (anyone else's has expired) and answered by state.
- **The commands:** `/dev role [<role>|off]` (a role of this deal, by name in either language, id or a unique part of a
  name; alone, what is set and what can be); `/dev shield [on|off]` and `/dev spear [on|off]` (also `/dev 盾`, `/dev 矛`:
  in a lobby the preference, during a game the stance now; `on` sets that one, `off` turns 矛盾 off, alone it turns
  over); `/dev god [on|off]` (also `/dev 透視`: 🔮, for every game; a game in progress is redrawn at once).

## Gotchas

None of its own; the bot's: [`apps/bot/AGENTS.md`](../../AGENTS.md#gotchas).

## Tests

The bot's: [`apps/bot/AGENTS.md`](../../AGENTS.md#tests).

## Read more

The rest of the bot: [`apps/bot/AGENTS.md`](../../AGENTS.md).
