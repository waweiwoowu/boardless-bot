import {createRng, isRejection, type Actor, type RenderContext} from '@boardless/engine';
import {TEST_EPOCH} from '@boardless/engine/testkit';
import type {RoleId} from '../src/roles.js';
import {werewolfRules} from '../src/rules.js';
import type {WerewolfAction, WerewolfEvent, WerewolfState} from '../src/rules.js';
import {DEFAULT_SETTINGS, type WerewolfSettings} from '../src/settings.js';

export const T0 = TEST_EPOCH;

/**
 * The rules tests' table: online-like by default — no decoys and no shortest night, so a night ends with its last
 * pick and only the roles act — and no sheriff (P5's tests ask for one), unless a test asks for the in-person
 * settings.
 */
export const TEST_SETTINGS: WerewolfSettings = {
  ...DEFAULT_SETTINGS,
  decoys: false,
  nightMin: 0,
  sheriff: false,
};

/** A game just dealt, night 1 fallen, with the roles chosen by the test (index = seat − 1). */
export function dealt(roles: RoleId[], settings: Partial<WerewolfSettings> = {}): WerewolfState {
  const s: WerewolfSettings = {...TEST_SETTINGS, ...settings};
  const events: WerewolfEvent[] = [
    {type: 'Dealt', players: roles.length, settings: s, roles},
    {
      type: 'NightFell',
      night: 1,
      at: T0,
      minEnd: T0 + s.nightMin * 1000,
      endDelay: s.nightMin > 0 ? 5000 : 0,
    },
  ];
  return events.reduce(werewolfRules.evolve, werewolfRules.initial());
}

/** 9 players, 預女獵: 1 seer, 2 witch, 3 hunter, 4–6 villagers, 7–9 werewolves. */
export const NINE: RoleId[] = [
  'seer',
  'witch',
  'hunter',
  'villager',
  'villager',
  'villager',
  'wolf',
  'wolf',
  'wolf',
];

/** 10 players with the guard: 1 seer, 2 witch, 3 hunter, 4 guard, 5–7 villagers, 8–10 werewolves. */
export const TEN: RoleId[] = [
  'seer',
  'witch',
  'hunter',
  'guard',
  'villager',
  'villager',
  'villager',
  'wolf',
  'wolf',
  'wolf',
];

/** 12 players, 預女獵白: 1 seer, 2 witch, 3 hunter, 4 idiot, 5–8 villagers, 9–12 werewolves. */
export const TWELVE: RoleId[] = [
  'seer',
  'witch',
  'hunter',
  'idiot',
  'villager',
  'villager',
  'villager',
  'villager',
  'wolf',
  'wolf',
  'wolf',
  'wolf',
];

/** The clock the tests' commands carry: a second after the state's current stage began. */
const clock = (state: WerewolfState): number => Math.max(T0, state.since) + 1000;

export function decide(state: WerewolfState, actor: Actor, action: WerewolfAction, now?: number) {
  return werewolfRules.decide(state, {actor, now: now ?? clock(state), action}, createRng('test'));
}

/** Apply a command that must be accepted. */
export function play(state: WerewolfState, actor: Actor, action: WerewolfAction, now?: number) {
  const result = decide(state, actor, action, now);
  if (isRejection(result)) throw new Error(`rejected: ${result.rejected}`);
  return {state: result.reduce(werewolfRules.evolve, state), events: result};
}

/** A seat's night pick (0 = nobody), not yet confirmed. */
export const chooseAt = (state: WerewolfState, seat: number, target: number) =>
  play(state, {seat}, {type: 'night', target});

/** ✅ 確定: the seat's pick made final. */
export const confirmAt = (state: WerewolfState, seat: number) =>
  play(state, {seat}, {type: 'confirm'});

/** A seat's night move as players make it: the pick (0 = nobody), then ✅. */
export function pickAt(state: WerewolfState, seat: number, target: number) {
  const chosen = chooseAt(state, seat, target);
  const confirmed = confirmAt(chosen.state, seat);
  return {state: confirmed.state, events: [...chosen.events, ...confirmed.events]};
}

/** The witch's question now (her view's): the antidote, the poison, or none. */
export const witchAsks = (state: WerewolfState, seat: number) =>
  werewolfRules.view(state, {seat}).witchAsks;

