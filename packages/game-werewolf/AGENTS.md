# packages/game-werewolf — AGENTS.md

`@boardless/game-werewolf`: 狼人殺 (Werewolf, the Chinese 屠邊 ruleset) with the bot as 主持人 — the core game (P4) and the full
game (P5): the sheriff, the self-destruct, and the first advanced roles from a role registry. Read the root
[`AGENTS.md`](../../AGENTS.md) and the contract in [`packages/engine/AGENTS.md`](../engine/AGENTS.md) first.

## Map

```
src/roles.ts      the role registry (ROLE_DEFS: side, night task, the deaths that let it shoot, self-destruct, duel),
                  the presets for 6–12, the 屠邊/屠城 win check
src/settings.ts   the table's settings (zod): the roles (標準 / 自訂, the knight and the special wolves too), the house
                  rules (06 §3, self-destruct included), decoys, the shortest night, the timers, the sheriff;
                  validation; the ⚙️ menu (🎭 roles, 📜 house rules, ⏱️ timers as submenus)
src/rules.ts      the decider: the night in parallel, dawn, the sheriff election (held before the first dawn is told),
                  the dead players' steps (the badge, last words, a shot or a take), speeches (the engine's speech
                  turns, the sheriff's order), the exile vote (1.5 for the sheriff) and its PK, the idiot, /boom and
                  /duel (typed commands), the win checks; prompts, deadlines and defaults, table talk, autoplay,
                  stats (no typed input)
src/view.ts       what a viewer may know: WerewolfView and DeathView, and view() (an AI seat's input too)
src/copy.ts       role and team names, the settings' words, refusals, /rules, the lobby lines
src/ui.ts         the screens: the public board (with the game's log, in order), the uniform night prompt with ✅,
                  the 上警 prompt, the campaign's 退水, the badge, the sheriff's order, the death step, speeches, votes,
                  the day section, the end's announcement, the role card and 👁, the review, the record
```

It depends on `@boardless/engine` (and zod) only, and is imported **built** (`dist/`): `pnpm build` after a change,
before the bot sees it.

## Rules

### The night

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
  refusal — and in person the buttons stay all night. **✅ is on every open prompt** (the `ok` option, never grey —
  Q20): green while the seat has a pick it may still confirm, plain before and after — which depends on the seat's own
  pick, never its role (a wolf whose pack a deadline decided shows as confirmed: `myConfirmed`, `pickFinal`). Its
  refusals read alike for every role: `confirmed` (a decided wolf too), then `no_pick` (the witch before the wolves
  too). **Once confirmed, the prompt says no name and no button keeps its ✓** ("✅ 已確定（選了誰：按 👁 看）", the
  review's F6): the pick is in every role's 👁 — a decoy's says whom it suspected. The seer's check and the witch's potion happen at the confirmation. At a deadline
  or ⏭️, an unconfirmed pick stands, like Avalon's Lady and Assassin — **folded from `DefaultsApplied` itself**
  (`nightDefaults`), never a `NightMove` per seat: their count after a system move would say how many of the awaited
  were wolves.
- **The pack decides once every living wolf has confirmed**, from the confirmed picks, and **the last wolf to confirm
  can't leave the pack split** — under 'plurality' not a tie (`wolf_tie`, naming the tied picks; joining one of them
  always resolves it), under 'agree' not a pick that differs from one confirmed (`wolf_agree`). Both refusals are
  secret. Each wolf's 👁 shows the pack's picks with ✓. At a deadline the picks that are in decide (`WolvesDecided`, a
  tie: no kill). Fake wolves (`autoplay`) follow the latest pick of a packmate (`order`) and confirm once every wolf
  has picked, so a person playing a wolf leads the fakes.
- **The witch gets the narrator's two questions** (the second live check, 2026-10-05; `witchAsks`), each a pick and ✅:
  the antidote while she can save tonight's target (any other seat: the secret `witch_save_only`), and — after her ✅
  on 🙅, which starts her pick again (`saveDeclined`) — the poison, on anyone but herself, the target too. A save is
  the night's one potion; with the poison gone, 🙅 to the antidote ends her night, and so does a deadline on either
  question. In person, the moment after that first ✅ her prompt asks for a pick again where everyone else's says
  confirmed: an accepted glimpse, as visible as the narrator waking her.
