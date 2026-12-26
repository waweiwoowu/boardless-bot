import {Bot} from 'grammy';
import {join} from 'node:path';
import {HttpAiClient} from './ai/client.js';
import {buildInfo, buildLabel, gitRevision, type BuildInfo} from './ops/build-info.js';
import {loadConfig, type BotConfig} from './config.js';
import {buildCore} from './app/core.js';
import {loadEnvFile, type EnvLoadResult} from './env.js';
import {isHealthy, startHealthServer} from './ops/health.js';
import {Heartbeat, heartbeatHost} from './ops/heartbeat.js';
import {errorText, log, logToFile} from './log.js';
import {
  countApiCalls,
  installAutoRetry,
  registerBotProfile,
  registerCommandMenu,
  registerOwnerMenu,
  wireBot,
  type BotContext,
} from './telegram/bot.js';
import {TelegramTransport} from './telegram/transport.js';
import {checkWordModels, wordLlmFrom, wordLlmLine} from './words/llm.js';

/**
 * How often idle tables are closed and abandoned games ended (TABLE_IDLE_CLOSE_MINUTES, GAME_IDLE_ABORT_HOURS), and
 * the nightly backup is checked for.
 */
const SWEEP_EVERY_MS = 60_000;
/** On shutdown, how long the outbox may take to deliver what is already queued. */
const DRAIN_ON_SHUTDOWN_MS = 5_000;

/** The env-file line of the boot banner: the file, or why there is none. */
function envFileLine(env: EnvLoadResult, config: BotConfig): string {
  if (env.file) return env.file;
  return config.appEnv === 'dev'
    ? `none — looked for ${env.lookedFor}`
    : 'none (the container env comes from compose)';
}

/** The banner's AI line (N6b): the service's address (local only, Q69) and its limits, or why there is none. */
function aiLine(config: BotConfig): string {
  if (!config.aiServiceUrl) return 'off (AI_SERVICE_URL unset): no AI players';
  const [min, max] = config.aiThinkMs;
  return (
    `${config.aiServiceUrl}, ${config.aiTimeoutMs} ms an answer, ${config.aiMaxConcurrent} at once, ` +
    `think ${min}-${max} ms`
  );
}

/** The banner's heartbeat line: the monitor's host only — the URL's path is what lets anyone ping it. */
function heartbeatLine(config: BotConfig): string {
  if (!config.heartbeatUrl) return 'off (HEARTBEAT_URL unset)';
  return `${heartbeatHost(config.heartbeatUrl)} every ${config.heartbeatIntervalSeconds} s while healthy`;
}

/** On a dev host /health listens on loopback only; in the container on every interface, for compose to publish. */
function healthHost(config: BotConfig): string | undefined {
  return config.appEnv === 'dev' ? '127.0.0.1' : undefined;
}

/**
 * The first thing the log says: which build, which profile, and every path it resolved — printed before anything
 * is opened, so a wrong env file or path shows even when the boot then fails. It never prints a token.
 */
function bootBanner(env: EnvLoadResult, config: BotConfig, build: BuildInfo): string {
  const access =
    `owner ${config.ownerTelegramId ?? 'unset'}, ${config.blockedTelegramIds.length} blocked, ` +
    `whitelist ${config.whitelistEnabled ? 'on' : 'off'}`;
  return [
    `starting boardless ${buildLabel(build)} (env=${config.appEnv}, node ${process.versions.node}, ` +
      `TZ=${config.tz}, lang=${config.defaultLang})`,
    `  env file : ${envFileLine(env, config)}`,
    `  root     : ${env.root}`,
    `  data     : ${config.dataDir}`,
    `  health   : ${healthHost(config) ?? '*'}:${config.healthPort}/health`,
    `  telegram : ${config.telegramBotToken ? 'token set' : 'no token'}; ${access}`,
    `  tables   : ${config.tableCodeDigits}-digit codes, idle close ${config.tableIdleCloseMinutes} min, ` +
      `idle game end ${config.gameIdleAbortHours} h, outbox ${config.outboxMaxCallsPerSec}/s`,
    `  backups  : ${join(config.dataDir, 'backups')}, nightly from 04:00, kept ${config.backupKeepDays} days`,
    `  words    : ${wordLlmLine(config)}`,
    `  ai       : ${aiLine(config)}`,
    `  heartbeat: ${heartbeatLine(config)}`,
  ].join('\n');
}

