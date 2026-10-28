import {Api, HttpError} from 'grammy';
import {describe, expect, it} from 'vitest';
import type {BotConfig} from '../src/config.js';
import {MAX_ERROR_KINDS, Metrics} from '../src/metrics.js';
import {
  countApiCalls,
  installAutoRetry,
  registerBotProfile,
  registerCommandMenu,
  registerOwnerMenu,
} from '../src/telegram/bot.js';
import {messages} from '../src/telegram/i18n.js';
import {offlineBot, ok, type ApiCall, type FakeAnswer} from './helpers/offline-bot.js';

type Menu = {
  commands: Array<{command: string; description: string}>;
  language_code?: string;
  scope?: unknown;
};

function menus(calls: readonly ApiCall[]): Menu[] {
  return calls.filter((c) => c.method === 'setMyCommands').map((c) => c.payload as Menu);
}

describe('registerCommandMenu', () => {
  it('sets the 繁體中文 menu for every client and the English one for English clients', async () => {
    const bot = offlineBot();
    await registerCommandMenu(bot.api, {ownerTelegramId: undefined, defaultLang: 'zh'});
    const [zh, en, ...rest] = menus(bot.calls);
    expect(rest).toEqual([]);
    expect(zh).toEqual({commands: messages('zh').menu()});
    expect(en).toEqual({commands: messages('en').menu(), language_code: 'en'});
    expect(zh?.commands.find((c) => c.command === 'start')?.description).toBe('開始使用與說明');
    expect(en?.commands.map((c) => c.command)).toEqual(zh?.commands.map((c) => c.command));
  });

  it("adds the owner's own menu to the owner's chat, in both languages", async () => {
    const bot = offlineBot();
    await registerCommandMenu(bot.api, {ownerTelegramId: 999, defaultLang: 'zh'});
    const owner = menus(bot.calls).slice(2);
    const scope = {type: 'chat', chat_id: 999};
    expect(owner).toEqual([
      {commands: messages('zh').ownerMenu(), scope},
      {commands: messages('en').ownerMenu(), scope, language_code: 'en'},
    ]);
    expect(owner[0]?.commands.map((c) => c.command)).toContain('whitelist');
    // Nobody else's menu offers the owner's command.
    for (const menu of menus(bot.calls).slice(0, 2)) {
      expect(menu.commands.map((c) => c.command)).not.toContain('whitelist');
    }
  });

  it("lists /dev in the owner's menu where the dev tools run, and sets it alone on first contact", async () => {
    const bot = offlineBot();
    await registerCommandMenu(bot.api, {ownerTelegramId: 999, defaultLang: 'zh'}, {dev: true});
    expect(menus(bot.calls)[2]?.commands.map((c) => c.command)).toContain('dev');
    const again = offlineBot();
    await registerOwnerMenu(again.api, {ownerTelegramId: 999, defaultLang: 'zh'}, {dev: true});
    expect(menus(again.calls).map((m) => m.scope)).toEqual([
      {type: 'chat', chat_id: 999},
      {type: 'chat', chat_id: 999},
    ]);
    const none = offlineBot();
    await registerOwnerMenu(none.api, {ownerTelegramId: undefined, defaultLang: 'zh'});
    expect(none.calls).toEqual([]);
  });

  it('makes DEFAULT_LANG the menu for every client', async () => {
    const bot = offlineBot();
    await registerCommandMenu(bot.api, {ownerTelegramId: undefined, defaultLang: 'en'});
    expect(menus(bot.calls)).toEqual([
      {commands: messages('en').menu()},
      {commands: messages('zh').menu(), language_code: 'zh'},
    ]);
  });
});

