# packages/game-werewolf — AGENTS.md

`@boardless/game-werewolf`: 狼人殺 (Werewolf, the Chinese 屠邊 ruleset) with the bot as 主持人 — the core game (P4).
Read the root [`AGENTS.md`](../../AGENTS.md) and the contract in [`packages/engine/AGENTS.md`](../engine/AGENTS.md)
first. Design: [06](../../.tasks/analysis/20261002_party-game-telegram-bot/06_game-werewolf.md).

```
src/roles.ts      the roles, the presets for 6–12, the 屠邊/屠城 win check
src/settings.ts   the table's settings (zod): the roles (標準 / 自訂), the house rules (06 §3), decoys, the shortest
                  night, the timers; validation; the ⚙️ menu (🎭 roles, 📜 house rules, ⏱️ timers as submenus)
src/rules.ts      the decider: the night in parallel, dawn, the dead players' steps (last words, the hunter's shot),
                  speeches (the engine's speech turns), the exile vote and its PK, the idiot, the win checks; views,
                  prompts, deadlines and defaults, table talk, autoplay, stats (no typed input)
src/copy.ts       role and team names, the settings' words, refusals, /rules, the lobby lines
src/ui.ts         the screens: the public board (with the game's log), the uniform night prompt with ✅, the death
                  step, speeches, votes, the day section, the end's announcement, the role card and 👁, the review,
                  the record
```

It depends on `@boardless/engine` (and zod) only, and is imported **built** (`dist/`): `pnpm build` after a change,
before the bot or the console sees it.

## Invariants

- **No secret is ever in a message's text, and in person every screen looks alike (S4, the friends' game).** Every
  living player gets **the same night prompt** while decoys are on (the in-person default): the same words, a button
  per living seat, 🙅, ✅ and the 👁 row (`peek: true`). What a pick means — kill, protect, check, save or poison, or a
  "suspect" that does nothing — is the role's, said only in the 👁 popup. A pick a role may not make (the guard on
  last night's player, the witch before the wolves have decided) is refused by a **secret** popup, never by a missing
  button. The toasts are the same for every pick and every ✅.
- **The night prompt says what 👁 keeps up to date** for the wolves, the witch and the seer — one line naming every
  role, the same for everyone (a line naming only the reader's role would be a secret in a message's text).
- **Every night pick is confirmed (✅, the owner's live check, 2026-10-05):** a pick (`night`) can change until the
  seat's `confirm`; a confirmed pick is final for every role — a tap after it gets the same, non-secret `confirmed`
  refusal — and in person the buttons stay all night. ✅ shows (the `ok` option) only while the seat has a pick it
  may still confirm: that depends on the seat's own pick, never its role (a wolf whose pack a deadline decided shows
  as confirmed: `myConfirmed`). The seer's check and the witch's potion happen at the confirmation. At a deadline
  or ⏭️, an unconfirmed pick stands, like Avalon's Lady and Assassin — **folded from `DefaultsApplied` itself**
  (`nightDefaults`), never a `NightMove` per seat: their count after a system move would say how many of the awaited
  were wolves.
- **The witch gets the narrator's two questions** (the second live check, 2026-10-05; `witchAsks`), each a pick and ✅:
  the antidote while she can save tonight's target (any other seat: the secret `witch_save_only`), and — after her ✅
  on 🙅, which starts her pick again (`saveDeclined`) — the poison, on anyone but herself, the target too. A save is
  the night's one potion; with the poison gone, 🙅 to the antidote ends her night, and so does a deadline on either
  question. In person, the moment after that first ✅ her prompt asks for a pick again where everyone else's says
  confirmed: an accepted glimpse, as visible as the narrator waking her.
- **The exile vote is confirmed too** (the second live check): a candidate or 🙅 (`vote`, changeable), then ✅
  (`confirm` in the vote stage → `VoteConfirmed`); a confirmed ballot is final and its prompt has no buttons; the
  board's ✅ (`vote.voted`) is a confirmed ballot — a pick alone is secret; the last ✅ reveals. At a deadline or ⏭️
  an unconfirmed pick counts and a missing one abstains; `Reveal.late` names the voters overtaken, so the day section
  says which.
- **No typed moves:** Werewolf has no `parseText` (the second live check) — every move is a button; online, text is
  table talk.
- **The pack decides once every living wolf has confirmed**, from the confirmed picks, and **the last wolf to confirm
  can't leave the pack split** — under 'plurality' not a tie (`wolf_tie`, naming the tied picks; joining one of them
  always resolves it), under 'agree' not a pick that differs from one confirmed (`wolf_agree`). Both refusals are
  secret. Each wolf's 👁 shows the pack's picks with ✓. At a deadline the picks that are in decide (`WolvesDecided`, a
  tie: no kill). Fake wolves (`autoplay`) follow the latest pick of a packmate (`order`) and confirm once every wolf
  has picked, so a person playing a wolf leads the fakes.
