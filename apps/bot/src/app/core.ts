import {mkdirSync} from 'node:fs';
import {join} from 'node:path';
import {createRegistry, type GameDef, type GameRegistry} from '@boardless/engine';
import {toyGame} from '@boardless/engine/toy';
import {avalonGame} from '@boardless/game-avalon';
import {spyGame} from '@boardless/game-spy';
import {werewolfGame} from '@boardless/game-werewolf';
import {Admin} from '../ops/admin.js';
import {TrackedAiClient, type AiClient} from '../ai/client.js';
import {AiPlayers} from '../ai/players.js';
import {AiProfiles} from '../ai/profiles.js';
import {BoardlessApp} from './app.js';
import {AssetCatalog} from '../art/catalog.js';
import {Backups} from '../ops/backup.js';
import type {BotConfig} from '../config.js';
import {DevPrefs} from '../dev/prefs.js';
import {DevTools} from '../dev/tools.js';
import {log as processLog, type Log} from '../log.js';
import {Metrics} from '../ops/metrics.js';
import {GameRunner} from '../runtime/runner.js';
import {realScheduler, type Scheduler} from '../runtime/scheduler.js';
import {StatsService} from '../stats/stats.js';
import {DB_FILE, openStore, type Store} from '../store/database.js';
import type {SyncResult} from '../store/word-pairs.js';
import {TableService} from '../tables/service.js';
import {Outbox, type OutboxOptions} from '../transport/outbox.js';
import {WordPairs} from '../words/pairs.js';
import {WordPool, type WordLlm} from '../words/pool.js';

/**
 * Everything the bot runs on that is not Telegram (01 §4.1): built once from the config and shared by `index.ts`
 * (which attaches the Telegram transport and starts polling) and the tests (with the memory transport). The outbox starts detached: nothing is sent until a transport is attached.
 *
 * `buildCore` itself prints nothing: whatever is worth logging at boot comes back as data (`store.schema`,
 * `devTools`), and the runtime's own lines go to `log`.
 */
export interface Core {
  config: BotConfig;
  store: Store;
  metrics: Metrics;
  games: GameRegistry;
  scheduler: Scheduler;
  outbox: Outbox;
  runner: GameRunner;
  tables: TableService;
  /** `/stats` and `/top` (08 §4). */
  stats: StatsService;
  /** Nightly backups, when the process takes them (`backupDir`): index.ts ticks them every minute. */
  backups: Backups | undefined;
  /** Every game's images, by game and asset id. */
  assets: AssetCatalog;
  /** The dev tools, built only outside prod with DEV_FAKE_PLAYERS on (the first of two guards). */
  dev: DevTools | undefined;
  /** 誰是臥底's word pairs (P6): the static list, the content source that deals them, the ratings. */
  words: WordPairs;
  /** What the boot's sync of the static list did (for the boot log). */
  wordSync: SyncResult & {pairs: number};
  /** The word pool (P6b), when the process has the local LLMs (`wordLlm`): index.ts kicks it at boot. */
  pool: WordPool | undefined;
  /** AI players (0.2.0's N6b), when the process has an AI service (`aiClient`): they ask it, and play its answers. */
  ai: AiPlayers | undefined;
  app: BoardlessApp;
}

export interface CoreOptions {
  /** The database file; `:memory:` for the tests. Default: `DATA_DIR/boardless.db`. */
  dbPath?: string;
  /** An already-open store instead (a simulated restart on the same database: the tests). */
  store?: Store;
  log?: Log;
  scheduler?: Scheduler;
  /** Game seeds, table codes, the online seat shuffle and fake players' thinking time: fixed in scripted runs. */
  seed?: () => string;
  code?: (digits: number) => string;
  shuffle?: <T>(items: readonly T[]) => T[];
  fakeDelay?: () => number;
  /** How long a new game shows each chat its role card alone (`INTRO_MS`, 20 s); the tests pass 0. */
  introMs?: number;
  /** Whether a finished game shows each chat its result alone first, until its ▶️ (the outro); the tests turn it off. */
  outro?: boolean;
  /** Replace the registered games (tests). Default: the games this profile offers. */
  games?: readonly GameDef[];
  /**
   * The outbox's pacing clock. The tests pass a sleep that doesn't wait: calls then go out in a
   * fixed order, at once (the pacing itself is tested on its own).
   */
  outbox?: Pick<OutboxOptions, 'now' | 'sleep'>;
  /** Where nightly backups go (`DATA_DIR/backups`); none without it (the tests). */
  backupDir?: string;
  /**
   * Where the owner's dev preferences are kept across restarts (16: `DATA_DIR/dev-prefs.json`), when the dev tools are
   * on; in memory only without it (the tests).
   */
  devPrefsFile?: string;
  /** What /admin says it runs ("0.1.0+3f1c2ab"), and since when. */
  build?: string;
  startedAt?: number;
  /**
   * 誰是臥底's word generator (P6b): the local LLMs, built by index.ts from `WORDGEN_LLM_*` (words/llm.ts) — or a mock in
   * the tests. Without it the bot deals from the static list and the pairs written before, and never calls an LLM (most
   * tests).
   */
  wordLlm?: WordLlm;
  /** Where the word pool keeps its stale cells across restarts (`DATA_DIR/word-pool.json`); in memory without it. */
  wordPoolState?: string;
  /**
   * The AI service (N6b): built by index.ts from `AI_SERVICE_URL` (ai/client.ts) — or a stub in the tests. Without it
   * there are no AI players, and the bot never calls a service (most tests).
   */
  aiClient?: AiClient;
  /** How long after a dispatch AI seats are asked (250 ms); the tests pass 0. */
  aiDebounceMs?: number;
}

