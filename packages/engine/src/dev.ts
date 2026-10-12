import type {DevDeal} from './contract.js';

/**
 * The owner's pinned roles (🎭, dev only — 16), applied to a shuffled deal: each pinned seat gets its role by swapping
 * with the first other seat that drew it, so only two seats change and every other seat keeps its random draw. A seat
 * already holding its role, a role the deal doesn't hand out (or has no copy left for: a seat pinned before took it),
 * or a seat outside the deal is left alone. Pure, and it draws nothing: the deal is the same shuffle either way.
 */
export function pinRoles<R extends string>(roles: readonly R[], pins: DevDeal['pins'] = []): R[] {
  const out = [...roles];
  const fixed = new Set<number>();
  for (const {seat, role} of pins) {
    const i = seat - 1;
    if (!Number.isInteger(seat) || i < 0 || i >= out.length || fixed.has(i)) continue;
    if (out[i] !== role) {
      const j = out.findIndex((r, k) => r === role && !fixed.has(k));
      if (j < 0) continue;
      [out[i], out[j]] = [out[j]!, out[i]!];
    }
    fixed.add(i);
  }
  return out;
}
