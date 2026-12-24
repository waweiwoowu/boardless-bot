/** Answers' wall times, ms: how many, their median, p95 and max. */
export interface Times {
  n: number;
  median: number;
  p95: number;
  max: number;
}

/** The value at `q` (0–1) of sorted numbers. */
function quantile(sorted: readonly number[], q: number): number {
  return sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))]!;
}

/** These times (one at least), summed up: the arena's report, and a game's line in the service's log. */
export function times(all: readonly number[]): Times {
  const sorted = [...all].sort((a, b) => a - b);
  return {
    n: sorted.length,
    median: quantile(sorted, 0.5),
    p95: quantile(sorted, 0.95),
    max: sorted.at(-1)!,
  };
}
