import {createRng, isOpen, isRejection, speakerOf, type AutoplayFor} from '@boardless/engine';
import {describe, expect, it} from 'vitest';
import {ROLE_DEFS, type RoleId} from '../src/roles.js';
import {werewolfRules, type WerewolfEvent, type WerewolfState} from '../src/rules.js';
import {
  composition,
  DEFAULT_SETTINGS,
  werewolfSettings,
  type WerewolfSettings,
} from '../src/settings.js';
import {
  castAt,
  dealt,
  decide,
  endSpeeches,
  NINE,
  night,
  passSteps,
  pickAt,
  play,
  TWELVE,
  voteAll,
} from './helpers.js';

/**
 * Werewolf full (P5, 06 §5): the sheriff election before the first dawn's deaths are told, the badge, the sheriff's
 * 1.5 votes and speech order, the self-destruct, and the first advanced roles from the registry — the wolf king, the
 * white wolf king and the knight. The core game's matrix is rules.test.ts.
 */

const types = (events: readonly WerewolfEvent[]) => events.map((e) => e.type);
const rejected = (r: unknown) => (isRejection(r) ? r.rejected : 'accepted');
const living = (s: WerewolfState) => s.alive.flatMap((a, i) => (a ? [i + 1] : []));
const SHERIFF = {sheriff: true} as const;

/** Everyone living says whether they run — the seats in `runs` do — and confirms, in seat order. */
function enlist(state: WerewolfState, runs: readonly number[]) {
  let s = state;
  const events: WerewolfEvent[] = [];
  for (const seat of living(s)) {
    if (s.stage !== 'enlist') break;
    if (s.election!.decided[seat - 1]) continue;
    const picked = play(s, {seat}, {type: 'run', run: runs.includes(seat)});
    const sure = play(picked.state, {seat}, {type: 'confirm'});
    s = sure.state;
    events.push(...picked.events, ...sure.events);
  }
  return {state: s, events};
}

/** A candidate's 退水: the pick, then ✅. */
function withdraw(state: WerewolfState, seat: number) {
  const picked = play(state, {seat}, {type: 'leave'});
  return play(picked.state, {seat}, {type: 'confirm'});
}

/** The badge: the sheriff's pick (0 tears it), then ✅. */
function hand(state: WerewolfState, seat: number, to: number) {
  const picked = play(state, {seat}, {type: 'badge', target: to});
  const sure = play(picked.state, {seat}, {type: 'confirm'});
  return {state: sure.state, events: [...picked.events, ...sure.events]};
}

/** Nine seats with the sheriff: night 1 kills 4 (no potion), and the election begins. */
const electionDay = (settings = {}) => night(dealt(NINE, {...SHERIFF, ...settings}), {kill: 4});

describe('the role registry (P5)', () => {
  it('says what each role is: its side, its night, its death, its day', () => {
    expect(ROLE_DEFS.wolfKing).toMatchObject({team: 'wolves', side: 'wolf', night: 'kill'});
    expect(ROLE_DEFS.wolfKing.shoots).toEqual(['wolves', 'exile']);
    expect(ROLE_DEFS.whiteWolf).toMatchObject({boom: 'take', shoots: []});
    expect(ROLE_DEFS.knight).toMatchObject({team: 'good', side: 'god', duel: true, night: null});
    expect(ROLE_DEFS.hunter.shoots).not.toContain('poison');
  });

  it('deals the special werewolves in place of plain ones, and the knight as a god (自訂)', () => {
    const custom = {
      ...DEFAULT_SETTINGS,
      roles: 'custom' as const,
      wolves: 4 as WerewolfSettings['wolves'],
      seer: true,
      witch: true,
      hunter: false,
      guard: true,
      knight: true,
      wolfKing: false,
      whiteWolf: true,
    };
    // 網易's 白狼王騎士: 預女守騎, the white wolf king and three werewolves, four villagers.
    expect(composition(custom, 12)).toEqual([
      'seer',
      'witch',
      'guard',
      'knight',
      'villager',
      'villager',
      'villager',
      'villager',
      'wolf',
      'wolf',
      'wolf',
      'whiteWolf',
    ]);
    const issues = (s: Partial<typeof custom>, n: number) =>
      werewolfSettings.validate({...custom, ...s}, n, 'in_person').map((i) => i.code);
    expect(issues({wolves: 1, wolfKing: true}, 8)).toEqual(['too_few_wolves']);
    expect(issues({wolves: 2, wolfKing: true}, 8)).toEqual([]);
    // The preset deals no advanced role, whatever the toggles say.
    expect(composition({...custom, roles: 'preset'}, 9)).toEqual(NINE);
  });
});

