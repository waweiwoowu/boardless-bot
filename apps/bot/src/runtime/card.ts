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

/** What a card shows in place of the game: its record (📜), the ⋯ page, or a question asked there. */
export type CardPage = 'record' | 'more' | 'end' | 'skip' | 'leave';

/** The card's text in blocks, with a blank line between them. */
interface Blocks {
  title: string;
  table: readonly string[];
  /** The advice, and the line with whom the game waits for and until when. */
  tail: readonly string[];
}

/**
 * The one live message a person plays a game on (20261225's 03), for a game that draws one (`GameUi.card`): the game's
 * part, whom it waits for, the deadline, the options and the last row — 👁, 📜, ⋯ — composed here for every game alike,
 * and never taller than a phone's screen. Its pages (📜, ⋯ and the questions asked there) replace the text or the
 * options in place; nothing of a game is ever asked in a message of its own.
 *
 * **Sent again or edited** (03 §3): a question that newly opens for a player comes as a new card, with a buzz — or, at an
 * online table, in place when they tapped or typed within {@link JUST_HERE_MS} (Q8). Everything else edits it, silently.
 * That it stays the chat's last message is the outbox's rule.
 */
export class CardView {
  constructor(private readonly rt: Runtime) {}

  private get o(): RunnerOptions {
    return this.rt.o;
  }

  /** The page each chat has open, by `gameId:chatId` (in memory: a restart shows the game). */
  private readonly pages = new Map<string, CardPage>();

  /** Whether this game is played on a card. */
  on(live: LiveGame): boolean {
    return live.def.ui.card !== undefined;
  }

  // --- when ------------------------------------------------------------------------------------------------------

  /** A chat's game begins (after its role card): what an earlier game left pinned goes, then the talk and the card. */
  begin(live: LiveGame, ctx: TableContext, a: Audience, notes: readonly UiMessage[] = []): void {
    this.o.outbox.retire(this.rt.slot(ctx, a, 'board'), null);
    this.rt.talk.open(live, ctx, a);
    for (const message of notes) this.o.outbox.send(a.chatId, message);
    this.show(live, ctx, a, {again: true, buzz: this.asks(live, ctx, a, live.state).size > 0});
  }

  /** What a dispatch changed on a chat's card. `by`: the seat that acted, whose own tap comes before the others'. */
  effects(
    live: LiveGame,
    before: {state: unknown; phase: string},
    ctx: TableContext,
    a: Audience,
    by: Seat | undefined,
  ): void {
    const renewed = before.phase !== live.phase;
    const asked = renewed ? new Set<string>() : this.asks(live, ctx, a, before.state);
    const isNew = [...this.asks(live, ctx, a, live.state)].some((key) => !asked.has(key));
    const key = this.key(live, a.chatId);
    // A new question is never behind a page; ⏭️'s question is about the phase it was asked in.
    if (isNew || (renewed && this.pages.get(key) === 'skip')) this.pages.delete(key);
    if (!isNew) return this.show(live, ctx, a, {pace: a.seat !== by});
    if (ctx.table.mode === 'online' && this.justHere(a.chatId)) return this.show(live, ctx, a);
    this.show(live, ctx, a, {again: true, buzz: true});
  }

  /** The card again, at the bottom: with a buzz (🔔, the reminder halfway) or without (`/table`). */
  again(live: LiveGame, ctx: TableContext, a: Audience, buzz: boolean): void {
    this.pages.delete(this.key(live, a.chatId));
    this.show(live, ctx, a, {again: true, buzz});
  }

  /**
   * One chat brought in line with the state: its card edited, or — another game's or seat's, or none (a restart between
   * the old card and the new one) — sent, with what a build without cards may have left there closed.
   */
  catchUp(live: LiveGame, ctx: TableContext, a: Audience, recovered: boolean): void {
    const row = this.o.store.ui.live(a.chatId, ctx.table.id, 'card');
    if (row && row.game_id === live.game.id && row.seat_no === a.seat) {
      return this.show(live, ctx, a, {recovered});
    }
    this.o.outbox.retire(this.rt.slot(ctx, a, 'board'), null);
    for (const r of this.o.store.ui.liveOfTable(ctx.table.id, a.chatId)) {
      if (r.kind === 'prompt') {
        this.o.outbox.remove(this.rt.slot(ctx, a, 'prompt', r.prompt_key ?? ''));
      }
    }
    this.o.outbox.retireKind(a.chatId, ctx.table.id, 'section');
    const buzz = this.asks(live, ctx, a, live.state).size > 0;
    this.show(live, ctx, a, {again: true, buzz, recovered});
  }

