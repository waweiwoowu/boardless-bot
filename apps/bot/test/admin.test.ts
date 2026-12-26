import {existsSync, mkdtempSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import type {GameDef} from '@boardless/engine';
import {toyGame} from '@boardless/engine/toy';
import {spyGame} from '@boardless/game-spy';
import {afterEach, describe, expect, it} from 'vitest';
import {BACKUP_HOUR, backupDayStart, backupName, Backups} from '../src/ops/backup.js';
import {openStore} from '../src/store/database.js';
import {tableCopy} from '../src/tables/copy.js';
import {FailoverLlm, type LlmClient} from '@boardless/llm';
import {KICK_DELAY_MS, type WordLlm} from '../src/words/pool.js';
import {flush} from './helpers/llm.js';
import {AiStub, steady} from './helpers/ai-stub.js';
import {PEOPLE, T0, world} from './helpers/world.js';

/**
 * The owner's `/admin` (03 §10) — the overview, ending a table, maintenance mode — and the nightly backups
 * (03 §13, 08 §6) with their rotation.
 */

const {ming, hua, owner} = PEOPLE;
const HOUR = 3_600_000;
const DAY = 24 * HOUR;

const dirs: string[] = [];
const tempDir = () => {
  const dir = mkdtempSync(join(tmpdir(), 'boardless-backups-'));
  dirs.push(dir);
  return dir;
};
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, {recursive: true, force: true});
});

describe('nightly backups', () => {
  it('names a backup by its UTC time, and starts a backup day at 04:00 in TZ', () => {
    // T0 is 2026-10-02 12:00 in Taipei (04:00 UTC).
    expect(backupName(T0)).toBe('boardless-20261002T040000Z.db');
    expect(BACKUP_HOUR).toBe(4);
    expect(backupDayStart(T0, 'Asia/Taipei')).toBe(Date.UTC(2026, 9, 1, 20, 0)); // 10/02 04:00 Taipei
    // 03:59 on 10/03 in Taipei is still 10/02's backup day; 04:00 starts the next.
    expect(backupDayStart(Date.UTC(2026, 9, 2, 19, 59), 'Asia/Taipei')).toBe(
      Date.UTC(2026, 9, 1, 20),
    );
    expect(backupDayStart(Date.UTC(2026, 9, 2, 20, 0), 'Asia/Taipei')).toBe(
      Date.UTC(2026, 9, 2, 20),
    );
    expect(backupDayStart(Date.UTC(2026, 9, 2, 3, 0), 'UTC')).toBe(Date.UTC(2026, 9, 1, 4));
  });

  it('takes one a backup day, a consistent copy that opens, and keeps BACKUP_KEEP_DAYS of them', async () => {
    const dir = tempDir();
    const store = openStore(':memory:');
    store.users.seen({telegramId: 7, firstName: 'Amy'}, T0);
    const logs: string[] = [];
    const backups = new Backups({
      store,
      dir,
      keepDays: 2,
      tz: 'Asia/Taipei',
      log: (l) => logs.push(l),
    });
    expect(backups.due(T0)).toBe(true);
    const {file} = await backups.run(T0);
    expect(file.name).toBe('boardless-20261002T040000Z.db');
    const copy = openStore(file.path);
    expect(copy.users.get(7)?.first_name).toBe('Amy');
    copy.close();
    // Not again the same backup day; due again from 04:00 the next.
    expect(backups.due(T0 + 15 * HOUR)).toBe(false); // 10/03 03:00
    expect(backups.due(T0 + 16 * HOUR)).toBe(true); // 10/03 04:00
    // Three more days: those older than two days go, the newest always stays.
    for (const d of [1, 2, 3]) await backups.run(T0 + d * DAY);
    expect(backups.list().map((b) => b.name)).toEqual([
      'boardless-20261005T040000Z.db',
      'boardless-20261004T040000Z.db',
      'boardless-20261003T040000Z.db',
    ]);
    expect(logs.at(-1)).toBe(
      '[backup] boardless-20261005T040000Z.db; removed 1 older than 2 day(s)',
    );
    // Other files in the folder are left alone.
    writeFileSync(join(dir, 'notes.txt'), 'mine');
    await backups.run(T0 + 10 * DAY);
    expect(existsSync(join(dir, 'notes.txt'))).toBe(true);
    expect(backups.list()).toHaveLength(1);
    store.close();
  });

  it('ticks: takes a due backup once, never two at a time', async () => {
    const dir = tempDir();
    const store = openStore(':memory:');
    const backups = new Backups({store, dir, keepDays: 14, tz: 'Asia/Taipei', log: () => {}});
    backups.tick(T0);
    backups.tick(T0); // still running: not due
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(backups.list()).toHaveLength(1);
    expect(backups.due(T0 + HOUR)).toBe(false);
    store.close();
  });
});

