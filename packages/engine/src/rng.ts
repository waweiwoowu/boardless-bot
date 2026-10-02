/**
 * The games' randomness (03 §6): a small seeded PRNG, so the same seed and the same commands always replay the same
 * game, and a bug report can be reproduced in dev. Engines never call `Math.random()`; they get an {@link Rng}.
 *
 * The generator is xoshiro128** (Blackman & Vigna), seeded from any string through the cyrb128 hash. The runtime
 * seeds each game with 128 crypto-random bits (`games.seed`, never shown to anyone: S7) and derives one stream per
 * use — setup, each command, each fake player's move — so no stream's state ever needs saving.
 */
export interface Rng {
  /** A uniform whole number in [0, 2³²). */
  uint32(): number;
  /** A uniform whole number in [0, n), without modulo bias. */
  int(n: number): number;
  /** Heads or tails. */
  bool(): boolean;
  /** One item of a non-empty list. */
  pick<T>(items: readonly T[]): T;
  /** A shuffled copy (Fisher–Yates); the list itself is left alone. */
  shuffle<T>(items: readonly T[]): T[];
}

const TWO_32 = 0x1_0000_0000;

/** cyrb128: four 32-bit words from a string — the seed of the generator. */
function cyrb128(text: string): [number, number, number, number] {
  let h1 = 1779033703;
  let h2 = 3144134277;
  let h3 = 1013904242;
  let h4 = 2773480762;
  for (let i = 0; i < text.length; i++) {
    const k = text.charCodeAt(i);
    h1 = h2 ^ Math.imul(h1 ^ k, 597399067);
    h2 = h3 ^ Math.imul(h2 ^ k, 2869860233);
    h3 = h4 ^ Math.imul(h3 ^ k, 951274213);
    h4 = h1 ^ Math.imul(h4 ^ k, 2716044179);
  }
  h1 = Math.imul(h3 ^ (h1 >>> 18), 597399067);
  h2 = Math.imul(h4 ^ (h2 >>> 22), 2869860233);
  h3 = Math.imul(h1 ^ (h3 >>> 17), 951274213);
  h4 = Math.imul(h2 ^ (h4 >>> 19), 2716044179);
  h1 ^= h2 ^ h3 ^ h4;
  h2 ^= h1;
  h3 ^= h1;
  h4 ^= h1;
  return [h1 >>> 0, h2 >>> 0, h3 >>> 0, h4 >>> 0];
}

const rotl = (x: number, k: number): number => (x << k) | (x >>> (32 - k));

class Xoshiro128 implements Rng {
  private s0: number;
  private s1: number;
  private s2: number;
  private s3: number;

  constructor(seed: string) {
    [this.s0, this.s1, this.s2, this.s3] = cyrb128(seed);
    // The generator must never start from all zeros (it would stay there).
    if ((this.s0 | this.s1 | this.s2 | this.s3) === 0) this.s0 = 1;
  }

  uint32(): number {
    const result = Math.imul(rotl(Math.imul(this.s1, 5), 7), 9) >>> 0;
    const t = this.s1 << 9;
    this.s2 ^= this.s0;
    this.s3 ^= this.s1;
    this.s1 ^= this.s2;
    this.s0 ^= this.s3;
    this.s2 ^= t;
    this.s3 = rotl(this.s3, 11);
    return result;
  }

  int(n: number): number {
    if (!Number.isInteger(n) || n <= 0 || n > TWO_32) {
      throw new RangeError(`Rng.int: expected a whole number from 1 to 2^32, got ${n}`);
    }
    // Draws at or above the largest multiple of n would favour the low results: draw again.
    const limit = TWO_32 - (TWO_32 % n);
    for (;;) {
      const x = this.uint32();
      if (x < limit) return x % n;
    }
  }

  bool(): boolean {
    return (this.uint32() & 1) === 1;
  }

  pick<T>(items: readonly T[]): T {
    if (items.length === 0) throw new RangeError('Rng.pick: the list is empty');
    return items[this.int(items.length)]!;
  }

  shuffle<T>(items: readonly T[]): T[] {
    const out = [...items];
    for (let i = out.length - 1; i > 0; i--) {
      const j = this.int(i + 1);
      [out[i], out[j]] = [out[j]!, out[i]!];
    }
    return out;
  }
}

/** A generator seeded from `seed`: the same seed always gives the same sequence. */
export function createRng(seed: string): Rng {
  return new Xoshiro128(seed);
}

/**
 * An independent stream for one use of a game's seed: `deriveRng(seed, 'setup')`, `deriveRng(seed, 'cmd:12')`. Being
 * a pure function of (seed, label), no stream state is ever stored, and replaying the commands replays the draws.
 */
export function deriveRng(seed: string, label: string): Rng {
  return new Xoshiro128(`${seed}/${label}`);
}
