import {createRng, isRejection} from '@boardless/engine';
import {describe, expect, it} from 'vitest';
import {composition, DEFAULT_SETTINGS, werewolfSettings} from '../src/settings.js';
import {PRESETS, winner, type RoleId} from '../src/roles.js';
import {
  werewolfRules,
  type WerewolfAction,
  type WerewolfEvent,
  type WerewolfState,
} from '../src/rules.js';
import {
  castAt,
  chooseAt,
  confirmAt,
  dawn,
  dealt,
  decide,
  endSpeeches,
  NINE,
  night,
  passSteps,
  pickAt,
  play,
  T0,
  TEN,
  TWELVE,
  voteAll,
  witchAsks,
} from './helpers.js';

const types = (events: readonly WerewolfEvent[]) => events.map((e) => e.type);
const deathsAt = (events: readonly WerewolfEvent[]) =>
  events.flatMap((e) => (e.type === 'DawnBroke' ? e.deaths : []));
const rejected = (r: unknown) => (isRejection(r) ? r.rejected : 'accepted');

describe('the setup (06 §2)', () => {
  it('deals the preset at every count: the wolves, the gods, the villagers filling up', () => {
    for (let players = 6; players <= 12; players++) {
      const roles = composition(DEFAULT_SETTINGS, players)!;
      const preset = PRESETS[players]!;
      expect(roles).toHaveLength(players);
      expect(roles.filter((r) => r === 'wolf')).toHaveLength(preset.wolves);
      for (const god of preset.gods) expect(roles.filter((r) => r === god)).toHaveLength(1);
      expect(roles.filter((r) => r === 'villager')).toHaveLength(
        players - preset.wolves - preset.gods.length,
      );
    }
    // The two standard games: 預女獵 at nine, 預女獵白 at twelve.
    expect(composition(DEFAULT_SETTINGS, 9)).toEqual(NINE);
    expect(composition(DEFAULT_SETTINGS, 12)).toEqual(TWELVE);
    expect(composition(DEFAULT_SETTINGS, 5)).toBeNull();
  });

  it('lets the host pick the gods and the wolves, explaining what can’t be dealt', () => {
    const custom = {...DEFAULT_SETTINGS, roles: 'custom' as const};
    // 12 with the guard instead of the idiot (06 §2's alternative).
    expect(composition({...custom, guard: true, wolves: 4}, 12)).toEqual([
      'seer',
      'witch',
      'hunter',
      'guard',
      'villager',
      'villager',
      'villager',
      'villager',
      'wolf',
      'wolf',
      'wolf',
      'wolf',
    ]);
    const issues = (s: Partial<typeof custom>, n: number) =>
      werewolfSettings.validate({...custom, ...s}, n, 'in_person').map((i) => i.code);
    expect(issues({wolves: 3}, 6)).toEqual(['too_many_wolves']);
    expect(issues({wolves: 2}, 6)).toEqual([]);
    expect(issues({seer: false, witch: false, hunter: false}, 8)).toEqual(['sides_needs_god']);
    expect(issues({seer: false, witch: false, hunter: false, win: 'all'}, 8)).toEqual([]);
    expect(issues({guard: true, idiot: true, wolves: 2}, 6)).toEqual(['too_many_roles']);
    expect(issues({guard: true, wolves: 2}, 6)).toEqual(['sides_needs_villager']);
    // "0" means as many wolves as the preset deals at the count.
    expect(composition({...custom, wolves: 0}, 9)!.filter((r) => r === 'wolf')).toHaveLength(3);
  });

  it('defaults to decoys, a shortest night and no timers in person; deadlines and 上帝視角 online', () => {
    expect(werewolfSettings.defaults(9, 'in_person')).toMatchObject({
      decoys: true,
      nightMin: 20,
      timers: false,
      deadSeeAll: false,
    });
    expect(werewolfSettings.defaults(9, 'online')).toMatchObject({
      decoys: false,
      nightMin: 0,
      timers: true,
      deadSeeAll: true,
    });
  });

  it('opens with night 1, everyone’s task fixed at nightfall', () => {
    const events = werewolfRules.setup({
      players: 9,
      settings: werewolfSettings.defaults(9, 'online'),
      mode: 'online',
      rng: createRng('setup'),
      now: T0,
    });
    expect(types(events)).toEqual(['Dealt', 'NightFell']);
    const state = events.reduce(werewolfRules.evolve, werewolfRules.initial());
    expect(werewolfRules.phase(state)).toBe('night:1');
    const tasks = state.tonight!.tasks;
    state.roles.forEach((role, i) => {
      const expected =
        role === 'wolf' ? 'kill' : role === 'seer' ? 'check' : role === 'witch' ? 'witch' : null;
      expect(tasks[i]).toBe(expected);
    });
  });
});

describe('dawn (06 §4): every combination of guard, save, poison and target', () => {
  // 10 seats: 1 seer, 2 witch, 3 hunter, 4 guard, 5–7 villagers, 8–10 wolves.
  const at = (opts: Parameters<typeof night>[1], settings = {}) =>
    deathsAt(night(dealt(TEN, settings), opts).events);

  it('a quiet night when the wolves kill nobody (空刀)', () => {
    expect(at({kill: 0})).toEqual([]);
  });

  it('the wolves’ target dies when neither guarded nor saved', () => {
    expect(at({kill: 5})).toEqual([{seat: 5, cause: 'wolves'}]);
  });

  it('guarded alone, or saved alone, survives', () => {
    expect(at({kill: 5, guard: 5})).toEqual([]);
    expect(at({kill: 5, save: true})).toEqual([]);
  });

  it('guarded and saved at once dies (同守同救) — or survives under the house rule', () => {
    expect(at({kill: 5, guard: 5, save: true})).toEqual([{seat: 5, cause: 'wolves'}]);
    expect(at({kill: 5, guard: 5, save: true}, {guardSaveClash: 'survives'})).toEqual([]);
  });

  it('the poisoned die whatever the guard did; the wolves’ kill comes first', () => {
    expect(at({kill: 5, poison: 6})).toEqual([
      {seat: 5, cause: 'wolves'},
      {seat: 6, cause: 'poison'},
    ]);
    expect(at({kill: 0, guard: 6, poison: 6})).toEqual([{seat: 6, cause: 'poison'}]);
  });

  it('the wolves and the poison on one seat are one death, by poison (the hunter can’t shoot)', () => {
    // The witch can't see the target once her antidote is gone: she poisons blindly.
    let s = night(dealt(TEN), {kill: 5, save: true}).state; // night 1: she saves
    s = endSpeeches(passSteps(s));
    s = voteAll(s, {}).state; // everyone abstains: nobody out, night 2
    expect(s.stage).toBe('night');
    const {events, state} = night(s, {kill: 3, poison: 3});
    expect(deathsAt(events)).toEqual([{seat: 3, cause: 'poison'}]);
    // The hunter's step: he may aim, like anyone (F10), but 💥 is refused (a secret popup); only ⏭️ ends it.
    expect(state.stage).toBe('death');
    expect(state.step).toMatchObject({seat: 3});
    const aimed = play(state, {seat: 3}, {type: 'aim', target: 8}).state;
    expect(decide(aimed, {seat: 3}, {type: 'shoot'})).toEqual({rejected: 'poisoned', secret: true});
  });
});

