import {afterEach, describe, expect, it} from 'vitest';
import {openStore, type Store} from '../src/store/database.js';
import {displayName} from '../src/store/users.js';

const stores: Store[] = [];
afterEach(() => {
  for (const s of stores.splice(0)) s.close();
});

/** A fresh in-memory store with two users, Amy (100) and Bob (200). */
function store(): Store {
  const s = openStore(':memory:');
  stores.push(s);
  s.users.seen({telegramId: 100, firstName: 'Amy'}, 1);
  s.users.seen({telegramId: 200, firstName: 'Bob'}, 1);
  return s;
}

const newTable = (s: Store, code = '4821', now = 1000) =>
  s.tables.create(
    {code, gameType: 'toy', mode: 'in_person', hostUserId: 100, settingsJson: '{}'},
    now,
  );

describe('tables', () => {
  it('creates a lobby at step 1 and finds it by code while it is open', () => {
    const s = store();
    const t = newTable(s);
    expect(t).toMatchObject({code: '4821', status: 'lobby', step: 1, locked: 0, closed_at: null});
    expect(s.tables.openByCode('4821')?.id).toBe(t.id);
    expect(s.tables.openCodes()).toEqual(['4821']);
  });

  it('keeps open codes unique, and frees a code when its table closes', () => {
    const s = store();
    const t = newTable(s);
    expect(() => newTable(s)).toThrow(/UNIQUE/);
    s.tables.setStatus(t.id, 'closed', 2000);
    expect(s.tables.get(t.id)).toMatchObject({status: 'closed', closed_at: 2000});
    expect(s.tables.openByCode('4821')).toBeUndefined();
    expect(newTable(s).id).not.toBe(t.id);
  });

  it('only ever moves the step forward, stamping the activity', () => {
    const s = store();
    const t = newTable(s);
    expect(s.tables.bumpStep(t.id, 5000)).toBe(2);
    expect(s.tables.bumpStep(t.id, 6000)).toBe(3);
    expect(s.tables.get(t.id)?.updated_at).toBe(6000);
  });

  it('finds idle tables by status and last activity, and counts open and playing ones', () => {
    const s = store();
    const a = newTable(s, '1111', 1000);
    const b = newTable(s, '2222', 1000);
    s.tables.setStatus(b.id, 'playing', 1000);
    s.tables.touch(a.id, 5000);
    expect(s.tables.idle(['lobby', 'finished'], 4000)).toEqual([]);
    expect(s.tables.idle(['playing'], 4000).map((t) => t.id)).toEqual([b.id]);
    expect(s.tables.counts()).toEqual({open: 2, playing: 1});
  });

  it('records the host, mode, settings and lock', () => {
    const s = store();
    const t = newTable(s);
    s.tables.setHost(t.id, 200, 2);
    s.tables.setMode(t.id, 'online', 3);
    s.tables.setSettings(t.id, '{"rounds":5}', 4);
    s.tables.setLocked(t.id, true, 5);
    expect(s.tables.get(t.id)).toMatchObject({
      host_user_id: 200,
      mode: 'online',
      settings_json: '{"rounds":5}',
      locked: 1,
      updated_at: 5,
    });
  });

  it('changes the game with its settings, and nothing else of the table', () => {
    const s = store();
    const t = newTable(s);
    s.tables.setGame(t.id, 'spy', '{"spies":2}', 5);
    expect(s.tables.get(t.id)).toEqual({
      ...t,
      game_type: 'spy',
      settings_json: '{"spies":2}',
      updated_at: 5,
    });
  });
});

