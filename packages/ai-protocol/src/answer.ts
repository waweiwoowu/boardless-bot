import {MOVES_MAX, NOTE_MAX, SAY_MAX, TEXT_MAX, type ActRequest} from './contract.js';

/** What a player may add to a pick, which no request can tell: its game does (誰是臥底's description is typed). */
export interface AnswerOptions {
  /** Typed moves: 誰是臥底's description online, the 白板's guess. */
  text?: boolean;
  /** The reason, first, so that a model reasons before it picks. Dev only (Q73). */
  note?: boolean;
}

type Json = Record<string, unknown>;

const object = (properties: Json, required: string[]): Json => ({
  type: 'object',
  properties,
  required,
  additionalProperties: false,
});

/**
 * The answer asked of an LLM, as JSON Schema: an {@link ActRequest}'s answer whose moves can only name options the
 * request offers, for a server's structured outputs (12 §5) — a model held to it can't pick what isn't there. Whatever
 * it accepts is an ActResponse but for `protocol`. A server may ignore a schema, and the bot looks every option up in
 * the seat's current prompts anyway: the schema saves retries, it decides nothing.
 */
export function answerSchema(
  request: Pick<ActRequest, 'prompts' | 'talk'>,
  opts: AnswerOptions = {},
): Json {
  const moves: Json[] = request.prompts.map((p) =>
    object({prompt: {const: p.key}, option: {enum: p.options.map((o) => o.arg)}}, [
      'prompt',
      'option',
    ]),
  );
  if (opts.text) {
    moves.push(object({text: {type: 'string', minLength: 1, maxLength: TEXT_MAX}}, ['text']));
  }
  const properties: Json = {
    ...(opts.note ? {note: {type: 'string', maxLength: NOTE_MAX}} : {}),
    ...(request.talk ? {say: {type: 'string', minLength: 1, maxLength: SAY_MAX}} : {}),
    ...(moves.length > 0
      ? {
          moves: {
            type: 'array',
            items: moves.length === 1 ? moves[0] : {anyOf: moves},
            maxItems: MOVES_MAX,
          },
        }
      : {}),
  };
  // A reason asked for is required: left optional, the local model skips it.
  return object(properties, [
    ...(opts.note ? ['note'] : []),
    ...(moves.length > 0 ? ['moves'] : []),
  ]);
}