describe('the witch (06 §1, §3)', () => {
  /** The wolves (7, 8, 9) all on `target`: the witch's turn opens. */
  const wolvesOn = (s: WerewolfState, target: number) =>
    pickAt(pickAt(pickAt(s, 7, target).state, 8, target).state, 9, target).state;

  it('saves herself on the first night only (the default), never on a later one', () => {
    const s = night(dealt(NINE), {kill: 2, save: true}).state;
    expect(s.alive[1]).toBe(true);
    expect(s.antidote).toBe(false);
    // Under "never" she isn't asked about the antidote at all: her pick is the poison, and not on herself.
    const never = wolvesOn(dealt(NINE, {witchSelfSave: 'never'}), 2);
    expect(witchAsks(never, 2)).toBe('poison');
    expect(rejected(decide(never, {seat: 2}, {type: 'night', target: 2}))).toBe(
      'witch_poison_self',
    );
    // Night 2, the antidote still hers: by default she can't save herself; under "always" she can.
    const second = (rule: 'first_night' | 'always') => {
      let n = night(dealt(NINE, {witchSelfSave: rule}), {kill: 0}).state;
      n = voteAll(endSpeeches(n), {}).state;
      return wolvesOn(n, 2);
    };
    expect(witchAsks(second('first_night'), 2)).toBe('poison');
    expect(witchAsks(second('always'), 2)).toBe('save');
    expect(rejected(decide(second('always'), {seat: 2}, {type: 'night', target: 2}))).toBe(
      'accepted',
    );
  });

  it('is asked about the antidote first, can change her answer until ✅, and uses one potion a night', () => {
    let s = dealt(NINE);
    expect(decide(s, {seat: 2}, {type: 'night', target: 4})).toEqual({
      rejected: 'witch_wait',
      secret: true,
    });
    expect(werewolfRules.prompts(s, 2)).toEqual([]);
    s = wolvesOn(s, 4);
    // Online the witch's prompt opens only now, with the narrator's first question: the antidote. Anyone but the
    // target is refused (secretly) — the poison comes next.
    expect(werewolfRules.prompts(s, 2)).toHaveLength(1);
    expect(witchAsks(s, 2)).toBe('save');
    expect(decide(s, {seat: 2}, {type: 'night', target: 5})).toEqual({
      rejected: 'witch_save_only',
      params: {seat: 4},
      secret: true,
    });
    // 🙅, then 4 (a tap by mistake can be changed: the live check); ✅ makes it the night's potion.
    s = chooseAt(chooseAt(s, 2, 0).state, 2, 4).state;
    expect(s.tonight!.witch).toBeNull();
    expect(werewolfRules.view(s, {seat: 2}).myPick).toBe(4);
    s = confirmAt(s, 2).state;
    expect(s.tonight!.witch).toEqual({save: true, poison: 0});
    expect(s.antidote).toBe(false);
    expect(s.poison).toBe(true);
    // A save is the night's one potion: no poison question, the prompt is done.
    expect(witchAsks(s, 2)).toBeNull();
    expect(werewolfRules.prompts(s, 2)[0]!.options).toEqual([]);
    expect(decide(s, {seat: 2}, {type: 'night', target: 5})).toEqual({rejected: 'confirmed'});
    expect(werewolfRules.awaited!(s)).toEqual([1]);
  });

  it('says no to the antidote, then may poison anyone but herself — the wolves’ target too', () => {
    let s = wolvesOn(dealt(NINE), 4);
    // 🙅 and ✅ to the antidote: one NightMove, and her pick starts again for the poison.
    const no = pickAt(s, 2, 0);
    expect(types(no.events)).toEqual(['NightMove', 'NightMove']);
    s = no.state;
    expect(witchAsks(s, 2)).toBe('poison');
    expect(s.tonight!.witch).toBeNull();
    expect(werewolfRules.view(s, {seat: 2}).myPick).toBeNull();
    expect(werewolfRules.view(s, {seat: 2}).myConfirmed).toBe(false);
    expect(werewolfRules.awaited!(s)).toEqual([1, 2]);
    expect(rejected(decide(s, {seat: 2}, {type: 'night', target: 2}))).toBe('witch_poison_self');
    // The target itself: one death, by poison (06 §4).
    const r = dawn(pickAt(pickAt(s, 2, 4).state, 1, 5).state);
    expect(r.state.antidote).toBe(true);
    expect(r.state.poison).toBe(false);
    expect(deathsAt(r.events)).toEqual([{seat: 4, cause: 'poison'}]);
  });

  it('is told the wolves’ target while she has the antidote, not after it (by default)', () => {
    let s = night(dealt(NINE), {kill: 4, save: true}).state;
    s = voteAll(endSpeeches(passSteps(s)), {}).state;
    s = wolvesOn(s, 5);
    expect(werewolfRules.view(s, {seat: 2}).kill).toBeNull();
    // No antidote, no first question: tapping the (unseen) target poisons them.
    expect(witchAsks(s, 2)).toBe('poison');
    const r = pickAt(s, 2, 5);
    expect(r.state.tonight!.witch).toEqual({save: false, poison: 5});
    expect(r.state.poison).toBe(false);
    // With the house rule she still sees it, and may poison it all the same.
    let seen = dealt(NINE, {witchSeesAfterSave: true});
    seen = night(seen, {kill: 4, save: true}).state;
    seen = voteAll(endSpeeches(passSteps(seen)), {}).state;
    seen = wolvesOn(seen, 5);
    expect(werewolfRules.view(seen, {seat: 2}).kill).toBe(5);
    expect(rejected(decide(seen, {seat: 2}, {type: 'night', target: 5}))).toBe('accepted');
  });

  it('refuses to poison herself, or a second time; with the poison gone, a 🙅 to the antidote ends her night', () => {
    let s = pickAt(wolvesOn(dealt(NINE), 4), 2, 0).state;
    expect(rejected(decide(s, {seat: 2}, {type: 'night', target: 2}))).toBe('witch_poison_self');
    s = night(dealt(NINE), {kill: 4, poison: 5}).state;
    s = voteAll(endSpeeches(passSteps(s)), {}).state;
    // 空刀: no antidote question; the poison is gone.
    const quiet = wolvesOn(s, 0);
    expect(witchAsks(quiet, 2)).toBe('poison');
    expect(rejected(decide(quiet, {seat: 2}, {type: 'night', target: 1}))).toBe('witch_no_poison');
    // A target and the antidote still hers: 🙅 to it is the end of her night.
    const done = pickAt(wolvesOn(s, 6), 2, 0).state;
    expect(done.tonight!.witch).toEqual({save: false, poison: 0});
  });
});

