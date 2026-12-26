import type {GameDef, UiButton} from '@boardless/engine';
import {toyGame} from '@boardless/engine/toy';
import type {Caller} from '../../src/app/caller.js';
import type {BotConfig} from '../../src/config.js';
import {buildCore} from '../../src/app/core.js';
import {ManualScheduler} from '../../src/runtime/scheduler.js';
import {openStore, type Store} from '../../src/store/database.js';
import {langFor} from '../../src/copy/i18n.js';
import {MemoryTransport, type MemoryMessage} from '../../src/transport/memory.js';
import type {WordLlm} from '../../src/words/pool.js';
import type {AiStub} from './ai-stub.js';
import {OWNER_ID, testConfig} from './config.js';

/** 2026-10-02 12:00 in Taipei. */
export const T0 = Date.UTC(2026, 9, 2, 4, 0);

export interface Person {
  id: number;
  name: string;
  lang: string;
}

/** The players of the tests, with the names of the 04 mock-ups. */
export const PEOPLE = {
  ming: {id: 101, name: '小明', lang: 'zh-hant'},
  hua: {id: 102, name: '阿華', lang: 'zh-hant'},
  wang: {id: 103, name: '小王', lang: 'zh-hant'},
  amy: {id: 104, name: 'Amy', lang: 'en'},
  ken: {id: 105, name: 'Ken', lang: 'en'},
  owner: {id: OWNER_ID, name: 'Owner', lang: 'zh-hant'},
} satisfies Record<string, Person>;

export interface WorldOptions {
  config?: Partial<BotConfig>;
  games?: readonly GameDef[];
  /** Table codes to hand out, in order (then 1000, 1001, …). */
  codes?: string[];
  /** A store to reuse: a second world on it is the bot after a restart. */
  store?: Store;
  scheduler?: ManualScheduler;
  /** The chats to reuse: Telegram keeps the messages across the bot's restarts. */
  transport?: MemoryTransport;
  /** Where backups go (a temp folder): none without it. */
  backupDir?: string;
  /** A new game's intro (the role card alone, ▶️), in ms: none by default, so a test plays from the start. */
  intro?: number;
  /** 誰是臥底's word generator (6b): a mock LLM — none by default, the static list only. */
  wordLlm?: WordLlm;
  /** The AI service (N6b): a stub — none by default, so no AI players. Asked without a debounce. */
  ai?: AiStub;
}

/**
 * The whole core — store, outbox, runner, tables, app, dev tools — over an in-memory database, the memory transport
 * and a hand-driven clock: what the bot runs, minus grammY. Seeds are fixed, fake players move without delay, an
 * online table's seats are "shuffled" by reversing them.
 */
