import type {ActRequest} from '@boardless/ai-protocol';
import type {AutoplayFor, GameDef} from '@boardless/engine';
import {avalonGame} from '@boardless/game-avalon';
import {spyGame} from '@boardless/game-spy';
import {STATIC_PAIRS} from '@boardless/wordgen';
import {describe, expect, it} from 'vitest';
import {
  arenaPlayers,
  drawContent,
  playGame,
  seatMix,
  type ArenaPlayers,
  type GameRecord,
} from '../src/arena/run.js';
import type {AiPlayer, CatalogEntry} from '../src/core/player.js';
import {waiting} from '../src/core/policy.js';
import {AVALON_BASELINE} from '../src/games/avalon/baseline.js';
import {SPY_BASELINE} from '../src/games/spy/baseline.js';
import {profile} from './helpers.js';

// The arena's table (04 §12): a game played in process through the service's own `act`, as the bot plays AI seats —
// the moves applied as a person's, a turn that always ends, the words routed by the game.

const spy = spyGame as unknown as GameDef;

/** Players that keep every request they were sent. */
function recording(entries: CatalogEntry[], log?: (line: string) => void) {
  const service = arenaPlayers(entries, log ? {log} : {});
  const sent: ActRequest[] = [];
  const players: ArenaPlayers = {
    ...service,
    act: (request) => {
      sent.push(request);
      return service.act(request);
    },
  };
  return {players, sent};
}

/** A 誰是臥底 table: seat 1 the given profile, the other five baselines. */
async function spyWith(player: AiPlayer, seed: string, log?: (line: string) => void) {
  const {players, sent} = recording(
    [{profile: profile('spy.test', ['dev']), player}, SPY_BASELINE],
    log,
  );
  const seats = seatMix(
    [
      {player: 'spy.test', count: 1},
      {player: 'spy.baseline', count: 5},
    ],
    players.profiles,
  );
  const record = await playGame({def: spy, seats, seed, players});
  return {record, sent: sent.filter((r) => r.seat === 1), all: sent};
}

const seat1 = (r: GameRecord) => r.bySeat[0]!;

describe('a turn always ends', () => {
  it('a seat that makes no move holds until nobody else can, then its fallback plays the turn', async () => {
    const {record, sent} = await spyWith({act: () => ({})}, 'idle');
    expect(record.outcome).toBeDefined();
    expect(seat1(record).moves).toBe(0);
    expect(seat1(record).fallbacks).toBeGreaterThan(0);
    expect(seat1(record).autoplayed).toBeGreaterThan(0);
    // Asked once a turn: it holds while what it sees stays the same.
    const asks = new Map<number, number>();
    for (const r of sent) asks.set(r.step, (asks.get(r.step) ?? 0) + 1);
    expect(Math.max(...asks.values())).toBeLessThanOrEqual(3);
  });

  it('plays an AI seat’s fallback as one, a fake player as a fake: the game’s autoplay is told which', async () => {
    const told = new Map<number, Set<AutoplayFor | undefined>>();
    const inner = spy.module;
    const def = {
      ...spy,
      module: {
        ...inner,
        autoplay: (state, seat, rng, playsFor) => {
          told.set(seat, (told.get(seat) ?? new Set()).add(playsFor));
          return inner.autoplay!(state, seat, rng, playsFor);
        },
      },
    } as GameDef;
    const {players} = recording([
      {profile: profile('spy.test', ['dev']), player: {act: () => ({})}},
    ]);
    const seats = seatMix(
      [
        {player: 'spy.test', count: 3},
        {player: 'fake', count: 3},
      ],
      players.profiles,
    );
    const record = await playGame({def, seats, seed: 'plays-for', players});
    expect(record.outcome).toBeDefined();
    const kinds = record.seats.map((s) => s.kind);
    for (const [seat, as] of told) {
      expect([...as]).toEqual([kinds[seat - 1] === 'ai' ? 'fallback' : 'fake']);
    }
    expect(new Set([...told.values()].flatMap((as) => [...as]))).toEqual(
      new Set(['fallback', 'fake']),
    );
  });

  it('three refusals in a turn and its fallback plays it; each refusal is news, in the bot’s words', async () => {
    const wrong: AiPlayer = {
      act: (request) => {
        const prompt = waiting(request);
        return prompt ? {moves: [{prompt: prompt.key, option: 'nope'}]} : {};
      },
    };
    const {record, sent} = await spyWith(wrong, 'wrong');
    expect(record.outcome).toBeDefined();
    expect(seat1(record).refused).toBe(seat1(record).fallbacks * 3);
    expect(seat1(record).fallbacks).toBeGreaterThan(0);
    const refusals = sent.flatMap((r) => r.news.filter((n) => n.kind === 'refused'));
    expect(refusals[0]).toEqual({
      kind: 'refused',
      text: '這個選項現在不能選：只能選這次列出的選項。',
    });
  });

  it('a failing player is a failure, and its fallback plays the turn', async () => {
    const lines: string[] = [];
    const broken: AiPlayer = {
      act: () => {
        throw new Error('boom');
      },
    };
    const {record} = await spyWith(broken, 'broken', (line) => lines.push(line));
    expect(record.outcome).toBeDefined();
    expect(seat1(record).failures).toBeGreaterThan(0);
    expect(seat1(record).fallbacks).toBe(seat1(record).failures);
    // By reason: the error's name, never what it says.
    expect(seat1(record).failedBy).toEqual({Error: seat1(record).failures});
    expect(seat1(record).requests).toBe(0);
    expect(
      lines.some((l) => /\[act\] arena-broken:1:\d+:1 spy\.test: failed \(Error\)/.test(l)),
    ).toBe(true);
  });

  it('throws when a game can’t end', async () => {
    const players = arenaPlayers([SPY_BASELINE]);
    const seats = seatMix([{player: 'spy.baseline', count: 6}], players.profiles);
    await expect(
      playGame({def: spy, seats, seed: 'short', players, maxCommands: 3}),
    ).rejects.toThrow(/no end after 3 commands/);
  });
});