describe('the guard (06 §1, §12)', () => {
  it('may guard themselves, but not the same player two nights running — a 空守 night resets it', () => {
    let s = night(dealt(TEN), {kill: 5, guard: 4}).state;
    s = voteAll(endSpeeches(passSteps(s)), {}).state;
    expect(rejected(decide(s, {seat: 4}, {type: 'night', target: 4}))).toBe('guard_repeat');
    expect(decide(s, {seat: 4}, {type: 'night', target: 4})).toMatchObject({secret: true});
    // 空守 on night 2, then 4 again on night 3.
    s = night(s, {kill: 0, guard: 0}).state;
    s = voteAll(endSpeeches(passSteps(s)), {}).state;
    expect(rejected(decide(s, {seat: 4}, {type: 'night', target: 4}))).toBe('accepted');
  });

  it('may change their mind until ✅, not after', () => {
    let s = chooseAt(dealt(TEN), 4, 5).state;
    s = chooseAt(s, 4, 6).state;
    expect(s.tonight!.picks[3]).toBe(6);
    s = confirmAt(s, 4).state;
    expect(decide(s, {seat: 4}, {type: 'night', target: 5})).toEqual({rejected: 'confirmed'});
    expect(decide(s, {seat: 4}, {type: 'confirm'})).toEqual({rejected: 'confirmed'});
  });
});

describe('the wolves (06 §4)', () => {
  it('decide once every living wolf has confirmed: the target most of them picked', () => {
    let s = pickAt(dealt(NINE), 7, 4).state;
    expect(s.tonight!.kill).toBeNull();
    s = pickAt(s, 8, 5).state;
    // The last wolf's pick alone decides nothing; its ✅ does.
    s = chooseAt(s, 9, 5).state;
    expect(s.tonight!.kill).toBeNull();
    const r = confirmAt(s, 9);
    expect(r.state.tonight).toMatchObject({kill: 5, killAt: expect.any(Number)});
  });

  it('log every night move the same way, whatever the role: one NightMove, nothing after it (S6)', () => {
    // The runtime logs a dispatch's seat and event types: a decision or a potion of its own would say who acted.
    let s = dealt(TEN, {decoys: true});
    for (const seat of [4, 1, 5, 6, 7, 3, 8, 9, 10, 2, 2]) {
      // The witch twice: 🙅 to the antidote, then 🙅 to the poison.
      const target = seat === 2 ? 0 : 5;
      for (const action of [{type: 'night', target}, {type: 'confirm'}] as const) {
        const r = play(s, {seat}, action);
        expect(types(r.events)).toEqual(['NightMove']);
        s = r.state;
      }
    }
    // Every pick is in: dawn is the system's.
    expect(s.stage).toBe('night');
    expect(types(dawn(s).events)[0]).toBe('DawnBroke');
  });

  it('the last wolf to confirm can’t leave a tie; 空刀 counts as a pick; a wolf may target a wolf', () => {
    let s = pickAt(dealt(NINE), 7, 4).state;
    s = pickAt(s, 8, 5).state;
    // 9 confirms last: 空刀 would tie all three — refused, secretly, naming the tied picks (the live check).
    s = chooseAt(s, 9, 0).state;
    expect(decide(s, {seat: 9}, {type: 'confirm'})).toEqual({
      rejected: 'wolf_tie',
      params: {tied: '0,4,5'},
      secret: true,
    });
    // Joining one of them decides it.
    expect(pickAt(s, 9, 4).state.tonight!.kill).toBe(4);
    s = pickAt(pickAt(dealt(NINE), 7, 8).state, 8, 8).state;
    expect(pickAt(s, 9, 8).state.tonight!.kill).toBe(8);
    s = pickAt(pickAt(dealt(NINE), 7, 0).state, 8, 4).state;
    expect(pickAt(s, 9, 0).state.tonight!.kill).toBe(0);
  });

  it('under the "agree" house rule a wolf confirms only what the pack confirmed; at a deadline, no kill', () => {
    let s = pickAt(dealt(NINE, {wolfSplit: 'agree'}), 7, 4).state;
    s = chooseAt(s, 8, 5).state;
    expect(decide(s, {seat: 8}, {type: 'confirm'})).toEqual({
      rejected: 'wolf_agree',
      params: {target: 4},
      secret: true,
    });
    s = pickAt(s, 8, 4).state;
    expect(pickAt(s, 9, 4).state.tonight!.kill).toBe(4);
    const split = chooseAt(chooseAt(dealt(NINE, {wolfSplit: 'agree'}), 7, 4).state, 8, 5).state;
    const r = play(split, 'system', {type: 'timeout', phase: 'night:1'});
    expect(r.events).toContainEqual(expect.objectContaining({type: 'WolvesDecided', target: 0}));
  });

  it('may change picks until confirmed; a confirmed pick is final, and so is one a deadline overtook', () => {
    let s = chooseAt(dealt(NINE), 7, 4).state;
    s = chooseAt(s, 7, 6).state;
    expect(s.tonight!.picks[6]).toBe(6);
    s = confirmAt(s, 7).state;
    expect(decide(s, {seat: 7}, {type: 'night', target: 5})).toEqual({rejected: 'confirmed'});
    s = pickAt(pickAt(s, 8, 6).state, 9, 6).state;
    expect(s.tonight!.kill).toBe(6);
    // A deadline decides with 7's pick alone: 8 and 9 (no pick, unconfirmed) are shown done, and refused like any
    // confirmed seat — a pick and ✅ alike (Q20: ✅ is always there) — not with words only a wolf gets.
    let late = chooseAt(dealt(NINE), 7, 4).state;
    late = play(late, 'system', {type: 'timeout', phase: 'night:1'}).state;
    expect(late.tonight!.kill).toBe(4);
    expect(decide(late, {seat: 8}, {type: 'night', target: 5})).toEqual({rejected: 'confirmed'});
    expect(decide(late, {seat: 8}, {type: 'confirm'})).toEqual({rejected: 'confirmed'});
    expect(werewolfRules.view(late, {seat: 8}).myConfirmed).toBe(true);
  });

  it('refuses ✅ without a pick, the same way for every role', () => {
    const s = dealt(NINE, {decoys: true});
    // The witch (2) too, before the wolves have decided: ✅ is on every prompt (Q20), so its refusal mustn't differ.
    for (const seat of [1, 2, 4, 7])
      expect(decide(s, {seat}, {type: 'confirm'})).toEqual({rejected: 'no_pick'});
  });

  it('the seer checks one other player, once ✅, and only the seer sees what it showed', () => {
    let s = dealt(NINE);
    expect(rejected(decide(s, {seat: 1}, {type: 'night', target: 1}))).toBe('seer_self');
    // A pick shows nothing until it is confirmed: the seer may still change it.
    s = chooseAt(s, 1, 4).state;
    expect(werewolfRules.view(s, {seat: 1}).checks).toEqual([]);
    s = pickAt(s, 1, 8).state;
    expect(rejected(decide(s, {seat: 1}, {type: 'night', target: 4}))).toBe('confirmed');
    expect(werewolfRules.view(s, {seat: 1}).checks).toEqual([{night: 1, target: 8, wolf: true}]);
    for (const seat of [2, 3, 4, 7]) expect(werewolfRules.view(s, {seat}).checks).toBeNull();
    expect(werewolfRules.view(s, 'public').checks).toBeNull();
  });

  it.each([
    ['online', {}],
    ['in person', {decoys: true}],
    ['in two parts', {decoys: true, twoPart: true, nightMin: 0}],
  ])('the seer can’t check the same player twice, on any later night: %s', (_, settings) => {
    // The first night's check, then a second night with one of its own; nobody dies or is exiled.
    let s = dealt(NINE, settings);
    for (const target of [8, 4]) {
      s = pickAt(s, 1, target).state;
      // The night's end by the host's ⏭️, its day by nobody's vote.
      s = play(s, 'system', {type: 'timeout', phase: werewolfRules.phase(s)}).state;
      while (s.stage === 'night' && s.tonight!.dawnAt === null) {
        s = play(s, 'system', {type: 'timeout', phase: werewolfRules.phase(s)}).state;
      }
      s = voteAll(endSpeeches(dawn(s).state), {}).state;
    }
    expect(s.night).toBe(3);
    // Secret: only the seer is ever refused so, and the button stays (S4).
    for (const target of [8, 4]) {
      expect(decide(s, {seat: 1}, {type: 'night', target})).toEqual({
        rejected: 'seer_repeat',
        params: {seat: target},
        secret: true,
      });
      expect(werewolfRules.prompts(s, 1)[0]!.options.map((o) => o.arg)).toContain(String(target));
    }
    // A pick made before the refused tap stands; anyone not checked yet, or nobody, is still a pick.
    s = chooseAt(s, 1, 5).state;
    expect(rejected(decide(s, {seat: 1}, {type: 'night', target: 8}))).toBe('seer_repeat');
    expect(werewolfRules.view(s, {seat: 1}).myPick).toBe(5);
    expect(pickAt(s, 1, 0).state.checks.map((c) => c.target)).toEqual([8, 4]);
  });
});

