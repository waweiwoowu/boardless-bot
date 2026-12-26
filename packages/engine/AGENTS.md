# packages/engine — AGENTS.md

`@boardless/engine`: what every game shares — the contract a game implements and its UI half, the seeded RNG, speech
turns, the registry, the test kit and the toy game.

## Map

```
src/contract.ts   GameModule (the rules) and GameUi (the screens), Command, Rejection and reject(), Prompt and
                  isOpen(), Deadline, SetupInput, Outcome, Viewer…
src/types.ts      Lang, Mode (in person or online), Seat
src/rng.ts        createRng / deriveRng: xoshiro128** seeded by cyrb128 — pinned by a test
src/ui.ts         UiMessage, UiButton, TextBuilder (spoiler spans), pick(), seatLabel(), cardSeat(), buttonSeat(), SeatInfo,
                  RenderContext
src/phone.ts      how big a message is on a phone: textLines, messageHeight, linesAbove, clipText, packLines
src/seats.ts      parseSeatList: typed seat numbers (`1 3 4`, `1、3、4`, `１３４`, `134`)
src/speech.ts     speech turns: aroundTable, nextAround, startTurns, speakerOf, passTurn, turnsDone, upcoming,
                  speechTalk, turnDeadline — Werewolf's day and PK, 誰是臥底's descriptions
src/registry.ts   GameRegistry: games by id and alias; refuses a dev-only game in prod
src/dev.ts        pinRoles: the owner's pinned roles (🎭, dev only — 16), swapped into a shuffled deal
src/testkit/      @boardless/engine/testkit: playRandom, replay, assertHidden, assertPlainJson, deepEqual
src/toy/          @boardless/engine/toy: 多數決, the dev-only toy game (decision Q9)
```

### The toy game (`@boardless/engine/toy`)

多數決, the dev-only game that exercises the framework (Q9): each round everyone secretly picks 1 or 2 (changeable
until the last pick), the majority scores, a tie goes to a lucky number only the oracle knows. `devOnly: true`: the
registry refuses it in prod, and the bot registers it only outside prod. Keep it small.

## Rules

A rule's "Check:" is a test file and the test, or its `describe`, that holds it: in `test/` here, or, where it says
so, in a game's tests or the bot's (`apps/bot/test/`).

### The decider

- **`decide(state, command, rng)` holds every rule; `evolve(state, event)` is a pure fold.** `decide` answers with
  events or a `Rejection` (an empty list: accepted, nothing changed), and replaying the log through `evolve` rebuilds
  the state exactly. Check: each game's `properties.test.ts`, a random game's log replays to the same state. Why: that
  replay is how the bot recovers after a restart.
- **`rulesVersion` moves when an older log would no longer replay as it was played** (a change to what an event
  means). It is stored with each game: at boot a game still playing under another version is ended
  (`rules_changed`), and its record and statistics are no longer rebuilt from its log. Each game sets it in its
  `rules.ts`. Check: the bot's `runtime.test.ts`, a game whose rules this build does not have, ended. Why: a log
  folded under other rules would be another game.
