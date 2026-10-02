import {mkdirSync} from 'node:fs';
import {join} from 'node:path';
import type {BotConfig} from './config.js';
import {Metrics} from './metrics.js';
import {DB_FILE, openStore, type Store} from './store/database.js';

/**
 * Everything the bot runs on that is not Telegram (01 §4.1): built once from the config and shared by `index.ts`
 * (which wires grammY on top) and, from P1, the console simulator (through `bot/lib`). P1 adds the table service,
 * the game registry and the runtime; the Telegram transport and timers stay outside.
 *
 * `buildCore` stays silent: whatever is worth logging comes back as data (`store.schema`), so the console can reuse
 * it without the bot's log lines.
 */
export interface Core {
  config: BotConfig;
  store: Store;
  metrics: Metrics;
}

export function buildCore(config: BotConfig): Core {
  mkdirSync(config.dataDir, {recursive: true});
  const store = openStore(join(config.dataDir, DB_FILE));
  return {config, store, metrics: new Metrics()};
}
