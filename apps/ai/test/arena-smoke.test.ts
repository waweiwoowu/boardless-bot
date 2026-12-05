import {buildLlm} from '@boardless/llm';
import {describe, expect, it} from 'vitest';
import {parseArenaArgs} from '../src/arena/args.js';
import {ARENA_GAMES, arenaEntries} from '../src/arena/players.js';
import {report, reportText} from '../src/arena/report.js';
import {arenaPlayers, runArena, seatMix, type GameRecord} from '../src/arena/run.js';

// The arena's smoke (04 §12): a few games of each game with the generic LLM player on the mock LLM, beside the
// baseline and a fake player — nothing crashes, nothing stalls, the numbers add up. CI runs it with every test.

const mockLlm = (seed: number) =>
  buildLlm({provider: 'mock', prefix: 'AI_LLM'}, {label: 'arena', now: () => 0, mock: {seed}});

describe('the arena’s smoke, on the mock LLM', () => {
  it.each(Object.keys(ARENA_GAMES))('plays %s to the end, every seat answering', async (game) => {
    const {def, players: count} = ARENA_GAMES[game]!;
    const players = arenaPlayers(arenaEntries(), {llm: mockLlm(7)});
    const llmSeats = Math.ceil(count / 2);
    const seats = seatMix(
      [
        {player: `${game}.llm`, count: llmSeats},
        {player: `${game}.baseline`, count: count - llmSeats - 1},
        {player: 'fake', count: 1},
      ],
      players.profiles,
    );
    const {records, failed} = await runArena({
      def,
      seats,
      games: 3,
      seed: `smoke-${game}`,
      players,
    });
    expect(failed).toEqual([]);
    expect(records).toHaveLength(3);
    const numbers = report(records);
    const llm = numbers.players.find((p) => p.player === `${game}.llm`)!;
    expect(llm.seats).toBe(3 * llmSeats);
    expect(llm.requests).toBeGreaterThan(0);
    expect(llm.failures).toBe(0);
    expect(llm.usage?.input).toBeGreaterThan(0);
    expect(numbers.players.find((p) => p.player === `${game}.baseline`)!.refused).toBe(0);
    expect(reportText(numbers)).toContain(`${game}.llm: ${3 * llmSeats} seats`);
  });

  it('shuffles the seats per game, by its seed, and names the games it couldn’t play', async () => {
    const {def} = ARENA_GAMES.spy!;
    const players = arenaPlayers(arenaEntries());
    const seats = seatMix(
      [
        {player: 'spy.baseline', count: 5},
        {player: 'fake', count: 1},
      ],
      players.profiles,
    );
    const done: number[] = [];
    const run = (maxCommands?: number) =>
      runArena({
        def,
        seats,
        games: 3,
        seed: 'shuffle',
        players: arenaPlayers(arenaEntries()),
        onGame: (n) => done.push(n),
        ...(maxCommands ? {maxCommands} : {}),
      });
    const {records} = await run();
    const fakeAt = (r: GameRecord) => r.seats.findIndex((s) => s.kind === 'fake');
    expect(new Set(records.map(fakeAt)).size).toBeGreaterThan(1);
    expect((await run()).records.map(fakeAt)).toEqual(records.map(fakeAt));
    const short = await run(2);
    expect(short.records).toEqual([]);
    expect(short.failed.map((f) => f.seed)).toEqual(['shuffle-1', 'shuffle-2', 'shuffle-3']);
    expect(done).toEqual([1, 2, 3, 1, 2, 3, 1, 2, 3]);
  });
});

describe('the arena’s report', () => {
  it('tallies each player’s seats and wins, by side and by role, and its answers’ times', async () => {
    const {def} = ARENA_GAMES.avalon!;
    const players = arenaPlayers(arenaEntries());
    const seats = seatMix(
      [
        {player: 'avalon.baseline', count: 5},
        {player: 'fake', count: 2},
      ],
      players.profiles,
    );
    const {records} = await runArena({def, seats, games: 4, seed: 'report', players});
    const numbers = report(records);
    expect(numbers.games).toBe(4);
    expect(Object.values(numbers.ends).reduce((a, b) => a + b, 0)).toBe(4);
    const baseline = numbers.players.find((p) => p.player === 'avalon.baseline')!;
    expect(baseline.seats).toBe(20);
    expect(Object.values(baseline.byTeam).reduce((a, t) => a + t.seats, 0)).toBe(20);
    expect(Object.values(baseline.byRole).reduce((a, t) => a + t.wins, 0)).toBe(baseline.wins);
    expect(baseline.ms!.median).toBeLessThanOrEqual(baseline.ms!.p95);
    expect(baseline.ms!.p95).toBeLessThanOrEqual(baseline.ms!.max);
    const wins = records.reduce((a, r) => a + r.outcome.winners.length, 0);
    expect(numbers.players.reduce((a, p) => a + p.wins, 0)).toBe(wins);
    const text = reportText(numbers, ['report-9']);
    expect(text).toContain('avalon: 4 games, 1 failed (report-9)');
    expect(text).toContain('avalon.baseline: 20 seats');
    expect(text).toContain('fake: 8 seats');
  });
});

describe('the arena’s command line', () => {
  it('reads a mix, naming a game’s profiles by their own name', () => {
    const args = parseArenaArgs([
      '--',
      '--game',
      'werewolf',
      '--mix',
      'steady:5,baseline:3,fake:1',
      '--games',
      '100',
      '--llm',
      'openai',
      '--settings',
      '{"sheriff":false}',
    ]);
    expect(args).toMatchObject({
      game: 'werewolf',
      players: 9,
      mix: [
        {player: 'werewolf.steady', count: 5},
        {player: 'werewolf.baseline', count: 3},
        {player: 'fake', count: 1},
      ],
      games: 100,
      seed: 'arena',
      settings: {sheriff: false},
      lang: 'zh',
      llm: 'openai',
      think: false,
      answerMs: 60_000,
    });
    // PowerShell hands an unquoted list over with spaces.
    expect(parseArenaArgs(['--game', 'spy', '--mix', 'llm:2 baseline:4']).mix).toHaveLength(2);
  });

  it('seats the baseline everywhere by default, at the game’s usual table', () => {
    expect(parseArenaArgs(['--game', 'avalon']).mix).toEqual([
      {player: 'avalon.baseline', count: 7},
    ]);
    expect(parseArenaArgs(['--game', 'spy', '--players', '10']).players).toBe(10);
  });

  it('says which argument is wrong', () => {
    const fails =
      (...argv: string[]) =>
      () =>
        parseArenaArgs(argv);
    expect(fails()).toThrow('--game is one of spy, avalon, werewolf');
    expect(fails('--game', 'spy', '--mix', 'baseline:x')).toThrow('--mix takes a whole number');
    expect(fails('--game', 'spy', '--mix', 'baseline:4', '--players', '6')).toThrow(
      '--mix seats 4 players, --players says 6',
    );
    expect(fails('--game', 'spy', '--llm', 'gpt')).toThrow('--llm is none, mock or openai');
    expect(fails('--game', 'spy', '--settings', '[1]')).toThrow('--settings takes a JSON object');
    expect(fails('--game', 'spy', '--lang', 'fr')).toThrow('--lang is zh or en');
    expect(fails('--game', 'spy', '--answer-ms', '10')).toThrow(
      '--answer-ms takes a whole number ≥ 1000',
    );
    expect(fails('--game', 'spy', '--colour')).toThrow();
  });
});
