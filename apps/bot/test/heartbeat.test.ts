import {describe, expect, it} from 'vitest';
import {Heartbeat, heartbeatHost} from '../src/ops/heartbeat.js';

const URL_ = 'https://hc-ping.com/0f3c-secret';

function heartbeat(answers: Array<number | Error>, healthy = () => true) {
  const lines: string[] = [];
  const calls: string[] = [];
  let t = 1000;
  const hb = new Heartbeat({
    url: URL_,
    intervalMs: 60_000,
    healthy,
    log: (line) => lines.push(line),
    now: () => (t += 1000),
    fetch: (url) => {
      calls.push(url);
      const next = answers.shift() ?? 200;
      return next instanceof Error
        ? Promise.reject(next)
        : Promise.resolve({ok: next >= 200 && next < 300, status: next});
    },
  });
  return {hb, lines, calls};
}

describe('Heartbeat (P7, 10 R-O4)', () => {
  it('pings the URL while the bot is healthy, and remembers the last answer', async () => {
    const {hb, lines, calls} = heartbeat([200, 200]);
    await hb.beat();
    await hb.beat();
    expect(calls).toEqual([URL_, URL_]);
    expect(hb.snapshot()).toEqual({lastOkAt: 3000, failures: 0, skipped: 0});
    expect(lines).toEqual([]);
  });

  it("doesn't ping while the bot is unhealthy: the monitor's silence is the alert", async () => {
    let healthy = false;
    const {hb, calls} = heartbeat([], () => healthy);
    await hb.beat();
    expect(calls).toEqual([]);
    expect(hb.snapshot()).toMatchObject({lastOkAt: null, skipped: 1});
    healthy = true;
    await hb.beat();
    expect(calls).toHaveLength(1);
  });

  it('logs the first failure and the recovery, not every minute, and never the URL', async () => {
    const down = Object.assign(new Error('fetch failed'), {
      cause: new Error(`getaddrinfo ENOTFOUND hc-ping.com (${URL_})`),
    });
    const {hb, lines} = heartbeat([down, 503, 500, 200]);
    for (let i = 0; i < 4; i++) await hb.beat();
    expect(lines).toEqual([
      '[heartbeat] ping to hc-ping.com failed: fetch failed: getaddrinfo ENOTFOUND hc-ping.com (hc-ping.com)',
      '[heartbeat] hc-ping.com answers again (after 3 failed ping(s))',
    ]);
    expect(lines.join('\n')).not.toContain('0f3c-secret');
    expect(hb.snapshot().failures).toBe(0);
  });

  it('counts a non-2xx answer as a failure', async () => {
    const {hb, lines} = heartbeat([404]);
    await hb.beat();
    expect(hb.snapshot()).toMatchObject({lastOkAt: null, failures: 1});
    expect(lines).toEqual(['[heartbeat] ping to hc-ping.com failed: HTTP 404']);
  });

  it('names the host only', () => {
    expect(heartbeatHost(URL_)).toBe('hc-ping.com');
    expect(heartbeatHost('not a url')).toBe('(the monitor)');
  });
});
