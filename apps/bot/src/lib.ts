/**
 * The grammY-free surface of the bot, for in-repo reuse: the console simulator (P1) imports it as `bot/lib`
 * (package.json `exports`), so it drives exactly the core the bot runs. Nothing exported here may import grammY.
 * The bot's own entrypoint stays `index.ts`.
 */
export {buildCore, type Core} from './core.js';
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
export type {UserRow} from './store/users.js';
export type {Reply, ReplyButton} from './reply.js';
export {langFor, messages, type Messages} from './telegram/i18n.js';