- **The two-part night** (Q27, the two-account live check; `twoPart`, a house rule at the end of `fields`, on by default in
  person, in effect only with decoys): every living seat's first pick is its role's move — **the witch's a suspect**,
  no `witch_wait` — kept in `night.first` (dawn, `nightRecord` and the suspects read `rolePick`); once the pack decides
  (`packDecides`: the last wolf's ✅, `WolvesDecided`, a wolf taken out) `openPartTwo` gives everyone through the first
  part — and a wolf the deadline overtook — the second part at once: two questions each (`night.answered` counts
  0–3), the witch's antidote then poison **every night** — **a step whose potion she can't use is a guess, like anyone's**
  (Q33, the owner's friends in person, 2026-10-11: a witch stuck there tapping silent refusals for a minute and a half):
  the antidote's when `canSave` is false, the poison's on a night she saves or with no poison left — any seat or 🙅 is
  accepted and the confirmation uses nothing; the antidote's step while she can save still refuses another seat
  (`witch_save_only`, secret), and the poison never takes herself (`witch_poison_self`); `night.saving` until her
  poison's ✅ writes `night.witch` — a guess for anyone else. Steps 2 and 3 say to everyone "按了沒反應？按「👁 看身分」看為什麼。".
  `pendingAtNight` is everyone with a question open; `pickFinal` is ✅ alone; the second part's deadline is half a
  night after the decision; defaults finish every question (`confirmTwoPart` in a loop). Each seat's progress and the
  witch's `saving` are secret (the property flips them). The prompt's title names the step, the same for every role at
  that point ("第 1 夜 · 第 2／3 步", "3 步都完成了 ✅"; the owner's check, 2026-10-09), and the wait after step 1 says
  steps 2 and 3 appear in that same message — an edit, never a buzz: only phones through step 1 would ring, and no wolf
  is still on it once the pack has decided. A deal without the setting plays in one part: no
  rules-version bump.
- **Every seat's move at night is one `NightMove`** (S6) — a pick, and its confirmation (`confirm: true`): the runtime
  logs a dispatch's seat and event types, so the wolves' decision is folded from the last wolf's confirmation, the
  witch's potion is her confirmation with `save`, and dawn always comes from the system's own `dawn` deadline — never
  an event after a seat's tap that would say who the witch, a wolf or the last to act was. `WolvesDecided` exists only
  for the system (a deadline, ⏭️). Since a confirmed pick is final for everyone, nobody's log line follows their own
  confirmation. By day (P5) an event may name what it is when it is public the moment it happens — `Shot`,
  `SelfDestructed`, `Dueled`, `BadgeMoved` — but a choice still secret is one event type whatever it is (`RunPicked`,
  `WithdrawPicked`, `BadgePicked`), and `Shot` names no role (the hunter's and the wolf king's alike).
- **The night is one phase** (`night:N`): the step doesn't move while the wolves pick, when they decide, or when the
  witch acts, so prompts are edited in place (an edit doesn't buzz: the witch's turn can't be heard). The board and
  the night prompt say publicly when the wolves have decided, like a narrator's "狼人請閉眼".
- **Dawn tells nothing in person:** it comes at the shortest night (plus up to 10 s, drawn at nightfall) or a few
  seconds after the last move (drawn at nightfall too), whichever is later (06 §4). Online there is no wait.
- **Who acts at night is never public:** `awaited` at night is only for the runtime (🔔, ⏭️, the halfway reminder) —
  with decoys on it includes everyone who hasn't picked — and a night's `DefaultsApplied` is secret; ⏭️'s question
  never names anyone at night. **`waitSecret` is the whole night** (Q21): the host's 🔔/⏭️ stay all night and 🔔 says no
  count. **`skipAfter`**: ⏭️ waits for the shortest night plus `NIGHT_SKIP_GRACE_MS` (30 s). A host's night skip is
  public at dawn without its seats (the view's `hostSkips`: "⏭️ 房主略過了夜晚"), and its question says what it does
  (a pick made stands; the witch still gets her turn). **With decoys off** (online) the log's tap lines still show who
  acts at night: the owner turns 🌙 夜晚大家都點 on at an online table they play at (Q19, decided 2026-10-06; off stays the
  online default).
- **Causes of night deaths are hidden until the end** (06 §4): views carry the seats, `cause: null`. The poisoned
  hunter learns he can't shoot in his own popup only.

### Deaths and the day

- **The board is public:** 💀, ⭐ the sheriff, who shot and as what, a revealed idiot, the knight who duelled, a
  werewolf that self-destructed or lost a duel, the speaker, who has voted — never how, never a hidden role before the
  end. The dead see every role only in their 👁 popup, only at a 上帝視角 table (off in person), and **only once their own
  badge and step are over** (`deadSight`: not while the seat is in `queue`, at its step or its badge — the two-account
  live check found every role on screen during a hunter's aim; the secrecy property's model says the same now).
- **One day section, no news messages (the live check):** `sections` is one slot, `day` — the latest day in the order
  it happened: the election (P5), the night's deaths (told after it), shots, the badge, a self-destruct, a duel, the
  vote seat by seat with its PK, the idiot's card — edited in place and silent; `announce` says only the end. Dawn and
  a shot don't buzz: the next prompt does. **A shot (the hunter's, the wolf king's, the white wolf king's take), a
  self-destruct or a duel moves it to the bottom** of every chat (`bump`: how many the log has; P5's live check — "there
  should be some messages after 白狼王, 騎士, or even 獵人 activated their 技能", without spamming the room).
- **The day is told in order (P5):** `log` is the public moments (the election, a dawn, a shot, the badge, a
  self-destruct, a duel, an exile vote), and the board, the day section, the record (📜) and the review walk it. A sheriff
  vote is told with its election.
- **Every death gets the same step** (last words when the rules give them, and the moment to use an ability): a
  button per living seat and ⏭️. **Anyone's aim is accepted** (`Aimed`, the review's F10) and 💥 then shows for
  everyone; only an ability's 💥 is accepted (anyone else's: the secret `no_ability`, `poisoned`, `ability_lost`) — so
  a hunter who doesn't shoot stays hidden, on screen and in the log, and the wolves never learn who wasn't the hunter.
- **The exile vote is confirmed too** (the second live check): a candidate or 🙅 (`vote`, changeable), then ✅
  (`confirm` in the vote stage → `VoteConfirmed`); a confirmed ballot is final and its prompt has no buttons; the
  board's ✅ (`vote.voted`) is a confirmed ballot — a pick alone is secret; the last ✅ reveals. At a deadline or ⏭️
  an unconfirmed pick counts and a missing one abstains; `Reveal.late` names the voters overtaken, so the day section
  says which.
- **Self-votes are each table's custom** (`selfVote`, 投給自己, a house rule at the end of `fields`; Q24): allowed by
  default; when not, `choicesOf` leaves the voter's own seat out of an exile vote's buttons and `decide` refuses it
  (`vote_self`). A deal without the setting plays as allowed.
- **No typed moves:** Werewolf has no `parseText` (the second live check) — every move is a button; online, text is
  table talk: `talk` gives the pack its channel at night, the speaker and the dying by day, the dead among themselves —
  and nobody ("💬 現在不能聊天") the rest of the time.

### The sheriff and the day's abilities

- **The sheriff election comes before the first night's deaths are told (P5, 06 §5):** at the first dawn (`electionDue`)
  the night is **held** — `tonight` stays set, nobody's death is applied — so the night's dead decide, run and vote like
  everyone; `DawnBroke` follows the election's end. Views never show a held death (`heldDawn` is public, the deaths
  aren't). A 上警 choice is secret until everyone has decided (`RunPicked` is one event type either way); only who
  never ran votes, a candidate who withdrew (`Withdrew`) has no vote; a tie gets one PK with the same voters; a second
  tie, no votes, nobody or everyone running, or every candidate withdrawn loses the badge; a lone candidate is elected.
  **When the held night's deaths decide the game, there is no election** (`nightDecides`, the review's F16): dawn is
  told at once.
- **The campaign's prompts:** the speaker's speech prompt has 🏳️ too; every other candidate gets a `campaign` prompt
  (🏳️ 退水 then ✅), **silent** — each speaker is a phase, so it comes again with every one, and only the speaker's turn
  should buzz.
- **The sheriff:** 1.5 votes in the exile vote and its PK (counted in half votes; `Reveal.sheriff` says whose); the
  day's speeches from beside the lowest night death, or the sheriff on a quiet night, one way round, the sheriff last
  (`DirectionAsked`, `dayOrder`); the badge passed or torn at their death — a `badge` stage before their step — or when
  a sheriff idiot shows the card, never to a revealed idiot. Public, all of it: the sheriff's screens may differ from
  others'.
- **⚡ 發動技能 (the owner's P5 live check):** while a day ability could be used (`dayAbilities`: the self-destruct
  while the day talks, with the house rule on; the duel in the day's speeches while the table's knight hasn't
  duelled — public facts only), every living player's latest message carries ⚡ — the prompt they have (上警, a speech,
  the campaign's 退水, a sheriff vote), else a silent `ability` prompt of its own saying who speaks — **the same for every
  role**. Its options are `aside` (nobody waits for them). A press (`ability`, `AbilityOpened`: one event type for
  anyone, so the log names no role) opens **the opener's own** screen (the owner's second look, 2026-10-06: the knight
  saw only 💥 in the election): `ownAbilities` — the knight's ⚔️ per other living player while he may duel, a
  werewolf's 💥 while it may self-destruct (`take` for the white wolf king), else why not (`duel_later`, `duel_used`,
  `boom_off`), or `none` — in the prompt's `context.mine`, and ↩️ (`AbilityClosed`). The buttons are `/duel`'s and
  `/boom`'s own actions, and `decide` still checks them. An opened screen shows its owner's role on their phone: the
  owner's choice, after the player's own tap. `armed` closes when the day stops talking (in `evolve`). Opening it adds
  an event, so it shifts every later draw of a seeded game.
