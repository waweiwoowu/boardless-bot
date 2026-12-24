import type {Profile} from '@boardless/ai-protocol';
import type {GameDef} from '@boardless/engine';
import {avalonGame} from '@boardless/game-avalon';
import {spyGame} from '@boardless/game-spy';
import {werewolfGame} from '@boardless/game-werewolf';
import {llmPlayer} from '../core/llm.js';
import type {CatalogEntry} from '../core/player.js';
import {avalonSteady} from '../games/avalon/llm.js';
import {spySteady} from '../games/spy/llm.js';
import {werewolfSteady} from '../games/werewolf/llm.js';
import {PROFILES} from '../profiles.js';

/** The games the arena plays, by id, and a usual table for each. */
export const ARENA_GAMES: Record<string, {def: GameDef; players: number}> = {
  spy: {def: spyGame as unknown as GameDef, players: 6},
  avalon: {def: avalonGame as unknown as GameDef, players: 7},
  werewolf: {def: werewolfGame as unknown as GameDef, players: 9},
};

/**
 * The arena's own LLM player per game (`<game>.llm`): the generic one (`core/llm.ts`), never in the catalog the bot is
 * offered — N8's profiles are. It shows the plumbing with a real model, and runs the smoke with the mock.
 */
export function llmEntries(opts: {think?: boolean} = {}): CatalogEntry[] {
  return Object.keys(ARENA_GAMES).map((game) => {
    const profile: Profile = {
      id: `${game}.llm`,
      game,
      version: 1,
      names: [
        '阿智',
        '小慧',
        '阿明',
        '小琪',
        '阿哲',
        '小萱',
        '阿宏',
        '小婷',
        '阿翔',
        '小雅',
        '阿彬',
        '小真',
      ],
      about: {zh: '通用 LLM（競技場）', en: 'Generic LLM (the arena)'},
      method: 'llm',
      environments: ['dev'],
    };
    const player = llmPlayer({
      persona: {
        zh: '你是一位認真又友善的桌遊玩家，想贏這一局。',
        en: 'You are a keen, friendly board-game player who wants to win this game.',
      },
      // 誰是臥底's description online and the 白板's guess are typed.
      text: (request) =>
        request.game.type === 'spy' &&
        request.prompts.some((p) => p.key === 'describe' || p.key === 'guess'),
      ...(opts.think === undefined ? {} : {think: opts.think}),
    });
    return {profile, player, needsLlm: true};
  });
}

/** The catalog's LLM profiles the arena builds again with `--think` (Q83). */
const THINKING: Record<string, (opts: {think: boolean}) => CatalogEntry> = {
  'spy.steady': spySteady,
  'avalon.steady': avalonSteady,
  'werewolf.steady': werewolfSteady,
};

/** Every player the arena can seat: the catalog's (thinking, with `think`), and its own LLM players. */
export function arenaEntries(opts: {think?: boolean} = {}): CatalogEntry[] {
  const catalog = PROFILES.map((entry) => {
    const build = THINKING[entry.profile.id];
    return build && opts.think ? build({think: true}) : entry;
  });
  return [...catalog, ...llmEntries(opts)];
}
