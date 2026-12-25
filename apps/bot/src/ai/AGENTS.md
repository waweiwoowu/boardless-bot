# apps/bot/src/ai — AGENTS.md

AI players on the bot's side (0.2.0's N6b): the AI service's client, the profiles it offers, asking each AI seat for
its move and falling back, and the host's 🤖 buttons. What an AI seat reads, and how its moves are applied, is the
runtime's (`runtime/ai.ts`, [its guide](../runtime/AGENTS.md#ai-seats)); the contract both sides keep is
[`packages/ai-protocol`](../../../../packages/ai-protocol/AGENTS.md); the service itself is N7's
[`apps/ai`](../../../ai/AGENTS.md). Design:
[04](../../../../.tasks/analysis/20261103_restructure-and-ai-players/04_ai-players.md).

## Map

Its files: the `ai/` lines of [the bot's layer map](../../AGENTS.md#layer-map-after-n3).

## Rules

A rule's "Check:" is a file in `apps/bot/test/` and the test, or its `describe`, that holds it.

### The service

- **Only `index.ts` builds the AI service's client** (`HttpAiClient`, from `AI_SERVICE_URL`: a local address only,
  Q69, which `loadConfig` checks) and hands it to `buildCore`, which wraps it once in `TrackedAiClient`: the profiles'
  cache and the AI players call through the same wrapper, so `/health` and `/admin` report one service (when it last
  answered, the failure since). The tests pass a stub (`test/helpers/ai-stub.ts`). Check: `ai.test.ts`, the AI service
  over HTTP. Why: the tests never reach a service.
- **Every answer is checked against the contract, and a failure is a kind, never a body** (`AiError`: `timeout`,
  `unreachable`, `refused` with its code, `invalid`; `failureKind` for a log line). Check: `ai.test.ts`, fails by kind,
  never with what was sent or answered. Why: an answer may quote what a seat saw, and the owner reads the logs and
  plays.
- **No AI service, no AI players:** without `AI_SERVICE_URL`, `buildCore` builds neither the profiles nor `AiPlayers`;
  a host sees no 🤖 and `/health`'s `ai` is null. The AI service
  down never turns `/health` 503: its seats fall back. Check: `ai-lobby.test.ts`, without an AI service;
  `health.test.ts`.

### The profiles (`profiles.ts`)

- **The profiles are cached, asked outside any handler:** at boot (`index.ts`), then in the background whenever the
  list is read stale — 5 minutes, 30 s after a failure — one call at a time; `refresh()` never rejects. A failure keeps
  the last list and is logged once until a call succeeds; a change is logged with the ids and versions. Check:
  `ai-lobby.test.ts`, the AI profiles' cache.
- **Offered here: a profile that lists this `APP_ENV`** in its `environments`, whose id is its game's (`spy.steady`
  for `spy`), and whose own name (after the dot) is at most 30 characters, since it rides in a button (`p_<name>`); a
  longer one is left out with a log line. Check: the same `describe`. Why the environments: a profile on trial runs on
  staging before prod.

### Asking AI seats (`players.ts`)

- **An AI seat is asked when the game waits on it, never in a handler:** the runner's `onAfterDispatch` (after every
  dispatch, a start and a recovery) pokes each AI seat; a seat its game's `awaited` names gets one request, after a
  250 ms debounce (one request for a burst of moves), in a place among `AI_MAX_CONCURRENT` requests in flight across
  the bot — the seats a game waits on before news. Its answer lands after its think time (`AI_THINK_MS`, drawn by the
  runtime's `think` from the game's seed, the seat, the step and the attempt: never its role), through the runner's
  `aiMove`, at the step it was asked at. Check: `ai.test.ts`, asking AI seats for their moves.
- **A turn always ends, by the game's `autoplay` when it must** (Q72: what a fake player would do, at most 8 moves,
  played as a fallback — `runner.autoplay(…, 'fallback')`, so never a move a player makes only of their own accord, as
  Werewolf's self-destruct): no answer by `respondBy` (`AI_TIMEOUT_MS` from the request, or 5 s before the prompt's deadline when that comes
  first, never under 1 s), refused three times (`AI_REFUSALS`), the service failing, or AI players switched off. A
  refusal is news for the next request ("why"), and the seat is asked again. Check: the same `describe`, gives up at
  respondBy; refused three times; the service down; plays its fallback as one.