describe('the sheriff election (06 §5)', () => {
  it('comes before the first night’s deaths are told: the night’s dead still decide, run and vote', () => {
    const r = electionDay();
    expect(types(r.events)).toContain('ElectionBegan');
    expect(types(r.events)).not.toContain('DawnBroke');
    const s = r.state;
    expect(s.stage).toBe('enlist');
    expect(werewolfRules.phase(s)).toBe('enlist:1');
    // 4 was killed, but nobody knows yet: alive, with the same prompt as everyone.
    expect(s.alive[3]).toBe(true);
    for (let seat = 1; seat <= 9; seat++) {
      expect(werewolfRules.prompts(s, seat).map((p) => [p.key, p.ns])).toEqual([['enlist', 'en']]);
    }
    expect(werewolfRules.view(s, 'public')).toMatchObject({heldDawn: true, day: 1});
    expect(werewolfRules.view(s, 'public').deaths).toEqual([]);
  });

  it('keeps a 上警 choice secret and changeable until ✅, and tells who runs once everyone has decided', () => {
    let s = electionDay().state;
    s = play(s, {seat: 4}, {type: 'run', run: true}).state;
    s = play(s, {seat: 4}, {type: 'run', run: false}).state;
    expect(rejected(decide(s, {seat: 5}, {type: 'confirm'}))).toBe('no_pick');
    s = play(s, {seat: 4}, {type: 'confirm'}).state;
    expect(rejected(decide(s, {seat: 4}, {type: 'run', run: true}))).toBe('run_confirmed');
    expect(werewolfRules.view(s, 'public').election).toMatchObject({decided: [4], ran: []});
    expect(werewolfRules.view(s, {seat: 4})).toMatchObject({myRun: false, myRunConfirmed: true});
    expect(werewolfRules.view(s, {seat: 5}).myRun).toBeNull();
    const r = enlist(s, [1, 7]);
    expect(r.events).toContainEqual({type: 'RunsRevealed', day: 1, ran: [1, 7]});
    expect(r.state.stage).toBe('speech');
    expect(r.state.speeches).toMatchObject({kind: 'sheriff'});
    expect([...r.state.speeches!.order].sort()).toEqual([1, 7]);
  });

  it('ends at once when nobody runs, one runs, or everyone runs — then the night’s deaths are told', () => {
    const nobody = enlist(electionDay().state, []);
    expect(nobody.events).toContainEqual({
      type: 'ElectionEnded',
      day: 1,
      sheriff: null,
      why: 'nobody',
    });
    expect(types(nobody.events).slice(-3)).toEqual(['ElectionEnded', 'DawnBroke', 'StepBegan']);
    expect(nobody.state.alive[3]).toBe(false);
    const alone = enlist(electionDay().state, [6]);
    expect(alone.events).toContainEqual({type: 'ElectionEnded', day: 1, sheriff: 6, why: 'alone'});
    expect(alone.state.sheriff).toBe(6);
    const everyone = enlist(electionDay().state, [1, 2, 3, 4, 5, 6, 7, 8, 9]);
    expect(everyone.events).toContainEqual({
      type: 'ElectionEnded',
      day: 1,
      sheriff: null,
      why: 'everyone',
    });
  });

  it('lets a candidate withdraw at any speech (退水): out of the race, and without a vote', () => {
    let s = enlist(electionDay().state, [1, 4, 7]).state;
    const order = s.speeches!.order;
    // The candidate who speaks last withdraws during the first speech: a pick, then ✅ (or a change of mind).
    const leaver = order[2]!;
    s = play(s, {seat: leaver}, {type: 'leave'}).state;
    expect(werewolfRules.view(s, {seat: leaver}).myLeaving).toBe(true);
    expect(werewolfRules.view(s, 'public').election!.withdrawn).toEqual([]);
    s = play(s, {seat: leaver}, {type: 'confirm'}).state;
    expect(s.election!.withdrawn).toEqual([leaver]);
    expect(s.speeches!.order).not.toContain(leaver);
    // Out of the race, alive: only ⚡'s own prompt, like anyone else who listens.
    expect(werewolfRules.prompts(s, leaver).map((p) => p.key)).toEqual(['ability']);
    s = endSpeeches(s);
    expect(s.vote).toMatchObject({kind: 'sheriff'});
    expect(s.vote!.candidates).toEqual(order.filter((x) => x !== leaver).sort((a, b) => a - b));
    // Only who never ran votes: not the candidates, not the one who withdrew.
    expect(s.vote!.voters).toEqual([2, 3, 5, 6, 8, 9]);
    expect(rejected(decide(s, {seat: leaver}, {type: 'vote', target: 4}))).toBe('not_voter');
  });

  it('elects the last candidate standing, or nobody when every candidate withdraws', () => {
    let s = enlist(electionDay().state, [1, 4]).state;
    const r = withdraw(s, 1);
    expect(r.events).toContainEqual({type: 'ElectionEnded', day: 1, sheriff: 4, why: 'alone'});
    s = enlist(electionDay().state, [1, 4]).state;
    s = withdraw(s, 1).state;
    expect(s.sheriff).toBe(4);
    let t = enlist(electionDay().state, [1, 4, 7]).state;
    t = withdraw(t, 1).state;
    const last = withdraw(withdraw(enlist(electionDay().state, [1, 4, 7]).state, 1).state, 4);
    expect(last.events).toContainEqual({type: 'ElectionEnded', day: 1, sheriff: 7, why: 'alone'});
    expect(t.election!.withdrawn).toEqual([1]);
  });

  it('elects the most voted; a tie goes to one PK the same voters decide; a tie there loses the badge', () => {
    let s = endSpeeches(enlist(electionDay().state, [1, 7]).state);
    const elected = voteAll(s, {2: 1, 3: 1, 4: 1, 5: 7, 6: 7});
    expect(elected.events).toContainEqual({type: 'ElectionEnded', day: 1, sheriff: 1, why: 'vote'});
    // The sheriff is told, then the night: 4 died.
    expect(types(elected.events).slice(-3)).toEqual(['ElectionEnded', 'DawnBroke', 'StepBegan']);
    expect(elected.state.sheriff).toBe(1);
    s = voteAll(s, {2: 1, 3: 1, 5: 7, 6: 7}).state;
    expect(s.speeches).toMatchObject({kind: 'sheriffPk', order: [1, 7]});
    s = endSpeeches(s);
    expect(s.vote).toMatchObject({kind: 'sheriffPk', candidates: [1, 7]});
    expect(s.vote!.voters).toEqual([2, 3, 4, 5, 6, 8, 9]);
    const tie = voteAll(s, {2: 1, 3: 7});
    expect(tie.events).toContainEqual({type: 'ElectionEnded', day: 1, sheriff: null, why: 'tie'});
    expect(tie.state.sheriff).toBeNull();
    const none = voteAll(endSpeeches(enlist(electionDay().state, [1, 7]).state), {});
    expect(none.events).toContainEqual({
      type: 'ElectionEnded',
      day: 1,
      sheriff: null,
      why: 'no_votes',
    });
  });

  it('at a deadline a 上警 pick stands and no pick is not running (the day section says so)', () => {
    let s = electionDay({timers: true}).state;
    s = play(s, {seat: 3}, {type: 'run', run: true}).state;
    s = play(s, {seat: 5}, {type: 'run', run: true}).state;
    s = play(s, {seat: 5}, {type: 'confirm'}).state;
    const [deadline] = werewolfRules.deadlines!(s);
    expect(deadline).toMatchObject({key: 'enlist', from: s.since});
    const r = play(s, 'system', deadline!.action, deadline!.at);
    expect(r.events[0]).toMatchObject({type: 'DefaultsApplied', stage: 'enlist', by: 'timeout'});
    expect(r.events).toContainEqual({type: 'RunsRevealed', day: 1, ran: [3, 5]});
  });
});

