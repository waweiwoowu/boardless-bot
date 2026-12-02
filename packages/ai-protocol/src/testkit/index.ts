import type {GameDef, Lang, Mode, RenderContext, Seat} from '@boardless/engine';
import type {ActRequest, ActSeat} from '../contract.js';
import {actRequest, announced} from '../observe.js';

/**
 * The protocol's test kit: the request an AI seat would be sent for a state, with a made-up table around it. A game's
 * secrecy tests hand it to the engine's `assertHidden`, which then also checks that two states a seat can't tell apart
 * give that seat the same request (04 §8).
 */

export interface SampleTable {
  players: number;
  /** Default: online, the only tables AI players sit at (Q68). */
  mode?: Mode;
  lang?: Lang;
  settings?: Record<string, unknown>;
}

/** The table a sample request is drawn for: seat 1 hosts, the even seats are AI players. */
export function sampleTable(opts: SampleTable): {table: RenderContext; seats: ActSeat[]} {
  const numbers = Array.from({length: opts.players}, (_, i) => i + 1);
  return {
    table: {
      lang: opts.lang ?? 'zh',
      code: '4821',
      mode: opts.mode ?? 'online',
      seats: numbers.map((seat) => ({
        seat,
        name: `P${seat}`,
        host: seat === 1,
        fake: false,
        status: 'active',
      })),
    },
    seats: numbers.map((seat) => ({
      seat,
      name: `P${seat}`,
      kind: seat % 2 === 0 ? 'ai' : 'human',
      status: 'active',
    })),
  };
}

/**
 * The request a seat would be sent for a state, the news included: what it would be told had the game gone from its
 * initial state to this one in a single dispatch. Kept per state, as a secrecy test compares one state with many.
 */
export function sampleRequest(
  def: GameDef,
  opts: SampleTable,
): (state: unknown, seat: Seat) => ActRequest {
  const {table, seats} = sampleTable(opts);
  const initial = def.module.initial();
  const draw = (state: unknown, seat: Seat): ActRequest =>
    actRequest({
      def,
      state,
      seat,
      table,
      seats,
      settings: opts.settings ?? {},
      profile: `${def.module.id}.sample`,
      gameId: 'g1',
      step: 1,
      attempt: 1,
      now: 0,
      respondBy: 30_000,
      news: announced(def, initial, state, seat, table),
    });
  const drawn = new WeakMap<object, Map<Seat, ActRequest>>();
  return (state, seat) => {
    const requests = drawn.get(state as object) ?? new Map<Seat, ActRequest>();
    drawn.set(state as object, requests);
    const request = requests.get(seat) ?? draw(state, seat);
    requests.set(seat, request);
    return request;
  };
}
