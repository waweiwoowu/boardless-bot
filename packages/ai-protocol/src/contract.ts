import {z} from 'zod';

/**
 * The contract between the bot and the AI service, version 1 (0.2.0's 04 §5, N6a): what the bot sends and what the
 * service answers, as zod schemas, whose types both sides import and whose checks both sides run on what they receive.
 * `schema/v1.json` is the same contract as JSON Schema, for a player written in another language (Q67).
 *
 * **Versioning:** a field added is a minor change — a reader drops what it doesn't know ({@link Move} aside: a new kind
 * of move is a new version) — and anything else is `/v2/`, served beside `/v1/` until the bot moves.
 */
export const PROTOCOL = 1;

/** The AI service's endpoints. */
export const PATHS = {
  /** GET: the AI profiles it offers ({@link Profiles}). */
  profiles: '/v1/profiles',
  /** POST: one decision, or news, for one seat ({@link ActRequest} → {@link ActResponse}). */
  act: '/v1/act',
  /** POST: a game is over ({@link GameEnd}), by the bot's id of the game. */
  end: (game: string): string => `/v1/games/${encodeURIComponent(game)}/end`,
  /** GET: alive, its version, the LLMs it reaches ({@link Health}). */
  health: '/health',
} as const;

/** Table talk is cut here, as a person's is (04 §8). */
export const SAY_MAX = 500;
/** A typed move: 誰是臥底's description takes 100 characters, and says so in its refusal. */
export const TEXT_MAX = 500;
/** Why a seat moved as it did (dev only). */
export const NOTE_MAX = 2000;
/** The moves of one answer: an Avalon team of five and its ✅ are six. */
export const MOVES_MAX = 16;

const Seat = z.int().min(1);
const Millis = z.int().min(0).describe('epoch milliseconds');
const Protocol = z.literal(PROTOCOL);

/** A game as every request names it. */
export const GameInfo = z.object({
  id: z.string().min(1).describe('the bot’s id of the game: the memory’s key, with the seat'),
  type: z.string().min(1).describe('avalon, werewolf, spy'),
  rulesVersion: z.int().min(1),
  mode: z.enum(['in_person', 'online']).describe('AI players sit at online tables only (Q68)'),
  lang: z.enum(['zh', 'en']).describe('the language of every text in the request'),
});
export type GameInfo = z.infer<typeof GameInfo>;

/** A seat of the table, as everyone there sees it. */
export const ActSeat = z.object({
  seat: Seat,
  name: z.string(),
  kind: z.enum(['human', 'ai', 'fake']).describe('fake: dev’s random player'),
  status: z.enum(['active', 'left', 'unreachable']),
});
export type ActSeat = z.infer<typeof ActSeat>;

export const ActOption = z.object({
  arg: z.string().describe('what a move names'),
  label: z.string().describe('the button’s words'),
  aside: z
    .boolean()
    .optional()
    .describe('nobody waits for it (Werewolf’s ⚡): the seat may use it, and is done without it'),
});
export type ActOption = z.infer<typeof ActOption>;

/** What the seat may do now: one of its live prompts, with its buttons. */
export const ActPrompt = z.object({
  key: z.string().min(1).describe('vote, night, team…: one prompt of a kind at a time'),
  text: z.string(),
  options: z.array(ActOption).min(1),
  deadline: Millis.optional().describe('when it closes, if it is timed'),
});
export type ActPrompt = z.infer<typeof ActPrompt>;

/** What happened since the seat's last request, in order: what a person in that seat was told. */
export const News = z.discriminatedUnion('kind', [
  z.object({kind: z.literal('announce'), text: z.string()}),
  z.object({
    kind: z.literal('talk'),
    from: Seat,
    channel: z.string().describe('table, wolves, evil, dead…'),
    text: z.string(),
  }),
  z.object({
    kind: z.literal('refused'),
    text: z.string().describe('the bot refused the seat’s last move: the game’s words'),
  }),
]);
export type News = z.infer<typeof News>;

/** Where the seat's `say` would go now: the game's channel, with its label. */
export const Talk = z.object({channel: z.string(), label: z.string()});
export type Talk = z.infer<typeof Talk>;

/** The screens, in words: what a person in that seat reads. */
export const Rendered = z.object({
  board: z.string(),
  sections: z.array(z.string()).describe('the status messages under the board, top to bottom'),
  roleCard: z.string().optional(),
  peek: z.string().optional().describe('👁: the seat’s own secret'),
  record: z.string().optional().describe('📜: the game so far, as this seat may read it'),
});
export type Rendered = z.infer<typeof Rendered>;

/**
 * One decision asked of one seat — or only news for it, when none of its prompts waits on it (`waits`, Q85). Complete
 * in itself (Q84): the service needs nothing from an earlier request to answer it. Everything in it is what a person in
 * that seat would see (04 §6).
 */
