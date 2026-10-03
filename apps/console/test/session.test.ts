import {describe, expect, it} from 'vitest';
import {assertDevStack} from '../src/guards.js';
import {ConsoleSession, HELP} from '../src/session.js';
import {CONFIG, runScript, T0} from './helpers.js';

describe('assertDevStack', () => {
  it('refuses to run outside dev', () => {
    expect(() => assertDevStack({appEnv: 'dev'})).not.toThrow();
    for (const appEnv of ['staging', 'prod'] as const) {
      expect(() => assertDevStack({appEnv})).toThrow(/refusing to start: APP_ENV=/);
    }
  });
});

describe('the console', () => {
  it('prints every message a player gets, with its buttons numbered', async () => {
    const out = await runScript('/start');
    expect(out).toContain('[1 小明] 📨 #1\n  │ 👋 歡迎來到「免帶桌遊」！');
  });

  it('switches players by number or name, and refuses one that is not there', async () => {
    const out = await runScript(':as 4\n:as 阿華\n:as 42');
    expect(out).toContain('now 4 Amy');
    expect(out).toContain('now 2 阿華');
    expect(out).toContain('usage: :as <1-10|name>');
  });

  it(':new opens a table and seats the next players; :views and :chat show it', async () => {
    const out = await runScript(':new toy 3\n:tap 開始\n:views\n:chat 4');
    expect(out).toContain('  · [table] 1000 created by 1001: toy');
    expect(out).toContain('  · [table] 1000 1002 joined (2)');
    expect(out).toContain('  · [table] 1000 1003 joined (3)');
    expect(out).toContain('── seat 3\n  │ 🧪 多數決（測試）｜桌號 1000');
    expect(out).toContain('── the last 0 message(s) of 4 Amy');
  });

  it('answers a button press with its toast or popup, and says when there is no such button', async () => {
    const out = await runScript(':tap 1\n/new toy\n:tap 開始\n:tap nothing\n:tap 1.1');
    expect(out).toContain('no such button');
    expect(out).toContain('  💬 popup: 還不能開始：需要 2–10 人，現在 1 人');
  });

  it('marks spoilers, silent and protected messages', async () => {
    const out = await runScript(':new toy 3\n:tap 開始');
    expect(out).toMatch(/📨 #\d+ 🔕 🔒\n {2}│ 🎭 你的身分（點一下顯示）：\n {2}│ ‖(先知|村民)：/);
  });

  it(':auto lets everyone else play', async () => {
    const out = await runScript(':new toy 3\n:auto on\n:tap 開始\n:tap 看好了\n:tap 1');
    expect(out).toContain('auto on: everyone but you plays their turns');
    expect(out).toContain('🗳️ 第 1 輪結果');
  });

  it('knows its meta-commands, and says so for one it does not know', async () => {
    const out: string[] = [];
    const session = new ConsoleSession({
      config: CONFIG,
      print: (l) => out.push(l),
      start: T0,
      seeded: true,
    });
    await session.line(':help');
    await session.line(':nope');
    await session.line(':wait x');
    await session.line(':edits off');
    expect(await session.line(':quit')).toBe('quit');
    session.close();
    expect(out).toEqual([
      HELP,
      'unknown meta-command :nope: try :help',
      'usage: :wait <seconds>',
      'edits one line each',
    ]);
  });
});
