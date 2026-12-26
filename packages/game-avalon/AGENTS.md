# packages/game-avalon — AGENTS.md

`@boardless/game-avalon`: 阿瓦隆 (The Resistance: Avalon), the first real game. It implements the contract in
[`packages/engine/AGENTS.md`](../engine/AGENTS.md): read it first (Claude Code loads it with this guide).

## Map

```
src/roles.ts      the roles, good/evil per count, team sizes, the two-Fail quest, who knows what (05 §2–§3);
                  ROLES, RESERVED_ROLES and EXTRAS, the role art's names
src/settings.ts   the table's settings (zod), the presets, 基本版 and 自訂 compositions, validation, the ⚙️ menu
src/rules.ts      the decider: state, events, decide/evolve, phase, prompts, outcome, typed input,
                  autoplay (fake players), secret, scrub (D10), stats; rulesVersion
src/view.ts       what a viewer may know: AvalonView and LadyView, and view() (an AI seat's input too)
src/copy.ts       role and team names, settings words, refusals, /rules, the eyes-closed script
src/ui.ts         the screens: the card, 👁, the result, the review, the record, announcements; for AI seats' requests only,
                  the role card, the board (with the quest log), the vote section and the prompts
src/index.ts      the GameDef: the rules, the screens, assets/ and the role art
assets/           the placeholders: manifest.json, roles/<role>.png, CREDITS.md
```

## Rules

A rule's "Check:" is a file in `test/` and the test, or its `describe`, that holds it; "the bot's" is in
`apps/bot/test/`.

### What every seat sees

