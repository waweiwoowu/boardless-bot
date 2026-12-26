# Adding a role

Every place a new role of 狼人殺 or 阿瓦隆 has to go, for whoever builds it. What the role *does* is yours to design; this
page says where each part of it lives.

It was tried on 2026-12-26 with 守墓人 and 善良蘭斯洛特. The compiler and the tests ask for some places and stay silent on the
others: a role can be missing half of itself with every test green. So each game has two lists.

## 1. The id

One id from start to finish: the code, the folder of its pictures and the artist's table all use it.

- **A reserved role keeps its id.** `RESERVED_ROLES` in the game's `src/roles.ts` holds the roles whose pictures may
  already be waiting. Move the entry into `ROLES` in the pull request that builds the role.
- **Any other role gets a new one:** lowerCamelCase, unique without regard to capitals, with a folder
  `art/<game>/roles/<id>/` (a `.gitkeep` in it) and a row in [role-art.md](role-art.md#the-names).
- An id is never renamed once pictures exist.

## 2. 狼人殺 (`packages/game-werewolf`)

Add the id to `RoleId`, then run `pnpm typecheck` and the tests. **They ask for:**

| Where | What |
|---|---|
| `src/roles.ts` | `ROLE_DEFS`: its side, its night task, when it may shoot, its self-destruct, its duel. A new kind of power is a new field there: the rules ask the registry, never for a role by its name |
| `src/copy.ts` | `ROLE_NAMES`, and `TINY_NAMES` (the short one), 中文 and English |
| `src/settings.ts` | for a god (`GodId`) or a special wolf (`SpecialWolfId`), its setting: `WerewolfSettings`, `DEFAULT_SETTINGS`, `settingsSchema` with a `.catch` |
| `test/random.ts` | the setting, so that the random tables deal the role |
| `assets/` | a placeholder, `roles/<id>.png`, and its entry in `manifest.json` |
| `apps/bot/test/` | the counts and lists in `role-art.test.ts` and `assets.test.ts`, and the golden transcript that opens 自訂 |

**Nothing asks for these:**

| Where | What, and what is wrong without it |
|---|---|
| `src/roles.ts` | `GODS` or `SPECIAL_WOLVES`: the role is never dealt |
| `src/settings.ts` | its switch, the last of `fields`, in the group `roleset`: the host can't choose the role |
| `src/copy.ts` | `settingLabel` and `settingValue`: the switch shows the id and `false`. `rulesText`, both languages: the rules don't mention the role |
| `src/ui.ts` | its line in 👁: the popup names the role, not what it can do. Its marks on the card, its announcements, its lines in 📜 and in the statistics |
| `src/rules.ts`, `src/view.ts` | what it does: its moves (`decide`), its events (`evolve`), what its seat sees, its prompts, deadlines and defaults, `autoplay` (a fake player, an AI seat's fallback), `stats`. A new `rulesVersion` if an older game would no longer replay as it was played |
| `test/` | its rules, the secrecy properties, the same screens for every role |
| `assets/CREDITS.md` | where the placeholder comes from |

## 3. 阿瓦隆 (`packages/game-avalon`)

**The compiler and the tests ask for:** `TEAM_OF` (`src/roles.ts`), `ROLE_NAMES` (`src/copy.ts`), the placeholder with its
`manifest.json` entry, and the counts and lists in `apps/bot/test/`.

**Nothing asks for these:**

| Where | What, and what is wrong without it |
|---|---|
| `src/settings.ts` | its setting (`AvalonSettings`, the default, the schema), `specials`, and `PRESETS` if a standard table has the role: it is never dealt. Its switch, the last of `fields`, in the group `roleset`: the host can't choose it |
| `src/roles.ts` | `knowledgeOf`: the role sees nobody at the start; Merlin and the evil team see it like any other role of its side |
| `src/copy.ts` | `settingLabel`, `settingValue`, `SHORT_NAMES` for a long name, `rulesText`, and `scriptText`, which the host reads aloud |
| `src/ui.ts` | its line in 👁, its announcements, its lines in 📜 and in the statistics |
| `src/rules.ts`, `src/view.ts`, `test/`, `assets/CREDITS.md` | as for 狼人殺 |

## 4. The AI players (`apps/ai`)

Nothing asks for these either, and an AI player would play the role as if it were a plain one:

- `src/games/<game>/facts.ts`: a line for what the whole table can see of the role (the knight's duel has one).
- 狼人殺: its night, in `llm.ts` and `baseline.ts`. 阿瓦隆: which evil teams its knowledge allows, in `belief.ts`.
- `prompts/<game>/`: how to play the role, and how to play against it, in both languages.
- A player that plays differently is a new `version` of its profile ([its guide](../apps/ai/AGENTS.md)).

Then watch whole games with the role dealt. `--settings` takes the table's settings, here the knight's switch:

```bash
pnpm --filter ai arena -- --game werewolf --players 9 --settings '{"roles":"custom","knight":true}'
```

In PowerShell it is `pnpm.cmd`, and each `"` inside the quotes is written `\"`.

## 5. The pictures and the pages

- **Pictures need no code.** The role's folder has been in git since its id was reserved; whatever is in it is dealt from
  the next boot, and until then the placeholder shows.
- **A role that turns into another during the game** has the new one in its view (`myRole`): 🖼 follows it, and nobody else's
  picture moves.
- **The pages:** its row in [role-art.md](role-art.md#the-names) moves from "Later" to its game's table; the game's page
  ([狼人殺](games/werewolf.md), [阿瓦隆](games/avalon.md)): the settings, who knows what, the statistics; the game's
  `AGENTS.md`; `CHANGELOG.md`.

## 6. Play it

On staging, switch the role on (⚙️ → 🎭 角色 → 自訂), pin it to your own seat with `/dev role <name>` and let fake players
fill the table ([development.md](development.md#testing-one-role--矛盾-and-)). Look at the role's own screens, then at
another seat's (`/dev as 3`): that the role is in play is public, who has it is not until the game itself shows it.