- **Every death gets the same step** (last words when the rules give them, and the moment to use an ability): a
  button per living seat and ⏭️. Only the hunter's aim (not poisoned) is accepted — then 💥 confirm shows — so a hunter
  who doesn't shoot stays hidden, and the wolves never learn who wasn't the hunter.
- **Every seat's move at night is one `NightMove`** (S6) — a pick, and its confirmation (`confirm: true`): the runtime
  logs a dispatch's seat and event types, so the wolves' decision is folded from the last wolf's confirmation, the
  witch's potion is her confirmation with `save`, and dawn always comes from the system's own `dawn` deadline — never
  an event after a seat's tap that would say who the witch, a wolf or the last to act was. `WolvesDecided` exists only
  for the system (a deadline, ⏭️). Since a confirmed pick is final for everyone, nobody's log line follows their own
  confirmation.
- **The night is one phase** (`night:N`): the step doesn't move while the wolves pick, when they decide, or when the
  witch acts, so prompts are edited in place (an edit doesn't buzz: the witch's turn can't be heard). The board and
  the night prompt say publicly when the wolves have decided, like a narrator's "狼人請閉眼".
- **Dawn tells nothing in person:** it comes at the shortest night (plus up to 10 s, drawn at nightfall) or a few
  seconds after the last move (drawn at nightfall too), whichever is later (06 §4). Online there is no wait.
- **Who acts at night is never public:** `awaited` at night is only for the runtime (🔔, ⏭️, the halfway reminder) —
  with decoys on it includes everyone who hasn't picked — and a night's `DefaultsApplied` is secret; ⏭️'s question
  never names anyone at night.
- **Causes of night deaths are hidden until the end** (06 §4): views carry the seats, `cause: null`. The poisoned
  hunter learns he can't shoot in his own popup only.
- **The board is public:** 💀, a hunter who shot, a revealed idiot, the speaker, who has voted — never how, never a
  role before the end. The dead see every role only in their 👁 popup, and only at a 上帝視角 table (off in person).
- **One day section, no news messages (the live check):** `sections` is one slot, `day` — the latest day's night
  deaths, shots, vote seat by seat with its PK, the idiot's card — edited in place and silent; `announce` says only the
  end. Dawn and a shot don't buzz: the next prompt does.
- **Rules live in `decide` only**, the prompts are the allow-list a press is looked up in. Phases: `night:N`,
  `death:<seat>` (a seat dies once), `speech:<day>:<day|pk>:<seat>`, `vote:<day>:<day|pk>`, `over`; `day` is only
  ever a moment inside one command.
- **A new setting goes at the end of `fields`:** a ⚙️ button carries its field's index.
- **Rules version 3** (2: the night's confirmation; 3: the vote's, the witch's two questions, the night's defaults in
  `DefaultsApplied`): a change to what the events mean is a new version, so a game in progress at the deploy ends with
  a notice instead of replaying wrongly; the stats rebuild skips the older games.
- **Images:** `assets/` beside `src/` — `manifest.json`, `roles/<role>.png` (placeholders: replace a file under the same
  name) and `CREDITS.md`; every role in `ROLES` needs its picture (the bot's assets test checks).

## Tests

`test/rules.test.ts` is 06 §13's matrix (the dawn table first: guard × save × poison × target, 空刀, 同守同救 both
ways, the poisoned hunter; the witch's two questions, self-save, potions and sight; the guard's nights; picks changed
until ✅ and final after it; the wolves' decision on the last confirmation, the tie it can't leave and the "agree"
rule; one `NightMove` per move; the shortest night; the day's steps, speeches, the vote and its ✅, the PK, the
idiot, the hunter; the win checks in action order; deadlines and defaults (one `DefaultsApplied` at night, a pick
standing — the witch's on either question — and an unconfirmed ballot counting); table talk; no typed input; stats).
`test/properties.test.ts` plays hundreds of random games with fast-check — termination, exact replay, determinism,
consistent deaths, and secrecy: a flipped pick or confirmation (hidden from all but its maker, and a wolf's from all
but the pack), the
witch's decision and potions, last night's guard, a ballot, and roles swapped between seats a viewer can't tell
apart; and the same night prompt (✅ by the seat's own pick only) and death step for everyone. `test/ui.test.ts`
checks that the board, the night
prompt, the death step and the role card look the same for every role, popups fit 200 characters at twelve seats, and
English has no Chinese left in it.
