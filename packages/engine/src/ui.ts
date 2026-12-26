import {clipText} from './phone.js';
import type {Lang, Mode, Seat} from './types.js';

/** A span of a message's text, in UTF-16 code units — how Telegram measures entity offsets (and `String.length`). */
export interface TextRange {
  offset: number;
  length: number;
}

/** A button colour (Bot API 9.4): green, red or blue. Every coloured button also says what it does in words. */
export type ButtonStyle = 'success' | 'danger' | 'primary';

/**
 * One button. A game's UI uses `option` (one of the options of the prompt it is drawing; the runtime turns it into
 * step-checked callback data). The bot's own messages also use `data` (raw callback data), `copyText` and `url`.
 *
 * **No grey (`disabled`) buttons** (Q20, decided 2026-10-06): Telegram Web shows a message with one as "This message
 * is currently not supported" (P5's live check). A button that can't do anything yet — ✅ before a pick — is a plain
 * one whose press the game refuses with a popup that says why ("先選一位").
 */
export type UiButton = {label: string; style?: ButtonStyle} & (
  {option: string} | {data: string} | {copyText: string} | {url: string}
);

/**
 * A message as the bot means it, before any transport touches it (03 §3): Telegram renders it, the transcripts print it,
 * the tests compare it. Plain text — no Markdown, no parse mode, so a nickname never needs escaping.
 */
/**
 * A picture with a message (the text is its caption, ≤ 1024 characters): a game names it by `asset` — an id in its
 * `assets/manifest.json` — and the runtime fills in `file`, the image on disk (PNG or JPEG). `spoiler` blurs it until
 * tapped; it stays open after that, like a text spoiler, so a secret picture is deleted again soon (the role picture).
 */
export interface UiPhoto {
  asset: string;
  file?: string;
  spoiler?: boolean;
}

export interface UiMessage {
  text: string;
  /** A picture, the text its caption: sent, never edited (03 §3, game images). */
  photo?: UiPhoto;
  /** Spans blurred until tapped (role names, words): Telegram spoiler entities, no parse mode needed. */
  spoilers?: TextRange[];
  /** Rows of buttons under the message. */
  buttons?: UiButton[][];
  /** No notification sound: only your turn, results and game over buzz a phone (02 §6). */
  silent?: boolean;
  /** Can't be forwarded or saved (`protect_content`): role cards and words (S5). */
  protect?: boolean;
  /**
   * The runtime adds the 👁 button under it: the secret this message refers to (a role, what the Lady showed, the
   * evil team) is shown in the seat's popup, which closes again — never in the text, where a spoiler once tapped
   * stays open on a phone (the friends' game, 2026-10-04).
   */
  peek?: boolean;
  /**
   * An announcement that the game's card (`GameUi.card`) says as well: people who play on a card aren't sent it, an AI
   * seat, which has no card, still gets it as news.
   */
  onCard?: boolean;
}

/**
 * Builds a message's text and its spoiler spans together, so the offsets can't drift from the text:
 * `new TextBuilder().add('你的身分：').spoiler('梅林').build({protect: true})`.
 */
export class TextBuilder {
  private text = '';
  private readonly spoilers: TextRange[] = [];

  add(text: string): this {
    this.text += text;
    return this;
  }

  /** A line of text followed by a newline (just the newline without an argument). */
  line(text = ''): this {
    this.text += `${text}\n`;
    return this;
  }

  spoiler(text: string): this {
    if (text.length > 0) this.spoilers.push({offset: this.text.length, length: text.length});
    this.text += text;
    return this;
  }

  build(extra: Omit<UiMessage, 'text' | 'spoilers'> = {}): UiMessage {
    // A trailing newline is never meaningful in a chat message.
    const text = this.text.replace(/\n+$/, '');
    const spoilers = this.spoilers
      .filter((s) => s.offset < text.length)
      .map((s) => ({offset: s.offset, length: Math.min(s.length, text.length - s.offset)}));
    return {text, ...(spoilers.length ? {spoilers} : {}), ...extra};
  }
}

/** `pick(lang)('繁中', 'English')`: the copy pattern of every game's UI (03 §11). */
export const pick =
  (lang: Lang) =>
  (zh: string, en: string): string =>
    lang === 'en' ? en : zh;

/** A seat as the UI shows it: who sits there and in what state (04 §9: 🚪 left, 📵 unreachable). */
export interface SeatInfo {
  seat: Seat;
  name: string;
  host: boolean;
  /** A dev-only fake player (no Telegram user behind it). */
  fake: boolean;
  status: 'active' | 'left' | 'unreachable';
}

/** Everything a game's UI may know besides the view: the table it is drawn for, and who is looking. */
export interface RenderContext {
  lang: Lang;
  /** The table code (桌號). */
  code: string;
  mode: Mode;
  seats: readonly SeatInfo[];
  /** The seat this message is for; unset for a public rendering. */
  me?: Seat;
}

/** "3 號 小王" / "#3 Amy": seat first, then the name — numbers are what people say out loud (04 §13). */
export function seatLabel(seat: Seat, ctx: Pick<RenderContext, 'lang' | 'seats'>): string {
  const name = ctx.seats.find((s) => s.seat === seat)?.name;
  const number = ctx.lang === 'en' ? `#${seat}` : `${seat} 號`;
  return name ? `${number} ${name}` : number;
}

/** A name without the 🤖 or 🎲 in front of it: who is an AI or a fake player is said once, not on every line. */
export const bareName = (name: string): string => name.replace(/^(?:🤖|🎲) /u, '');

/** A name on a card is cut at this many full-width characters, so what is said beside it keeps its room. */
const CARD_NAME = 8;

/** "3 小安", and "1 你" for the reader: how a card and the talk name a seat (20261225's 03 §8). */
export function cardSeat(seat: Seat, ctx: Pick<RenderContext, 'lang' | 'seats' | 'me'>): string {
  if (seat === ctx.me) return `${seat} ${ctx.lang === 'en' ? 'you' : '你'}`;
  const name = ctx.seats.find((s) => s.seat === seat)?.name;
  return name ? `${seat} ${clipText(bareName(name), CARD_NAME)}` : String(seat);
}

/** The same on a button, where the app cuts what doesn't fit: the whole name. A mark goes before it. */
export function buttonSeat(seat: Seat, ctx: Pick<RenderContext, 'lang' | 'seats' | 'me'>): string {
  if (seat === ctx.me) return cardSeat(seat, ctx);
  const name = ctx.seats.find((s) => s.seat === seat)?.name;
  return name ? `${seat} ${bareName(name)}` : String(seat);
}

/** A seat's status marker for boards and lists: 🚪 left, 📵 unreachable, nothing when active. */
export function seatStatusMark(info: SeatInfo | undefined): string {
  if (!info) return '';
  if (info.status === 'left') return ' 🚪';
  if (info.status === 'unreachable') return ' 📵';
  return '';
}
