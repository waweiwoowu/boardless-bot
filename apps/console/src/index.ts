import {createInterface} from 'node:readline';
import {loadConfig, loadEnvFile} from 'bot/lib';
import {assertDevStack} from './guards.js';
import {ConsoleSession} from './session.js';

/**
 * `pnpm console` (or `scripts\console.bat`): the multi-seat simulator in this terminal. Typed lines go to the
 * session one at a time; a piped script (`pnpm console < script.txt`) runs unattended, with each input echoed and
 * fixed seeds and table codes, so its output is the same every time — a golden transcript.
 */
async function main(): Promise<void> {
  const env = loadEnvFile();
  const config = loadConfig({root: env.root});
  try {
    assertDevStack(config);
  } catch (err) {
    process.stderr.write(`[console] ${err instanceof Error ? err.message : String(err)}\n`);
    process.exit(1);
  }
  const interactive = process.stdin.isTTY === true;
  const seeded = !interactive || process.argv.includes('--seeded');
  const print = (line: string): void => {
    process.stdout.write(`${line}\n`);
  };
  const session = new ConsoleSession({
    config,
    print,
    // A scripted run starts at a fixed time (2026-10-02 12:00 Taipei), so its transcript never changes.
    start: seeded ? Date.UTC(2026, 9, 2, 4, 0) : Date.now(),
    seeded,
  });
  if (interactive) {
    print('──────────────────────────────────────────────────────────────');
    print(' boardless console — DEV ONLY: ten simulated players, one terminal');
    print(`  env=${config.appEnv}  env file=${env.file ?? `none (looked for ${env.lookedFor})`}`);
    print('  the database is in memory; nothing reaches Telegram. ":help" for commands.');
    print('──────────────────────────────────────────────────────────────');
  }

  // A line queue over readline, so no input is lost: lines that arrive while a line is still being handled (a
  // piped script, or typing ahead) wait their turn; when stdin closes, the session quits.
  const rl = createInterface({input: process.stdin});
  const queue: string[] = [];
  const waiting: Array<(line: string | undefined) => void> = [];
  let ended = false;
  rl.on('line', (line) => {
    const next = waiting.shift();
    if (next) next(line);
    else queue.push(line);
  });
  rl.on('close', () => {
    ended = true;
    for (const next of waiting.splice(0)) next(undefined);
  });
  const read = (): Promise<string | undefined> => {
    process.stdout.write(interactive ? session.prompt() : '');
    const queued = queue.shift();
    if (queued !== undefined || ended) return Promise.resolve(queued);
    return new Promise((resolve) => waiting.push(resolve));
  };

  for (;;) {
    const line = await read();
    if (line === undefined) break;
    if (!interactive && line.trim()) print(`${session.prompt()}${line}`);
    if ((await session.line(line)) === 'quit') break;
  }
  rl.close();
  session.close();
  if (interactive) print('bye');
}

void main();