describe('the night in person (06 §4, §9)', () => {
  it('gives every living player the same prompt and waits for every pick, the decoys’ too', () => {
    const s = dealt(NINE, {decoys: true});
    const prompts = [1, 2, 3, 4, 5, 6, 7, 8, 9].map((seat) => werewolfRules.prompts(s, seat));
    for (const p of prompts) expect(p).toEqual(prompts[0]);
    expect(werewolfRules.awaited!(s)).toEqual([1, 3, 4, 5, 6, 7, 8, 9]);
    // The witch's turn comes once the wolves have decided; a tap before it is refused, secretly.
    expect(decide(s, {seat: 2}, {type: 'night', target: 4})).toEqual({
      rejected: 'witch_wait',
      secret: true,
    });
  });

  it('ends at the shortest night, or a few seconds after the last pick — never at the pick', () => {
    // dealt() fixes the shortest night at 20 s and dawn 5 s after the last move.
    let s = dealt(NINE, {decoys: true, nightMin: 20});
    for (const seat of [1, 3, 4, 5, 6]) s = pickAt(s, seat, 7).state;
    for (const wolf of [7, 8, 9]) s = pickAt(s, wolf, 4).state;
    s = play(chooseAt(s, 2, 4).state, {seat: 2}, {type: 'confirm'}, T0 + 2000).state;
    expect(s.stage).toBe('night');
    expect(werewolfRules.awaited!(s)).toEqual([]);
    expect(werewolfRules.deadlines!(s)).toEqual([
      {key: 'dawn', at: T0 + 20_000, action: {type: 'dawn', phase: 'night:1'}},
    ]);
    // A dawn asked for too early, or twice, is refused; the guard-less night just waits.
    const after = dawn(s);
    expect(types(after.events)[0]).toBe('DawnBroke');
    expect(rejected(decide(after.state, 'system', {type: 'dawn', phase: 'night:1'}))).toBe('stale');
    // A night whose last pick comes after the shortest night ends 5 s after it.
    let late = dealt(NINE, {decoys: true, nightMin: 20});
    for (const seat of [1, 3, 4, 5, 6]) late = pickAt(late, seat, 7).state;
    for (const wolf of [7, 8, 9]) late = pickAt(late, wolf, 4).state;
    // The witch's 🙅 to the antidote, then to the poison: her last ✅ is the night's last move.
    late = pickAt(late, 2, 0).state;
    late = play(chooseAt(late, 2, 0).state, {seat: 2}, {type: 'confirm'}, T0 + 40_000).state;
    expect(late.tonight!.dawnAt).toBe(T0 + 45_000);
  });

  it('records the decoys’ last suspects for the stats, never in any view', () => {
    let s = dealt(NINE, {decoys: true});
    for (const [seat, target] of [
      [3, 8],
      [4, 7],
      [4, 9],
      [5, 0],
      [6, 7],
      [1, 9],
    ] as const) {
      s = chooseAt(s, seat, target).state;
    }
    for (const seat of [1, 3, 4, 5, 6]) s = confirmAt(s, seat).state;
    for (const seat of [1, 2, 3, 4, 5, 6]) {
      expect(JSON.stringify(werewolfRules.view(s, {seat}))).not.toContain('picks');
      expect(werewolfRules.view(s, {seat}).packPicks).toBeNull();
    }
    for (const wolf of [7, 8, 9]) s = pickAt(s, wolf, 5).state;
    s = dawn(pickAt(pickAt(s, 2, 0).state, 2, 0).state).state;
    // The last pick of each decoy counts; 🙅 is no suspect.
    expect(s.suspects).toEqual([
      {night: 1, seat: 3, target: 8},
      {night: 1, seat: 4, target: 9},
      {night: 1, seat: 6, target: 7},
    ]);
  });
});