- **`/boom` and `/duel` are typed too** (`commands`): no wolf-only or knight-only button (06 §9). Every refusal
  that would say a role is secret — and the self-destruct's has the same words for a wolf at the wrong moment as for
  anyone else. A self-destruct is allowed while the day talks or elects (not in the exile vote, nor at a step): the wolf
  dies without last words, its step comes (the white wolf king's take; the same step for every boom), and the day ends;
  in the election it loses the badge (or `campaignBoom: next_day` defers the election, keeping its candidates, once).
  The duel only during the day's speeches (and a PK's), never in the election: a wolf duelled dies with no step (no
  ability), night falls; else the knight dies and the speeches go on (`SpeechesResumed` after a sheriff knight's badge).

### Phases, roles and the table

- **Rules live in `decide` only**, the prompts are the allow-list a press is looked up in. Phases: `night:N`,
  `enlist:<day>` (the 上警 choice), `death:<seat>` (a seat dies once), `badge:<seat>` (a seat holds the badge once),
  `direction:<day>`, `speech:<day>:<day|pk|sheriff|sheriffPk>:<seat>`, `vote:<day>:<day|pk|sheriff|sheriffPk>`, `over`;
  `day` is only ever a moment inside one command. Werewolf's callback namespaces: `nt` (night), `en` (上警), `cp` (the
  campaign's 退水), `dt` (a death's step), `bd` (the badge), `dr` (the sheriff's order), `sp` (a speech), `v` (a vote),
  `ab` (⚡ 發動技能's own prompt).
- **A new setting goes at the end of `fields`:** a ⚙️ button carries its field's index.
- **The role registry (P5):** `ROLE_DEFS` says what each role is — its side for the 屠邊 check (every kind of
  werewolf is a wolf), its night task, the deaths after which it may shoot (the hunter: all but the poison; the wolf
  king: an exile or the pack's kill, never a skill's death nor his own self-destruct), its self-destruct (`take`: the
  white wolf king takes one along) and its duel (the knight). The rules ask the registry (`isWolf`, `ability`), not role
  names. A new role is an entry there, its copy, its placeholder (every role needs one) and its tests — under its
  reserved id when it has one (moved from `RESERVED_ROLES`, its `art/` folder already in git); the special wolves
  replace plain ones in the 自訂 count, and a role toggle goes at the end of `fields`.
- **A seat that leaves (Q22):** `leave` → `SeatLeft` (public, `departed`): the seat plays on as an empty chair (its
  defaults) until the host's 🚪 (`remove`, a living departed seat) → `SeatRemoved`: dead, cause `left` — no step, no
  last words, no ability, the role told at the end, the badge lost (the `left` moment says so) — then the win check and
  `withoutSeat`: the night forgets its move (a pack waiting only for it decides), the speeches pass its turn (the last
  one opens the vote), the vote drops it as voter and candidate (a ballot for it is cast again; the last ✅ reveals),
  the election reveals the runs or elects a lone candidate, a sheriff gone at the order's choice starts the speeches,
  an idiot sheriff gone at his badge step loses it. The outcome marks it `left`: no result in the statistics.
- **Rules version 4** (2: the night's confirmation; 3: the vote's, the witch's two questions, the night's defaults in
  `DefaultsApplied`; 4: the sheriff, the self-destruct, the advanced roles, `Aimed`/`Shot` for every shooter): a change
  to what the events mean is a new version, so a game in progress at the deploy ends with a notice instead of replaying
  wrongly; the stats rebuild skips the older games.
- **Images:** `assets/` beside `src/` — `manifest.json`, `roles/<role>.png` (placeholders: replace a file under the same
  name) and `CREDITS.md`; every role in `ROLES` needs its placeholder (the bot's assets test checks). **The role
  pictures** are in the repo's `art/werewolf/roles/<role>/` (20261012_role-images): `GameDef.art` names its folders —
  `ROLES`, `RESERVED_ROLES` (`roles.ts`: the 26 roles of the friend's card page not built yet, from 守墓人 to 三兄弟) and
  `EXTRAS` (the card back, the badge).

### The owner's dev tools

- **The owner's dev tools** (dev only, 2026-10-12; [16](../../.tasks/analysis/20261002_party-game-telegram-bot/16_dev-role-pick-and-shield.md),
  06 §14): `setup` swaps a pinned role in after the shuffle (`pinRoles`) and deals a `StanceSet` for a seat with a 矛盾
  from the start. A seat has one stance or none: `state.stances`, the `stance` action (the system's only — `not_a_seat`
  from anyone else; no prompt offers it), `StanceSet` (public; 16's first build's `Shielded` is still folded, never
  written). **The shield (盾) is a rule in `decide`:** while a seat's is on (`shieldedNow`), nobody else's move
  may take it out: a wolf's pick and the witch's poison (`harmfulPick`) are refused `shielded`, **secretly**; it is no
  choice in an exile vote (`choicesOf`) and a ballot for it is refused; a dying player's aim at it is refused in words
  alike for everyone (the step still lists it: the screen draws every living seat); the knight's duel on it is refused
  secretly whatever it is, and ⚡'s screen has no ⚔️ for it; a kill or poison decided on it before it came on does
  nothing at dawn (`nightDeaths`). **Turning it on** (`shieldOn`) takes it out of what already aims at it — the wolves'
  picks (confirmed ones too, while the pack hasn't decided, or `wolf_tie` could leave the last wolf stuck), the
  witch's unconfirmed poison, exile ballots (cast again), a dying player's aim. Its own moves stay its own. **Fake
  players** aim elsewhere (a pick of it counts as none). `view.shielded` puts 🛡️ on the board. **The spear (矛) is the
  fake players' policy, not a rule** (`spearFor`; `decide` doesn't change, a person's moves stay theirs): whenever a
  fake would target, it targets the speared seat — the pack's kill (a wolf's own seat too, unless a packmate confirmed
  another pick: never a fake ✅ on a tie), the seer's check, the poison (unless the kill is on it), a shot or a take,
  the knight's duel, a ballot, the badge — and never protects it (the guard, the antidote); how often a fake acts
  doesn't change, so without a spear every draw is what it was. `view.speared` puts 🔱 on the board. `seatRoles` gives
  🔮 透視 who holds what (`out` once dead). No rules-version bump: a game without them plays as before.

**The review before P6's gaps** ([14](../../.tasks/analysis/20261002_party-game-telegram-bot/14_review-before-p6.md),
2026-10-06) are **fixed on `fix/p5-review`** — the invariants above: the confirmed pick off the prompt (F6), the host's
night controls (F2, F4, F5), anyone's aim (F10), leaving (F9), self-votes (F15) and no election after a decided night
(F16). The role-specific refusal words (F7) stay in `copy.ts`, marked `secret`: the runner shows them online only, and
in person in the seat's 👁.

**The two-account live check's gaps** ([15](../../.tasks/analysis/20261002_party-game-telegram-bot/15_two-account-live-check.md),
2026-10-06) are **fixed on `feat/live-check-2`**: `deadSight` waits for the seat's own steps (L1, the property's
`classOf` too); `witchDone.saved` names the seat she saved (L2: it read `view.kill`, null once the antidote was
spent); a 同守同救 death is told in `nightActions` and the guard's and witch's 👁 say the rule while it can bite
(`clashKills`, L4).

