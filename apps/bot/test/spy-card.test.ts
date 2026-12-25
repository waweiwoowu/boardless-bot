import {
  createRng,
  LINE_WIDTH,
  type GameDef,
  type UiButton,
  type UiMessage,
} from '@boardless/engine';
import {spyGame, type SpyEvent} from '@boardless/game-spy';
import {describe, expect, it} from 'vitest';
import {height, lines, SCREEN, width} from './helpers/phone.js';
import {world, type Person, type World} from './helpers/world.js';

/**
 * 誰是臥底 on its card through the whole core (20261225's 03 §4), over random games of up to twelve people who describe,
 * talk, vote, open pages and let the time run out: whatever anybody else does while a question is open, four things stay
 * still in a chat — the card is the last message, and its lines, its rows of buttons and its longest line don't change —
 * so no button moves under a finger. And no card is taller than a phone's screen.
 */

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

interface Setup {
  players: number;
  online: boolean;
  blank: boolean;
  /** Names of sixteen characters. */
  long: boolean;
  /** What happens, drawn as it goes. */
  moves: number[];
}

/** A game drawn from a seed: the same one every time. */
function setup(seed: string, over: Partial<Setup> = {}): Setup {
  const rng = createRng(seed);
  return {
    players: 4 + rng.int(9),
    online: rng.bool(),
    blank: rng.bool(),
    long: rng.bool(),
    moves: Array.from({length: 60 + rng.int(100)}, () => rng.int(1_000_000)),
    ...over,
  };
}

