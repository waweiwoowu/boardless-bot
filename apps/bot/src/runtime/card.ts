import {
  isOpen,
  LINE_WIDTH,
  clipText,
  linesAbove,
  textLines,
  textWidth,
  type GameCard,
  type Prompt,
  type Seat,
  type UiButton,
  type UiMessage,
} from '@boardless/engine';
import {tableCopy, type TableCopy} from '../tables/copy.js';
import {inRows} from '../tables/layout.js';
import {encodeCallback, RESERVED_NS} from '../transport/callback.js';
import {hostIdle, tableContext, type Audience, type TableContext} from './context.js';
import type {LiveGame, RunnerOptions, Runtime} from './live.js';

/** Online, whoever tapped or typed this recently is looking at the chat: a new question comes without a buzz (Q8). */
export const JUST_HERE_MS = 30_000;
/** Up to this many missing players are named by number; more are counted. */
const NAMED = 3;
/** A record that would pass Telegram's 4,096 characters keeps its latest part. */
const MESSAGE_MAX = 4_000;

/**
 * What a card shows in place of the game: its first page (`start.ts`), its record (📜), the ⋯ page, or a question asked
 * there (🚪 of a seat that left).
 */
export type CardPage = 'start' | 'record' | 'more' | 'end' | 'skip' | 'leave' | `out${number}`;

/** The card's text in blocks, with a blank line between them. */
interface Blocks {
  title: string;
  table: readonly string[];
  /** The advice, and the line with whom the game waits for and until when. */
  tail: readonly string[];
}

/**
 * The one live message a person plays a game on (20261225's 03): the game's part (`GameUi.card`), whom it waits for, the deadline, the options and the last row — 👁, 📜, ⋯ — composed here for every game alike,
 * and never taller than a phone's screen. Its pages (📜, ⋯ and the questions asked there) replace the text or the
 * options in place; nothing of a game is ever asked in a message of its own.
 *
 * **Sent again or edited** (03 §3): a question that newly opens for a player comes as a new card, with a buzz — or, at an
 * online table, in place when they tapped or typed within {@link JUST_HERE_MS} (Q8). Everything else edits it, silently.
 * That it stays the chat's last message is the outbox's rule. **While whom the game waits for is a secret, no phone rings
 * alone in person** ({@link alike}): everyone's does, or nobody's.
 */
export class CardView {
  constructor(private readonly rt: Runtime) {}

  private get o(): RunnerOptions {
    return this.rt.o;
  }

  /** The page each chat has open, by `gameId:chatId` (in memory: a restart shows the game). */
  private readonly pages = new Map<string, CardPage>();

  // --- when ------------------------------------------------------------------------------------------------------

  /** A chat's game begins: the talk, then the card, on its first page while the game has one. */
  begin(live: LiveGame, ctx: TableContext, a: Audience): void {
    this.rt.talk.open(live, ctx, a);
    if (this.rt.start.on(live.game.id)) this.pages.set(this.key(live, a.chatId), 'start');
    const buzz = !this.starting(live, a) && this.asks(live, ctx, a, live.state).size > 0;
    this.show(live, ctx, a, {again: true, buzz});
  }

  /** Whether a chat is still on its game's first page. */
  private starting(live: LiveGame, a: Audience): boolean {
    return this.pages.get(this.key(live, a.chatId)) === 'start';
  }

  /** ▶️ on the first page, or words typed at it: the game, in the same message. Nothing on any other page. */
  ready(live: LiveGame, ctx: TableContext, a: Audience): void {
    if (!this.starting(live, a)) return;
    this.pages.delete(this.key(live, a.chatId));
    this.show(live, ctx, a);
  }

  /** The first page's time is up: whoever is still on it gets the game, and whoever it asks something hears of it. */
  startsNow(gameId: number): void {
    const live = this.rt.live.get(gameId);
    if (!live) return;
    const ctx = tableContext(this.o.store, live.game.table_id, this.o.defaultLang);
    const alike = this.alike(live, ctx);
    for (const a of ctx.audience) {
      if (!this.starting(live, a)) continue;
      this.pages.delete(this.key(live, a.chatId));
      const called = alike
        ? this.rings(live, ctx, a)
        : this.asks(live, ctx, a, live.state).size > 0;
      if (called) this.call(live, ctx, a);
      else this.show(live, ctx, a);
    }
  }

