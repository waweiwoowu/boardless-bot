import type {UiButton, UiMessage} from '@boardless/engine';
import {
  buildCore,
  langFor,
  ManualScheduler,
  MemoryTransport,
  openStore,
  type BotConfig,
  type Caller,
  type Core,
  type MemoryCall,
  type MemoryMessage,
  type Store,
} from 'bot/lib';

/** A simulated player: one private chat with the bot. */
export interface Player {
  /** 1…10: what `:as` takes. */
  n: number;
  id: number;
  name: string;
  /** Their Telegram client's language. */
  lang: string;
}

/** The players of the console, with the names of the 04 mock-ups; Amy, Ken and Lulu use English clients. */
export const PLAYERS: readonly Player[] = [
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

export interface SessionOptions {
  /** The bot's config (dev). The console makes player 1 the owner and keeps the dev tools on. */
  config: BotConfig;
  /** Where every line of output goes. */
  print: (line: string) => void;
  /** The clock's start (epoch ms). It only moves with `:wait`. */
  start: number;
  /** Fixed seeds and table codes (1000, 1001, …): a scripted run is the same every time. */
  seeded: boolean;
}

export const HELP = [
  'meta-commands:',
  '  :as <n|name>          act as another player (1–10)',
  '  :new <game> [n]       the current player opens a table, players 2…n join it',
  '  :join <code> [n]      the next n players who are not seated join the table (default 1)',
  '  :tap <n> | <msg>.<n>  tap button n of your newest message with buttons (or of message #msg)',
  '  :tap <label>          tap the newest button whose label contains the text (spaces allowed)',
  '  :auto [on|off]        everyone but you plays their turns automatically',
  '  :views                every seat’s board at your table, fake players’ too',
  '  :chat [n|name]        the last messages of a chat (yours by default)',
  '  :wait <seconds>       let time pass (deadlines fire)',
  '  :sweep                run the idle sweep now',
  '  :restart              the bot restarts: open games are recovered from the database',
  '  :edits [on|off]       print edited messages in full (default on)',
  '  :help                 this help',
  '  :quit                 exit',
  'anything else is what the current player types: /new, /join 1000, 1, 開桌, /dev fake 4, …',
].join('\n');

/**
 * The multi-seat simulator (01 §4.14, 12 P1): ten simulated players over the bot's own core — the same app router,
 * tables, runtime and outbox, with the memory transport for chats and a clock that only moves when told. Every
 * message a player receives is printed as it arrives. A piped script runs unattended, which is how the golden
 * transcripts are made.
 */
export class ConsoleSession {
  private core: Core;
  private readonly store: Store;
  private readonly transport = new MemoryTransport();
  private readonly scheduler: ManualScheduler;
  private readonly config: BotConfig;
  private current: Player = PLAYERS[0]!;
  private auto = false;
  /** Auto moves made, per game, seat and step (for games without their own autoplay: one per phase). */
  private readonly autoMoved = new Set<string>();
  private edits = true;
  private seeds = 0;
  private nextCode = 1000;

  constructor(private readonly o: SessionOptions) {
    this.config = {...o.config, ownerTelegramId: PLAYERS[0]!.id, devFakePlayers: true};
    this.scheduler = new ManualScheduler(o.start);
    this.store = openStore(':memory:');
    for (const p of PLAYERS) {
      this.store.users.seen({telegramId: p.id, firstName: p.name, languageCode: p.lang}, o.start);
    }
    this.transport.onCall = (call, message) => this.show(call, message);
    this.core = this.build();
  }

  /** The prompt: who is typing. */
  prompt(): string {
    return `boardless[${this.current.n} ${this.current.name}]> `;
  }

  /** One line of input. Resolves once everything it set off has happened; 'quit' ends the session. */
  async line(input: string): Promise<'quit' | void> {
    const text = input.trim();
    if (!text || text.startsWith('#')) return;
    if (text === ':quit' || text === ':exit') return 'quit';
    try {
      if (text.startsWith(':')) await this.meta(text);
      else {
        this.core.app.text(this.caller(this.current), text);
        await this.settle();
      }
    } catch (err) {
      this.o.print(`error: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  /** Stop the clock's timers (end of a scripted run). */
  close(): void {
    this.core.runner.stop();
    this.store.close();
  }

  private build(): Core {
    const seeded = this.o.seeded;
    const core = buildCore(this.config, {
      store: this.store,
      scheduler: this.scheduler,
      log: (line) => this.o.print(`  · ${line}`),
      fakeDelay: () => 0,
      outbox: {now: () => this.scheduler.now(), sleep: () => Promise.resolve()},
      ...(seeded
        ? {
            seed: () => `console-${++this.seeds}`,
            code: () => String(this.nextCode++),
            shuffle: <T>(items: readonly T[]) => [...items].reverse(),
          }
        : {}),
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
      lang: langFor(user.lang, user.language_code, this.config.defaultLang),
      owner: user.telegram_id === this.config.ownerTelegramId,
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
      const ran = this.scheduler.runDue();
      const moved = this.auto ? this.autoMoves() : 0;
      if (ran === 0 && moved === 0) {
        await this.core.outbox.drain();
        return;
      }
    }
    this.o.print('(stopped after 500 rounds: something keeps moving)');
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
      case ':help':
        return this.o.print(HELP);
      case ':as': {
        const p = this.player(args[0]);
        if (!p) return this.o.print('usage: :as <1-10|name>');
        this.current = p;
        return this.o.print(`now ${p.n} ${p.name}`);
      }
      case ':new': {
        const [game, count] = args;
        if (!game) return this.o.print('usage: :new <game> [players]');
        await this.line(`/new ${game}`);
        const code = this.tableOf(this.current)?.code;
        if (!code) return;
        return this.join(code, Math.max(0, Number(count ?? 1) - 1));
      }
      case ':join': {
        const [code, count] = args;
        if (!code) return this.o.print('usage: :join <code> [players]');
        return this.join(code, Number(count ?? 1));
      }
      case ':tap':
        // A label may have spaces in it (`:tap 2 阿華`): everything after the command is the reference.
        return this.tap(text.slice(cmd.length).trim() || undefined);
      case ':auto':
        this.auto = args[0] === undefined ? !this.auto : args[0] === 'on';
        this.o.print(`auto ${this.auto ? 'on: everyone but you plays their turns' : 'off'}`);
        return this.settle();
      case ':edits':
        this.edits = args[0] === undefined ? !this.edits : args[0] === 'on';
        return this.o.print(`edits ${this.edits ? 'printed in full' : 'one line each'}`);
      case ':views':
        return this.views();
      case ':chat':
        return this.chat(this.player(args[0]));
      case ':wait': {
        const seconds = Number(args[0]);
        if (!Number.isFinite(seconds) || seconds < 0) return this.o.print('usage: :wait <seconds>');
        this.scheduler.advance(seconds * 1000);
        this.o.print(`(${seconds} s later)`);
        return this.settle();
      }
      case ':sweep': {
        const {closed} = this.core.tables.sweep();
        this.o.print(`(idle sweep: ${closed} table(s) closed)`);
        return this.settle();
      }
      case ':restart': {
        // The process dies: its timers, its game cache and anything still queued are gone. A new one starts on
        // the same database, and Telegram (the memory transport) still has every chat.
        this.o.print('(the bot restarts)');
        this.core.runner.stop();
        this.core = this.build();
        const {resumed, ended} = this.core.runner.recover(this.scheduler.now());
        await this.settle();
        return this.o.print(`(recovered: ${resumed} game(s) resumed, ${ended} ended)`);
      }
      default:
        this.o.print(`unknown meta-command ${cmd ?? ''}: try :help`);
    }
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
    if (!ref) return this.o.print('usage: :tap <n> | <message>.<n> | <label>');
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
    if (!target || !button) return this.o.print('no such button');
    if (!('data' in button)) {
      const what =
        'copyText' in button
          ? `copies ${button.copyText}`
          : 'url' in button
            ? `opens ${button.url}`
            : 'does nothing';
      return this.o.print(`  (${button.label} ${what})`);
    }
    const answer = this.core.app.press(this.caller(this.current), button.data, target.id);
    if (answer.text) this.o.print(`  💬 ${answer.alert ? 'popup' : 'toast'}: ${answer.text}`);
    await this.settle();
  }

  private views(): void {
    const table = this.tableOf(this.current);
    if (!table) return this.o.print('(not at a table)');
    const boards = this.core.runner.boards(table.id, 'zh');
    if (boards.length === 0) return this.o.print('(no game is being played at this table)');
    for (const {seat, text} of boards) {
      this.o.print(`── seat ${seat}`);
      for (const line of text.split('\n')) this.o.print(`  │ ${line}`);
    }
  }

  private chat(p: Player | undefined): void {
    if (!p) return this.o.print('usage: :chat [1-10|name]');
    const messages = this.transport.messages(p.id).slice(-8);
    this.o.print(`── the last ${messages.length} message(s) of ${p.n} ${p.name}`);
    for (const m of messages) this.printMessage(`#${m.id}${m.pinned ? ' 📌' : ''}`, m.message);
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
        return this.o.print(`${who} ✏️ #${message.id}: ${message.message.text.split('\n')[0]}`);
      case 'pin':
        return this.o.print(`${who} 📌 #${message.id}`);
      case 'unpin':
        return this.o.print(`${who} unpinned #${message.id}`);
      case 'delete':
        return this.o.print(`${who} 🗑 #${message.id}`);
    }
  }

  private printMessage(head: string, message: UiMessage): void {
    this.o.print(head);
    // A picture by its asset id (the file path differs per machine: the transcripts must not).
    if (message.photo) {
      this.o.print(`  │ 🖼 ${message.photo.asset}${message.photo.spoiler ? ' (blurred)' : ''}`);
    }
    for (const line of withSpoilers(message).split('\n')) this.o.print(`  │ ${line}`);
    let n = 0;
    for (const row of message.buttons ?? []) {
      this.o.print(`  │ ${row.map((b) => `[${++n} ${label(b)}]`).join(' ')}`);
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
  if ('disabled' in b) return `${b.label} ✕`;
  return b.label;
}
