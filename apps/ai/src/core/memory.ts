import type {News} from '@boardless/ai-protocol';

/**
 * What the service remembers of one seat in one game (0.2.0's 04 §8): kept per `(game, seat)` and handed only to that
 * seat's requests — never read for another seat, even one of the same team; in memory only, dropped at the game's end
 * or once the game has been quiet for a day; never written to disk.
 */
export interface SeatMemory {
  readonly game: string;
  readonly seat: number;
  /** What the seat was told, in order (a request carries news once): the last {@link NEWS_KEPT}. */
  readonly news: News[];
  /** Whatever a player keeps between its turns: its own, read by it alone. */
  readonly data: Record<string, unknown>;
}

/** The news kept per seat. */
export const NEWS_KEPT = 200;

/** A game is forgotten after this long without a request. */
export const MEMORY_TTL_MS = 24 * 60 * 60 * 1000;

interface GameMemory {
  seats: Map<number, SeatMemory>;
  lastUsed: number;
}

export class Memories {
  private readonly games = new Map<string, GameMemory>();

  constructor(
    private readonly now: () => number,
    private readonly ttlMs: number = MEMORY_TTL_MS,
  ) {}

  /** This seat's memory in this game: created on its first request, the same object after. */
  of(game: string, seat: number): SeatMemory {
    this.sweep();
    let g = this.games.get(game);
    if (!g) {
      g = {seats: new Map(), lastUsed: this.now()};
      this.games.set(game, g);
    }
    g.lastUsed = this.now();
    let memory = g.seats.get(seat);
    if (!memory) {
      memory = {game, seat, news: [], data: {}};
      g.seats.set(seat, memory);
    }
    return memory;
  }

  /** What a request told the seat, appended to its memory. */
  hear(memory: SeatMemory, news: readonly News[]): void {
    memory.news.push(...news);
    if (memory.news.length > NEWS_KEPT) memory.news.splice(0, memory.news.length - NEWS_KEPT);
  }

  /** Whether it remembers this game. */
  has(game: string): boolean {
    return this.games.has(game);
  }

  /** The game is over: every seat's memory goes. */
  forget(game: string): boolean {
    return this.games.delete(game);
  }

  /** Forget the games quiet for longer than the TTL; how many went. */
  sweep(): number {
    const cutoff = this.now() - this.ttlMs;
    let dropped = 0;
    for (const [id, g] of this.games) {
      if (g.lastUsed < cutoff) {
        this.games.delete(id);
        dropped += 1;
      }
    }
    return dropped;
  }

  /** The games it remembers (`/health`). */
  get size(): number {
    return this.games.size;
  }
}