  /** A question this chat hasn't seen: the card again, with a buzz, or in place for whoever is looking at it (Q8). */
  private call(live: LiveGame, ctx: TableContext, a: Audience): void {
    if (ctx.table.mode === 'online' && this.justHere(a.chatId)) return this.show(live, ctx, a);
    this.show(live, ctx, a, {again: true, buzz: true});
  }

  /**
   * What a dispatch changed on a chat's card. `by`: the seat that acted, whose own tap comes before the others'; `called`:
   * the game announced something that the card says (`UiMessage.onCard`).
   */
  effects(
    live: LiveGame,
    before: {state: unknown; phase: string},
    ctx: TableContext,
    a: Audience,
    {by, called}: {by: Seat | undefined; called: boolean},
  ): void {
    const renewed = before.phase !== live.phase;
    const asked = renewed ? new Set<string>() : this.asks(live, ctx, a, before.state);
    const secret = Boolean(live.def.module.waitSecret?.(live.state));
    // A phase whose awaited seats are a secret begins alike for everyone in the game, whoever it asks: in person, where a
    // phone is heard (狼人殺's nightfall). Online, for whoever it asks and whomever it calls (阿瓦隆's assassination).
    const begins =
      renewed && secret && (ctx.table.mode === 'in_person' ? this.rings(live, ctx, a) : called);
    const isNew = begins || [...this.asks(live, ctx, a, live.state)].some((key) => !asked.has(key));
    const key = this.key(live, a.chatId);
    // The first page stays until ▶️ or its time is up: a fast player hurries nobody past their role.
    const waits = this.starting(live, a) || !isNew;
    // A new question is behind no other page; ⏭️'s question is about the phase it was asked in.
    if (!waits || (renewed && this.pages.get(key) === 'skip')) this.pages.delete(key);
    if (waits) return this.show(live, ctx, a, {pace: a.seat !== by});
    // Later in that phase a question is one seat's alone (the call passed on by an Assassin who left): without a sound.
    if (!begins && this.alike(live, ctx)) return this.show(live, ctx, a);
    this.call(live, ctx, a);
  }

  /** Whether one phone ringing alone would tell the table whom the game waits for: in person, while that is a secret. */
  alike(live: LiveGame, ctx: TableContext): boolean {
    return ctx.table.mode === 'in_person' && Boolean(live.def.module.waitSecret?.(live.state));
  }

  /** Whether this phone rings with everyone's: not that of a seat the whole table knows to be out of the game. */
  rings(live: LiveGame, ctx: TableContext, a: Audience): boolean {
    return !this.gameCard(live, ctx, a).out;
  }

  /** The card again, at the bottom: with a buzz (🔔, the reminder halfway) or without (`/table`). */
  again(live: LiveGame, ctx: TableContext, a: Audience, buzz: boolean): void {
    this.pages.delete(this.key(live, a.chatId));
    this.show(live, ctx, a, {again: true, buzz});
  }

  /**
   * One chat brought in line with the state: its card edited, or — another game's or seat's, or none (a restart between
   * the old card and the new one) — sent; and what an older build left there is closed.
   */
  catchUp(live: LiveGame, ctx: TableContext, a: Audience, recovered: boolean): void {
    this.closeOlder(ctx, a);
    const row = this.o.store.ui.live(a.chatId, ctx.table.id, 'card');
    if (row && row.game_id === live.game.id && row.seat_no === a.seat) {
      return this.show(live, ctx, a, {recovered});
    }
    const buzz = this.asks(live, ctx, a, live.state).size > 0 && !this.alike(live, ctx);
    this.show(live, ctx, a, {again: true, buzz, recovered});
  }

