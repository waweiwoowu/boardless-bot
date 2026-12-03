# packages/ai-protocol — AGENTS.md

`@boardless/ai-protocol`: the contract between the bot and the AI service
([04 §5–§7](../../.tasks/analysis/20261103_restructure-and-ai-players/04_ai-players.md)) — what the bot sends for an AI
seat, what the service answers, and the function that builds the first from a game. Both sides import it; nothing else
is shared. Read the root [`AGENTS.md`](../../AGENTS.md) first, for its secrecy rules and its Words (an **AI player**, an
**AI profile**, never "bot").

## Map

```
src/contract.ts   PROTOCOL, the endpoints (PATHS), the limits, every message as a zod schema with its type:
                  ActRequest, ActResponse (Move), Profiles, GameEnd, Health, ErrorResponse
src/observe.ts    observe(): what an AI seat sees of a game, from its view and prompts through the game's own UI;
                  announced() (a dispatch as news); actRequest() (a whole request); waits() (a decision, or news only)
src/answer.ts     answerSchema(): the answer's JSON Schema for an LLM's structured outputs, the options as enums
src/schema.ts     jsonSchema(): the whole contract as JSON Schema
schema/v1.json    that document, committed, for a player written in another language (Q67)
src/testkit/      @boardless/ai-protocol/testkit: sampleRequest, sampleTable
```

Who uses it: the bot (N6b: `apps/bot/src/ai/` asks and applies) and the AI service (N7: `apps/ai`); the games' secrecy
properties, through the test kit.

## Rules

A rule's "Check:" is a file in `test/` and the test, or its `describe`, that holds it; "the games'" is each game's
`test/properties.test.ts`, "the bot's" is in `apps/bot/test/`.

### What a request holds

- **An AI seat is sent what a person in that seat would see, and nothing else:** `observe` reads `view(state, {seat})`
  and `prompts(state, seat)` and draws them with the game's `GameUi`; never the state, another seat's view or the
  omniscient one. A new field comes from one of those, or from what the whole table knows. Check: `observe.test.ts`,
  secrecy; the games', no viewer can tell, whose `hidden` compares the request too. Why: the views are the secrecy the
  property tests prove.
- **`talk` is where a `say` would go, never who hears it** (a game's `talk` routes by role): the channel and its label,
  or null when nobody would hear the seat. Check: `observe.test.ts`, what a seat may say.
- **A request is complete** (Q84): the rules, the screens and the view are in every one, and the service answers it
  without an earlier one. Only what was said since, `news`, comes once. Check: `contract.test.ts`, a request without a
  part of it is refused.
- **`observe` and `actRequest` are pure:** the clock, the ids and the news come in. Why: the bot and the arena send the
  same request for the same game.
- **A prompt without options isn't in a request, and `waits` tells a decision from news** (Q85): some option that
  isn't `aside`. Ask `waits`, never `prompts.length`: Werewolf's ⚡ is a prompt that waits on nobody. Check:
  `observe.test.ts`, what a seat may do.
- **Every option of a prompt is offered by its `arg`,** with the label of the button people press. Check: the games',
  asks an AI seat with a request of the contract.

### What an answer may be

- **A move is one of three kinds, whole:** `{prompt, option}`, `{text}` or `{command, args?}`, strict objects. An option
  names its prompt, as a button carries its namespace: two open prompts may have an option of the same name. Check:
  `contract.test.ts`, refuses a move of no kind, or of two.
- **The service picks no channel, seat or step:** an answer has no field for them, so an AI seat can speak and move only
  as itself.
- **`answerSchema` saves retries and decides nothing:** what it accepts is an `ActResponse` (but for `protocol`), and
  the bot looks every option up in the seat's current prompts anyway, as for a press. Check: `answer.test.ts`, the
  answer asked of an LLM. Why: a server may ignore a schema.
- **`note` is asked for in dev only, never logged or stored** (Q73); asked for, it is required and first. Check:
  `answer.test.ts`, the reason first. Why: an LLM reasons before it picks, and the local one skips an optional field.

### Changing it

- **A field added is a minor change:** optional, dropped by a reader that doesn't know it (so objects aren't strict,
  `Move` aside). Anything else — a field removed, renamed or required, a new kind of move or news — is a new `PROTOCOL`
  and `/v2/`, served beside `/v1/` until the bot moves. Check: `contract.test.ts`, a field added later is dropped.
- **`schema/v1.json` changes only with the contract:** `UPDATE_SCHEMA=1 pnpm --filter @boardless/ai-protocol test`,
  then `pnpm format`, and review the diff like code. Check: `schema.test.ts`, is the committed file.
- **`src/` imports zod and the engine's types, never its code** (03 §10's rule 6). Check: the bot's
  `architecture.test.ts`, 6. Why: the service and any other reader stay free of the rules; `isOpen` is written out in
  `observe.ts` for this.
- **`Health` and `ErrorResponse` are names, states and codes:** never a prompt, a view, a role or what was sent. Check:
  `contract.test.ts`, health and errors. Why: both end up in logs, and the owner reads them and plays.

## Gotchas

- **A prompt's `deadline` says what people's ⏰ line says,** so a game's deadlines are part of its secrecy: Werewolf's
  one-part night stretched only for a living witch who hadn't acted, found by N6a and fixed in
  `fix/werewolf-night-deadline` ([09 §2 N6a](../../.tasks/analysis/20261103_restructure-and-ai-players/09_implementation-plan.md)).
- **Comparing requests is slow** (a whole screen drawn per seat): a property over many pairs samples its states, as
  誰是臥底's does, and compares only states a game rests in, as Werewolf's does.

## Tests

`pnpm --filter @boardless/ai-protocol test`: no server, no network; the engine's toy game is the only game
(`test/toy.ts`). The apps and the games import the package built: `pnpm build` after a change here.

- `test/contract.test.ts`: what each message takes and refuses, the limits, the paths.
- `test/observe.test.ts`: a request field by field, the options, deadlines, talk and news, and secrecy over random
  games.
- `test/answer.test.ts`: the LLM's schema, each answer it takes read as an `ActResponse`.
- `test/schema.test.ts`: `schema/v1.json` is the contract and takes what the contract takes.

**The test kit:** `sampleRequest(game, {players, mode?, lang?, settings?})` gives `(state, seat)` → the request that
seat would be sent, with a made-up table and the news of going from `initial()` to that state; a game's secrecy property
hands it to the engine's `assertHidden` as `see`.

## Read more

The design: 0.2.0's [04](../../.tasks/analysis/20261103_restructure-and-ai-players/04_ai-players.md) (§5 the contract,
§6 what an AI seat sees, §7 how the bot applies an answer, §8 the side channels); structured outputs:
[12 §5](../../.tasks/analysis/20261103_restructure-and-ai-players/12_friend-architecture-review.md); the decisions:
[10](../../.tasks/analysis/20261103_restructure-and-ai-players/10_decisions-and-risks.md). What an AI seat reads, a
game's view and screens: [the engine's guide](../engine/AGENTS.md).
