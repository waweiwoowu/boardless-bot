import OpenAI from 'openai';
import type {LlmClient, LlmEndpoint} from './failover.js';

type CompletionParams = OpenAI.Chat.Completions.ChatCompletionCreateParamsNonStreaming;

/**
 * The OpenAI SDK pointed at an OpenAI-compatible server (vLLM, SGLang: the owner's local ones, Q50), as
 * {@link LlmClient}: the clients `FailoverLlm` sends to and the boot's model check asks. A caller builds them only where
 * its process starts (the bot's `index.ts`), so no test ever reaches a server.
 */

/** One server, as a caller's config names it. */
export interface OpenAiServer {
  /** The OpenAI-compatible base URL (`http://192.168.1.10:8000/v1`). */
  baseUrl: string;
  /** The served model's id (`local-chat`). */
  model: string;
  /** Local servers ignore it, but the client needs one ("not-needed"). Never logged. */
  apiKey: string;
  /** Qwen3 answers nothing unless thinking is disabled (`chat_template_kwargs`, 01 L18). */
  disableThinking: boolean;
}

/** The SDK as the minimal client: the request is ours, a subset of the SDK's, plus the server's extra body fields. */
function clientOf(openai: OpenAI): LlmClient {
  return {
    chat: {
      completions: {
        create: (params, options) =>
          openai.chat.completions.create(params as unknown as CompletionParams, options),
      },
    },
    models: {list: () => openai.models.list()},
  };
}

/** A server as one of `FailoverLlm`'s endpoints: one request's timeout, no retries of the SDK's own. */
export function openAiEndpoint(server: OpenAiServer, timeoutMs: number): LlmEndpoint {
  return {
    // No retries of its own: a failed primary goes to the fallback at once, and the caller tries again later.
    client: clientOf(
      new OpenAI({
        baseURL: server.baseUrl,
        apiKey: server.apiKey,
        timeout: timeoutMs,
        maxRetries: 0,
      }),
    ),
    model: server.model,
    // Qwen3 answers nothing unless thinking is disabled (01 L18).
    ...(server.disableThinking
      ? {extraBody: {chat_template_kwargs: {enable_thinking: false}}}
      : {}),
  };
}

/** A short-lived client that only lists the models (5 s, no retries), for the boot's model check. */
export function openAiModels(server: OpenAiServer): Pick<LlmClient, 'models'> {
  const openai = new OpenAI({
    baseURL: server.baseUrl,
    apiKey: server.apiKey,
    timeout: 5000,
    maxRetries: 0,
  });
  return {models: {list: () => openai.models.list()}};
}
