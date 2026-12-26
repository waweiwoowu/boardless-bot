import type {GameDef} from '@boardless/engine';
import {toyGame} from '@boardless/engine/toy';
import {avalonGame} from '@boardless/game-avalon';
import {werewolfGame, type RoleId, type WerewolfEvent} from '@boardless/game-werewolf';
import {PEOPLE, world, type Person, type World} from './world.js';

/** A table of 狼人殺 for the tests: six people at 4821, in person or online. */

const {ming, hua, wang, amy, ken, owner} = PEOPLE;
/** Six people, in the order they join: seats 1–6 in person (an online start reverses them). */
export const SIX: Person[] = [ming, hua, wang, amy, ken, owner];
export const games = [avalonGame as GameDef, werewolfGame as GameDef, toyGame as GameDef];

/** ⚙️'s button that turns the sheriff off (P5): most tests play the core game's first day. */
export const NO_SHERIFF = '⭐ 警長';
/** ⚙️'s button that turns the two-part night off (Q27, on by default in person): for the one-part night's details. */
export const ONE_PART = '🌙 夜晚 › 夜晚兩段';

interface Start {
  online?: boolean;
  settings?: string[];
  artDir?: string;
  /** The games on offer: a 狼人殺 without its card is played the way of a build before it. */
  games?: GameDef[];
}

/** Six people at a 狼人殺 table (4821), started — in person unless `online`. */
export async function started(opts: Start = {}) {
  const w = world({
    codes: ['4821'],
    games: opts.games ?? games,
    ...(opts.artDir ? {config: {artDir: opts.artDir}} : {}),
  });
  await w.say(ming, '/new 狼人殺');
  for (const p of SIX.slice(1)) await w.say(p, '/join 4821');
  if (opts.online || opts.settings) {
    await w.tap(ming, '設定');
    if (opts.online) await w.tap(ming, '線上');
    for (const rule of opts.settings ?? []) await w.setRule(ming, rule);
    await w.tap(ming, '返回');
  }
  await w.say(ming, '/go');
  const table = w.tableOf(ming)!;
  const gameId = w.runner.gameOf(table.id)!;
  // Online the seats are shuffled at the start: the test world reverses them.
  const bySeat = opts.online ? [...SIX].reverse() : SIX;
  return {w, table, gameId, roles: dealtRoles(w, gameId), bySeat};
}

/** The dealt roles, read from the log (tests may look; no view shows them early). */
export function dealtRoles(w: World, gameId: number): RoleId[] {
  const [first] = w.store.games.events(gameId);
  return (JSON.parse(first!.payload_json) as Extract<WerewolfEvent, {type: 'Dealt'}>).roles;
}

export const seatsOf = (roles: readonly RoleId[], test: (r: RoleId) => boolean) =>
  roles.flatMap((r, i) => (test(r) ? [i + 1] : []));

/** What the card says to this player, in their language. */
export const said = (p: Person, zh: string, en: string): string => (p.lang === 'en' ? en : zh);

/** The button for `target` on someone's card: "3 小王", or "3 你" on their own. */
export const seatButton = (who: Person, bySeat: readonly Person[], target: number): string => {
  const p = bySeat[target - 1]!;
  return `${target} ${p === who ? said(who, '你', 'you') : p.name}`;
};

export const confirm = (w: World, who: Person) => w.tap(who, said(who, '✅ 確定', '✅ Confirm'));

/** A pick as a player makes it, at night or in a vote: the seat's button (0: nobody's), then ✅. */
export async function pick(w: World, who: Person, bySeat: readonly Person[], target: number) {
  if (target > 0) await w.tap(who, seatButton(who, bySeat, target));
  else await w.tap(who, said(who, '🙅 不選', '🙅 Nobody'));
  return confirm(w, who);
}

export const tick = async (w: World, ms: number) => {
  w.scheduler.advance(ms);
  await w.settle();
};

/** These seats play their moves as fake players would, round after round, until none has anything left to do. */
export async function autoplayAll(w: World, gameId: number, seats: readonly number[]) {
  for (let round = 0; round < 6; round++) {
    let moved = false;
    for (const seat of seats) {
      if (w.runner.autoplay(gameId, seat, 0, w.scheduler.now()) === 'acted') moved = true;
      await w.settle();
    }
    if (!moved) return;
  }
}

/** Everyone plays the night as a fake would; then the shortest night passes. */
export async function playNight(w: World, gameId: number): Promise<void> {
  await autoplayAll(w, gameId, [1, 2, 3, 4, 5, 6]);
  await tick(w, 31_000);
}
