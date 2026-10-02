import {Bot} from 'grammy';
import {buildInfo, buildLabel, type BuildInfo} from './build-info.js';
import {loadConfig, type BotConfig} from './config.js';
import {buildCore} from './core.js';
import {loadEnvFile, type EnvLoadResult} from './env.js';
import {startHealthServer} from './health.js';
import {errorText, log} from './log.js';
import {
  countApiCalls,
  installAutoRetry,
  registerBotProfile,
  registerCommandMenu,
  wireBot,
  type BotContext,
} from './telegram/bot.js';

/** The env-file line of the boot banner: the file, or why there is none. */
function envFileLine(env: EnvLoadResult, config: BotConfig): string {
  if (env.file) return env.file;
  return config.appEnv === 'dev'
    ? `none — looked for ${env.lookedFor}`
    : 'none (the container env comes from compose)';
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
    `starting boardless ${buildLabel(build)} (env=${config.appEnv}, TZ=${config.tz}, lang=${config.defaultLang})`,
    `  env file : ${envFileLine(env, config)}`,
    `  root     : ${env.root}`,
    `  data     : ${config.dataDir}`,
    `  health   : ${healthHost(config) ?? '*'}:${config.healthPort}/health`,
    `  telegram : ${config.telegramBotToken ? 'token set' : 'no token'}; ${access}`,
  ].join('\n');
}

/**
 * Boot (03 §2): banner → core (database + migrations) → /health → Telegram (getMe, menus, profile) → long polling.
 * Without a token it stops after /health, which is how CI boots the image. SIGINT/SIGTERM stop polling (saving the
 * update offset), close the database and exit.
 */
async function main(): Promise<void> {
  // The env file comes from the repo root whatever the cwd; loadConfig itself reads no file.
  const env = loadEnvFile();
  const config = loadConfig({root: env.root});
  const build = buildInfo();
  log(bootBanner(env, config, build));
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

  const core = buildCore(config);
  const {store, metrics} = core;
  const {from, to, applied} = store.schema;
  log(
    applied.length === 0
      ? `database ${store.path} (schema v${to})`
      : `database ${store.path}: schema v${from} -> v${to} ` +
          `(${applied.map((a) => `v${a.version} ${a.name}`).join('; ')})`,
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
  log(`/health listening on ${healthHost(config) ?? '*'}:${config.healthPort}`);

  let bot: Bot<BotContext> | undefined;
  let shuttingDown = false;
  const shutdown = async (why: string, code: number): Promise<void> => {
    if (shuttingDown) return;
    shuttingDown = true;
    log(`${why}; shutting down...`);
    health.setTelegram('stopped');
    if (bot) await bot.stop().catch(() => {});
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
  countApiCalls(bot.api, metrics);
  installAutoRetry(bot.api);
  wireBot(bot, core);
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
  await registerCommandMenu(bot.api, config).catch((err: unknown) =>
    log(`setMyCommands failed: ${errorText(err)}`),
  );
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