- **"Nothing yet" is asked again only once what the seat sees changes** (a wolf waiting for its pack): `seen` is the
  request without its news, ids and clock; until it changes the seat holds, then its fallback plays at `respondBy`.
  Check: the same `describe`, asks again after "nothing yet". Why: an answer that leaves the seat waiting must not loop.
- **News reaches a seat between its turns** (Q85): what a dispatch announced to it (the runner's `onAiNews`, from the
  seat's views) and the table talk it may hear (the table service's `onAiTalk`) are kept, the last 100, for its next
  request; when the game doesn't wait on it, news other than a refusal is a request of its own, after the decisions.
  Its answer may only `say`, and its words go on the channel its request named through the table service's `aiSay`
  (one a second, cut like a person's) — unprompted, only if a person talked or the game announced something since the
  seat last spoke, so two AI seats alone fall silent; a step gone by drops them. Check: `ai.test.ts`, news, table talk
  and an AI seat's words.
- **The end is told to the service** (the runner's `onAiEnded`: the outcome and the record with every role, or
  neither for a game ended early), and the game's seats are forgotten. Check: `ai.test.ts`, tells the service how the
  game ended; of a game ended early.
- **Everything here is in memory:** a restart asks every waiting seat again (the recovery's `onAfterDispatch`), and the
  news kept is lost, like table talk. Check: `ai.test.ts`, asks every waiting seat again after a restart.
- **The log says that a seat was asked and answered, never what it saw, picked or said** (04 §8):
  `[ai] <code> g<game> seat <n> asked (step 4)`, `answered in 812 ms`, `no answer in … ms`,
  `the AI service failed (timeout)`, `…: its fallback plays this turn`. Check: `ai.test.ts`, asks a seat the game waits
  on, once; whole games with AI seats. Why: the owner reads the logs and plays.
- **A seat whose line would tell its role has none** (`hushed`): while whom the game waits on is a secret (its
  `waitSecret`: Werewolf's night, Avalon's assassination, the answer that comes after it too), and for the rest of a step at which a move of
  its was refused secretly. News is never logged by seat. The runner leaves out the seat's own moves there too
  ([its guide](../runtime/AGENTS.md#ai-seats)); a game's own failure (a bug) is logged without the seat. Check:
  `ai.test.ts`, the log tells no AI seat's role; names no AI seat between nightfall and dawn, with decoys off and on;
  nor once 阿瓦隆's assassination waits on one.
  Why: who is asked at night, how often and how long it takes named the wolves and the witch (staging, 2026-12-24);
  being asked again tells a secret refusal; and who hears table talk is a team where a channel routes it.
- **What was left out comes at the game's end,** when every role is public, in one line (`sumUp`):
  `[ai] <code> g<game> AI seats: 84 asked, the slowest answer in 6519 ms, 0 past the think time; fallback turns: 2
  (failed 1, no answer 1); 150 told the news, 0 without an answer`. Until then `/health` and `/admin` say that the
  service fails. Check: `ai.test.ts`, logs a failure there at the end only.
- **The owner's switch** (`setEnabled`, `/admin ai on|off`, Q70) **is in memory:** off, no request is sent — a seat the
  game waits on falls back after its think time (one log line a turn), news is dropped, and no host can seat one more;
  on again, each seat is asked at its next turn. A restart turns AI players on. Check: `admin.test.ts`, AI players in
  /admin.

### The lobby (`lobby.ts`)

- **The host's 🤖 are a part of the table service of their own** (`AiLobby`, as `dev/lobby.ts` is), on the host's card at an
  **online** table whose game has profiles offered here: 🤖 +1, which seats one at once, or opens a page of the profiles
  where several are offered; and **🤖 補到 N 人**, which fills the seats to the game's next usual size
  (`players.usual`), of the profile seated here last, else the first that prod offers (`usual`). The host's card says when
  the service is down. Check: `ai-lobby.test.ts`, the host's 🤖.
- **🤖 −1 takes away the AI player who sat down last** (`lastSeatedFirst`), as 👢 does (`kickSeat`: audited, no message).
  It is on the card, and on the page of profiles, while an AI player sits at the table, **whatever else is missing**: in
  person, without the service, or switched off, since that is when they are in the way. The four then share a row, +1 first
  and ⋯ last, and 補到 N 人 says 「補到 N」 there: a fourth button leaves room for about five characters, and a row more makes a
  full 誰是臥底 table taller than the screen. Check: the same `describe`, takes the one who sat down last away;
  `menus.test.ts`.
- **Its buttons are the bot's own namespace `ai`** (`ai:<code>:<step>:<arg>`: `menu`, `back`, `p_<name>`, `f_<size>`,
  `less`), **answered by state:** for the host, at their table, in the lobby or after a game; anyone else's press, another
  table's or one mid-game has expired. Check: the same `describe`, is for the host alone.
- **Each press checks the limits then** (Q70): the game's most seats, `AI_MAX_SEATS` across the open tables
  (`seats.countAi()`), and the switch — a popup when one is reached; 補到 seats as many as they leave, in one
  transaction and one step, and a second tap on it does nothing. The seat (`seats.addAi`: kind `ai`, its name, the
  profile as `<id>@<version>`) and the step's move are one transaction, then the open menus and every card are redrawn
  (`seatsChanged`, `refreshLobby`); the log line names the stored profile. Check: the same `describe`, refuses past the
  table's seats and past the cap; fills the table in one tap.
- **An AI seat's name is the profile's next one** (`aiName`): its names in order, 🤖 first, the first the table doesn't
  use; when each is taken, the same again with a number. It is never the host (👑 skips it), and leaves by 🤖 −1 or as
  any seat does (⋯ → 👥 → 👢). Check: `ai-lobby.test.ts`, an AI seat's name; takes an AI seat away.
- **When the table changes its game (🎮), the new game's player of the same name takes each AI seat over**
  (`counterpart`: `spy.steady@2` → `werewolf.steady@1`, the version offered now; `seats.setAiProfile`): the seat's
  number, its name and when it sat stay. One without a player of that name here leaves, and the card says so
  ([the tables' guide](../tables/AGENTS.md#another-game-at-the-same-table--changets)); the switch being off changes
  nothing. Check: `change-game.test.ts`, AI players after a change of game.
- **AI players are online only** (Q68: they can't hear what is said aloud): none can be seated at an in-person table, and
  a table switched to 面對面 after AI seats sat lists why on its card, with 🤖 −1 under it, and ▶️ refuses. Check:
  the same `describe`, isn't at an in-person table.

## Gotchas

- **A seat's profile is stored with its version** (`seats.ai_profile`, `game_players.ai_profile`: `spy.steady@1`); a
  request names it without (`profileId`), and `/admin`'s results keep each version apart (Q71). AI seats are never in
  `/top`: they have no user.
- **AI seats read in the host's language** (`tableContext`'s `ai`), since a request's `game.lang` is one per game
  (04 §5): an English host's table is read in English by every AI seat.
- **Without an AI service nothing moves an AI seat:** a game recovered with AI seats after `AI_SERVICE_URL` was
  unset waits on them until its deadlines give their defaults (or the host's ⏭️). Keep the key set while such a game
  runs: compose pins it in staging and prod (`http://boardless-ai:8091`), so only a dev `.env` can lose it.
- **The bot's own:** [`apps/bot/AGENTS.md`](../../AGENTS.md#gotchas).

## Tests

`ai.test.ts` (the runtime's side, asking, the client over HTTP, news and words, whole games through the core),
`ai-lobby.test.ts` (the host's 🤖, the profiles' cache, the names), `admin.test.ts` (the switch, the results) and the
golden transcripts `spy-6p-online-ai` and `change-game-6p-online-ai` (`:ai steady`); how to run them:
[the bot's Tests](../../AGENTS.md#tests).

## Read more

The rest of the bot: [`apps/bot/AGENTS.md`](../../AGENTS.md). The contract:
[`packages/ai-protocol`](../../../../packages/ai-protocol/AGENTS.md). The design: [04 §5–§11](../../../../.tasks/analysis/20261103_restructure-and-ai-players/04_ai-players.md), the plan's
[N6b](../../../../.tasks/analysis/20261103_restructure-and-ai-players/09_implementation-plan.md).
