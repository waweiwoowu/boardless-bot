import type {Profile} from '@boardless/ai-protocol';
import type {SpyView} from '@boardless/game-spy';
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
 * 誰是臥底's baseline (N7): the game's `autoplay` behind the contract, from the seat's view — a speaker describes with
 * a line that fits any word (online; in person ✅ 說完了), a voter picks another player still in at random (🙅 now and
 * then), then ✅; a 白板 voted out never guesses. It proves the plumbing; it doesn't try to win.
 */

/** Lines that fit any word, as the game's fake players say them (and the LLM player when its own won't do). */
export const NEUTRAL_LINES = {
  zh: [
    '這個很常見',
    '大家應該都看過',
    '跟生活很有關係',
    '有很多種',
    '很多人喜歡',
    '小時候就知道了',
  ],
  en: [
    'Very common',
    'Everyone has seen one',
    'Part of daily life',
    'Comes in many kinds',
    'Lots of people like it',
    'Known since childhood',
  ],
};

export const spyBaseline: AiPlayer = {
  act(request, {rng}) {
    const prompt = waiting(request);
    if (!prompt) return {};
    if (refusedLast(request)) return {moves: safeMoves(prompt)};
    const view = request.view as unknown as SpyView;
    switch (prompt.key) {
      case 'describe': {
        if (request.game.mode !== 'online') return {moves: [press(prompt, 'x')]};
        // Never a line that says the seat's own word: the game would refuse it.
        const lines = NEUTRAL_LINES[request.game.lang].filter(
          (l) => view.myWord === null || !l.includes(view.myWord),
        );
        return lines.length > 0
          ? {moves: [{text: rng.pick(lines)}]}
          : {moves: [press(prompt, 'x')]};
      }
      case 'vote': {
        if (view.myVoteConfirmed) return {};
        if (view.myVote !== null) return {moves: [press(prompt, 'ok')]};
        const others = seatOptions(prompt);
        const target = others.length === 0 || chance(rng, 10) ? 0 : anyOf(rng, others);
        return {moves: pickThenOk(prompt, target)};
      }
      case 'guess':
        return {moves: [press(prompt, '0')]};
      default:
        return {moves: safeMoves(prompt)};
    }
  },
};

export const SPY_BASELINE: CatalogEntry = {
  profile: {
    id: 'spy.baseline',
    game: 'spy',
    version: 1,
    names: BASELINE_NAMES,
    about: BASELINE_ABOUT,
    method: 'baseline',
    environments: ['dev', 'staging'],
  } satisfies Profile,
  player: spyBaseline,
};
