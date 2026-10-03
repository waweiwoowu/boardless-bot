import {createRegistry, type GameDef} from '@boardless/engine';
import {toyGame} from '@boardless/engine/toy';
import {avalonGame} from '@boardless/game-avalon';
import {describe, expect, it} from 'vitest';
import {rebuildStats} from '../src/stats/rebuild.js';
import {recordOf} from '../src/stats/stats.js';
import {PEOPLE, T0, world, type Person, type World} from './helpers/world.js';

/**
 * `/stats` and `/top` (08 §4–§6) against fixture games written straight into the store — who won what, as roles,
 * with the numbers Avalon's `stats()` writes — and the rebuild of those numbers from a real game's log.
 */

const {ming, hua, wang, amy, ken, owner} = PEOPLE;
const games = [avalonGame as GameDef, toyGame as GameDef];

interface Seat {
  who: Person | null;
  role: string;
  team: string;
  won: boolean;
  stats?: Record<string, number>;
}

/** A writer of finished (or aborted) games at one table, each a second after the last. */
function fixtures(w: World) {
  for (const p of [ming, hua, wang, amy, ken, owner]) w.caller(p); // their user rows
  const table = w.store.tables.create(
    {code: '9000', gameType: 'avalon', mode: 'in_person', hostUserId: ming.id, settingsJson: '{}'},
    T0,
  );
  let n = 0;
  return (seats: Seat[], opts: {type?: string; aborted?: boolean} = {}) => {
    n += 1;
    const type = opts.type ?? 'avalon';
    const at = T0 + n * 1000;
    const game = w.store.games.create(
      {
        tableId: table.id,
        gameType: type,
        rulesVersion: 1,
        seed: 's',
        settingsJson: '{}',
        mode: 'in_person',
        playerCount: seats.length,
        startStep: 1,
      },
      at,
    );
    w.store.games.addPlayers(
      game.id,
      type,
      seats.map((s, i) => ({
        seat: i + 1,
        userId: s.who?.id ?? null,
        kind: s.who ? ('human' as const) : ('fake' as const),
        fakeName: s.who ? null : `🤖 ${i + 1}`,
      })),
    );
    if (opts.aborted) {
      w.store.games.abort(game.id, 'host_ended', at);
      return;
    }
    w.store.games.finish(game.id, '{}', at);
    w.store.games.completePlayers(
      game.id,
      seats.map((s, i) => ({seat: i + 1, won: s.won, role: s.role, team: s.team, stats: s.stats})),
      at,
    );
  };
}

const good = (
  who: Person | null,
  role: string,
  won: boolean,
  stats?: Record<string, number>,
): Seat => ({
  who,
  role,
  team: 'good',
  won,
  ...(stats ? {stats} : {}),
});
const evil = (
  who: Person | null,
  role: string,
  won: boolean,
  stats?: Record<string, number>,
): Seat => ({
  who,
  role,
  team: 'evil',
  won,
  ...(stats ? {stats} : {}),
});

/** 小明's three Avalon games: Merlin who survived, the Assassin who hit, a servant who lost — and an aborted one. */
function minglesGames(w: World) {
  const play = fixtures(w);
  play([
    good(ming, 'merlin', true, {
      proposals: 2,
      proposalsApproved: 2,
      proposalsWithSelf: 2,
      votes: 4,
      approvals: 3,
      accurateVotes: 3,
      quests: 3,
      questsFailed: 0,
      merlinHunted: 1,
      merlinSurvived: 1,
    }),
    good(hua, 'percival', true),
    evil(wang, 'assassin', false, {assassinations: 1, assassinHits: 0}),
    good(amy, 'servant', true),
    evil(null, 'morgana', false),
  ]);
  play([
    evil(ming, 'assassin', true, {
      proposals: 1,
      proposalsApproved: 0,
      proposalsWithSelf: 1,
      votes: 5,
      approvals: 2,
      accurateVotes: 1,
      quests: 2,
      questsFailed: 1,
      assassinations: 1,
      assassinHits: 1,
    }),
    good(hua, 'merlin', false, {merlinHunted: 1, merlinSurvived: 0}),
    good(wang, 'percival', false),
    good(amy, 'servant', false),
    evil(ken, 'morgana', true),
  ]);
  play([
    good(ming, 'servant', false, {
      proposals: 1,
      proposalsApproved: 1,
      proposalsWithSelf: 0,
      votes: 3,
      approvals: 1,
      accurateVotes: 2,
      quests: 1,
      questsFailed: 1,
      ladyChecks: 1,
      ladyFoundEvil: 1,
    }),
    good(hua, 'merlin', false),
    evil(wang, 'assassin', true),
    good(amy, 'percival', false),
    evil(ken, 'morgana', true),
  ]);
  play([good(ming, 'merlin', true), good(hua, 'servant', true)], {aborted: true});
  return play;
}