export const ActRequest = z.object({
  protocol: Protocol,
  id: z.string().min(1).describe('game:seat:step:attempt — for idempotency and the log lines'),
  profile: z.string().min(1).describe('the AI profile that plays the seat: werewolf.steady'),
  game: GameInfo,
  seat: Seat,
  step: z.int().min(0).describe('the table’s step: a move for an older one is dropped'),
  now: Millis,
  respondBy: Millis.describe('when the bot stops waiting'),
  seats: z.array(ActSeat),
  settings: z.record(z.string(), z.unknown()).describe('the table’s settings: public'),
  view: z.record(z.string(), z.unknown()).describe('the game’s view for this seat'),
  prompts: z.array(ActPrompt).describe('[]: nothing to decide, news only'),
  talk: Talk.nullable().describe('null: nobody would hear the seat now'),
  rendered: Rendered,
  news: z.array(News),
  rules: z.string().describe('the game’s /rules, on every request'),
});
export type ActRequest = z.infer<typeof ActRequest>;

/**
 * One move, of exactly one kind. An option names its prompt, as a button carries its prompt's namespace: two open
 * prompts may have an option of the same name.
 */
export const Move = z.union([
  z
    .strictObject({prompt: z.string().min(1), option: z.string()})
    .describe('a press: one of the request’s options (a pick, then ✅: two moves, one answer)'),
  z
    .strictObject({text: z.string().min(1).max(TEXT_MAX)})
    .describe('typed input: 誰是臥底’s description online, the 白板’s guess'),
  z
    .strictObject({
      command: z.string().regex(/^[a-z]+$/),
      args: z.string().max(TEXT_MAX).optional(),
    })
    .describe('a game command: boom, duel 5'),
]);
export type Move = z.infer<typeof Move>;

/**
 * The seat's answer. `moves` are applied in order, the first refusal stopping the rest; empty, "nothing yet" (a wolf
 * waiting for its pack): the bot asks again when something changes for the seat. To a request without prompts only
 * `say` counts.
 */
export const ActResponse = z.object({
  protocol: Protocol,
  moves: z.array(Move).max(MOVES_MAX).default([]),
  say: z
    .string()
    .min(1)
    .max(SAY_MAX)
    .optional()
    .describe('table talk, before the moves, on the seat’s own channel'),
  note: z
    .string()
    .max(NOTE_MAX)
    .optional()
    .describe('why: for dev only, never logged or stored (Q73)'),
});
export type ActResponse = z.infer<typeof ActResponse>;

/** One kind of AI player, for one game. */
export const Profile = z.object({
  id: z
    .string()
    .regex(/^[a-z]+\.[a-z0-9-]+$/)
    .describe('the game and the profile’s own name: werewolf.steady'),
  game: z.string().min(1),
  version: z.int().min(1).describe('stored with each seat it plays: werewolf.steady@3'),
  names: z.array(z.string().min(1).max(16)).min(1).describe('what its seats are called, in order'),
  about: z.object({zh: z.string(), en: z.string()}).describe('one line for the lobby'),
  method: z.string().min(1).describe('how it plays: baseline, llm…'),
  environments: z.array(z.enum(['dev', 'staging', 'prod'])).describe('where it is offered'),
});
export type Profile = z.infer<typeof Profile>;

export const Profiles = z.object({protocol: Protocol, profiles: z.array(Profile)});
export type Profiles = z.infer<typeof Profiles>;

/**
 * A game is over: the service forgets its memory. The outcome and the record are public then (S2); a game ended early
 * has no outcome.
 */
export const GameEnd = z.object({
  protocol: Protocol,
  game: GameInfo,
  outcome: z
    .object({
      winners: z.array(Seat),
      reason: z.string(),
      results: z.array(
        z.object({
          seat: Seat,
          won: z.boolean(),
          role: z.string().optional(),
          team: z.string().optional(),
          survived: z.boolean().optional(),
          left: z.boolean().optional(),
        }),
      ),
    })
    .nullable(),
  record: z.string().optional().describe('📜, with every role'),
});
export type GameEnd = z.infer<typeof GameEnd>;

/** GET /health. Names and states only: never a prompt, a view or a role. */
export const Health = z.object({
  protocol: Protocol,
  status: z.enum(['ok', 'degraded']),
  version: z.string(),
  revision: z.string().optional(),
  node: z
    .string()
    .optional()
    .describe('the Node it runs on: CI’s boot check compares it with .nvmrc'),
  appEnv: z.enum(['dev', 'staging', 'prod']).optional(),
  games: z.int().min(0).describe('the games it remembers'),
  provider: z
    .string()
    .optional()
    .describe('the LLM provider its config names (openai, mock); absent: none'),
  llms: z.array(z.object({model: z.string(), ok: z.boolean()})).describe('[]: none configured'),
});
export type Health = z.infer<typeof Health>;

/** What a refused call answers: a code, never what was sent. */
export const ErrorResponse = z.object({
  error: z.enum(['invalid', 'unknown_profile', 'busy', 'failed']),
});
export type ErrorResponse = z.infer<typeof ErrorResponse>;

/** The contract's messages by name, as the JSON Schema export lists them. */
export const MESSAGES = {
  ActRequest,
  ActResponse,
  Profiles,
  GameEnd,
  Health,
  ErrorResponse,
} as const;