describe('the two-part night (Q27, the two-account live check)', () => {
  // In person the witch could do nothing until the pack decided — hers was the one prompt still open. With the house
  // rule everyone picks first (the witch a suspect), then everyone answers two more once the pack has decided.
  const TWO = {decoys: true, twoPart: true, nightMin: 0} as const;
  const everyone = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];

  it('opens the second part for everyone at once when the pack decides; dawn reads the first part', () => {
    let s = dealt(TEN, TWO);
    // The witch picks a suspect like anyone: nothing waits on the wolves.
    s = pickAt(s, 2, 9).state;
    expect(s.tonight!.answered[1]).toBe(1);
    s = pickAt(s, 4, 6).state; // the guard protects 6
    s = pickAt(s, 1, 8).state; // the seer checks 8
    for (const seat of [3, 5, 6, 7]) s = pickAt(s, seat, 9).state;
    for (const wolf of [8, 9]) s = pickAt(s, wolf, 5).state;
    expect(werewolfRules.awaited!(s)).toEqual([10]);
    const last = pickAt(s, 10, 5);
    expect(types(last.events)).toEqual(['NightMove', 'NightMove']);
    s = last.state;
    // The pack has decided: every seat's second part opens, the same moment for every phone.
    expect(s.tonight!.kill).toBe(5);
    expect(s.tonight!.answered).toEqual(Array(10).fill(1));
    expect(werewolfRules.awaited!(s)).toEqual(everyone);
    // The witch: the antidote, then the poison — a 🙅 on a night she saved.
    expect(witchAsks(s, 2)).toBe('save');
    s = pickAt(s, 2, 5).state;
    expect(s.antidote).toBe(false);
    expect(witchAsks(s, 2)).toBe('poison');
    // One potion a night: the poison's step is a guess now (Q33) — accepted like anyone's, and it poisons nobody.
    expect(types(decide(s, {seat: 2}, {type: 'night', target: 7}) as WerewolfEvent[])).toEqual([
      'NightMove',
    ]);
    s = pickAt(s, 2, 7).state;
    expect(s.tonight!.witch).toEqual({save: true, poison: 0});
    expect(s.poison).toBe(true);
    // Everyone else answers two guesses, which do nothing.
    for (const seat of everyone.filter((x) => x !== 2)) {
      s = pickAt(pickAt(s, seat, 7).state, seat, 3).state;
    }
    expect(werewolfRules.awaited!(s)).toEqual([]);
    s = dawn(s).state;
    expect(s.deaths).toEqual([]);
    expect(s.nights[0]).toEqual({
      n: 1,
      guard: 6,
      kill: 5,
      save: true,
      poison: 0,
      check: {seer: 1, target: 8},
      deaths: [],
    });
    expect(s.guardLast).toBe(6);
    // The decoys' suspects are their first picks, never the guesses.
    expect(s.suspects).toEqual([3, 5, 6, 7].map((seat) => ({night: 1, seat, target: 9})));
  });

  it('a first part confirmed after the pack decided goes straight on; the witch can’t use what she lacks', () => {
    let s = dealt(TEN, TWO);
    for (const wolf of [8, 9, 10]) s = pickAt(s, wolf, 0).state; // 空刀
    expect(s.tonight!.kill).toBe(0);
    expect(s.tonight!.answered[1]).toBe(0);
    s = pickAt(s, 2, 9).state;
    expect(s.tonight!.answered[1]).toBe(1);
    expect(witchAsks(s, 2)).toBe('save');
    // Nobody was attacked: the antidote's step comes anyway (the same every night) and is a guess (Q33): any seat is
    // accepted, and the antidote stays.
    s = pickAt(s, 2, 5).state;
    expect(s.antidote).toBe(true);
    expect(s.tonight!.saving).toBe(false);
    // The poison is real: not on herself, still a secret refusal.
    expect(decide(s, {seat: 2}, {type: 'night', target: 2})).toEqual({
      rejected: 'witch_poison_self',
      secret: true,
    });
    s = pickAt(s, 2, 7).state; // the poison
    expect(s.tonight!.witch).toEqual({save: false, poison: 7});
    expect(s.poison).toBe(false);
    // The guard's "not twice running" is the first part's rule only; the seer's own seat too.
    expect(rejected(decide(s, {seat: 1}, {type: 'night', target: 1}))).toBe('seer_self');
  });

  it('gives the second part a deadline of its own; at each, a pick made stands and the rest go unanswered', () => {
    let s = dealt(TEN, {...TWO, timers: true});
    for (const seat of [1, 2, 3, 4, 5, 6, 7]) s = pickAt(s, seat, 9).state;
    s = chooseAt(s, 8, 5).state; // a wolf's pick, not confirmed
    const end = T0 + 60_000;
    const first = play(s, 'system', {type: 'timeout', phase: 'night:1'}, end);
    expect(types(first.events)).toEqual(['DefaultsApplied', 'WolvesDecided']);
    s = first.state;
    expect(s.tonight!.kill).toBe(5);
    // Everyone is on the second part — the wolves the deadline overtook too — with half a night more.
    expect(s.tonight!.answered).toEqual(Array(10).fill(1));
    expect(werewolfRules.deadlines!(s)).toEqual([
      {key: 'night', at: end + 30_000, from: T0, action: {type: 'timeout', phase: 'night:1'}},
    ]);
    s = chooseAt(s, 2, 5).state; // the witch's yes, not confirmed: it stands
    const second = play(s, 'system', {type: 'timeout', phase: 'night:1'}, end + 30_000);
    expect(types(second.events)).toEqual(['DefaultsApplied']);
    expect(second.state.tonight!.witch).toEqual({save: true, poison: 0});
    expect(second.state.tonight!.answered).toEqual(Array(10).fill(3));
    expect(second.state.tonight!.dawnAt).toBe(end + 30_000);
  });

  it('plays as one part without decoys or the house rule — and a deal from before it has neither', () => {
    expect(werewolfSettings.defaults(9, 'in_person').twoPart).toBe(true);
    expect(werewolfSettings.defaults(9, 'online').twoPart).toBe(false);
    for (const settings of [
      {decoys: false, twoPart: true},
      {decoys: true, twoPart: false},
    ]) {
      const s = dealt(TEN, {...settings, nightMin: 0});
      expect(werewolfRules.view(s, {seat: 2}).nightAnswered).toBeNull();
    }
    const before = dealt(TEN, {decoys: true, nightMin: 0});
    const old = {
      ...before,
      settings: {...before.settings, twoPart: undefined as unknown as boolean},
    };
    expect(rejected(decide(old, {seat: 2}, {type: 'night', target: 4}))).toBe('witch_wait');
  });
});

