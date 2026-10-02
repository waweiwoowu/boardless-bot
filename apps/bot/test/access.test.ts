import {afterEach, describe, expect, it} from 'vitest';
import {
  inviteOnlyReply,
  isBlocked,
  isOwner,
  needsApproval,
  userLabel,
  whitelistCommand,
} from '../src/access.js';
import {openStore, type Store} from '../src/store/database.js';
import {messages} from '../src/telegram/i18n.js';

const zh = messages('zh');
const stores: Store[] = [];
afterEach(() => {
  for (const s of stores.splice(0)) s.close();
});

function deps(whitelistEnabled = true) {
  const store = openStore(':memory:');
  stores.push(store);
  return {config: {whitelistEnabled, defaultLang: 'zh' as const, tz: 'Asia/Taipei'}, store};
}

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
