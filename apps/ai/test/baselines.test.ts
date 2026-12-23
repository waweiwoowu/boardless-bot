import {waits, type ActRequest, type ActResponse} from '@boardless/ai-protocol';
import {deriveRng, type GameDef, type Lang} from '@boardless/engine';
import {avalonGame} from '@boardless/game-avalon';
import {spyGame} from '@boardless/game-spy';
import {werewolfGame, type WerewolfView} from '@boardless/game-werewolf';
import {describe, expect, it} from 'vitest';
import {arenaPlayers, playGame, seatMix, type GameRecord} from '../src/arena/run.js';
import {Memories} from '../src/core/memory.js';
import type {Decision} from '../src/core/player.js';
import {PROFILES} from '../src/profiles.js';

// The baseline profiles (N7): each game's `autoplay` behind the contract, from what the seat sees. Whole games in the
// arena, every AI seat a baseline: a refusal or a fallback would mean a baseline went out of step with its game's rules
// or screens, which is what these tests are for.

const GAMES: Record<string, GameDef> = {
  spy: spyGame as unknown as GameDef,
  avalon: avalonGame as unknown as GameDef,
  werewolf: werewolfGame as unknown as GameDef,
};

interface Table {
  game: string;
  players: number;
  settings?: Record<string, unknown>;
  lang?: Lang;
  /** Seats played by the dev tools' fake players, after the AI seats. */
  fakes?: number;
}

interface Played {
  records: GameRecord[];
  /** Every request sent and its answer, in order. */
  asked: Array<{request: ActRequest; answer: ActResponse}>;
}

/** Whole games at one table, a seed each, every AI seat its game's baseline. */
async function play(table: Table, games: number, label = 'baseline'): Promise<Played> {
  const def = GAMES[table.game]!;
  const asked: Played['asked'] = [];
  const records: GameRecord[] = [];
  for (let i = 0; i < games; i++) {
    const service = arenaPlayers(PROFILES);
    const players = {
      ...service,
      act: async (request: ActRequest) => {
        const got = await service.act(request);
        asked.push({request, answer: got.answer});
        return got;
      },
    };
    const fakes = table.fakes ?? 0;
    const seats = seatMix(
      [
        {player: `${table.game}.baseline`, count: table.players - fakes},
        {player: 'fake', count: fakes},
      ],
      service.profiles,
    );
    records.push(
      await playGame({
        def,
        seats,
        seed: `${label}-${table.game}-${table.players}-${i}`,
        players,
        ...(table.settings ? {settings: table.settings} : {}),
        ...(table.lang ? {lang: table.lang} : {}),
      }),
    );
  }
  return {records, asked};
}

const total = (records: GameRecord[], key: 'refused' | 'fallbacks' | 'failures' | 'moves') =>
  records.reduce((sum, r) => sum + r.bySeat.reduce((s, seat) => s + seat[key], 0), 0);

/** The player behind a profile, asked directly. */
function ask(profile: string, request: ActRequest, seed = request.id): Decision {
  const entry = PROFILES.find((e) => e.profile.id === profile)!;
  const decision = entry.player.act(request, {
    memory: new Memories(() => 0).of(request.game.id, request.seat),
    rng: deriveRng(seed, profile),
    signal: new AbortController().signal,
    appEnv: 'dev',
  });
  if (decision instanceof Promise) throw new Error('a baseline answers at once');
  return decision;
}

const TABLES: Table[] = [
  {game: 'spy', players: 4},
  {game: 'spy', players: 6},
  {game: 'spy', players: 9, settings: {blank: true, blankGuess: true}},
  {game: 'spy', players: 12, lang: 'en'},
  {game: 'avalon', players: 5},
  {game: 'avalon', players: 7, settings: {lady: true}},
  {game: 'avalon', players: 8, settings: {roles: 'custom', mordred: true, lady: true}},
  {game: 'avalon', players: 10, settings: {voteChanges: 'locked'}, lang: 'en'},
  {game: 'werewolf', players: 6},
  {game: 'werewolf', players: 9},
  {game: 'werewolf', players: 9, settings: {sheriff: false}},
  {
    game: 'werewolf',
    players: 10,
    settings: {
      roles: 'custom',
      wolves: 3,
      guard: true,
      decoys: true,
      twoPart: false,
      wolfSplit: 'agree',
    },
    lang: 'en',
  },
  {
    game: 'werewolf',
    players: 12,
    settings: {
      roles: 'custom',
      wolves: 3,
      guard: true,
      idiot: true,
      hunter: false,
      knight: true,
      wolfKing: true,
      whiteWolf: true,
      decoys: true,
      twoPart: true,
    },
  },
];

const name = (t: Table) =>
  `${t.game} at ${t.players}${t.settings ? ` ${JSON.stringify(t.settings)}` : ''}${t.lang ? ` (${t.lang})` : ''}`;