describe('the sheriff (06 §5)', () => {
  /** Nine seats: 1 elected sheriff, 4 dead at the first dawn — 4's step next. */
  const sheriffDay = () =>
    voteAll(endSpeeches(enlist(electionDay().state, [1, 7]).state), {2: 1, 3: 1, 4: 1}).state;

  it('chooses where the day’s speeches start — beside the night’s dead — and speaks last', () => {
    let s = passSteps(sheriffDay());
    expect(s.stage).toBe('direction');
    expect(werewolfRules.prompts(s, 1).map((p) => p.options.map((o) => o.arg))).toEqual([
      ['cw', 'ccw'],
    ]);
    expect(werewolfRules.view(s, 'public').direction).toEqual({seat: 1, cw: 5, ccw: 3});
    const cw = play(s, {seat: 1}, {type: 'direction', dir: 'cw'}).state;
    expect(cw.speeches!.order).toEqual([5, 6, 7, 8, 9, 2, 3, 1]);
    const ccw = play(s, {seat: 1}, {type: 'direction', dir: 'ccw'}).state;
    expect(ccw.speeches!.order).toEqual([3, 2, 9, 8, 7, 6, 5, 1]);
    // Nobody else chooses; at the deadline (or ⏭️) the speeches go clockwise.
    expect(rejected(decide(s, {seat: 2}, {type: 'direction', dir: 'cw'}))).toBe('not_your_turn');
    s = play(s, 'host', werewolfRules.skip!(s)!).state;
    expect(s.speeches!.order).toEqual([5, 6, 7, 8, 9, 2, 3, 1]);
  });

  it('starts beside the sheriff after a quiet night (警左 / 警右)', () => {
    let s = night(dealt(NINE, SHERIFF), {kill: 0}).state;
    s = enlist(s, [6]).state;
    expect(s.sheriff).toBe(6);
    expect(s.stage).toBe('direction');
    expect(werewolfRules.view(s, 'public').direction).toEqual({seat: 6, cw: 7, ccw: 5});
  });

  it('casts 1.5 votes in the exile vote: one ballot beside the sheriff’s outweighs one alone', () => {
    let s = passSteps(sheriffDay());
    s = endSpeeches(play(s, {seat: 1}, {type: 'direction', dir: 'cw'}).state);
    expect(s.vote).toMatchObject({kind: 'day'});
    // 1 (the sheriff) and 2 on 7: 2.5; 3 and 5 on 8: 2 — 7 is exiled.
    const r = voteAll(s, {1: 7, 2: 7, 3: 8, 5: 8});
    expect(r.events).toContainEqual(expect.objectContaining({type: 'VotesRevealed', exiled: 7}));
    expect(r.state.reveals.at(-1)).toMatchObject({sheriff: 1, exiled: 7});
    // Without the badge it would have tied.
    const tie = voteAll(s, {2: 7, 3: 8});
    expect(tie.state.reveals.at(-1)).toMatchObject({exiled: null, top: [7, 8]});
    // 1.5 against one: the sheriff's pick wins.
    const one = voteAll(s, {1: 7, 3: 8});
    expect(one.state.reveals.at(-1)).toMatchObject({exiled: 7});
  });

  it('hands the badge on at death, before the last words: passed to a living player, or torn up', () => {
    let s = night(dealt(NINE, SHERIFF), {kill: 1}).state;
    s = voteAll(endSpeeches(enlist(s, [1, 7]).state), {2: 1, 3: 1, 4: 1}).state;
    // 1, elected, died in the night: the badge first.
    expect(s.stage).toBe('badge');
    expect(werewolfRules.phase(s)).toBe('badge:1');
    expect(werewolfRules.view(s, 'public').badge).toEqual({seat: 1});
    expect(rejected(decide(s, {seat: 1}, {type: 'badge', target: 1}))).toBe('badge_target');
    const passed = hand(s, 1, 6);
    expect(passed.events).toContainEqual({type: 'BadgeMoved', seat: 1, to: 6, last: false});
    expect(passed.state.sheriff).toBe(6);
    expect(passed.state.stage).toBe('death');
    expect(passed.state.step).toMatchObject({seat: 1, lastWords: true});
    const torn = hand(s, 1, 0);
    expect(torn.state.sheriff).toBeNull();
    // Without a sheriff the day starts as before (no choice of direction).
    expect(passSteps(torn.state).stage).toBe('speech');
    // At a deadline (or ⏭️) the pick stands; with none, the badge is torn.
    const picked = play(s, {seat: 1}, {type: 'badge', target: 3}).state;
    expect(play(picked, 'host', werewolfRules.skip!(picked)!).state.sheriff).toBe(3);
    expect(play(s, 'host', werewolfRules.skip!(s)!).state.sheriff).toBeNull();
  });

  it('a sheriff idiot voted out shows the card, hands the badge on, and the badge never comes back', () => {
    let s = night(dealt(TWELVE, SHERIFF), {kill: 0}).state;
    s = enlist(s, [4]).state;
    expect(s.sheriff).toBe(4);
    s = endSpeeches(play(s, {seat: 4}, {type: 'direction', dir: 'cw'}).state);
    const r = voteAll(s, {1: 4, 2: 4, 3: 4});
    expect(types(r.events)).toEqual(expect.arrayContaining(['IdiotRevealed', 'BadgeBegan']));
    s = r.state;
    expect(s.stage).toBe('badge');
    expect(werewolfRules.prompts(s, 4)[0]!.options.map((o) => o.arg)).not.toContain('4');
    s = hand(s, 4, 2).state;
    expect(s.sheriff).toBe(2);
    expect(s.stage).toBe('night');
  });
});

