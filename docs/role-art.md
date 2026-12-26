# Role pictures (角色圖)

Boardless can show each player a picture of their own role: **🖼 看圖** on the game's card sends it, blurred until they
tap it, and deletes it after 15 seconds.
**Every role has a folder of pictures**; each game, each player gets one of
their role's pictures at random. This page is for **whoever draws them** — where a picture goes, how to send it — and,
at the end, for the **owner**, who installs them. 繁體中文：[role-art.zh-TW.md](role-art.zh-TW.md).

Decided by the owner on 2026-10-13 (Q36–Q45); the design is
[20261012_role-images](../.tasks/analysis/20261012_role-images/00_overview.md). It replaces the art styles (畫風) of
Q31: there is no style to choose any more.

## Where a picture goes

```
art/
  avalon/                    阿瓦隆
    roles/
      merlin/                one folder per role, named as in the tables below
        Gemini_Generated_Image_….jfif     any name
        another one.png
      percival/
      …
    extras/                  pictures that aren't roles (kept for later)
      back/                  the card back
      lady/                  湖中女神
      excalibur/             王者之劍
  werewolf/                  狼人殺
    roles/
      seer/
      witch/
      …
    extras/
      back/
      badge/                 警徽
```

- **Start from the folder as it is in the repo** — the owner can zip `art/` for you: every folder you need is already
  there, empty but for a file called `.gitkeep` (leave it; the bot ignores it).
