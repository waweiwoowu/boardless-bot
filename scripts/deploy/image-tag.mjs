// The build metadata that scripts\deploy\docker-up.bat and CI pass to the image build, printed as KEY=value lines so a
// .bat can `for /f` them straight into variables (and CI can append them to $GITHUB_ENV):
//   BOT_VERSION=0.1.0            the shared package.json version
//   BOT_REVISION=3f1c2ab         the short git sha, plus -dirty when the working tree has uncommitted changes
//   BOT_BUILD_TAG=0.1.0-3f1c2ab  the image tag every build gets: <version>-<revision>
// A -dirty build isn't a commit anyone can check out again, so the tag and /health both say so.
// Usage: node scripts/deploy/image-tag.mjs  [--root <dir>]
import {execFileSync} from 'node:child_process';
import {readFileSync} from 'node:fs';
import {dirname, join, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';

const args = process.argv.slice(2);
const at = args.indexOf('--root');
const root =
  at >= 0 && args[at + 1]
    ? resolve(args[at + 1])
    : resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');

function git(...gitArgs) {
  return execFileSync('git', ['-C', root, ...gitArgs], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  }).trim();
}

let sha;
let dirty;
try {
  sha = git('rev-parse', '--short=7', 'HEAD');
  // Tracked changes and untracked files alike: both can end up in the build context. Ignored files (.env*,
  // config/, data/) don't count.
  dirty = git('status', '--porcelain') !== '';
} catch (err) {
  const why = (err.stderr?.toString().trim() || err.message).split('\n')[0];
  console.error(`image-tag: can't read the git revision in ${root}: ${why}`);
  process.exit(1);
}

const {version} = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
const revision = dirty ? `${sha}-dirty` : sha;
console.log(`BOT_VERSION=${version}`);
console.log(`BOT_REVISION=${revision}`);
console.log(`BOT_BUILD_TAG=${version}-${revision}`);
