/**
 * The grammY-free surface of the bot, for in-repo reuse: the console simulator imports it as `bot/lib`
 * (package.json `exports`), so it drives exactly the core the bot runs. Nothing exported here may import grammY.
 * The bot's own entrypoint stays `index.ts`.
 */
export {buildCore, gamesFor, type Core, type CoreOptions} from './core.js';
export {BoardlessApp} from './app.js';
export type {Answer, Caller} from './caller.js';
export {
  loadConfig,
  LANGS,
  type AppEnv,
  type BotConfig,
  type Lang,
  type LoadConfigOptions,
} from './config.js';
export {findWorkspaceRoot, loadEnvFile, type EnvLoadResult} from './env.js';
export {
  inviteOnlyReply,
  isBlocked,
  isOwner,
  needsApproval,
  userLabel,
  whitelistCommand,
  type WhitelistOutcome,
} from './access.js';
export {DB_FILE, openStore, type Store} from './store/database.js';
export {displayName, type UserRow} from './store/users.js';
export type {Reply, ReplyButton} from './reply.js';
export {langFor, messages, type Messages} from './telegram/i18n.js';
export {GameRunner} from './runtime/runner.js';
export {ManualScheduler, realScheduler, type Scheduler} from './runtime/scheduler.js';
export {TableService} from './tables/service.js';
export {decodeCallback, encodeCallback, type CallbackData} from './transport/callback.js';
export {MemoryTransport, type MemoryCall, type MemoryMessage} from './transport/memory.js';
export {Outbox, type OutboxStats} from './transport/outbox.js';
export {TransportError, type Transport} from './transport/transport.js';
