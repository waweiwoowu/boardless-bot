import {mkdtempSync, rmSync} from 'node:fs';
import {createRequire} from 'node:module';
import {tmpdir} from 'node:os';
import type {AddressInfo} from 'node:net';
import {afterEach, describe, expect, it} from 'vitest';
import type {AiStatus} from '../src/ai/players.js';
import {buildInfo, buildLabel, gitRevision} from '../src/ops/build-info.js';
import {
  POLL_STALE_MS,
  healthReport,
  startHealthServer,
  type HealthServer,
  type HealthState,
} from '../src/ops/health.js';
import {Metrics} from '../src/ops/metrics.js';

const {version: packageVersion} = createRequire(import.meta.url)('../package.json') as {
  version: string;
};

describe('buildInfo', () => {
  it('reads the package version, and the revision the image was built with', () => {
    expect(buildInfo({BOT_REVISION: '3f1c2ab'})).toEqual({
      version: packageVersion,
      revision: '3f1c2ab',
    });
  });

  it('has no revision on the host, or when the image was built without one', () => {
    expect(buildInfo({}).revision).toBeUndefined();
    expect(buildInfo({BOT_REVISION: '  '}).revision).toBeUndefined();
  });

  it('asks git for the revision on the host (dev), the image-tag rule; nothing outside a repository', () => {
    // This repo itself: a short sha, -dirty or not.
    expect(gitRevision(process.cwd())).toMatch(/^[0-9a-f]{7}(-dirty)?$/);
    const outside = mkdtempSync(`${tmpdir()}/boardless-nogit-`);
    try {
      expect(gitRevision(outside)).toBeUndefined();
    } finally {
      rmSync(outside, {recursive: true, force: true});
    }
  });

  it('labels a build as version+revision, or the bare version', () => {
    expect(buildLabel({version: '0.1.0', revision: '3f1c2ab-dirty'})).toBe('0.1.0+3f1c2ab-dirty');
    expect(buildLabel({version: '0.1.0', revision: undefined})).toBe('0.1.0');
  });
});

