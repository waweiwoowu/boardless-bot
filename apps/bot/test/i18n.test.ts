import {describe, expect, it} from 'vitest';
import {langFor, messages} from '../src/copy/i18n.js';

describe('langFor', () => {
  it("takes the user's own choice first", () => {
    expect(langFor('en', 'zh-hant', 'zh')).toBe('en');
    expect(langFor('zh', 'en-US', 'en')).toBe('zh');
  });

  it("else follows the Telegram client's language", () => {
    expect(langFor(null, 'en-GB', 'zh')).toBe('en');
    expect(langFor(null, 'zh-hans', 'en')).toBe('zh');
    expect(langFor(undefined, 'ZH-HANT', 'en')).toBe('zh');
  });

  it('else falls back to DEFAULT_LANG (a Japanese client, or one that sends no language)', () => {
    expect(langFor(null, 'ja', 'zh')).toBe('zh');
    expect(langFor(null, undefined, 'en')).toBe('en');
    // A stored value the bot doesn't speak is ignored, not trusted.
    expect(langFor('fr', 'ja', 'zh')).toBe('zh');
  });
});

describe('command menus', () => {
  // Telegram: a command is 1–32 lowercase Latin letters, digits and underscores; a description 1–256 characters.
  const valid = (menu: Array<{command: string; description: string}>) => {
    for (const {command, description} of menu) {
      expect(command).toMatch(/^[a-z0-9_]{1,32}$/);
      expect(description.length).toBeGreaterThan(0);
      expect(description.length).toBeLessThanOrEqual(256);
    }
  };

  it('are valid Telegram menus, with the same commands in both languages', () => {
    const zh = messages('zh');
    const en = messages('en');
    for (const m of [zh, en]) {
      valid(m.menu());
      valid(m.ownerMenu());
    }
    expect(en.menu().map((c) => c.command)).toEqual(zh.menu().map((c) => c.command));
    expect(en.ownerMenu().map((c) => c.command)).toEqual(zh.ownerMenu().map((c) => c.command));
  });

  it('list the table commands; the owner also gets /whitelist, and /dev only where the dev tools run', () => {
    const m = messages('zh');
    expect(m.menu().map((c) => c.command)).toEqual([
      'start',
      'new',
      'join',
      'table',
      'leave',
      'role',
      'name',
      'rules',
      'stats',
      'top',
      'lang',
      'help',
    ]);
    expect(m.ownerMenu().map((c) => c.command)).not.toContain('dev');
    expect(
      m
        .ownerMenu(true)
        .map((c) => c.command)
        .slice(-3),
    ).toEqual(['whitelist', 'admin', 'dev']);
    valid(m.ownerMenu(true));
    valid(messages('en').ownerMenu(true));
  });

  it("give the owner everyone's commands plus their own", () => {
    const m = messages('zh');
    expect(m.ownerMenu().slice(0, m.menu().length)).toEqual(m.menu());
    expect(m.ownerMenu().map((c) => c.command)).toContain('whitelist');
  });
});

describe('copy', () => {
  const zh = messages('zh');
  const en = messages('en');

  it('keeps popups within the 200 characters a callback answer allows', () => {
    for (const m of [zh, en]) {
      expect(m.buttonExpired().length).toBeLessThanOrEqual(200);
      expect(m.inviteOnlyPopup().length).toBeLessThanOrEqual(200);
      expect(m.inviteOnlyAsked().length).toBeLessThanOrEqual(200);
    }
  });

  it('leaves nothing untranslated: English has no Chinese, and 繁體中文 has Chinese', () => {
    const cjk = /[㐀-鿿]/;
    const samples = (m: typeof zh): string[] => [
      m.welcome(4),
      m.help(),
      m.unknownCommand(),
      m.textFallback(4),
      m.devUsage(),
      m.nonText(),
      m.buttonExpired(),
      m.inviteOnly(100),
      m.inviteOnlyPopup(),
      m.inviteOnlyAsked(),
      m.gateAsk(),
      m.gateLetIn(),
      m.gateDismissed(),
      m.noUsername(),
      m.letInButton(),
      m.dismissButton(1),
      m.waitingList(['1. A'], 6, 1, 2),
      m.nobodyWaiting(),
      m.newerButton(),
      m.olderButton(),
      m.whitelistDismissed('100'),
      m.copyMyIdButton(),
      m.approvedNotice(),
      m.whitelistUsage(),
      m.whitelistAdded('100'),
      m.whitelistAlready('100'),
      m.whitelistRemoved('100'),
      m.whitelistNotListed('100'),
      m.whitelistList(['100']),
      m.whitelistEmpty(),
      m.whitelistGateOff(),
      m.botName(true),
      m.botDescription(),
      m.botShortDescription(),
      m.testBotDescriptionPrefix(),
      m.testBotShortDescriptionPrefix(),
      m.langNow(true),
      m.langNow(false),
      m.langAutoButton(),
      m.langSet(true),
      m.langSet(false),
      m.langUsage(),
      ...m.ownerMenu(true).map((c) => c.description),
    ];
    // A language's own name is written in that language (/lang's buttons, the menu and /help name 繁體中文), so a
    // reader who can't read the current one still finds theirs.
    for (const text of samples(en)) expect(text.replaceAll('繁體中文', '')).not.toMatch(cjk);
    for (const text of samples(zh)) expect(text).toMatch(cjk);
  });

  it('puts the user id on a line of its own in the gate, so it is easy to copy by hand too', () => {
    expect(zh.inviteOnly(123456).split('\n').at(-1)).toBe('123456');
    expect(en.inviteOnly(123456).split('\n').at(-1)).toBe('123456');
  });
});