/**
 * The games this process offers, in the order `/new` lists them: Avalon (P2), Werewolf (P4) and 誰是臥底 (P6)
 * everywhere, and outside prod the dev-only toy game (Q9) that plays the framework end to end. The registry refuses a
 * dev-only game in prod as a second guard.
 */
export function gamesFor(config: Pick<BotConfig, 'appEnv'>): GameDef[] {
  const games: GameDef[] = [avalonGame as GameDef, werewolfGame as GameDef, spyGame as GameDef];
  return config.appEnv === 'prod' ? games : [...games, toyGame as GameDef];
}

export function buildCore(config: BotConfig, opts: CoreOptions = {}): Core {
  const log = opts.log ?? processLog;
  const scheduler = opts.scheduler ?? realScheduler;
  let store = opts.store;
  if (!store) {
    let dbPath = opts.dbPath;
    if (dbPath === undefined) {
      mkdirSync(config.dataDir, {recursive: true});
      dbPath = join(config.dataDir, DB_FILE);
    }
    store = openStore(dbPath);
  }
  const games = createRegistry(opts.games ?? gamesFor(config), {prod: config.appEnv === 'prod'});
  // 誰是臥底's word pairs (P6): the static list into word_pairs (a no-op once it is there), and the source that deals
  // a game its pair; with the local LLMs (6b), the pool that keeps every cell stocked, kicked after each deal.
  const pool = opts.wordLlm
    ? new WordPool({
        store,
        llm: opts.wordLlm,
        log,
        scheduler,
        target: config.wordgenPoolTarget,
        ...(opts.wordPoolState ? {stateFile: opts.wordPoolState} : {}),
      })
    : undefined;
  const words = new WordPairs({
    store,
    log,
    // With the LLMs (6b): a deal kicks the pool, and a custom theme's pairs are the pool's to write.
    ...(pool ? {onDealt: () => pool.kick(), themes: pool} : {}),
  });
  const wordSync = words.sync(scheduler.now());
  // Each game's pictures, read once: its placeholders (assets/manifest.json, 03 §3) and its role art under ART_DIR.
  const assets = new AssetCatalog(games.list(), log, config.artDir);
  // The dev tools are built only outside prod with DEV_FAKE_PLAYERS on (the first of two guards): fake players, and the
  // owner's 🎭, 矛盾 and 🔮 (16) — their preferences, their lobby card's 🧪, their board's 矛盾 and roles.
  const devOn = config.appEnv !== 'prod' && config.devFakePlayers;
  const devOwner = devOn ? config.ownerTelegramId : undefined;
  const devPrefs = devOn
    ? new DevPrefs({...(opts.devPrefsFile ? {file: opts.devPrefsFile} : {}), log})
    : undefined;
  // The services refer to each other through these late-bound hooks: the outbox reports a 403 to the tables, the
  // runner reports ends to the tables and every dispatch to the dev tools.
  let tables: TableService | undefined;
  let dev: DevTools | undefined;
  let ai: AiPlayers | undefined;
  // The AI service (N6b), each call's outcome kept, and the AI profiles it offers, cached for the lobby's 🤖 menu.
  const aiClient = opts.aiClient
    ? new TrackedAiClient(opts.aiClient, () => scheduler.now())
    : undefined;
  const aiProfiles = aiClient
    ? new AiProfiles({
        client: aiClient,
        appEnv: config.appEnv,
        log,
        now: () => scheduler.now(),
        timeoutMs: config.aiTimeoutMs,
      })
    : undefined;
  const outbox = new Outbox({
    ui: store.ui,
    log,
    maxCallsPerSec: config.outboxMaxCallsPerSec,
    onBlocked: (chatId) => tables?.onBlocked(chatId),
    ...opts.outbox,
  });
  const runner = new GameRunner({
    assets,
    store,
    games,
    outbox,
    scheduler,
    log,
    defaultLang: config.defaultLang,
    tz: config.tz,
    ...(opts.seed ? {seed: opts.seed} : {}),
    ...(opts.introMs === undefined ? {} : {introMs: opts.introMs}),
    ...(opts.outro === undefined ? {} : {outro: opts.outro}),
    onOutroDone: (tableId, chatId) => tables?.outroDone(tableId, chatId),
    onGameEnded: (end) => tables?.onGameEnded(end),
    onAfterDispatch: (gameId) => {
      dev?.onAfterDispatch(gameId);
      ai?.afterDispatch(gameId);
    },
    onAiNews: (gameId, seat, news) => ai?.news(gameId, seat, news),
    onAiEnded: (gameId, end) => ai?.ended(gameId, end),
    content: {wordPair: words.source},
    prepare: {wordPair: words.prepare},
    ...(devOwner === undefined || !devPrefs
      ? {}
      : {devOwner, devSight: () => devPrefs.sight(devOwner)}),
  });
  tables = new TableService({
    config,
    store,
    games,
    outbox,
    runner,
    scheduler,
    log,
    ...(opts.code ? {code: opts.code} : {}),
    ...(opts.shuffle ? {shuffle: opts.shuffle} : {}),
    ...(devPrefs && devOwner !== undefined ? {dev: {owner: devOwner, prefs: devPrefs}} : {}),
    words,
    // What a setting may need of the bot (a field's `needs`): `llm`, 誰是臥底's custom theme, with the local LLMs.
    capabilities: new Set(opts.wordLlm ? ['llm'] : []),
    onAiTalk: (gameId, seat, news, person) => ai?.heard(gameId, seat, news, person),
    ...(aiProfiles
      ? {
          ai: {
            profiles: aiProfiles,
            maxSeats: config.aiMaxSeats,
            enabled: () => ai?.enabled ?? false,
          },
        }
      : {}),
  });
  dev = devOn
    ? new DevTools({
        store,
        runner,
        tables,
        outbox,
        scheduler,
        log,
        ...(opts.fakeDelay ? {delay: opts.fakeDelay} : {}),
      })
    : undefined;
  // AI players (N6b) with an AI service: asked after every dispatch, outside any handler, their moves played as a
  // person's would be.
  ai =
    aiClient && aiProfiles
      ? new AiPlayers({
          store,
          runner,
          client: aiClient,
          profiles: aiProfiles,
          maxSeats: config.aiMaxSeats,
          scheduler,
          log,
          timeoutMs: config.aiTimeoutMs,
          maxConcurrent: config.aiMaxConcurrent,
          thinkMs: config.aiThinkMs,
          say: (tableId, seat, text, channel) =>
            tables?.aiSay(tableId, seat, text, channel) ?? false,
          ...(opts.aiDebounceMs === undefined ? {} : {debounceMs: opts.aiDebounceMs}),
        })
      : undefined;
  const stats = new StatsService({store, games, outbox});
  const backups = opts.backupDir
    ? new Backups({
        store,
        dir: opts.backupDir,
        keepDays: config.backupKeepDays,
        tz: config.tz,
        log,
      })
    : undefined;
  const admin = new Admin({
    store,
    games,
    tables,
    outbox,
    backups,
    log,
    now: () => scheduler.now(),
    build: `${opts.build ?? 'dev'} (${config.appEnv})`,
    startedAt: opts.startedAt ?? scheduler.now(),
    tz: config.tz,
    backupKeepDays: config.backupKeepDays,
    wordLlm: opts.wordLlm,
    pool,
    ai,
  });
  const app = new BoardlessApp({
    config,
    store,
    outbox,
    runner,
    tables,
    stats,
    admin,
    dev,
    log,
    now: () => scheduler.now(),
  });
  return {
    config,
    store,
    metrics: new Metrics(),
    games,
    assets,
    scheduler,
    outbox,
    runner,
    tables,
    stats,
    backups,
    dev,
    words,
    wordSync,
    pool,
    ai,
    app,
  };
}
