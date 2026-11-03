import {deriveRng} from '@boardless/engine';

/** What {@link pickPicture} needs to know: the game, the deal, the seat and its role's pictures. */
export interface PictureDraw {
  /** The game's secret seed: the draw is a pure function of it, so nothing is stored and a restart shows the same. */
  seed: string;
  /** The game's id (`avalon`). */
  game: string;
  seat: number;
  /** The asset each seat was dealt (`roles/merlin`), by seat: the roles at the deal, never the current ones. */
  dealt: ReadonlyMap<number, string>;
  /** The seat's asset now — its role may have changed since the deal (a future 野孩子). */
  now: string;
  /** The pictures for `now`, in the catalog's fixed order. */
  pool: readonly string[];
}

/**
 * Which of its role's pictures a seat is shown (20261012_role-images 05): undefined when the pool is empty (the
 * placeholder then). Each role's pool is shuffled from the game's seed (`art:<game>/<asset>`), and the seats dealt that
 * role, in seat order, take the shuffled pictures in turn — **players who share a role get different pictures while the
 * pool lasts** (Q43), then they come round again. The same seed always gives the same picture: a second 🖼, a restart.
 *
 * The draw reads the roles **dealt**: a seat whose role changed later draws on its own (`art:<seat>:<asset>`), so
 * nobody else's picture moves — a servant whose picture changed would learn that the servants had changed (05 §5).
 */
export function pickPicture({seed, game, seat, dealt, now, pool}: PictureDraw): string | undefined {
  if (pool.length === 0) return undefined;
  if (dealt.get(seat) !== now) return deriveRng(seed, `art:${seat}:${now}`).pick(pool);
  const sharing = [...dealt]
    .filter(([, asset]) => asset === now)
    .map(([s]) => s)
    .sort((a, b) => a - b);
  const shuffled = deriveRng(seed, `art:${game}/${now}`).shuffle(pool);
  return shuffled[sharing.indexOf(seat) % shuffled.length];
}