describe('seats', () => {
  it('numbers seats 1…N in join order, humans and fake players alike', () => {
    const s = store();
    const t = newTable(s);
    expect(s.seats.addHuman(t.id, 100, 10).seat_no).toBe(1);
    expect(s.seats.addFake(t.id, '🎲 1', 11)).toMatchObject({
      seat_no: 2,
      user_id: null,
      kind: 'fake',
      fake_name: '🎲 1',
      status: 'active',
    });
    expect(s.seats.addHuman(t.id, 200, 12).seat_no).toBe(3);
    expect(s.seats.ofUser(t.id, 200)?.seat_no).toBe(3);
  });

  it('closes the gap when a lobby seat empties', () => {
    const s = store();
    const t = newTable(s);
    s.seats.addHuman(t.id, 100, 1);
    s.seats.addFake(t.id, 'A', 1);
    s.seats.addFake(t.id, 'B', 1);
    s.seats.addHuman(t.id, 200, 1);
    s.seats.remove(t.id, 2);
    expect(s.seats.list(t.id).map((x) => [x.seat_no, x.fake_name ?? x.user_id])).toEqual([
      [1, 100],
      [2, 'B'],
      [3, 200],
    ]);
  });

  it('renumbers every seat in the arranged order, and refuses an order that is not one', () => {
    const s = store();
    const t = newTable(s);
    for (const name of ['A', 'B', 'C', 'D']) s.seats.addFake(t.id, name, 1);
    s.seats.arrange(t.id, [3, 1, 4, 2]);
    expect(s.seats.list(t.id).map((x) => x.fake_name)).toEqual(['C', 'A', 'D', 'B']);
    expect(() => s.seats.arrange(t.id, [1, 2, 3])).toThrow(/not an order/);
    expect(() => s.seats.arrange(t.id, [1, 1, 2, 3])).toThrow(/not an order/);
  });

  it('seats an AI player with its name and profile, and counts AI seats at open tables only (v7)', () => {
    const s = store();
    const t = newTable(s);
    s.seats.addHuman(t.id, 100, 1);
    expect(s.seats.addAi(t.id, '🤖 阿狼', 'werewolf.steady@3', 2)).toMatchObject({
      seat_no: 2,
      user_id: null,
      kind: 'ai',
      fake_name: '🤖 阿狼',
      ai_profile: 'werewolf.steady@3',
      status: 'active',
    });
    expect(s.seats.get(t.id, 1)?.ai_profile).toBeNull();
    s.seats.addAi(t.id, '🤖 小安', 'werewolf.steady@3', 3);
    s.seats.addFake(t.id, '🎲 阿福', 4);
    expect(s.seats.countAi()).toBe(2);
    // Another game's player takes a seat over (🎮): only an AI seat has one, and nothing else of it changes.
    const before = s.seats.list(t.id);
    for (const seat of [1, 3, 4]) s.seats.setAiProfile(t.id, seat, 'spy.steady@1');
    expect(s.seats.list(t.id)).toEqual(
      before.map((x) => (x.seat_no === 3 ? {...x, ai_profile: 'spy.steady@1'} : x)),
    );
    s.tables.setStatus(t.id, 'closed', 5);
    expect(s.seats.countAi()).toBe(0);
  });

  it('marks a seat left during a game, and swaps two occupants', () => {
    const s = store();
    const t = newTable(s);
    s.seats.addHuman(t.id, 100, 1);
    s.seats.addFake(t.id, 'bot', 1);
    s.seats.setStatus(t.id, 1, 'left', 50);
    expect(s.seats.get(t.id, 1)).toMatchObject({status: 'left', left_at: 50});
    s.seats.swapOccupants(t.id, 1, 2);
    expect(s.seats.get(t.id, 1)).toMatchObject({user_id: null, kind: 'fake', fake_name: 'bot'});
    expect(s.seats.get(t.id, 2)).toMatchObject({user_id: 100, kind: 'human', status: 'left'});
  });
});

