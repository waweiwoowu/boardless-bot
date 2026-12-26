import type {GameDef} from '@boardless/engine';
import {toyGame} from '@boardless/engine/toy';
import {avalonGame, type AvalonEvent, type RoleId} from '@boardless/game-avalon';
import {PEOPLE, world, type Person, type World} from './world.js';

/** A table of 阿瓦隆 for the tests: five people at 4821, on the card or, with `board`, the way of a game without one. */

const {ming, hua, wang, amy, ken} = PEOPLE;
export const FIVE: Person[] = [ming, hua, wang, amy, ken];
export const games = [avalonGame as GameDef, toyGame as GameDef];

/** 阿瓦隆 without its card: the board, the sections and the prompts, as every game was played before 20261225's U3. */
const {card: _card, ...boardUi} = avalonGame.ui;
export const boardGames = [{...avalonGame, ui: boardUi} as GameDef, toyGame as GameDef];

interface Start {
  settings?: string[];
  artDir?: string;
  /** Online: the timers on, and the seats reversed by the test world — 1 Ken, 2 Amy, 3 小王, 4 阿華, 5 小明. */
  online?: boolean;
  /** Play without the card. */
  board?: boolean;
  intro?: number;
}

/** Five people at an Avalon table (4821), seat 1 leading first, started. */
export async function started(opts: Start = {}) {
  const w = world({
    codes: ['4821'],
    games: opts.board ? boardGames : games,
    ...(opts.intro === undefined ? {} : {intro: opts.intro}),
    ...(opts.artDir ? {config: {artDir: opts.artDir}} : {}),
  });
  await w.say(ming, '/new 阿瓦隆');
  for (const p of FIVE.slice(1)) await w.say(p, '/join 4821');
  await w.tap(ming, '設定');
  if (opts.online) await w.tap(ming, '線上');
  await w.tap(ming, '首任隊長'); // random → seat 1
  for (const rule of opts.settings ?? []) await w.setRule(ming, rule);
  await w.tap(ming, '返回');
  await w.say(ming, '/go');
  const table = w.tableOf(ming)!;
  const gameId = w.runner.gameOf(table.id)!;
  return {w, table, gameId, roles: dealtRoles(w, gameId)};
}

/** The dealt roles, read from the log (tests may look; no view shows them early). */
export function dealtRoles(w: World, gameId: number): RoleId[] {
  const [first] = w.store.games.events(gameId);
  return (JSON.parse(first!.payload_json) as Extract<AvalonEvent, {type: 'Dealt'}>).roles;
}

export const evil = (role: RoleId | undefined) =>
  role === 'assassin' ||
  role === 'morgana' ||
  role === 'mordred' ||
  role === 'oberon' ||
  role === 'minion';

/** Everyone taps a vote: `true` approves. */
export async function voteAll(w: World, votes: boolean[], people: readonly Person[] = FIVE) {
  for (const [i, approve] of votes.entries()) {
    const who = people[i]!;
    await w.tap(
      who,
      approve ? (who.lang === 'en' ? 'Approve' : '贊成') : who.lang === 'en' ? 'Reject' : '反對',
    );
  }
}

export const tick = async (w: World, ms: number) => {
  w.scheduler.advance(ms);
  await w.settle();
};