/**
 * Boot (03 §2): banner → core (database + migrations, games, tables, runtime) → /health → Telegram (getMe, menus,
 * profile) → the outbox's transport → recovery of open games → the idle sweep → long polling. Without a token it
 * stops after /health, which is how CI boots the image. SIGINT/SIGTERM stop polling (saving the update offset),
 * stop the game timers, give the outbox a few seconds to drain, close the database and exit.
 */
async function main(): Promise<void> {
  // The env file comes from the repo root whatever the cwd; loadConfig itself reads no file.
  const env = loadEnvFile();
  const config = loadConfig({root: env.root});
  const built = buildInfo();
  // On the host the image's BOT_REVISION is unset: dev asks git, so the banner and /health name the commit.
  const build: BuildInfo =
    built.revision === undefined && config.appEnv === 'dev'
      ? {...built, revision: gitRevision(env.root)}
      : built;
  // Dev only: the log goes to a file too (DATA_DIR/logs), so a live check needn't be pasted from the console.
  const logFile = config.appEnv === 'dev' ? logToFile(join(config.dataDir, 'logs')) : undefined;
  log(bootBanner(env, config, build));
  if (logFile) log(`log file: ${logFile}`);
  // Fail-loud on dev/prod crossovers. On Windows a dev DATA_DIR=/data already failed in loadConfig.
  if (config.appEnv === 'dev' && config.dataDir === '/data') {
    log('WARNING: APP_ENV=dev but DATA_DIR=/data (a production value leaked onto the host?)');
  }
  if (config.appEnv !== 'dev' && config.dataDir !== '/data') {
    log(
      `WARNING: APP_ENV=${config.appEnv} but DATA_DIR=${config.dataDir} is not the /data volume ` +
        '(the database would be lost when the container is recreated)',
    );
  }
  if (config.telegramBotToken && config.appEnv !== 'prod' && !config.whitelistEnabled) {
    log('WARNING: the test bot is open to anyone (WHITELIST_ENABLED=false); keep it invite-only');
  }
  if (config.telegramBotToken && config.ownerTelegramId === undefined) {
    log('WARNING: OWNER_TELEGRAM_ID is unset — nobody has the owner commands (/whitelist)');
  }
  if (config.wordgenLlm && !config.wordgenLlmFallback) {
    log(
      'WARNING: [words] no fallback LLM (WORDGEN_LLM_FALLBACK_BASE_URL unset): with the primary down the pool waits ' +
        '— the setup is a primary and a fallback, both local (Q50)',
    );
  }

  // 誰是臥底's word generator (6b): the local LLMs, built here only — the tests never reach one.
  const wordLlm = wordLlmFrom(config, log);
  const core = buildCore(config, {
    backupDir: join(config.dataDir, 'backups'),
    // The owner's dev preferences (16), kept across `tsx watch`'s restarts; only read with the dev tools on.
    devPrefsFile: join(config.dataDir, 'dev-prefs.json'),
    build: buildLabel(build),
    startedAt: Date.now(),
    ...(wordLlm ? {wordLlm, wordPoolState: join(config.dataDir, 'word-pool.json')} : {}),
    // The AI service (N6b), built here only: the tests hand the core a stub.
    ...(config.aiServiceUrl ? {aiClient: new HttpAiClient(config.aiServiceUrl)} : {}),
  });
  const {store, metrics, runner, outbox, tables} = core;
  log(
    `games: ${
      core.games
        .list()
        .map((g) => g.module.id)
        .join(', ') || 'none'
    }` + (core.dev ? '; dev tools on (fake players, /dev)' : ''),
  );
  // The AI profiles the AI service offers (N6b), asked now for the lobby's 🤖 menu, in the background.
  void core.ai?.profiles.refresh();
  for (const {game, images} of core.assets.counts()) log(`images: ${game} ${images}`);
  // Role art from ART_DIR (20261012_role-images 04 §7): the roles with pictures, what is kept for later, what was left
  // out — files and folders, never seats.
  for (const line of core.assets.report()) log(line);
  const {from, to, applied} = store.schema;
  log(
    applied.length === 0
      ? `database ${store.path} (schema v${to})`
      : `database ${store.path}: schema v${from} -> v${to} ` +
          `(${applied.map((a) => `v${a.version} ${a.name}`).join('; ')})`,
  );
  // 誰是臥底's static word list, synced into the database (P6): what changed since the last boot; and the LLM's (6b).
  const ws = core.wordSync;
  const llmPairs = store.wordPairs.summary().llm;
  log(
    `words: ${ws.pairs} static pairs` +
      (llmPairs.open + llmPairs.retired > 0
        ? `, ${llmPairs.open} from the LLM (${llmPairs.unused} not dealt yet)`
        : '') +
      (ws.added + ws.moved + ws.removed + ws.restored + ws.adopted === 0
        ? ''
        : ` (${ws.added} new, ${ws.moved} moved, ${ws.removed} removed, ${ws.restored} back` +
          `${ws.adopted ? `, ${ws.adopted} adopted from the pool` : ''})`),
  );

  const health = await startHealthServer(config.healthPort, {
    appEnv: config.appEnv,
    build,
    host: healthHost(config),
  }).catch((err: unknown) => {
    store.close();
    throw new Error(
      `/health could not listen on port ${config.healthPort} (${errorText(err)}) — is another copy of the bot ` +
        'running?',
    );
  });
  health.state.schemaVersion = to;
  health.state.metrics = () => metrics.snapshot();
  health.state.activity = () => ({
    tables: store.tables.counts(),
    games: runner.count(),
    outbox: outbox.stats(),
    maintenance: tables.isPaused(),
    lastBackupAt: core.backups?.list()[0]?.at ?? null,
  });
  // AI players (N6b): the switch, the service, its profiles, the seats.
  if (core.ai) {
    const ai = core.ai;
    health.state.ai = () => ai.status();
  }
  log(`/health listening on ${healthHost(config) ?? '*'}:${config.healthPort}`);

  let bot: Bot<BotContext> | undefined;
  let sweeps: NodeJS.Timeout | undefined;
  // The external heartbeat (P7, 10 R-O4): pinged only while /health would answer 200, so silence covers a deaf bot.
  const heartbeat = config.heartbeatUrl
    ? new Heartbeat({
        url: config.heartbeatUrl,
        intervalMs: config.heartbeatIntervalSeconds * 1000,
        healthy: () => isHealthy(health.state, Date.now()),
        log,
      })
    : undefined;
  if (heartbeat) health.state.heartbeat = () => heartbeat.snapshot();
  let shuttingDown = false;
  const shutdown = async (why: string, code: number): Promise<void> => {
    if (shuttingDown) return;
    shuttingDown = true;
    log(`${why}; shutting down...`);
    health.setTelegram('stopped');
    heartbeat?.stop();
    if (bot) await bot.stop().catch(() => {});
    clearInterval(sweeps);
    runner.stop();
    // AI seats' requests in flight are cancelled: a restart asks every waiting seat again.
    core.ai?.stop();
    // The word pool's call in flight is cancelled, and nothing is written after the database closes.
    core.pool?.stop();
    // What was committed is in the database; give the messages already queued a moment to go out.
    await Promise.race([
      outbox.drain(),
      new Promise((resolve) => setTimeout(resolve, DRAIN_ON_SHUTDOWN_MS).unref()),
    ]);
    store.close();
    await health.close();
    log('bye');
    process.exit(code);
  };
  process.on('SIGINT', () => void shutdown('received SIGINT', 0));
  process.on('SIGTERM', () => void shutdown('received SIGTERM', 0));

  if (!config.telegramBotToken) {
    log(
      `TELEGRAM_BOT_TOKEN not set (env file: ${envFileLine(env, config)}) — running without Telegram; ` +
        'only /health answers',
    );
    return;
  }

  bot = new Bot<BotContext>(config.telegramBotToken);
  // The counter first: auto-retry, installed after it, wraps it, so every retried attempt is counted.
  countApiCalls(bot.api, metrics, Date.now, log);
  installAutoRetry(bot.api);
  const api = bot.api;
  const dev = core.dev !== undefined;
  wireBot(bot, {
    ...core,
    // The owner's chat menu fails at a fresh bot's first boot (the owner never wrote): set it once they do.
    onOwnerFirstContact: () =>
      void registerOwnerMenu(api, config, {dev}).catch((err: unknown) =>
        log(`owner menu failed: ${errorText(err)}`),
      ),
  });
  health.setTelegram('starting');
  try {
    // getMe. A revoked or mistyped token (401), or no network, ends the boot here: in Docker the restart policy
    // tries again, so a PC that boots before its network still comes up.
    await bot.init();
  } catch (err) {
    return shutdown(`FATAL: could not reach Telegram (getMe): ${errorText(err)}`, 1);
  }
  const username = bot.botInfo.username;
  health.state.botUsername = username;
  tables.setBotUsername(username);
  await registerCommandMenu(bot.api, config, {dev}).catch((err: unknown) =>
    log(`setMyCommands failed: ${errorText(err)}`),
  );
  // Messages go out from here on. Then the games that were running when the bot stopped carry on (03 §6): each is
  // rebuilt from its log, its deadlines re-armed and every card marked "🔄 已恢復"; and a result stays its chat's last
  // message.
  outbox.attach(new TelegramTransport(bot.api));
  const recovered = runner.recover(core.scheduler.now());
  if (recovered.resumed + recovered.ended > 0) {
    log(`recovery: ${recovered.resumed} game(s) resumed, ${recovered.ended} ended`);
  }
  tables.recover();
  tables.sweep();
  // The nightly backup is taken at the first minute it is due (from 04:00 in TZ): at boot too, after a night off.
  core.backups?.tick(Date.now());
  // 誰是臥底's word pool (6b): the cells below their mark are refilled in the background, the smallest first; and a
  // configured model the servers don't serve is said once (fire and forget: a dead server holds nothing up).
  core.pool?.kick();
  if (wordLlm) {
    void checkWordModels(config).then((warnings) => {
      for (const w of warnings) log(`WARNING: [words] ${w}`);
    });
    // What each server does now, for /admin (it said 正常 with both down until a call failed: 18 F4).
    void wordLlm.probe();
  }
  sweeps = setInterval(() => {
    try {
      tables.sweep();
      core.backups?.tick(Date.now());
    } catch (err) {
      log(`idle sweep failed: ${errorText(err)}`);
    }
  }, SWEEP_EVERY_MS).unref();
  // Cosmetic and rate-limited: synced in the background, so a slow call never delays polling.
  void registerBotProfile(bot.api, config)
    .then((changed) => {
      if (changed.length > 0) log(`bot profile updated: ${changed.join(', ')}`);
    })
    .catch((err: unknown) => log(`bot profile sync failed: ${errorText(err)}`));
  log(`telegram @${username} starting long polling`);
  bot
    .start({
      onStart: () => {
        health.setTelegram('polling');
        log('telegram long polling started');
        heartbeat?.start();
      },
    })
    .catch((err: unknown) => {
      const text = errorText(err);
      // 409: dev and staging share the test bot's token, and a token allows one poller (01 L2).
      const hint = /\b409\b/.test(text) ? ' — another process is polling this token' : '';
      return shutdown(`FATAL: telegram polling stopped: ${text}${hint}`, 1);
    });
}

main().catch((err: unknown) => {
  process.stderr.write(
    `fatal: ${err instanceof Error ? (err.stack ?? err.message) : String(err)}\n`,
  );
  process.exit(1);
});
