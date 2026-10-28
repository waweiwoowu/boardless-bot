import {describe, expect, it} from 'vitest';
import {runLoad, type LoadReport, type LoadTable} from './helpers/load.js';

/**
 * The load test (P7.7, 14 C11): tables at once, every seat a person, against a transport that behaves like Telegram's
 * (a round trip per call; over 30 a second costs a 429 and a second). The outbox paces calls at
 * OUTBOX_MAX_CALLS_PER_SEC (25), so Telegram's limit is never hit, nothing is lost and every game ends; what the load
 * costs is time — the outbox's pace is the bottleneck. A run's numbers are in 19_p7-hardening.md (P7.7);
 * LOAD_REPORT=1 prints them.
 */
const EVENING: LoadTable[] = [
  ...Array.from({length: 4}, () => ({game: '狼人殺', players: 12})),
  ...Array.from({length: 3}, () => ({game: '阿瓦隆', players: 10})),
  ...Array.from({length: 3}, () => ({game: '誰是臥底', players: 8})),
];

function report(name: string, r: LoadReport): LoadReport {
  if (process.env.LOAD_REPORT) process.stderr.write(`${name}: ${JSON.stringify(r)}\n`);
  return r;
}

describe('the load test (P7.7)', () => {
  it('ten tables starting at once, 102 people taking 10–40 s a move: every game ends, nothing lost, no 429', async () => {
    const r = report('evening', await runLoad(EVENING, {think: [10_000, 40_000]}));
    expect(r).toMatchObject({
      tables: 10,
      people: 102,
      finished: 10,
      flood429: 0,
      failed: 0,
      dropped: 0,
    });
    // The outbox's pacing: no second above OUTBOX_MAX_CALLS_PER_SEC (a call may start just inside a window).
    expect(r.peakPerSec).toBeLessThanOrEqual(26);
    // Most buttons come at once; the slowest are the ten starts' burst (~650 ops at 25/s).
    expect(r.waitP95).toBeLessThan(10_000);
    expect(r.waitMax).toBeLessThan(40_000);
  }, 120_000);

  it('a friends’ table — twelve at 狼人殺, playing fast (3–11 s a move) — gets its buttons within seconds', async () => {
    const r = report('werewolf', await runLoad([{game: '狼人殺', players: 12}]));
    expect(r).toMatchObject({finished: 1, flood429: 0, failed: 0, dropped: 0});
    expect(r.waitP95).toBeLessThan(3000);
  }, 60_000);
});
