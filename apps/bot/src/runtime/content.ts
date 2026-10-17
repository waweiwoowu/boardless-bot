import type {Mode, Rng} from '@boardless/engine';

/**
 * Content a deal needs from outside the engine (P6, 03 §3, the review before P6's 14 §7): a game names a kind
 * (`GameModule.content`: 誰是臥底's `wordPair`), and the runner asks the bot's source of that kind in `start()` —
 * synchronously, like the rest of the start (better-sqlite3), before the game's `setup`, which gets the value and
 * records it in the deal. A replay never asks again.
 */

/** What a source is asked when a game starts. */
export interface ContentRequest {
  /** The game's id (`spy`). */
  game: string;
  tableId: number;
  /** The seated people's Telegram ids — fake players have none. */
  users: readonly number[];
  /** The game's settings, as its deal gets them. */
  settings: unknown;
  players: number;
  mode: Mode;
  /** Drawn from the game's secret seed (`content`): a scripted run deals the same content. */
  rng: Rng;
  now: number;
}

/** What a source hands out. */
export interface Content {
  /** The game's `SetupInput.content`. */
  value: unknown;
  /** Inside the start's own transaction, with the new game's id: the source records what it dealt. */
  record?(gameId: number): void;
}

export type ContentSource = (request: ContentRequest) => Content;

/** The bot's content sources, by kind. */
export type ContentSources = Readonly<Record<string, ContentSource>>;

/** What a kind's preparation is asked before a start: the start's request, without the game's seed (not drawn yet). */
export type PrepareRequest = Omit<ContentRequest, 'rng'>;

/**
 * Content that needs time before a deal (6b: a custom theme's batch from the local LLMs, 07 §5.4 — "the start becomes
 * generate in the background, then start", 14 §7): a promise the table service waits on outside any handler, after
 * which the source draws as usual; or undefined when the deal can draw now. Never rejects: a failure resolves, and the
 * source deals what it has.
 */
export type ContentPrepare = (request: PrepareRequest) => Promise<unknown> | undefined;
