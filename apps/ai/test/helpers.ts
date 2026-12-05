import {actRequest, type ActRequest, type Profile} from '@boardless/ai-protocol';
import {sampleTable} from '@boardless/ai-protocol/testkit';
import {createRng, type GameDef} from '@boardless/engine';
import {toyGame} from '@boardless/engine/toy';
import type {EndpointHealth, LlmProvider} from '@boardless/llm';
import type {AiPlayer, CatalogEntry} from '../src/core/player.js';
import type {Log} from '../src/log.js';
import {Catalog} from '../src/profiles.js';
import {AiService, type AiServiceOptions} from '../src/service.js';

/** The engine's toy game: real requests, drawn by the protocol's own `actRequest`, without a real game's rules. */
export const toy = toyGame as unknown as GameDef;

/** A toy request: seat 2 of game `g1`, the round's vote open; `over` changes any input. */
export function toyRequest(
  over: {seat?: number; game?: string; step?: number; attempt?: number} = {},
): ActRequest {
  const {table, seats} = sampleTable({players: 3});
  const state = toyGame.module
    .setup({
      players: 3,
      settings: toyGame.module.settings.defaults(3, 'online'),
      mode: 'online',
      rng: createRng('toy'),
      now: 1_000,
    })
    .reduce((s, e) => toyGame.module.evolve(s, e), toyGame.module.initial());
  return actRequest({
    def: toy,
    state,
    seat: over.seat ?? 2,
    table,
    seats,
    settings: {},
    profile: 'toy.scripted',
    gameId: over.game ?? 'g1',
    step: over.step ?? 1,
    attempt: over.attempt ?? 1,
    now: 1_000,
    respondBy: 31_000,
  });
}

export function profile(
  id: string,
  environments: Profile['environments'] = ['dev', 'staging', 'prod'],
): Profile {
  const [game = 'toy'] = id.split('.');
  return {
    id,
    game,
    version: 1,
    names: ['阿狼'],
    about: {zh: '測試', en: 'A test'},
    method: 'baseline',
    environments,
  };
}

/** A service over the given players (`toy.scripted` by default), with a recorded log and a fixed clock. */
export function serviceWith(
  player: AiPlayer,
  opts: Partial<AiServiceOptions> & {entries?: CatalogEntry[]} = {},
): {service: AiService; lines: string[]} {
  const lines: string[] = [];
  const log: Log = (line) => lines.push(line);
  const {entries: given, ...rest} = opts;
  const appEnv = rest.appEnv ?? 'dev';
  const entries = given ?? [{profile: profile('toy.scripted'), player}];
  const service = new AiService({
    appEnv,
    catalog: rest.catalog ?? new Catalog(entries, appEnv, rest.llm !== undefined),
    build: {version: '0.2.0', revision: 'abc1234'},
    now: Date.now,
    log,
    ...rest,
  });
  return {service, lines};
}

/** An LLM provider that answers nothing, with each endpoint's health as given. */
export function stubProvider(
  primary?: EndpointHealth,
  fallback?: EndpointHealth | false,
): LlmProvider {
  return {
    name: 'openai',
    llm: {complete: () => Promise.reject(new Error('no LLM in the tests'))},
    models: fallback === false ? {primary: 'local-a'} : {primary: 'local-a', fallback: 'local-b'},
    health: () => ({
      ...(primary ? {primary} : {}),
      ...(fallback ? {fallback} : {}),
    }),
    probe: () => Promise.resolve(),
    modelWarnings: () => Promise.resolve([]),
  };
}
