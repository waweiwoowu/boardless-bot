import {cardSeat, type GameEvent, type Lang} from '@boardless/engine';
import {tableCopy} from '../tables/copy.js';
import type {GameRow} from '../store/games.js';
import type {Audience, TableContext} from './context.js';
import type {LiveGame, RunnerOptions, Runtime} from './live.js';

/** A talk's message is full at this many characters (Telegram's limit is 4,096): the next line starts another. */
const TALK_MAX = 4_000;

/** What was typed as one line: a new line in it could pass for something the bot or somebody else said. */
export const oneLine = (text: string): string => text.replace(/\s+/gu, ' ').trim();

/** Who hears a line, and the name of the channel it is said on. */
export interface TalkRoute {
  to: readonly number[];
  channel: string;
  label: (lang: Lang) => string;
  /** Gone from the talk once the phase it was said in is over (what the werewolves say at night). */
  passing?: boolean;
}

/** One line of a talk: something said, or the heading of the part of the game that begins (`chapter`). */
interface Line {
  text: string;
  /** The part of the game it belongs to. */
  chapter?: string;
  heading?: true;
  passing?: true;
}

/** One chat's talk in one game. */
interface ChatTalk {
  /** The lines of the message being written. */
  lines: Line[];
  /** Whether an earlier message is full, and this one goes on. */
  further: boolean;
  /** Whether this message is in the chat: the first time it is sent, whatever message a restart left there. */
  sent: boolean;
  /** The bot's last short answer to something typed: the last line, until the next one or the chat's own next words. */
  answer?: string;
  /** The part of the game the last line belongs to. */
  chapter?: string;
}

/**
 * An online game's table talk (20261225's 03 §5): one message per chat above the card, a line per
 * thing said, the newest at the bottom, the reader's own among them; what the wolves say at night goes at dawn. It goes on
 * after the game, above the result, for as long as a chat is on it. **In memory only**: table talk is never stored or
 * logged (04 §8), so after a restart the old message stays as it is and the next line starts a new one.
 */
export class TalkLog {
  constructor(private readonly rt: Runtime) {}

  private get o(): RunnerOptions {
    return this.rt.o;
  }

  /** By `gameId:chatId`. */
  private readonly talks = new Map<string, ChatTalk>();

  /** The game begins for a chat: its talk is there before the card, so that the first line said moves nothing. */
  open(game: GameRow, ctx: TableContext, a: Audience): void {
    if (ctx.table.mode !== 'online') return;
    this.write(game, ctx, a, this.of(game, a));
  }

  /** A phase begins: from here on the bot knows who says something in it. */
  begin(live: LiveGame): void {
    live.spoken ??= new Map();
    // The same phase again is the same turn, going on (a speech after a knight's duel).
    if (!live.spoken.has(live.phase)) live.spoken.set(live.phase, new Set());
  }

  /**
   * The turns to speak that these events ended without a word: a line each, under the part of the game they were in.
   * Nothing of a turn that began before a restart: what was said in it is forgotten.
   */
  silent(
    live: LiveGame,
    before: {state: unknown; phase: string},
    events: readonly GameEvent[],
    ctx: TableContext,
  ): void {
    const {module} = live.def;
    const spoken = live.spoken?.get(before.phase);
    if (ctx.table.mode !== 'online' || !module.turnEnded || !spoken) return;
    let state = before.state;
    for (const event of events) {
      const seat = module.turnEnded(state, event);
      state = module.evolve(state, event);
      if (seat === undefined || spoken.has(seat)) continue;
      for (const a of ctx.audience) {
        const who = cardSeat(seat, this.rt.rc(ctx, a));
        const chapter = this.rt.card.gameCard({...live, ...before}, ctx, a).chapter;
        this.add(live.game, ctx, a, tableCopy(a.lang).saidNothing(who), {chapter});
      }
    }
  }

  /** Something was said during the game: a line for everyone it lets hear it, and for whoever said it. */
  hear(live: LiveGame, ctx: TableContext, from: number, text: string, route: TalkRoute): void {
    const {game} = live;
    live.spoken?.get(live.phase)?.add(from);
    for (const a of ctx.audience) {
      if (a.seat !== from && !route.to.includes(a.seat)) continue;
      // An icon marks what not everyone hears (👻, 🐺, 😈); what the whole table hears is just said.
      const all = route.to.length >= game.player_count - 1;
      const icon = all ? '' : `${route.label(a.lang).split(' ')[0]} `;
      this.say(game, ctx, a, {from, text, icon, passing: route.passing ?? false});
    }
  }

  /** One line for one chat: what a seat said. After the game everyone on its result hears everyone. */
  say(
    game: GameRow,
    ctx: TableContext,
    a: Audience,
    said: {from: number; text: string; icon?: string; passing?: boolean},
  ): void {
    const who = `${said.icon ?? ''}${cardSeat(said.from, this.rt.rc(ctx, a))}`;
    const line = `${who}${a.lang === 'en' ? ': ' : '：'}${oneLine(said.text)}`;
    this.add(game, ctx, a, line, {
      chapter: this.chapter(game, ctx, a),
      own: a.seat === said.from,
      passing: said.passing ?? false,
    });
  }