describe('what a seat is sent and says', () => {
  it('sends the bot’s request: of the contract, its news what the game announced to it', async () => {
    const {sent} = await spyWith(SPY_BASELINE.player, 'news');
    expect(sent[0]!.id).toBe(`arena-news:1:${sent[0]!.step}:1`);
    expect(sent.every((r) => r.game.mode === 'online' && r.seats.length === 6)).toBe(true);
    // A game's results are its sections (in `rendered`); it announces little before the end: 阿瓦隆 the Lady's
    // examination, to her holder alone.
    const {players, sent: told} = recording([AVALON_BASELINE]);
    const seats = seatMix([{player: 'avalon.baseline', count: 8}], players.profiles);
    const avalon = avalonGame as unknown as GameDef;
    for (const seed of ['news-1', 'news-2']) {
      await playGame({def: avalon, seats, seed, players, settings: {lady: true}});
    }
    const news = told.filter((r) => r.news.some((n) => n.kind === 'announce'));
    expect(news.length).toBeGreaterThan(0);
    for (const r of news) {
      expect((r.view as {lady: {holder: number} | null}).lady).not.toBeNull();
    }
  });

  it('relays its words where the game routes them, never while nobody would hear', async () => {
    const chatty: AiPlayer = {
      act: (request, ctx) => ({...SPY_BASELINE.player.act(request, ctx), say: 'hi'}),
    } as AiPlayer;
    const {record, all} = await spyWith(chatty, 'chatty');
    expect(seat1(record).says).toBeGreaterThan(0);
    // Heard by the others on the vote's channel; nobody talks while a round is described (its talk is null).
    const heard = all
      .filter((r) => r.seat !== 1)
      .flatMap((r) => r.news.filter((n) => n.kind === 'talk'));
    expect(heard.length).toBeGreaterThan(0);
    expect(heard[0]).toMatchObject({from: 1, text: 'hi'});
    const said = all.filter((r) => r.seat === 1);
    expect(said.some((r) => r.talk === null)).toBe(true);
    expect(seat1(record).says).toBe(said.filter((r) => r.talk !== null).length);
  });

  it('sums what each answer cost', async () => {
    const costly: AiPlayer = {
      act: (request, ctx) => ({
        ...(SPY_BASELINE.player.act(request, ctx) as object),
        usage: {input: 100, output: 10},
      }),
    };
    const {record} = await spyWith(costly, 'cost');
    expect(seat1(record).usage).toEqual({
      input: 100 * seat1(record).requests,
      output: 10 * seat1(record).requests,
    });
    expect(record.bySeat[1]!.usage).toBeUndefined();
    expect(seat1(record).ms).toHaveLength(seat1(record).requests);
  });
});

describe('the table', () => {
  it('names AI seats as the bot does, 🤖 first, and fake players 🎲', () => {
    const profiles = [
      {...profile('spy.a'), names: ['小安', '阿福']},
      {...profile('spy.b'), names: ['小安']},
    ];
    const seats = seatMix(
      [
        {player: 'spy.a', count: 3},
        {player: 'spy.b', count: 1},
        {player: 'fake', count: 2},
      ],
      profiles,
    );
    expect(seats.map((s) => s.name)).toEqual([
      '🤖小安',
      '🤖阿福',
      '🤖小安2',
      '🤖小安3',
      '🎲1',
      '🎲2',
    ]);
    expect(seats[3]).toEqual({kind: 'ai', profile: 'spy.b', name: '🤖小安3'});
    expect(() => seatMix([{player: 'spy.c', count: 1}], profiles)).toThrow('no AI profile spy.c');
  });

  it('deals 誰是臥底 a pair of the static list, by the seed', () => {
    const pair = drawContent('wordPair', 'seed-1') as {a: string; b: string};
    expect(drawContent('wordPair', 'seed-1')).toEqual(pair);
    expect(STATIC_PAIRS.some((p) => p.a === pair.a && p.b === pair.b)).toBe(true);
    expect(() => drawContent('picture', 'seed-1')).toThrow('no content of kind picture');
  });

  it('refuses settings the game won’t start with', async () => {
    const players = arenaPlayers([SPY_BASELINE]);
    const seats = seatMix([{player: 'spy.baseline', count: 4}], players.profiles);
    await expect(
      playGame({
        def: spy,
        seats,
        seed: 's',
        players,
        settings: {blank: false, blankGuess: true, reveal: false, spies: 3},
      }),
    ).rejects.toThrow(/doesn't start with 4 players/);
  });
});
