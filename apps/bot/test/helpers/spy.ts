import type {SpyEvent} from '@boardless/game-spy';
import {PEOPLE, type Person, type World} from './world.js';

/** A game of 誰是臥底 played by six people through the world: who sits where, the deal, whose turn it is, to the end. */

/** Six people, in the order they join: seats 1–6 in person (an online start reverses them). */
export const SIX: Person[] = [
  PEOPLE.ming,
  PEOPLE.hua,
  PEOPLE.wang,
  PEOPLE.amy,
  PEOPLE.ken,
  PEOPLE.owner,
];

/** A label in the person's language: Amy and Ken use English clients. */
export const say = (p: Person, zh: string, en: string): string => (p.lang === 'en' ? en : zh);

/** The deal, read from the log (tests may look; no view shows it early). */
export function dealOf(w: World, gameId: number): Extract<SpyEvent, {type: 'Dealt'}> {
  const [first] = w.store.games.events(gameId);
  return JSON.parse(first!.payload_json) as Extract<SpyEvent, {type: 'Dealt'}>;
}

/** Whose turn it is now, from the log (the board says it too); undefined once the vote is on. */
export function speaker(w: World, gameId: number, bySeat: readonly Person[]): Person | undefined {
  let order: number[] = [];
  let at = 0;
  for (const row of w.store.games.events(gameId)) {
    const e = JSON.parse(row.payload_json) as SpyEvent;
    if (e.type === 'RoundBegan') {
      order = e.order;
      at = 0;
    }
    if (e.type === 'Described' || e.type === 'TurnEnded') at += 1;
    if (e.type === 'VoteBegan') return undefined;
  }
  const seat = order[at];
  return seat === undefined ? undefined : bySeat[seat - 1];
}

/** Every speaker ends their turn, then everyone votes the spy out: the civilians win in round 1. */
export async function playToEnd(
  w: World,
  gameId: number,
  deal: Extract<SpyEvent, {type: 'Dealt'}>,
  bySeat: readonly Person[],
) {
  for (let i = 0; i < 6; i++) {
    const who = speaker(w, gameId, bySeat)!;
    await w.tap(who, say(who, '✅ 說完了', '✅ Done'));
  }
  const spy = deal.roles.indexOf('spy') + 1;
  for (const [i, p] of bySeat.entries()) {
    const target = i + 1 === spy ? (spy % 6) + 1 : spy;
    await w.tap(p, `${target} ${bySeat[target - 1]!.name}`);
    await w.tap(p, say(p, '✅ 確定', '✅ Confirm'));
  }
}
