import type {AvalonView} from '@boardless/game-avalon';
import type {SpyView} from '@boardless/game-spy';
import {buildLlm} from '@boardless/llm';
import {describe, expect, it} from 'vitest';
import {parseArenaArgs} from '../src/arena/args.js';
import {ARENA_GAMES, arenaEntries} from '../src/arena/players.js';
import {report, reportText} from '../src/arena/report.js';
import {arenaPlayers, runArena, seatMix, type GameRecord} from '../src/arena/run.js';
import {NEUTRAL_LINES} from '../src/games/spy/baseline.js';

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

  it('plays 誰是臥底 with its LLM player (N8), every answer read, nothing refused', async () => {
    const {def} = ARENA_GAMES.spy!;
    const players = arenaPlayers(arenaEntries(), {llm: mockLlm(11)});
    const seats = seatMix(
      [
        {player: 'spy.steady', count: 4},
        {player: 'spy.baseline', count: 2},
      ],
      players.profiles,
    );
    const {records, failed} = await runArena({def, seats, games: 4, seed: 'smoke-steady', players});
    expect(failed).toEqual([]);
    const steady = report(records).players.find((p) => p.player === 'spy.steady')!;
    expect(steady.seats).toBe(16);
    expect(steady.requests).toBeGreaterThan(0);
    expect(steady.failures).toBe(0);
    expect(steady.refused).toBe(0);
    expect(steady.fallbacks).toBe(0);
    // The mock writes "mock" in every field: its guess of the civilians' word, its description and its line. A line
    // that says the word it guessed marks the seat, so every description is a neutral one and no line is said
    // (arena.test.ts relays a line).
    expect(steady.says).toBe(0);
    const steadys = records.flatMap((r) =>
      (r.final as SpyView).descriptions.filter((d) => {
        const seat = r.seats[d.seat - 1]!;
        return seat.kind === 'ai' && seat.profile === 'spy.steady';
      }),
    );
    expect(steadys.length).toBeGreaterThan(0);
    for (const d of steadys) expect(NEUTRAL_LINES.zh).toContain(d.text);
  });

  it('plays 狼人殺 with its LLM player (N8), every answer read, nothing refused', async () => {
    const {def} = ARENA_GAMES.werewolf!;
    const players = arenaPlayers(arenaEntries(), {llm: mockLlm(13)});
    const seats = seatMix(
      [
        {player: 'werewolf.steady', count: 5},
        {player: 'werewolf.baseline', count: 4},
      ],
      players.profiles,
    );
    const {records, failed} = await runArena({def, seats, games: 4, seed: 'smoke-ww', players});
    expect(failed).toEqual([]);
    const steady = report(records).players.find((p) => p.player === 'werewolf.steady')!;
    expect(steady.seats).toBe(20);
    expect(steady.requests).toBeGreaterThan(0);
    expect(steady.failures).toBe(0);
    expect(steady.refused).toBe(0);
    expect(steady.fallbacks).toBe(0);
    // Its speeches are said: the mock writes "mock" in every field.
    expect(steady.says).toBeGreaterThan(0);
    expect(steady.chars).toBe(4 * steady.says);
    expect(reportText(report(records))).toMatch(/words \d+ \(4 characters each\)/);
  });

  it('plays 阿瓦隆 with its LLM player (N8), every answer read, nothing refused', async () => {
    const {def} = ARENA_GAMES.avalon!;
    const players = arenaPlayers(arenaEntries(), {llm: mockLlm(17)});
    const seats = seatMix(
      [
        {player: 'avalon.steady', count: 4},
        {player: 'avalon.baseline', count: 3},
      ],
      players.profiles,
    );
    const {records, failed} = await runArena({def, seats, games: 6, seed: 'smoke-av', players});
    expect(failed).toEqual([]);
    const numbers = report(records);
    const steady = numbers.players.find((p) => p.player === 'avalon.steady')!;
    expect(steady.seats).toBe(24);
    expect(steady.failures).toBe(0);
    expect(steady.refused).toBe(0);
    expect(steady.fallbacks).toBe(0);
    expect(steady.missedBy).toEqual({});
    // Its lines are said: the mock writes "mock" in every field.
    expect(steady.says).toBeGreaterThan(0);
    expect(steady.chars).toBe(4 * steady.says);
    // The answers that asked the LLM are timed apart: every team and some of the votes, no quest card.
    const {team, vote, assassin, ...rest} = steady.llmByPrompt!;
    expect(rest).toEqual({});
    expect(team!.n).toBe(steady.msByPrompt!.team!.n);
    expect(vote!.n).toBeLessThan(steady.msByPrompt!.vote!.n);
    expect(steady.llmMs!.n).toBe(team!.n + vote!.n + (assassin?.n ?? 0));
    expect(numbers.players.find((p) => p.player === 'avalon.baseline')!.llmMs).toBeUndefined();
    expect(reportText(numbers)).toContain(`  the LLM’s, ${steady.llmMs!.n} of them: median `);
  });

  it('counts what 阿瓦隆’s LLM player missed: the model down, its moves played without a word', async () => {
    const {def} = ARENA_GAMES.avalon!;
    const down = mockLlm(17);
    down.llm.complete = () => Promise.reject(new TypeError('fetch failed'));
    const players = arenaPlayers(arenaEntries(), {llm: down});
    const seats = seatMix([{player: 'avalon.steady', count: 7}], players.profiles);
    const {records, failed} = await runArena({def, seats, games: 2, seed: 'down-av', players});
    expect(failed).toEqual([]);
    const numbers = report(records);
    const [steady] = numbers.players;
    expect(steady).toMatchObject({failures: 0, fallbacks: 0, refused: 0, says: 0});
    expect(steady!.missedBy.TypeError).toBeGreaterThan(0);
    // One it asked and didn't get is timed with the LLM's too: a late line took its time.
    expect(steady!.llmMs!.n).toBe(steady!.missedBy.TypeError);
    expect(reportText(numbers)).toMatch(/failed 0, without the LLM (\d+) \(TypeError \1\) · moves/);
  });

  it('plays games at once with --parallel, the same records in game order', async () => {
    const {def} = ARENA_GAMES.spy!;
    const run = (parallel: number) => {
      const players = arenaPlayers(arenaEntries());
      return runArena({
        def,
        seats: seatMix([{player: 'spy.baseline', count: 6}], players.profiles),
        games: 5,
        seed: 'parallel',
        players,
        parallel,
      });
    };
    const one = await run(1);
    const three = await run(3);
    expect(three.records.map((r) => r.seed)).toEqual(one.records.map((r) => r.seed));
    expect(three.records.map((r) => r.outcome)).toEqual(one.records.map((r) => r.outcome));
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
    // Every answer's time once by its seat's role, and once by the prompt it answered.
    expect(baseline.ms!.n).toBe(baseline.requests);
    const count = (t: Record<string, {n: number}>) => Object.values(t).reduce((a, x) => a + x.n, 0);
    expect(count(baseline.msByRole!)).toBe(baseline.requests);
    expect(count(baseline.msByPrompt!)).toBe(baseline.requests);
    expect(Object.keys(baseline.msByRole!).every((role) => role in baseline.byRole)).toBe(true);
    expect(baseline.msByPrompt).not.toHaveProperty('news');
    const fake = numbers.players.find((p) => p.player === 'fake')!;
    expect(fake.ms).toBeUndefined();
    expect(fake.msByRole).toBeUndefined();
    const wins = records.reduce((a, r) => a + r.outcome.winners.length, 0);
    expect(numbers.players.reduce((a, p) => a + p.wins, 0)).toBe(wins);
    const text = reportText(numbers, ['report-9']);
    expect(text).toContain('avalon: 4 games, 1 failed (report-9)');
    expect(text).toContain('avalon.baseline: 20 seats');
    expect(text).toContain('    by role, median · p95: ');
    expect(text).toContain('    by prompt, median · p95: ');
    expect(text).toContain('fake: 8 seats');
  });

  it('adds 阿瓦隆’s own numbers: votes that were right, clean teams, the quests, the Assassin’s hits', async () => {
    const {def} = ARENA_GAMES.avalon!;
    const players = arenaPlayers(arenaEntries());
    const seats = seatMix([{player: 'avalon.baseline', count: 7}], players.profiles);
    const {records} = await runArena({def, seats, games: 20, seed: 'av-measures', players});
    const numbers = report(records);
    const game = numbers.measures!;
    const finals = records.map((r) => r.final as AvalonView);
    const sum = (of: (v: AvalonView) => number) => finals.reduce((a, v) => a + of(v), 0);
    expect(game['quests won by good']).toEqual({
      n: sum((v) => v.quests.filter((q) => q.success).length),
      of: sum((v) => v.quests.length),
    });
    // Every failed quest's team could fail.
    expect(game['teams sent that could fail']!.n).toBeGreaterThanOrEqual(
      sum((v) => v.quests.filter((q) => !q.success).length),
    );
    expect(game.proposals).toEqual({n: sum((v) => v.proposals.length), of: 20, mean: true});
    const calls = finals.filter((v) => v.assassination !== null);
    const hits = {n: calls.filter((v) => v.assassination!.hit).length, of: calls.length};
    expect(calls.length).toBeGreaterThan(0);
    expect(game['the Assassin’s hits on Merlin']).toEqual(hits);
    const own = numbers.players[0]!.measures!;
    expect(own['the Assassin’s hits on Merlin']).toEqual(hits);
    expect(own['Merlin found by the Assassin']).toEqual(hits);
    // Every vote on a round's first four proposals is counted once, for one side.
    expect(own['good votes that were right']!.of + own['evil votes for its side']!.of).toBe(
      sum((v) => 7 * v.proposals.filter((p) => p.votes !== null && p.attempt < 5).length),
    );
  });

  it('adds 誰是臥底’s own numbers: whose votes found the other side, the rounds, the 白板’s guesses', async () => {
    const {def} = ARENA_GAMES.spy!;
    const players = arenaPlayers(arenaEntries());
    const seats = seatMix([{player: 'spy.baseline', count: 8}], players.profiles);
    const {records} = await runArena({
      def,
      seats,
      games: 12,
      seed: 'measures',
      players,
      settings: {blank: true, blankGuess: true},
    });
    const numbers = report(records);
    const game = numbers.measures!;
    expect(game.rounds!.of).toBe(12);
    expect(game.rounds!.n / 12).toBeGreaterThanOrEqual(1);
    expect(game['the blank guessed right']!.n).toBe(0); // the baseline never guesses
    const own = numbers.players[0]!.measures!;
    // Every ballot cast is counted once: as an abstention, or on one side.
    const ballots = records.reduce(
      (a, r) =>
        a +
        (
          r.final as {reveals: Array<{voters: number[]; ballots: Array<number | null>}>}
        ).reveals.reduce(
          (b, v) => b + v.voters.filter((s) => typeof v.ballots[s - 1] === 'number').length,
          0,
        ),
      0,
    );
    expect(own.abstained!.of).toBe(ballots);
    expect(
      own.abstained!.n +
        own['civilian votes on the spies']!.of +
        own['spy votes on a civilian']!.of,
    ).toBe(ballots);
    const text = reportText(numbers);
    expect(text).toMatch(/the game: rounds \d\.\d · first voted out was a spy \d+\/\d+/);
    expect(text).toMatch(/ {2}civilian votes on the spies \d+\/\d+ \(\d+\.\d%\)/);
  });

  it('adds 狼人殺’s own numbers: whose exile votes found the other side, the wolves exiled, the seer’s checks', async () => {
    const {def} = ARENA_GAMES.werewolf!;
    const players = arenaPlayers(arenaEntries());
    const seats = seatMix([{player: 'werewolf.baseline', count: 9}], players.profiles);
    const {records} = await runArena({def, seats, games: 12, seed: 'ww-measures', players});
    const numbers = report(records);
    const game = numbers.measures!;
    expect(game.days!.of).toBe(12);
    expect(game['first exiled was a wolf']!.of).toBeLessThanOrEqual(12);
    const own = numbers.players[0]!.measures!;
    type Final = {
      reveals: Array<{kind: string; voters: number[]; ballots: Array<number | null>}>;
      nights: Array<{check: unknown}>;
    };
    // Every exile ballot cast is counted once: as an abstention, or on one side.
    const ballots = records.reduce(
      (a, r) =>
        a +
        (r.final as Final).reveals
          .filter((v) => v.kind === 'day' || v.kind === 'pk')
          .reduce(
            (b, v) => b + v.voters.filter((s) => typeof v.ballots[s - 1] === 'number').length,
            0,
          ),
      0,
    );
    expect(own.abstained!.of).toBe(ballots);
    expect(
      own.abstained!.n + own['good votes on a wolf']!.of + own['wolf votes on a good player']!.of,
    ).toBe(ballots);
    // Every wolf seat once; every night's check once.
    expect(own['a wolf exiled']!.of).toBe(12 * 3);
    const checks = records.reduce(
      (a, r) => a + (r.final as Final).nights.filter((n) => n.check !== null).length,
      0,
    );
    expect(own['seer checks on a wolf']!.of).toBe(checks);
    // Every god seat once (9 seats: the seer, the witch, the hunter), and each death counted once at most.
    expect(own['a god killed by night']!.of).toBe(12 * 3);
    expect(own['a god exiled']!.of).toBe(12 * 3);
    expect(own['a god killed by night']!.n + own['a god exiled']!.n).toBeLessThanOrEqual(12 * 3);
    const poisons = records.reduce(
      (a, r) =>
        a +
        (r.final as {nights: Array<{poison: number}>}).nights.filter((n) => n.poison > 0).length,
      0,
    );
    expect(own['witch poisons on a wolf']?.of ?? 0).toBe(poisons);
    expect(game['the seer killed by night']!.of).toBe(12);
    expect(game['the night the seer died']!.of).toBe(game['the seer killed by night']!.n);
    expect(reportText(numbers)).toMatch(/the game: days \d\.\d · first exiled was a wolf \d+\/\d+/);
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
      parallel: 1,
    });
    expect(parseArenaArgs(['--game', 'spy', '--parallel', '3']).parallel).toBe(3);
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
    expect(fails('--game', 'spy', '--parallel', '0')).toThrow(
      '--parallel takes a whole number ≥ 1',
    );
    expect(fails('--game', 'spy', '--colour')).toThrow();
  });
});