## Gotchas

None of its own; every game's: [the engine's](../engine/AGENTS.md#gotchas).

## Tests

`test/dev.test.ts` is the owner's dev tools' (16): a pinned deal, and the shield move by move — from the deal, the
system's only, the wolves and the poison refused secretly while harmless picks pass, dawn sparing a kill decided before,
turning it on undoing picks, ballots and an aim, the duel, off again — with a property over 150 random games (the pinned,
shielded seat 1 is always the witch and never dies of anyone else's move); then the spear — one at a time with the
shield, the fake wolves, seer, guard and witch on it or off it, a night of fakes killing the speared hunter, shots,
ballots and duels — with a property over 120 random games (every fake aim, duel, ballot and badge it can draw goes to
seat 1, which dies in more than 90% of them); and `seatRoles`. `test/full.test.ts` is P5's: the registry and 自訂's special wolves, the election (held before the dawn, secret
choices, 退水, the PK, every way it ends, the deadline), the sheriff (the order, 1.5 votes, the badge — the idiot's too),
the self-destruct (refusals, the badge lost or the election deferred, the white wolf king's take), the wolf king's
shots, the knight's duel both ways and a sheriff knight's, and the new stats; `test/ui-full.test.ts` P5's screens.
`test/rules.test.ts` is 06 §13's matrix (the dawn table first: guard × save × poison × target, 空刀, 同守同救 both
ways, the poisoned hunter; the witch's two questions, self-save, potions and sight; the guard's nights; picks changed
until ✅ and final after it; the wolves' decision on the last confirmation, the tie it can't leave and the "agree"
rule; one `NightMove` per move; the shortest night; the day's steps, speeches, the vote and its ✅, the PK, the
idiot, the hunter; the win checks in action order; deadlines and defaults (one `DefaultsApplied` at night, a pick
standing — the witch's on either question — and an unconfirmed ballot counting); table talk; no typed input; stats).
`test/full.test.ts` also holds the review's fixes (a seat that leaves at each stage, self-votes, no election
after a decided night). `test/properties.test.ts` plays hundreds of random games with fast-check — the log a seat's move makes, whatever its role (C3), termination, exact replay, determinism,
consistent deaths, and secrecy: a flipped pick or confirmation (hidden from all but its maker, and a wolf's from all
but the pack), the
witch's decision and potions, last night's guard, a ballot, a 上警 choice, a 退水 not confirmed, the badge's pick,
and roles swapped between seats a viewer can't tell apart (a werewolf that self-destructed or lost a duel shows its
side, a shooter or the knight its role); and the same night prompt (✅ by the seat's own pick only) and death step for
everyone. `test/ui.test.ts`
checks that the board, the night
prompt, the death step and the role card look the same for every role, popups fit 200 characters at twelve seats, and
English has no Chinese left in it.

## Read more

Design: [06](../../.tasks/analysis/20261002_party-game-telegram-bot/06_game-werewolf.md).
