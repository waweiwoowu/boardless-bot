// Rebuild every finished game's statistics from its event log (08 §1 principle 3), for when a stat's definition
// changes: `pnpm stats:rebuild` on the host; in the container,
// `docker compose exec boardless-bot node apps/bot/dist/cli/stats-rebuild.js`. It opens the database exactly as the bot
// does (the env file from the repo root, then the config's DATA_DIR), so it means the same file. Best run between
// sessions; SQLite's locking keeps it safe beside the bot.
import {existsSync} from 'node:fs';
import {join} from 'node:path';
import {createRegistry} from '@boardless/engine';
import {loadConfig} from '../config.js';
import {gamesFor} from '../app/core.js';
import {loadEnvFile} from '../env.js';
import {DB_FILE, openStore} from '../store/database.js';
import {rebuildStats} from '../stats/rebuild.js';

const env = loadEnvFile();
const config = loadConfig({root: env.root});
const path = join(config.dataDir, DB_FILE);
// A rebuild never creates a database: no file means a wrong DATA_DIR, or nothing to rebuild.
if (!existsSync(path)) {
  console.error(`No database at ${path} (DATA_DIR=${config.dataDir}): nothing to rebuild.`);
  process.exit(1);
}
const store = openStore(path);
try {
  const games = createRegistry(gamesFor(config), {prod: config.appEnv === 'prod'});
  const {rebuilt, skipped} = rebuildStats(store, games, (line) => console.log(line));
  console.log(`${path}: stats rebuilt for ${rebuilt} game(s), ${skipped} skipped`);
} finally {
  store.close();
}