describe('self-destruct (06 §5)', () => {
  /** Nine seats, no sheriff: day 1's speeches (4 died). */
  const dayOne = (settings = {}) => passSteps(night(dealt(NINE, settings), {kill: 4}).state);

  it('is a living werewolf’s, by day, typed — refused secretly to anyone else and at night', () => {
    const s = dayOne();
    expect(s.stage).toBe('speech');
    expect(decide(s, {seat: 5}, {type: 'boom'})).toEqual({rejected: 'boom_refused', secret: true});
    expect(decide(dealt(NINE), {seat: 7}, {type: 'boom'})).toEqual({
      rejected: 'boom_refused',
      secret: true,
    });
    expect(rejected(decide(dayOne({boom: false}), {seat: 7}, {type: 'boom'}))).toBe('boom_off');
    expect(werewolfRules.command!(s, 7, 'boom', '')).toEqual({type: 'boom'});
    expect(werewolfRules.command!(s, 7, 'table', '')).toBeUndefined();
  });

  it('kills the werewolf at once, without last words, and night falls after its step', () => {
    const r = play(dayOne(), {seat: 7}, {type: 'boom'});
    expect(types(r.events)).toEqual(['SelfDestructed', 'StepBegan']);
    expect(r.state.step).toMatchObject({seat: 7, lastWords: false});
    expect(r.state.deaths.at(-1)).toMatchObject({seat: 7, cause: 'boom', day: 1});
    const after = play(r.state, {seat: 7}, {type: 'pass'});
    expect(types(after.events)).toEqual(['StepPassed', 'NightFell']);
  });

  it('ends the game when the last werewolf self-destructs', () => {
    const s = dealt(['seer', 'witch', 'villager', 'villager', 'villager', 'wolf'], {});
    const day = passSteps(night(s, {kill: 0}).state);
    const r = play(day, {seat: 6}, {type: 'boom'});
    expect(r.events.at(-1)).toEqual({type: 'GameOver', winner: 'good', reason: 'wolves_dead'});
  });

  it('in the election loses the badge (the default), then tells the night’s deaths and goes to night', () => {
    const s = enlist(electionDay().state, [1, 7]).state;
    const r = play(s, {seat: 7}, {type: 'boom'});
    expect(types(r.events)).toEqual(['SelfDestructed', 'ElectionEnded', 'StepBegan']);
    expect(r.events[1]).toEqual({type: 'ElectionEnded', day: 1, sheriff: null, why: 'boom'});
    // The werewolf's step (no last words), then the dawn: 4 died, and has the first night's last words.
    const dawn = play(r.state, {seat: 7}, {type: 'pass'});
    expect(types(dawn.events)).toEqual(['StepPassed', 'DawnBroke', 'StepBegan']);
    expect(dawn.events[1]).toMatchObject({deaths: [{seat: 4, cause: 'wolves'}], dayOver: true});
    // No speeches, no vote: the night.
    expect(passSteps(dawn.state).stage).toBe('night');
  });

  it('under the next-day rule puts the election off to the next dawn, its candidates kept; a second loses it', () => {
    let s = enlist(electionDay({campaignBoom: 'next_day'}).state, [1, 5, 8]).state;
    const r = play(s, {seat: 8}, {type: 'boom'});
    expect(types(r.events)).toEqual(['SelfDestructed', 'ElectionDeferred', 'StepBegan']);
    s = passSteps(r.state);
    expect(s.stage).toBe('night');
    // Night 2: 2 dies; at dawn the election resumes with 1 and 5 — before the death is told.
    const next = night(s, {kill: 2});
    expect(next.events).toContainEqual({
      type: 'ElectionBegan',
      day: 2,
      at: expect.any(Number),
      resume: true,
    });
    s = next.state;
    expect(s.speeches).toMatchObject({kind: 'sheriff'});
    expect([...s.speeches!.order].sort()).toEqual([1, 5]);
    expect(s.alive[1]).toBe(true);
    // A second self-destruct loses the badge for good.
    const second = play(s, {seat: 9}, {type: 'boom'});
    expect(second.events).toContainEqual({
      type: 'ElectionEnded',
      day: 2,
      sheriff: null,
      why: 'boom',
    });
  });

  it('lets the white wolf king take one along — neither has last words; a hunter taken still shoots', () => {
    const roles: RoleId[] = [
      'seer',
      'witch',
      'hunter',
      'villager',
      'villager',
      'villager',
      'wolf',
      'wolf',
      'whiteWolf',
    ];
    const day = passSteps(night(dealt(roles), {kill: 4}).state);
    let s = play(day, {seat: 9}, {type: 'boom'}).state;
    expect(werewolfRules.view(s, {seat: 9}).ability).toBe('take');
    s = play(s, {seat: 9}, {type: 'aim', target: 3}).state;
    const take = play(s, {seat: 9}, {type: 'shoot'});
    expect(take.events).toContainEqual({type: 'Shot', seat: 9, target: 3});
    expect(take.state.shots.at(-1)).toMatchObject({seat: 9, target: 3, role: 'whiteWolf'});
    expect(take.state.deaths.at(-1)).toMatchObject({seat: 3, cause: 'take'});
    expect(take.state.step).toMatchObject({seat: 3, lastWords: false});
    expect(werewolfRules.view(take.state, {seat: 3}).ability).toBe('shoot');
  });

  it('is never an AI seat’s fallback, though a fake player makes it now and then (Q72; staging’s AI check)', () => {
    /** Seat 7, a werewolf, has the floor: each speaker before it ends their speech. */
    const floorTo7 = (start: WerewolfState) => {
      let s = start;
      for (let at = speakerOf(s.speeches!); at !== 7 && at !== null; at = speakerOf(s.speeches!)) {
        s = play(s, {seat: at}, {type: 'endSpeech'}).state;
      }
      expect(speakerOf(s.speeches!)).toBe(7);
      return s;
    };
    const day = floorTo7(dayOne());
    const campaign = floorTo7(enlist(electionDay().state, [1, 7]).state);
    for (const s of [day, campaign]) {
      const moves = (playsFor?: AutoplayFor) =>
        new Set(
          Array.from(
            {length: 400},
            (_, i) => werewolfRules.autoplay!(s, 7, createRng(`boom-${i}`), playsFor)?.type,
          ),
        );
      expect(moves()).toContain('boom');
      expect(moves('fake')).toEqual(moves());
      expect(moves('fallback')).not.toContain('boom');
      expect(moves('fallback')).toContain('endSpeech');
    }
  });
});