- **One folder per role**, named exactly as in the tables (capitals don't matter, the spelling does). The bot reports a
  folder it doesn't know, with the name it probably meant.
- **As many pictures per role as you like.** The bot picks one for each player, each game; players who share a role
  (several 亞瑟的忠臣, several 狼人) get different ones while there are enough.
- **You needn't draw everything.** A role with no picture shows a plain placeholder.
- **Roles the bot doesn't have yet are welcome** — use the folder names from "Later" below: the bot keeps the pictures
  and uses them the day the role arrives. A role that isn't listed: ask the owner for its name first.

## What to call a picture

**Anything.** Keep the name your tool gave it (`Gemini_Generated_Image_….jfif` is fine) — the folder is what tells the
bot which role it is. So **put each picture in the right folder**: a card in the wrong one would show a player the wrong
role, and the bot has no way to notice.

If you send several batches, you may keep each together in a folder of its own inside the role's folder —
`merlin/tcg/`, `merlin/chibi/` — one level only. It's optional; the bot takes them all the same.

## The pictures

- **Format:** PNG or JPEG — `.png`, `.jpg`, `.jpeg` or `.jfif`. Not WebP, HEIC or GIF. The bot reads what a file is from
  its contents, so a JPEG saved as `.jfif` is fine.
- **Shape:** portrait, 2:3 — 1024×1536 for example (848×1264 is fine). Telegram shows the whole picture.
- **Size:** 2 MB or less each is plenty (Telegram's limit is 10 MB).
- **Text on the card is up to you.** The bot names the role in each player's own language too, so a name on the picture
  is decoration — and a player reading English sees it in whatever language it is written in. A summary on the card
  isn't a rule: the bot's 👁 and `/rules` are.
- **Only the role's own player sees it**, so it may show the role's name.

## The names

### 阿瓦隆 (`art/avalon/roles/`)

| Folder | 角色 | Role |
|---|---|---|
| `merlin` | 梅林 | Merlin |
| `percival` | 派西維爾 | Percival |
| `servant` | 亞瑟的忠臣 | Loyal Servant of Arthur |
| `assassin` | 刺客 | Assassin |
| `morgana` | 莫甘娜 | Morgana |
| `mordred` | 莫德雷德 | Mordred |
| `oberon` | 奧伯倫 | Oberon |
| `minion` | 莫德雷德的爪牙 | Minion of Mordred |

### 狼人殺 (`art/werewolf/roles/`)

| Folder | 角色 | Role |
|---|---|---|
| `wolf` | 狼人 | Werewolf |
| `wolfKing` | 狼王 | Wolf King |
| `whiteWolf` | 白狼王 | White Wolf King |
| `villager` | 平民 | Villager |
| `seer` | 預言家 | Seer |
| `witch` | 女巫 | Witch |
| `hunter` | 獵人 | Hunter |
| `guard` | 守衛 | Guard |
| `idiot` | 白痴 | Idiot |
| `knight` | 騎士 | Knight |

### Extras (`art/<game>/extras/`) — kept for later

| Folder | 中文 | What |
|---|---|---|
| `avalon/extras/back` | 牌背 | Avalon's card back |
| `avalon/extras/lady` | 湖中女神 | the Lady of the Lake |
| `avalon/extras/excalibur` | 王者之劍 | Excalibur |
| `werewolf/extras/back` | 牌背 | Werewolf's card back |
| `werewolf/extras/badge` | 警徽 | the sheriff's badge |

None is shown yet; they wait for a use (a card's back, the Lady's token).

### Later: roles the bot doesn't have yet

Their folders are already there. The bot keeps their pictures ("kept for later") until the role is built — under this
name.

**阿瓦隆 — 擴充:**

| Folder | 角色 | Role |
|---|---|---|
| `goodLancelot` | 善良蘭斯洛特 | Good Lancelot |
| `evilLancelot` | 邪惡蘭斯洛特 | Evil Lancelot |

**狼人殺 — 擴充:**

| Folder | 角色 | Role |
|---|---|---|
| `gravekeeper` | 守墓人 | Gravekeeper |
| `demonHunter` | 獵魔人 | Demon Hunter |
| `medium` | 通靈師 | Medium |
| `dreamer` | 攝夢人 | Dreamer |
| `magician` | 魔術師 | Magician |
| `silentElder` | 禁言長老 | Silent Elder |
| `wolfBeauty` | 狼美人 | Wolf Beauty |
| `hiddenWolf` | 隱狼 | Hidden Wolf |
| `evilKnight` | 惡靈騎士 | Evil Spirit Knight |
| `nightmare` | 夢魘 | Nightmare |
| `gargoyle` | 石像鬼 | Gargoyle |
| `mechanicalWolf` | 機械狼 | Mechanical Wolf |
| `bloodMoon` | 血月使徒 | Blood Moon Apostle |

**狼人殺 — 經典桌遊** (*The Werewolves of Miller's Hollow*):

| Folder | 角色 | Role |
|---|---|---|
| `raven` | 烏鴉 | Raven |
| `littleGirl` | 小女孩 | Little Girl |
| `elder` | 長老 | Elder |
| `scapegoat` | 替罪羊 | Scapegoat |
| `wildChild` | 野孩子 | Wild Child |
| `thief` | 盜賊 | Thief |
| `fox` | 狐狸 | Fox |
| `bear` | 熊 | Bear Tamer |
| `bigBadWolf` | 大野狼 | Big Bad Wolf |
| `cupid` | 丘比特 | Cupid |
| `piper` | 吹笛人 | Pied Piper |
| `sister` | 兩姐妹 | Two Sisters (each sister's card) |
| `brother` | 三兄弟 | Three Brothers (each brother's card) |

## Sending

Zip the `avalon` and `werewolf` folders you filled (only those) and send them, with a line for `art/CREDITS.md`: who
made the pictures, how (by hand, or with which tool or AI model), when, and that the owner may use them in Boardless.
Nothing you send replaces a picture already there unless it has the same name. **Keep your originals:** the bot's copy
isn't backed up anywhere, so if it is ever lost, the owner will ask you to send them again.

## For the owner: installing

1. **Check the delivery first:** unzip it and run `pnpm art:check --list <the unzipped folder>` — the report the bot
   will log, then every folder with its pictures. **Look through each folder once** (or open them in Explorer): with
   pictures under any name, a card in the wrong folder is the one mistake the bot can't catch, and it would show a
   player the wrong role.
2. **Copy the folders over the repo's `art/`** — they merge into the folders already there. Git doesn't see the
   pictures: only the folders are in this repo (`git status` stays clean).
3. **Credit it:** add the delivery's row to `art/CREDITS.md` (which files, who, how, when, the permission in their
   words) and commit that file. There is no backup of the pictures (Q44): the artist keeps the originals, and if `art/`
   is lost the bot shows the placeholders until they send them again.
4. **Restart the bot, no rebuild:** compose mounts `art/` read-only at `/art`, and the pictures are read once at boot.
   Prod: `docker compose restart`; staging: `docker compose -f docker-compose.staging.yml restart`.
5. **Read the boot report** (the same as `pnpm art:check`):

   ```
   role art: avalon 8/8 roles (8 pictures), werewolf 9/10 roles (9 pictures)
   [art] werewolf: no picture for idiot — its placeholder is used
   [art] kept for later — avalon: extras back, excalibur, lady; werewolf: roles bear, cupid, wolfBeauty; extras back
   [art] werewolf/roles/wolf_king: not a role of werewolf — did you mean wolfKing? (left out)
   ```

   A line ending "(left out)" is something the bot doesn't use — a misspelt folder, a WebP, a stray file — and says
   why. The report names files and folders, never who got which picture.

To park a picture without deleting it, put `_` in front of its name or its folder's: the bot skips it.

### How the bot picks

Each role's pictures are shuffled from the game's secret seed; the players dealt that role take them in turn, in seat
order. So a player keeps the same picture for the whole game (every 🖼, even after a restart), players who share a role
get different ones while there are enough, and the next game likely deals another. Nothing about the pick is logged.

### Replacing a placeholder

The placeholders are the pictures a role shows while its folder is empty; they live in the game packages
(`packages/game-<id>/assets/roles/<id>.png`), in git and in the image. Replace one under the same name, record it in
that folder's `CREDITS.md`, and rebuild the image. Every role the bot deals must keep one (a test checks), so 🖼 is on
every card alike.

### A new role

A reserved role (the "Later" tables) takes its folder's name when it is built: its folder is already in git, and its
pictures may already be waiting. A role that isn't listed gets its name reserved first — in its game's `RESERVED_ROLES`,
a folder with a `.gitkeep` under `art/`, and a row here (tests check the three agree). Everything else a new role needs, in
the code and the docs: [adding-a-role.md](adding-a-role.md).
