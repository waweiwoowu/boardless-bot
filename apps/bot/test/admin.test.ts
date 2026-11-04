import {existsSync, mkdtempSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {afterEach, describe, expect, it} from 'vitest';
import {BACKUP_HOUR, backupDayStart, backupName, Backups} from '../src/ops/backup.js';
import {openStore} from '../src/store/database.js';
import {tableCopy} from '../src/tables/copy.js';
import {FailoverLlm, type LlmClient} from '@boardless/llm';
import {KICK_DELAY_MS, type WordLlm} from '../src/words/pool.js';
import {flush} from './helpers/llm.js';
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
      '\n🔤 詞庫：內建 234 組（還沒出過 234）、AI 0 組（還沒出過 0）\n🤖 AI 出題：關（只用內建詞庫）\n',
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
      '\n🤖 AI 出題：主機 local-chat 連不上、備援 local-chat 連不上｜30 格等著補充\n',
    );
    // The fallback comes back: the next /admin asks again and says so.
    up.fallback = true;
    await w.say(owner, '/admin');
    await flush();
    expect(w.last(owner)).toContain(
      '\n🤖 AI 出題：主機 local-chat 連不上、備援 local-chat 正常｜30 格等著補充\n',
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
    expect(w.last(owner)).toContain('\n🤖 AI 出題：主機 local-chat 還沒問過，沒有備援｜');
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
