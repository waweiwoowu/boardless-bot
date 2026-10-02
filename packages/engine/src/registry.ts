import type {GameDef} from './contract.js';

/** How a typed game name is compared: NFKC, trimmed, lower-case (`/new ＡＶＡＬＯＮ` finds Avalon). */
function normalizeName(name: string): string {
  return name.normalize('NFKC').trim().toLowerCase();
}

/**
 * The games this process offers (03 §15): `/new`, `/rules` and the runtime look games up here, by id or by any
 * alias (`阿瓦隆`, `avalon`, `狼人杀`…).
 */
export class GameRegistry {
  private readonly byName = new Map<string, GameDef>();

  constructor(private readonly games: readonly GameDef[]) {
    for (const game of games) {
      for (const name of [game.module.id, ...game.module.aliases]) {
        const key = normalizeName(name);
        const taken = this.byName.get(key);
        if (taken && taken !== game) {
          throw new Error(
            `game name "${name}" is used by both ${taken.module.id} and ${game.module.id}`,
          );
        }
        this.byName.set(key, game);
      }
    }
  }

  /** Every game, in the order they were registered (the order `/new` lists them). */
  list(): readonly GameDef[] {
    return this.games;
  }

  /** A game by its id (`games.game_type`, `tables.game_type`). */
  get(id: string): GameDef | undefined {
    return this.games.find((g) => g.module.id === id);
  }

  /** A game by whatever a player typed: its id or one of its aliases. */
  resolve(name: string): GameDef | undefined {
    return this.byName.get(normalizeName(name));
  }
}

/**
 * The registry for one process. A dev-only game (the toy game) is refused in prod — a second guard behind the
 * caller, which leaves it out of prod's list in the first place.
 */
export function createRegistry(games: readonly GameDef[], opts: {prod: boolean}): GameRegistry {
  if (opts.prod) {
    const devOnly = games.filter((g) => g.module.devOnly).map((g) => g.module.id);
    if (devOnly.length > 0) {
      throw new Error(`dev-only games can't be registered in prod: ${devOnly.join(', ')}`);
    }
  }
  return new GameRegistry(games);
}