describe('healthReport', () => {
  const T0 = 1_000_000;
  const build = {version: '0.1.0', revision: 'abc1234'};

  function state(over: Partial<HealthState> = {}, metrics = new Metrics()): HealthState {
    return {
      startedAt: T0,
      appEnv: 'prod',
      telegram: 'polling',
      telegramSince: T0,
      metrics: () => metrics.snapshot(),
      ...over,
    };
  }

  it('is 503 "degraded" without Telegram, which is how CI boots the image', () => {
    const {httpStatus, body} = healthReport(state({telegram: 'disabled'}), build, T0 + 5000);
    expect(httpStatus).toBe(503);
    expect(body).toMatchObject({
      status: 'degraded',
      version: '0.1.0',
      revision: 'abc1234',
      appEnv: 'prod',
      telegram: 'disabled',
      bot: null,
      lastPollSecAgo: null,
      uptimeSec: 5,
    });
  });

  it('names the Node it runs on, as CI compares it with .nvmrc (the runtime CVEs, 2026-10-30)', () => {
    expect(healthReport(state(), build, T0).body.node).toBe(process.versions.node);
    expect(healthReport(state(), undefined, T0).body.node).toMatch(/^\d+\.\d+\.\d+$/);
  });

  it('says nothing of a heartbeat without one, and what it did with one (P7)', () => {
    expect(healthReport(state(), build, T0).body.heartbeat).toBeNull();
    const heartbeat = () => ({lastOkAt: T0, failures: 2, skipped: 1});
    expect(healthReport(state({heartbeat}), build, T0).body.heartbeat).toEqual({
      lastOk: new Date(T0).toISOString(),
      failures: 2,
      skipped: 1,
    });
  });

  it('says nothing of AI players without a service; with one, whether it answers (N6b, 04 §11)', () => {
    expect(healthReport(state(), build, T0).body.ai).toBeNull();
    const ai =
      (over: Partial<AiStatus> = {}) =>
      () => ({
        enabled: true,
        profiles: 3,
        seats: 4,
        maxSeats: 12,
        lastAnswerAt: null,
        failing: null,
        ...over,
      });
    expect(healthReport(state({ai: ai()}), build, T0).body.ai).toEqual({
      enabled: true,
      reachable: null,
      failing: null,
      lastAnswer: null,
      profiles: 3,
      seats: 4,
      maxSeats: 12,
    });
    expect(healthReport(state({ai: ai({lastAnswerAt: T0})}), build, T0).body.ai).toMatchObject({
      reachable: true,
      lastAnswer: new Date(T0).toISOString(),
    });
    const down = ai({lastAnswerAt: T0, failing: 'unreachable (TypeError)', enabled: false});
    expect(healthReport(state({ai: down}), build, T0).body.ai).toMatchObject({
      enabled: false,
      reachable: false,
      failing: 'unreachable (TypeError)',
    });
    // AI players never make the bot unhealthy: /health is about Telegram.
    expect(healthReport(state({ai: down}), build, T0).httpStatus).toBe(200);
  });

  it('is 503 while booting and after shutdown', () => {
    for (const telegram of ['starting', 'stopped'] as const) {
      expect(healthReport(state({telegram}), build, T0).httpStatus).toBe(503);
    }
  });

  it('is 200 "ok" once polling has started, and while polls keep succeeding', () => {
    const metrics = new Metrics();
    const s = state({botUsername: 'BoardlessBot', schemaVersion: 1}, metrics);
    expect(healthReport(s, build, T0 + 1000)).toMatchObject({
      httpStatus: 200,
      body: {status: 'ok', bot: '@BoardlessBot', db: {schemaVersion: 1}},
    });
    metrics.polled(T0 + POLL_STALE_MS);
    const later = healthReport(s, build, T0 + POLL_STALE_MS + 3000);
    expect(later.httpStatus).toBe(200);
    expect(later.body.lastPollSecAgo).toBe(3);
  });

  it('reports the open tables, the games in play, the outbox, maintenance and the last backup', () => {
    const outbox = {queued: 3, inFlight: 1, calls: 40, failed: 0, dropped: 0};
    const s = state({
      activity: () => ({
        tables: {open: 2, playing: 1},
        games: 1,
        outbox,
        maintenance: true,
        lastBackupAt: Date.UTC(2026, 9, 3, 20, 0),
      }),
    });
    expect(healthReport(s, build, T0).body).toMatchObject({
      tables: {open: 2, playing: 1},
      games: 1,
      outbox,
      maintenance: true,
      lastBackup: '2026-10-03T20:00:00.000Z',
    });
    expect(healthReport(state(), build, T0).body).toMatchObject({
      tables: null,
      games: null,
      outbox: null,
      maintenance: null,
      lastBackup: null,
    });
  });

  it('turns 503 when no poll has succeeded for a while: the bot is deaf (an outage, a 409)', () => {
    const metrics = new Metrics();
    const s = state({}, metrics);
    expect(healthReport(s, build, T0 + POLL_STALE_MS).httpStatus).toBe(503);
    metrics.polled(T0 + POLL_STALE_MS + 1);
    expect(healthReport(s, build, T0 + POLL_STALE_MS + 2).httpStatus).toBe(200);
  });
});

describe('the /health server', () => {
  let server: HealthServer | undefined;

  afterEach(async () => {
    await server?.close();
    server = undefined;
  });

  async function get(path: string): Promise<{status: number; body: Record<string, unknown>}> {
    const {port} = server!.server.address() as AddressInfo;
    const res = await fetch(`http://127.0.0.1:${port}${path}`);
    return {status: res.status, body: (await res.json()) as Record<string, unknown>};
  }

  it('serves the report, and follows the Telegram state', async () => {
    server = await startHealthServer(0, {
      appEnv: 'dev',
      build: {version: '0.1.0', revision: undefined},
      host: '127.0.0.1',
    });
    const before = await get('/health');
    expect(before.status).toBe(503);
    expect(before.body).toMatchObject({status: 'degraded', revision: null, telegram: 'disabled'});

    server.setTelegram('polling');
    const after = await get('/health');
    expect(after.status).toBe(200);
    expect(after.body).toMatchObject({status: 'ok', telegram: 'polling', appEnv: 'dev'});
  });

  it('answers anything else with 404', async () => {
    server = await startHealthServer(0, {appEnv: 'dev', host: '127.0.0.1'});
    expect(await get('/metrics')).toEqual({status: 404, body: {error: 'not found'}});
  });

  it('rejects when the port is taken, instead of crashing later', async () => {
    server = await startHealthServer(0, {appEnv: 'dev', host: '127.0.0.1'});
    const {port} = server.server.address() as AddressInfo;
    await expect(startHealthServer(port, {appEnv: 'dev', host: '127.0.0.1'})).rejects.toThrow(
      /EADDRINUSE/,
    );
  });
});
