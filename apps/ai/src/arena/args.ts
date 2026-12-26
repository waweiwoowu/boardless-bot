import {parseArgs} from 'node:util';
import type {Lang} from '@boardless/engine';
import {ARENA_GAMES} from './players.js';

/** The command line's arguments (04 §12), read. */
export interface ArenaArgs {
  game: string;
  players: number;
  /** Who sits, in order before each game's shuffle: a profile's id, or `fake`. */
  mix: Array<{player: string; count: number}>;
  games: number;
  /** Game `n` plays seed `<seed>-<n>`. */
  seed: string;
  settings: Record<string, unknown>;
  lang: Lang;
  llm: 'none' | 'mock' | 'openai';
  think: boolean;
  answerMs: number;
  /** Games played at once. */
  parallel: number;
  out?: string;
  verbose: boolean;
}

export const USAGE = `pnpm --filter ai arena -- --game spy|avalon|werewolf [options]

  --players N        seats (default: the mix's, or the game's usual table)
  --mix LIST         who sits: <profile>:<count>,… — "baseline" is <game>.baseline, "llm" the
                     arena's own LLM player, "fake" a fake player (default: the baseline everywhere)
  --games N          games to play (default 20)
  --seed S           game n plays seed S-n (default arena)
  --settings JSON    the table's settings, over the game's online defaults
  --lang zh|en       the screens' language (default zh)
  --llm none|mock|openai   the LLM: none, the mock, or AI_LLM_* from .env.ai.staging (default none)
  --think            let the LLM player think first (Q83)
  --answer-ms N      an answer's time (default 60000)
  --parallel N       games played at once (default 1; a real LLM answers several seats at a time)
  --out FILE         also write the report as JSON, with these arguments
  --verbose          the service's log lines`;

const whole = (name: string, raw: string, min: number): number => {
  const n = Number(raw);
  if (!Number.isInteger(n) || n < min) throw new Error(`--${name} takes a whole number ≥ ${min}`);
  return n;
};

/** The arguments, or an error that says which one is wrong. */
export function parseArenaArgs(argv: readonly string[]): ArenaArgs {
  const {values} = parseArgs({
    args: argv.filter((a) => a !== '--'),
    options: {
      game: {type: 'string'},
      players: {type: 'string'},
      mix: {type: 'string'},
      games: {type: 'string', default: '20'},
      seed: {type: 'string', default: 'arena'},
      settings: {type: 'string'},
      lang: {type: 'string', default: 'zh'},
      llm: {type: 'string', default: 'none'},
      think: {type: 'boolean', default: false},
      'answer-ms': {type: 'string', default: '60000'},
      parallel: {type: 'string', default: '1'},
      out: {type: 'string'},
      verbose: {type: 'boolean', default: false},
    },
    strict: true,
  });
  const game = values.game ?? '';
  const known = ARENA_GAMES[game];
  if (!known) throw new Error(`--game is one of ${Object.keys(ARENA_GAMES).join(', ')}`);
  // Commas, or spaces: PowerShell hands an unquoted `a:1,b:2` over as `a:1 b:2`.
  const mix = (values.mix ?? '').split(/[,\s]+/).flatMap((item) => {
    if (item === '') return [];
    const [name = '', count = ''] = item.split(':');
    const player = name === 'fake' || name.includes('.') ? name : `${game}.${name}`;
    return [{player, count: whole('mix', count, 1)}];
  });
  const sum = mix.reduce((a, m) => a + m.count, 0);
  const players =
    values.players === undefined ? sum || known.players : whole('players', values.players, 1);
  if (mix.length === 0) mix.push({player: `${game}.baseline`, count: players});
  else if (sum !== players) {
    throw new Error(`--mix seats ${sum} players, --players says ${players}`);
  }
  let settings: Record<string, unknown> = {};
  if (values.settings !== undefined) {
    const parsed: unknown = JSON.parse(values.settings);
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
      throw new Error('--settings takes a JSON object');
    }
    settings = parsed as Record<string, unknown>;
  }
  const lang = values.lang;
  if (lang !== 'zh' && lang !== 'en') throw new Error('--lang is zh or en');
  const llm = values.llm;
  if (llm !== 'none' && llm !== 'mock' && llm !== 'openai') {
    throw new Error('--llm is none, mock or openai');
  }
  return {
    game,
    players,
    mix,
    games: whole('games', values.games, 1),
    seed: values.seed,
    settings,
    lang,
    llm,
    think: values.think,
    answerMs: whole('answer-ms', values['answer-ms'], 1000),
    parallel: whole('parallel', values.parallel, 1),
    ...(values.out === undefined ? {} : {out: values.out}),
    verbose: values.verbose,
  };
}