describe('the wolf king (P5)', () => {
  const roles: RoleId[] = [
    'seer',
    'witch',
    'hunter',
    'villager',
    'villager',
    'villager',
    'wolf',
    'wolf',
    'wolfKing',
  ];

  it('shoots when exiled — after aiming and confirming — and the one shot has last words', () => {
    let s = endSpeeches(passSteps(night(dealt(roles), {kill: 4}).state));
    s = voteAll(s, {1: 9, 2: 9, 3: 9}).state;
    expect(s.step).toMatchObject({seat: 9, lastWords: true});
    s = play(s, {seat: 9}, {type: 'aim', target: 1}).state;
    const r = play(s, {seat: 9}, {type: 'shoot'});
    expect(r.state.shots.at(-1)).toMatchObject({seat: 9, target: 1, role: 'wolfKing'});
    expect(r.state.step).toMatchObject({seat: 1, lastWords: true});
  });

  it('shoots when the pack kills him, not when poisoned, shot, or self-destructed', () => {
    const own = night(dealt(roles), {kill: 9}).state;
    expect(own.step).toMatchObject({seat: 9});
    expect(werewolfRules.view(own, {seat: 9}).ability).toBe('shoot');
    const poisoned = play(
      night(dealt(roles), {kill: 0, poison: 9}).state,
      {seat: 9},
      {type: 'aim', target: 1},
    ).state;
    expect(decide(poisoned, {seat: 9}, {type: 'shoot'})).toEqual({
      rejected: 'poisoned',
      secret: true,
    });
    // The hunter killed in the night shoots the wolf king: a skill's death, no shot.
    let shot = play(
      night(dealt(roles), {kill: 3}).state,
      {seat: 3},
      {type: 'aim', target: 9},
    ).state;
    shot = play(shot, {seat: 3}, {type: 'shoot'}).state;
    expect(shot.step).toMatchObject({seat: 9, lastWords: true});
    const lost = play(shot, {seat: 9}, {type: 'aim', target: 1}).state;
    expect(decide(lost, {seat: 9}, {type: 'shoot'})).toEqual({
      rejected: 'ability_lost',
      secret: true,
    });
    const boomed = play(passSteps(night(dealt(roles), {kill: 0}).state), {seat: 9}, {type: 'boom'});
    expect(werewolfRules.view(boomed.state, {seat: 9}).ability).toBe('lost');
  });
});

describe('the knight (P5)', () => {
  const roles: RoleId[] = [
    'seer',
    'witch',
    'knight',
    'villager',
    'villager',
    'villager',
    'wolf',
    'wolf',
    'wolfKing',
  ];
  /** Day 1's speeches, nobody dead (a quiet night). */
  const speeches = (settings = {}) => night(dealt(roles, settings), {kill: 0}).state;

  it('duels a werewolf by day: it dies — no last words, no shot, even the wolf king — and night falls', () => {
    const s = speeches();
    expect(s.stage).toBe('speech');
    expect(werewolfRules.command!(s, 3, 'duel', '9')).toEqual({type: 'duel', target: 9});
    const r = play(s, {seat: 3}, {type: 'duel', target: 9});
    expect(types(r.events)).toEqual(['Dueled', 'NightFell']);
    expect(r.state.deaths.at(-1)).toMatchObject({seat: 9, cause: 'duel', day: 1});
    expect(r.state.duels).toEqual([{day: 1, seat: 3, target: 9, wolf: true}]);
  });

  it('dies when the one duelled is good, and the speeches go on without him', () => {
    let s = speeches();
    const order = s.speeches!.order;
    const r = play(s, {seat: 3}, {type: 'duel', target: 5});
    expect(types(r.events)).toEqual(['Dueled']);
    s = r.state;
    expect(s.alive[2]).toBe(false);
    expect(s.stage).toBe('speech');
    expect(s.speeches!.order).toEqual(order.filter((x) => x !== 3));
    // Once a game: the knight is out, and his duel is spent anyway.
    expect(decide(s, {seat: 3}, {type: 'duel', target: 7})).toEqual({
      rejected: 'duel_refused',
      secret: true,
    });
  });

  it('can’t duel in the election, at night, twice, or a seat that isn’t there — all refused secretly', () => {
    const election = enlist(night(dealt(roles, SHERIFF), {kill: 0}).state, [1, 3]).state;
    expect(election.speeches!.kind).toBe('sheriff');
    expect(decide(election, {seat: 3}, {type: 'duel', target: 7})).toEqual({
      rejected: 'duel_refused',
      secret: true,
    });
    expect(rejected(decide(dealt(roles), {seat: 3}, {type: 'duel', target: 7}))).toBe(
      'duel_refused',
    );
    expect(decide(speeches(), {seat: 3}, {type: 'duel', target: 3})).toEqual({
      rejected: 'duel_target',
      params: {seat: 3},
      secret: true,
    });
    expect(decide(speeches(), {seat: 4}, {type: 'duel', target: 7})).toEqual({
      rejected: 'duel_refused',
      secret: true,
    });
    expect(werewolfRules.command!(speeches(), 3, 'duel', '')).toEqual({
      rejected: 'duel_usage',
      secret: true,
    });
    expect(werewolfRules.command!(speeches(), 3, 'duel', '５ 號')).toEqual({
      type: 'duel',
      target: 5,
    });
  });

  it('a sheriff knight who loses his duel hands the badge on, then the speeches go on', () => {
    let s = night(dealt(roles, SHERIFF), {kill: 0}).state;
    s = enlist(s, [3]).state;
    expect(s.sheriff).toBe(3);
    s = play(s, {seat: 3}, {type: 'direction', dir: 'cw'}).state;
    const r = play(s, {seat: 3}, {type: 'duel', target: 5});
    expect(types(r.events)).toEqual(['Dueled', 'BadgeBegan']);
    const after = hand(r.state, 3, 1);
    expect(after.events).toContainEqual({type: 'BadgeMoved', seat: 3, to: 1, last: true});
    expect(types(after.events).at(-1)).toBe('SpeechesResumed');
    expect(after.state.stage).toBe('speech');
    expect(after.state.sheriff).toBe(1);
  });
});

