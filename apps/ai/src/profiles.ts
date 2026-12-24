import {Profile} from '@boardless/ai-protocol';
import type {AppEnv} from '@boardless/llm';
import type {CatalogEntry} from './core/player.js';
import {AVALON_BASELINE} from './games/avalon/baseline.js';
import {avalonSteady} from './games/avalon/llm.js';
import {SPY_BASELINE} from './games/spy/baseline.js';
import {spySteady} from './games/spy/llm.js';
import {WEREWOLF_BASELINE} from './games/werewolf/baseline.js';
import {werewolfSteady} from './games/werewolf/llm.js';

/**
 * The catalog (0.2.0's 03 §5): which AI players exist, for which game, in which environments. A profile is offered
 * where its `environments` list this service's `APP_ENV`, and one that needs an LLM only when the config names one;
 * the bot offers what it lists, in its own environment (Q70).
 */
export const PROFILES: CatalogEntry[] = [
  SPY_BASELINE,
  spySteady(),
  AVALON_BASELINE,
  avalonSteady(),
  WEREWOLF_BASELINE,
  werewolfSteady(),
];

/** The bot carries a profile's own name in a button (`p_<name>`): at most this long. */
const NAME_MAX = 30;

export class Catalog {
  private readonly byId: Map<string, CatalogEntry>;

  /**
   * The entries offered here. Throws, at boot, on a profile the contract refuses, an id that isn't `<game>.<name>`
   * of its own game, a name the bot couldn't carry, or an id twice.
   */
  constructor(entries: readonly CatalogEntry[], appEnv: AppEnv, hasLlm: boolean) {
    this.byId = new Map();
    const seen = new Set<string>();
    for (const entry of entries) {
      const profile = Profile.parse(entry.profile);
      const [game, name = ''] = profile.id.split('.');
      if (game !== profile.game) {
        throw new Error(
          `profile ${profile.id}: its id must start with its game (${profile.game}.)`,
        );
      }
      if (name.length > NAME_MAX) {
        throw new Error(`profile ${profile.id}: its name is longer than ${NAME_MAX} characters`);
      }
      if (seen.has(profile.id)) throw new Error(`profile ${profile.id} is listed twice`);
      seen.add(profile.id);
      if (!profile.environments.includes(appEnv)) continue;
      if (entry.needsLlm && !hasLlm) continue;
      this.byId.set(profile.id, {...entry, profile});
    }
  }

  /** The profiles offered here (`GET /v1/profiles`). */
  get profiles(): Profile[] {
    return [...this.byId.values()].map((e) => e.profile);
  }

  /** A profile offered here, by its id (`werewolf.baseline`). */
  get(id: string): CatalogEntry | undefined {
    return this.byId.get(id);
  }
}
