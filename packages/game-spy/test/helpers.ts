import {createRng, isRejection, type Actor, type RenderContext} from '@boardless/engine';
import {TEST_EPOCH} from '@boardless/engine/testkit';
import type {RoleId} from '../src/roles.js';
import {spyRules, type SpyAction, type SpyEvent, type SpyState} from '../src/rules.js';
import {DEFAULT_SETTINGS, type SpySettings} from '../src/settings.js';

export const T0 = TEST_EPOCH;

/** The pair every rules test plays: 牛奶 for the civilians, 豆漿 for the spies. */
export const WORDS = {civilian: '牛奶', spy: '豆漿'};

/** What the bot's content source hands a deal (SetupInput.content). */
export const PAIR = {id: 7, a: '牛奶', b: '豆漿', category: 'drink', difficulty: 'easy'};

/** Six players: seat 3 is the spy, the rest civilians. */
export const SIX: RoleId[] = ['civilian', 'civilian', 'spy', 'civilian', 'civilian', 'civilian'];

/** Seven players with the 白板: 3 and 6 the spies, 7 the 白板. */
export const SEVEN: RoleId[] = [
  'civilian',
  'civilian',
  'spy',
  'civilian',
  'civilian',
  'spy',
  'blank',
];

/**
 * A game just dealt with the roles chosen by the test (index = seat − 1), round 1 begun clockwise from `start`
 * (seat 1 by default): in person unless asked.
 */
export function dealt(
  roles: RoleId[],
  settings: Partial<SpySettings> = {},
  opts: {mode?: 'in_person' | 'online'; start?: number} = {},
): SpyState {
  const s: SpySettings = {...DEFAULT_SETTINGS, ...settings};
  const players = roles.length;
  const start = opts.start ?? 1;
  const order = Array.from({length: players}, (_, i) => ((start - 1 + i) % players) + 1);
  const events: SpyEvent[] = [
    {
      type: 'Dealt',
      players,
      settings: s,
      mode: opts.mode ?? 'in_person',
      roles,
      words: WORDS,
      pair: {id: PAIR.id, category: PAIR.category, difficulty: PAIR.difficulty},
    },
    {type: 'RoundBegan', round: 1, kind: 'round', order, at: T0},
  ];
  return events.reduce(spyRules.evolve, spyRules.initial());
}

/** The clock the tests' commands carry: a second after the current stage began. */
const clock = (state: SpyState): number => Math.max(T0, state.since) + 1000;

export function decide(state: SpyState, actor: Actor, action: SpyAction, now?: number) {
  return spyRules.decide(state, {actor, now: now ?? clock(state), action}, createRng('test'));
}

/** Apply a command that must be accepted. */
export function play(state: SpyState, actor: Actor, action: SpyAction, now?: number) {
  const result = decide(state, actor, action, now);
  if (isRejection(result)) throw new Error(`rejected: ${result.rejected}`);
  return {state: result.reduce(spyRules.evolve, state), events: result};
}

/** Every speaker of the round in turn: in person each ends their turn, online each types `say(seat)`. */
export function describeAll(state: SpyState, say?: (seat: number) => string): SpyState {
  let s = state;
  while (s.stage === 'describe') {
    const speaker = s.turns!.order[s.turns!.at]!;
    s = play(
      s,
      {seat: speaker},
      say ? {type: 'describe', text: say(speaker)} : {type: 'endTurn'},
    ).state;
  }
  return s;
}

/** A ballot as players cast it: the pick (0 abstains), then ✅. */
export function castAt(state: SpyState, seat: number, target: number) {
  const picked = play(state, {seat}, {type: 'vote', target});
  const confirmed = play(picked.state, {seat}, {type: 'confirm'});
  return {state: confirmed.state, events: [...picked.events, ...confirmed.events]};
}

/** Everyone votes as `ballots` says (seat → target; missing or 0 abstains), in seat order, each confirming. */
export function voteAll(state: SpyState, ballots: Record<number, number>) {
  let s = state;
  const events: SpyEvent[] = [];
  for (const seat of s.vote!.voters) {
    const r = castAt(s, seat, ballots[seat] ?? 0);
    s = r.state;
    events.push(...r.events);
  }
  return {state: s, events};
}

/** Everyone votes `target` but `target` itself, who votes for `other`: the table votes `target` out. */
export function voteOut(state: SpyState, target: number, other: number) {
  const ballots: Record<number, number> = {};
  for (const seat of state.vote!.voters) ballots[seat] = seat === target ? other : target;
  return voteAll(state, ballots);
}

/** A render context for `players` seats with the 04 mock-up names; seat 1 hosts. */
export function ctxFor(
  players: number,
  lang: 'zh' | 'en' = 'zh',
  me?: number,
  mode: 'in_person' | 'online' = 'in_person',
): RenderContext {
  const names = [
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
  return {
    lang,
    code: '4821',
    mode,
    seats: names.slice(0, players).map((name, i) => ({
      seat: i + 1,
      name,
      host: i === 0,
      fake: false,
      status: 'active' as const,
    })),
    ...(me === undefined ? {} : {me}),
  };
}