/**
 * A whole night, in order: the wolves (each living wolf picks `kill`), then the guard, the seer, and finally the
 * witch — asked about the antidote (`save` her target, else 🙅) and then the poison (`poison` a seat, else 🙅).
 * Returns the state at dawn and every event.
 */
export function night(
  state: WerewolfState,
  opts: {kill?: number; guard?: number; check?: number; save?: boolean; poison?: number} = {},
) {
  let s = state;
  const events: WerewolfEvent[] = [];
  const step = (seat: number, target: number) => {
    const r = pickAt(s, seat, target);
    s = r.state;
    events.push(...r.events);
  };
  const tasks = s.tonight!.tasks;
  const seats = tasks.map((_, i) => i + 1);
  for (const seat of seats.filter((x) => tasks[x - 1] === 'guard')) step(seat, opts.guard ?? 0);
  for (const seat of seats.filter((x) => tasks[x - 1] === 'check')) step(seat, opts.check ?? 0);
  for (const seat of seats.filter((x) => tasks[x - 1] === 'decoy')) step(seat, 0);
  for (const seat of seats.filter((x) => tasks[x - 1] === 'kill')) step(seat, opts.kill ?? 0);
  const witch = seats.find((x) => tasks[x - 1] === 'witch');
  if (witch !== undefined && s.stage === 'night') {
    if (witchAsks(s, witch) === 'save') step(witch, opts.save ? s.tonight!.kill! : 0);
    if (s.stage === 'night' && witchAsks(s, witch) === 'poison') step(witch, opts.poison ?? 0);
  }
  // Every pick is in: dawn comes from the system's own deadline, as the runtime dispatches it.
  if (s.stage === 'night' && s.tonight?.dawnAt != null) {
    const r = dawn(s);
    s = r.state;
    events.push(...r.events);
  }
  return {state: s, events};
}

/** Dawn: the system's 'dawn' deadline, once every pick of the night is in. */
export function dawn(state: WerewolfState) {
  return play(
    state,
    'system',
    {type: 'dawn', phase: werewolfRules.phase(state)},
    state.tonight!.dawnAt!,
  );
}

/** Every dead player's step ends without an ability, until the speeches (or the night) come. */
export function passSteps(state: WerewolfState): WerewolfState {
  let s = state;
  while (s.stage === 'death') s = play(s, {seat: s.step!.seat}, {type: 'pass'}).state;
  return s;
}

/** Every speech ends at once, until the vote. */
export function endSpeeches(state: WerewolfState): WerewolfState {
  let s = state;
  while (s.stage === 'speech') {
    const speaker = s.speeches!.order[s.speeches!.at]!;
    s = play(s, {seat: speaker}, {type: 'endSpeech'}).state;
  }
  return s;
}

/** A ballot as players cast it: the pick (0 abstains), then ✅. */
export function castAt(state: WerewolfState, seat: number, target: number) {
  const picked = play(state, {seat}, {type: 'vote', target});
  const confirmed = play(picked.state, {seat}, {type: 'confirm'});
  return {state: confirmed.state, events: [...picked.events, ...confirmed.events]};
}

/** Everyone votes as `ballots` says (seat → target; 0 abstains), in seat order, each confirming. */
export function voteAll(state: WerewolfState, ballots: Record<number, number>) {
  let s = state;
  const events: WerewolfEvent[] = [];
  for (const seat of s.vote!.voters) {
    const r = castAt(s, seat, ballots[seat] ?? 0);
    s = r.state;
    events.push(...r.events);
  }
  return {state: s, events};
}

/** Everyone living says whether they run — the seats in `runs` do — and confirms, in seat order. */
export function enlist(state: WerewolfState, runs: readonly number[]): WerewolfState {
  let s = state;
  for (let seat = 1; seat <= s.players; seat++) {
    if (s.stage !== 'enlist') break;
    if (!s.alive[seat - 1] || s.election!.decided[seat - 1]) continue;
    s = play(s, {seat}, {type: 'run', run: runs.includes(seat)}).state;
    s = play(s, {seat}, {type: 'confirm'}).state;
  }
  return s;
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
