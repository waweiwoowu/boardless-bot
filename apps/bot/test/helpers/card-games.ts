import {createRng, LINE_WIDTH, type UiButton, type UiMessage} from '@boardless/engine';
import {expect} from 'vitest';
import {height, lines, SCREEN, width} from './phone.js';
import type {Person, World} from './world.js';

/**
 * Random games on a card through the whole core (20261225's 03 §4), for each game's own test: people who answer, talk,
 * open pages and let the time run out, and the checks every game's card must pass — {@link staysStill} and
 * {@link fitsTheScreen}.
 */

/** As if the bot had stopped after deleting these chats' cards, before it sent new ones. */
export async function loseCards(w: World, people: readonly Person[]): Promise<void> {
  for (const {id} of people) {
    const row = w.store.ui.live(id, w.store.users.get(id)!.active_table_id!, 'card')!;
    await w.transport.delete(id, row.message_id);
    w.store.ui.retire(id, row.message_id, w.scheduler.now());
  }
}

const NAMES = [
  '小明',
  '阿華',
  '小王',
  'Amy',
  'Ken',
  '小美',
  '大雄',
  'Lulu',
  '阿土',
  'Momo',
  '阿傑',
  'Nana',
];
/** The longest names /name takes. */
const LONG = ['一二三四五六七八九十一二三四五六', 'Maximiliana-Rose'];

export interface CardSetup {
  players: number;
  online: boolean;
  /** Names of sixteen characters. */
  long: boolean;
  /** What happens, drawn as it goes. */
  moves: number[];
}

/** One move of a seat that is asked something: `press` taps an option on its card. */
export interface Turn {
  w: World;
  who: Person;
  message: UiMessage;
  /** The options of the question on their card, as callback data. */
  options: string[];
  /** The number this move was drawn with, and which one it is. */
  n: number;
  i: number;
  press(data: string): Promise<void>;
}

/** How a game is drawn, seated and answered. */
export interface CardGame<S extends CardSetup> {
  /** The game's own callback namespaces. */
  ns: readonly string[];
  /** A game drawn from a seed: the same one every time. */
  setup(seed: string, over?: Partial<S>): S;
  /** The table, started. */
  table(s: S): Promise<{w: World; all: Person[]}>;
  answer(turn: Turn, s: S): Promise<void>;
  /**
   * The question a card asks, where its options outlive one: 狼人殺's night asks up to three over the same buttons, which
   * stay once all are answered (null). Between two questions, and after the last, only the rows must stay.
   */
  asks?(message: UiMessage): string | null;
  /** Who moves next, when the game would hardly move by itself with anyone at all. */
  who?(w: World, all: Person[], n: number): Person;
}

/** Runs a check over `count` drawn games; a failure names its seed. */
export async function drawn(count: number, check: (seed: string) => Promise<void>): Promise<void> {
  for (let i = 1; i <= count; i++) {
    try {
      await check(`card-${i}`);
    } catch (err) {
      throw new Error(`game card-${i}: ${err instanceof Error ? err.message : String(err)}`, {
        cause: err,
      });
    }
  }
}

export const drawMoves = (rng: ReturnType<typeof createRng>, least: number): number[] =>
  Array.from({length: least + rng.int(100)}, () => rng.int(1_000_000));

export function peopleOf(s: CardSetup): Person[] {
  return NAMES.slice(0, s.players).map((name, i) => ({
    id: 201 + i,
    name: s.long ? `${LONG[i % 2]!.slice(0, 14)}${i + 10}` : name,
    lang: i % 3 === 1 ? 'en' : 'zh-hant',
  }));
}

/** A card is the message whose last row is 👁, 📜 and ⋯ (or the way back from it). */
export const rowsOf = (m: UiMessage): UiButton[][] => (m.buttons ?? []) as UiButton[][];
export const isCard = (m: UiMessage): boolean =>
  /^(📜 (紀錄|Record))/.test(rowsOf(m).at(-1)?.[1]?.label ?? '');
const onRecord = (m: UiMessage): boolean => rowsOf(m).at(-1)![1]!.label.endsWith('✓');
/** The game's options on it: the buttons of the question it asks, each with the step it was asked at. */
export const optionsOf = (m: UiMessage, ns: readonly string[]): string[] =>
  rowsOf(m)
    .slice(0, -1)
    .flat()
    .flatMap((b) => ('data' in b && ns.includes(b.data.split(':')[0]!) ? [b.data] : []));