describe('games and the event log', () => {
  function newGame(s: Store) {
    const t = newTable(s);
    return s.games.create(
      {
        tableId: t.id,
        gameType: 'toy',
        rulesVersion: 1,
        seed: 'abc',
        settingsJson: '{}',
        mode: 'in_person',
        playerCount: 2,
        startStep: 2,
      },
      1000,
    );
  }

  it('appends events in order and reads the tail after a snapshot', () => {
    const s = store();
    const g = newGame(s);
    expect(g).toMatchObject({status: 'playing', snapshot_seq: 0, start_step: 2});
    s.games.append(g.id, [
      {
        seq: 1,
        ts: 1,
        actor: 'system',
        type: 'Dealt',
        payloadJson: '{"type":"Dealt"}',
        secret: true,
      },
      {
        seq: 2,
        ts: 2,
        actor: 'seat:1',
        type: 'Voted',
        payloadJson: '{"type":"Voted"}',
        secret: true,
      },
    ]);
    s.games.snapshot(g.id, 1, '{"n":1}');
    expect(s.games.events(g.id, 1).map((e) => e.seq)).toEqual([2]);
    expect(s.games.events(g.id)[0]).toMatchObject({actor: 'system', secret: 1});
    expect(s.games.get(g.id)).toMatchObject({snapshot_json: '{"n":1}', snapshot_seq: 1});
    // The log is append-only: a seq can't be written twice.
    expect(() =>
      s.games.append(g.id, [
        {seq: 2, ts: 3, actor: 'host', type: 'X', payloadJson: '{}', secret: false},
      ]),
    ).toThrow(/UNIQUE|PRIMARY/);
  });

  it('rewrites a stored payload only through the documented erasure', () => {
    const s = store();
    const g = newGame(s);
    s.games.append(g.id, [
      {seq: 1, ts: 1, actor: 'seat:1', type: 'Card', payloadJson: '{"card":"fail"}', secret: true},
    ]);
    s.games.rewrite(g.id, 1, '{"card":null}');
    expect(s.games.events(g.id)[0]?.payload_json).toBe('{"card":null}');
    expect(() => s.games.rewrite(g.id, 9, '{}')).toThrow(/no event 9/);
  });

  it('writes players at the start and completes them at the end', () => {
    const s = store();
    const g = newGame(s);
    s.games.addPlayers(g.id, 'toy', [
      {seat: 1, userId: 100, kind: 'human'},
      {seat: 2, userId: null, kind: 'fake', fakeName: '🎲 阿福'},
    ]);
    s.games.completePlayers(
      g.id,
      [
        {seat: 1, won: true, role: 'oracle', stats: {points: 2}},
        {seat: 2, won: false, role: 'villager', survived: true},
      ],
      9000,
    );
    s.games.finish(g.id, '{"winners":[1]}', 9000);
    expect(s.games.players(g.id)).toEqual([
      expect.objectContaining({
        seat_no: 1,
        user_id: 100,
        won: 1,
        role: 'oracle',
        stats_json: '{"points":2}',
      }),
      expect.objectContaining({
        seat_no: 2,
        kind: 'fake',
        fake_name: '🎲 阿福', // a fake player has no user row: its name is kept here
        won: 0,
        survived: 1,
        ended_at: 9000,
      }),
    ]);
    expect(s.games.get(g.id)).toMatchObject({status: 'finished', ended_at: 9000});
    expect(s.games.playing()).toEqual([]);
  });

  it('ends a game early with a reason, leaving the results empty', () => {
    const s = store();
    const g = newGame(s);
    s.games.addPlayers(g.id, 'toy', [{seat: 1, userId: 100, kind: 'human'}]);
    s.games.abort(g.id, 'host_ended', 5000);
    expect(s.games.get(g.id)).toMatchObject({status: 'aborted', abort_reason: 'host_ended'});
    expect(s.games.players(g.id)[0]).toMatchObject({won: null, ended_at: 5000});
    // An ended game can't be finished afterwards.
    s.games.finish(g.id, '{}', 6000);
    expect(s.games.get(g.id)?.status).toBe('aborted');
  });

  it('finds the rules a host last finished a game under, at any table they host', () => {
    const s = store();
    /** A game of `gameType` at `tableId`, with these settings, and how it ended (undefined: still playing). */
    const play = (
      tableId: number,
      gameType: string,
      settingsJson: string,
      end?: 'finished' | 'aborted',
      mode: 'in_person' | 'online' = 'in_person',
    ) => {
      const {id} = s.games.create(
        {
          tableId,
          gameType,
          rulesVersion: 1,
          seed: 'abc',
          settingsJson,
          mode,
          playerCount: 5,
          startStep: 2,
        },
        1000,
      );
      if (end === 'finished') s.games.finish(id, '{}', 2000);
      if (end === 'aborted') s.games.abort(id, 'host_ended', 2000);
    };
    const amys = newTable(s, '1111');
    const amysNext = newTable(s, '2222');
    const bobs = newTable(s, '3333');
    s.tables.setHost(bobs.id, 200, 1);
    expect(s.games.lastSettings(100, 'spy')).toBeUndefined();

    play(amys.id, 'spy', '{"n":1}', 'finished');
    play(amysNext.id, 'spy', '{"n":2}', 'finished', 'online');
    play(amysNext.id, 'avalon', '{"n":3}', 'finished');
    play(bobs.id, 'spy', '{"n":4}', 'finished');
    // Neither a game ended early nor one still being played says how the host likes to play.
    play(amysNext.id, 'spy', '{"n":5}', 'aborted');
    play(amysNext.id, 'spy', '{"n":6}');

    expect(s.games.lastSettings(100, 'spy')).toEqual({
      table_id: amysNext.id,
      settings_json: '{"n":2}',
      mode: 'online',
    });
    expect(s.games.lastSettings(100, 'avalon')?.settings_json).toBe('{"n":3}');
    expect(s.games.lastSettings(200, 'spy')?.settings_json).toBe('{"n":4}');
    expect(s.games.lastSettings(200, 'avalon')).toBeUndefined();
    // A closed table's games still count: the next evening starts from them.
    s.tables.setStatus(amysNext.id, 'closed', 3000);
    expect(s.games.lastSettings(100, 'spy')?.settings_json).toBe('{"n":2}');
  });

  it('swaps two seats’ players (dev)', () => {
    const s = store();
    const g = newGame(s);
    s.games.addPlayers(g.id, 'toy', [
      {seat: 1, userId: 100, kind: 'human'},
      {seat: 2, userId: null, kind: 'fake', fakeName: '🎲 阿福'},
    ]);
    s.games.swapPlayers(g.id, 1, 2);
    expect(s.games.players(g.id).map((p) => [p.seat_no, p.user_id, p.kind, p.fake_name])).toEqual([
      [1, null, 'fake', '🎲 阿福'],
      [2, 100, 'human', null],
    ]);
  });

  it('keeps an AI seat’s profile with the game, for its results (v7)', () => {
    const s = store();
    const g = newGame(s);
    s.games.addPlayers(g.id, 'toy', [
      {seat: 1, userId: 100, kind: 'human'},
      {seat: 2, userId: null, kind: 'ai', fakeName: '🤖 阿狼', aiProfile: 'toy.steady@1'},
    ]);
    expect(
      s.games.players(g.id).map((p) => [p.seat_no, p.kind, p.fake_name, p.ai_profile]),
    ).toEqual([
      [1, 'human', null, null],
      [2, 'ai', '🤖 阿狼', 'toy.steady@1'],
    ]);
    s.games.swapPlayers(g.id, 1, 2);
    expect(s.games.players(g.id).map((p) => p.ai_profile)).toEqual(['toy.steady@1', null]);
  });
});

