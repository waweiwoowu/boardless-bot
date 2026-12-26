import {readFileSync, writeFileSync} from 'node:fs';
import type {DevStance} from '@boardless/engine';
import {errorText, type Log} from '../log.js';

/**
 * One user's dev preferences: the role each game deals them, the 矛盾 their games start with, and whether ⋯ on
 * their card shows the fake players' roles.
 */
interface Prefs {
  /** Game id → the role pinned for it (🎭). */
  pins: Record<string, string>;
  /** The 矛盾 the next games start with (🛡️ shield, 🔱 spear; Werewolf), or null for neither. */
  stance: DevStance | null;
  /** Whether ⋯ on their card lists the fake players' roles (🔮 透視). */
  sight: boolean;
}

export interface DevPrefsOptions {
  /** Where they are kept across restarts (`DATA_DIR/dev-prefs.json`); memory only without one (the tests). */
  file?: string;
  log: Log;
}

const isStance = (value: unknown): value is DevStance => value === 'shield' || value === 'spear';

/**
 * The owner's dev preferences (16, dev only — built with the dev tools, never in prod): the role each game deals them
 * (🎭), the 矛盾 a game starts with (🛡️ / 🔱) and 🔮 透視. They hold until changed, across tables and rematches, and
 * across restarts when the process gives a file — staging's bot starts again for every change tried. Nothing here
 * touches a game: the table service reads them when a game is dealt, the runner when it draws the owner's card.
 */
export class DevPrefs {
  private readonly byUser = new Map<number, Prefs>();

  constructor(private readonly o: DevPrefsOptions) {
    this.load();
  }

  /** The role pinned for a game, if any. */
  pin(user: number, game: string): string | undefined {
    return this.byUser.get(user)?.pins[game];
  }

  /** Pin a role for a game, or deal it at random again (null). */
  setPin(user: number, game: string, role: string | null): void {
    const prefs = this.of(user);
    if (role === null) delete prefs.pins[game];
    else prefs.pins[game] = role;
    this.save();
  }

  /** The 矛盾 the user's games start with, or null. */
  stance(user: number): DevStance | null {
    return this.byUser.get(user)?.stance ?? null;
  }

  setStance(user: number, stance: DevStance | null): void {
    this.of(user).stance = stance;
    this.save();
  }

  /** Whether ⋯ on the user's card lists the fake players' roles (🔮). */
  sight(user: number): boolean {
    return this.byUser.get(user)?.sight ?? false;
  }

  setSight(user: number, on: boolean): void {
    this.of(user).sight = on;
    this.save();
  }

  private of(user: number): Prefs {
    let prefs = this.byUser.get(user);
    if (!prefs) {
      prefs = {pins: {}, stance: null, sight: false};
      this.byUser.set(user, prefs);
    }
    return prefs;
  }

  /**
   * Read the file, keeping what it says that makes sense: a missing file is a fresh start, a broken one is logged. A
   * file from 16's first build says `shield: true` for the shield.
   */
  private load(): void {
    if (!this.o.file) return;
    let raw: string;
    try {
      raw = readFileSync(this.o.file, 'utf8');
    } catch {
      return;
    }
    try {
      const data = JSON.parse(raw) as unknown;
      if (typeof data !== 'object' || data === null) throw new Error('not an object');
      for (const [id, value] of Object.entries(data)) {
        const user = Number(id);
        if (!Number.isSafeInteger(user) || typeof value !== 'object' || value === null) continue;
        const {pins, stance, sight, shield} = value as Partial<Prefs> & {shield?: unknown};
        const kept: Prefs = {
          pins: {},
          stance: isStance(stance) ? stance : shield === true ? 'shield' : null,
          sight: sight === true,
        };
        for (const [game, role] of Object.entries(pins ?? {})) {
          if (typeof role === 'string') kept.pins[game] = role;
        }
        this.byUser.set(user, kept);
      }
    } catch (err) {
      this.o.log(`[dev] ${this.o.file} ignored: ${errorText(err)}`);
    }
  }

  private save(): void {
    if (!this.o.file) return;
    try {
      writeFileSync(
        this.o.file,
        `${JSON.stringify(Object.fromEntries(this.byUser), null, 2)}\n`,
        'utf8',
      );
    } catch (err) {
      this.o.log(`[dev] ${this.o.file} not saved: ${errorText(err)}`);
    }
  }
}
