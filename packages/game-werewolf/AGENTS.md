# packages/game-werewolf — AGENTS.md

`@boardless/game-werewolf`: 狼人殺 (Werewolf, the Chinese 屠邊 ruleset) with the bot as 主持人 — the core game and the full
game: the sheriff, the self-destruct, and the first advanced roles from a role registry. It implements the contract
in [`packages/engine/AGENTS.md`](../engine/AGENTS.md): read it first (Claude Code loads it with this guide).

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
src/ui.ts         the screens: the card (`card`, a function per stage, ⚡ added to any), 👁, the result, the review, the
                  record; for AI seats' requests only, the role card, the public board, the prompts and the day section
```

## Rules

A rule's "Check:" is a file in `test/` and the test, or its `describe`, that holds it.

### The card

- **People play on one card** (`card()`; the engine's rule): what is asked and the day; who is still in, the sheriff, who is
  out; the day's last three pieces of news (the last two in the night after), the latest vote among them seat by seat; who runs
  for sheriff; a rule that decides this very question. Everything else is behind 📜. The board, the prompts and the day section
  must go on saying the same: an AI seat reads those. Check: `card.test.ts`; the bot's `werewolf-card.test.ts`, over random
  games. Why: who died and who voted for whom are what a speech and a vote are judged on.
- **The same words and buttons for every living player at the same moment,** but for 你 and their own pick, and a table alike on
  every card, the dead's too: a role is only behind 👁, and after the tap on ⚡. By night no card says whom the table waits for
  (no `waits`). Check: `card.test.ts`, the night, and at every step of random games.
- **By night, in person, every living player's phone rings once at nightfall, then none until dawn** but by 🔔 or
  the halfway reminder, which ring them alike again; whoever moves, every other card changes as often as the next. A dead
  player's phone doesn't ring (`out`): the whole table knows. Check: the bot's
  `werewolf-card.test.ts`, what the phones on one table must not tell.
- **Nothing is under a finger that wasn't there** (the engine's rule): ✅ is there from the start; 💥 stands beside ⏭️ once a
  dying player aims; ✅ 確定退水 comes above everything, ↩️ 不退了 exactly where 🏳️ was; opened, ⚡ puts 💥 above everything and
  ↩️ where it stood itself; 競選 and 退水 have a line each from the start (「退水：無」). Check: `card.test.ts`, the election and ⚡.
- **What the wolves say at night leaves their chats at dawn** (`passing`), and an online talk's first lines say who reads what
  and when (`talkNote`). Check: the bot's `werewolf.test.ts`, the wolves' talk. Why: 🐺 in a chat by day is a role on a screen.

### The night

- **In person every living player gets the same night card and prompt (S4)** while decoys are on (the in-person default): the
  same words, a button per living seat, 🙅, ✅, the 👁 row (`peek: true`), and the same toast for every pick and every
  ✅. What a pick means — kill, protect, check, save, poison, or a "suspect" that does nothing — is only in the role's
  👁. Check: `ui.test.ts`, the night prompt (each role's screen, side by side), and `properties.test.ts`, the same
  night prompt (every living seat, through random games). Why: a glance at a neighbour's phone must tell nothing.
- **A pick a role may not make gets a secret popup, never a missing button** (the guard on last night's player, the
  witch before the wolves have decided). The role-specific refusal words (F7) stay in `copy.ts`, marked `secret`: the
  runner shows them online only, and in person in the seat's 👁. Check: `rules.test.ts`, the guard and the night in
  person.
- **The night prompt's line about 👁 (an AI seat reads it) names every role it keeps up to date** (the wolves, the
  witch, the seer). Why: a line naming only the reader's role would be a secret in a message's text.
- **Every night pick is confirmed with ✅, and final once confirmed:** a pick (`night`) can change until the seat's
  `confirm`; after it a tap gets the same non-secret `confirmed` refusal, and in person the buttons stay all night.
  The seer's check and the witch's potion happen at the confirmation. Check: `rules.test.ts`, the wolves.
- **✅ is on every open prompt, and looks as the seat's own pick says, never its role:** the `ok` option, never grey
  (Q20), green while there is a pick to confirm, plain before and after (a wolf whose pack a deadline decided shows as
  confirmed: `myConfirmed`, `pickFinal`). Its refusals read alike: `confirmed` (a decided wolf too), then `no_pick`
  (the witch before the wolves too). Check: `properties.test.ts`, the same night prompt.
- **A confirmed prompt names nobody, and no button keeps its ✓** ("✅ 已確定（選了誰：按 👁 看）"): the pick is in every
  role's 👁 — a decoy's says whom it suspected.
- **At a deadline or ⏭️ an unconfirmed pick stands** (like Avalon's Lady and Assassin), **folded from
  `DefaultsApplied` itself** (`nightDefaults`), never a `NightMove` per seat. Why: their count after a system move
  would say how many of the awaited were wolves.
- **The pack decides once every living wolf has confirmed, and the last to confirm can't leave it split:** under
  'plurality' not a tie (`wolf_tie`, naming the tied picks; joining one always resolves it), under 'agree' not a pick
  differing from one confirmed (`wolf_agree`), both secret. Each wolf's 👁 shows the pack's picks with ✓; at a deadline
  the picks that are in decide (`WolvesDecided`; a tie, no kill). Fake wolves (`autoplay`) follow a packmate's latest
  pick (`order`) and confirm once every wolf has picked, so a person playing a wolf leads them. Check:
  `rules.test.ts`, the wolves.
- **The witch gets the narrator's two questions** (`witchAsks`), each a pick and ✅: the antidote while she can save
  tonight's target (another seat: the secret `witch_save_only`), then — after her ✅ on 🙅, which starts her pick
  again (`saveDeclined`) — the poison, on anyone but herself, the target too. A save is the night's one potion; with
  the poison gone, 🙅 to the antidote ends her night, as a deadline on either question does. In person, after that
  first ✅ her prompt asks again where everyone else's says confirmed: an accepted glimpse, as visible as the narrator
  waking her. Check: `rules.test.ts`, the witch.
- **The two-part night** (Q27; `twoPart`, a house rule, on by default in person, only with decoys): **every living
  seat's first pick is its role's move** — the witch's a suspect, no `witch_wait` — kept in `night.first` (dawn,
  `nightRecord` and the suspects read `rolePick`). Once the pack decides (`packDecides`: the last wolf's ✅,
  `WolvesDecided`, a wolf taken out), `openPartTwo` at once gives the second part to everyone through the first, and
  to a wolf the deadline overtook: two questions each (`night.answered` counts 0–3), the witch's antidote then poison
  every night. A deal without the setting plays in one part: no rules-version bump. Check: `rules.test.ts`, the
  two-part night.
- **A second-part step whose potion the witch can't use is a guess, like anyone's** (Q33): the antidote's when
  `canSave` is false, the poison's on a night she saves or with no poison left — any seat or 🙅 is accepted and the
  confirmation uses nothing. The antidote's step while she can save still refuses another seat (`witch_save_only`,
  secret), the poison never takes herself (`witch_poison_self`), and `night.saving` holds until her poison's ✅
  writes `night.witch` — a guess for anyone else. Steps 2 and 3 say to everyone "按了沒反應？按「👁 看身分」看為什麼。".
  Why: Gotchas, the stuck witch.
- **The two-part night's progress is secret, and every prompt reads alike at each point:** `pendingAtNight` is everyone
  with a question open, `pickFinal` is ✅ alone, the second part's deadline is half a night after the decision, and
  defaults finish every question (`confirmTwoPart` in a loop); each seat's progress and the witch's `saving` are secret
  (the property flips them). The title names the step ("第 1 夜 · 第 2／3 步", "3 步都完成了 ✅"); after step 1 the wait
  says to keep looking at the phone: steps 2 and 3 come as an edit, never a buzz. Check: `ui.test.ts`, the night
  prompt. Why: only phones through step 1 would ring, and no wolf is still on it once the pack has decided.
- **The night's ⏰ is one for everyone and stretches on public grounds only:** once the wolves decide late, by half a
  night, in a one-part night whether or not a witch is left to act (`deadlines`). Check: `rules.test.ts`, one deadline
  for everyone. Why: every night prompt shows it, so a stretch for the witch alone told a seer still picking whether she
  was alive and done (fixed in `fix/werewolf-night-deadline`).
- **Every seat's move at night is one `NightMove`** (S6), a pick or its confirmation (`confirm: true`): the wolves'
  decision is folded from the last wolf's confirmation, the witch's potion is her confirmation with `save`, dawn
  always comes from the system's own `dawn` deadline, and `WolvesDecided` is the system's alone (a deadline, ⏭️); since
  a confirmed pick is final for everyone, nobody's log line follows their own confirmation. Check:
  `properties.test.ts`, the log. Why: the runtime logs a dispatch's seat and event types, so an event after a seat's
  tap would say who the witch, a wolf or the last to act was.
- **By day an event names what it is only when that is public the moment it happens** (`Shot`, `SelfDestructed`,
  `Dueled`, `BadgeMoved`); a choice still secret is one event type whatever it is (`RunPicked`, `WithdrawPicked`,
  `BadgePicked`), and `Shot` names no role (the hunter's and the wolf king's alike). Check: the same property.
- **The night is one phase** (`night:N`): the step doesn't move while the wolves pick, when they decide or when the
  witch acts, so cards are edited in place; they say publicly when the wolves have
  decided, like a narrator's "狼人請閉眼". Why: an edit doesn't buzz, so the witch's turn can't be heard.
- **Dawn's timing tells nothing in person:** the shortest night (plus up to 10 s) or a few seconds after the last
  move, whichever is later, both drawn at nightfall (06 §4); online, no wait. Check: `rules.test.ts`, the night in
  person. Why: a dawn at the last tap would say whose tap it was.
- **Who acts at night is never public:** `awaited` at night is the runtime's alone (🔔, ⏭️, the halfway reminder) and
  with decoys on holds everyone who hasn't picked; a night's `DefaultsApplied` is secret; ⏭️'s question names nobody
  at night. **`waitSecret` is the whole night** (Q21): the host's 🔔/⏭️ stay all night and 🔔 says no count.
  **`skipAfter`**: ⏭️ waits for the shortest night plus `NIGHT_SKIP_GRACE_MS` (30 s). Check: `rules.test.ts`,
  deadlines and ⏭️.
- **A host's night skip is told at dawn without its seats** (the view's `hostSkips`: "⏭️ 房主略過了夜晚"), and its
  question says what it does: a pick made stands; the witch still gets her turn.
- **With decoys off (online), the log's tap lines show which people act at night:** the owner turns 🌙 夜晚大家都點 on
  at an online table they play at with other people (Q19; off stays the online default). AI seats have no line at
  night, decoys or not ([the bot's `ai/`](../../apps/bot/src/ai/AGENTS.md#asking-ai-seats-playersts)).
- **A night death's cause is hidden until the end** (06 §4): views carry the seats, `cause: null`; the poisoned hunter
  learns he can't shoot in his own popup only.
- **A 同守同救 death is told** in `nightActions`, and the guard's and the witch's 👁 say the rule while it can bite
  (`clashKills`). Check: `ui.test.ts`, the end (15 L4).

### Deaths and the day

- **The board is public:** 💀, ⭐ the sheriff, who shot and as what, a revealed idiot, the knight who duelled, a
  werewolf that self-destructed or lost a duel, the speaker, who has voted — never how, never a hidden role before the
  end. Check: `ui.test.ts`, the board is public.
- **The dead see every role only in their 👁, only at a 上帝視角 table (off in person), and only once their own badge and
  step are over** (`deadSight`: not while the seat is in `queue`, at its step or its badge; the secrecy property's
  model, `classOf`, too). Check: `full.test.ts`, 上帝視角 after one's own steps. Why: Gotchas, the dying hunter.
- **One day section, no news messages** (for AI seats; people have the news on their card): `sections` is one slot,
  `day`, the latest day in the order it happened (the election, the night's deaths told after it, shots, the badge, a
  self-destruct, a duel, the vote seat by seat with its PK, the idiot's card). `announce` says only the end (`onCard`).
  Dawn and a shot don't buzz: the next question does. Check: `ui.test.ts`, the day.
- **The day is told in order:** `log` is the public moments (the election, a dawn, a shot, the badge, a self-destruct,
  a duel, an exile vote), which the board, the day section, the record (📜) and the review walk; a sheriff vote is
  told with its election.
- **Every death gets the same step**, last words when the rules give them and the moment to use an ability: a button
  per living seat and ⏭️. **Anyone's aim is accepted** (`Aimed`) and 💥 then shows for everyone; only an ability's 💥
  is accepted (anyone else's: the secret `no_ability`, `poisoned`, `ability_lost`). Check: `properties.test.ts`, the
  same step. Why: a hunter who doesn't shoot stays hidden, on screen and in the log, and the wolves never learn who
  wasn't the hunter.
- **The exile vote is confirmed too:** a candidate or 🙅 (`vote`, changeable), then ✅ (`confirm` in the vote stage →
  `VoteConfirmed`), final, its prompt then without buttons; the board's ✅ (`vote.voted`) is a confirmed ballot — a
  pick alone is secret — and the last ✅ reveals. At a deadline or ⏭️ an unconfirmed pick counts and a missing one
  abstains; `Reveal.late` names the voters overtaken, so the day section says which. Check: `rules.test.ts`, the day.
- **Self-votes are each table's custom** (`selfVote`, 投給自己, a house rule; Q24), allowed by default: when not,
  `choicesOf` leaves the voter's own seat out of an exile vote's buttons and `decide` refuses it (`vote_self`). A
  deal without the setting plays as allowed.
- **No `parseText`: every move is a button** (`/boom` and `/duel` are commands, below), and online, text is table talk:
  `talk` gives the pack its channel at night, the speaker and the dying by day, the dead among themselves, and nobody
  ("💬 現在不能聊天") the rest of the time. A speech or last words that end without a word typed are told in the talk
  (`turnEnded`), but not a candidate's who withdrew, nor one a self-destruct cut short. Check: `rules.test.ts`, table talk
  online.

### The sheriff and the day's abilities

- **The sheriff election comes before the first night's deaths are told** (06 §5): at the first dawn (`electionDue`)
  the night is **held** — `tonight` stays set, nobody's death applied — so the night's dead decide, run and vote like
  everyone, and `DawnBroke` follows the election's end. Views never show a held death (`heldDawn` is public, the
  deaths aren't). **When the held night's deaths decide the game, there is no election** (`nightDecides`): dawn is
  told at once. Check: `full.test.ts`, the sheriff election.
- **A 上警 choice is secret until everyone has decided** (`RunPicked` is one event type either way). Only who never
  ran votes, and a candidate who withdrew (`Withdrew`) has no vote; a tie gets one PK with the same voters; a second
  tie, no votes, nobody or everyone running, or every candidate withdrawn loses the badge; a lone candidate is elected.
- **In the campaign only the speaker's prompt buzzes:** the speaker's speech prompt has 🏳️ too; every other
  candidate gets a **silent** `campaign` prompt (🏳️ 退水 then ✅). Why: each speaker is a phase, so the prompt comes
  again with each.
- **Everything about the sheriff is public, so the sheriff's screens may differ from others':** 1.5 votes in the exile
  vote and its PK (counted in half votes; `Reveal.sheriff` says whose); the day's speeches from beside the lowest
  night death, or the sheriff on a quiet night, one way round, the sheriff last (`DirectionAsked`, `dayOrder`); the
  badge passed or torn at their death — a `badge` stage before their step — or when a sheriff idiot shows the card,
  never to a revealed idiot. Check: `full.test.ts`, the sheriff.
- **⚡ 發動技能 is the last of the game's rows on every living player's card, the same for every role, while a day ability
  could be used** (`dayAbilities`, public facts only: the self-destruct while the day talks, with the house rule on; the duel
  in the day's speeches while the table's knight hasn't duelled): on their prompt (上警, a speech, the campaign's 退水,
  a sheriff vote), else on a silent `ability` prompt of its own saying who speaks. Its options are `aside` (nobody
  waits for them). Check: `properties.test.ts`, ⚡ alike; the bot's `werewolf-card.test.ts`, ⚡ by day.
- **A press opens the opener's own screen, and the log names no role:** `ability` → `AbilityOpened`, one event type
  for anyone; `ownAbilities` — the knight's ⚔️ per other living player while he may duel, a werewolf's 💥 while it may
  self-destruct (`take` for the white wolf king), else why not (`duel_later`, `duel_used`, `boom_off`), or `none` — in
  the prompt's `context.mine`, with ↩️ (`AbilityClosed`). The buttons are `/duel`'s and `/boom`'s own actions, which
  `decide` still checks; `armed` closes when the day stops talking (in `evolve`). The screen shows the opener's role on
  their phone: the owner's choice, after the player's own tap. Check: `full.test.ts`, ⚡ 發動技能.
- **`/boom` and `/duel` are typed too** (`commands`): no wolf-only or knight-only button (06 §9). Every refusal that
  would say a role is secret, and the self-destruct's has the same words for a wolf at the wrong moment as for anyone
  else.
- **An AI seat's fallback never self-destructs** (`autoplay` with `playsFor: 'fallback'`): a fake wolf does now and
  then, in the campaign and the day's speeches, but a fallback stands in for an AI player who didn't choose, and a
  self-destruct ends the day and kills the wolf. Every other move is a fake's, the knight's duel too. Check:
  `full.test.ts`, self-destruct. Why: staging's AI check, with the AI service stopped, lost a wolf and the badge to it.
- **A self-destruct is allowed while the day talks or elects** (not in the exile vote, nor at a step): the wolf dies
  without last words, its step comes (the white wolf king's take; the same step for every boom), and the day ends; in
  the election it loses the badge (or `campaignBoom: next_day` defers the election once, keeping its candidates).
- **The duel only during the day's speeches** (and a PK's), never in the election: a wolf duelled dies with no step
  (no ability) and night falls; else the knight dies and the speeches go on (`SpeechesResumed` after a sheriff
  knight's badge). Check: `full.test.ts`, self-destruct and the knight.

### Phases, roles and the table

- **The phases:** `night:N`, `enlist:<day>` (the 上警 choice), `death:<seat>` (a seat dies once), `badge:<seat>` (a
  seat holds the badge once), `direction:<day>`, `speech:<day>:<day|pk|sheriff|sheriffPk>:<seat>`,
  `vote:<day>:<day|pk|sheriff|sheriffPk>`, `over`; `day` is only ever a moment inside one command.
- **Werewolf's callback namespaces:** `nt` (night), `en` (上警), `cp` (the campaign's 退水), `dt` (a death's step),
  `bd` (the badge), `dr` (the sheriff's order), `sp` (a speech), `v` (a vote), `ab` (⚡ 發動技能's own prompt).
- **The rules ask the role registry, never a role's name** (`isWolf`, `ability`): `ROLE_DEFS` says each role's side
  for the 屠邊 check (every kind of werewolf is a wolf), its night task, the deaths after which it may shoot (the
  hunter: all but the poison; the wolf king: an exile or the pack's kill, never a skill's death nor his own
  self-destruct), its self-destruct (`take`: the white wolf king takes one along) and its duel (the knight). Check:
  `full.test.ts`, the role registry.
- **A new role is a registry entry, its copy, its placeholder (every role needs one) and its tests**, under its
  reserved id when it has one (moved from `RESERVED_ROLES`, its `art/` folder already in git); the special wolves
  replace plain ones in the 自訂 count, and its 自訂 toggle is a new setting like any other (the engine's Settings).
- **A seat that leaves plays on as an empty chair until the host's 🚪** (Q22): `leave` → `SeatLeft` (public,
  `departed`), the seat on its defaults; 🚪 (`remove`, a living departed seat) → `SeatRemoved`: dead, cause `left` —
  no step, no last words, no ability, the role told at the end, the badge lost (the `left` moment says so). The
  outcome marks it `left`: no result in the statistics. Check: `full.test.ts`, a seat that leaves.
- **Taking a seat out runs the win check, then `withoutSeat`:** the night forgets its move (a pack waiting only for it
  decides), the speeches pass its turn (the last one opens the vote), the vote drops it as voter and candidate (a
  ballot for it is cast again; the last ✅ reveals), the election reveals the runs or elects a lone candidate, a
  sheriff gone at the order's choice starts the speeches, an idiot sheriff gone at his badge step loses it.
- **A change to what the events mean is a new rules version** (`rulesVersion` in `rules.ts`; now 4: the sheriff, the
  self-destruct, the advanced roles, `Aimed`/`Shot` for every shooter; 3: the vote's confirmation, the witch's two
  questions, the night's defaults in `DefaultsApplied`; 2: the night's confirmation). Why: a game in progress at the
  deploy ends with a notice instead of replaying wrongly, and the stats rebuild skips the older games.
- **Every role in `ROLES` needs its placeholder** in `assets/` beside `src/` (`manifest.json`, `roles/<role>.png` —
  replace a file under the same name — and `CREDITS.md`). Check: the bot's assets test.
- **The role pictures are in the repo's `art/werewolf/roles/<role>/`:** `GameDef.art` names its folders — `ROLES`,
  `RESERVED_ROLES` (`roles.ts`: the 26 roles of the friend's card page not built yet, from 守墓人 to 三兄弟) and `EXTRAS`
  (the card back, the badge).

### The owner's dev tools

- **The dev tools are dev only, and a game without them plays as before** (no rules-version bump; 16, 06 §14):
  `setup` swaps a pinned role in after the shuffle (`pinRoles`) and deals a `StanceSet` for a seat with a 矛盾 from
  the start. A seat has one stance or none: `state.stances`, the `stance` action (the system's only — `not_a_seat`
  from anyone else; no prompt offers it), `StanceSet` (public). Check: `dev.test.ts`.
- **The shield (盾) is a rule in `decide`: while a seat's is on (`shieldedNow`), nobody else's move may take it out.**
  A wolf's pick and the witch's poison (`harmfulPick`) are refused `shielded`, **secretly**; it is no choice in an
  exile vote (`choicesOf`) and a ballot for it is refused; a dying player's aim at it is refused in words alike for
  everyone (the step still lists it: the screen draws every living seat); the knight's duel on it is refused secretly
  whatever it is, and ⚡'s screen has no ⚔️ for it; a kill or poison decided on it before it came on does nothing at
  dawn (`nightDeaths`). Its own moves stay its own; **fake players** aim elsewhere (a pick of it counts as none);
  `view.shielded` puts 🛡️ on everyone's card.
- **Turning the shield on** (`shieldOn`) **takes the seat out of what already aims at it:** the wolves' picks
  (confirmed ones too, while the pack hasn't decided, or `wolf_tie` could leave the last wolf stuck), the witch's
  unconfirmed poison, exile ballots (cast again), a dying player's aim.
- **The spear (矛) is the fake players' policy, not a rule** (`spearFor`; `decide` doesn't change, a person's moves
  stay theirs): a fake that would target targets the speared seat — the pack's kill (a wolf's own seat too, unless a
  packmate confirmed another pick: never a fake ✅ on a tie), the seer's check, the poison (unless the kill is on it),
  a shot or a take, the knight's duel, a ballot, the badge — and never protects it (the guard, the antidote);
  `view.speared` puts 🔱 on everyone's card. Why: how often a fake acts doesn't change, so without a spear every draw is
  what it was.
- **`seatRoles` gives 🔮 透視 who holds what** (`out` once dead).

## Gotchas

- **The stuck witch: a step a role can't use must still take a guess.** A two-part night's step whose potion the
  witch couldn't use once refused her silently, and in person she sat tapping silent refusals for a minute and a half
  (Q33).
- **The dying hunter: a dying player isn't done.** At a 上帝視角 table a hunter's 👁 showed every role while he aimed:
  the dead's sight came at death, before the seat's badge and step, and the secrecy property's model assumed the same,
  so it passed (15 L1).
- **`view.kill` is null once the antidote is spent:** the witch's 👁 read it for the seat she saved and said "今晚救了
  null 號" after any save (15 L2); `witchDone.saved` names it.
- **Opening ⚡ adds an event, so it shifts every later draw of a seeded game** (the engine's RNG is derived from the
  event count): the same seed, one ⚡ more or less, plays another game.
- **16's first build's `Shielded` is still folded, never written:** a dev log from before 矛盾 replays with it
  (`dev.test.ts`); taken out of `evolve`, that log fails to replay.

And every game's: [the engine's](../engine/AGENTS.md#gotchas).

## Tests

`pnpm --filter @boardless/game-werewolf test` (no database); one file: `pnpm --filter @boardless/game-werewolf exec
vitest run test/rules.test.ts`. Each `describe` names what it checks:

- `test/rules.test.ts`: the core game, 06 §13's matrix, from the dawn table (guard × save × poison × target, 空刀,
  同守同救 both ways, the poisoned hunter) to the stats.
- `test/full.test.ts`: the full game — the registry, the election, the sheriff, the self-destruct, the wolf king, the
  knight, ⚡, the stats — and the review's fixes (a seat that leaves at each stage, self-votes, no election after a
  decided night); `test/ui-full.test.ts`, their screens.
- `test/properties.test.ts`: hundreds of random games with fast-check — termination, exact replay, determinism,
  consistent deaths; the log a seat's move makes, whatever its role (C3); secrecy, by flipping what a viewer may not
  know (a pick or confirmation, hidden from all but its maker and a wolf's from all but the pack; the witch's decision
  and potions; last night's guard; a ballot; a 上警 choice; a 退水 not confirmed; the badge's pick) and swapping roles
  between seats a viewer can't tell apart (a werewolf that self-destructed or lost a duel shows its side, a shooter or
  the knight its role), in the request an AI seat is sent too; the same night prompt (✅ by the seat's own pick only)
  and death step for everyone.
- `test/card.test.ts`: the card at each question, by night, by day, in the election and with ⚡ open, and at every step
  of random games (`test/random.ts`, `properties.test.ts`'s too) — every option once, the same whatever the role, the
  same words for every living seat, the same table on every card, a first line that fits, no Chinese in English — and
  the result.
- `test/ui.test.ts`: the board, the night prompt, the death step and the role card alike for every role; popups
  within 200 characters at twelve seats; English with no Chinese left in it.
- `test/dev.test.ts`: the dev tools (16) — a pinned deal; the shield and the spear move by move, each with a property
  over random games (150: the pinned, shielded seat 1 is always the witch and never dies of anyone else's move; 120:
  every fake aim, duel, ballot and badge the spear can draw goes to seat 1, which dies in more than 90% of them);
  `seatRoles`.

The bot plays Werewolf through the whole core in `apps/bot/test/werewolf.test.ts`, and random games of it on the card in
`werewolf-card.test.ts`.

## Read more

The rules every game keeps: the root's "Things easy to get wrong"
([`AGENTS.md`](../../AGENTS.md#things-easy-to-get-wrong)) and the engine's contract and Gotchas. Design:
[06](../../.tasks/analysis/20261002_party-game-telegram-bot/06_game-werewolf.md). The review before P6:
[14](../../.tasks/analysis/20261002_party-game-telegram-bot/14_review-before-p6.md); the two-account live check:
[15](../../.tasks/analysis/20261002_party-game-telegram-bot/15_two-account-live-check.md); the dev tools:
[16](../../.tasks/analysis/20261002_party-game-telegram-bot/16_dev-role-pick-and-shield.md); the role pictures, and
adding a role: [20261012_role-images](../../.tasks/analysis/20261012_role-images/07_adding-a-role.md).