  /**
   * What an older build left in a chat of its game: the role card and the prompts are deleted, the lobby card, the board
   * and the sections stay as text.
   */
  closeOlder(ctx: TableContext, a: Audience): void {
    for (const row of this.o.store.ui.liveOfTable(ctx.table.id, a.chatId)) {
      if (row.kind === 'card' || row.kind === 'talk') continue;
      const slot = this.rt.slot(ctx, a, row.kind, row.prompt_key ?? undefined);
      if (row.kind === 'prompt' || row.kind === 'role') this.o.outbox.remove(slot);
      else this.o.outbox.retire(slot, null);
    }
  }

  /** A page of the card opens (📜, ⋯, a question), or with null the game is back. False: no game, so no card. */
  turn(tableId: number, chatId: number, page: CardPage | null): boolean {
    const live = this.rt.liveAt(tableId);
    if (!live) return false;
    const ctx = tableContext(this.o.store, tableId, this.o.defaultLang);
    const a = ctx.audience.find((x) => x.chatId === chatId);
    if (!a) return false;
    if (page === null) this.pages.delete(this.key(live, chatId));
    else this.pages.set(this.key(live, chatId), page);
    this.show(live, ctx, a);
    return true;
  }

  /** The game is over for a chat: its card goes, its talk stays as it is. */
  end(ctx: TableContext, a: Audience): void {
    this.o.outbox.remove(this.rt.slot(ctx, a, 'card'));
    this.o.outbox.retireKind(a.chatId, ctx.table.id, 'talk');
  }

  forget(gameId: number): void {
    for (const key of [...this.pages.keys()]) {
      if (key.startsWith(`${gameId}:`)) this.pages.delete(key);
    }
  }

  show(
    live: LiveGame,
    ctx: TableContext,
    a: Audience,
    opts: {again?: boolean; buzz?: boolean; pace?: boolean; recovered?: boolean} = {},
  ): void {
    const card = this.draw(live, ctx, a, {recovered: opts.recovered ?? false});
    this.o.outbox.show(this.rt.slot(ctx, a, 'card'), opts.buzz ? card : {...card, silent: true}, {
      track: this.rt.track(live, a, ctx.table.step),
      fresh: opts.again ?? false,
      pace: opts.pace ?? false,
    });
  }

  /** The seat's questions in a state that ring a phone: open, and not marked silent by the game. */
  private asks(live: LiveGame, ctx: TableContext, a: Audience, state: unknown): Set<string> {
    const {module, ui} = live.def;
    const open = module.prompts(state, a.seat).filter((p) => isOpen(p));
    if (open.length === 0) return new Set();
    const rc = this.rt.rc(ctx, a);
    const view = module.view(state, {seat: a.seat});
    return new Set(open.filter((p) => !ui.prompt(p, view, rc).silent).map((p) => p.key));
  }

  private justHere(chatId: number): boolean {
    const at = this.o.store.users.get(chatId)?.last_seen_at;
    return at != null && this.o.scheduler.now() - at < JUST_HERE_MS;
  }

  private key(live: LiveGame, chatId: number): string {
    return `${live.game.id}:${chatId}`;
  }

  // --- what ------------------------------------------------------------------------------------------------------

  /** The game's part of a seat's card, from its view and prompts alone (S1). */
  gameCard(live: LiveGame, ctx: TableContext, a: Audience): GameCard {
    const {module, ui} = live.def;
    return ui.card(
      module.view(live.state, {seat: a.seat}),
      module.prompts(live.state, a.seat),
      this.rt.rc(ctx, a),
    );
  }

