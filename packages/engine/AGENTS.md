# packages/engine — AGENTS.md

`@boardless/engine`: what every game shares. Read the root [`AGENTS.md`](../../AGENTS.md) first.

## Map

```
src/contract.ts   GameModule (the rules) and GameUi (the screens), Command, Prompt, Deadline, Outcome, Viewer…
src/rng.ts        createRng / deriveRng: xoshiro128** seeded by cyrb128 — pinned by a test
src/ui.ts         UiMessage, UiButton, TextBuilder (spoiler spans), pick(), seatLabel(), SeatInfo, RenderContext
src/seats.ts      parseSeatList: typed seat numbers (`1 3 4`, `1、3、4`, `１３４`, `134`)
src/speech.ts     speech turns (P4): aroundTable, nextAround, startTurns, speakerOf, passTurn, turnsDone, upcoming,
                  speechTalk, turnDeadline — Werewolf's day and PK, 誰是臥底's descriptions
src/registry.ts   GameRegistry: games by id and alias; refuses a dev-only game in prod
src/dev.ts        pinRoles: the owner's pinned roles (🎭, dev only — 16), swapped into a shuffled deal
src/testkit/      @boardless/engine/testkit: playRandom, replay, assertHidden, assertPlainJson, deepEqual
src/toy/          @boardless/engine/toy: 多數決, the dev-only toy game (decision Q9)
```

Games depend on this package only; `apps/bot` depends on it and on the games. It is imported **built** (`dist/`, its
`package.json` `exports`): `pnpm build` after a change, before the bot's tests see it.

### The toy game (`@boardless/engine/toy`)

多數決, the dev-only game P1 plays the framework with (Q9): each round everyone secretly picks 1 or 2 (changeable until
the last pick), the majority scores, a tie goes to a lucky number only the oracle knows. `devOnly: true` — the registry
refuses it in prod and the bot registers it only outside prod. Keep it small: it exists to exercise the framework.

## Rules

### The decider

- **`decide(state, command, rng)` holds every rule** and answers with events or a `Rejection`; an empty list means
  "accepted, nothing changed". **`evolve(state, event)` is a pure fold**: replaying the log through it rebuilds the
  state exactly — that is how the bot recovers after a restart.
