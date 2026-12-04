import {createServer, type Server} from 'node:http';
import type {BuildInfo} from './build-info.js';
import type {AppEnv} from '../config.js';
import type {AiStatus} from '../ai/players.js';
import type {HeartbeatStatus} from './heartbeat.js';
import type {MetricsSnapshot} from './metrics.js';
import type {OutboxStats} from '../transport/outbox.js';

/** Where the Telegram side is: no token, booting (getMe, menus), long polling, or shut down. */
export type TelegramState = 'disabled' | 'starting' | 'polling' | 'stopped';

/**
 * How long polling may go without a successful `getUpdates` before `/health` calls the bot deaf. A long poll
 * returns within ~30 s even when nobody writes, so this is three missed polls (an outage, or a 409 loop).
 */
export const POLL_STALE_MS = 90_000;

/** What `/health` reports; `index.ts` keeps it current. */
export interface HealthState {
  startedAt: number;
  appEnv: AppEnv;
  telegram: TelegramState;
  /** When `telegram` last changed: until the first poll succeeds, the staleness clock starts here. */
  telegramSince: number;
  /** The bot's username, once getMe answered. */
  botUsername?: string;
  /** The database's `user_version` after the boot migrations. */
  schemaVersion?: number;
  metrics?: () => MetricsSnapshot;
  /** Open tables, games in play and the outbox (P1): what the bot is doing right now. */
  activity?: () => Activity;
  /** The external heartbeat (P7), when `HEARTBEAT_URL` is set. */
  heartbeat?: () => HeartbeatStatus;
  /** AI players (N6b), when `AI_SERVICE_URL` is set: the switch, the service, its profiles, the seats. */
  ai?: () => AiStatus;
}

/** The live load, for `/health` (03 §13). */
export interface Activity {
  tables: {open: number; playing: number};
  games: number;
  outbox: OutboxStats;
  /** The owner's maintenance mode (P3): no new tables or games. */
  maintenance?: boolean;
  /** When the newest backup was taken (P3); null when there is none, absent where none are taken. */
  lastBackupAt?: number | null;
}

export interface HealthReport {
  httpStatus: 200 | 503;
  body: Record<string, unknown>;
}

/**
 * The `/health` answer (03 §13): 200 only while the bot is long polling and a poll succeeded recently, else 503 —
 * so the container is "healthy" once Telegram can reach it, and Docker shows a deaf bot as unhealthy. The body
 * also says which build and profile is running, so "what does prod run?" is one `curl` away.
 */
/** `/health`'s 200: long polling, and a poll succeeded within {@link POLL_STALE_MS} (the heartbeat asks it too). */
export function isHealthy(state: HealthState, now: number): boolean {
  const lastPollAt = state.metrics?.().lastPollAt ?? null;
  const pollClock = Math.max(lastPollAt ?? 0, state.telegramSince);
  return state.telegram === 'polling' && now - pollClock < POLL_STALE_MS;
}

export function healthReport(
  state: HealthState,
  build: BuildInfo | undefined,
  now: number,
): HealthReport {
  const metrics = state.metrics?.() ?? null;
  const activity = state.activity?.() ?? null;
  const lastPollAt = metrics?.lastPollAt ?? null;
  const healthy = isHealthy(state, now);
  const heartbeat = state.heartbeat?.() ?? null;
  const ai = state.ai?.() ?? null;
  return {
    httpStatus: healthy ? 200 : 503,
    body: {
      status: healthy ? 'ok' : 'degraded',
      version: build?.version ?? null,
      revision: build?.revision ?? null,
      // The runtime: CI's boot check compares it with .nvmrc, and an old Node shows here before anywhere else.
      node: process.versions.node,
      appEnv: state.appEnv,
      telegram: state.telegram,
      bot: state.botUsername ? `@${state.botUsername}` : null,
      lastPollSecAgo: lastPollAt === null ? null : Math.round((now - lastPollAt) / 1000),
      db: {schemaVersion: state.schemaVersion ?? null},
      uptimeSec: Math.round((now - state.startedAt) / 1000),
      tables: activity?.tables ?? null,
      games: activity?.games ?? null,
      outbox: activity?.outbox ?? null,
      maintenance: activity?.maintenance ?? null,
      lastBackup:
        activity?.lastBackupAt == null ? null : new Date(activity.lastBackupAt).toISOString(),
      heartbeat:
        heartbeat === null
          ? null
          : {
              lastOk:
                heartbeat.lastOkAt === null ? null : new Date(heartbeat.lastOkAt).toISOString(),
              failures: heartbeat.failures,
              skipped: heartbeat.skipped,
            },
      // Whether the AI service answers: null before any call, false while its last call failed (04 §11).
      ai:
        ai === null
          ? null
          : {
              enabled: ai.enabled,
              reachable: ai.failing !== null ? false : ai.lastAnswerAt === null ? null : true,
              failing: ai.failing,
              lastAnswer: ai.lastAnswerAt === null ? null : new Date(ai.lastAnswerAt).toISOString(),
              profiles: ai.profiles,
              seats: ai.seats,
              maxSeats: ai.maxSeats,
            },
      metrics,
    },
  };
}

export interface HealthServer {
  state: HealthState;
  server: Server;
  setTelegram(telegram: TelegramState): void;
  close(): Promise<void>;
}

export interface HealthServerOptions {
  appEnv: AppEnv;
  build?: BuildInfo;
  /** The interface to bind: `127.0.0.1` on a dev host, every interface in the container (compose publishes it). */
  host?: string;
  now?: () => number;
}

/**
 * Start the `/health` endpoint (Docker HEALTHCHECK, `docker-up.bat`). Resolves once it listens; rejects when it
 * can't, e.g. the port is taken — usually another copy of the bot, which would collide on the token anyway.
 */
export function startHealthServer(port: number, opts: HealthServerOptions): Promise<HealthServer> {
  const now = opts.now ?? Date.now;
  const state: HealthState = {
    startedAt: now(),
    appEnv: opts.appEnv,
    telegram: 'disabled',
    telegramSince: now(),
  };
  const server = createServer((req, res) => {
    if (req.method === 'GET' && req.url === '/health') {
      const {httpStatus, body} = healthReport(state, opts.build, now());
      res.writeHead(httpStatus, {'content-type': 'application/json'});
      res.end(JSON.stringify(body));
      return;
    }
    res.writeHead(404, {'content-type': 'application/json'});
    res.end(JSON.stringify({error: 'not found'}));
  });
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, opts.host, () => {
      server.off('error', reject);
      resolve({
        state,
        server,
        setTelegram(telegram) {
          state.telegram = telegram;
          state.telegramSince = now();
        },
        close: () =>
          new Promise<void>((done) => {
            server.closeAllConnections();
            server.close(() => done());
          }),
      });
    });
  });
}
