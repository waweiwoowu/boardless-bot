// `pnpm env:check`: compare each env file on this machine with its committed template, by KEY NAME only — it never
// prints a value. A key the template has but the file lacks fails the check (exit 1): a setting was added and this
// machine's env file never caught up. An extra key is only reported (it may be an old one, or a typo).
// Usage: pnpm env:check  [--root <dir>]
import {existsSync, readFileSync} from 'node:fs';
import {dirname, join, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';

const args = process.argv.slice(2);
const at = args.indexOf('--root');
const root =
  at >= 0 && args[at + 1]
    ? resolve(args[at + 1])
    : resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');

// A file without its template is reported, not failed.
const PAIRS = [
  ['.env', '.env.example'],
  ['.env.staging', '.env.staging.example'],
  ['.env.production', '.env.production.example'],
  // The AI service's own files (apps/ai): never the bot's, which hold its token.
  ['.env.ai', '.env.ai.example'],
  ['.env.ai.staging', '.env.ai.staging.example'],
  ['.env.ai.production', '.env.ai.production.example'],
];

/** The KEY names of the `KEY=value` lines of a dotenv file; comments and blank lines are skipped. */
function keys(file) {
  const out = new Set();
  for (const line of readFileSync(file, 'utf8').split(/\r?\n/)) {
    const m = /^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=/.exec(line);
    if (m) out.add(m[1]);
  }
  return out;
}

let missingTotal = 0;
let checked = 0;
for (const [file, template] of PAIRS) {
  const filePath = join(root, file);
  const templatePath = join(root, template);
  if (!existsSync(filePath)) continue;
  if (!existsSync(templatePath)) {
    console.log(`${file}: no ${template} to compare it with`);
    continue;
  }
  checked++;
  const have = keys(filePath);
  const want = keys(templatePath);
  const missing = [...want].filter((k) => !have.has(k));
  const extra = [...have].filter((k) => !want.has(k));
  missingTotal += missing.length;
  if (missing.length === 0 && extra.length === 0) {
    console.log(`${file}: OK (${have.size} keys, the same as ${template})`);
  }
  if (missing.length > 0) {
    console.log(
      `${file}: MISSING ${missing.length} key(s) that ${template} has: ${missing.join(', ')}`,
    );
  }
  if (extra.length > 0) {
    console.log(
      `${file}: ${extra.length} key(s) that ${template} doesn't have: ${extra.join(', ')}`,
    );
  }
}
if (checked === 0) console.log(`No env files to check in ${root}.`);

process.exit(missingTotal > 0 ? 1 : 0);