/** What must stay still: the lines, the buttons in each row, and the longest line, up to where a message wraps. */
const shape = (m: UiMessage) => ({
  lines: lines(m.text),
  rows: rowsOf(m).map((r) => r.length),
  width: Math.min(LINE_WIDTH, Math.max(...m.text.split('\n').map(width))),
});
export const playing = (w: World, all: Person[]): boolean =>
  w.runner.gameOf(w.tableOf(all[0]!)!.id) !== undefined;

/** Play the drawn moves; `after` sees every call the chats got, and who set it off (nobody: the clock). */
export async function playMoves<S extends CardSetup>(
  game: CardGame<S>,
  s: S,
  after: (w: World, all: Person[], from: number, by: Person | undefined) => void,
): Promise<void> {
  const {w, all} = await game.table(s);
  after(w, all, 0, undefined);
  for (const [i, n] of s.moves.entries()) {
    if (!playing(w, all)) break;
    const from = w.transport.calls.length;
    const who = game.who?.(w, all, n) ?? all[n % all.length]!;
    const card = w.transport.last(who.id)!;
    const options = optionsOf(card.message, game.ns);
    const press = async (data: string) => {
      w.app.press(w.caller(who), data, card.id);
      await w.settle();
    };
    const roll = Math.floor(n / 16) % 20;
    let by: Person | undefined = who;
    if (roll < 9 && options.length > 0) {
      await game.answer({w, who, message: card.message, options, n, i, press}, s);
    } else if (roll < 12) {
      const last = rowsOf(card.message).at(-1)!;
      const page = last[1 + (n % 2)]!;
      await press('data' in page ? page.data : '');
    } else if (roll < 14) {
      await w.say(who, `我覺得第 ${n % 12} 個怪怪的`);
    } else {
      by = undefined;
      await w.advance(1 + (n % 12_000));
    }
    after(w, all, from, by);
  }
  w.runner.stop();
}

/**
 * Whatever anybody else does while a question is open, four things stay still in a chat: the card is the last message,
 * and its lines, its rows of buttons and its longest line don't change. How many edits were compared, how many times an
 * open question came again, and the mark each question seen begins with.
 */
export async function staysStill<S extends CardSetup>(
  game: CardGame<S>,
  count: number,
): Promise<{compared: number; reminded: number; asked: Set<string>}> {
  let compared = 0;
  let reminded = 0;
  const asked = new Set<string>();
  await drawn(count, async (seed) => {
    /** Each chat's card as last seen. */
    const seen = new Map<number, UiMessage>();
    await playMoves(game, game.setup(seed), (w, all, from, by) => {
      for (const {method, chatId, message} of w.transport.calls.slice(from)) {
        if (!message || !isCard(message)) continue;
        const was = seen.get(chatId);
        seen.set(chatId, message);
        const open = was ? optionsOf(was, game.ns).join() : '';
        // The same question, still open, and not their own move: only words may have changed.
        if (!was || open === '' || by?.id === chatId) continue;
        if (optionsOf(message, game.ns).join() !== open) continue;
        asked.add([...message.text][0]!);
        if (method === 'send') {
          // The reminder halfway, the one thing that brings an open question again: with a buzz.
          reminded += 1;
          expect(message.silent).toBeUndefined();
          continue;
        }
        compared += 1;
        const [now, then] = [shape(message), shape(was)];
        const told = `${was.text}\n→\n${message.text}\n`;
        const asks = game.asks?.(message);
        if (asks !== null && asks === game.asks?.(was)) expect(now, told).toEqual(then);
        else expect(now.rows, told).toEqual(then.rows);
      }
      if (!playing(w, all)) return;
      for (const p of all) {
        const screen = w.transport.screen(p.id);
        expect(isCard(screen.at(-1)!.message)).toBe(true);
        expect(screen.filter((m) => isCard(m.message))).toHaveLength(1);
        expect(screen.filter((m) => m.typed && !m.message.text.startsWith('/'))).toEqual([]);
      }
    });
  });
  return {compared, reminded, asked};
}

/** No card is taller than a phone's screen, its record aside. The height of the tallest. */
export async function fitsTheScreen<S extends CardSetup>(
  game: CardGame<S>,
  count: number,
  over: Partial<S>,
): Promise<number> {
  let tallest = 0;
  await drawn(count, async (seed) => {
    await playMoves(game, game.setup(seed, over), (w, _all, from) => {
      for (const {message} of w.transport.calls.slice(from)) {
        if (!message || !isCard(message)) continue;
        expect(message.text.length).toBeLessThanOrEqual(4096);
        if (onRecord(message)) continue;
        tallest = Math.max(tallest, height(message));
        expect(height(message), message.text).toBeLessThanOrEqual(SCREEN);
      }
    });
  });
  return tallest;
}
