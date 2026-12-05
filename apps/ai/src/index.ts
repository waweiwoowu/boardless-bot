import {buildLlm, llmLine, type LlmProvider} from '@boardless/llm';
import {buildInfo, buildLabel, gitRevision, type BuildInfo} from './build-info.js';
import {loadConfig, type AiConfig} from './config.js';
import {loadEnvFile, type EnvLoadResult} from './env.js';
import {log} from './log.js';
import {Catalog, PROFILES} from './profiles.js';
import {createAiServer} from './server.js';
import {AiService} from './service.js';

/** How often a configured LLM is asked whether it answers, for `/health` (a `GET /models`). */
const PROBE_EVERY_MS = 60_000;

/** On a dev host the service listens on loopback only; in the container on every interface, for the bot. */
function listenHost(config: AiConfig): string | undefined {
  return config.appEnv === 'dev' ? '127.0.0.1' : undefined;
}

function envFileLine(env: EnvLoadResult, config: AiConfig): string {
  if (env.file) return env.file;
  return config.appEnv === 'dev'
    ? `none — looked for ${env.lookedFor}`
    : 'none (the container env comes from compose)';
}

/** The first thing the log says: which build, which environment, where it listens, which LLM. Never a key. */
function bootBanner(
  env: EnvLoadResult,
  config: AiConfig,
  build: BuildInfo,
  catalog: Catalog,
): string {
  const offered = catalog.profiles.map((p) => `${p.id}@${p.version}`);
  return [
    `starting boardless-ai ${buildLabel(build)} (env=${config.appEnv}, node ${process.versions.node})`,
    `  env file : ${envFileLine(env, config)}`,
    `  root     : ${env.root}`,
    `  listen   : ${listenHost(config) ?? '*'}:${config.port} (/v1/profiles, /v1/act, /health)`,
    `  llm      : ${llmLine(config.llm)}`,
    `  profiles : ${offered.length > 0 ? offered.join(', ') : 'none offered here'}`,
  ].join('\n');
}

/**
 * Boot (03 §5): env → config → the LLM provider → the catalog → the service → HTTP. SIGINT/SIGTERM cancel what is
 * in flight and close the server. Everything is in memory: a restart forgets every seat's memory, and the bot's next
 * request still carries what the seat sees (04 §9).
 */
function main(): void {
  const env = loadEnvFile();
  const config = loadConfig();
  const built = buildInfo();
  const build: BuildInfo =
    built.revision === undefined && config.appEnv === 'dev'
      ? {...built, revision: gitRevision(env.root)}
      : built;
  const llm: LlmProvider | undefined = config.llm
    ? buildLlm(config.llm, {label: 'ai', now: Date.now, log})
    : undefined;
  const catalog = new Catalog(PROFILES, config.appEnv, llm !== undefined);
  log(bootBanner(env, config, build, catalog));
  if (config.llm?.provider === 'openai' && !config.llm.fallback) {
    log(
      'WARNING: [ai] no fallback LLM (AI_LLM_FALLBACK_BASE_URL unset): a dead server fails every call',
    );
  }
  const service = new AiService({
    appEnv: config.appEnv,
    catalog,
    ...(llm ? {llm} : {}),
    build,
    now: Date.now,
    log,
  });
  let probe: NodeJS.Timeout | undefined;
  if (llm) {
    // In the background: a slow or dead server holds nothing up.
    void llm.modelWarnings().then((lines) => lines.forEach((l) => log(`WARNING: [ai] ${l}`)));
    void llm.probe();
    probe = setInterval(() => void llm.probe(), PROBE_EVERY_MS);
    probe.unref();
  }
  const server = createAiServer(service);
  server.on('error', (err) => {
    log(`FATAL: the server failed (${err.message})`);
    process.exit(1);
  });
  server.listen(config.port, listenHost(config), () => {
    log(`listening on ${listenHost(config) ?? '*'}:${config.port}`);
  });
  const stop = (signal: string) => {
    log(`${signal}: stopping`);
    if (probe) clearInterval(probe);
    service.stop();
    server.close(() => process.exit(0));
    server.closeAllConnections();
    setTimeout(() => process.exit(0), 3000).unref();
  };
  process.once('SIGINT', () => stop('SIGINT'));
  process.once('SIGTERM', () => stop('SIGTERM'));
}

try {
  main();
} catch (err) {
  log(`FATAL: ${err instanceof Error ? err.message : String(err)}`);
  process.exit(1);
}
