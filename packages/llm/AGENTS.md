# packages/llm — AGENTS.md

`@boardless/llm`: the LLM plumbing every process shares (0.2.0's N5,
[05 §6](../../.tasks/analysis/20261103_restructure-and-ai-players/05_refactor-findings.md)). Read the root
[`AGENTS.md`](../../AGENTS.md) first.

## Map

```
src/failover.ts   FailoverLlm (a primary and a fallback, the reference's, ported: 01 §4.9), isAborted,
                  modelNameWarnings; the shapes it reads (Llm, LlmClient, LlmEndpoint, LlmRequest, …)
src/openai.ts     the OpenAI SDK as an LlmClient: openAiEndpoint (FailoverLlm's endpoints), openAiModels (the boot's
                  model check), OpenAiServer (a server as a config names it)
src/local.ts      isLocalHost: whether a host is on this machine or its network (Q50, Q69)
```

Who uses it: 誰是臥底's word generator (`@boardless/wordgen` takes an `Llm`) and the bot, which builds the clients from
`WORDGEN_LLM_*` in `apps/bot/src/words/llm.ts` and refuses a non-local base URL in `config.ts`. **N7 adds the AI
service's providers here** ([04 §11.1](../../.tasks/analysis/20261103_restructure-and-ai-players/04_ai-players.md), Q81):
`openai` (today's client), `command` (a developer's script over stdin and stdout) and `mock`, and one function that
builds a provider from an env prefix and `APP_ENV`. It is imported **built** (`dist/`): `pnpm build` after a change.

## Rules

- **The LLMs are local only** (Q50; Q69 for AI players): a process's config refuses a base URL whose host isn't
  `isLocalHost`, so no prompt leaves the network. Staging and prod will accept nothing else (N7).
- **No client is built in a test**: the clients are built where a process starts (the bot's `index.ts`), and the tests
  hand `FailoverLlm` a mock `LlmClient`. Nothing here opens a connection on import.
- **No clock and no log of its own**: `FailoverLlm` takes `now` and `log`, and `label` names the caller in its lines
  (`[words] primary LLM … failed`). Its lines say models and errors — **never a prompt, a word or an answer**.
- **A cancelled call is not a failure** (01 L17): `isAborted` trusts the caller's signal first, so a cancel never marks
  the primary down nor re-sends to the fallback.
- **Qwen3 on vLLM needs `chat_template_kwargs: {enable_thinking: false}`** (01 L18): `OpenAiServer.disableThinking`
  sends it.
- **An LLM never decides game state** (the root guide): what a model writes is checked by code before anything uses it.

## Gotchas

None of its own yet.

## Tests

`pnpm --filter @boardless/llm test`: mocks only, no server (Rules).

## Read more

The design: 0.2.0's [05 §6](../../.tasks/analysis/20261103_restructure-and-ai-players/05_refactor-findings.md);
N7's providers: [04 §11.1](../../.tasks/analysis/20261103_restructure-and-ai-players/04_ai-players.md).
