import type {ActRequest, Move, Profile} from '@boardless/ai-protocol';
import type {Rng} from '@boardless/engine';
import type {AppEnv, Llm, Usage} from '@boardless/llm';
import type {SeatMemory} from './memory.js';

/**
 * An AI player (0.2.0's 03 §5): what plays one seat under one AI profile. It reads a request — what a person in that
 * seat would see, complete in itself (Q84) — and decides; the service checks the answer against the contract, strips
 * `note` outside dev and sends it. The bot decides what the moves do.
 */
export interface AiPlayer {
  act(request: ActRequest, ctx: PlayerContext): Decision | Promise<Decision>;
}

/** What a player is handed besides the request. */
export interface PlayerContext {
  /** This seat's memory in this game: never another seat's (04 §8). */
  readonly memory: SeatMemory;
  /** Seeded from the request's id and the profile, so a run repeats (the arena, the tests). */
  readonly rng: Rng;
  /** The LLM the config names, if any; a profile that needs one is offered only with it. */
  readonly llm?: Llm;
  /** Cancelled when the bot stops waiting (`respondBy`), or the service stops. */
  readonly signal: AbortSignal;
  /** Where it runs: `note` reaches the bot in dev only (Q73). */
  readonly appEnv: AppEnv;
}

/** A player's answer: the contract's, without `protocol`, and what it cost. */
export interface Decision {
  moves?: Move[];
  say?: string;
  note?: string;
  /** The LLM's tokens, for the game's line in the log and the arena. */
  usage?: Usage;
  /**
   * The LLM failed, or was late, and the player played on without it: the failure's name (never what it says), counted
   * apart from the answers that failed, so a server that is down doesn't look like a quiet player.
   */
  missed?: string;
}

/** One AI profile and the player behind it. */
export interface CatalogEntry {
  profile: Profile;
  player: AiPlayer;
  /** Offered only when the config names an LLM. */
  needsLlm?: boolean;
}