describe('/stats (08 §4–§5)', () => {
  it('says so when there is nothing yet', async () => {
    const w = world({games});
    await w.say(ming, '/stats');
    expect(w.last(ming)).toBe('📊 你還沒有玩完任何一局。用 /new 開一桌吧！');
    await w.say(ming, '/stats 阿瓦隆');
    expect(w.last(ming)).toBe('📊 你還沒有玩完任何一局🏰 阿瓦隆。');
  });

  it('sums a player’s finished games per game: teams, Merlin’s survivals, the Assassin’s hits, tablemates', async () => {
    const w = world({games});
    minglesGames(w);
    await w.say(ming, '/stats');
    expect(w.last(ming)).toBe(
      [
        '📊 小明 的戰績',
        '',
        '🏰 阿瓦隆　3 局　勝 2（67%）',
        '正義方 2 局 50%｜邪惡方 1 局 100%',
        '梅林 存活 1/1｜刺客 命中 1/1',
        '',
        '最常一起玩：阿華（3 局）、小王（3 局）、Amy（3 局）',
        '',
        '/stats 阿瓦隆：詳細戰績｜/top 阿瓦隆：排行榜',
      ].join('\n'),
    );
  });

  it('gives one game’s whole card: streaks, every role, leading, voting, quests and the Lady', async () => {
    const w = world({games});
    minglesGames(w);
    await w.say(ming, '/stats avalon');
    expect(w.last(ming)).toBe(
      [
        '📊 小明 的阿瓦隆戰績',
        '',
        '3 局　勝 2（67%）',
        '連勝：目前 0 局，最多 2 局',
        '',
        '正義方 2 局 50%｜邪惡方 1 局 100%',
        '',
        '角色：',
        '  梅林 1 局　勝 1（100%）　存活 1/1',
        '  忠臣 1 局　勝 0（0%）',
        '  刺客 1 局　勝 1（100%）　命中 1/1',
        '',
        '👑 當隊長 4 次：通過 75%，帶自己 75%',
        '🗳️ 投票 12 次：贊成 50%；當正義方時看對 71%',
        '⚔️ 出任務 6 次：失敗 2 次',
        '🌊 湖中女神：查驗 1 次，查到邪惡方 1 次',
        '',
        '最常一起玩：阿華（3 局）、小王（3 局）、Amy（3 局）',
      ].join('\n'),
    );
    // English, for an English client.
    await w.say(amy, '/stats avalon');
    expect(w.last(amy)).toMatch(
      /^📊 Amy's Avalon record\n\n3 games · 1 won \(33%\)\nWinning streak: 0 now, 1 at best\n/,
    );
  });

  it('counts streaks in the order the games ended', () => {
    const row = (won: boolean, ended: number) => ({
      game_id: ended,
      game_type: 'avalon',
      role: 'servant',
      team: 'good',
      won: won ? 1 : 0,
      stats_json: null,
      ended_at: ended,
    });
    const r = recordOf([
      row(true, 1),
      row(true, 2),
      row(false, 3),
      row(true, 4),
      row(true, 5),
      row(true, 6),
    ]);
    expect(r.streak).toEqual({current: 3, best: 3});
    expect(recordOf([]).streak).toEqual({current: 0, best: 0});
  });
});

