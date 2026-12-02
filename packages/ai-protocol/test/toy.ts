import {createRng, isRejection, type GameDef} from '@boardless/engine';
import {toyGame, type ToyEvent, type ToySettings, type ToyState} from '@boardless/engine/toy';
import {actRequest, type ActRequest, type RequestInput} from '../src/index.js';
import {sampleTable} from '../src/testkit/index.js';

/** The engine's toy game as the protocol's tests play it: the one game this package may know. */
export const toy = toyGame as unknown as GameDef;

const fold = (state: ToyState, ...events: ToyEvent[]): ToyState =>
  events.reduce((s, e) => toyGame.module.evolve(s, e), state);

/** Three seats, seat 2 the oracle, the lucky number 1; the one round began at 1000 and closes at 61000. */
export function toyState(settings: Partial<ToySettings> = {}): ToyState {
  return fold(
    toyGame.module.initial(),
    {
      type: 'Dealt',
      players: 3,
      settings: {rounds: 1, oracle: true, voteSeconds: 60, ...settings},
      lucky: 1,
      oracle: 2,
    },
    {type: 'RoundStarted', round: 1, at: 1_000},
  );
}

/** The state after a seat's vote, the reveal included when it was the last. */
export function voted(state: ToyState, seat: number, choice: 1 | 2): ToyState {
  const events = toyGame.module.decide(
    state,
    {actor: {seat}, action: {type: 'vote', choice}, now: 2_000},
    createRng('toy'),
  );
  if (isRejection(events)) throw new Error(`refused: ${events.rejected}`);
  return fold(state, ...events);
}

export function toyRequest(over: Partial<RequestInput> = {}): ActRequest {
  const {table, seats} = sampleTable({players: 3});
  return actRequest({
    def: toy,
    state: toyState(),
    seat: 2,
    table,
    seats,
    settings: {rounds: 1},
    profile: 'toy.random',
    gameId: 'g7',
    step: 4,
    attempt: 2,
    now: 1_500,
    respondBy: 31_500,
    ...over,
  });
}