describe('registerBotProfile', () => {
  /** A Bot API that reports `current` as the profile texts it has. */
  function profileBot(current: (call: ApiCall) => string = () => '') {
    return offlineBot((call): FakeAnswer => {
      if (call.method === 'getMyName') return ok({name: current(call)});
      if (call.method === 'getMyDescription') return ok({description: current(call)});
      if (call.method === 'getMyShortDescription') return ok({short_description: current(call)});
      return ok(true);
    });
  }
  const sets = (calls: readonly ApiCall[]) =>
    calls.filter((c) => c.method.startsWith('set')).map((c) => ({[c.method]: c.payload}));

  it("sets the prod bot's name and texts from 09 §3, 繁體中文 by default and English for English clients", async () => {
    const bot = profileBot();
    const changed = await registerBotProfile(bot.api, {appEnv: 'prod', defaultLang: 'zh'});
    const zh = messages('zh');
    const en = messages('en');
    expect(sets(bot.calls)).toEqual([
      {setMyName: {name: '免帶桌遊 Boardless｜阿瓦隆・狼人殺・誰是臥底'}},
      {setMyDescription: {description: zh.botDescription()}},
      {setMyShortDescription: {short_description: zh.botShortDescription()}},
      {setMyName: {name: en.botName(false), language_code: 'en'}},
      {setMyDescription: {description: en.botDescription(), language_code: 'en'}},
      {setMyShortDescription: {short_description: en.botShortDescription(), language_code: 'en'}},
    ]);
    expect(changed).toHaveLength(6);
  });

  it('starts a dev or staging bot with 🧪, so the test bot is told apart before anyone types', async () => {
    for (const appEnv of ['dev', 'staging'] as const) {
      const bot = profileBot();
      await registerBotProfile(bot.api, {appEnv, defaultLang: 'zh'});
      const zh = messages('zh');
      expect(sets(bot.calls).slice(0, 3)).toEqual([
        {setMyName: {name: '🧪 免帶桌遊（測試）'}},
        {setMyDescription: {description: zh.testBotDescriptionPrefix() + zh.botDescription()}},
        {
          setMyShortDescription: {
            short_description: zh.testBotShortDescriptionPrefix() + zh.botShortDescription(),
          },
        },
      ]);
    }
  });

  it('sends nothing when the profile is already current (the setters are rate-limited)', async () => {
    const bot = profileBot(({method, payload}) => {
      const m = messages(payload.language_code === 'en' ? 'en' : 'zh');
      if (method === 'getMyName') return m.botName(false);
      if (method === 'getMyDescription') return m.botDescription();
      return m.botShortDescription();
    });
    expect(await registerBotProfile(bot.api, {appEnv: 'prod', defaultLang: 'zh'})).toEqual([]);
    expect(sets(bot.calls)).toEqual([]);
  });

  it("keeps every text within Telegram's limits, 🧪 prefixes included", () => {
    for (const lang of ['zh', 'en'] as const) {
      const m = messages(lang);
      for (const testBot of [false, true])
        expect(m.botName(testBot).length).toBeLessThanOrEqual(64);
      expect((m.testBotDescriptionPrefix() + m.botDescription()).length).toBeLessThanOrEqual(512);
      expect(
        (m.testBotShortDescriptionPrefix() + m.botShortDescription()).length,
      ).toBeLessThanOrEqual(120);
    }
  });
});

describe('installAutoRetry', () => {
  const flood: FakeAnswer = {
    ok: false,
    error_code: 429,
    description: 'Too Many Requests: retry after 0',
    parameters: {retry_after: 0},
  };

  /** An Api whose first call to each method is flood-limited; later calls succeed. */
  function floodedApi() {
    const api = new Api('TEST:TOKEN');
    const attempts: string[] = [];
    api.config.use((_prev, method) => {
      const first = !attempts.includes(method);
      attempts.push(method);
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      return Promise.resolve((first ? flood : ok(true)) as any);
    });
    installAutoRetry(api);
    return {api, attempts};
  }

  it('retries a flood-limited call', async () => {
    const {api, attempts} = floodedApi();
    await api.sendMessage(1, 'hi');
    expect(attempts).toEqual(['sendMessage', 'sendMessage']);
  });

  it('never retries sendChatAction (a late "typing…" could land after the reply)', async () => {
    const {api, attempts} = floodedApi();
    await expect(api.sendChatAction(1, 'typing')).rejects.toThrow(/Too Many Requests/);
    expect(attempts).toEqual(['sendChatAction']);
  });

  it('rethrows a network error at once instead of retrying it with a growing backoff', async () => {
    const api = new Api('TEST:TOKEN');
    let attempts = 0;
    api.config.use(() => {
      attempts += 1;
      throw new HttpError('Network request for sendMessage failed', new Error('ECONNRESET'));
    });
    installAutoRetry(api);
    await expect(api.sendMessage(1, 'hi')).rejects.toBeInstanceOf(HttpError);
    expect(attempts).toBe(1);
  });
});