  /**
   * A page of the card opens (📜, ⋯, a question), or with null the game is back. False when the chat has no card: a game
   * without one, or a chat still on its role card.
   */
  turn(tableId: number, chatId: number, page: CardPage | null): boolean {
    const live = this.rt.liveAt(tableId);
    if (!live || !this.on(live)) return false;
    const ctx = tableContext(this.o.store, tableId, this.o.defaultLang);
    const a = ctx.audience.find((x) => x.chatId === chatId);
    if (!a || this.rt.intro.held(live, a)) return false;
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
    return ui.card!(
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
    const copy = tableCopy(a.lang);
    const prompts = live.def.module.prompts(live.state, a.seat);
    const card = this.gameCard(live, ctx, a);
    const question = this.question(live, ctx, a, copy);
    const page = question ? undefined : this.pages.get(this.key(live, a.chatId));
    const foot = this.foot(live, ctx, card, prompts, copy);
    const advice = card.advice ? [card.advice] : [];
    // Laid out for the game's own page, so 📜 leaves the options where they are.
    const width = columns(
      {title: card.title, table: card.table ?? [], tail: [...advice, ...(foot ? [foot] : [])]},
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
      ...(question || page === 'record' ? [] : advice),
      ...(foot ? [foot] : []),
    ];
    if (page === 'record') {
      return {text: this.record(live, ctx, a, card.title, tail), buttons: rows};
    }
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
    switch (this.pages.get(this.key(live, a.chatId))) {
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
   * The host's 🔔 and ⏭️ stay all phase while whom the game waits for is a secret (the board's rule, F2).
   */
  private moreRows(live: LiveGame, ctx: TableContext, a: Audience, copy: TableCopy): UiButton[][] {
    const {module} = live.def;
    const waiting =
      this.rt.runner.awaited(live.game.id).length > 0 || Boolean(module.waitSecret?.(live.state));
    const claim = !a.host && hostIdle(ctx.hostSeenAt, this.o.scheduler.now());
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
      [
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

  private host(ctx: TableContext, label: string, arg: string, style?: 'danger'): UiButton {
    return {
      label,
      ...(style ? {style} : {}),
      data: encodeCallback({ns: 'h', code: ctx.table.code, step: ctx.table.step, arg}),
    };
  }

  /**
   * The last line: the seat's own part, whom the game waits for, until when. The numbers of who is missing change while
   * a question is open, so they never make the longest line, which sets the buttons' width (03 §4): then a count.
   */
  private foot(
    live: LiveGame,
    ctx: TableContext,
    card: GameCard,
    prompts: readonly Prompt<unknown>[],
    copy: TableCopy,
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
    const line = (waits: string | undefined) =>
      [card.mine, waits, clock].filter((x) => x !== undefined).join('　');
    const missing = card.waits ?? [];
    if (missing.length === 0) return line(undefined);
    const count = line(copy.cardWaitsCount(missing.length));
    if (missing.length > NAMED) return count;
    const named = line(copy.cardWaits(missing));
    const longest = Math.max(...[card.title, ...(card.table ?? [])].map(textWidth));
    return textWidth(named) <= Math.min(longest, LINE_WIDTH) ? named : count;
  }

  /** 📜: the game's record so far, from the seat's view, between what is asked and the last line. */
  private record(
    live: LiveGame,
    ctx: TableContext,
    a: Audience,
    title: string,
    tail: readonly string[],
  ): string {
    const view = live.def.module.view(live.state, {seat: a.seat});
    const text = live.def.ui.history!(view, this.rt.rc(ctx, a))
      .map((m) => m.text)
      .join('\n\n');
    const room = MESSAGE_MAX - title.length - tail.join('\n').length;
    const record = text.length > room ? `…\n${text.slice(2 - room)}` : text;
    return [title, record, ...(tail.length ? [tail.join('\n')] : [])].join('\n\n');
  }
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