describe('/top (08 §4.1, §6)', () => {
  it('ranks, by win rate, the people you have played with who have five games — nobody else', async () => {
    const w = world({games});
    const play = fixtures(w);
    // Five games of 阿華 and 小王 with 小明: 阿華 wins four, 小王 two, 小明 three.
    const results: Array<[boolean, boolean, boolean]> = [
      [true, true, false],
      [true, false, true],
      [true, false, true],
      [true, true, false],
      [false, false, true],
    ];
    for (const [h, wa, m] of results) {
      play([good(hua, 'servant', h), good(wang, 'servant', wa), good(ming, 'servant', m)]);
    }
    // The owner wins six games with strangers (Ken only): not in 小明's circle, never on 小明's board.
    for (let i = 0; i < 6; i++) play([good(owner, 'merlin', true), evil(null, 'assassin', false)]);
    // Amy played once with 小明: in the circle, but not ranked yet.
    play([good(amy, 'servant', true), good(ming, 'merlin', true)]);
    await w.say(ming, '/top');
    expect(w.last(ming)).toBe(
      [
        '🏆 🏰 阿瓦隆排行榜',
        '（和你一起玩過的人，至少 5 局，依勝率排名）',
        '',
        '🥇 阿華　5 局　勝率 80%',
        '🥈 小明（你）　6 局　勝率 67%',
        '🥉 小王　5 局　勝率 40%',
      ].join('\n'),
    );
    await w.say(amy, '/top avalon');
    expect(w.last(amy)).toContain("\nYou have 1; 4 more and you're on the board.");
    expect(w.last(amy)).not.toContain('Owner');
  });

  it('names an unknown game, and says when nobody is ranked yet', async () => {
    const w = world({games});
    await w.say(ming, '/top 象棋');
    expect(w.last(ming)).toBe('我不認識「象棋」這個遊戲。');
    await w.say(ming, '/top');
    expect(w.last(ming)).toContain('還沒有人玩滿 5 局。\n\n你玩了 0 局，再 5 局就能上榜。');
  });
});

describe('the stats rebuild (08 §1 principle 3)', () => {
  it('rewrites every finished game’s numbers from its log, and skips what this build can’t replay', async () => {
    const w = world({codes: ['4821'], games});
    await w.say(owner, '/new 阿瓦隆');
    await w.say(owner, '/dev fake 4');
    await w.say(owner, '/dev as 2'); // a fake leads and plays everything but the owner's prompts
    await w.say(owner, '/go');
    const gameId = w.runner.gameOf(w.tableOf(owner)!.id)!;
    // The owner approves and succeeds until the game is over (fakes do the rest).
    for (let i = 0; i < 200 && w.store.games.get(gameId)!.status === 'playing'; i++) {
      const prompt = [...w.transport.messages(owner.id)]
        .reverse()
        .find((m) => w.buttonsOf(m).some((b) => 'data' in b && !/^(h|pk):/.test(b.data)));
      if (!prompt) break;
      const button = w.buttonsOf(prompt).find((b) => 'data' in b && !/^(h|pk):/.test(b.data));
      if (/選 \d+ 人/.test(prompt.message.text)) {
        const need = Number(/選 (\d+) 人/.exec(prompt.message.text)![1]);
        await w.say(owner, Array.from({length: need}, (_, k) => k + 1).join(' '));
        await w.tap(owner, '確認隊伍');
      } else if (button && 'data' in button) {
        w.app.press(w.caller(owner), button.data, prompt.id);
        await w.settle();
        if (
          /確定(刺殺|查驗)/.test(
            w
              .buttonsOf(w.transport.last(owner.id)!)
              .map((b) => b.label)
              .join(),
          )
        ) {
          await w.tap(owner, /確定(刺殺|查驗)/);
        }
      }
    }
    expect(w.store.games.get(gameId)!.status).toBe('finished');
    const before = w.store.games.players(gameId);
    // A stat definition "changed": the numbers are wrong now.
    w.store.games.completePlayers(
      gameId,
      before.map((p) => ({seat: p.seat_no, won: false, role: 'x', stats: {wrong: 1}})),
      0,
    );
    const lines: string[] = [];
    const result = rebuildStats(w.store, createRegistry(games, {prod: false}), (l) =>
      lines.push(l),
    );
    expect(result).toEqual({rebuilt: 1, skipped: 0});
    expect(w.store.games.players(gameId)).toEqual(before);
    // A game of rules this build doesn't have is skipped, and said so.
    const none = rebuildStats(w.store, createRegistry([toyGame as GameDef], {prod: false}), (l) =>
      lines.push(l),
    );
    expect(none).toEqual({rebuilt: 0, skipped: 1});
    expect(lines).toContain(`g${gameId}: skipped — no avalon rules v1 in this build`);
  });
});