/** Runs a check over `count` drawn games; a failure names its seed. */
async function games(count: number, check: (seed: string) => Promise<void>): Promise<void> {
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

function people(s: Setup): Person[] {
  return NAMES.slice(0, s.players).map((name, i) => ({
    id: 201 + i,
    name: s.long ? `${LONG[i % 2]!.slice(0, 14)}${i + 10}` : name,
    lang: i % 3 === 1 ? 'en' : 'zh-hant',
  }));
}

/** A card is the message whose last row is 👁, 📜 and ⋯ (or the way back from it). */
const rowsOf = (m: UiMessage): UiButton[][] => (m.buttons ?? []) as UiButton[][];
const isCard = (m: UiMessage): boolean =>
  /^(📜 (紀錄|Record))/.test(rowsOf(m).at(-1)?.[1]?.label ?? '');
const onRecord = (m: UiMessage): boolean => rowsOf(m).at(-1)![1]!.label.endsWith('✓');
/** The game's options on it: the buttons of the question it asks, each with the step it was asked at. */
const optionsOf = (m: UiMessage): string[] =>
  rowsOf(m)
    .slice(0, -1)
    .flat()
    .flatMap((b) => ('data' in b && /^(ds|v|gs):/.test(b.data) ? [b.data] : []));
/** What must stay still: the lines, the buttons in each row, and the longest line, up to where a message wraps. */
const shape = (m: UiMessage) => ({
  lines: lines(m.text),
  rows: rowsOf(m).map((r) => r.length),
  width: Math.min(LINE_WIDTH, Math.max(...m.text.split('\n').map(width))),
});
const playing = (w: World, all: Person[]): boolean =>
  w.runner.gameOf(w.tableOf(all[0]!)!.id) !== undefined;

async function table(s: Setup): Promise<{w: World; all: Person[]}> {
  const all = people(s);
  const w = world({codes: ['4821'], games: [spyGame as GameDef]});
  await w.say(all[0]!, '/new 誰是臥底');
  if (s.online) {
    await w.tap(all[0]!, '設定');
    await w.tap(all[0]!, '線上');
    await w.tap(all[0]!, '返回');
  }
  for (const p of all.slice(1)) await w.say(p, '/join 4821');
  const {id, settings_json} = w.tableOf(all[0]!)!;
  const blank = s.blank && s.players >= 6;
  w.store.tables.setSettings(
    id,
    JSON.stringify({...JSON.parse(settings_json), blank, blankGuess: blank}),
    w.scheduler.now(),
  );
  await w.say(all[0]!, '/go');
  return {w, all};
}

/** Play the drawn moves; `after` sees every call the chats got, and who set it off (nobody: the clock). */
async function playMoves(
  s: Setup,
  after: (w: World, all: Person[], from: number, by: Person | undefined) => void,
): Promise<void> {
  const {w, all} = await table(s);
  after(w, all, 0, undefined);
  for (const [i, n] of s.moves.entries()) {
    if (!playing(w, all)) break;
    const from = w.transport.calls.length;
    const who = all[n % all.length]!;
    const card = w.transport.last(who.id)!;
    const options = optionsOf(card.message);
    const roll = Math.floor(n / 16) % 20;
    let by: Person | undefined = who;
    if (roll < 9 && options.length > 0) {
      // Their turn to answer: a description is typed online (any length, never a word), the rest is a tap.
      if (options[0]!.startsWith('ds:') && s.online && roll < 8) {
        await w.say(who, `${i}${'說得很長的一句話'.repeat(12)}`.slice(0, 1 + (n % 100)));
      } else {
        const data = options[Math.floor(n / 320) % options.length]!;
        w.app.press(w.caller(who), data, card.id);
        await w.settle();
      }
    } else if (roll < 12) {
      const last = rowsOf(card.message).at(-1)!;
      const page = last[1 + (n % 2)]!;
      w.app.press(w.caller(who), 'data' in page ? page.data : '', card.id);
      await w.settle();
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

describe('a card while a question is open (03 §4)', () => {
  it('stays the last message, and nobody else’s move changes its lines, its rows or its width', async () => {
    let compared = 0;
    let reminded = 0;
    await games(40, async (seed) => {
      /** Each chat's card as last seen. */
      const seen = new Map<number, UiMessage>();
      await playMoves(setup(seed), (w, all, from, by) => {
        for (const {method, chatId, message} of w.transport.calls.slice(from)) {
          if (!message || !isCard(message)) continue;
          const was = seen.get(chatId);
          seen.set(chatId, message);
          const open = was ? optionsOf(was).join() : '';
          // The same question, still open, and not their own move: only words may have changed.
          if (!was || open === '' || by?.id === chatId) continue;
          if (optionsOf(message).join() !== open) continue;
          if (method === 'send') {
            // The reminder halfway, the one thing that brings an open question again: with a buzz.
            reminded += 1;
            expect(message.silent).toBeUndefined();
            continue;
          }
          compared += 1;
          expect(shape(message), `${was.text}\n→\n${message.text}\n`).toEqual(shape(was));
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
    expect(compared).toBeGreaterThan(200);
    expect(reminded).toBeGreaterThan(2);
  }, 60_000);

  it('is never taller than a phone’s screen, its record aside', async () => {
    let tallest = 0;
    await games(25, async (seed) => {
      await playMoves(setup(seed, {players: 12}), (w, _all, from) => {
        for (const {message} of w.transport.calls.slice(from)) {
          if (!message || !isCard(message)) continue;
          expect(message.text.length).toBeLessThanOrEqual(4096);
          if (onRecord(message)) continue;
          tallest = Math.max(tallest, height(message));
          expect(height(message), message.text).toBeLessThanOrEqual(SCREEN);
        }
      });
    });
    // The test sees big ones: twelve long descriptions over the vote's buttons.
    expect(tallest).toBeGreaterThan(SCREEN * 0.9);
  }, 60_000);

  it('has the vote’s buttons two to a row at a usual table, the same on 📜 (the owner’s check, 2026-12-25)', async () => {
    const s: Setup = {players: 6, online: true, blank: false, long: false, moves: []};
    const {w, all} = await table(s);
    const id = w.tableOf(all[0]!)!.id;
    const order = w.store.games
      .events(w.runner.gameOf(id)!)
      .map((e) => JSON.parse(e.payload_json) as SpyEvent)
      .flatMap((e) => (e.type === 'RoundBegan' ? e.order : []));
    // As the start shuffled them, by the numbers their own cards say.
    const seats = w.store.seats.list(id);
    for (const seat of order) {
      const who = all.find((p) => p.id === seats.find((x) => x.seat_no === seat)!.user_id)!;
      await w.say(who, '下雨天特別想要，冬天的時候更想要來一杯');
    }
    const rows = () => rowsOf(w.transport.last(all[0]!.id)!.message);
    expect(rows().map((r) => r.length)).toEqual([2, 2, 2, 1, 3]);
    const options = rows().slice(0, -1);
    await w.tap(all[0]!, '📜');
    expect(rows().slice(0, -1)).toEqual(options);
  });

  it('puts the longest table on one screen: twelve seats, every description a hundred characters', async () => {
    const s: Setup = {players: 12, online: true, blank: true, long: true, moves: []};
    const {w, all} = await table(s);
    const events = () =>
      w.store.games
        .events(w.runner.gameOf(w.tableOf(all[0]!)!.id)!)
        .map((e) => JSON.parse(e.payload_json) as SpyEvent);
    const bySeat = [...all].reverse();
    const order = events().flatMap((e) => (e.type === 'RoundBegan' ? e.order : []));
    for (const seat of order) await w.say(bySeat[seat - 1]!, '長'.repeat(100));
    expect(events().some((e) => e.type === 'VoteBegan')).toBe(true);
    for (const p of all) {
      const {message} = w.transport.last(p.id)!;
      expect(isCard(message)).toBe(true);
      expect(height(message)).toBeLessThanOrEqual(SCREEN);
      // Everyone's line is there, cut alike.
      expect(message.text.split('\n').filter((l) => /^\d+ .*[：:].*長/.test(l))).toHaveLength(12);
      expect(optionsOf(message).filter((d) => d.startsWith('v:'))).toHaveLength(13);
    }
  });
});