describe('the day (06 §5)', () => {
  it('gives the first night’s dead their last words, and the speeches start after the lowest of them', () => {
    let s = night(dealt(NINE), {kill: 5, poison: 4}).state;
    expect(s.stage).toBe('death');
    expect(s.step).toEqual({seat: 4, lastWords: true, aim: null});
    s = play(s, {seat: 4}, {type: 'pass'}).state;
    expect(s.step).toEqual({seat: 5, lastWords: true, aim: null});
    s = play(s, {seat: 5}, {type: 'pass'}).state;
    expect(s.stage).toBe('speech');
    // After seat 4, clockwise among the living: 6, 7, 8, 9, 1, 2, 3.
    expect(s.speeches!.order).toEqual([6, 7, 8, 9, 1, 2, 3]);
  });

  it('gives a later night’s dead no last words (by default), but still their ability moment', () => {
    let s = night(dealt(NINE), {kill: 0}).state;
    s = voteAll(endSpeeches(passSteps(s)), {}).state;
    s = night(s, {kill: 5}).state;
    expect(s.step).toEqual({seat: 5, lastWords: false, aim: null});
  });

  it('starts the speeches at a random living seat after a quiet night', () => {
    const s = night(dealt(NINE), {kill: 0}).state;
    expect(s.stage).toBe('speech');
    expect(s.speeches!.order).toHaveLength(9);
  });

  it('exiles the most voted, who has last words; then the night falls', () => {
    let s = endSpeeches(night(dealt(NINE), {kill: 0}).state);
    const {state, events} = voteAll(s, {1: 7, 2: 7, 3: 7, 4: 7, 5: 8, 6: 8, 7: 8, 8: 0, 9: 0});
    expect(events).toContainEqual(
      expect.objectContaining({type: 'VotesRevealed', top: [7], exiled: 7}),
    );
    expect(state.step).toEqual({seat: 7, lastWords: true, aim: null});
    s = play(state, {seat: 7}, {type: 'pass'}).state;
    expect(werewolfRules.phase(s)).toBe('night:2');
  });

  it('takes a ballot that can change until ✅; the last ✅ reveals the vote (the owner’s live check)', () => {
    let s = endSpeeches(night(dealt(NINE), {kill: 0}).state);
    const args = (seat: number) => werewolfRules.prompts(s, seat)[0]!.options.map((o) => o.arg);
    // ✅ is there from the start (Q20: no grey button); without a pick it is refused.
    expect(args(1)).toContain('ok');
    expect(decide(s, {seat: 1}, {type: 'confirm'})).toEqual({rejected: 'no_pick'});
    s = play(s, {seat: 1}, {type: 'vote', target: 7}).state;
    s = play(s, {seat: 1}, {type: 'vote', target: 8}).state;
    expect(args(1)).toContain('ok');
    // A pick isn't a vote yet: nobody shows as voted, and nobody else sees it.
    expect(werewolfRules.view(s, 'public').vote!.voted).toEqual([]);
    expect(werewolfRules.view(s, {seat: 1}).myVote).toBe(8);
    expect(werewolfRules.awaited!(s)).toContain(1);
    const done = play(s, {seat: 1}, {type: 'confirm'});
    expect(types(done.events)).toEqual(['VoteConfirmed']);
    s = done.state;
    expect(werewolfRules.view(s, 'public').vote!.voted).toEqual([1]);
    expect(werewolfRules.view(s, {seat: 1}).myVoteConfirmed).toBe(true);
    // Confirmed is final: the prompt has no buttons, and a tap is refused.
    expect(args(1)).toEqual([]);
    expect(decide(s, {seat: 1}, {type: 'vote', target: 7})).toEqual({rejected: 'vote_confirmed'});
    // Everyone else picks: nothing is revealed until the last ✅.
    for (const seat of [2, 3, 4, 5, 6, 7, 8, 9]) {
      s = play(s, {seat}, {type: 'vote', target: seat === 8 ? 7 : 8}).state;
    }
    expect(s.stage).toBe('vote');
    for (const seat of [2, 3, 4, 5, 6, 7, 8]) s = confirmAt(s, seat).state;
    expect(s.stage).toBe('vote');
    const last = confirmAt(s, 9);
    expect(types(last.events).slice(0, 3)).toEqual(['VoteConfirmed', 'VotesRevealed', 'Exiled']);
    expect(last.state.reveals.at(-1)).toMatchObject({exiled: 8, late: []});
  });

  it('sends a tie to one PK — the tied speak, the others vote — and a tie there exiles nobody', () => {
    let s = endSpeeches(night(dealt(NINE), {kill: 0}).state);
    s = voteAll(s, {1: 7, 2: 7, 3: 8, 4: 8}).state;
    expect(s.stage).toBe('speech');
    expect(s.speeches).toMatchObject({kind: 'pk', order: [7, 8]});
    s = endSpeeches(s);
    expect(s.vote).toMatchObject({kind: 'pk', candidates: [7, 8], voters: [1, 2, 3, 4, 5, 6, 9]});
    // 7 and 8 can't vote in their own PK.
    expect(rejected(decide(s, {seat: 7}, {type: 'vote', target: 8}))).toBe('not_voter');
    const {state, events} = voteAll(s, {1: 7, 2: 8});
    expect(events).toContainEqual(
      expect.objectContaining({type: 'VotesRevealed', kind: 'pk', top: [7, 8], exiled: null}),
    );
    expect(werewolfRules.phase(state)).toBe('night:2');
  });

  it('exiles nobody when everybody abstains, or at once on a tie under the house rule', () => {
    let s = endSpeeches(night(dealt(NINE), {kill: 0}).state);
    expect(werewolfRules.phase(voteAll(s, {}).state)).toBe('night:2');
    s = endSpeeches(night(dealt(NINE, {exileTie: 'none'}), {kill: 0}).state);
    expect(werewolfRules.phase(voteAll(s, {1: 7, 2: 8}).state)).toBe('night:2');
  });

  it('lets an exiled idiot show the card and live — without a vote, and not exiled again', () => {
    let s = endSpeeches(night(dealt(TWELVE), {kill: 0}).state);
    const r = voteAll(s, {1: 4, 2: 4, 3: 4});
    expect(types(r.events)).toEqual(expect.arrayContaining(['IdiotRevealed', 'NightFell']));
    s = r.state;
    expect(s.alive[3]).toBe(true);
    expect(s.idiot).toBe(4);
    s = endSpeeches(night(s, {kill: 0}).state);
    expect(s.vote!.voters).not.toContain(4);
    expect(s.vote!.candidates).not.toContain(4);
    expect(rejected(decide(s, {seat: 4}, {type: 'vote', target: 5}))).toBe('idiot_no_vote');
  });

  it('lets the hunter shoot when killed by the wolves or exiled, after aiming and confirming', () => {
    let s = night(dealt(NINE), {kill: 3}).state;
    expect(s.step!.seat).toBe(3);
    // Somebody else's tap would get "no ability"; the hunter's aims, then shoots.
    s = play(s, {seat: 3}, {type: 'aim', target: 7}).state;
    expect(werewolfRules.prompts(s, 3)[0]!.options.map((o) => o.arg)).toContain('ok');
    const r = play(s, {seat: 3}, {type: 'shoot'});
    expect(types(r.events)).toEqual(['Shot', 'StepBegan']);
    expect(r.state.alive[6]).toBe(false);
    // The one shot has last words (a day death).
    expect(r.state.step).toEqual({seat: 7, lastWords: true, aim: null});
  });

  it('takes anyone’s aim alike, and refuses 💥 to anyone without an ability, secretly (the review before P6, F10)', () => {
    const s = night(dealt(NINE), {kill: 4}).state;
    // A villager's aim is an Aimed like the hunter's: the log line `seat:4 -> Aimed` names no role, and neither does a
    // StepPassed after it. The screen is the same too: 💥 shows once aimed.
    const aimed = play(s, {seat: 4}, {type: 'aim', target: 7});
    expect(types(aimed.events)).toEqual(['Aimed']);
    expect(werewolfRules.prompts(aimed.state, 4)[0]!.options.map((o) => o.arg)).toContain('ok');
    expect(decide(aimed.state, {seat: 4}, {type: 'shoot'})).toEqual({
      rejected: 'no_ability',
      secret: true,
    });
    expect(types(play(aimed.state, {seat: 4}, {type: 'pass'}).events)[0]).toBe('StepPassed');
  });
});