describe('ui messages', () => {
  it('tracks one live message per slot, retires it, and remembers pins', () => {
    const s = store();
    const t = newTable(s);
    const base = {chatId: 100, tableId: t.id, gameId: null, seat: 1, step: null, pinned: false};
    s.ui.record({...base, messageId: 7, kind: 'lobby', key: null, pinned: true}, 10);
    s.ui.record({...base, messageId: 8, kind: 'prompt', key: 'vote', step: 3}, 11);
    expect(s.ui.live(100, t.id, 'lobby')?.message_id).toBe(7);
    expect(s.ui.live(100, t.id, 'prompt', 'vote')).toMatchObject({message_id: 8, step: 3});
    expect(s.ui.live(100, t.id, 'prompt', 'team')).toBeUndefined();
    expect(s.ui.pinnedOfTable(t.id).map((m) => m.message_id)).toEqual([7]);

    s.ui.update(100, 8, {step: 4}, 12);
    expect(s.ui.get(100, 8)?.step).toBe(4);
    s.ui.retire(100, 8, 13);
    expect(s.ui.live(100, t.id, 'prompt', 'vote')).toBeUndefined();
    s.ui.setPinned(100, 7, false, 14);
    expect(s.ui.pinnedOfTable(t.id)).toEqual([]);
    expect(s.ui.liveOfTable(t.id).map((m) => m.message_id)).toEqual([7]);
    expect(s.ui.liveOfTable(t.id, 200)).toEqual([]);
  });
});

describe('users at tables', () => {
  it('seats a user at one table, names them, and marks them unreachable until they write again', () => {
    const s = store();
    const t = newTable(s);
    s.users.setActiveTable(100, t.id);
    expect(s.users.get(100)?.active_table_id).toBe(t.id);
    s.users.setNickname(100, '小明', 5);
    expect(displayName(s.users.get(100)!)).toBe('小明');
    s.users.setNickname(100, null, 6);
    expect(displayName(s.users.get(100)!)).toBe('Amy');
    s.users.markUnreachable(100, 7);
    expect(s.users.get(100)?.unreachable_at).toBe(7);
    s.users.seen({telegramId: 100, firstName: 'Amy'}, 8);
    expect(s.users.get(100)?.unreachable_at).toBeNull();
  });

  it('rolls a transaction back whole', () => {
    const s = store();
    const t = newTable(s);
    expect(() =>
      s.transaction(() => {
        s.seats.addHuman(t.id, 100, 1);
        s.users.setActiveTable(100, t.id);
        throw new Error('boom');
      }),
    ).toThrow('boom');
    expect(s.seats.list(t.id)).toEqual([]);
    expect(s.users.get(100)?.active_table_id).toBeNull();
  });
});
