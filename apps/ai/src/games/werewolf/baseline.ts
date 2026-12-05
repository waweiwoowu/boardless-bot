import type {ActPrompt, Move} from '@boardless/ai-protocol';
import type {Rng} from '@boardless/engine';
import {ROLE_DEFS, type NightTask, type WerewolfView} from '@boardless/game-werewolf';
import type {AiPlayer, CatalogEntry, Decision} from '../../core/player.js';
import {
  anyOf,
  BASELINE_ABOUT,
  BASELINE_NAMES,
  chance,
  pickThenOk,
  press,
  refusedLast,
  safeMoves,
  seatOptions,
  waiting,
} from '../../core/policy.js';

/**
 * 狼人殺's baseline (N7): the game's `autoplay` behind the contract, from the seat's view. At night a pick, then ✅ — the
 * wolves follow the pack and confirm once every packmate has picked; the guard, the seer and the decoys pick at random;
 * the witch saves more often than she poisons. A dying shooter shoots; speeches end at once (the knight duels now and
 * then, a wolf seldom self-destructs: `/duel`, `/boom`, as people type them); votes go at random (🙅 now and then),
 * then ✅. The election: a third run, a candidate withdraws now and then; a sheriff passes the badge more often than
 * not. The dev tools' spear is the fake players' alone: a baseline doesn't see it as a lure, only as a seat.
 */
export const werewolfBaseline: AiPlayer = {
  act(request, {rng}) {
    const prompt = waiting(request);
    if (!prompt) return {};
    if (refusedLast(request)) return {moves: safeMoves(prompt)};
    const view = request.view as unknown as WerewolfView;
    const me = request.seat;
    const shielded = new Set(view.shielded);
    switch (prompt.key) {
      case 'night':
        return night(view, me, prompt, rng);
      case 'enlist':
        if (view.myRunConfirmed) return {};
        if (view.myRun !== null) return {moves: [press(prompt, 'ok')]};
        return {moves: pickThenOk(prompt, chance(rng, 35) ? 'y' : 'n')};
      case 'death': {
        if (view.ability !== 'shoot' && view.ability !== 'take')
          return {moves: [press(prompt, 'x')]};
        if (view.aim !== null) return {moves: [press(prompt, 'ok')]};
        const targets = seatOptions(prompt).filter((s) => !shielded.has(s));
        return {
          moves: targets.length > 0 ? pickThenOk(prompt, rng.pick(targets)) : [press(prompt, 'x')],
        };
      }
      case 'badge': {
        if (view.myBadgePick !== null) return {moves: [press(prompt, 'ok')]};
        const to = seatOptions(prompt);
        return {moves: pickThenOk(prompt, to.length === 0 || chance(rng, 30) ? 0 : rng.pick(to))};
      }
      case 'direction':
        return {moves: [press(prompt, rng.int(2) === 0 ? 'cw' : 'ccw')]};
      case 'campaign':
        // Another candidate speaks: 退水 only while picked and not yet confirmed.
        return view.myLeaving ? {moves: [press(prompt, 'ok')]} : {};
      case 'speech':
        return speech(view, me, prompt, rng);
      case 'vote': {
        if (view.myVoteConfirmed) return {};
        if (view.myVote !== null) return {moves: [press(prompt, 'ok')]};
        const others = seatOptions(prompt).filter((s) => s !== me);
        return {
          moves: pickThenOk(prompt, others.length === 0 || chance(rng, 10) ? 0 : rng.pick(others)),
        };
      }
      default:
        return {moves: safeMoves(prompt)};
    }
  },
};

const livingSeats = (view: WerewolfView): number[] =>
  view.alive.flatMap((alive, i) => (alive ? [i + 1] : []));

function night(view: WerewolfView, me: number, prompt: ActPrompt, rng: Rng): Decision {
  const task = view.task;
  if (task === null || view.myConfirmed) return {};
  const twoPart = view.nightAnswered !== null;
  const others = livingSeats(view).filter((s) => s !== me);
  if (twoPart && view.nightAnswered! > 0) {
    // The second part (Q27): the witch's two questions; a guess for anyone else.
    if (view.myPick !== null) return {moves: [press(prompt, 'ok')]};
    const target =
      task === 'witch'
        ? witchPick(view, others, rng)
        : others.length > 0 && chance(rng, 85)
          ? rng.pick(others)
          : 0;
    return {moves: pickThenOk(prompt, target)};
  }
  if (task === 'kill') {
    if (view.wolvesDecided) return {};
    const want = wolfPick(view, me, rng);
    const mateWaits = (view.packPicks ?? []).some((p) => p.seat !== me && p.pick === null);
    if (view.myPick !== want) {
      return {moves: mateWaits ? [press(prompt, want)] : pickThenOk(prompt, want)};
    }
    return mateWaits ? {} : {moves: [press(prompt, 'ok')]};
  }
  // One part: the witch waits for the wolves, and is done once she has acted.
  if (task === 'witch' && !twoPart && !view.witchTurn) return {};
  if (view.myPick !== null) return {moves: [press(prompt, 'ok')]};
  // Two parts: the witch's first pick is a suspect, like a decoy's.
  const as: NightTask = task === 'witch' && twoPart ? 'decoy' : task;
  return {moves: pickThenOk(prompt, nightPick(view, me, as, others, rng))};
}

