import {cardSeat, type Lang} from '@boardless/engine';
import {tableCopy} from '../tables/copy.js';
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
}

/** One chat's talk in one game. */
interface ChatTalk {
  /** The lines of the message being written. */
  lines: string[];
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
 * An online game's table talk, for a game with a card (20261225's 03 §5): one message per chat above the card, a line per
 * thing said, the newest at the bottom, the reader's own among them. **In memory only**: table talk is never stored or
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
  open(live: LiveGame, ctx: TableContext, a: Audience): void {
    if (ctx.table.mode !== 'online') return;
    this.write(live, ctx, a, this.of(live, ctx, a));
  }

  /** Something was said: a line for everyone the game lets hear it, and for whoever said it. */
  hear(live: LiveGame, ctx: TableContext, from: number, text: string, route: TalkRoute): void {
    const said = oneLine(text);
    for (const a of ctx.audience) {
      const own = a.seat === from;
      if (!own && !route.to.includes(a.seat)) continue;
      const icon = route.channel === 'table' ? '' : `${route.label(a.lang).split(' ')[0]} `;
      const colon = a.lang === 'en' ? ': ' : '：';
      const line = `${icon}${cardSeat(from, this.rt.rc(ctx, a))}${colon}${said}`;
      this.add(live, ctx, a, line, own);
    }
  }

  /**
   * The bot's short answer to what a chat typed, as the talk's last line (`undefined` takes it back). False where there
   * is no talk to put it in: in person, or a chat still on its role card.
   */
  answer(live: LiveGame, ctx: TableContext, a: Audience, text: string | undefined): boolean {
    if (ctx.table.mode !== 'online' || this.rt.intro.held(live, a)) return false;
    const talk = this.of(live, ctx, a);
    if (talk.answer === text) return true;
    if (text === undefined) delete talk.answer;
    else talk.answer = text;
    this.write(live, ctx, a, talk);
    return true;
  }

  forget(gameId: number): void {
    for (const key of [...this.talks.keys()]) {
      if (key.startsWith(`${gameId}:`)) this.talks.delete(key);
    }
  }

  private add(live: LiveGame, ctx: TableContext, a: Audience, line: string, own: boolean): void {
    const talk = this.of(live, ctx, a);
    if (own) delete talk.answer;
    const chapter = this.rt.card.gameCard(live, ctx, a).chapter;
    const lines = [...(chapter !== talk.chapter && chapter ? [`— ${chapter} —`] : []), line];
    if (chapter === undefined) delete talk.chapter;
    else talk.chapter = chapter;
    const full = [this.text(ctx, a, talk), ...lines].join('\n').length > TALK_MAX;
    if (full) {
      talk.lines = lines;
      talk.further = true;
      talk.sent = false;
    } else {
      talk.lines.push(...lines);
    }
    // A chat still on its role card reads it when its game begins.
    if (this.rt.intro.held(live, a)) return;
    this.write(live, ctx, a, talk, !own);
  }

  /** A chat's talk; the first time, or after a restart, one that begins now. */
  private of(live: LiveGame, ctx: TableContext, a: Audience): ChatTalk {
    const key = `${live.game.id}:${a.chatId}`;
    let talk = this.talks.get(key);
    if (!talk) {
      const {chapter} = this.rt.card.gameCard(live, ctx, a);
      talk = {lines: [], further: false, sent: false, ...(chapter === undefined ? {} : {chapter})};
      this.talks.set(key, talk);
    }
    return talk;
  }

  private write(
    live: LiveGame,
    ctx: TableContext,
    a: Audience,
    talk: ChatTalk,
    pace = false,
  ): void {
    this.o.outbox.show(
      this.rt.slot(ctx, a, 'talk'),
      {text: this.text(ctx, a, talk), silent: true},
      {track: this.rt.track(live, a, ctx.table.step), fresh: !talk.sent, pace},
    );
    talk.sent = true;
  }

  private text(ctx: TableContext, a: Audience, talk: ChatTalk): string {
    const copy = tableCopy(a.lang);
    const head = talk.further ? copy.talkFurther() : copy.onlineTalk(ctx.ai.length > 0);
    const lines = [...talk.lines, ...(talk.answer === undefined ? [] : [talk.answer])];
    return lines.length > 0 ? `${head}\n\n${lines.join('\n')}` : head;
  }
}