describe('the baselines, in whole games', () => {
  it.each(TABLES.map((t) => [name(t), t] as const))(
    'plays %s to the end: no move refused, no turn left to the fallback',
    async (_, table) => {
      const {records} = await play(table, 4);
      for (const r of records) expect(r.outcome.winners.length).toBeGreaterThan(0);
      expect(total(records, 'moves')).toBeGreaterThan(0);
      expect(total(records, 'refused')).toBe(0);
      expect(total(records, 'fallbacks')).toBe(0);
      expect(total(records, 'failures')).toBe(0);
    },
  );

  it('plays beside fake players', async () => {
    for (const table of [
      {game: 'spy', players: 8, fakes: 3},
      {game: 'avalon', players: 9, fakes: 4, settings: {lady: true}},
      {game: 'werewolf', players: 9, fakes: 4},
    ]) {
      const {records} = await play(table, 3);
      expect(total(records, 'refused')).toBe(0);
      expect(total(records, 'fallbacks')).toBe(0);
      const fakeMoves = records.flatMap((r) =>
        r.seats.flatMap((s, i) => (s.kind === 'fake' ? [r.bySeat[i]!.autoplayed] : [])),
      );
      expect(fakeMoves.reduce((a, b) => a + b, 0)).toBeGreaterThan(0);
    }
  });

  it('plays the same game again from the same seed', async () => {
    for (const game of Object.keys(GAMES)) {
      const table = {game, players: game === 'spy' ? 6 : 9};
      // Wall times differ from run to run; which prompts were answered doesn't.
      const strip = (r: GameRecord) => ({
        ...r,
        bySeat: r.bySeat.map(({ms: _ms, msByPrompt, ...rest}) => ({
          ...rest,
          asked: Object.fromEntries(Object.entries(msByPrompt).map(([k, v]) => [k, v.length])),
        })),
      });
      const [a, b] = await Promise.all([play(table, 1, 'again'), play(table, 1, 'again')]);
      expect(strip(b.records[0]!)).toEqual(strip(a.records[0]!));
      expect(b.asked.map((x) => x.answer)).toEqual(a.asked.map((x) => x.answer));
    }
  });
});

describe('the baselines, one request at a time', () => {
  it('after a refusal, plays only what the prompt offers', async () => {
    for (const game of Object.keys(GAMES)) {
      const {asked} = await play({game, players: game === 'avalon' ? 7 : 9}, 1, 'refused');
      const decisions = asked.map((a) => a.request).filter(waits);
      expect(decisions.length).toBeGreaterThan(10);
      for (const request of decisions) {
        const refused: ActRequest = {
          ...request,
          news: [...request.news, {kind: 'refused', text: 'no'}],
        };
        const moves = ask(`${game}.baseline`, refused).moves ?? [];
        expect(moves.length).toBeGreaterThan(0);
        for (const move of moves) {
          expect('prompt' in move).toBe(true);
          if (!('prompt' in move)) continue;
          const prompt = refused.prompts.find((p) => p.key === move.prompt);
          expect(prompt?.options.some((o) => o.arg === move.option && !o.aside)).toBe(true);
        }
      }
    }
  });

  it('describes 誰是臥底 online in words that never say its own word', async () => {
    const {asked} = await play({game: 'spy', players: 6}, 2, 'describe');
    const turns = asked.filter(({request}) => request.prompts.some((p) => p.key === 'describe'));
    expect(turns.length).toBeGreaterThan(5);
    for (const {request, answer} of turns) {
      const word = (request.view as {myWord: string | null}).myWord;
      expect(answer.moves).toHaveLength(1);
      const [move] = answer.moves;
      expect(move && 'text' in move).toBe(true);
      if (word !== null && move && 'text' in move) expect(move.text).not.toContain(word);
    }
  });

  it('types 狼人殺’s /duel as the knight by day, and a wolf’s /boom, as people do', async () => {
    const settings = {roles: 'custom', wolves: 3, guard: true, hunter: false, knight: true};
    const {asked} = await play({game: 'werewolf', players: 12, settings}, 2, 'typed');
    const speaking = (role: string, kind: string) =>
      asked
        .map((a) => a.request)
        .find((r) => {
          const view = r.view as unknown as WerewolfView;
          return (
            view.myRole === role && view.speeches?.kind === kind && view.speeches.speaker === r.seat
          );
        });
    const knight = speaking('knight', 'day');
    const wolf = speaking('wolf', 'day');
    expect(knight && wolf).toBeTruthy();
    // A duel is a quarter of the knight's speeches, a boom 3% of a wolf's: drawn 300 times each.
    const tries = (request: ActRequest) =>
      Array.from(
        {length: 300},
        (_, i) => ask('werewolf.baseline', request, `try-${i}`).moves ?? [],
      );
    const duels = tries(knight!).flatMap((moves) => moves.filter((m) => 'command' in m));
    expect(duels.length).toBeGreaterThan(0);
    const view = knight!.view as unknown as WerewolfView;
    for (const duel of duels) {
      expect(duel).toMatchObject({command: 'duel'});
      const target = Number('args' in duel ? duel.args : NaN);
      expect(target).not.toBe(knight!.seat);
      expect(view.alive[target - 1]).toBe(true);
    }
    const booms = tries(wolf!).flatMap((moves) => moves.filter((m) => 'command' in m));
    expect(booms.length).toBeGreaterThan(0);
    for (const boom of booms) expect(boom).toEqual({command: 'boom'});
  });

  it('answers nothing while it waits on others, and moves once they have', async () => {
    // A wolf whose pack hasn't picked presses its pick without ✅; asked again once a packmate picks, it confirms.
    const {asked, records} = await play({game: 'werewolf', players: 12}, 2, 'wait');
    expect(asked.some(({request, answer}) => waits(request) && answer.moves.length === 0)).toBe(
      true,
    );
    const held = asked.filter(({request, answer}) => {
      const view = request.view as unknown as WerewolfView;
      return view.task === 'kill' && answer.moves.length === 1;
    });
    expect(held.length).toBeGreaterThan(0);
    expect(total(records, 'fallbacks')).toBe(0);
  });
});