  /** The part of the game a chat is in, or after it. */
  private chapter(game: GameRow, ctx: TableContext, a: Audience): string | undefined {
    const live = this.rt.live.get(game.id);
    return live ? this.rt.card.gameCard(live, ctx, a).chapter : tableCopy(a.lang).talkAfter();
  }

  /** A phase is over: what was said for it alone goes, with a heading left without a line. */
  pass(game: GameRow, ctx: TableContext, a: Audience): void {
    const talk = this.talks.get(`${game.id}:${a.chatId}`);
    if (!talk?.lines.some((x) => x.passing)) return;
    const kept = talk.lines.filter((x) => !x.passing);
    talk.lines = kept.filter((x, i) => !x.heading || (kept[i + 1] && !kept[i + 1]!.heading));
    const chapter = talk.lines.at(-1)?.chapter;
    if (chapter === undefined) delete talk.chapter;
    else talk.chapter = chapter;
    this.write(game, ctx, a, talk, true);
  }

  /**
   * The bot's short answer to what a chat typed, as the talk's last line (`undefined` takes it back). False where there
   * is no talk to put it in: in person.
   */
  answer(game: GameRow, ctx: TableContext, a: Audience, text: string | undefined): boolean {
    if (ctx.table.mode !== 'online') return false;
    const talk = this.of(game, a);
    if (talk.answer === text) return true;
    if (text === undefined) delete talk.answer;
    else talk.answer = text;
    this.write(game, ctx, a, talk);
    return true;
  }

  /** A game's talk is over, in every chat or in one: its message stays, and nothing more is written there. */
  forget(gameId: number, chatId?: number): void {
    if (chatId !== undefined) this.talks.delete(`${gameId}:${chatId}`);
    else {
      for (const key of [...this.talks.keys()]) {
        if (key.startsWith(`${gameId}:`)) this.talks.delete(key);
      }
    }
  }

  private add(
    game: GameRow,
    ctx: TableContext,
    a: Audience,
    text: string,
    {
      chapter,
      own = false,
      passing = false,
    }: {chapter: string | undefined; own?: boolean; passing?: boolean},
  ): void {
    const talk = this.of(game, a);
    if (own) delete talk.answer;
    const part = chapter === undefined ? {} : {chapter};
    const line: Line = {text, ...part, ...(passing ? {passing} : {})};
    const headed: Line[] = [
      ...(chapter ? [{text: `— ${chapter} —`, heading: true as const, ...part}] : []),
      line,
    ];
    const lines = chapter === talk.chapter ? [line] : headed;
    if (chapter === undefined) delete talk.chapter;
    else talk.chapter = chapter;
    const full =
      [this.text(game, ctx, a, talk), ...lines.map((x) => x.text)].join('\n').length > TALK_MAX;
    if (full) {
      // Another message says again which part of the game it goes on with.
      talk.lines = headed;
      talk.further = true;
      talk.sent = false;
    } else {
      talk.lines.push(...lines);
    }
    this.write(game, ctx, a, talk, !own);
  }

  /** A chat's talk; the first time, or after a restart, one that begins now. */
  private of(game: GameRow, a: Audience): ChatTalk {
    const key = `${game.id}:${a.chatId}`;
    let talk = this.talks.get(key);
    if (!talk) {
      talk = {lines: [], further: false, sent: false};
      this.talks.set(key, talk);
    }
    return talk;
  }

  private write(game: GameRow, ctx: TableContext, a: Audience, talk: ChatTalk, pace = false): void {
    this.o.outbox.show(
      this.rt.slot(ctx, a, 'talk'),
      {text: this.text(game, ctx, a, talk), silent: true},
      {track: this.rt.track({game}, a, ctx.table.step), fresh: !talk.sent, pace},
    );
    talk.sent = true;
  }

  private text(game: GameRow, ctx: TableContext, a: Audience, talk: ChatTalk): string {
    const copy = tableCopy(a.lang);
    const ai = ctx.ai.length > 0;
    // Who reads what is typed in this game; after it, everyone does.
    const note = this.rt.live.get(game.id)?.def.ui.talkNote?.(a.lang);
    const head = talk.further
      ? copy.talkFurther()
      : note === undefined
        ? copy.onlineTalk(ai)
        : [note, ...(ai ? [copy.talkReadByAi()] : [])].join('\n');
    const lines = [
      // A blank line sets a part of the game off from the one before.
      ...talk.lines.map((x, i) => (x.heading && i > 0 ? `\n${x.text}` : x.text)),
      ...(talk.answer === undefined ? [] : [talk.answer]),
    ];
    return lines.length > 0 ? `${head}\n\n${lines.join('\n')}` : head;
  }
}
