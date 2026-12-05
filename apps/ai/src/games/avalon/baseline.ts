import type {Move} from '@boardless/ai-protocol';
import type {AvalonView} from '@boardless/game-avalon';
import type {AiPlayer, CatalogEntry} from '../../core/player.js';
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
 * 阿瓦隆's baseline (N7): the game's `autoplay` behind the contract, from the seat's view — the leader drafts a random
 * team (on it more often than not) seat by seat, then ✅; a vote approves two times in three; a card is Success from
 * good, Fail from evil more often than not; the Lady's and the Assassin's picks at random, then ✅. Never ↩️.
 */
export const avalonBaseline: AiPlayer = {
  act(request, {rng}) {
    const prompt = waiting(request);
    if (!prompt) return {};
    if (refusedLast(request)) return {moves: safeMoves(prompt)};
    const view = request.view as unknown as AvalonView;
    const me = request.seat;
    switch (prompt.key) {
      case 'team': {
        const size = view.sizes[view.round - 1] ?? 0;
        const draft = view.draft ?? [];
        if (draft.length === size) return {moves: [press(prompt, 'ok')]};
        const others = rng.shuffle(seatOptions(prompt).filter((s) => s !== me));
        const team = (chance(rng, 70) ? [me, ...others] : others).slice(0, size);
        // A press toggles a seat: off what the draft has and the team hasn't first, so it never runs over the size.
        const moves: Move[] = [
          ...draft.filter((s) => !team.includes(s)).map((s) => press(prompt, s)),
          ...team.filter((s) => !draft.includes(s)).map((s) => press(prompt, s)),
          press(prompt, 'ok'),
        ];
        return {moves};
      }
      case 'vote':
        if (view.myVote !== null) return {};
        return {moves: [press(prompt, chance(rng, 65) ? 'y' : 'n')]};
      case 'quest':
        return {
          moves: [press(prompt, view.myTeam === 'evil' && chance(rng, 60) ? 'f' : 's')],
        };
      case 'lady':
      case 'assassin': {
        const picked = prompt.key === 'lady' ? (view.lady?.pick ?? null) : view.target;
        if (picked !== null) return {moves: [press(prompt, 'ok')]};
        const seats = seatOptions(prompt);
        return {
          moves: seats.length > 0 ? pickThenOk(prompt, anyOf(rng, seats)) : safeMoves(prompt),
        };
      }
      default:
        return {moves: safeMoves(prompt)};
    }
  },
};

export const AVALON_BASELINE: CatalogEntry = {
  profile: {
    id: 'avalon.baseline',
    game: 'avalon',
    version: 1,
    names: BASELINE_NAMES,
    about: BASELINE_ABOUT,
    method: 'baseline',
    environments: ['dev', 'staging'],
  },
  player: avalonBaseline,
};
