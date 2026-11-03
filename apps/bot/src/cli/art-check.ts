// Check a folder of role pictures the way the bot reads it at boot (20261012_role-images 04 §8): `pnpm art:check` reads
// the repo's art/ (ART_DIR); `pnpm art:check C:\Downloads\tcg` a delivery before copying it in (its avalon/ and
// werewolf/ folders); `--list` also prints each folder the code knows and the pictures in it — with pictures under any
// name, a card in the wrong folder is caught by looking (R30). In the container:
// `docker compose exec boardless-bot node apps/bot/dist/cli/art-check.js --list`. It reads the folder only.
import {resolve} from 'node:path';
import {AssetCatalog} from '../art/catalog.js';
import {loadConfig} from '../config.js';
import {gamesFor} from '../app/core.js';
import {loadEnvFile} from '../env.js';

const args = process.argv.slice(2);
const list = args.includes('--list');
const folder = args.find((a) => !a.startsWith('--'));
const env = loadEnvFile();
const config = loadConfig({root: env.root});
const dir = folder ? resolve(folder) : config.artDir;
// The placeholders' manifest problems, if any, come first; the role art report is what the boot log says.
const catalog = new AssetCatalog(gamesFor(config), (line) => console.log(line), dir);
if (!catalog.artDir) {
  console.error(`No folder at ${dir}: nothing to check.`);
  process.exit(1);
}
console.log(`role art in ${catalog.artDir}`);
for (const line of catalog.report()) console.log(line);
if (list) {
  console.log('');
  for (const line of catalog.listing()) console.log(line);
}