describe('countApiCalls', () => {
  it('sees every attempt under auto-retry, flood limits included', async () => {
    const api = new Api('TEST:TOKEN');
    let calls = 0;
    api.config.use(() => {
      calls += 1;
      const answer: FakeAnswer =
        calls === 1
          ? {
              ok: false,
              error_code: 429,
              description: 'Too Many Requests',
              parameters: {retry_after: 0},
            }
          : ok({message_id: 1, date: 0, chat: {id: 1, type: 'private'}});
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      return Promise.resolve(answer as any);
    });
    const metrics = new Metrics();
    countApiCalls(api, metrics);
    installAutoRetry(api);
    await api.sendMessage(1, 'hi');
    expect(metrics.snapshot()).toMatchObject({telegramCalls: 2, telegramErrors: 1, telegram429: 1});
  });

  it('counts an error response and a network error as failures', async () => {
    const api = new Api('TEST:TOKEN');
    let first = true;
    api.config.use(() => {
      if (first) {
        first = false;
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        return Promise.resolve({ok: false, error_code: 403, description: 'Forbidden'} as any);
      }
      throw new HttpError('Network request failed', new Error('ECONNRESET'));
    });
    const metrics = new Metrics();
    countApiCalls(api, metrics);
    await expect(api.sendMessage(1, 'a')).rejects.toThrow(/Forbidden/);
    await expect(api.sendMessage(1, 'b')).rejects.toBeInstanceOf(HttpError);
    expect(metrics.snapshot()).toMatchObject({telegramCalls: 2, telegramErrors: 2, telegram429: 0});
  });

  it('counts the errors by kind, numbers folded, and logs each kind once (P7, 17 O9)', async () => {
    const api = new Api('TEST:TOKEN');
    const answers = [
      {ok: false, error_code: 400, description: 'Bad Request: message to edit not found'},
      {ok: false, error_code: 400, description: 'Bad Request: message to edit not found'},
      {
        ok: false,
        error_code: 429,
        description: 'Too Many Requests: retry after 7',
        parameters: {retry_after: 7},
      },
      {
        ok: false,
        error_code: 429,
        description: 'Too Many Requests: retry after 12',
        parameters: {retry_after: 12},
      },
    ];
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    api.config.use(() => Promise.resolve(answers.shift() as any));
    const metrics = new Metrics();
    const lines: string[] = [];
    countApiCalls(api, metrics, Date.now, (line) => lines.push(line));
    await expect(api.editMessageText(1, 2, 'a')).rejects.toThrow();
    await expect(api.editMessageText(1, 2, 'b')).rejects.toThrow();
    await expect(api.sendMessage(1, 'c')).rejects.toThrow();
    await expect(api.sendMessage(1, 'd')).rejects.toThrow();
    expect(metrics.snapshot().telegramErrorKinds).toEqual({
      'editMessageText 400: Bad Request: message to edit not found': 2,
      'sendMessage 429: Too Many Requests: retry after #': 2,
    });
    expect(lines).toEqual([
      '[telegram] first editMessageText 400: Bad Request: message to edit not found since the boot',
      '[telegram] first sendMessage 429: Too Many Requests: retry after # since the boot',
    ]);
  });

  it('keeps at most MAX_ERROR_KINDS kinds; the rest are "other"', () => {
    const metrics = new Metrics();
    for (let i = 0; i < MAX_ERROR_KINDS + 5; i++)
      metrics.telegramError(false, `kind ${'x'.repeat(i)}`);
    const kinds = metrics.snapshot().telegramErrorKinds;
    expect(Object.keys(kinds)).toHaveLength(MAX_ERROR_KINDS + 1);
    expect(kinds.other).toBe(5);
  });

  it('stamps each successful poll instead of counting it as a call', async () => {
    const api = new Api('TEST:TOKEN');
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    api.config.use(() => Promise.resolve(ok([]) as any));
    const metrics = new Metrics();
    countApiCalls(api, metrics, () => 1234);
    await api.getUpdates({timeout: 0});
    expect(metrics.snapshot()).toMatchObject({telegramCalls: 0, lastPollAt: 1234});
  });
});
