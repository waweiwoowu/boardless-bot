# packages/llm — AGENTS.md

`@boardless/llm`: the LLM plumbing every process shares
([05 §6](../../.tasks/analysis/20261103_restructure-and-ai-players/05_refactor-findings.md)). Read the root
[`AGENTS.md`](../../AGENTS.md) first: its "Things easy to get wrong" holds the rules every LLM call keeps (local only,
no client in a test, never a word in a log, never game state).

## Map

```
src/failover.ts   FailoverLlm (a primary and a fallback, the reference's, ported: 01 §4.9), isAborted,
                  modelNameWarnings; the shapes it reads (Llm, LlmClient, LlmEndpoint, LlmRequest, …)
src/openai.ts     the OpenAI SDK as an LlmClient: openAiEndpoint (FailoverLlm's endpoints), openAiModels (the boot's
                  model check), OpenAiServer (a server as a config names it)
src/local.ts      isLocalHost: whether a host is on this machine or its network (Q50, Q69)
src/provider.ts   the providers a config names (N7): llmConfig (an env prefix's keys → openai | mock | none, refused
                  at boot when it can't run), buildLlm (→ LlmProvider: the Llm, its models, health, probe, the model
                  check), llmLine (the banner's)
src/mock.ts       MockLlm: answers without a server, fitted to the request's JSON schema, from a seed; or scripted
src/usage.ts      usageOf (a completion's tokens: input, output, cached and thinking when reported), addUsage
```

Who uses it: 誰是臥底's word generator (`@boardless/wordgen` takes an `Llm`); the bot, which builds the clients from
`WORDGEN_LLM_*` in `apps/bot/src/words/llm.ts` and refuses a non-local base URL in `config.ts`; and the AI service
(`apps/ai`, N7), whose `AI_LLM_*` keys `llmConfig` reads
([04 §11.1](../../.tasks/analysis/20261103_restructure-and-ai-players/04_ai-players.md), Q81 as Q83 narrows it: `openai`
and `mock`). Every LLM is local in every environment (the root's rule).

## Rules

A rule's "Check:" is a file in `test/` and the test, or its `describe`, that holds it; "the bot's" is in
`apps/bot/test/`.

- **`isLocalHost` is what "local" means:** `localhost`, a loopback, private, link-local or CGNAT (Tailscale's
  `100.64/10`) IPv4 address, IPv6's loopback, unique-local and link-local ranges, a single-label name (`gpu-box`, a
  compose service), `host.docker.internal`, or a name under `.local`, `.lan`, `.internal` or `.home.arpa`; anything
  else, a hosted API, is not. A process's config refuses a base URL whose host isn't. Check: `local.test.ts`,
  isLocalHost; the bot's `config.test.ts`, refuses an address that isn't local.
- **A failed primary sends the request to the fallback,** whatever the failure but a cancel (a timeout, a 5xx, a
  404), and is skipped for the cooldown (the caller's `cooldownMs`: the bot's `WORDGEN_LLM_FALLBACK_COOLDOWN_MS`),
  then checked in the background (one check at a time) while the fallback serves; traffic switches back once it
  answers. When the fallback fails too, the error names both. Without a fallback, `FailoverLlm` passes through to the
  primary. Check: `failover.test.ts`, FailoverLlm. Why: a dead server doesn't stall each call.
- **A cancelled call is not a failure** (01 L17): `isAborted` trusts the caller's signal first, so a cancel (a theme's
  wait running out, the bot stopping) never marks the primary down nor re-sends to the fallback; the caller gets its
  abort back. Check:
  `failover.test.ts`, a cancelled call does NOT fail over.
- **`FailoverLlm` is handed its clock and its log:** it takes `now` and `log`, and `label` names the caller in its
  lines (`[words] primary LLM … failed`); its lines say models and errors, never a prompt, a word or an answer.
  Nothing here opens a connection on import: the clients are built where a process starts, and a test hands in a mock
  `LlmClient`. Check: `failover.test.ts`, re-sends a failed request to the fallback … and says so once (the whole
  line).
- **Qwen3 on vLLM needs `chat_template_kwargs: {enable_thinking: false}`** (01 L18): `OpenAiServer.disableThinking`
  sends it. Check: the bot's `config.test.ts`, thinking off for both by default. Why: with thinking on and no answer
  schema, Qwen3 has answered with empty content, or with its thinking inline (N7's trial, below).
- **`think` is per call, never sticky, never in the body** (Q83): `LlmRequest.think` sets the template's
  `enable_thinking` for that call only, over the endpoint's own switch and keeping its other kwargs; unset, the
  endpoint's switch holds. Ask for it **with an answer schema** (`response_format`) only. Check: `think.test.ts`. Why:
  N7's trial on the owner's servers (2026-12-05, [09 §2 N7](../../.tasks/analysis/20261103_restructure-and-ai-players/09_implementation-plan.md)):
  with a schema both answered whole JSON, thinking on or off; without one, .152 wrote 2,861 characters of thinking into
  the content.
- **`usage` is what the server says, nothing guessed:** `usageOf` reads input and output, and cached and thinking tokens
  only when reported (the owner's vLLM reports no cache, and thinking on .149 only); undefined when it reports nothing.
  Check: `usage.test.ts`.
- **A config names one provider, and the boot refuses what can't run** (`llmConfig`, 04 §11.1): `openai` at a local
  address only, **in every environment**, the fallback too; `mock` in dev only, refused in staging and prod; unset is no
  LLM. Each refusal is one line naming the key, never repeating a key's value but a URL. Check: `provider.test.ts`,
  refuses a server that is not local, in every environment; takes the mock in dev and refuses it in staging and prod.
  Why: fail loud, like `DEV_FAKE_PLAYERS=true` in prod; the prod PC's config is the owner's local LLMs (R51).
- **The mock repeats itself:** the same seed and requests give the same answers, fitted to the schema (its required
  fields only, one item to an array, `mock` fitted to a string's lengths, an `enum`'s or `anyOf`'s pick from the seed).
  Check: `mock.test.ts`. Why: the arena's smoke runs in CI and must not flake.

## Gotchas

- **A wrong model name may work on one server and fail on another:** SGLang answered with whatever was loaded, vLLM
  refuses a name it doesn't serve (404). `modelNameWarnings` names the mismatch at boot, and the boot goes on
  (it never throws); a 404 then fails over like any error (`failover.test.ts`, modelNameWarnings).

## Tests

`pnpm --filter @boardless/llm test`: mocks only, no server.

- `test/failover.test.ts`: `FailoverLlm` (the reference's, ported) and `isAborted`; `modelNameWarnings`, the boot's
  model check.
- `test/local.test.ts`: `isLocalHost`.
- `test/provider.test.ts`: `llmConfig`'s keys and refusals per environment, `buildLlm`, `llmLine`.
- `test/think.test.ts`, `test/usage.test.ts`, `test/mock.test.ts`: `think` per call, `usageOf`, the mock.

The bot's side: `apps/bot/test/config.test.ts` (the word generator's config: local LLMs only) and `word-llm.test.ts`.

## Read more

The design: 0.2.0's [05 §6](../../.tasks/analysis/20261103_restructure-and-ai-players/05_refactor-findings.md);
N7's providers: [04 §11.1](../../.tasks/analysis/20261103_restructure-and-ai-players/04_ai-players.md); the
reference's lessons (L17, L18):
[01](../../.tasks/analysis/20261002_party-game-telegram-bot/01_reference-project-analysis.md).
