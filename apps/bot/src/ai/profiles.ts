import type {Profile} from '@boardless/ai-protocol';
import type {AppEnv} from '../config.js';
import type {Log} from '../log.js';
import {failureKind, type AiClient} from './client.js';

/** A list this old is asked for again when it is next read. */
const FRESH_MS = 5 * 60_000;
/** After a failure, the next read asks again once this long has passed. */
const RETRY_MS = 30_000;
/** A profile's own name (after the dot) rides in a button's data, `p_<name>` (32 characters at most). */
const NAME_MAX = 30;

export interface AiProfilesOptions {
  client: AiClient;
  /** Only the profiles that list this environment are offered (04 §10). */
  appEnv: AppEnv;
  log: Log;
  now: () => number;
  /** One call's time at most (`AI_TIMEOUT_MS`). */
  timeoutMs: number;
}

/**
 * The AI profiles the AI service offers (`GET /v1/profiles`, 04 §10), cached: asked at boot (index.ts), again in the
 * background whenever the list is read stale — never awaited in a handler. A failure keeps the last list (a seat added
 * then falls back until the service is back), and is logged once until a call succeeds.
 */
export class AiProfiles {
  private list: Profile[] = [];
  private triedAt: number | undefined;
  private pending: Promise<void> | undefined;
  /** The last call's failure, until one succeeds (`/health`, the 🤖 menu). */
  failure: string | undefined;

  constructor(private readonly o: AiProfilesOptions) {}

  /** The profiles offered for this game here, as last heard; a stale list is asked for again, in the background. */
  forGame(game: string): Profile[] {
    this.freshen();
    return this.list.filter((p) => p.game === game);
  }

  /** One profile by its game and its own name (a `p_<name>` press), if it is still offered here. */
  find(game: string, name: string): Profile | undefined {
    return this.forGame(game).find((p) => p.id === `${game}.${name}`);
  }

  /** How many profiles are offered here, as last heard (`/health`). */
  get count(): number {
    return this.list.length;
  }

  /** Ask again if the list is stale (5 minutes; 30 s after a failure) and no call is on its way. */
  freshen(): void {
    if (this.pending) return;
    const age = this.triedAt === undefined ? Infinity : this.o.now() - this.triedAt;
    if (age >= (this.failure === undefined ? FRESH_MS : RETRY_MS)) void this.refresh();
  }

  /** Ask the AI service for its profiles now: one call at a time. Never rejects. */
  refresh(): Promise<void> {
    if (this.pending) return this.pending;
    this.triedAt = this.o.now();
    this.pending = this.o.client
      .profiles(AbortSignal.timeout(this.o.timeoutMs))
      .then(
        (all) => this.take(all),
        (err: unknown) => {
          const failure = failureKind(err);
          if (this.failure === undefined) {
            this.o.log(`[ai] profiles: the AI service failed (${failure}); kept the last list`);
          }
          this.failure = failure;
        },
      )
      .finally(() => {
        this.pending = undefined;
      });
    return this.pending;
  }

  private take(all: Profile[]): void {
    const offered = all.filter(
      (p) => p.environments.includes(this.o.appEnv) && p.id.startsWith(`${p.game}.`),
    );
    const fits = offered.filter((p) => p.id.length - p.game.length - 1 <= NAME_MAX);
    const before = this.list.map((p) => `${p.id}@${p.version}`).join(' ');
    const after = fits.map((p) => `${p.id}@${p.version}`).join(' ');
    if (before !== after || this.failure !== undefined) {
      this.o.log(`[ai] profiles: ${fits.length} offered here (${after || 'none'})`);
      for (const p of offered) {
        if (!fits.includes(p)) this.o.log(`[ai] profile ${p.id} left out: its name is too long`);
      }
    }
    this.list = fits;
    this.failure = undefined;
  }
}