describe('⚡ 發動技能 (P5’s live check)', () => {
  const roles: RoleId[] = [
    'seer',
    'witch',
    'knight',
    'villager',
    'villager',
    'villager',
    'wolf',
    'wolf',
    'whiteWolf',
  ];
  /** Day 1's speeches, nobody dead (a quiet night). */
  const speeches = (settings = {}) => night(dealt(roles, settings), {kill: 0}).state;
  const args = (s: WerewolfState, seat: number, key: string) =>
    werewolfRules
      .prompts(s, seat)
      .find((p) => p.key === key)
      ?.options.map((o) => o.arg);
  const open = (s: WerewolfState, seat: number) =>
    play(s, {seat}, {type: 'ability', open: true}).state;

  it('is on every living player’s latest prompt by day, the same whatever the role, and nobody waits on it', () => {
    const s = speeches();
    const speaker = s.speeches!.order[0]!;
    for (const seat of living(s)) {
      const prompts = werewolfRules.prompts(s, seat);
      const last = prompts.at(-1)!;
      expect(last.options.at(-1)).toMatchObject({arg: 'ab', aside: true});
      expect(last.key).toBe(seat === speaker ? 'speech' : 'ability');
      if (seat !== speaker) expect(prompts.some(isOpen)).toBe(false);
    }
    // A villager's, the knight's and a werewolf's are the same prompt.
    const listeners = [4, 3, 9].filter((x) => x !== speaker);
    const seen = listeners.map((seat) => werewolfRules.prompts(s, seat));
    for (const p of seen) expect(p).toEqual(seen[0]);
    expect(werewolfRules.awaited!(s)).toEqual([speaker]);
  });

  const mineOf = (s: WerewolfState, seat: number) =>
    werewolfRules.prompts(s, seat).find((p) => p.key === 'ability')?.context?.['mine'];

  it('opens a screen of the seat’s own abilities — the knight’s ⚔️, a werewolf’s 💥, nothing else — and closes it', () => {
    const s = speeches();
    const r = play(s, {seat: 4}, {type: 'ability', open: true});
    // The same event whoever opens it: the log names no role.
    expect(types(r.events)).toEqual(['AbilityOpened']);
    expect(args(r.state, 4, 'ability')).toEqual(['c']);
    expect(mineOf(r.state, 4)).toBe('none');
    expect(args(open(s, 3), 3, 'ability')).toEqual([
      'd1',
      'd2',
      'd4',
      'd5',
      'd6',
      'd7',
      'd8',
      'd9',
      'c',
    ]);
    expect(mineOf(open(s, 3), 3)).toBe('duel');
    expect(args(open(s, 7), 7, 'ability')).toEqual(['b', 'c']);
    expect(mineOf(open(s, 7), 7)).toBe('boom');
    expect(mineOf(open(s, 9), 9)).toBe('take');
    expect(werewolfRules.view(r.state, 'public')).toEqual(werewolfRules.view(s, 'public'));
    expect(decide(r.state, {seat: 4}, {type: 'ability', open: true})).toEqual([]);
    const closed = play(r.state, {seat: 4}, {type: 'ability', open: false});
    expect(types(closed.events)).toEqual(['AbilityClosed']);
    expect(args(closed.state, 4, 'ability')).toEqual(['ab']);
    // The dead have no ⚡.
    expect(
      rejected(
        decide(
          passSteps(night(dealt(roles), {kill: 4}).state),
          {seat: 4},
          {type: 'ability', open: true},
        ),
      ),
    ).toBe('not_alive');
  });

  it('does what /boom and /duel do, and still refuses them secretly to anyone else', () => {
    const s = speeches();
    expect(decide(open(s, 4), {seat: 4}, {type: 'boom'})).toEqual({
      rejected: 'boom_refused',
      secret: true,
    });
    expect(decide(open(s, 7), {seat: 7}, {type: 'duel', target: 9})).toEqual({
      rejected: 'duel_refused',
      secret: true,
    });
    const boom = play(open(s, 9), {seat: 9}, {type: 'boom'});
    expect(types(boom.events)).toEqual(['SelfDestructed', 'StepBegan']);
    expect(boom.state.armed).toEqual([]);
    const duel = play(open(s, 3), {seat: 3}, {type: 'duel', target: 8});
    expect(types(duel.events)).toEqual(['Dueled', 'NightFell']);
    expect(duel.state.armed).toEqual([]);
  });

  it('closes every open screen when the day stops talking, and says why an ability waits', () => {
    let s = open(open(speeches(), 4), 5);
    expect(s.armed).toEqual([4, 5]);
    s = endSpeeches(s);
    expect(s.stage).toBe('vote');
    expect(s.armed).toEqual([]);
    // The exile vote: no ⚡ (no ability may be used then).
    for (const seat of living(s)) {
      for (const p of werewolfRules.prompts(s, seat))
        expect(p.options.some((o) => o.aside)).toBe(false);
    }
    expect(rejected(decide(s, {seat: 4}, {type: 'ability', open: true}))).toBe('stale');
    // The self-destruct off: a werewolf reads so; the knight duels until it is used.
    const noBoom = speeches({boom: false});
    expect(args(open(noBoom, 7), 7, 'ability')).toEqual(['c']);
    expect(mineOf(open(noBoom, 7), 7)).toBe('boom_off');
    const used = play(noBoom, {seat: 3}, {type: 'duel', target: 4}).state;
    expect(used.stage).toBe('speech');
    expect(werewolfRules.prompts(used, 5).some((p) => p.key === 'ability')).toBe(false);
    // In the election (the live check): the knight reads that the duel waits; a werewolf may self-destruct.
    const enlisting = night(dealt(roles, SHERIFF), {kill: 0}).state;
    expect(enlisting.stage).toBe('enlist');
    expect(args(open(enlisting, 3), 3, 'ability')).toEqual(['c']);
    expect(mineOf(open(enlisting, 3), 3)).toBe('duel_later');
    expect(args(open(enlisting, 8), 8, 'ability')).toEqual(['b', 'c']);
    expect(args(enlisting, 5, 'enlist')).toEqual(['y', 'n', 'ok', 'ab']);
    // At night, nothing.
    expect(
      werewolfRules
        .prompts(dealt(roles), 4)
        .flatMap((p) => p.options)
        .some((o) => o.aside),
    ).toBe(false);
  });
});

describe('statistics (P5, 08 §4.3)', () => {
  const roles: RoleId[] = [
    'seer',
    'witch',
    'knight',
    'villager',
    'villager',
    'villager',
    'wolf',
    'wolf',
    'wolfKing',
  ];

  it('counts the badge, elections won, a duel, a self-destruct and the days survived', () => {
    let s = night(dealt(roles, SHERIFF), {kill: 4}).state;
    s = enlist(s, [3]).state; // 3 runs alone: the sheriff; 4 died
    s = passSteps(s);
    s = play(s, {seat: 3}, {type: 'direction', dir: 'cw'}).state;
    s = play(s, {seat: 3}, {type: 'duel', target: 7}).state; // a wolf: night 2
    s = passSteps(night(s, {kill: 5}).state);
    s = play(s, {seat: 3}, {type: 'direction', dir: 'cw'}).state;
    s = passSteps(play(s, {seat: 8}, {type: 'boom'}).state); // night 3
    s = passSteps(night(s, {kill: 1}).state);
    s = endSpeeches(play(s, {seat: 3}, {type: 'direction', dir: 'cw'}).state);
    // The last wolf exiled: good wins at once (no shot — the game is over).
    s = voteAll(s, {2: 9, 3: 9, 6: 9}).state;
    expect(s.stage).toBe('over');
    expect(s.reason).toBe('wolves_dead');
    const stats = new Map(werewolfRules.stats!(s).map((x) => [x.seat, x.stats]));
    expect(stats.get(3)).toMatchObject({
      sheriff: 1,
      sheriffWins: 1,
      elected: 1,
      duels: 1,
      duelsWolf: 1,
    });
    expect(stats.get(8)).toMatchObject({booms: 1, daysSurvived: 2});
    expect(stats.get(9)).toMatchObject({exiled: 1, shots: 0});
    expect(stats.get(4)).toMatchObject({diedNight1: 1, daysSurvived: 0});
    expect(stats.get(2)).toMatchObject({daysSurvived: 3, daysGames: 1});
  });

  it('counts the wolf king’s shots on good players', () => {
    let s = endSpeeches(passSteps(night(dealt(roles), {kill: 4}).state));
    s = voteAll(s, {1: 9, 2: 9, 3: 9}).state;
    s = play(play(s, {seat: 9}, {type: 'aim', target: 6}).state, {seat: 9}, {type: 'shoot'}).state;
    const stats = new Map(werewolfRules.stats!(s).map((x) => [x.seat, x.stats]));
    expect(stats.get(9)).toMatchObject({shots: 1, shotsGood: 1, exiled: 1});
  });
});

