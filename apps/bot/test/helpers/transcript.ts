import type {UiButton, UiMessage} from '@boardless/engine';
import type {Caller} from '../../src/app/caller.js';
import {buildCore, type Core} from '../../src/app/core.js';
import {ManualScheduler} from '../../src/runtime/scheduler.js';
import {openStore, type Store} from '../../src/store/database.js';
import {langFor} from '../../src/copy/i18n.js';
import {MemoryTransport, type MemoryCall, type MemoryMessage} from '../../src/transport/memory.js';
import {AiStub, steady} from './ai-stub.js';
import {testConfig} from './config.js';

/** 2026-10-02 12:00 in Taipei: a script's clock. */
export const T0 = Date.UTC(2026, 9, 2, 4, 0);

/** A simulated player: one private chat with the bot. */
interface Player {
  /** 1…10: what `:as` takes. */
  n: number;
  id: number;
  name: string;
  /** Their Telegram client's language. */
  lang: string;
}

/** The scripts' players, with the names of the 04 mock-ups; Amy, Ken and Lulu use English clients. */
const PLAYERS: readonly Player[] = [
  {n: 1, id: 1001, name: '小明', lang: 'zh-hant'},
  {n: 2, id: 1002, name: '阿華', lang: 'zh-hant'},
  {n: 3, id: 1003, name: '小王', lang: 'zh-hant'},
  {n: 4, id: 1004, name: 'Amy', lang: 'en'},
  {n: 5, id: 1005, name: 'Ken', lang: 'en'},
  {n: 6, id: 1006, name: '小美', lang: 'zh-hant'},
  {n: 7, id: 1007, name: '大雄', lang: 'zh-hant'},
  {n: 8, id: 1008, name: 'Lulu', lang: 'en'},
  {n: 9, id: 1009, name: '阿土', lang: 'zh-hant'},
  {n: 10, id: 1010, name: 'Momo', lang: 'zh-hant'},
];

/**
 * The scripts' config: a dev bot without a token, player 1 its owner, the dev tools on, no LLM (the static word list
 * only), the outbox paced at 25 calls a second — the values the transcripts were recorded with.
 */
const CONFIG = testConfig({
  telegramBotToken: undefined,
  ownerTelegramId: PLAYERS[0]!.id,
  whitelistEnabled: true,
  outboxMaxCallsPerSec: 25,
});

/**
 * Play a golden transcript's script and return what it prints: each non-empty line echoed after a prompt naming the
 * current player, then every message, edit, pin and log line it set off. Fixed seeds, table codes and clock, so a
 * script prints the same every time. The meta-commands are in `test/transcripts/README.md`.
 */
export async function runScript(script: string): Promise<string> {
  const out: string[] = [];
  const session = new TranscriptSession((line) => out.push(line));
  for (const line of script.split(/\r?\n/)) {
    if (line.trim()) out.push(`${session.prompt()}${line}`);
    await session.line(line);
  }
  session.close();
  return `${out.join('\n')}\n`;
}

/**
 * Ten simulated players over the bot's own core (P1's multi-seat simulator, kept for the golden transcripts when the
 * console was retired in 0.2.0's N1): the same app router, tables, runtime and outbox, with the memory transport for
 * chats and a clock that only moves with `:wait`. Every message a player receives is printed as it arrives.
 */
class TranscriptSession {
  private core: Core;
  private readonly store: Store;
  private readonly transport = new MemoryTransport();
  private readonly scheduler = new ManualScheduler(T0);
  private current: Player = PLAYERS[0]!;
  private auto = false;
  /** Auto moves made, per game, seat and step (for games without their own autoplay: one per phase). */
  private readonly autoMoved = new Set<string>();
  private edits = true;
  private seeds = 0;
  private nextCode = 1000;
  /** The AI service a script asked for (`:ai`): the tests' stub. */
  private ai: AiStub | undefined;

  constructor(private readonly print: (line: string) => void) {
    this.store = openStore(':memory:');
    for (const p of PLAYERS) {
      this.store.users.seen({telegramId: p.id, firstName: p.name, languageCode: p.lang}, T0);
    }
    this.transport.onCall = (call, message) => this.show(call, message);
    this.core = this.build();
  }

