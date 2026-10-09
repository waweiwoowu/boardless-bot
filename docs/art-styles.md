# Art styles (畫風)

The role pictures come in **styles**. The **default style** lives in git, next to each game's code
(`packages/game-<id>/assets/`), and every role always has a picture there. **Other styles live outside git and outside
the Docker image**, in the repo's `art/` folder (`ART_DIR`), and the host picks one per table: **⚙️ → 🎨 畫風** cycles
預設 → each style → 🎲 每局隨機 (a style drawn for each game, the default included). The pictures go out the same way
as the default's: 🖼 角色圖 on the role card, blurred, deleted after 15 seconds.

Decided by the owner after the two-account live check (2026-10-08, Q31 in
[11 §2](../.tasks/analysis/20261002_party-game-telegram-bot/11_risks-and-open-questions.md)); the design is in
[15 §3.6](../.tasks/analysis/20261002_party-game-telegram-bot/15_two-account-live-check.md).

## The folder

```
art/                                   ART_DIR — git-ignored, docker-ignored
  watercolor/                          the style's id: a-z, 0-9, - and _ (24 at most)
    style.json                         {"name": {"zh": "水彩", "en": "Watercolour"}}  (optional: else the id)
    CREDITS.md                         who drew it, and their permission to use it in the bot
    avalon/
      manifest.json                    the same shape and ids as packages/game-avalon/assets/manifest.json
      roles/merlin.png
      …
    werewolf/
      manifest.json
      roles/witch.png
      …
```

- **The manifest** maps an asset id to a file: `{"roles/merlin": {"file": "roles/merlin.png", "alt": "梅林 Merlin"}}`.
  The ids are the game's own — copy the default `manifest.json` and change the files.
- **A half-drawn style works:** a picture a style lacks is the default's. A style shows on ⚙️ for a game once it has
  at least one picture for that game.
- **Pictures:** PNG or JPEG (not WebP: Telegram may show it as a sticker), portrait, around 768×1152, a few hundred KB
  (Telegram takes up to 10 MB).
- **Bad entries are left out, never fatal:** a file that is missing, outside its folder or not PNG/JPEG, a folder name
  that isn't a valid id, a style with no pictures — each one log line at boot (`[assets] …`). The boot also lists every
  style it found: `art style: watercolor (avalon 8, werewolf 10)`.

## Adding or changing a style

1. Put the files in `art/<style>/…` (above). In dev, restart `scripts\dev.bat`.
2. **Prod reads the same folder:** `docker-compose.yml` mounts the repo's `art/` read-only at `/art` (`ART_DIR=/art`).
   Restart the container — **no rebuild**: `docker compose restart` (or `scripts\docker-up.bat` with the current tag).
   The pictures are read once at boot.
3. Pick it on a table's ⚙️ (🎨 畫風). A game keeps the style it was dealt with (a restart shows the same pictures); a
   new game takes the table's choice — or draws one again with 🎲.

## Backing it up

Files outside git have no history and no copy anywhere. **Keep the art in a private repo of its own** (for example
`boardless-art`) and clone it as this repo's `art/` folder: it is versioned, off the PC, and keeps big pictures out of
this repo's history. Each style's `CREDITS.md` records who drew it and that the owner may use it in the bot — in
writing (R25 in [11 §1](../.tasks/analysis/20261002_party-game-telegram-bot/11_risks-and-open-questions.md)).

## Replacing the default style

The default pictures are still the placeholders. Replace a file in `packages/game-<id>/assets/roles/` under the same
name (or point the manifest at a new `.png`/`.jpg`), record it in that folder's `CREDITS.md`, and rebuild the image:
the default style is part of the image, and the tests check every role has a picture.