- **A game is pure:** no I/O, no `Date.now()` (time is `command.now`), no `Math.random()` (the `rng` argument, derived
  from the game's secret seed and the event count). Check: each game's `properties.test.ts`, the same seed plays the
  same game. Why: a replay draws the same numbers.
- **State and events are plain JSON:** objects, arrays, strings, finite numbers, booleans, `null`; never `undefined`, a
  `Map`, a `Set` or a `Date`. Check: `testkit.test.ts`, `assertPlainJson`, which `playRandom` runs on every event, state
  and view. Why: events are stored as JSON and the state snapshotted as JSON.
- **`phase(state)` changes exactly when every open prompt should be renewed** (`round:2`, `vote:3-1`). Check: the
  bot's `runtime.test.ts`, the step token and snapshots. Why: a phase change advances the table's step, which makes
  every older button stale, and writes a snapshot.
- **What a deal needs from outside comes through the `content` hook** (14 §7). `setup` is pure, so a game whose deal
  needs what only I/O can give (誰是臥底's word pair, from SQLite with each table's and player's history) names a kind of
  `content` (`'wordPair'`): the bot's source of that kind draws it **before** the deal, from the game's seed, and
  `setup` gets it as `SetupInput.content` and **records it in the deal event**. A kind may also have a preparation the
  bot waits on outside any handler (the runtime's guide, Content). The bot's start throws, before anything is written,
  for a kind it has no source for; `playRandom` takes `content`. A bad shape is a bug: `setup` throws. Check: the bot's
  `word-pairs.test.ts`, a game's content through the core. Why: a replay never asks again, and a scripted run draws the
  same.
- **The optional hooks:** `parseText` (typed input: an action, a `Rejection` saying why the text can't be used, or
  undefined when it isn't for the game); `autoplay` (a fake player's move: return nothing once the seat has done its
  part, or fakes loop; told by `playsFor` when it is an AI seat's fallback instead, which never makes a move a player
  makes only of their own accord: Werewolf's self-destruct); `secret` (an event whose payload is masked in logs and history); `scrub` (the D10 erasure:
  earlier events to rewrite when these are appended); `scrubEnded` (R26: the same for a game ended early, whose
  resolution never comes, run in the commit that ends it and once at boot for games ended before, so it returns nothing
  for a clean log); `stats`. Check: `toy.test.ts`, autoplay; `testkit.test.ts`, a game's scrub; the bot's
  `avalon.test.ts`, a game ended mid-quest.

### Prompts and typed moves

- **`prompts(state, seat)` is what the seat may do now, and its options are the allow-list of what a button can
  do:** a press is looked up in the seat's **current** options, and `decide` still checks it. `key` is the kind (one
  live prompt per key per seat); `ns` the callback namespace (short, lower-case, never one of the bot's own: the
  root's list); each option's `arg` is what its button carries; `context`, what the UI needs to draw the prompt
  retired. Check: the bot's `runtime.test.ts`, a stale press refused (an option not offered).
- **A prompt without options is the seat's part, done** (Avalon's "你已出牌"): shown without buttons until the phase
  ends; fake players and the test kit don't wait on it. Check: Avalon's `ui.test.ts`, a locked vote kept on screen
  without buttons.
- **An `aside` option waits on nobody:** a `PromptOption` with `aside: true` is a button nobody is expected to press
  (Werewolf's ⚡ 發動技能, on every living player's latest prompt by day). Fake players and the test kit never pick one, and
  a prompt whose options are all aside is done (`isOpen(prompt)` is false, as for a prompt without options): no deadline
  note, no reminder, not in the runner's `waiting()`, though its buttons work. Ask `isOpen`, never `options.length`.
  Check: Werewolf's `full.test.ts`, ⚡ waited on by nobody.
- **A move that must not be a button is a typed command:** `commands` lists those a game reads (lower-case, no slash:
  Werewolf's `boom`, `duel`), and `command(state, seat, name, args)` turns one into an action or a `Rejection`. The bot
  tries them after its own commands, for a seat at that game, and masks them in its log there. Check: the bot's
  `werewolf.test.ts`, `/boom` read as a typed move. Why: a button anyone could see on a phone would tell a role (06
  §9).
- **Mark every refusal that would tell a role `secret`,** a typed command's too: the `Rejection`'s own `secret: true`
  (`reject(reason, params, true)`), not the `secret` hook, which masks an event. In person the runner answers any
  secret rejection with the same words for everyone ("這一下沒有作用：按 👁 看為什麼") and keeps the reason for that
  seat's next 👁, shown once; online it shows the game's words. Check: the bot's `werewolf.test.ts`, a secret refusal
  worded alike for everyone in person. Why: the refusal would say what the seat is, and in person its alert stays on
  screen until OK, where a neighbour can read it.

### Views, the end and statistics

- **`view(state, viewer)` is what a seat, the public or the omniscient viewer may know, and the omniscient one exists
  only once the game has an outcome** (S2): throw on an early request. It is plain JSON too, since an AI seat gets it
  over the wire, and each game keeps it in `src/view.ts`, its type beside it: the one file to read for what a seat
  sees. Check: `toy.test.ts`, no omniscient view before the end.
- **`reveal(state)` is a game ended early as its record shows it** (15 §5): marked over, every secret out, **no
  outcome** (no result, no statistics); the runtime asks its omniscient view for the record only. Without it, an ended
  game's record is the public view. What was never revealed (a quest card) stays out of every view, this one too.
  Check: the bot's `avalon.test.ts`, a game ended early shown with every role.
- **`stats(state)` writes each seat's numbers at the end, from public facts and the revealed roles only:** the bot
  sums them per player into a `PlayerRecord` (games, wins, per team and role, and every number summed overall, per
  team and per role), which the UI's `record(record, lang, detail)` words for `/stats` (a line or two, or the whole
  card). Check: the bot's `stats.test.ts`, `/stats`.

### Time, turns and talk

- **A deadline is dispatched as the system at its `at`:** `deadlines` lists `{key, at, action, from?}`; its `key` is the
  prompt kind it times (that prompt says when it closes), and with `from` the prompt also says how long it allows, and
  halfway the runtime sends it again to every awaited seat (it buzzes). Put the time a stage began **in its events**
  (Avalon's `at`). Check: the bot's `avalon.test.ts`, deadlines online, and one re-armed at boot. Why: `decide` reads
  the clock only from the command.
- **`skip` is the host's ⏭️, and `awaited` whom the game waits for:** `skip` gives the phase's documented defaults now,
  dispatched as the host (or as the system when every awaited seat has left); `awaited` (public) steers 🔔, the
  reminders and ⏭️ (default: the seats with an open prompt), and is needed where a seat that acted may still change its
  mind (an Avalon vote). The UI's
  `skipText` words ⏭️ for the host's confirmation, from the host's view. Check: the bot's `avalon.test.ts`, the host's
  🔔 and ⏭️.
- **When whom the game awaits is a secret, `waitSecret(state)` says so** (Q21; Werewolf's night, Avalon's
  assassination): the host's 🔔 and ⏭️ then stay all phase, 🔔 gives no count, a ⏭️ with nobody left looks like one that
  skipped, the log has no line of an AI seat, and in person no phone rings alone at a game on a card (the runtime's guide), but for the seats out of the game, whose
  card says `out` (Werewolf's dead): theirs stay silent;
  `awaited` still steers the reminders. `skipAfter(state)` is ⏭️'s grace (the shortest night plus 30 s); the bot also lets it through 20 s
  after a 🔔 of the same phase. Check: the bot's `werewolf.test.ts`, the host's 🔔 and ⏭️ alike all night. Why: who still
  has a move to make would say who has a role.
- **`leave(state, seat)` records a seat that left the table** (Q22): the system dispatches it at once, so the log has it
  and the outcome can mark the seat `left` (`SeatResult.left`: no result in the statistics). `remove(state, seat)` is
  the host's 🚪 for a departed seat (Werewolf: out, as a death), undefined when it can't be taken out now. A game without
  them still works: the seat gets its defaults, and is credited. Check: the bot's `avalon.test.ts`, leaving;
  `werewolf.test.ts`, a seat that leaves.
- **Speech turns (`speech.ts`) are a plain-JSON `Turns` in the game's own state** (`order`, `at`, `since`):
  `aroundTable(players, start, keep)` is the order clockwise from a seat, skipping whoever `keep` refuses (the dead);
  `startTurns`, `passTurn`, `speakerOf`, `turnsDone` and `upcoming` walk it; `speechTalk` relays the speaker to the
  table on a channel the game names; `turnDeadline` times the current speech from when it began (`since`), **without
  `from` unless asked**. The game still decides who speaks and when a round begins; Werewolf's day and PK and
  誰是臥底's descriptions use it. Check: `speech.test.ts`; 誰是臥底's `rules.test.ts`, a description timed without the
  halfway reminder. Why: a speaker isn't buzzed halfway through a speech.
- **`talk(state, seat)` says who hears a seat's typed text at an online table now, and on which channel** (null:
  nobody); `GameUi.channel` labels a channel ("😈 邪惡方"). Default: everyone else, 💬. In a game on a card, a line that is
  `passing: true` leaves everyone's talk when its phase ends (what the wolves say at night), and `GameUi.talkNote` says who
  reads what is typed, where that isn't the whole table all the time. Check: the bot's `relay.test.ts`; `avalon.test.ts`,
  the evil channel; `werewolf.test.ts`, the wolves' talk.

### Settings

- **`validate`, `shown`, `group` and `menu` shape the host's ⚙️:** `validate(settings, players, mode)` lists what keeps the
  table from starting at this count and mode (Avalon refuses the eyes-closed script online); a field's `shown(settings)`
  leaves it out of the page and of the changed rules when it doesn't apply (Avalon's role toggles outside 自訂); fields with
  the same `group` get one button and a page of their own, labelled `settingLabel(group)`, whose button says the value of
  the group's first `lead` field that applies; `SettingsSpec.menu` is ⚙️'s order, by group or field, so that `fields` keeps
  its own.
- **The lobby card names only what differs from the default,** the game's own lines (`GameUi.lobby`) saying the rest: a
  field they already speak for (the roles) has `setup: true`, and what is too long for the card comes with `detail`, on ⚙️
  and in `/rules`. `players.usual` are the sizes a host fills a table to (🤖 補到 N 人). Check: the bot's `tables.test.ts`, starting a game; `avalon.test.ts`, 自訂's submenu.
- **A new setting goes at the end of `fields`,** a role's toggle too: a ⚙️ button carries its field's index (`s<n>`,
  `apps/bot/src/tables/menus.ts`). Check: Werewolf's `full.test.ts`, a voter voting for themselves: `selfVote` and
  `twoPart`, added last, are the last two fields. Why: a menu still on screen after a deploy keeps pointing at the same
  fields.
- **Every field's schema falls back with `.catch(default)`:** zod parses the lobby's **stored** settings. Check:
  `toy.test.ts`, values it does not know fall back to defaults. Why: a value from another build then falls back
  instead of breaking a table.
- **A setting added later plays as before in a deal recorded without it:** a deal's settings are folded from its
  event as stored, never parsed again, so an older game's settings lack the new key; the rules test for the new
  behaviour and read an absent value as the old one (Werewolf's `twoPart === true`: one part before it;
  `selfVote === false`: self-votes allowed before it), and the rules version stays.
  Check: Werewolf's `rules.test.ts`, a deal from before the two-part night; `full.test.ts`, a voter voting for
  themselves. Why: every game in flight or on record replays as it was played.
- **A stepper is ➖, the value, ➕** (`stepper: true`, Q29): `[ ➖ ] [ label value ] [ ➕ ]`, the value in short
  (`settingValue(…, short)`: `1:30`, 不限), its `values` in order, ➖ / ➕ one step, the first value ("off") left to the middle button, which sets it and, pressed again, gives back the value
  from before (Q32). A timer's `0` is 不限時: the game gives that stage no deadline (both games' timers; Werewolf's
  shortest night, whose 0 is none). Check: the bot's `avalon.test.ts`, the timers stepped to 不限時 and back.
- **A field with `text: {max}` is typed by the host, and one with `needs` applies only where the bot offers it:** a
  typed field's button asks (with the UI's optional `settingHint` as examples), the host's next message is the value,
  `null` clears it; `values` is unused, and the schema accepts a string or null (with `.catch`). A field that `needs`
  what the bot doesn't offer (`llm`) is left out of the menu and the settings line, and the bot reads it as the mode's
  default. 誰是臥底's 🎨 自訂主題 is both. Check: the bot's `spy-themes.test.ts`, a theme typed in ⚙️, and none without the LLMs.

### Pictures

- **`GameDef.assets` is the game's folder of placeholders:** its `manifest.json` maps an asset id to `{file, alt}`
  (PNG or JPEG); `GameUi.roleImage(view)` names the seat's role picture by id; `UiMessage.photo: {asset, file?,
  spoiler?}` sends one (the text is its caption, ≤ 1024 characters; the runtime fills in `file`). A picture is sent,
  never edited. Check: the bot's `assets.test.ts`, game images.
- **`GameDef.art` (`GameArt`) names the folders the bot reads under `ART_DIR/<game>/`:** `roles` (every role the game
  deals: `roles/<id>`, the ids `roleImage` names), `reserved` (roles not built yet whose ids are fixed: `ArtName`, the
  id, 中文 and English) and `extras` (pictures that aren't roles). Check: the bot's `role-art.test.ts`, the ids. Why:
  the bot then tells a role it deals from one kept for later, and either from a misspelt folder.
- **A new role takes its reserved id;** a role never reserved gets its id first: in `RESERVED_ROLES` (or straight in
  `ROLES`), a folder with a `.gitkeep` under `art/<game>/roles/`, and a row in `docs/role-art.md`. An id is
  lowerCamelCase, unique without regard to case, and never renamed once pictures exist. Check: the bot's
  `role-art.test.ts`, which checks the three agree.

### The owner's dev tools

- **`SetupInput.dev` (`DevDeal`) rigs a deal, and only outside prod** (16): never set or dispatched in prod, and a
  game without these hooks gets none of it. Its `pins` are seats and the role each must be dealt, which `setup`
  applies **after its shuffle** with `pinRoles`: two seats swap, nothing more is drawn (the rest of the setup is what
  the seed always gave), a role the deal doesn't hand out is left alone, and the deal is recorded as dealt. Its
  `stances` are seats with a 矛盾 set from the start. Check: `dev.test.ts`, pinned roles.
- **`composition(settings, players)` lists the roles a deal at this count hands out** (🎭's choices), and
  `GameUi.roleName` names them. Check: Werewolf's `rules.test.ts`, the setup.
- **`stance(state, seat, stance)` is the action the dev tools dispatch as the system** to set a seat's `DevStance`:
  `shield` (盾), `spear` (矛) or null, one at a time. No prompt offers it, so `decide` accepts it from the system only;
  `stances(state)` lists the seats that have had one. What each does is the game's own rules (Werewolf, 06 §14: the
  shield in `decide`, the spear in the fake players' `autoplay`). Check: Werewolf's `dev.test.ts`, the dev shield and
  the dev spear.
- **`seatRoles(state)` says who holds which role** (`out` once out of the game): 🔮 透視, read by the runner for the
  owner's card only, behind ⋯. Check: Werewolf's `dev.test.ts`, 🔮 透視.

### The UI half

- **The UI only ever sees views** (S1, S3): `board`, `prompt`, `retired`, `announce(before, after)` (what changed for
  this seat between two of its views; at the start `before` is the view of `initial()`, so the opening is announced
  too), `roleCard` (edited in place by the runtime when what it says changes mid-game),
  `peek` (≤ 200 characters), `summary` (from the omniscient view), `history` (the record: the seat's view during the
  game, the omniscient one after it), `rules`, the settings' labels and values, `lobby` (what the settings come to at
  this many players: public, never anything dealt), `issue`, `rejection`, `ack`. Check: `toy.test.ts`, a result
  announced from the views before and after. Why: what it never sees, it can't leak.
- **A game that has `card(view, prompts)` is played on one message** (20261225's 03; all but the toy game): what is asked, the table as
  this question needs it, one line of advice at most, whom it waits for, and the options in rows, each naming its prompt's
  `key` and the option's `arg`. **Like things to pick from (the seats) go in `choices`**, a button each, above `rows`: the
  runtime puts as few of them to a row as the screen has room for. The runtime adds the clock and 👁 📜 ⋯, cuts what a phone's
  screen can't hold, and shows people no board, section or prompt: **those stay, since an AI seat's request is made of them.** Every option the seat has is on the
  card, once. While a question is open and its reader does nothing, the card's number of lines, its rows and its longest line
  stay as they are, so say from the start what will fill up later (`1 小安　…`). The words are the same for every role, and
  `waits` is left out wherever whom the game awaits is a secret. Check: each game's `card.test.ts`; the bot's
  `<game>-card.test.ts`, a card while a question is open. Why: a button that moves under a finger is a wrong tap.
- **An announcement that the card says as well is marked `onCard`:** a person who plays on the card isn't sent it, an AI seat
  still gets it as news (阿瓦隆's call to the Assassin). Check: the bot's `avalon-card.test.ts`, the assassination.
- **A card and the talk name a seat with `cardSeat`** ("3 小安", "1 你"): no 🤖, a long name cut; **a button with `buttonSeat`**,
  the whole name, since the app cuts it there. A mark goes **before** the name, or it is the first thing cut off. Check:
  `phone.test.ts`, a seat on a card.
- **`sections(view)` are status messages under the board, edited in place** (optional): one per key per chat
  (Avalon's last vote; its quests are on its board), drawn from the view so the runtime can redraw them; `null`:
  nothing to show yet. Public like the board (S4), silent, no buttons. **The list is the chat's order, top to
  bottom:** a section that first appears sends the later ones again below it, so put the one that changes most often
  last. Check: the bot's `board.test.ts`, the vote section and the board's quest log, edited in place.
- **A section's `bump` sends it again at the bottom:** when it differs from the section's `bump` in the seat's previous
  view, the old one is deleted and the section sent again, still silent, instead of edited: news that must be seen
  (Werewolf's shots, duels, self-destructs), and the chat doesn't grow. Check: 誰是臥底's `ui.test.ts`, each description
  moved to the bottom.
- **`retired` may return `null`:** the prompt is deleted when it closes, because a section already shows the outcome.
  Check: Avalon's `ui.test.ts`, the voter's own vote until the reveal, then the prompt deleted.
- **What only this seat knows goes in the 👁 popup (`peek`),** as the root's rules say (the board is public; no secret
  in a message's text): a message about a secret sets `peek: true` and the runtime adds the 👁 row (the role card has
  it anyway), **a prompt too** (Werewolf's night prompt and death step: the same buttons for every role, their meaning
  in the popup); the board's layout doesn't differ by role (S4). Keep spoilers for what may be read, not for what must
  stay hidden. Check: the bot's `werewolf.test.ts`, the same role card and night card for everyone, with 👁. Why: a
  spoiler, once tapped, stays open on a phone.
- **A prompt's buttons are its options, and none is grey:** `{option: arg}` for a prompt's options (the runtime binds
  them to step-checked callback data); `copyText` and `url` buttons pass through. Every coloured button also says what
  it does in words. **No `disabled` button** (Q20): a button that can't act yet stays a plain option whose press
  `decide` refuses with words that say why, the same for every role, so put such an option (Werewolf's ✅) on every
  open prompt and order its refusals so none names a role. Check: the bot's `bot.test.ts`, no grey buttons. Why:
  Telegram Web shows a message with a grey button as "not supported".
- **Copy is zh-TW and en through `pick(lang)`, plain text, a seat's number first, then its name** (`seatLabel`).
  Check: `helpers.test.ts`, the seat helpers; each game's `ui.test.ts`, English free of Chinese.
- **Only three things buzz a phone:** your-turn prompts, results (the announcements), game over; everything else is
  silent. What a game's sections show is edited in place and doesn't buzz: the next prompt does; news that must be
  seen is a section's `bump`. Check: the bot's `runtime.test.ts`, a pick edits the prompt and the boards quietly.
- **A chat doesn't grow by a message per result:** status that changes goes in a slot edited in place (the board, a
  game's sections); a prompt goes when its phase is over; a new message is for what needs the player now or happens
  once. Blank lines separate a message's blocks. Check: the bot's `board.test.ts`, the vote section and the board's
  quest log, edited in place.

## Gotchas

- **The RNG is pinned** (`rng.test.ts`): changing the generator changes what every recorded seed plays. Recovery
  doesn't depend on it (events carry the draws), but bug reports replayed from a seed do.
- **A new event type replays forward, not back.** Adding one without a rules-version bump (Avalon's `TeamWithdrawn`,
  Werewolf's `AbilityOpened`) is fine for the next deploy, but an older build doesn't know it: roll back only with no
  game in flight.
- **An unknown event type must throw in `evolve`:** without a default branch that throws, an older build replaying a
  newer log folds it to `undefined` instead of failing inside recovery's `try` (ended `replay_failed`). Every game's
  throws, and `playRandom` checks it (`assertStrictEvolve`;
  [14](../../.tasks/analysis/20261002_party-game-telegram-bot/14_review-before-p6.md)).
- **Look past the views** (a new game): the secrecy model covers what a view holds; a phone shows more — a refused
  tap's alert (on screen until OK), the host's 🔔/⏭️ while the game waits on a secret, a pick kept in a prompt's text, a
  log line after a role-only event. Check each of them;
  [14 §3](../../.tasks/analysis/20261002_party-game-telegram-bot/14_review-before-p6.md) lists what Avalon and
  Werewolf did wrong.
- **`setup` reads nothing from outside but its input** (players, settings, mode, an RNG, the time, the dev deal, the
  `content`): 誰是臥底's word pair, drawn from SQLite by the bot, comes in through `GameModule.content` /
  `SetupInput.content` and is recorded in the deal (14 §7); never anything else from outside.

## Tests

`pnpm --filter @boardless/engine test`; one file: `pnpm --filter @boardless/engine exec vitest run
test/toy.test.ts`. Each `describe` names what it checks:

- `test/toy.test.ts`: the toy game — its setup, a round, the end, the views (S1, S2), typed picks and fake players,
  the settings, the events, the properties (termination, replay, determinism, secrecy) and the UI.
- `test/testkit.test.ts`: `playRandom` (a stuck game, refused settings, plain JSON, a game's content, a strict
  `evolve`) and a game's `scrub`, `assertPlainJson`, `deepEqual`, `assertHidden`.
- `test/rng.test.ts`, the pinned generator; `test/speech.test.ts`, speech turns; `test/dev.test.ts`, pinned roles;
  `test/helpers.test.ts`, `parseSeatList`, `TextBuilder`, the seat helpers and the registry; `test/phone.test.ts`, the
  phone's ruler and a seat on a card.

The contract's other rules are checked where they are kept: each game's tests, and the bot's (`apps/bot/test/`,
`runtime.test.ts` and a table of each game).

### The test kit (`@boardless/engine/testkit`)

`playRandom(game, {players, seed, settings?, mode?, timeouts?, dev?, content?, onEvent?, onCommand?})` plays a whole
game with random legal moves (the game's `autoplay`, else random options; deadlines pass now and then) and throws
when it gets stuck or doesn't end. It applies the game's `scrub` after every command, as the store does, so `events`
is the log as stored and a replay of it must rebuild the same state; it checks every event, the state and every
viewer's view as plain JSON after every command (`assertPlainJson`), and once that `evolve` throws on an unknown event
type (`assertStrictEvolve`); `onCommand(state, command, result)` sees every decided command — what the runner would
log (Werewolf's log property re-decides each seat's command under every other role: one `NightMove` at night, the
same first event type by day unless the card is shown). `replay` folds a log; `assertHidden(game, state, other,
viewers, see?)` checks that two states differing only in a secret look the same to every listed viewer (views and
prompts), and that what else a seat is sent of them, `see(state, seat)`, is the same: each game passes the request an
AI seat would get ([`packages/ai-protocol`](../ai-protocol/AGENTS.md#tests)). Property tests drive it with
fast-check: termination, determinism (same seed → same events) and secrecy, over many seeds and player counts.

## Read more

The rules every package keeps: the root's "Things easy to get wrong"
([`AGENTS.md`](../../AGENTS.md#things-easy-to-get-wrong)). Design:
[03 §3–§6](../../.tasks/analysis/20261002_party-game-telegram-bot/03_target-architecture.md). What a phone shows past
the views: [14 §3](../../.tasks/analysis/20261002_party-game-telegram-bot/14_review-before-p6.md); the
role pictures: [20261012_role-images](../../.tasks/analysis/20261012_role-images/07_adding-a-role.md); the dev tools:
[16](../../.tasks/analysis/20261002_party-game-telegram-bot/16_dev-role-pick-and-shield.md).