describe('winning (06 §6)', () => {
  it('good wins when the last wolf is out; 屠邊: the wolves when every god, or every villager, is', () => {
    const alive = (dead: number[]) => NINE.map((_, i) => !dead.includes(i + 1));
    expect(winner(NINE, alive([7, 8, 9]), 'sides')).toEqual({
      winner: 'good',
      reason: 'wolves_dead',
    });
    expect(winner(NINE, alive([1, 2, 3]), 'sides')).toEqual({
      winner: 'wolves',
      reason: 'gods_dead',
    });
    expect(winner(NINE, alive([4, 5, 6]), 'sides')).toEqual({
      winner: 'wolves',
      reason: 'villagers_dead',
    });
    expect(winner(NINE, alive([4, 5, 6]), 'all')).toBeNull();
    expect(winner(NINE, alive([1, 2, 3, 4, 5, 6]), 'all')).toEqual({
      winner: 'wolves',
      reason: 'good_dead',
    });
  });

  it('checks after each death in action order: the wolves’ kill wins before the poison', () => {
    // The witch is the only god: the lone wolf kills her while she poisons the wolf. The kill comes first, so the
    // wolves have won before the poison takes their last werewolf.
    const roles: RoleId[] = ['witch', 'villager', 'villager', 'wolf', 'villager', 'villager'];
    // She could save herself (the first night): 🙅 to that, then the poison.
    const s = pickAt(pickAt(dealt(roles), 4, 1).state, 1, 0).state;
    const r = dawn(pickAt(s, 1, 4).state);
    expect(deathsAt(r.events)).toEqual([
      {seat: 1, cause: 'wolves'},
      {seat: 4, cause: 'poison'},
    ]);
    expect(r.events.at(-1)).toEqual({type: 'GameOver', winner: 'wolves', reason: 'gods_dead'});
    // With the seer there too, the kill wins nothing, and the poison ends it for good.
    const two: RoleId[] = ['witch', 'seer', 'villager', 'wolf', 'villager', 'villager'];
    let t = pickAt(dealt(two), 2, 3).state;
    t = pickAt(pickAt(t, 4, 1).state, 1, 0).state;
    const end = dawn(pickAt(t, 1, 4).state);
    expect(end.events.at(-1)).toEqual({type: 'GameOver', winner: 'good', reason: 'wolves_dead'});
  });

  it('ends the game the moment an exile or a shot meets a condition', () => {
    let s = endSpeeches(night(dealt(NINE), {kill: 0}).state);
    s = voteAll(s, {1: 7, 2: 7, 3: 7}).state; // 7 out
    s = passSteps(s);
    s = night(s, {kill: 0}).state;
    s = voteAll(endSpeeches(s), {1: 8, 2: 8, 3: 8}).state; // 8 out
    s = passSteps(s);
    s = night(s, {kill: 3}).state; // the hunter, killed: shoots the last wolf
    s = play(s, {seat: 3}, {type: 'aim', target: 9}).state;
    const r = play(s, {seat: 3}, {type: 'shoot'});
    expect(r.events.at(-1)).toEqual({type: 'GameOver', winner: 'good', reason: 'wolves_dead'});
    expect(werewolfRules.outcome(r.state)!.winners).toEqual([1, 2, 3, 4, 5, 6]);
  });
});

describe('deadlines and the host’s ⏭️ (06 §3, §12)', () => {
  const timed = (roles = NINE) => dealt(roles, {timers: true});

  it('gives the night one deadline for everyone, and the witch half a night more when the wolves were late', () => {
    let s = timed();
    expect(werewolfRules.deadlines!(s)).toEqual([
      {key: 'night', at: T0 + 60_000, from: T0, action: {type: 'timeout', phase: 'night:1'}},
    ]);
    // The wolves decide 55 s in: the witch's turn ends 30 s after that.
    s = pickAt(pickAt(s, 7, 4).state, 8, 4).state;
    s = play(chooseAt(s, 9, 4).state, {seat: 9}, {type: 'confirm'}, T0 + 55_000).state;
    expect(werewolfRules.deadlines!(s)[0]!.at).toBe(T0 + 85_000);
    // The witch done, the seer still picking: the same ⏰, or it would tell the seer she is done (09 §2 N6a).
    const done = pickAt(pickAt(s, 2, 0).state, 2, 0).state;
    expect(done.tonight!.witch).not.toBeNull();
    expect(done.tonight!.dawnAt).toBeNull();
    expect(werewolfRules.deadlines!(done)[0]!.at).toBe(T0 + 85_000);
    // No witch at the table: the same ⏰ too.
    let none = timed(['seer', 'villager', ...NINE.slice(2)]);
    none = pickAt(pickAt(none, 7, 4).state, 8, 4).state;
    none = play(chooseAt(none, 9, 4).state, {seat: 9}, {type: 'confirm'}, T0 + 55_000).state;
    expect(werewolfRules.deadlines!(none)[0]!.at).toBe(T0 + 85_000);
  });

  it('gives a stage at 0 (不限時) no deadline: the night, a speech, a vote (Q29)', () => {
    expect(werewolfRules.deadlines!(dealt(NINE, {timers: true, nightSeconds: 0}))).toEqual([]);
    const day = passSteps(night(dealt(NINE, {timers: true, speechSeconds: 0}), {kill: 4}).state);
    expect(day.stage).toBe('speech');
    expect(werewolfRules.deadlines!(day)).toEqual([]);
    const vote = endSpeeches(
      passSteps(night(dealt(NINE, {timers: true, voteSeconds: 0}), {kill: 4}).state),
    );
    expect(vote.stage).toBe('vote');
    expect(werewolfRules.deadlines!(vote)).toEqual([]);
    expect(werewolfSettings.schema.parse({...DEFAULT_SETTINGS, nightSeconds: 0}).nightSeconds).toBe(
      0,
    );
  });

  it('at the deadline a pick made stands, the wolves’ picks that are in decide (a tie: none); then the witch', () => {
    // The seer picked 8 without ✅: it stands, so the check is made (like Avalon's Lady and Assassin).
    let s = chooseAt(pickAt(timed(), 7, 4).state, 1, 8).state;
    const r = play(s, 'system', {type: 'timeout', phase: 'night:1'}, T0 + 60_000);
    expect(r.events).toContainEqual({type: 'WolvesDecided', target: 4, at: T0 + 60_000});
    expect(r.state.checks).toEqual([{night: 1, seer: 1, target: 8}]);
    s = r.state;
    expect(werewolfRules.awaited!(s)).toEqual([2]);
    const lapse = r.events.find((e) => e.type === 'DefaultsApplied')!;
    expect(werewolfRules.secret!(lapse)).toBe(true);
    // The defaults are folded from that one system event: no NightMove for the seer, so the log line counts nothing.
    expect(types(r.events)).toEqual(['DefaultsApplied', 'WolvesDecided']);
    // Her own deadline passes too, on the antidote's question: no potion — no poison question either — and dawn.
    const end = play(s, 'system', {type: 'timeout', phase: 'night:1'}, T0 + 90_000);
    expect(types(end.events)).toEqual(['DefaultsApplied']);
    expect(end.state.tonight!.witch).toEqual({save: false, poison: 0});
    expect(end.state.tonight!.dawnAt).toBe(T0 + 90_000);
    expect(deathsAt(dawn(end.state).events)).toEqual([{seat: 4, cause: 'wolves'}]);
    // A pick she hadn't confirmed stands: the save, or — after her 🙅 to it — the poison.
    const saved = play(chooseAt(s, 2, 4).state, 'system', {type: 'timeout', phase: 'night:1'});
    expect(saved.state.tonight!.witch).toEqual({save: true, poison: 0});
    const poisoned = play(chooseAt(pickAt(s, 2, 0).state, 2, 6).state, 'system', {
      type: 'timeout',
      phase: 'night:1',
    });
    expect(poisoned.state.tonight!.witch).toEqual({save: false, poison: 6});
    // Two wolves split at the deadline, the third silent: a tie, so no kill.
    const split = chooseAt(chooseAt(timed(), 7, 4).state, 8, 5).state;
    expect(play(split, 'system', {type: 'timeout', phase: 'night:1'}).events).toContainEqual(
      expect.objectContaining({type: 'WolvesDecided', target: 0}),
    );
  });

  it('counts a pick not confirmed, and a missing vote as abstaining, and says so', () => {
    const s = endSpeeches(night(timed(), {kill: 0}).state);
    let v = castAt(s, 1, 7).state;
    // 2 picked 7 without ✅; 3 to 9 did nothing.
    v = play(v, {seat: 2}, {type: 'vote', target: 7}).state;
    const r = play(v, 'host', {type: 'skip', phase: werewolfRules.phase(v)});
    const reveal = r.events.find((e) => e.type === 'VotesRevealed')!;
    expect(reveal).toMatchObject({
      exiled: 7,
      ballots: [7, 7, null, null, null, null, null, null, null],
    });
    expect(r.state.lapses.at(-1)).toMatchObject({
      stage: 'vote',
      by: 'host',
      seats: [2, 3, 4, 5, 6, 7, 8, 9],
    });
    expect(r.state.reveals.at(-1)!.late).toEqual([2, 3, 4, 5, 6, 7, 8, 9]);
  });

  it('ends a speech at its deadline, and a dying hunter’s aim stands at theirs', () => {
    let s = night(timed(), {kill: 3}).state;
    s = play(s, {seat: 3}, {type: 'aim', target: 8}).state;
    const [d] = werewolfRules.deadlines!(s);
    expect(d).toMatchObject({key: 'death', at: s.since + 60_000});
    const r = play(s, 'system', d!.action, d!.at);
    expect(r.events).toContainEqual({type: 'Shot', seat: 3, target: 8});
    s = passSteps(r.state);
    const [speech] = werewolfRules.deadlines!(s);
    expect(speech).toMatchObject({key: 'speech', at: s.since + 90_000});
    expect(speech!.from).toBeUndefined();
    const ended = play(s, 'system', speech!.action, speech!.at);
    expect(types(ended.events)).toEqual(['DefaultsApplied', 'SpeechEnded']);
  });

  it('refuses a stale deadline, and one dispatched by a seat', () => {
    const s = timed();
    expect(rejected(decide(s, 'system', {type: 'timeout', phase: 'night:2'}))).toBe('stale');
    expect(rejected(decide(s, {seat: 1}, {type: 'timeout', phase: 'night:1'}))).toBe('not_a_seat');
  });

  it('keeps whom the night awaits a secret, gives its ⏭️ a grace, and tells a host’s skip at dawn (Q21)', () => {
    const s = dealt(NINE, {nightMin: 20});
    // The whole night, whoever is left: the host's 🔔 and ⏭️ mustn't follow it (F2).
    expect(werewolfRules.waitSecret!(s)).toBe(true);
    // ⏭️ from the shortest night plus 30 s (F5); none by day.
    expect(werewolfRules.skipAfter!(s)).toBe(s.since + 20_000 + 30_000);
    const day = night(s, {kill: 0}).state;
    expect(werewolfRules.waitSecret!(day)).toBe(false);
    expect(werewolfRules.skipAfter!(day)).toBeUndefined();
    // A host's skip at night: the dawn after it says so in every view, naming nobody (the seats stay secret).
    const skipped = play(chooseAt(s, 7, 4).state, 'host', {type: 'skip', phase: 'night:1'}).state;
    for (const viewer of [{seat: 1}, {seat: 7}, 'public'] as const) {
      const v = werewolfRules.view(skipped, viewer);
      expect(v.hostSkips).toEqual([1]);
      expect(v.lapses.filter((l) => l.stage === 'night')).toEqual([]);
    }
    // A deadline's defaults aren't a host's skip.
    const timedOut = play(timed(), 'system', {type: 'timeout', phase: 'night:1'}).state;
    expect(werewolfRules.view(timedOut, 'public').hostSkips).toEqual([]);
  });
});

