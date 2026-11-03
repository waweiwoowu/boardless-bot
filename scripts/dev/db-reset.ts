// Dev-only: delete the local database so a fresh schema is created on the next boot. It finds the database exactly
// the way the bot does — `.env` from the repo root, then loadConfig's root-anchored DATA_DIR — so `pnpm db:reset`
// and the bot always mean the same file, whatever folder it is run from. It NEVER touches a staging or prod
// database: those are only ever migrated forward (08 §1 principle 4).
// Usage: `pnpm db:reset` (add `--dry-run` to only list what it would delete). Runs through tsx.
import {existsSync, rmSync} from 'node:fs';
import {join} from 'node:path';
import {loadConfig} from '../../apps/bot/src/config.js';
import {loadEnvFile} from '../../apps/bot/src/env.js';
import {DB_FILE} from '../../apps/bot/src/store/database.js';

const dryRun = process.argv.includes('--dry-run');
const env = loadEnvFile();
const config = loadConfig({root: env.root});

if (config.appEnv !== 'dev' || config.dataDir === '/data') {
  console.error(
    `Refusing to reset a non-dev database (APP_ENV=${config.appEnv}, DATA_DIR=${config.dataDir}). ` +
      'This helper is dev-only.',
  );
  process.exit(1);
}

const base = join(config.dataDir, DB_FILE);
const files = [base, `${base}-wal`, `${base}-shm`].filter((f) => existsSync(f));
console.log(`env file: ${env.file ?? `none (looked for ${env.lookedFor})`}`);
if (files.length === 0) {
  console.log(`No dev database at ${base} (already clean).`);
} else if (dryRun) {
  for (const f of files) console.log(`would delete ${f}`);
  console.log('Dry run: nothing deleted.');
} else {
  for (const f of files) {
    rmSync(f, {force: true});
    console.log(`deleted ${f}`);
  }
  console.log(
    'Dev database reset: a fresh schema is created on the next boot. Stop the bot first if it runs.',
  );
}