describe('/admin (03 §10)', () => {
  it('answers like an unknown command for anyone but the owner', async () => {
    const w = world();
    await w.say(ming, '/admin');
    expect(w.last(ming)).toBe('我不認識這個指令。輸入 /help 看看能做什麼。');
    expect(await w.pressData(ming, 'ad:0:0:pause')).toEqual({text: '這個按鈕已過期'});
    expect(w.tables.isPaused()).toBe(false);
  });

  it('shows the owner the build, the open tables, the outbox, maintenance and the backups', async () => {
    const w = world({codes: ['4821'], backupDir: tempDir()});
    await w.say(ming, '/new toy');
    await w.say(hua, '/join 4821');
    w.scheduler.advance(5 * 60_000);
    await w.say(owner, '/admin');
    const text = w.last(owner);
    expect(text).toMatch(
      /^🛠️ 管理｜boardless 0\.1\.0\+test \(dev\)\n已運行 5 分\n\n牌桌 1 張（遊戲中 0）：\n/,
    );
    expect(text).toContain('\n 4821 🧪 多數決（測試）｜大廳｜2 人｜房主 小明｜閒置 5 分\n');
    expect(text).toContain('\n維護模式：關\n備份：還沒有\n');
    expect(w.buttonsOf(w.transport.last(owner.id)!).map((b) => b.label)).toEqual([
      '⏸️ 維護模式',
      '💾 立刻備份',
      '🔄 重新整理',
    ]);
  });

  it('says how many word pairs there are, and that the LLM is off without one (6b)', async () => {
    const w = world();
    await w.say(owner, '/admin');
    expect(w.last(owner)).toContain(
      '\n🔤 詞庫：內建 234 組（還沒出過 234）、AI 0 組（還沒出過 0）\n🧠 AI 出題：關（只用內建詞庫）\n',
    );
  });

  it('says what each local LLM does — asked when /admin opens, never 正常 for one nobody asked (6b)', async () => {
    // The real FailoverLlm over two fake servers, both down (the owner's check of 2026-10-17: it said 正常).
    const up = {primary: false, fallback: false};
    const server = (label: 'primary' | 'fallback'): LlmClient => ({
      chat: {
        completions: {
          create: async () => {
            if (!up[label]) throw new Error(`connect ECONNREFUSED (${label})`);
            return {model: 'local-chat', choices: [{message: {content: '{"pairs": []}'}}]};
          },
        },
      },
      models: {
        list: async () => {
          if (!up[label]) throw new Error('Connection error.');
          return {data: [{id: 'local-chat'}]};
        },
      },
    });
    const llm = new FailoverLlm({
      label: 'words',
      primary: {client: server('primary'), model: 'local-chat'},
      fallback: {client: server('fallback'), model: 'local-chat'},
      cooldownMs: 60_000,
      now: () => T0,
    });
    const w = world({wordLlm: llm, config: {wordgenPoolTarget: 10}});
    await w.say(owner, '/admin');
    await flush();
    expect(w.last(owner)).toContain(
      '\n🧠 AI 出題：主機 local-chat 連不上、備援 local-chat 連不上｜30 格等著補充\n',
    );
    // The fallback comes back: the next /admin asks again and says so.
    up.fallback = true;
    await w.say(owner, '/admin');
    await flush();
    expect(w.last(owner)).toContain(
      '\n🧠 AI 出題：主機 local-chat 連不上、備援 local-chat 正常｜30 格等著補充\n',
    );
    // A refill: the primary fails, the fallback answers (with nothing usable): the pool goes on through it.
    w.pool!.kick();
    w.scheduler.advance(KICK_DELAY_MS);
    await flush();
    await w.say(owner, '/admin');
    await flush();
    expect(w.last(owner)).toContain(
      '主機 local-chat 連不上、備援 local-chat 正常（改用備援中）',
    );
    w.pool!.stop();
  });

  it('without the probe (a mock LLM), says what it knows: not asked yet', async () => {
    const llm: WordLlm = {
      models: {primary: 'local-chat'},
      primaryDown: () => false,
      complete: async () => ({choices: [{message: {content: ''}}]}),
    };
    const w = world({wordLlm: llm, config: {wordgenPoolTarget: 0}});
    await w.say(owner, '/admin');
    await flush();
    expect(w.last(owner)).toContain('\n🧠 AI 出題：主機 local-chat 還沒問過，沒有備援｜');
    w.pool!.stop();
  });

  it('pauses new tables and games (maintenance), while a game in progress goes on', async () => {
    const w = world({codes: ['4821', '5555']});
    await w.say(ming, '/new toy');
    await w.say(hua, '/join 4821');
    await w.say(PEOPLE.wang, '/join 4821'); // the toy's oracle needs three
    await w.say(owner, '/admin pause');
    expect(w.last(owner)).toBe('🛠️ 維護模式：開（不能開新桌、開新局；進行中的照常）');
    expect(w.store.audit.recent(1)[0]).toMatchObject({
      action: 'maintenance_on',
      telegram_id: owner.id,
    });
    await w.say(owner, '/new toy');
    expect(w.last(owner)).toBe(tableCopy('zh').maintenance());
    await w.say(ming, '/go');
    expect(w.last(ming)).toBe(tableCopy('zh').maintenance());
    // The overview's button ends it, and the overview is redrawn in place.
    await w.say(owner, '/admin');
    const overview = w.transport.last(owner.id)!;
    expect(await w.tap(owner, '結束維護')).toEqual({});
    expect(w.tables.isPaused()).toBe(false);
    expect(w.transport.get(owner.id, overview.id)!.message.text).toContain('\n維護模式：關\n');
    await w.say(ming, '/go');
    expect(w.tableOf(ming)?.status).toBe('playing');
  });

  it('ends a table by its code, with a notice, audited', async () => {
    const w = world({codes: ['4821']});
    await w.say(ming, '/new toy');
    await w.say(hua, '/join 4821');
    await w.say(ming, '/go');
    await w.say(owner, '/admin end 4821');
    expect(w.last(owner)).toBe('🛠️ 已結束牌桌 4821。');
    expect(w.last(hua)).toBe('🛠️ 管理員結束了牌桌 4821。');
    expect(w.tableOf(hua)).toBeUndefined();
    expect(w.store.audit.recent(2).map((a) => a.action)).toEqual(['table_closed', 'admin_close']);
    await w.say(owner, '/admin end 4821');
    expect(w.last(owner)).toBe('找不到進行中的牌桌 4821。');
  });

  it('takes a backup on request, and says where none are taken', async () => {
    const plain = world();
    await plain.say(owner, '/admin backup');
    expect(plain.last(owner)).toBe('這裡不做備份。');
    const dir = tempDir();
    const w = world({backupDir: dir});
    await w.say(owner, '/admin backup');
    await new Promise((resolve) => setTimeout(resolve, 50));
    await w.settle();
    expect(w.last(owner)).toBe('💾 備份好了：boardless-20261002T040000Z.db（共 1 份）');
    expect(existsSync(join(dir, 'boardless-20261002T040000Z.db'))).toBe(true);
    await w.say(owner, '/admin');
    expect(w.last(owner)).toContain('\n備份：最近 10/02 12:00，共 1 份（保留 14 天）\n');
  });
});

