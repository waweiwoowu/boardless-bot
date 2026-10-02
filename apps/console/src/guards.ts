import type {BotConfig} from 'bot/lib';

/**
 * Dev-only guard (ported from the reference's console): the simulator seats fake and simulated players and turns
 * the dev tools on, so it refuses to start outside `APP_ENV=dev`. It never touches a real database either: its
 * store is in memory. Throws (the caller prints it and exits), so it is testable without spawning a process.
 */
export function assertDevStack(config: Pick<BotConfig, 'appEnv'>): void {
  if (config.appEnv !== 'dev') {
    throw new Error(
      `refusing to start: APP_ENV=${config.appEnv} (the console is a dev tool; it never runs as staging or prod)`,
    );
  }
}
