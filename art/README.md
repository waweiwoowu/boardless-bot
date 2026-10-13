# art/ — role pictures

The pictures Boardless shows a player of their own role (🖼 on the role card, blurred, deleted after 15 seconds —
kept once the game is over): **a folder per role**, as many pictures in it as you like, under any file names. Each game, each player gets one of
their role's pictures at random; players who share a role get different ones while there are enough; a role whose
folder is empty shows its placeholder (in the game's package).

```
art/<game>/roles/<role>/     a role's pictures — PNG or JPEG (.png .jpg .jpeg .jfif), any name;
                             one level of subfolders allowed (a delivery kept together)
art/<game>/extras/<name>/    pictures that aren't roles (card backs, the Lady of the Lake…): kept for later
```

**Only the folders are in git** — a `.gitkeep` in each, this README and [CREDITS.md](CREDITS.md). The pictures are
git-ignored and never baked into the image: the bot reads this folder at boot (`ART_DIR`; compose mounts it read-only
at `/art`), so new pictures need a restart, not a rebuild. A folder exists for every role the bot has, every role
reserved for later and every extra; a misspelt one is reported at boot ("did you mean…").

How to add pictures, the folder names, and checking a delivery (`pnpm art:check --list`):
[docs/role-art.md](../docs/role-art.md).