describe('AI players in /admin (N6b: the switch, Q70; each profile’s results, Q71)', () => {
  const games = [spyGame as GameDef, toyGame as GameDef];
  const NONE = '🤖 AI 玩家：沒有 AI 服務（AI_SERVICE_URL 沒設）';

  /** 小明 hosting an online table of this game at 4821 (with 阿華), and AI players seated with 🤖 +1. */
  async function aiLobby(stub: AiStub, command = '/new toy', count = 1, guest = true) {
    const w = world({codes: ['4821'], games, ai: stub});
    await w.settle();
    await w.say(ming, command);
    await w.tap(ming, '設定');
    await w.tap(ming, '線上');
    await w.tap(ming, '返回');
    if (guest) await w.say(hua, '/join 4821');
    for (let i = 0; i < count; i++) {
      const {text} = await w.tap(ming, '🤖 +1');
      if (text === undefined) await w.tap(ming, '穩定'); // the toy's two profiles: it asks which
    }
    return w;
  }

  it('says there is no AI service without one, and has no switch', async () => {
    const w = world();
    await w.say(owner, '/admin');
    expect(w.last(owner)).toContain(`\n${NONE}\n`);
    expect(w.last(owner)).toContain('/admin ai on|off：打開／關掉 AI 玩家');
    expect(w.buttonsOf(w.transport.last(owner.id)!).map((b) => b.label)).not.toContain(
      '🤖 關掉 AI 玩家',
    );
    await w.say(owner, '/admin ai off');
    expect(w.last(owner)).toBe(NONE);
    expect(w.store.audit.recent(1)[0]?.action).not.toBe('ai_off');
  });

  it('switches AI players off and on, audited: no +1 while off, and the seat the game waits on falls back', async () => {
    const stub = new AiStub();
    const w = await aiLobby(stub);
    await w.say(owner, '/admin');
    expect(w.last(owner)).toContain(
      '\n🤖 AI 玩家：開｜在座 1/12｜方案 5 種｜服務正常（10/02 12:00 回答過）\n',
    );
    const add = w.find(ming, '🤖 +1').data;
    await w.tap(owner, '關掉 AI 玩家');
    expect(w.store.audit.recent(1)[0]).toMatchObject({action: 'ai_off', telegram_id: owner.id});
    expect(w.logs).toContain('[admin] AI players off');
    expect(w.last(owner)).toContain('🤖 AI 玩家：關（AI 座位照預設打法出手）｜在座 1/12');
    expect(w.buttonsOf(w.transport.last(owner.id)!).map((b) => b.label)).toContain(
      '🤖 打開 AI 玩家',
    );
    // No one more while off; the host's card drops its 🤖 at its next draw.
    expect(await w.pressData(ming, add)).toEqual({text: tableCopy('zh').aiOff(), alert: true});
    await w.tap(ming, '返回');
    expect(w.buttonsOf(w.transport.pinned(ming.id)[0]!).map((b) => b.label)).not.toContain('🤖 +1');
    // A game started while off: the AI seat's vote is its fallback's, and the service is never asked.
    await w.say(ming, '/go');
    await w.advance(10_000);
    expect(stub.requests).toEqual([]);
    expect(w.logs.filter((l) => l.includes('AI players are off'))).toHaveLength(1);
    expect(w.runner.boards(w.tableOf(hua)!.id, 'zh')[0]!.text).toContain('投票中 1/3');
    // On again: asked at its next turn (the round's timer gives the people's defaults).
    await w.say(owner, '/admin ai on');
    expect(w.last(owner)).toMatch(/^🤖 AI 玩家：開｜/);
    expect(w.store.audit.recent(1)[0]).toMatchObject({action: 'ai_on'});
    await w.advance(70_000);
    expect(stub.requests.length).toBeGreaterThan(0);
    // The same word twice changes nothing, and a word it doesn't know is the usage.
    await w.say(owner, '/admin ai on');
    expect(w.store.audit.recent(1)[0]).toMatchObject({action: 'ai_on'});
    expect(w.logs.filter((l) => l === '[admin] AI players on')).toHaveLength(1);
    await w.say(owner, '/admin ai maybe');
    expect(w.last(owner)).toMatch(/^\/admin end 桌號/);
  });

  it('shows each AI profile’s results by role, from finished games', async () => {
    const stub = new AiStub();
    stub.answer = steady;
    // 小明 alone with five AI players: a game that ends (two people who never move can tie every vote).
    const w = await aiLobby(stub, '/new 誰是臥底', 5, false);
    await w.say(ming, '/go');
    const gameId = w.runner.gameOf(w.tableOf(ming)!.id)!;
    // 小明 never moves: the timers give their defaults. The AI seats answer as they're asked.
    for (let i = 0; i < 400 && w.store.games.get(gameId)!.status === 'playing'; i++) {
      await w.advance(10_000);
    }
    expect(w.store.games.get(gameId)!.status).toBe('finished');
    const rows = w.store.stats.aiResults();
    expect(rows.reduce((n, r) => n + r.games, 0)).toBe(5);
    expect(new Set(rows.map((r) => r.ai_profile))).toEqual(new Set(['spy.steady@1']));
    await w.say(owner, '/admin');
    const wins = rows.reduce((n, r) => n + r.wins, 0);
    expect(w.last(owner)).toMatch(
      new RegExp(String.raw`\n   spy\.steady@1：5 局 ${wins} 勝（[^）]+ \d/\d[^）]*）\n`),
    );
  });
});