export function world(opts: WorldOptions = {}) {
  const config = testConfig(opts.config);
  const store = opts.store ?? openStore(':memory:');
  const scheduler = opts.scheduler ?? new ManualScheduler(T0);
  const logs: string[] = [];
  const codes = [...(opts.codes ?? [])];
  let nextCode = 1000;
  let seeds = 0;
  const core = buildCore(config, {
    store,
    log: (line) => logs.push(line),
    scheduler,
    seed: () => `seed-${++seeds}`,
    code: () => codes.shift() ?? String(nextCode++),
    shuffle: (items) => [...items].reverse(),
    fakeDelay: () => 0,
    introMs: opts.intro ?? 0,
    games: opts.games ?? [toyGame as GameDef],
    outbox: {now: () => scheduler.now(), sleep: () => Promise.resolve()},
    ...(opts.backupDir ? {backupDir: opts.backupDir, build: '0.1.0+test'} : {}),
    ...(opts.wordLlm ? {wordLlm: opts.wordLlm} : {}),
    ...(opts.ai ? {aiClient: opts.ai, aiDebounceMs: 0} : {}),
  });
  const transport = opts.transport ?? new MemoryTransport();
  core.outbox.attach(transport);
  // As index.ts does at boot: the AI profiles, asked in the background (the first `settle` has them).
  void core.ai?.profiles.refresh();

  const seen = (who: Person) =>
    core.store.users.seen(
      {telegramId: who.id, firstName: who.name, languageCode: who.lang},
      scheduler.now(),
    );

  /** A caller as the middleware would build it, from the user's row as it is now. */
  const caller = (who: Person): Caller => {
    const {user} = seen(who);
    return {
      user,
      lang: langFor(user.lang, user.language_code, config.defaultLang),
      owner: user.telegram_id === config.ownerTelegramId,
    };
  };

  /** Run what is due (fake players, deadlines, AI seats) and deliver everything queued, until nothing moves. */
  const settle = async (): Promise<void> => {
    for (let i = 0; i < 200; i++) {
      await core.outbox.drain();
      // An AI seat's answer from the stub: a resolved promise, whose handlers run before the next macrotask.
      await new Promise((resolve) => setImmediate(resolve));
      if (scheduler.runDue() === 0) {
        await core.outbox.drain();
        return;
      }
    }
    throw new Error('settle: still moving after 200 rounds');
  };

  /** Someone types a text (a command or not). */
  const say = async (who: Person, text: string): Promise<void> => {
    core.app.text(caller(who), text, transport.type(who.id, text));
    await settle();
  };

  const buttonsOf = (m: MemoryMessage): UiButton[] => (m.message.buttons ?? []).flat();

  /** The newest button in someone's chat whose label contains `label` (or matches it). */
  const find = (who: Person, label: string | RegExp): {message: MemoryMessage; data: string} => {
    for (const m of [...transport.messages(who.id)].reverse()) {
      const b = buttonsOf(m).find((x) =>
        typeof label === 'string' ? x.label.includes(label) : label.test(x.label),
      );
      if (b && 'data' in b) return {message: m, data: b.data};
    }
    throw new Error(`no button "${String(label)}" in ${who.name}'s chat`);
  };

  /** Someone taps that button; returns the popup or toast the press got. */
  const tap = async (who: Person, label: string | RegExp) => {
    const {message, data} = find(who, label);
    const answer = core.app.press(caller(who), data, message.id);
    await settle();
    return answer;
  };

  /**
   * The host on ⚙️ moves a rule to its next value: `path` is its label, or "<its page> › <its label>" for one a page
   * down (and back to ⚙️).
   */
  const setRule = async (host: Person, path: string): Promise<void> => {
    const steps = path.split(' › ');
    for (const label of steps) await tap(host, label);
    if (steps.length > 1) await tap(host, '返回');
  };

  /** A press with raw data (a stale or forged button). */
  const pressData = async (who: Person, data: string) => {
    const answer = core.app.press(caller(who), data);
    await settle();
    return answer;
  };

  const texts = (who: Person) => transport.messages(who.id).map((m) => m.message.text);
  const last = (who: Person) => transport.last(who.id)?.message.text ?? '';
  const pinned = (who: Person) => transport.pinned(who.id).map((m) => m.message.text);
  /** The table the person sits at. */
  const tableOf = (who: Person) => {
    const id = core.store.users.get(who.id)?.active_table_id;
    return id == null ? undefined : core.store.tables.get(id);
  };

  /** Move the clock on, running what falls due (AI seats' answers included), then settle. */
  const advance = async (ms: number): Promise<void> => {
    const until = scheduler.now() + ms;
    // Step by step: an answer that arrives on the way sets a timer of its own inside the window.
    for (;;) {
      await settle();
      const next = scheduler.nextAt();
      if (next === undefined || next > until) break;
      scheduler.advance(next - scheduler.now());
    }
    scheduler.advance(until - scheduler.now());
    await settle();
  };

  return {
    ...core,
    config,
    advance,
    transport,
    scheduler,
    logs,
    caller,
    say,
    tap,
    setRule,
    find,
    pressData,
    settle,
    texts,
    last,
    pinned,
    tableOf,
    buttonsOf,
  };
}

export type World = ReturnType<typeof world>;

/** A toy table with these people seated (the first is the host), in the lobby. Returns its code. */
export async function lobby(w: World, people: readonly Person[]): Promise<string> {
  const [host, ...others] = people;
  await w.say(host!, '/new toy');
  const table = w.tableOf(host!)!;
  for (const p of others) await w.say(p, `/join ${table.code}`);
  return table.code;
}

/** A card's text without the line that says whose seat it is: all that differs between two seats' cards. */
export const withoutSeat = (text: string): string =>
  text.replace(/\n🪑 (你是 \d+ 號|You are #\d+)(?=\n|$)/, '');