describe('table talk online (06 §8)', () => {
  it('wolves talk among themselves at night; by day only the speaker; the dead only to the dead', () => {
    let s = dealt(NINE);
    expect(werewolfRules.talk!(s, 7)).toEqual({channel: 'wolves', to: [8, 9], passing: true});
    expect(werewolfRules.talk!(s, 1)).toBeNull();
    s = night(s, {kill: 4}).state;
    // Seat 4's last words reach everyone.
    expect(werewolfRules.talk!(s, 4)).toEqual({channel: 'lastwords', to: [1, 2, 3, 5, 6, 7, 8, 9]});
    s = passSteps(s);
    const speaker = s.speeches!.order[0]!;
    expect(werewolfRules.talk!(s, speaker)).toMatchObject({channel: 'speech'});
    expect(werewolfRules.talk!(s, speaker === 5 ? 6 : 5)).toBeNull();
    expect(werewolfRules.talk!(s, 4)).toEqual({channel: 'dead', to: []});
  });

  it('a speech and last words are turns that end; a step without last words is none', () => {
    const ended = (s: WerewolfState, seat: number, action: WerewolfAction) =>
      play(s, {seat}, action).events.map((e) => werewolfRules.turnEnded!(s, e) ?? null);
    let s = night(dealt(NINE), {kill: 4}).state;
    expect(s.step).toMatchObject({seat: 4, lastWords: true});
    expect(ended(s, 4, {type: 'pass'})).toContain(4);
    s = passSteps(s);
    const speaker = s.speeches!.order[0]!;
    expect(ended(s, speaker, {type: 'endSpeech'})).toEqual([speaker]);
    s = night(voteAll(endSpeeches(s), {}).state, {kill: 5}).state;
    expect(s.step).toMatchObject({seat: 5, lastWords: false});
    expect(ended(s, 5, {type: 'pass'}).every((x) => x === null)).toBe(true);
  });
});

describe('typed input', () => {
  it('reads none: every move is a button (the owner’s live check, 2026-10-05)', () => {
    expect(werewolfRules.parseText).toBeUndefined();
  });
});

describe('statistics (08 §4.3)', () => {
  it('counts the checks, the potions, the shots, the guard’s blocks and the votes on wolves', () => {
    let s: WerewolfState = night(dealt(TEN), {kill: 5, guard: 5, check: 8}).state; // blocked
    s = voteAll(endSpeeches(s), {1: 8, 2: 8, 3: 8, 4: 9}).state;
    s = passSteps(s);
    s = night(s, {kill: 3, guard: 1, check: 9, poison: 10}).state; // 3 and 10 die
    s = play(s, {seat: 3}, {type: 'aim', target: 9}).state;
    s = play(s, {seat: 3}, {type: 'shoot'}).state;
    expect(s.stage).toBe('over');
    const stats = new Map(werewolfRules.stats!(s).map((x) => [x.seat, x.stats]));
    expect(stats.get(1)).toMatchObject({checks: 2, checksWolf: 2, votes: 1, votesOnWolves: 1});
    expect(stats.get(2)).toMatchObject({saves: 0, poisons: 1, poisonsWolf: 1});
    expect(stats.get(3)).toMatchObject({shots: 1, shotsWolf: 1});
    expect(stats.get(4)).toMatchObject({guards: 2, guardBlocks: 1, votesOnWolves: 1});
    expect(stats.get(8)).toMatchObject({exiled: 1});
    expect(werewolfRules.outcome(s)!.results.find((r) => r.seat === 3)).toMatchObject({
      survived: false,
      won: true,
      team: 'good',
      role: 'hunter',
    });
  });
});
