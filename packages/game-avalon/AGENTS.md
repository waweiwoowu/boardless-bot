# packages/game-avalon — AGENTS.md

`@boardless/game-avalon`: 阿瓦隆 (The Resistance: Avalon), the first real game (P2). Read the root
[`AGENTS.md`](../../AGENTS.md) and the contract in [`packages/engine/AGENTS.md`](../engine/AGENTS.md) first.

## Map

```
src/roles.ts      the roles, good/evil per count, team sizes, the two-Fail quest, who knows what (05 §2–§3)
src/settings.ts   the table's settings (zod), the presets, 基本版 and 自訂 compositions, validation, the ⚙️ menu
src/rules.ts      the decider: state, events, decide/evolve, phase, prompts, outcome, typed input,
                  autoplay (fake players), secret, scrub (D10), stats
src/view.ts       what a viewer may know: AvalonView and LadyView, and view() (an AI seat's input too)
src/copy.ts       role and team names, settings words, refusals, /rules, the eyes-closed script
src/ui.ts         the screens: board (with the quest log), the vote section, prompts, announcements, role card,
                  👁, review, record
```

It depends on `@boardless/engine` (and zod) only, and is imported **built** (`dist/`): `pnpm build` after a change,
before the bot sees it.

## Rules

### What every seat sees

- **Quest cards are never attributed (D10, S8).** A card's value is in the state only until its quest resolves;
  `QuestResolved` keeps the number of Fails, the state drops the cards, and `scrub` erases every value from the stored
  log in the same commit; a game **ended early** mid-quest has the cards already played erased in the commit that ends
  it (`scrubEnded`, P7 — R26; and at boot for games an older build ended). No view holds a card — not the member's own, not the omniscient one — and nothing the member
  sees afterwards (the retired prompt, the toast) says which card it was. **A card is final on the tap**: only an evil
  player could ever change one, so a second card event from a seat would mark it evil.
- **The same quest prompt for every member (S4).** Good and evil members get identical buttons and text; a good
  player's Fail is refused by `decide` with a `secret` rejection: never logged, and in person worded like any secret
  refusal, the reason in the seat's 👁.
- **The board is public (S4).** It shows the quests, the sizes, the leader, the team and who has voted or played —
  never how, and never anything a role knows. What a role knows (Merlin's evil players, Percival's candidates, an evil
  role's partners, and what to keep in mind: "莫德雷德不在名單上"…) is in the 👁 popup only (`peek`, seat numbers, ≤ 200
  characters); the role card holds no secret and reads the same for every role — "本局角色：…" (every role in play)
  included. Since the friends' game (2026-10-04): a tapped spoiler stayed open on a phone.
- **The section and the quest log are public too (S4):** the vote section (the last revealed proposal, titled 📊 上次投票結果 and, once
  its quest is over, ending with how it went) and the
  board's quest log (every quest's Fail count, its leader and team, a card the deadline played, the Lady's use after
  it — since P3's live checks, in place of a last-quest section) look the same for every role; a test checks it. Results are not
  announced as new messages, and **every prompt is deleted when its phase ends** (`retired` → null): a member's quest
  prompt, once the card is in, stays without buttons — the same for every member, whichever card — until then.
- **The leader's draft and the Assassin's pick are theirs alone** until confirmed; votes are secret until the last is
  in; the omniscient view exists only once the game is over (S2), and then every view shows every role.
- **The team's ✅** is plain until the draft has the team's size, green then — never grey (Q20: Telegram Web can't show
  it); a press before gets `decide`'s `team_size` refusal, the count it needs.

### The rounds

- **Phases move the step** (`team:R-A`, `vote:R-A`, `quest:R`, `lady:R`, `assassin`, `over`): picking seats, voting
  and playing cards don't, so nobody's buttons go stale mid-phase.