  /** The whole card as this chat has it now. */
  draw(
    live: LiveGame,
    ctx: TableContext,
    a: Audience,
    opts: {recovered?: boolean} = {},
  ): UiMessage {
    if (this.starting(live, a)) {
      const rows = this.rt.start.rows(live, ctx, a);
      return {
        text: fit({...this.rt.start.text(live, ctx, a), tail: []}, rows.length),
        buttons: rows,
      };
    }
    const copy = tableCopy(a.lang);
    const prompts = live.def.module.prompts(live.state, a.seat);
    const card = this.gameCard(live, ctx, a);
    const question = this.question(live, ctx, a, copy);
    const page = question ? undefined : this.pages.get(this.key(live, a.chatId));
    const record = page === 'record' ? this.record(live, ctx, a) : undefined;
    const own = this.foot(live, ctx, card, prompts, copy, card.table ?? []);
    const foot =
      record === undefined ? own : this.foot(live, ctx, card, prompts, copy, record.split('\n'));
    const advice = card.advice ? [card.advice] : [];
    // Laid out for the game's own page, so 📜 leaves the options where they are, and always with a last line: 狼人殺's
    // clock stops once its night is answered, over buttons that stay.
    const width = columns(
      {title: card.title, table: card.table ?? [], tail: [...advice, own || '⏰']},
      card.choices?.length ?? 0,
      (card.rows?.length ?? 0) + 1,
    );
    const rows = [
      ...(question
        ? [
            [this.host(ctx, question.yes, question.arg, 'danger')],
            [this.host(ctx, copy.cancelButton(), 'cb')],
          ]
        : page === 'more'
          ? this.moreRows(live, ctx, a, copy)
          : this.optionRows(ctx, card, prompts, width)),
      this.lastRow(live, ctx, copy, page, question !== undefined),
    ];
    const tail = [
      ...(opts.recovered ? [copy.recovered()] : []),
      ...(question || record !== undefined ? [] : advice),
      ...(foot ? [foot] : []),
    ];
    if (record !== undefined) return {text: onRecord(card.title, record, tail), buttons: rows};
    const sight = page === 'more' ? this.rt.dev.sightLines(live, ctx, a) : '';
    const blocks = {
      title: card.title,
      table: question ? [question.text] : (card.table ?? []),
      tail,
    };
    return {text: fit(blocks, rows.length) + sight, buttons: rows};
  }

  /** What a question page asks, and its ✅: undefined on any other page, and once there is nothing left to skip. */
  private question(
    live: LiveGame,
    ctx: TableContext,
    a: Audience,
    copy: TableCopy,
  ): {text: string; yes: string; arg: string} | undefined {
    const page = this.pages.get(this.key(live, a.chatId));
    if (page?.startsWith('out')) {
      const seat = Number(page.slice('out'.length));
      if (!a.host || !this.rt.runner.removable(ctx.table.id).includes(seat)) return undefined;
      const text = copy.confirmRemove(copy.seat(seat, this.nameOf(ctx, seat)));
      return {text, yes: copy.confirmRemoveButton(), arg: `outyes${seat}`};
    }
    switch (page) {
      case 'end':
        return {text: copy.confirmEndGame(), yes: copy.confirmEndButton(), arg: 'endyes'};
      case 'leave':
        return {text: copy.confirmLeave(), yes: copy.confirmLeaveButton(), arg: 'leaveyes'};
      case 'skip': {
        const text = this.rt.runner.skipText(ctx.table.id, a.chatId, a.lang);
        return text ? {text, yes: copy.confirmSkipButton(), arg: 'skipyes'} : undefined;
      }
      default:
        return undefined;
    }
  }

  /** The game's options, each bound to its prompt at this step: a press is looked up there, never trusted. */
  private optionRows(
    ctx: TableContext,
    card: GameCard,
    prompts: readonly Prompt<unknown>[],
    width: number,
  ): UiButton[][] {
    return [...inRows(card.choices ?? [], width), ...(card.rows ?? [])].map((row) =>
      row.map(({label, style, prompt: key, option}): UiButton => {
        const prompt = prompts.find((p) => p.key === key);
        if (!prompt)
          throw new Error(`the card has a button of a prompt that isn't there: "${key}"`);
        if (RESERVED_NS.includes(prompt.ns)) {
          throw new Error(`prompt "${key}" uses the bot's own callback namespace "${prompt.ns}"`);
        }
        return {
          label,
          ...(style ? {style} : {}),
          data: encodeCallback({
            ns: prompt.ns,
            code: ctx.table.code,
            step: ctx.table.step,
            arg: option,
          }),
        };
      }),
    );
  }

