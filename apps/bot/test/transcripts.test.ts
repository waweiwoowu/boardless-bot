import {existsSync, readdirSync, readFileSync, writeFileSync} from 'node:fs';
import {basename, join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {describe, expect, it} from 'vitest';
import {runScript} from './helpers/transcript.js';

const here = fileURLToPath(new URL('transcripts/', import.meta.url));
const scripts = join(here, 'scripts');
const golden = join(here, 'golden');

/**
 * Golden transcripts (03 §14): each script under test/transcripts/scripts plays through the bot's core, and its whole
 * output — every message every player got, every edit, pin and log line — must match
 * test/transcripts/golden/<script>.out exactly. After an intended change,
 * `UPDATE_GOLDEN=1 pnpm --filter bot exec vitest run test/transcripts.test.ts` rewrites them; review the diff like code.
 */
describe('golden transcripts', () => {
  for (const file of readdirSync(scripts).filter((f) => f.endsWith('.txt'))) {
    const name = basename(file, '.txt');
    it(`${name} plays as recorded`, async () => {
      const transcript = await runScript(readFileSync(join(scripts, file), 'utf8'));
      // A tap that finds no button: the script has lost its game (a think time moved, a label changed), and its golden
      // would record the rest of it as nothing happening.
      expect(transcript.split('\n').filter((line) => line === 'no such button')).toEqual([]);
      const path = join(golden, `${name}.out`);
      if (process.env.UPDATE_GOLDEN === '1' || (!existsSync(path) && !process.env.CI)) {
        writeFileSync(path, transcript);
      }
      expect(transcript).toBe(readFileSync(path, 'utf8'));
    });
  }
});