/** The pack's pick, as a fake wolf follows it: a packmate's confirmed pick, else any packmate's, else one's own. */
function wolfPick(view: WerewolfView, me: number, rng: Rng): number {
  const shielded = new Set(view.shielded);
  const usable = (pick: number | null): pick is number => pick !== null && !shielded.has(pick);
  const mates = (view.packPicks ?? []).filter((p) => p.seat !== me && usable(p.pick));
  const sure = mates.filter((p) => p.confirmed).map((p) => p.pick!);
  if (sure.length > 0) {
    const counts = new Map<number, number>();
    for (const pick of sure) counts.set(pick, (counts.get(pick) ?? 0) + 1);
    return [...counts].sort((a, b) => b[1] - a[1])[0]![0];
  }
  const led = mates.at(-1)?.pick;
  if (led !== undefined && led !== null) return led;
  if (usable(view.myPick)) return view.myPick;
  const pack = new Set(view.pack ?? []);
  const prey = livingSeats(view).filter((s) => !pack.has(s) && !shielded.has(s));
  return prey.length === 0 || chance(rng, 8) ? 0 : rng.pick(prey);
}

function nightPick(
  view: WerewolfView,
  me: number,
  task: NightTask,
  others: number[],
  rng: Rng,
): number {
  switch (task) {
    case 'guard': {
      const allowed = livingSeats(view).filter((s) => s !== view.guardLast);
      return allowed.length === 0 || chance(rng, 10) ? 0 : rng.pick(allowed);
    }
    case 'check': {
      const checked = new Set((view.checks ?? []).map((c) => c.target));
      return anyOf(
        rng,
        others.filter((s) => !checked.has(s)),
      );
    }
    case 'witch':
      return witchPick(view, others, rng);
    case 'kill':
      return wolfPick(view, me, rng);
    default:
      return anyOf(rng, others);
  }
}

/** The antidote's question: a save more often than not; then the poison's, now and then, never on the target seen. */
function witchPick(view: WerewolfView, others: number[], rng: Rng): number {
  const kill = view.kill ?? 0;
  if (view.witchAsks === 'save') return kill > 0 && chance(rng, 60) ? kill : 0;
  if (view.witchSaving !== null) return 0;
  const shielded = new Set(view.shielded);
  const victims = others.filter((s) => s !== kill && !shielded.has(s));
  if (!view.potions?.poison || victims.length === 0 || !chance(rng, 25)) return 0;
  return rng.pick(victims);
}

/** The speaker's turn: in the campaign 退水 now and then; by day the knight's duel now and then; a wolf's rare boom. */
function speech(view: WerewolfView, me: number, prompt: ActPrompt, rng: Rng): Decision {
  const kind = view.speeches?.kind;
  if (view.speeches?.speaker !== me) return view.myLeaving ? {moves: [press(prompt, 'ok')]} : {};
  const def = view.myRole ? ROLE_DEFS[view.myRole] : undefined;
  const mayBoom = view.settings.boom && def !== undefined && def.boom !== null;
  if (kind === 'sheriff') {
    if (view.myLeaving) return {moves: [press(prompt, 'ok')]};
    if (mayBoom && chance(rng, 5)) return {moves: [{command: 'boom'}]};
    // 退水, then ✅: the second press is looked up after the first, once ✅ is offered.
    if (chance(rng, 8)) return {moves: [press(prompt, 'w'), press(prompt, 'ok')]};
    return {moves: [press(prompt, 'x')]};
  }
  if (kind === 'day' || kind === 'pk') {
    if (def?.duel && !view.duels.some((d) => d.seat === me) && chance(rng, 25)) {
      const shielded = new Set(view.shielded);
      const targets = livingSeats(view).filter((s) => s !== me && !shielded.has(s));
      if (targets.length > 0) return {moves: [duel(rng.pick(targets))]};
    }
    if (mayBoom && chance(rng, 3)) return {moves: [{command: 'boom'}]};
  }
  return {moves: [press(prompt, 'x')]};
}

const duel = (target: number): Move => ({command: 'duel', args: String(target)});

export const WEREWOLF_BASELINE: CatalogEntry = {
  profile: {
    id: 'werewolf.baseline',
    game: 'werewolf',
    version: 1,
    names: BASELINE_NAMES,
    about: BASELINE_ABOUT,
    method: 'baseline',
    environments: ['dev', 'staging'],
  },
  player: werewolfBaseline,
};
