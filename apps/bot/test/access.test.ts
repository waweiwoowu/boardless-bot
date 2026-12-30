import {mkdtempSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import type {UiButton} from '@boardless/engine';
import {afterEach, describe, expect, it} from 'vitest';
import {
  gatePress,
  inviteOnlyReply,
  isBlocked,
  isOwner,
  needsApproval,
  turnAway,
  userLabel,
  WAITING_PER_PAGE,
  whitelistCommand,
  type WhitelistDeps,
} from '../src/app/access.js';
import type {Reply} from '../src/app/reply.js';
import {openStore, type Store} from '../src/store/database.js';
import {messages} from '../src/copy/i18n.js';
import {decodeCallback} from '../src/transport/callback.js';
import {height, labelFits, SCREEN} from './helpers/phone.js';

const zh = messages('zh');
const en = messages('en');
const stores: Store[] = [];
const dirs: string[] = [];
afterEach(() => {
  for (const s of stores.splice(0)) s.close();
  for (const dir of dirs.splice(0)) rmSync(dir, {recursive: true, force: true});
});

const open = (path: string): Store => {
  const store = openStore(path);
  stores.push(store);
  return store;
};

function deps(whitelistEnabled = true, config: Partial<WhitelistDeps['config']> = {}) {
  return {
    config: {
      whitelistEnabled,
      defaultLang: 'zh' as const,
      tz: 'Asia/Taipei',
      ownerTelegramId: 999 as number | undefined,
      blockedTelegramIds: [] as number[],
      ...config,
    },
    store: open(':memory:'),
  };
}

/** Somebody writes to the bot and is turned away. */
const knock = (
  d: WhitelistDeps,
  person: {id: number; name?: string; username?: string; lang?: string},
  now: number,
) => {
  const {user} = d.store.users.seen(
    {
      telegramId: person.id,
      firstName: person.name ?? `P${person.id}`,
      username: person.username,
      languageCode: person.lang ?? 'zh-hant',
    },
    now,
  );
  return turnAway(d, user, person.lang === 'en' ? 'en' : 'zh', now);
};

/** A message's buttons, their data by label. */
const dataOf = (reply: Reply | undefined): Record<string, string> =>
  Object.fromEntries(
    (reply?.buttons ?? [])
      .flat()
      .filter((b): b is UiButton & {data: string} => 'data' in b)
      .map((b) => [b.label, b.data]),
  );

/** The owner presses a button with this data. */
const press = (d: WhitelistDeps, data: string | undefined, now: number) => {
  const cb = decodeCallback(data ?? '');
  if (!cb) throw new Error(`no such button: ${data}`);
  return gatePress(d, 999, cb, 'zh', now);
};

describe('roles and gates (03 §10)', () => {
  it('knows the owner only when one is configured', () => {
    expect(isOwner({ownerTelegramId: 999}, 999)).toBe(true);
    expect(isOwner({ownerTelegramId: 999}, 100)).toBe(false);
    expect(isOwner({ownerTelegramId: undefined}, 999)).toBe(false);
  });

  it('blocks exactly the listed ids', () => {
    expect(isBlocked({blockedTelegramIds: [5, 6]}, 6)).toBe(true);
    expect(isBlocked({blockedTelegramIds: []}, 6)).toBe(false);
  });

  it('gates everyone but the owner and the approved, and only while the gate is on', () => {
    const on = {whitelistEnabled: true, ownerTelegramId: 999};
    expect(needsApproval(on, {telegram_id: 100, whitelisted_at: null})).toBe(true);
    expect(needsApproval(on, {telegram_id: 100, whitelisted_at: 1})).toBe(false);
    expect(needsApproval(on, {telegram_id: 999, whitelisted_at: null})).toBe(false);
    expect(
      needsApproval({...on, whitelistEnabled: false}, {telegram_id: 100, whitelisted_at: null}),
    ).toBe(false);
  });

  it("answers the gate with the user's id and a button that copies it", () => {
    expect(inviteOnlyReply(100, 'zh')).toEqual({
      text: zh.inviteOnly(100),
      buttons: [[{label: zh.copyMyIdButton(), copyText: '100'}]],
    });
  });

  it('names a user to the owner by id, with their @username or first name', () => {
    expect(userLabel(100, {username: 'amy', first_name: 'Amy'})).toBe('100（@amy）');
    expect(userLabel(100, {username: null, first_name: 'Amy'})).toBe('100（Amy）');
    expect(userLabel(100, undefined)).toBe('100');
  });
});

describe('somebody who is turned away', () => {
  it('is asked about once: name, @username and id, two buttons, no sound', () => {
    const d = deps();
    const away = knock(d, {id: 100, name: 'Amy', username: 'amy'}, 1000);
    expect(away.reply).toEqual({text: zh.inviteOnlyAsked()});
    expect(away.popup).toBe(zh.inviteOnlyAsked());
    expect(away.ask).toEqual({
      telegramId: 999,
      reply: {
        text: `${zh.gateAsk()}\nAmy\n@amy\nID 100`,
        buttons: [
          [
            {label: zh.letInButton(), data: 'wl:0:0:in_100', style: 'success'},
            {label: zh.dismissButton(), data: 'wl:0:0:no_100'},
          ],
        ],
        silent: true,
      },
    });
    const again = knock(d, {id: 100, name: 'Amy', username: 'amy'}, 2000);
    expect(again.ask).toBeUndefined();
    expect(again.reply).toEqual({text: zh.inviteOnlyAsked()});
  });

  it('is asked about once ever: a restart asks nobody again', () => {
    const dir = mkdtempSync(join(tmpdir(), 'boardless-access-'));
    dirs.push(dir);
    const file = join(dir, 'test.db');
    const before = {...deps(), store: open(file)};
    expect(knock(before, {id: 100}, 1).ask).toBeDefined();
    before.store.close();
    const after = {...deps(), store: open(file)};
    expect(knock(after, {id: 100}, 2).ask).toBeUndefined();
    expect(knock(after, {id: 200}, 3).ask).toBeDefined();
  });

  it("asks in the owner's language, and answers in theirs", () => {
    const d = deps();
    d.store.users.seen({telegramId: 999, firstName: 'Owner', languageCode: 'en'}, 1);
    const away = knock(d, {id: 100}, 2);
    expect(away.reply.text).toBe(zh.inviteOnlyAsked());
    expect(away.ask?.reply.text).toBe(`${en.gateAsk()}\nP100\n${en.noUsername()}\nID 100`);
  });

  it('cannot pass a name off as a @username or an id', () => {
    const away = knock(deps(), {id: 100, name: 'Amy\n@amy\nID 7'}, 1);
    expect(away.ask?.reply.text.split('\n')).toEqual([
      zh.gateAsk(),
      'Amy @amy ID 7',
      zh.noUsername(),
      'ID 100',
    ]);
  });

  it('gets their id while there is no owner to ask, and is asked about once there is one', () => {
    const d = deps(true, {ownerTelegramId: undefined});
    expect(knock(d, {id: 100}, 1)).toEqual({
      reply: inviteOnlyReply(100, 'zh'),
      popup: zh.inviteOnlyPopup(),
    });
    d.config.ownerTelegramId = 999;
    expect(knock(d, {id: 100}, 2).ask).toBeDefined();
  });

  it('is not asked about again once dismissed, and hears nothing of that', () => {
    const d = deps();
    const {ask} = knock(d, {id: 100}, 1);
    press(d, dataOf(ask?.reply)[zh.dismissButton()], 2);
    const again = knock(d, {id: 100}, 3);
    expect(again.ask).toBeUndefined();
    expect(again.reply).toEqual({text: zh.inviteOnlyAsked()});
    expect(whitelistCommand(d, 999, ['100'], 'zh', 4).notify).toBeDefined();
    expect(d.store.users.get(100)?.whitelisted_at).toBe(4);
  });

  it('is not asked about once taken out, and gets their id: nobody was asked', () => {
    const d = deps();
    whitelistCommand(d, 999, ['100'], 'zh', 1);
    whitelistCommand(d, 999, ['remove', '100'], 'zh', 2);
    expect(knock(d, {id: 100}, 3)).toEqual({
      reply: inviteOnlyReply(100, 'zh'),
      popup: zh.inviteOnlyPopup(),
    });
    expect(whitelistCommand(d, 999, [], 'zh', 4).waiting).toBeUndefined();
    expect(whitelistCommand(d, 999, ['100'], 'zh', 5).notify).toBeDefined();
  });
});

describe("the owner's buttons", () => {
  it('lets somebody in: the message says so without buttons, and they are told once', () => {
    const d = deps();
    const {ask} = knock(d, {id: 100, name: 'Amy', username: 'amy', lang: 'en'}, 1);
    const data = dataOf(ask?.reply)[zh.letInButton()];
    const message = {text: `${zh.gateLetIn()}\nAmy\n@amy\nID 100`};
    expect(press(d, data, 2)).toEqual({
      answer: {},
      message,
      notify: {telegramId: 100, reply: {text: en.approvedNotice()}},
    });
    expect(d.store.users.get(100)?.whitelisted_at).toBe(2);
    // The same tap again: the same message, and nobody is told twice.
    expect(press(d, data, 3)).toEqual({answer: {}, message, notify: undefined});
    expect(d.store.users.get(100)?.whitelisted_at).toBe(2);
    expect(d.store.audit.recent().map((a) => a.action)).toEqual(['whitelist_add', 'whitelist_ask']);
  });

  it('dismisses somebody, once, and tells them nothing', () => {
    const d = deps();
    const {ask} = knock(d, {id: 100}, 1);
    const data = dataOf(ask?.reply)[zh.dismissButton()];
    const message = {text: `${zh.gateDismissed()}\nP100\n${zh.noUsername()}\nID 100`};
    expect(press(d, data, 2)).toEqual({answer: {}, message, notify: undefined});
    expect(press(d, data, 3)).toEqual({answer: {}, message, notify: undefined});
    expect(d.store.audit.recent()).toMatchObject([
      {action: 'whitelist_dismiss', telegram_id: 999, detail: '100', ts: 2},
      {action: 'whitelist_ask', telegram_id: 100, detail: '100', ts: 1},
    ]);
  });

  it('after the typed command: ✅ tells nobody, ✖️ takes nobody out and says why', () => {
    const d = deps();
    const buttons = dataOf(knock(d, {id: 100}, 1).ask?.reply);
    whitelistCommand(d, 999, ['100'], 'zh', 2);
    const text = `${zh.gateLetIn()}\nP100\n${zh.noUsername()}\nID 100`;
    expect(press(d, buttons[zh.letInButton()], 3)).toEqual({
      answer: {},
      message: {text},
      notify: undefined,
    });
    expect(press(d, buttons[zh.dismissButton()], 4)).toEqual({
      answer: {text: zh.whitelistAlready('100（P100）'), alert: true},
      message: {text},
      notify: undefined,
    });
    expect(d.store.users.get(100)?.whitelisted_at).toBe(2);
    expect(d.store.audit.recent()[0]?.action).toBe('whitelist_add');
  });

  it('knows no other data', () => {
    const d = deps();
    for (const arg of ['', 'in_', 'in_x', 'out_100', 'in_100_1']) {
      expect(gatePress(d, 999, {ns: 'wl', code: '0', step: 0, arg}, 'zh', 1)).toBeUndefined();
    }
    expect(d.store.audit.recent()).toEqual([]);
  });
});

describe('who is waiting, in /whitelist', () => {
  const T = Date.UTC(2026, 9, 2, 4, 0);
  const waiting = (d: WhitelistDeps) => whitelistCommand(d, 999, [], 'zh', T).waiting;

  it('lists whoever wrote and is not let in, the latest first, also from before the bot asked', () => {
    const d = deps(true, {blockedTelegramIds: [400]});
    // No row in `audit`: they wrote to a bot that didn't ask yet.
    for (const [i, id] of [100, 200, 300, 400, 999].entries()) {
      d.store.users.seen({telegramId: id, firstName: `P${id}`, username: `u${id}`}, T + i);
    }
    d.store.users.approve(200, T);
    // Approved before they ever wrote: they aren't at the door.
    d.store.users.approve(500, T);
    expect(waiting(d)).toEqual({
      text: zh.waitingList(
        ['1. P300 @u300\nID 300 · 2026-10-02', '2. P100 @u100\nID 100 · 2026-10-02'],
        2,
        1,
        1,
      ),
      buttons: [
        [
          {label: zh.letInButton(1), data: 'wl:0:1:in_300', style: 'success'},
          {label: zh.dismissButton(1), data: 'wl:0:1:no_300'},
        ],
        [
          {label: zh.letInButton(2), data: 'wl:0:1:in_100', style: 'success'},
          {label: zh.dismissButton(2), data: 'wl:0:1:no_100'},
        ],
      ],
    });
    // Writing again moves them up.
    d.store.users.seen({telegramId: 100, firstName: 'P100', username: 'u100'}, T + 9);
    expect(Object.values(dataOf(waiting(d)))[0]).toBe('wl:0:1:in_100');
  });

  it('is drawn again after a tap, with what it did on top, until nobody is left', () => {
    const d = deps();
    knock(d, {id: 100}, T);
    knock(d, {id: 200}, T + 1);
    const first = press(d, dataOf(waiting(d))[zh.letInButton(1)], T + 2);
    expect(first?.notify?.telegramId).toBe(200);
    expect(first?.message).toEqual({
      ...waiting(d),
      text: `${zh.whitelistAdded('200（P200）')}\n\n${waiting(d)?.text}`,
    });
    const last = press(d, dataOf(first?.message)[zh.dismissButton(1)], T + 3);
    expect(last).toEqual({
      answer: {},
      message: {text: `${zh.whitelistDismissed('100（P100）')}\n\n${zh.nobodyWaiting()}`},
      notify: undefined,
    });
    expect(waiting(d)).toBeUndefined();
  });

  it.each(['zh', 'en'] as const)('turns its pages, none taller than a screen (%s)', (lang) => {
    const d = deps();
    const m = messages(lang);
    const total = WAITING_PER_PAGE * 2 + 2;
    for (let i = 0; i < total; i++) {
      knock(d, {id: 7_000_000_000 + i, name: '名'.repeat(64), username: 'u'.repeat(32)}, T + i);
    }
    const tap = (data: string | undefined) =>
      gatePress(d, 999, decodeCallback(data ?? '')!, lang, T)!.message;
    const page = (n: number) => tap(`wl:0:${n}:page`);
    const ids = (r: Reply) =>
      Object.values(dataOf(r)).flatMap(
        (x) => /in_7000000(\d+)$/.exec(x)?.slice(1).map(Number) ?? [],
      );
    expect([1, 2, 3].flatMap((n) => ids(page(n)))).toEqual(
      Array.from({length: total}, (_, i) => total - 1 - i),
    );
    expect(Object.keys(dataOf(page(1)))).toContain(m.olderButton());
    expect(Object.keys(dataOf(page(1)))).not.toContain(m.newerButton());
    expect(Object.keys(dataOf(page(2)))).toEqual(
      expect.arrayContaining([m.newerButton(), m.olderButton()]),
    );
    // The longest names, and the tallest page: a middle one, with what a tap just did on top.
    const tapped = tap(dataOf(page(2))[m.dismissButton(WAITING_PER_PAGE + 1)]);
    for (const shown of [page(1), tapped]) {
      expect(height(shown)).toBeLessThanOrEqual(SCREEN);
      for (const row of shown.buttons!) {
        for (const b of row) expect(labelFits(b.label, row.length)).toBe(true);
      }
    }
    // The only person of the last page is let in: the page before it.
    const after = tap(dataOf(page(3))[m.letInButton(total - 1)]);
    expect(ids(after)).toEqual(ids(page(2)));
    expect(ids(page(99))).toEqual(ids(page(2)));
  });
});

describe('whitelistCommand', () => {
  it('approves by bare id or with "add", once', () => {
    const d = deps();
    expect(whitelistCommand(d, 999, ['100'], 'zh', 1000).reply.text).toBe(zh.whitelistAdded('100'));
    expect(whitelistCommand(d, 999, ['ADD', '100'], 'zh', 2000).reply.text).toBe(
      zh.whitelistAlready('100'),
    );
    expect(whitelistCommand(d, 999, ['add', '200'], 'zh', 3000).reply.text).toBe(
      zh.whitelistAdded('200'),
    );
    expect(d.store.users.whitelisted().map((u) => u.telegram_id)).toEqual([100, 200]);
    expect(d.store.audit.recent().map((a) => a.detail)).toEqual(['200', '100']);
  });

  it("tells the approved user, in their client's language", () => {
    const d = deps();
    d.store.users.seen({telegramId: 100, firstName: 'Bob', languageCode: 'en'}, 1);
    const outcome = whitelistCommand(d, 999, ['100'], 'zh', 2);
    expect(outcome.notify).toEqual({
      telegramId: 100,
      reply: {text: messages('en').approvedNotice()},
    });
    // Nothing to tell when nothing changed.
    expect(whitelistCommand(d, 999, ['100'], 'zh', 3).notify).toBeUndefined();
  });

  it('withdraws with remove (or rm, del, delete), and says when there was nothing to withdraw', () => {
    const d = deps();
    for (const [i, word] of ['remove', 'rm', 'del', 'delete'].entries()) {
      whitelistCommand(d, 999, [String(100 + i)], 'zh', 1);
      expect(whitelistCommand(d, 999, [word, String(100 + i)], 'zh', 2).reply.text).toBe(
        zh.whitelistRemoved(String(100 + i)),
      );
    }
    expect(whitelistCommand(d, 999, ['remove', '100'], 'zh', 3).reply.text).toBe(
      zh.whitelistNotListed('100'),
    );
  });

  it('lists with no argument or "list"', () => {
    const d = deps();
    expect(whitelistCommand(d, 999, [], 'zh', 1).reply.text).toBe(zh.whitelistEmpty());
    whitelistCommand(d, 999, ['100'], 'zh', Date.UTC(2026, 9, 1, 18, 30)); // 02:30 on 10-02 in Taipei
    expect(whitelistCommand(d, 999, ['list'], 'zh', 2).reply.text).toBe(
      zh.whitelistList(['100 · 2026-10-02']),
    );
  });

  it('shows the usage for anything else, without changing anything', () => {
    const d = deps();
    for (const args of [
      ['abc'],
      ['0'],
      ['add'],
      ['add', 'x'],
      ['remove'],
      ['100', '200'],
      ['list', 'x'],
    ]) {
      expect(whitelistCommand(d, 999, args, 'zh', 1).reply.text).toBe(zh.whitelistUsage());
    }
    expect(d.store.users.whitelisted()).toEqual([]);
    expect(d.store.audit.recent()).toEqual([]);
  });

  it('notes that the list has no effect while the gate is off', () => {
    const d = deps(false);
    expect(whitelistCommand(d, 999, ['100'], 'zh', 1).reply.text).toBe(
      `${zh.whitelistAdded('100')}\n\n${zh.whitelistGateOff()}`,
    );
  });
});
