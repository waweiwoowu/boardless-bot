import type {GameDef} from '../contract.js';
import {
  toyRules,
  type ToyAction,
  type ToyEvent,
  type ToySettings,
  type ToyState,
  type ToyView,
} from './rules.js';
import {toyUi} from './ui.js';

export {toyRules, toyUi};
export type {
  ToyAction,
  ToyChoice,
  ToyEvent,
  ToyRound,
  ToySettings,
  ToyState,
  ToyView,
} from './rules.js';

/** 多數決, the dev-only toy game (decision Q9): registered only outside prod. */
export const toyGame: GameDef<ToyState, ToyAction, ToyEvent, ToySettings, ToyView> = {
  module: toyRules,
  ui: toyUi,
};