- **People play on one card** (`card()`; the engine's rule), the same words for every role, but for 你 and their own turn or
  vote: what is asked and the round; the quests and the rejections; the last team, what became of it and who voted how; the
  Lady; a rule that decides this very round. While a team is on its quest, that team is the last one. The board, the vote
  section and the prompts must go on saying the same: an AI seat reads those. Check: `card.test.ts`; the bot's
  `avalon-card.test.ts`, over random games. Why: the quests and the last votes are what a team and a vote are judged on.
- **The assassination's card says nothing of whom the table waits for:** the same first line and the same table on every card,
  the Assassin's too, whose own line and buttons come under them, and no `waits`. The call itself is on the card
  (`onCard`), and in person every phone rings alike (the runtime's rule). Check: `card.test.ts`, the assassination; the bot's
  `avalon-card.test.ts`, what the phones on one table must not tell.
- **A button that confirms a pick (✅, 🌊, 🗡️) is on the card from the start,** coloured once the pick is whole. Check:
  `card.test.ts`, what each question shows. Why: one that came with the first pick would push the others up.
- **Quest cards are never attributed (D10, S8):** a card's value is in the state only until its quest resolves.
  `QuestResolved` keeps the number of Fails, the state drops the cards, and `scrub` erases every value from the stored
  log in the same commit; a game **ended early** mid-quest has the cards already played erased in the commit that ends
  it (`scrubEnded`, R26), and at boot for games an older build ended. No view holds a card, not the member's own nor
  the omniscient one, and nothing the member sees afterwards (the card, the toast) says which card it was.
  Check: `properties.test.ts`, no stored event, state or view holds a quest card once its quest resolved;
  `rules.test.ts`, the log. Why: a card tied to a seat would say who is evil.
- **A card is final on the tap** (`card_played`). Check: `rules.test.ts`, quests. Why: only an evil player could ever
  change one, so a second card event from a seat would mark it evil.
- **Every member gets the same quest prompt (S4),** good or evil: identical buttons and text, before and after the
  card. A good player's Fail is refused by `decide` with a `secret` rejection (`good_must_succeed`), which the bot
  handles like any (the engine's "Mark every refusal"). Check: `properties.test.ts`, the same quest
  prompt for good and evil members; `ui.test.ts`, before and after the card; the bot's `avalon-card.test.ts`, a refused
  Fail changes no card and rings no phone.
- **The board shows the quests, the sizes, the leader, the team and who has voted or played — never how, nor anything
  a role knows (S4).** What a role knows (Merlin's evil players, Percival's candidates, an evil
  role's partners, and what to keep in mind: "莫德雷德不在名單上"…) is in the 👁 popup only (`peek`, seat numbers, ≤ 200
  characters). Check: `ui.test.ts`, the board is public; role cards and the 👁 popup.
- **The role card holds no secret and reads the same for every role,** "本局角色：…" (every role in play) included.
  Check: `ui.test.ts`, role cards and the 👁 popup, the same text for every role.
- **The vote section and the board's quest log look the same for every role (S4):** the section is the last revealed
  proposal, titled 📊 上次投票結果, ending with how its quest went once that is over; the quest log lists every quest's
  Fail count, its leader and team, a card the deadline played, and the Lady's use after it. Results are not announced.
  Check: `ui.test.ts`, the vote section and the quest log, the same for every role.
- **Once a member's quest card is in, their question stays without buttons until the quest is over,** the same for every
  member whichever card. Check: `card.test.ts`, at a quest; `ui.test.ts`, the same quest prompt before and after the
  card.
- **A voter's card shows their own vote until the reveal,** as the review left it (14). Check: `card.test.ts`, at the
  vote; `ui.test.ts`, the voter's own vote until the reveal.
- **The leader's draft and the Assassin's pick are theirs alone until confirmed, and votes are secret until the last is
  in;** the omniscient view exists only once the game is over (S2), and then every view shows every role. Check:
  `properties.test.ts`, secrecy; `rules.test.ts`, the vote.
- **The team's ✅ is plain until the draft has the team's size, green then** (the engine's "none is grey"); a press
  before gets `decide`'s `team_size` refusal, with the count it needs. Check: `ui.test.ts`, the
  leader taps seats and confirms; `rules.test.ts`, team building.

### The rounds

- **A phase moves the step:** `team:R-A`, `vote:R-A`, `quest:R`, `lady:R`, `assassin`, `over`; picking seats, voting
  and playing cards don't. Check: `rules.test.ts`, phases and prompts. Why: nobody's buttons go stale mid-phase.
- **Avalon's callback namespaces:** `t` (the team), `v` (the vote), `q` (the quest), `ld` (the Lady: `l` is the bot's
  `/lang` picker), `a` (the Assassin).
- **The leader may take a team back once per leader's turn** (the friends' house rule; `withdraw`, a table setting, on
  by default): during the vote the leader's prompt also offers ↩️ (arg `w`), until the last vote is in. `TeamWithdrawn`
  sends the stage back to `team:R-A` with the team as the draft: the proposal is dropped (the next keeps its number: no
  rejection), its votes are never revealed, and `withdrawals` keeps the public record: `history()` (📜 本局紀錄: "↩️ 撤回")
  lists a round's take-backs and proposals in the order they happened. The vote prompts are deleted like any finished
  prompt; the re-proposed team's vote prompt says what happened. Fake leaders never use it. A state from before has
  neither `withdrawn` nor `withdrawals`, and offers it. Check: `rules.test.ts`, taking a team back; `ui.test.ts`, a
  round's take-backs in order.
- **Votes are typed in person only (Q23):** the deal records the mode (`Dealt.mode`; absent in an older log, which
  played in person), and online `parseText` reads no vote: a word is table talk, and the online vote prompt says to
  vote with the buttons. The leader's typed team and the Assassin's typed seat are read in both modes. Check:
  `rules.test.ts`, no vote read online. Why: at an online table, typed text is talk.
- **With `timers` on (the online default), every stage has a deadline counted from its start (05 §4):** `at` on the
  events that open a stage; an older log has none, and no deadline. Check: `rules.test.ts`, deadlines and defaults,
  one per stage.
- **Whoever a stage awaits gets its documented default** at the deadline (`timeout`), at the host's ⏭️ or for seats that
  left (`skip`): the leader's picks filled up (themselves, then clockwise), a missing vote **not an approval** (it can't
  help a team to its majority), a missing card **Success**, the Lady's or the Assassin's pick confirmed — with no pick,
  the Lady unused (she stays) and the assassination missed (`assassin_timeout`). `DefaultsApplied` records who and why,
  publicly, and the sections and the end say it; `skipText` never names the Assassin nor says whether a pick was made.
  Check: `rules.test.ts`, deadlines and defaults; `ui.test.ts`, defaults told, never silent. Why: the board showed whom
  the table waited for.
- **The 🗡️ confirm shows once a target is picked, and `decide` still refuses `assassinate` without one**
  (`no_target`): the UI never decides legality (the root's rules in `decide`). Check: `rules.test.ts`, the
  assassination.
- **The end is the result, the review, the record, a page each** (20261225's 03 §7): `result` says who won, the quests,
  the Assassin's shot and who was what; `summary` tells the game; the vote track is the record's alone (Q28). Check:
  `card.test.ts`, the result, once it is over; `ui.test.ts`, the record.

### The Lady, the Assassin and a seat that leaves

- **What the Lady showed is in the holder's view only, until the game is over:** in their 👁 popup, to which their card
  points through the next round's first proposal (an AI seat's news does it, `onCard`). Who holds her, who has held her
  and who examined whom are public; the holder's pick is theirs alone until confirmed. Check: `ui.test.ts`, the Lady:
  what she saw in the 👁 popup only, never in a message; `card.test.ts`, the Lady.
- **The Lady's result is never in an event:** `LadyExamined` names the two seats, and the view derives the loyalty
  from the roles. Check: `rules.test.ts`, the Lady shows the holder alone what she saw (no event says good or evil).
- **A game from before the Lady has no `lady` field in its state,** and plays as a table without her. Check:
  `rules.test.ts`, a state saved before the Lady existed.
- **A seat that leaves is recorded (Q22):** `leave` → `SeatLeft` (public, `departed`), and the outcome marks the seat
  `left` (no result in the statistics). Check: `rules.test.ts`, a seat that leaves.
- **Whoever names Merlin is `assassinOf(state)`:** the Assassin, else — the Assassin having left, before or during the
  assassination — the lowest-numbered evil seat still at the table, whatever its role (a departed Assassin's pick goes
  with them); the call passes at once, never to a default. With no evil seat left, three successes stand. The view's
  `assassin` tells that seat itself during the assassination, and everyone once the game is over; the stand-in's 👁 says
  so. Check: `rules.test.ts`, a departed Assassin's call passed on. Why: the evil team never learns which of them is the
  Assassin.
- **Whom the assassination waits on is a secret** (`waitSecret`, the engine's): the host's 🔔 counts nobody then, and the
  log has no line of an AI seat. Check: `rules.test.ts`, the one stage whose awaited seat is a secret; the bot's
  `ai.test.ts`, names no AI seat in 阿瓦隆's log. Why: `[ai] … seat 6 asked` was the Assassin. A person's own
  `TargetChanged` line still names their seat.
- **The evil channel (05 §8):** at an online table, during the assassination an evil player's typed text reaches the
  evil team only (Oberon included: it has just shown itself), labelled 😈; good players still talk to everyone. The
  assassination's card, the same words for everyone with 👁 for the evil team, says so aloud online. Check:
  `rules.test.ts`, table talk; `ui.test.ts`, the Assassin called with the same text for everyone. Why: it is a rule,
  not a secret.

### Settings, pictures and the dev tools

- **A new setting follows the engine's Settings** (at the end of `fields`, a `.catch(default)`, and a deal recorded
  without it playing as before). The Lady is the pattern: a game dealt before her has no `lady` and plays without her.
  `withdraw`, the last field, is not: it came with the take-back it governs, and absent from an older deal it offers ↩️
  (`decide` and the prompt test `withdraw === false`), so the games in flight at that deploy gained the take-back.
  Check: `rules.test.ts`, a state saved before the Lady existed; taking a team back, a table setting.
- **Every role in `ROLES` has its placeholder** in `assets/` (`roles/<role>.png`; replace a file under the same
  name), listed in `manifest.json` and credited in `CREDITS.md`; `index.ts` points `GameDef.assets` there, and
  `roleImage` names `roles/<myRole>`. Check: the bot's `assets.test.ts`, game images.
- **The role pictures are in the repo's `art/avalon/roles/<role>/`** (20261012_role-images): `GameDef.art` names its
  folders — `ROLES`, `RESERVED_ROLES` (`roles.ts`: Good and Evil Lancelot, reserved for later) and `EXTRAS` (the card
  back, the Lady of the Lake, Excalibur). A new role takes its reserved id, moved from `RESERVED_ROLES` into `ROLES` in
  the pull request that builds it. Check: the bot's `role-art.test.ts`, the ids. Every place a role goes:
  [adding-a-role.md](../../docs/adding-a-role.md).
- **The owner's pinned role** (dev only, 16): `setup` applies `SetupInput.dev.pins` with the engine's `pinRoles` after
  its shuffle — the first leader is drawn as before, the deal recorded as dealt — and `composition` / `roleName` give
  the dev tools' 🎭 its choices; `seatRoles` gives 🔮 透視 who holds what (the owner's board lists the fake players').
  Avalon has no 矛盾. Check: `rules.test.ts`, the owner's pinned role dealt to its seat.

## Gotchas

- **A defaulted member plays no card event,** so a quest's card count is its team minus its defaulted seats, not its
  size.
- **The Assassin is a secret inside the evil team:** `assassin` in a view is for that seat alone until the game is
  over. The secrecy property swaps roles between seats a viewer can't tell apart, and so catches a view that tells the
  team which of them names Merlin.

And every game's: [the engine's](../engine/AGENTS.md#gotchas).

## Tests

`pnpm --filter @boardless/game-avalon test` (no database); one file: `pnpm --filter @boardless/game-avalon exec
vitest run test/rules.test.ts`. Each `describe` names what it checks:

- `test/rules.test.ts`: 05 §11's matrix — the tables, the settings, the setup, who knows what, team building, the
  vote, taking a team back, quests, the Lady, deadlines and defaults, table talk, the assassination, a seat that
  leaves, typed input, fake players, the log, the stats, phases and prompts.
- `test/properties.test.ts`: hundreds of random games with fast-check — termination, exact replay of the **erased**
  log, determinism, no quest card once its quest resolved; secrecy: a flipped vote, a flipped quest card (hidden from
  everyone, the player too), the draft, the Assassin's pick, and roles swapped between seats a viewer can't tell
  apart, in the request an AI seat is sent too; the same quest prompt for good and evil; a whole game at every count
  with the defaults.
- `test/ui.test.ts`: the board and the role card the same for every role, the prompts, the vote section and the quest
  log, the announcements, the record, the Lady, the defaults told, statistics in words, and the copy (popups within
  200 characters, English with no Chinese left in it).
- `test/card.test.ts`: the card at each question, in both languages, and at every step of random games — every option
  once, the same whatever the role, the same table for every seat, a first line that fits — and the result.

The bot plays Avalon through the whole core in `apps/bot/test/avalon.test.ts`, and random games of it on the
card in `avalon-card.test.ts`.

## Read more

The rules every game keeps: the root's "Things easy to get wrong"
([`AGENTS.md`](../../AGENTS.md#things-easy-to-get-wrong)) and the engine's contract and Gotchas. Design:
[05](../../.tasks/analysis/20261002_party-game-telegram-bot/05_game-avalon.md). The review before P6:
[14](../../.tasks/analysis/20261002_party-game-telegram-bot/14_review-before-p6.md); the dev tools:
[16](../../.tasks/analysis/20261002_party-game-telegram-bot/16_dev-role-pick-and-shield.md); the role pictures, and
adding a role: [20261012_role-images](../../.tasks/analysis/20261012_role-images/07_adding-a-role.md).