  /** The prompt: who is typing. */
  prompt(): string {
    return `boardless[${this.current.n} ${this.current.name}]> `;
  }

  /** One line of the script. Resolves once everything it set off has happened. */
  async line(input: string): Promise<void> {
    const text = input.trim();
    if (!text || text.startsWith('#')) return;
    try {
      if (text.startsWith(':')) await this.meta(text);
      else {
        const id = this.transport.type(this.current.id, text);
        this.core.app.text(this.caller(this.current), text, id);
        await this.settle();
      }
    } catch (err) {
      this.print(`error: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  /** Stop the clock's timers (the end of a script). */
  close(): void {
    this.core.runner.stop();
    this.store.close();
  }

  private build(): Core {
    const core = buildCore(CONFIG, {
      store: this.store,
      scheduler: this.scheduler,
      log: (line) => this.print(`  · ${line}`),
      fakeDelay: () => 0,
      outbox: {now: () => this.scheduler.now(), sleep: () => Promise.resolve()},
      // The seeds the transcripts were recorded with, when they ran in the console: another name deals other roles.
      seed: () => `console-${++this.seeds}`,
      code: () => String(this.nextCode++),
      shuffle: <T>(items: readonly T[]) => [...items].reverse(),
      ...(this.ai ? {aiClient: this.ai, aiDebounceMs: 0} : {}),
    });
    core.tables.setBotUsername('BoardlessTestBot');
    core.outbox.attach(this.transport);
    return core;
  }

  private caller(p: Player): Caller {
    const {user} = this.store.users.seen(
      {telegramId: p.id, firstName: p.name, languageCode: p.lang},
      this.scheduler.now(),
    );
    return {
      user,
      lang: langFor(user.lang, user.language_code, CONFIG.defaultLang),
      owner: user.telegram_id === CONFIG.ownerTelegramId,
    };
  }

  private player(ref: string | undefined): Player | undefined {
    if (ref === undefined) return this.current;
    const n = Number(ref);
    return PLAYERS.find((p) => p.n === n || p.name === ref);
  }

  /** Deliver everything, run what is due, let the auto players move — until nothing happens. */
  private async settle(): Promise<void> {
    for (let round = 0; round < 500; round++) {
      await this.core.outbox.drain();
      // The stub AI service's answers: resolved promises, whose handlers run before the next macrotask.
      if (this.ai) await new Promise((resolve) => setImmediate(resolve));
      const ran = this.scheduler.runDue();
      const moved = this.auto ? this.autoMoves() : 0;
      if (ran === 0 && moved === 0) {
        await this.core.outbox.drain();
        return;
      }
    }
    this.print('(stopped after 500 rounds: something keeps moving)');
  }

  /**
   * Every simulated player but the current one makes the move their seat is waiting for: the game's own `autoplay`
   * (which knows when a seat is done), else one random option per phase.
   */
  private autoMoves(): number {
    let moved = 0;
    for (const table of this.store.tables.open()) {
      const gameId = this.core.runner.gameOf(table.id);
      if (gameId === undefined) continue;
      for (const seat of this.core.runner.waiting(gameId)) {
        const row = this.store.seats.get(table.id, seat);
        if (!row || row.kind !== 'human' || row.user_id === this.current.id) continue;
        const once = `${gameId}:${seat}:${table.step}`;
        if (!this.core.runner.hasAutoplay(gameId) && this.autoMoved.has(once)) continue;
        this.autoMoved.add(once);
        if (this.core.runner.autoplay(gameId, seat, 0, this.scheduler.now()) === 'acted')
          moved += 1;
      }
    }
    return moved;
  }

  private async meta(text: string): Promise<void> {
    const [cmd, ...args] = text.split(/\s+/);
    switch (cmd) {
      case ':as': {
        const p = this.player(args[0]);
        if (!p) return this.print('usage: :as <1-10|name>');
        this.current = p;
        return this.print(`now ${p.n} ${p.name}`);
      }
      case ':new': {
        const [game, count] = args;
        if (!game) return this.print('usage: :new <game> [players]');
        await this.line(`/new ${game}`);
        const code = this.tableOf(this.current)?.code;
        if (!code) return;
        return this.join(code, Math.max(0, Number(count ?? 1) - 1));
      }
      case ':join': {
        const [code, count] = args;
        if (!code) return this.print('usage: :join <code> [players]');
        return this.join(code, Number(count ?? 1));
      }
      case ':tap':
        // A label may have spaces in it (`:tap 2 阿華`): everything after the command is the reference.
        return this.tap(text.slice(cmd.length).trim() || undefined);
      case ':auto':
        this.auto = args[0] === undefined ? !this.auto : args[0] === 'on';
        this.print(`auto ${this.auto ? 'on: everyone but you plays their turns' : 'off'}`);
        return this.settle();
      case ':edits':
        this.edits = args[0] === undefined ? !this.edits : args[0] === 'on';
        return this.print(`edits ${this.edits ? 'printed in full' : 'one line each'}`);
      case ':views':
        return this.views();
      case ':wait': {
        const seconds = Number(args[0]);
        if (!Number.isFinite(seconds) || seconds < 0) return this.print('usage: :wait <seconds>');
        if (this.ai) await this.step(seconds * 1000);
        else this.scheduler.advance(seconds * 1000);
        this.print(`(${seconds} s later)`);
        return this.settle();
      }
      case ':ai': {
        // An AI service for the script (N6b): the tests' stub as a steady player. The bot starts again with it, before
        // any table is open, and asks for its profiles as at boot.
        if (args[0] !== 'steady') return this.print('usage: :ai steady');
        if (this.store.tables.open().length > 0) return this.print(':ai comes before any table');
        this.ai = new AiStub();
        this.ai.answer = steady;
        this.core.runner.stop();
        this.core = this.build();
        this.print('(an AI service: the tests’ stub, a steady player)');
        await this.core.ai?.profiles.refresh();
        return this.settle();
      }
      case ':restart': {
        // The process dies: its timers, its game cache and anything still queued are gone. A new one starts on
        // the same database, and Telegram (the memory transport) still has every chat.
        this.print('(the bot restarts)');
        this.core.runner.stop();
        this.core = this.build();
        const {resumed, ended} = this.core.runner.recover(this.scheduler.now());
        this.core.tables.recover();
        await this.settle();
        return this.print(`(recovered: ${resumed} game(s) resumed, ${ended} ended)`);
      }
      default:
        this.print(`unknown meta-command ${cmd ?? ''}: see test/transcripts/README.md`);
    }
  }

  /**
   * Time passes timer by timer, each settled (with an AI service): an answer that comes on the way is there before
   * the next timer, as in the bot, and its think time counts from when it was asked.
   */
  private async step(ms: number): Promise<void> {
    const until = this.scheduler.now() + ms;
    for (;;) {
      await this.settle();
      const next = this.scheduler.nextAt();
      if (next === undefined || next > until) break;
      this.scheduler.advance(next - this.scheduler.now());
    }
    this.scheduler.advance(until - this.scheduler.now());
  }

  private async join(code: string, count: number): Promise<void> {
    const who = this.current;
    for (const p of PLAYERS) {
      if (count <= 0) break;
      if (p.id === who.id || this.tableOf(p)) continue;
      this.current = p;
      await this.line(`/join ${code}`);
      count -= 1;
    }
    this.current = who;
  }

  private tableOf(p: Player) {
    const id = this.store.users.get(p.id)?.active_table_id;
    return id == null ? undefined : this.store.tables.get(id);
  }

  /**
   * `:tap 3` (button 3 of the newest message with buttons), `:tap 12.3` (button 3 of message #12), or `:tap 開始`
   * (the newest button whose label contains the text).
   */
  private async tap(ref: string | undefined): Promise<void> {
    if (!ref) return this.print('usage: :tap <n> | <message>.<n> | <label>');
    const newestFirst = [...this.transport.messages(this.current.id)].reverse();
    const buttons = (x: MemoryMessage) => (x.message.buttons ?? []).flat();
    let target: MemoryMessage | undefined;
    let button: UiButton | undefined;
    const m = /^(?:(\d+)\.)?(\d+)$/.exec(ref);
    if (m) {
      target = m[1]
        ? newestFirst.find((x) => x.id === Number(m[1]))
        : newestFirst.find((x) => buttons(x).some((b) => 'data' in b));
      button = target ? buttons(target)[Number(m[2]) - 1] : undefined;
    } else {
      target = newestFirst.find((x) => buttons(x).some((b) => b.label.includes(ref)));
      button = target ? buttons(target).find((b) => b.label.includes(ref)) : undefined;
    }
    if (!target || !button) return this.print('no such button');
    if (!('data' in button)) {
      const what =
        'copyText' in button
          ? `copies ${button.copyText}`
          : 'url' in button
            ? `opens ${button.url}`
            : 'does nothing';
      return this.print(`  (${button.label} ${what})`);
    }
    const answer = this.core.app.press(this.caller(this.current), button.data, target.id);
    if (answer.text) this.print(`  💬 ${answer.alert ? 'popup' : 'toast'}: ${answer.text}`);
    await this.settle();
  }

  private views(): void {
    const table = this.tableOf(this.current);
    if (!table) return this.print('(not at a table)');
    const boards = this.core.runner.boards(table.id, 'zh');
    if (boards.length === 0) return this.print('(no game is being played at this table)');
    for (const {seat, text} of boards) {
      this.print(`── seat ${seat}`);
      for (const line of text.split('\n')) this.print(`  │ ${line}`);
    }
  }

  /** Every call the transport made, as the chat's owner would see it. */
  private show(call: MemoryCall, message: MemoryMessage): void {
    const p = PLAYERS.find((x) => x.id === call.chatId);
    const who = p ? `[${p.n} ${p.name}]` : `[${call.chatId}]`;
    switch (call.method) {
      case 'send':
        return this.printMessage(
          `${who} 📨 #${message.id}${flags(message.message)}`,
          message.message,
        );
      case 'edit':
        if (this.edits) return this.printMessage(`${who} ✏️ #${message.id}`, message.message);
        return this.print(`${who} ✏️ #${message.id}: ${message.message.text.split('\n')[0]}`);
      case 'pin':
        return this.print(`${who} 📌 #${message.id}`);
      case 'unpin':
        return this.print(`${who} unpinned #${message.id}`);
      case 'delete':
        return this.print(`${who} 🗑 ${message.typed ? message.message.text : `#${message.id}`}`);
    }
  }

  private printMessage(head: string, message: UiMessage): void {
    this.print(head);
    // A picture by its asset id (the file path differs per machine: the transcripts must not).
    if (message.photo) {
      this.print(`  │ 🖼 ${message.photo.asset}${message.photo.spoiler ? ' (blurred)' : ''}`);
    }
    for (const line of withSpoilers(message).split('\n')) this.print(`  │ ${line}`);
    let n = 0;
    for (const row of message.buttons ?? []) {
      this.print(`  │ ${row.map((b) => `[${++n} ${label(b)}]`).join(' ')}`);
    }
  }
}

/** 🔕 silent, 🔒 protected: what the transport sends besides the text. */
function flags(m: UiMessage): string {
  return (m.silent ? ' 🔕' : '') + (m.protect ? ' 🔒' : '');
}

/** The text with its spoilers marked ‖like this‖. */
function withSpoilers(m: UiMessage): string {
  let text = m.text;
  for (const s of [...(m.spoilers ?? [])].sort((a, b) => b.offset - a.offset)) {
    text = `${text.slice(0, s.offset)}‖${text.slice(s.offset, s.offset + s.length)}‖${text.slice(s.offset + s.length)}`;
  }
  return text;
}

function label(b: UiButton): string {
  if ('copyText' in b) return `${b.label} ⧉`;
  if ('url' in b) return `${b.label} ↗`;
  return b.label;
}
