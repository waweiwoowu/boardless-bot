import {readFileSync, writeFileSync} from 'node:fs';
import {errorText, type Log} from '../log.js';

/** One user's dev preferences: the role each game deals them, and whether their games start shielded. */
interface Prefs {
  /** Game id → the role pinned for it (🎭). */
  pins: Record<string, string>;
  /** Whether the next games start with their shield on (🛡️, Werewolf). */
  shield: boolean;
}

export interface DevPrefsOptions {
  /** Where they are kept across restarts (`DATA_DIR/dev-prefs.json`); memory only without one (the console, tests). */
  file?: string;
  log: Log;
}

/**
 * The owner's dev preferences (16, dev only — built with the dev tools, never in prod): the role each game deals them
 * (🎭) and whether a game starts with their shield on (🛡️). They hold until changed, across tables and rematches, and
 * across restarts when the process gives a file — `tsx watch` restarts the dev bot on every save. Nothing here touches
 * a game: the table service reads them when a game is dealt.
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

  /** Whether the user's games start shielded. */
  shield(user: number): boolean {
    return this.byUser.get(user)?.shield ?? false;
  }

  setShield(user: number, on: boolean): void {
    this.of(user).shield = on;
    this.save();
  }

  private of(user: number): Prefs {
    let prefs = this.byUser.get(user);
    if (!prefs) {
      prefs = {pins: {}, shield: false};
      this.byUser.set(user, prefs);
    }
    return prefs;
  }

  /** Read the file, keeping what it says that makes sense: a missing file is a fresh start, a broken one is logged. */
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
        const {pins, shield} = value as Partial<Prefs>;
        const kept: Prefs = {pins: {}, shield: shield === true};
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