  /** The same on every card: 👁, 📜 (✓ while it is open) and ⋯, or the way back from it. */
  private lastRow(
    live: LiveGame,
    ctx: TableContext,
    copy: TableCopy,
    page: CardPage | undefined,
    asking: boolean,
  ): UiButton[] {
    const {ui} = live.def;
    const open = page === 'record';
    return [
      ...(ui.peek
        ? [
            {
              label: copy.cardPeekButton(),
              data: encodeCallback({
                ns: 'pk',
                code: ctx.table.code,
                step: live.game.start_step,
                arg: '',
              }),
            },
          ]
        : []),
      ...(ui.history ? [this.host(ctx, copy.cardRecordButton(open), open ? 'sec' : 'rec')] : []),
      page === 'more' || asking
        ? this.host(ctx, copy.backButton(), 'cb')
        : this.host(ctx, copy.cardMoreButton(), 'cm'),
    ];
  }

  /**
   * ⋯: what is used once a game. 🚪 and 🏁 stand where their question has 取消, so a double tap never answers it.
   * The host's 🔔 and ⏭️ stay all phase while whom the game waits for is a secret: their coming and going would tell the
   * host who still has a move to make (the review before P6, F2).
   */
  private moreRows(live: LiveGame, ctx: TableContext, a: Audience, copy: TableCopy): UiButton[][] {
    const {module} = live.def;
    const waiting =
      this.rt.runner.awaited(live.game.id).length > 0 || Boolean(module.waitSecret?.(live.state));
    const claim = !a.host && hostIdle(ctx.hostSeenAt, this.o.scheduler.now());
    // A seat that left, which the game lets the host take out (Q22: 狼人殺's, while it is alive).
    const out = a.host ? this.rt.runner.removable(ctx.table.id) : [];
    return [
      ...this.rt.dev.stanceRow(live, ctx, a),
      ...(a.host && waiting
        ? [
            [
              this.host(ctx, copy.remindButton(), 'remind'),
              ...(module.skip ? [this.host(ctx, copy.cardSkipButton(), 'skip')] : []),
            ],
          ]
        : []),
      ...(claim ? [[this.host(ctx, copy.claimButton(), 'claim')]] : []),
      ...out.map((seat) => [
        this.host(
          ctx,
          copy.removeSeatButton(copy.seat(seat, this.nameOf(ctx, seat))),
          `out${seat}`,
        ),
      ]),
      [
        ...this.rt.start.picture(live, ctx, a),
        {
          label: copy.rulesButton(),
          data: encodeCallback({ns: 'r', code: '0', step: 0, arg: module.id}),
        },
      ],
      [
        this.host(ctx, copy.leaveButton(), 'leave'),
        ...(a.host ? [this.host(ctx, copy.endGameButton(), 'end')] : []),
      ],
    ];
  }

  private nameOf(ctx: TableContext, seat: Seat): string {
    return ctx.infos.find((i) => i.seat === seat)?.name ?? '';
  }

  private host(ctx: TableContext, label: string, arg: string, style?: 'danger'): UiButton {
    return {
      label,
      ...(style ? {style} : {}),
      data: encodeCallback({ns: 'h', code: ctx.table.code, step: ctx.table.step, arg}),
    };
  }