- **Pure:** no I/O, no `Date.now()` (time is `command.now`), no `Math.random()` (the `rng` argument, derived from the
  game's secret seed and the event count, so a replay draws the same numbers).
- **State and events are plain JSON**: objects, arrays, strings, finite numbers, booleans, `null` — never
  `undefined`, a `Map`, a `Set` or a `Date`. Events are stored as JSON and the state snapshotted as JSON;
  `assertPlainJson` (the test kit runs it on every event, state and view) catches the rest.
- **`phase(state)`:** when it changes, the table's step advances (every older button is stale) and a snapshot is
  written. Pick a key that changes exactly when every open prompt should be renewed (`round:2`, `vote:3-1`).
- **Content from outside (P6, the review before P6's 14 §7):** `setup` is pure, so a game whose deal needs something
  only I/O can give — 誰是臥底's word pair, drawn from a SQLite table with each table's and player's history — names a
  kind of `content` (`'wordPair'`); the bot's content source of that kind draws it **before** the deal (from the
  game's seed, so a scripted run is the same) and `setup` gets it as `SetupInput.content` and **records it in the
  deal event**, so a replay never asks again. The bot refuses to start a game whose kind it has no source for; the
  test kit's `playRandom` takes `content`. Check its shape in `setup` — a bad one is a bug, so throw.
- Optional: `parseText` (typed input: an action,
  a `Rejection` that explains why the text can't be used, or undefined when it isn't for the game), `autoplay` (a fake
  player's move; return nothing once the seat has done its part, or fakes loop), `secret` (masks logs and history),
  `scrub` (the D10 erasure: earlier events to rewrite when these are appended), `scrubEnded` (P7, R26: the same for a game
  ended early, whose resolution never comes — run in the commit that ends it and, once, at boot for games ended
  before; it must return nothing for a clean log), `stats`.

### Prompts and typed moves

- **`prompts(state, seat)`:** what the seat may do now. `key` = the kind (one live prompt per key per seat); `ns` = the
  callback namespace (short, lower-case; never one of the bot's own, listed in the root `AGENTS.md`); each option's `arg` is what the button
  carries. A press is looked up in the seat's **current** options, so options are also the allow-list of what a
  button can do; `decide` still checks it. `context` carries what the UI needs to draw the prompt's retirement.
  A prompt **without options** is the seat's part, done (Avalon's "你已出牌"): shown without buttons until the phase
  ends; fake players and the test kit don't wait on it.
- **Aside options (P5's live check):** a `PromptOption` with `aside: true` is a button nobody is expected to press —
  Werewolf's ⚡ 發動技能 on every living player's latest prompt by day. Fake players and the test kit never pick one,
  and a prompt whose options are all aside counts as done (`isOpen(prompt)` is false): no deadline note, no reminder,
  not in the runner's `waiting()`. Use `isOpen`, never `options.length`, to ask whether a prompt waits on its seat.
- **Typed commands (P5):** `commands` lists the commands a game reads (lower-case, no slash: Werewolf's `boom`,
  `duel`) and `command(state, seat, name, args)` turns one into an action or a `Rejection` — for a move that must not
  be a button anyone could see on a phone (06 §9). The bot tries them after its own commands, for a seat at that game,
  and masks them in its log there; a refusal that would tell a role is `secret`, like any other.
- **Mark every refusal that would tell a role `secret`.** In person the runner answers any secret rejection with the
  same words for everyone ("這一下沒有作用：按 👁 看為什麼") and keeps the reason for that seat's next 👁, once; online it
  shows the game's words. A secret refusal is never logged.

### Views, the end and statistics

- **`view(state, viewer)`:** what a seat, the public or (only once the game has an outcome, S2) the omniscient viewer
  may know. Throw on an early omniscient request. **Plain JSON too**, like the state: an AI seat gets its view over
  the wire (0.2.0), and the test kit checks every viewer's after every command. Each game keeps it in `src/view.ts`,
  its type beside it: the one file to read for what a seat sees.
- **A game ended early (`reveal`, 15 §5):** `reveal(state)` is the state of an aborted game as its record shows it —
  marked over, every secret out, **no outcome** (no result, no statistics); the runtime asks its omniscient view for
  the record only. Without it, an ended game's record is the public view. A quest card or anything never revealed stays
  out of every view, this one too.
- **Statistics (P3):** `stats(state)` writes each seat's numbers at the end; the bot sums them per player into a
  `PlayerRecord` (games, wins, per team and role, every number summed — overall, per team, per role) and the UI's
  `record(record, lang, detail)` words it for `/stats` (a line or two, or the whole card). Public facts and the
  revealed roles only.

### Time, turns and talk

- **Deadlines (P3):** `deadlines` lists `{key, at, action, from?}`, each dispatched as the system at `at`; its `key`
  is the prompt kind it times (that prompt says when it closes), and with `from` the prompt also says how long it
  allows and the runtime sends it again halfway to every awaited seat (it buzzes). `skip` is the host's ⏭️ — the
  phase's documented defaults now, dispatched as the host (or as the system when every awaited seat has left);
  `awaited` says whom the game waits for (public), for 🔔, reminders and ⏭️ — needed where a seat that acted may still
  change its mind (an Avalon vote). Put the time a stage began **in its events** (Avalon's `at`): `decide` reads the
  clock only from the command. The UI's `skipText` words ⏭️ for the host's confirmation, from the host's view.
- **The host's controls and a secret wait (the review's fixes, Q21):** `waitSecret(state)` says whom the game awaits
  is a secret now (Werewolf's night) — the host's 🔔/⏭️ then stay all phase, 🔔 says no count, and a ⏭️ with nobody
  left looks like one that skipped; `awaited` still steers the reminders. `skipAfter(state)` is ⏭️'s grace (the
  shortest night plus 30 s); the bot also lets it through 20 s after a 🔔 of the same phase.
- **Leaving (Q22):** `leave(state, seat)` is the action recording that a seat left the table — the system dispatches
  it at once, so the log has it and the outcome can mark the seat `left` (`SeatResult.left`: no result in the
  statistics); `remove(state, seat)` is the host's 🚪 for a departed seat (Werewolf: out, as a death), undefined when
  it can't be taken out now. A game without them still works: the seat gets its defaults, and is credited.
- **Speech turns (P4, `speech.ts`):** a round of speeches is a plain-JSON `Turns` (`order`, `at`, `since`) kept in the
  game's own state: `aroundTable(players, start, keep)` is the order clockwise from a seat (skipping whoever `keep`
  refuses — the dead), `startTurns` / `passTurn` / `speakerOf` / `turnsDone` / `upcoming` walk it, `speechTalk` relays
  the speaker to the table on a channel of the game's naming, and `turnDeadline` times the current speech from when it
  began (`since`) — **without `from` unless asked**, so a speech isn't buzzed halfway. The game still decides who
  speaks and when a round begins; Werewolf's day and PK and 誰是臥底's descriptions use it.
- **Table talk (P3):** `talk(state, seat)` says who hears a seat's typed text at an online table now, and on which
  channel (null: nobody); `GameUi.channel` labels a channel ("😈 邪惡方"). Default: everyone else, 💬.

### Settings

- **Settings:** `validate(settings, players, mode)` lists what keeps the table from starting at this count and mode
  (Avalon refuses the eyes-closed script online); a field's `shown(settings)` hides it from the menu and the settings
  line when it doesn't apply (Avalon's role toggles outside 自訂); fields with the same `group` get one button on the
  menu and a submenu of their own, labelled `settingLabel(group)`, and stay off the settings line.
- **A new setting goes at the end of `fields`,** a role's toggle too: a ⚙️ button carries its field's index (`s<n>`,
  `apps/bot/src/tables/menus.ts`). Why: a menu still on screen after a deploy keeps pointing at the same fields.
- **Steppers (the two-account live check, Q29):** a `SettingField` with `stepper: true` is drawn as
  `[ ➖ ] [ label: value ] [ ➕ ]` — its `values` in order, ➖ / ➕ one step, the first value ("off") left to the middle
  button — which sets it and, pressed again, gives back the value from before (the owner's check, 2026-10-09; Q32). A
  timer's `0` is 不限時: the game gives that stage no deadline (both games' timers; Werewolf's shortest night, whose 0
  is none).
- **Typed settings and what a setting needs (P6b):** a field with `text: {max}` is typed by the host — its button asks
  (with the UI's optional `settingHint` as examples), the host's next message is the value, `null` clears it; `values`
  is unused, and the schema must accept a string or null (with `.catch`). A field with `needs` (`llm`) applies only where
  the bot offers it: elsewhere it is left out of the menu and the settings line, and the bot reads it as the mode's
  default. 誰是臥底's 🎨 自訂主題 is both.

### Pictures

- **Images (2026-10-05):** `GameDef.assets` is the game's folder (`manifest.json`: asset id → `{file, alt}`, PNG or
  JPEG) — the placeholders; `GameUi.roleImage(view)` names the seat's role picture by id; `UiMessage.photo: {asset,
  file?, spoiler?}` sends one (the text is its caption, ≤ 1024 characters; the runtime fills in `file`). A picture is
  sent, never edited. **Role art** (20261012_role-images): `GameDef.art` (`GameArt`) names the folders the bot reads
  under `ART_DIR/<game>/` — `roles` (every role the game deals: `roles/<id>`, the ids `roleImage` names), `reserved`
  (roles not built yet whose ids are fixed, `ArtName`: id, 中文, English) and `extras` (pictures that aren't roles) —
  so the bot tells a role it deals from one kept for later, and either from a misspelt folder. **A new role takes its
  reserved id**; a role never reserved gets its id first — in `RESERVED_ROLES` (or straight in `ROLES`), a folder with a
  `.gitkeep` under `art/<game>/roles/`, a row in `docs/role-art.md` — and the bot's `role-art.test.ts` checks the three
  agree. An id is lowerCamelCase, unique without regard to case, and never renamed once pictures exist.

### The owner's dev tools

- **The owner's dev tools (16, 2026-10-12; dev only — never set or dispatched in prod):** `SetupInput.dev` (`DevDeal`)
  carries `pins` — seats and the role each must be dealt, which `setup` applies **after its shuffle** with `pinRoles`
  (two seats swap; nothing more is drawn, so the rest of the setup is what the seed always gave; a role the deal doesn't
  hand out leaves it alone; the deal is recorded as dealt) — and `stances`, seats with a 矛盾 set from the start.
  `composition(settings, players)` lists the roles a deal at this count hands out (🎭's choices) and `GameUi.roleName`
  names them. `stance(state, seat, stance)` is the action the dev tools dispatch **as the system** to set a seat's
  `DevStance` — `shield` (盾), `spear` (矛) or null; one at a time — no prompt offers it, so `decide` accepts it from the
  system only — and `stances(state)` the seats that have had one; what each does is the game's own rules (Werewolf, 06
  §14: the shield in `decide`, the spear in the fake players' `autoplay`). `seatRoles(state)` says who holds which role
  (`out` once out of the game) — 🔮 透視, read by the runner for the owner's board only. A game without these hooks gets
  none of it.

### The UI half

- **It only ever sees views** (S1, S3): `board`, `prompt`, `retired`, `announce(before, after)` — what changed for
  this seat between two of its views; at the start `before` is the view of `initial()`, so the opening is announced
  too — `roleCard` (edited in place by the runtime when what it says changes mid-game: Avalon's Lady of the Lake),
  `peek` (≤ 200 characters), `summary` (from the omniscient view), `history` (the record: the seat's
  view during the game, the omniscient one after it), `rules`, the settings' labels and values, `lobby` (what the
  settings come to at this many players — public, never anything dealt), `issue`, `rejection`, `ack`.
- **`sections(view)`** (optional): status messages under the board, one per key per chat — Avalon's last vote (its
  quests are on its board) — **edited in place** instead of a new message per result, drawn from the view so the runtime can redraw
  them; `null` = nothing to show yet. Public like the board (S4), silent, no buttons. **The list is the chat's order,
  top to bottom**: a section that first appears sends the later ones again below it, so put the one that changes most
  often last. **`bump`** (P5's live check): when it differs from the section's `bump` in the seat's previous view,
  the section is sent again at the bottom (the old one deleted, still silent) instead of edited — news that must be
  seen (Werewolf's shots, duels, self-destructs), without a new message. **`retired` may return
  `null`**: the prompt is deleted when it closes, because a section already shows the outcome.
- **The board is public.** Anything only this seat knows goes in the 👁 popup (`peek`) — never on the board, whose
  layout must not differ by role (S4), and never in a message's text: a message about a secret sets `peek: true` and
  the runtime adds the 👁 row (the role card has it anyway) — **a prompt too** (P4: Werewolf's night prompt and death
  step, the same buttons for every role, whose meaning is in the popup). A spoiler, once tapped, stays open on a phone (the friends'
  game, 2026-10-04), so a UI keeps them for what may be read, not for what must stay hidden. The toy game's first version showed the oracle the lucky number
  on its board; a golden transcript caught it.
- Buttons: `{option: arg}` for a prompt's options (the runtime binds them to step-checked callback data); the
  `copyText` and `url` buttons pass through. Every coloured button also says what it does in words. **There is no
  grey (`disabled`) button** (Q20): Telegram Web shows a message with one as "not supported". A button that can't act
  yet stays a plain option whose press `decide` refuses with words that say why — the same for every role, so put
  such an option (Werewolf's ✅) on every open prompt and order its refusals so none names a role.
- Copy: zh-TW and en through `pick(lang)`, plain text, seat first then the name (`seatLabel`).
- **Only three things buzz a phone:** your-turn prompts, results, game over. Everything else is silent. A game's
  sections are edited in place, so their results don't buzz: the next prompt does (the owner's live check of Werewolf,
  2026-10-05, found a message per dawn and per shot "spamming"); news that must be seen is a section's `bump`.
- **A chat shouldn't grow by a message per result.** Status that changes goes in a slot edited in place (the board, a
  game's sections); a prompt goes when its phase is over; a new message is for what needs the player now or happens
  once. Blank lines separate a message's blocks.

## Gotchas

- **The RNG is pinned** (`rng.test.ts`): changing the generator changes what every recorded seed plays. Recovery
  doesn't depend on it (events carry the draws), but bug reports replayed from a seed do.
- zod schemas parse **stored** settings: give every field a `.catch(default)` so a value from another build falls back
  instead of breaking a table.
- **A new event type replays forward, not back.** Adding one without a rules-version bump (Avalon's `TeamWithdrawn`,
  Werewolf's `AbilityOpened`) is fine for the next deploy, but an older build doesn't know it: roll back only with no
  game in flight.
- **An unknown event type:** give `evolve` a default branch that throws, so an older build replaying a newer log fails
  inside recovery's `try` (ended `replay_failed`) instead of folding to `undefined` — every game's does since the
  review's fixes, and `playRandom` checks it ([14 F3](../../.tasks/analysis/20261002_party-game-telegram-bot/14_review-before-p6.md)).
- **Look past the views** (a new game): the secrecy model covers what a view holds; a phone shows more — a refused
  tap's alert (on screen until OK), the host's 🔔/⏭️ while the game waits on a secret, a pick kept in a prompt's text, a
  log line after a role-only event. Check each of them; [14 §3](../../.tasks/analysis/20261002_party-game-telegram-bot/14_review-before-p6.md) lists what
  Avalon and Werewolf did wrong (all fixed on `fix/p5-review`, 14 §10).
- **`setup` takes no outside content but its `content`** (players, settings, mode, an RNG, the time, the dev deal):
  誰是臥底's word pair, drawn from SQLite by the bot, comes in through `GameModule.content` / `SetupInput.content` and is
  recorded in the deal (14 §7, built in P6) — never read anything else from outside.

## Tests

### The test kit (`@boardless/engine/testkit`)

`playRandom(game, {players, seed, settings?, timeouts?, dev?, onEvent?, onCommand?})` plays a whole game with random legal
moves (the game's `autoplay`, else random options; deadlines pass now and then) and throws when it gets stuck or
doesn't end. It applies the game's `scrub` after every command, as the store does, so `events` is the log as stored and
a replay of it must rebuild the same state; every event, the state and every viewer's view are checked as plain JSON
after every command (`assertPlainJson`); it checks once that `evolve` throws on an unknown event type
(`assertStrictEvolve`); and `onCommand(state, command, result)` sees every decided command — what the runner would log
(Werewolf's log property re-decides each seat's command under every other role: one `NightMove` at night, the same
first event type by day unless the card is shown).
`replay` folds a log; `assertHidden(game, state, other, viewers)` checks that two states differing only in a secret
look the same to every listed viewer (views and prompts). Property tests drive it with fast-check: termination,
determinism (same seed → same events) and secrecy, over many seeds and player counts.

## Read more

Design: [03 §3–§6](../../.tasks/analysis/20261002_party-game-telegram-bot/03_target-architecture.md).