describe('a seat that leaves (Q22; the review before P6, F9)', () => {
  const left = (s: WerewolfState, seat: number) => play(s, 'system', {type: 'left', seat}).state;
  const remove = (s: WerewolfState, seat: number) => play(s, 'host', {type: 'remove', seat});
  /** Everyone living but `skip` says whether they run (the seats in `runs` do) and confirms. */
  const decideRuns = (state: WerewolfState, runs: number[], skip: number) => {
    let s = state;
    for (const seat of living(s).filter((x) => x !== skip)) {
      s = play(s, {seat}, {type: 'run', run: runs.includes(seat)}).state;
      s = play(s, {seat}, {type: 'confirm'}).state;
    }
    return s;
  };

  it('stays alive until the host takes it out: then dead, cause left, no step, its role hidden', () => {
    const s = left(dealt(NINE), 5);
    expect(werewolfRules.view(s, 'public').departed).toEqual([5]);
    expect(s.alive[4]).toBe(true);
    expect(werewolfRules.leave!(s, 5)).toEqual({type: 'left', seat: 5});
    expect(play(s, 'system', {type: 'left', seat: 5}).events).toEqual([]);
    expect(werewolfRules.remove!(s, 5)).toEqual({type: 'remove', seat: 5});
    expect(werewolfRules.remove!(s, 4)).toBeUndefined();
    expect(rejected(decide(s, 'host', {type: 'remove', seat: 4}))).toBe('not_departed');
    expect(rejected(decide(s, {seat: 1}, {type: 'remove', seat: 5}))).toBe('not_a_seat');
    const r = remove(s, 5);
    expect(types(r.events)).toEqual(['SeatRemoved']);
    expect(r.state.alive[4]).toBe(false);
    const v = werewolfRules.view(r.state, {seat: 1});
    expect(v.deaths).toContainEqual({seat: 5, cause: 'left', night: null, day: 1});
    expect(v.roles).toBeNull();
    expect(r.state.log.at(-1)).toEqual({type: 'left', day: 1, seat: 5, badge: false});
    expect(werewolfRules.remove!(r.state, 5)).toBeUndefined();
    expect(rejected(decide(r.state, 'host', {type: 'remove', seat: 5}))).toBe('not_alive');
  });

  it('at night: its move is gone, and a pack waiting only for it decides — the witch’s turn opens', () => {
    let s = dealt(NINE);
    s = pickAt(pickAt(s, 8, 4).state, 9, 4).state;
    expect(s.tonight!.kill).toBeNull();
    s = remove(left(s, 7), 7).state;
    expect(s.tonight!.kill).toBe(4);
    expect(werewolfRules.view(s, {seat: 2}).witchTurn).toBe(true);
    // The seer, still to check, and now the witch: never the seat that left.
    expect(werewolfRules.awaited!(s)).toEqual([1, 2]);
  });

  it('runs the win check: the last werewolf taken out ends the game, and nobody who left is credited', () => {
    let s = left(left(left(dealt(NINE), 7), 8), 9);
    s = remove(remove(s, 7).state, 8).state;
    const r = remove(s, 9);
    expect(r.events.at(-1)).toEqual({type: 'GameOver', winner: 'good', reason: 'wolves_dead'});
    const results = werewolfRules.outcome(r.state)!.results;
    expect(results.find((x) => x.seat === 9)).toMatchObject({won: false, left: true});
    expect(results.find((x) => x.seat === 1)).not.toHaveProperty('left');
  });

  it('in a speech: its turn passes; the last speaker gone opens the vote', () => {
    const s = night(dealt(NINE), {kill: 0}).state;
    const [first, second] = s.speeches!.order;
    const r = remove(left(s, first!), first!);
    expect(r.state.speeches!.order).not.toContain(first);
    expect(werewolfRules.phase(r.state)).toBe(`speech:1:day:${second}`);
    let t = s;
    const order = s.speeches!.order;
    for (const seat of order.slice(0, -1)) t = play(t, {seat}, {type: 'endSpeech'}).state;
    const lastOne = order.at(-1)!;
    expect(types(remove(left(t, lastOne), lastOne).events)).toEqual(['SeatRemoved', 'VoteBegan']);
  });

  it('in a vote: out of the voters and the candidates; a ballot for it is cast again; the last ✅ reveals', () => {
    let s = endSpeeches(night(dealt(NINE), {kill: 0}).state);
    s = castAt(castAt(s, 1, 5).state, 2, 5).state;
    for (const seat of [3, 4, 6, 7, 8, 9]) s = castAt(s, seat, 7).state;
    const r = remove(left(s, 5), 5);
    expect(types(r.events)).toEqual(['SeatRemoved']);
    expect(r.state.vote!.voters).not.toContain(5);
    expect(r.state.vote!.candidates).not.toContain(5);
    expect(r.state.vote!.ballots[0]).toBeNull();
    expect(r.state.vote!.confirmed[0]).toBe(false);
    expect(werewolfRules.awaited!(r.state)).toEqual([1, 2]);
    s = castAt(r.state, 1, 7).state;
    expect(types(castAt(s, 2, 7).events)).toContain('VotesRevealed');
    // The last voter gone: the vote is revealed with the departure.
    let t = endSpeeches(night(dealt(NINE), {kill: 0}).state);
    for (const seat of [1, 2, 3, 4, 6, 7, 8, 9]) t = castAt(t, seat, 7).state;
    expect(types(remove(left(t, 5), 5).events)).toEqual([
      'SeatRemoved',
      'VotesRevealed',
      'Exiled',
      'StepBegan',
    ]);
  });

  it('in the election: the last undecided gone tells who runs; a candidate gone may leave one, elected', () => {
    let s = night(dealt(NINE, SHERIFF), {kill: 0}).state;
    expect(s.stage).toBe('enlist');
    s = decideRuns(s, [1, 2], 6);
    const r = remove(left(s, 6), 6);
    expect(types(r.events)).toEqual(['SeatRemoved', 'RunsRevealed', 'SpeechesBegan']);
    const gone = remove(left(r.state, 2), 2);
    expect(gone.events[1]).toEqual({type: 'ElectionEnded', day: 1, sheriff: 1, why: 'alone'});
  });

  it('a sheriff gone: the badge is lost — at the choice of the day’s order, the speeches start without them', () => {
    let s = night(dealt(NINE, SHERIFF), {kill: 0}).state;
    s = decideRuns(s, [3], 0);
    expect(s.stage).toBe('direction');
    const r = remove(left(s, 3), 3);
    expect(types(r.events)).toEqual(['SeatRemoved', 'SpeechesBegan']);
    expect(r.state.sheriff).toBeNull();
    expect(r.state.log.find((m) => m.type === 'left')).toEqual({
      type: 'left',
      day: 1,
      seat: 3,
      badge: true,
    });
  });

  it('an idiot sheriff gone at his badge step loses the badge, and the night falls', () => {
    let s = night(dealt(TWELVE, SHERIFF), {kill: 0}).state;
    s = decideRuns(s, [4], 0);
    s = play(s, {seat: 4}, {type: 'direction', dir: 'cw'}).state;
    s = endSpeeches(s);
    const ballots = Object.fromEntries(living(s).map((x) => [x, x === 4 ? 5 : 4]));
    s = voteAll(s, ballots).state;
    expect(s.stage).toBe('badge');
    expect(s.badge?.seat).toBe(4);
    const r = remove(left(s, 4), 4);
    expect(types(r.events)).toEqual(['SeatRemoved', 'NightFell']);
    expect(r.state.sheriff).toBeNull();
  });
});

