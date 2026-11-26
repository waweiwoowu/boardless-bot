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
```

Who uses it: 誰是臥底's word generator (`@boardless/wordgen` takes an `Llm`) and the bot, which builds the clients from
`WORDGEN_LLM_*` in `apps/bot/src/words/llm.ts` and refuses a non-local base URL in `config.ts`. **N7 adds the AI
service's providers here** ([04 §11.1](../../.tasks/analysis/20261103_restructure-and-ai-players/04_ai-players.md), Q81):
`openai` (today's client), `command` (a developer's script over stdin and stdout) and `mock`, and one function that
builds a provider from an env prefix and `APP_ENV`. Today every LLM is local in every profile (the root's rule); N7
keeps that for staging and prod, and lets a developer's own dev use another provider for their tables (Q79).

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
  sends it. Check: the bot's `config.test.ts`, thinking off for both by default. Why: with thinking on, Qwen3 on vLLM
  answers with empty content.

## Gotchas

- **A wrong model name may work on one server and fail on another:** SGLang answered with whatever was loaded, vLLM
  refuses a name it doesn't serve (404). `modelNameWarnings` names the mismatch at boot, and the boot goes on
  (it never throws); a 404 then fails over like any error (`failover.test.ts`, modelNameWarnings).

## Tests

`pnpm --filter @boardless/llm test`: mocks only, no server.

- `test/failover.test.ts`: `FailoverLlm` (the reference's, ported) and `isAborted`; `modelNameWarnings`, the boot's
  model check.
- `test/local.test.ts`: `isLocalHost`.

The bot's side: `apps/bot/test/config.test.ts` (the word generator's config: local LLMs only) and `word-llm.test.ts`.

## Read more

The design: 0.2.0's [05 §6](../../.tasks/analysis/20261103_restructure-and-ai-players/05_refactor-findings.md);
N7's providers: [04 §11.1](../../.tasks/analysis/20261103_restructure-and-ai-players/04_ai-players.md); the
reference's lessons (L17, L18):
[01](../../.tasks/analysis/20261002_party-game-telegram-bot/01_reference-project-analysis.md).
