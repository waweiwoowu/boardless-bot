import {createRng, isRejection, type Actor, type Mode, type RenderContext} from '@boardless/engine';
import {TEST_EPOCH} from '@boardless/engine/testkit';
import {avalonRules, rightOf} from '../src/rules.js';
import type {AvalonAction, AvalonEvent, AvalonState} from '../src/rules.js';
import type {RoleId} from '../src/roles.js';
import {DEFAULT_SETTINGS, type AvalonSettings} from '../src/settings.js';

export const T0 = TEST_EPOCH;

/** A game just dealt, with the roles and the first leader chosen by the test (index = seat − 1). */
export function dealt(
  roles: RoleId[],
  opts: {leader?: number; settings?: Partial<AvalonSettings>; mode?: Mode} = {},
): AvalonState {
  const settings: AvalonSettings = {...DEFAULT_SETTINGS, ...opts.settings};
  const leader = opts.leader ?? 1;
  const events: AvalonEvent[] = [
    {
      type: 'Dealt',
      players: roles.length,
      settings,
      roles,
      ...(opts.mode ? {mode: opts.mode} : {}),
    },
    {type: 'TeamBuilding', round: 1, attempt: 1, leader},
    // As setup does: the Lady starts at the first leader's right.
    ...(settings.lady
      ? [{type: 'LadyGiven', seat: rightOf(leader, roles.length)} satisfies AvalonEvent]
      : []),
  ];
  return events.reduce(avalonRules.evolve, avalonRules.initial());
}

/** 5 players: 1 Merlin, 2 Assassin, 3 Percival, 4 Servant, 5 Morgana. */
export const FIVE: RoleId[] = ['merlin', 'assassin', 'percival', 'servant', 'morgana'];

/** 7 players with Oberon: 1 Merlin, 2 Percival, 3 Servant, 4 Servant, 5 Assassin, 6 Morgana, 7 Oberon. */
export const SEVEN: RoleId[] = [
  'merlin',
  'percival',
  'servant',
  'servant',
  'assassin',
  'morgana',
  'oberon',
];

/** 10 players: Mordred and Oberon both in play. */
export const TEN: RoleId[] = [
  'merlin',
  'percival',
  'servant',
  'servant',
  'servant',
  'servant',
  'assassin',
  'morgana',
  'mordred',
  'oberon',
];

export function decide(state: AvalonState, actor: Actor, action: AvalonAction) {
  return avalonRules.decide(state, {actor, now: T0 + 1000, action}, createRng('unused'));
}

/** Apply a command that must be accepted. */
export function play(state: AvalonState, actor: Actor, action: AvalonAction) {
  const result = decide(state, actor, action);
  if (isRejection(result)) throw new Error(`rejected: ${result.rejected}`);
  return {state: result.reduce(avalonRules.evolve, state), events: result};
}

/** The leader proposes `team` (typed, then ✅). */
export function propose(state: AvalonState, team: number[]): AvalonState {
  const leader = {seat: state.leader};
  const drafted = play(state, leader, {type: 'draft', team}).state;
  return play(drafted, leader, {type: 'propose'}).state;
}

/** Every seat votes, in seat order: `true` approves. */
export function voteAll(state: AvalonState, votes: boolean[]) {
  let s = state;
  let events: AvalonEvent[] = [];
  votes.forEach((approve, i) => {
    const r = play(s, {seat: i + 1}, {type: 'vote', approve});
    s = r.state;
    events = [...events, ...r.events];
  });
  return {state: s, events};
}

/** The team members play their cards, in seat order: `fails` lists the seats that play Fail. */
export function quest(state: AvalonState, fails: number[] = []) {
  let s = state;
  let events: AvalonEvent[] = [];
  const team = s.proposals.at(-1)!.team;
  for (const seat of team) {
    const r = play(s, {seat}, {type: 'card', card: fails.includes(seat) ? 'fail' : 'success'});
    s = r.state;
    events = [...events, ...r.events];
  }
  return {state: s, events};
}

/** One full round: propose `team`, everyone approves, the team plays (`fails` play Fail). */
export function round(state: AvalonState, team: number[], fails: number[] = []): AvalonState {
  const proposed = propose(state, team);
  const approved = voteAll(proposed, Array<boolean>(state.players).fill(true)).state;
  return quest(approved, fails).state;
}

/** A render context for `players` seats with the 04 mock-up names; seat 1 hosts. */
export function ctxFor(
  players: number,
  lang: 'zh' | 'en' = 'zh',
  me?: number,
  mode: Mode = 'in_person',
): RenderContext {
  const names = ['小明', '阿華', '小王', 'Amy', 'Ken', '小美', '大雄', 'Lulu', '阿土', 'Momo'];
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