describe('the review before P6’s rules questions (Q24, F16)', () => {
  it('lets a voter vote for themselves — unless the table’s custom says not (Q24)', () => {
    const at = (settings: Partial<WerewolfSettings>) =>
      endSpeeches(night(dealt(NINE, settings), {kill: 0}).state);
    const args = (s: WerewolfState, seat: number) =>
      werewolfRules.prompts(s, seat)[0]!.options.map((o) => o.arg);
    expect(args(at({}), 4)).toContain('4');
    const strict = at({selfVote: false});
    expect(args(strict, 4)).not.toContain('4');
    expect(args(strict, 4)).toContain('5');
    expect(rejected(decide(strict, {seat: 4}, {type: 'vote', target: 4}))).toBe('vote_self');
    expect(werewolfRules.view(strict, 'public').settings.selfVote).toBe(false);
    // A deal from before the setting existed plays as it did: allowed.
    const old = at({});
    const {selfVote: _, ...settings} = old.settings;
    expect(args({...old, settings: settings as WerewolfSettings}, 4)).toContain('4');
    // Appended after the review's fields (a ⚙️ button carries its field's index); the two-part night came after it.
    expect(werewolfSettings.fields.at(-2)).toMatchObject({key: 'selfVote', group: 'houserules'});
    expect(werewolfSettings.fields.at(-1)).toMatchObject({key: 'twoPart'});
  });

  it('skips the sheriff election when the held night’s deaths decide the game (F16)', () => {
    // 屠邊 with one god: the wolves kill the seer, and every god is dead at dawn.
    const roles: RoleId[] = ['seer', 'villager', 'villager', 'villager', 'wolf', 'wolf'];
    const r = night(dealt(roles, SHERIFF), {kill: 1});
    expect(types(r.events)).not.toContain('ElectionBegan');
    expect(r.events.at(-1)).toEqual({type: 'GameOver', winner: 'wolves', reason: 'gods_dead'});
    // A night that decides nothing still holds the election first.
    const quiet = night(dealt(roles, SHERIFF), {kill: 2});
    expect(types(quiet.events)).toContain('ElectionBegan');
  });
});

describe('上帝視角 after one’s own steps (the two-account live check, 15 L1)', () => {
  // A dead player saw every role during their own last words: a hunter's aim, a white wolf king's take and a sheriff's
  // badge would have been made knowing every role. The sight comes once the seat's own badge and step are over.
  const sight = (s: WerewolfState, seat: number) => werewolfRules.view(s, {seat}).deadSight;

  it('waits for a dead sheriff’s badge and step', () => {
    let s = night(dealt(NINE, {...SHERIFF, deadSeeAll: true}), {kill: 1}).state;
    s = voteAll(endSpeeches(enlist(s, [1, 7]).state), {2: 1, 3: 1, 4: 1}).state;
    expect(s.stage).toBe('badge');
    expect(sight(s, 1)).toBeNull();
    s = hand(s, 1, 6).state;
    expect(s.step?.seat).toBe(1);
    expect(sight(s, 1)).toBeNull();
    s = play(s, {seat: 1}, {type: 'pass'}).state;
    expect(sight(s, 1)).toEqual(NINE);
  });

  it('waits for each of a dawn’s dead in turn — the hunter at his aim, the next one in the queue', () => {
    let s = night(dealt(NINE, {deadSeeAll: true}), {kill: 3, poison: 5}).state;
    expect(s.queue).toEqual([3, 5]);
    expect(sight(s, 3)).toBeNull();
    expect(sight(s, 5)).toBeNull();
    s = play(s, {seat: 3}, {type: 'aim', target: 7}).state;
    expect(sight(s, 3)).toBeNull();
    s = play(s, {seat: 3}, {type: 'shoot'}).state;
    // 7, shot, has a step of their own now; 3 is done.
    expect(sight(s, 3)).toEqual(NINE);
    expect(sight(s, 7)).toBeNull();
    expect(sight(s, 5)).toBeNull();
    s = passSteps(s);
    for (const seat of [3, 5, 7]) expect(sight(s, seat)).toEqual(NINE);
    // The living never get it, nor anyone at a table without 上帝視角.
    expect(sight(s, 1)).toBeNull();
    expect(sight(passSteps(night(dealt(NINE), {kill: 3}).state), 3)).toBeNull();
  });
});