  /**
   * The last line: the seat's own part, whom the game waits for, until when. Who is missing and the countdown change
   * while a question is open, so they never make the longest line, which sets the buttons' width (03 §4): the numbers
   * become a count, and the seat's own part gets a line of its own above a card's short ones.
   */
  private foot(
    live: LiveGame,
    ctx: TableContext,
    card: GameCard,
    prompts: readonly Prompt<unknown>[],
    copy: TableCopy,
    /** What stands between the title and it. */
    above: readonly string[],
  ): string {
    const timed = prompts
      .filter((p) => isOpen(p))
      .map((p) => this.rt.deadlines.shown(live, p.key, ctx.table.step))
      .find((x) => x !== undefined);
    const clock = !timed
      ? undefined
      : timed.left === undefined
        ? copy.cardClock(this.rt.clock(timed.at))
        : copy.cardCountdown(timed.left);
    const joined = (...parts: (string | undefined)[]) =>
      parts.filter((x) => x !== undefined).join('　');
    const longest = Math.min(LINE_WIDTH, Math.max(...[card.title, ...above].map(textWidth)));
    // As wide as it gets while the question is open: everyone still missing, and the clock before its countdown.
    const widest = joined(
      card.mine,
      card.waits && copy.cardWaitsCount(ctx.infos.length),
      timed && copy.cardClock(this.rt.clock(timed.at)),
    );
    const apart = card.mine !== undefined && textWidth(widest) > longest;
    const line = (waits?: string) =>
      apart
        ? [card.mine, joined(waits, clock)].filter((x) => x !== '').join('\n')
        : joined(card.mine, waits, clock);
    const missing = card.waits ?? [];
    if (missing.length === 0) return line();
    const named = line(copy.cardWaits(missing));
    const fits = missing.length <= NAMED && named.split('\n').every((x) => textWidth(x) <= longest);
    return fits ? named : line(copy.cardWaitsCount(missing.length));
  }

  /** 📜: the game's record so far, from the seat's view. */
  private record(live: LiveGame, ctx: TableContext, a: Audience): string {
    const view = live.def.module.view(live.state, {seat: a.seat});
    return live.def.ui.history!(view, this.rt.rc(ctx, a))
      .map((m) => m.text)
      .join('\n\n');
  }
}

/** The record between what is asked and the last line: its latest part, when a message can't hold it all. */
function onRecord(title: string, text: string, tail: readonly string[]): string {
  const room = MESSAGE_MAX - title.length - tail.join('\n').length;
  const record = text.length > room ? `…\n${text.slice(2 - room)}` : text;
  return [title, record, ...(tail.length ? [tail.join('\n')] : [])].join('\n\n');
}

/**
 * How many choices stand in a row above `others` more rows of buttons: two, so each is half the screen wide, while the
 * card still says everything; three while every line of its table is still there, long ones cut; else four. From what the
 * card says and nothing else, which doesn't change while its question is open.
 */
export function columns({title, table, tail}: Blocks, choices: number, others: number): number {
  const lines = (width: number) => linesAbove(Math.ceil(choices / width) + others);
  const around = [title, ...tail].reduce((n, line) => n + textLines(line), 0);
  if (around + table.reduce((n, line) => n + textLines(line), 0) <= lines(2)) return 2;
  return around + table.length <= lines(3) ? 3 : 4;
}

/**
 * The blocks as one text that fits a phone's screen above `rows` rows of buttons: without its blank lines when that is
 * all it takes, else the table's long lines are cut, all to the same number of lines, then the blank lines go too. The
 * title and the tail are never cut.
 */
export function fit(blocks: Blocks, rows: number): string {
  const {title, table, tail} = blocks;
  const text = (lines: readonly string[], gap: string) =>
    [title, lines.join('\n'), tail.join('\n')].filter((x) => x !== '').join(gap);
  const most = linesAbove(rows);
  const fits = (x: string) => textLines(x) <= most;
  for (const gap of ['\n\n', '\n']) if (fits(text(table, gap))) return text(table, gap);
  const tallest = Math.max(1, ...table.map(textLines));
  for (const gap of ['\n\n', '\n']) {
    for (let cap = tallest; cap > 0; cap--) {
      const cut = text(
        table.map((line) => clipText(line, cap * LINE_WIDTH)),
        gap,
      );
      if (fits(cut)) return cut;
    }
  }
  // More lines than a screen has: a game whose card needs this says too much (its tests measure it).
  const room = most - textLines(text([], '\n'));
  return text(
    table.slice(0, Math.max(0, room)).map((l) => clipText(l, LINE_WIDTH)),
    '\n',
  );
}
