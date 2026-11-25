# apps/bot/src/art — AGENTS.md

Role art read from `ART_DIR` at boot. Which picture a seat gets is the runtime's 🖼 (its guide's "Which picture"),
through `pictures.ts`'s `pickPicture`.

## Map

Its files: the `art/` lines of [the bot's layer map](../../AGENTS.md#layer-map-after-n3).

## Rules

A rule's "Check:" is a file in `apps/bot/test/` and the test, or its `describe`, that holds it.

- **`AssetCatalog` (`art/catalog.ts`) reads `config.artDir` (`ART_DIR`) at boot, and nothing in it is fatal:**
  `<game>/roles/<id>/` and `<game>/extras/<id>/` for every id a game's `GameDef.art` names (its roles, reserved roles
  and extras), a folder id compared without regard to case, files under any name and one level of batch subfolders,
  what a file is from its bytes (`sniffImage`: PNG or JPEG, `.jfif` taken). `pool(game, asset)` is a role's pictures
  in code-point order of their paths (`byCodePoint`: the same on Windows and in the container); `file(game, asset)`
  its placeholder; `has()` either. Check: `assets.test.ts`, role art.
- **What can't be used is collected and reported, never seats:** `report()` — logged at boot by `index.ts`, printed by
  `pnpm art:check` (`cli/art-check.ts`, with `listing()` for `--list`) — says the roles with pictures, those on their
  placeholder, what is kept for later and what was left out ("did you mean wolfKing?", from the id or a
  Chinese/English name: `copy/typo.ts`), files and folders. No `ART_DIR` on disk: placeholders only, nothing reported.
- **The pictures are never baked into the image** (`.dockerignore`); compose mounts `./art`.

## Gotchas

None of its own; the bot's: [`apps/bot/AGENTS.md`](../../AGENTS.md#gotchas).

## Tests

`assets.test.ts` (role art), `role-art.test.ts` and `pictures.test.ts`; how to run them:
[the bot's Tests](../../AGENTS.md#tests).

## Read more

Design: [20261012_role-images](../../../../.tasks/analysis/20261012_role-images/00_overview.md); the folders and a
delivery: [`docs/role-art.md`](../../../../docs/role-art.md). The rest of the bot:
[`apps/bot/AGENTS.md`](../../AGENTS.md).
