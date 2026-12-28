// Says whether the Node we run is behind on its line: nothing else reminds us to move the pin (AGENTS.md, "The Node is
// pinned to the patch"). Both launchers print it at their end.
//   node scripts/check/node-check.mjs           the Node that .nvmrc names
//   node scripts/check/node-check.mjs <image>   the Node inside an image on this PC, such as boardless-bot:latest
// It only reminds: it always exits 0, and says so when it couldn't find out. A newer release that isn't marked as a
// security one is named too: 26.15.1 (2026-12-17) isn't, although it fixed a critical problem.
import {execFileSync} from 'node:child_process';
import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';

const RELEASES = 'https://nodejs.org/dist/index.json';
const image = process.argv[2];

/** [24, 22, 2] for "24.22.2" or "v24.22.2"; undefined for anything else, a pre-release included. */
const parse = (version) => /^v?(\d+)\.(\d+)\.(\d+)$/.exec(version.trim())?.slice(1).map(Number);

function ourVersion() {
  if (!image) return readFileSync(fileURLToPath(new URL('../../.nvmrc', import.meta.url)), 'utf8');
  // Node's own images carry it as NODE_VERSION. Nothing else of the image's environment is read or shown.
  const env = execFileSync(
    'docker',
    ['image', 'inspect', '-f', '{{range .Config.Env}}{{println .}}{{end}}', image],
    {encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore']},
  );
  return /^NODE_VERSION=(.*)$/m.exec(env)?.[1] ?? '';
}

async function report() {
  const ours = parse(ourVersion());
  if (!ours) throw new Error(`no Node version in ${image ?? '.nvmrc'}`);
  const res = await fetch(RELEASES, {signal: AbortSignal.timeout(5000)});
  if (!res.ok) throw new Error(`nodejs.org answered ${res.status}`);
  const line = (await res.json())
    .map(({version, date, security}) => ({at: parse(version), date, security}))
    .filter(({at}) => at?.[0] === ours[0])
    .sort((a, b) => a.at[1] - b.at[1] || a.at[2] - b.at[2]);
  const here = line.findIndex(({at}) => at.join() === ours.join());
  const name = ours.join('.');
  if (here < 0) throw new Error(`nodejs.org doesn't list ${name}`);

  const newer = line.slice(here + 1);
  const list = (releases) => releases.map(({at, date}) => `${at.join('.')} (${date})`).join(', ');
  const security = newer.filter((r) => r.security);
  if (!newer.length) return [`Node ${name} is the newest of the ${ours[0]} line.`];
  if (security.length)
    return [
      `WARNING: Node ${name} is behind on security releases: ${list(security)}.`,
      `The newest is ${list(newer.slice(-1))}. How to move to it: AGENTS.md, "The Node is pinned to the patch".`,
    ];
  return [
    `Node ${name} isn't the newest: ${list(newer)}. None is marked as a security release, but`,
    'Node sometimes says so later: https://nodejs.org/en/blog/vulnerability',
  ];
}

try {
  for (const text of await report()) console.log(`[node] ${text}`);
} catch (err) {
  const why = String(err?.cause?.code ?? err?.message ?? err).split('\n')[0];
  console.log(`[node] Couldn't check for a newer Node: ${why}`);
}