- **Taking a team back (the friends' house rule, 2026-10-04):** during the vote the leader's prompt also offers
  ↩️ (`withdraw`, arg `w`), once per leader's turn (`withdrawn`), until the last vote is in. `TeamWithdrawn` sends the
  stage back to `team:R-A` with the team as the draft: the proposal is dropped (the next keeps its number — no
  rejection), its votes are never revealed, and `withdrawals` keeps the public record (📜 本局紀錄: "↩️ 撤回"). The
  vote prompts are deleted like any finished prompt; the re-proposed team's vote prompt says what happened. Fake leaders never use it. A state
  from before has neither field and offers it.
- **Typed votes in person only (Q23):** the deal records the mode (`Dealt.mode`; absent in a log from before 2026-10-06 =
  in person), and online `parseText` reads no vote — a word is table talk; the online vote prompt says to vote with the
  buttons. The leader's typed team and the Assassin's typed seat are read in both modes.
- **Deadlines and defaults (P3, 05 §4):** with `timers` on (the online default) every stage has a deadline counted
  from its start (`at` on the events that open a stage; a log from before P3 has none, and no deadline). At the
  deadline (`timeout`), at the host's ⏭️ or for seats that left (`skip`), whoever the stage awaits gets the default:
  the leader's picks filled up (themselves, then clockwise), a missing vote **not an approval**, a missing card
  **Success**, the Lady's or the Assassin's pick confirmed — with none, the Lady unused (she stays) and the
  assassination missed (`assassin_timeout`). `DefaultsApplied` records who and why, publicly (the board showed whom
  the table waited for), and the sections and the end say it. A defaulted member plays no card event, so the card
  count of a quest is its team minus its defaulted seats. `skipText` never names the Assassin nor says whether a
  pick was made.
- **Rules live in `decide` only.** The prompts are the allow-list a press is looked up in; the UI never decides
  legality (the 🗡️ confirm shows once a target is picked, but `decide` refuses `assassinate` without one).
- **The end:** `summary` is the review alone, ending with the hint to its 📜 本局紀錄 (the runtime's button on that
  message, Q28); the vote track is no longer sent.

### The Lady, the Assassin and a seat that leaves

- **The Lady of the Lake (P3):** who holds her, who has held her and who examined whom are public; the holder's pick
  is theirs alone until confirmed, and **what she showed is in the holder's view only** — in their 👁 popup; the
  holder's message names whom they examined (`peek: true`, so it carries 👁) — until the game is over. The result is never
  in an event: `LadyExamined` names the two seats, and the view derives the loyalty from the roles. Her prompt's
  namespace is `ld` (`l` is the bot's `/lang` picker). A state saved before P3 has no `lady` field: it plays as a
  table without her.
- **A seat that leaves (Q22):** `leave` → `SeatLeft` (public, `departed`); the outcome marks the seat `left` (no result
  in the statistics). Whoever names Merlin is `assassinOf(state)`: the Assassin, else — the Assassin having left — the
  lowest-numbered evil seat still at the table (a departed Assassin's pick goes with them); with none left, three
  successes stand. The view's `assassin` tells that seat itself during the assassination (its teammates never learn
  which of them is the Assassin — the secrecy property caught a first version that told the whole evil team) and
  everyone once the game is over; the stand-in's 👁 says so.
- **The evil channel (P3, 05 §8):** at an online table, during the assassination an evil player's typed text reaches
  the evil team only (Oberon included: it has just shown itself), labelled 😈; good players still talk to everyone.
  The assassination's call — the same text for everyone, with 👁 for the evil team — says so aloud online: a rule,
  not a secret.

### Settings, pictures and the dev tools

- **A new setting goes at the end of `fields`:** a ⚙️ button carries its field's index, so a menu still on screen
  after a deploy keeps pointing at the same fields.
- **Images:** `assets/` beside `src/` — `manifest.json`, `roles/<role>.png` (placeholders: replace a file under the same
  name) and `CREDITS.md`; `index.ts` points `GameDef.assets` there, `roleImage` names `roles/<myRole>`. Every role in
  `ROLES` needs its placeholder (a test checks). **The role pictures** are in the repo's `art/avalon/roles/<role>/`
  (20261012_role-images): `GameDef.art` names its folders — `ROLES`, `RESERVED_ROLES` (`roles.ts`: Good and Evil
  Lancelot, reserved for later) and `EXTRAS` (the card back, the Lady of the Lake, Excalibur). A new role takes its
  reserved id, moved from `RESERVED_ROLES` into `ROLES` in the PR that builds it.
- **The owner's pinned role** (dev only, 2026-10-12; [16](../../.tasks/analysis/20261002_party-game-telegram-bot/16_dev-role-pick-and-shield.md)):
  `setup` applies `SetupInput.dev.pins` with the engine's `pinRoles` after its shuffle — the first leader is drawn as
  before, the deal recorded as dealt — and `composition` / `roleName` give the dev tools' 🎭 its choices; `seatRoles`
  gives 🔮 透視 who holds what (the owner's board lists the fake players'). Avalon has no 矛盾.

**Known gaps** (the review before P6, [14](../../.tasks/analysis/20261002_party-game-telegram-bot/14_review-before-p6.md),
2026-10-06) — **fixed on `fix/p5-review`** but one: typed votes online (F8, above), a departed Assassin (F9, above),
`good_must_succeed`'s alert in person (F7: the runner words every secret refusal alike there, the reason in 👁), and
`evolve`'s default branch (F3: it throws on an unknown event type). **Left as recommended:** the vote prompt shows the
seat's own vote before the reveal (F17).

**From the two-account live check** ([15 L3](../../.tasks/analysis/20261002_party-game-telegram-bot/15_two-account-live-check.md),
2026-10-06), **fixed on `feat/live-check-2`**: `history()` printed a round's withdrawals before all its proposals; it
now sorts them together by attempt, a ↩️ before the proposal that took its number.

## Gotchas

None of its own; every game's: [the engine's](../engine/AGENTS.md#gotchas).

## Tests

`test/rules.test.ts` is 05 §11's matrix (tables, presets, knowledge per role, vote math, five rejections and the
auto-approve variant, the two-Fail rule, assassination, typed input, autoplay, scrub, stats);
`test/properties.test.ts` plays hundreds of random games with fast-check — termination, exact replay of the
**erased** log, determinism, and secrecy: a flipped vote, a flipped quest card (hidden from everyone, the player too),
the draft, the Assassin's pick, and roles swapped between seats a viewer can't tell apart; `test/ui.test.ts` checks
that the board and the role card look the same for every role, popups fit in 200 characters, and English has no
Chinese left in it.

## Read more

Design: [05](../../.tasks/analysis/20261002_party-game-telegram-bot/05_game-avalon.md).
