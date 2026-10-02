import type {User} from 'grammy/types';
import {afterEach, describe, expect, it} from 'vitest';
import type {BotConfig} from '../src/config.js';
import {Metrics} from '../src/metrics.js';
import {openStore, type Store} from '../src/store/database.js';
import {sendReply, wireBot} from '../src/telegram/bot.js';
import {messages} from '../src/telegram/i18n.js';
import {TELEGRAM_TEXT_LIMIT} from '../src/telegram/message-limit.js';
import {
  AMY,
  callbackUpdate,
  messageUpdate,
  offlineBot,
  sentMessages,
  textUpdate,
  type ApiCall,
  type FakeAnswer,
} from './helpers/offline-bot.js';

const zh = messages('zh');
const en = messages('en');

const OWNER: User = {id: 999, is_bot: false, first_name: 'Owner', language_code: 'zh-hant'};
const BOB: User = {id: 200, is_bot: false, first_name: 'Bob', language_code: 'en-US'};

const stores: Store[] = [];
afterEach(() => {
  for (const s of stores.splice(0)) s.close();
});

/** A wired offline bot over an in-memory database, with its log lines and a hand-driven clock. */
function setup(overrides: Partial<BotConfig> = {}, answer?: (call: ApiCall) => FakeAnswer) {
  const config: BotConfig = {
    appEnv: 'dev',
    telegramBotToken: 'TEST:TOKEN',
    ownerTelegramId: OWNER.id,
    blockedTelegramIds: [],
    whitelistEnabled: false,
    dataDir: '/unused',
    healthPort: 0,
    tz: 'Asia/Taipei',
    defaultLang: 'zh',
    ...overrides,
  };
  const store = openStore(':memory:');
  stores.push(store);
  const metrics = new Metrics();
  const logs: string[] = [];
  const bot = offlineBot(answer);
  let clock = Date.UTC(2026, 9, 2, 4, 0); // 2026-10-02 12:00 in Taipei
  wireBot(bot, {config, store, metrics, log: (line) => logs.push(line), now: () => clock});
  return {
    bot,
    store,
    metrics,
    logs,
    send: (update: Parameters<typeof bot.handleUpdate>[0]) => bot.handleUpdate(update),
    sent: () => sentMessages(bot.calls),
    tick: (ms: number) => {
      clock += ms;
    },
  };
}

describe('/start and /help', () => {
  it('answers /start in 繁體中文 for a Chinese client, in its own chat', async () => {
    const t = setup();
    await t.send(textUpdate('/start'));
    expect(t.sent()).toEqual([{chat_id: AMY.id, text: zh.welcome()}]);
  });

  it('answers /start in English for an English client', async () => {
    const t = setup();
    await t.send(textUpdate('/start', BOB));
    expect(t.sent()).toEqual([{chat_id: BOB.id, text: en.welcome()}]);
  });

  it('speaks DEFAULT_LANG to a client that is neither Chinese nor English, or says nothing', async () => {
    const japanese: User = {id: 300, is_bot: false, first_name: 'Ken', language_code: 'ja'};
    const silent: User = {id: 301, is_bot: false, first_name: 'Lin'};
    const t = setup({defaultLang: 'en'});
    await t.send(textUpdate('/start', japanese));
    await t.send(textUpdate('/start', silent));
    expect(t.sent().map((s) => s.text)).toEqual([en.welcome(), en.welcome()]);
    const z = setup();
    await z.send(textUpdate('/start', japanese));
    expect(z.sent().map((s) => s.text)).toEqual([zh.welcome()]);
  });

  it('treats a deep link like /start and logs its payload (P1 joins the table it names)', async () => {
    const t = setup();
    await t.send(textUpdate('/start join_4821'));
    expect(t.sent().map((s) => s.text)).toEqual([zh.welcome()]);
    expect(t.logs).toContain(`[bot] ${AMY.id} started with payload "join_4821"`);
  });

  it('answers /help', async () => {
    const t = setup();
    await t.send(textUpdate('/help'));
    await t.send(textUpdate('/help', BOB));
    expect(t.sent().map((s) => s.text)).toEqual([zh.help(), en.help()]);
  });
});

describe('everything else a player sends', () => {
  it('answers an unknown command, and plain text, with a pointer to /help', async () => {
    const t = setup();
    await t.send(textUpdate('/frobnicate'));
    await t.send(textUpdate('4821'));
    expect(t.sent().map((s) => s.text)).toEqual([zh.unknownCommand(), zh.textFallback()]);
  });

  it('answers a sticker or a photo instead of looking dead', async () => {
    const t = setup();
    const sticker = {file_id: 'f', file_unique_id: 'u', type: 'regular', width: 512, height: 512};
    await t.send(messageUpdate({sticker: {...sticker, is_animated: false, is_video: false}}));
    await t.send(
      messageUpdate({photo: [{file_id: 'p', file_unique_id: 'q', width: 1, height: 1}]}),
    );
    expect(t.sent().map((s) => s.text)).toEqual([zh.nonText(), zh.nonText()]);
  });

  it('leaves service messages unanswered', async () => {
    const t = setup();
    const chat = {id: AMY.id, type: 'private', first_name: AMY.first_name};
    await t.send(messageUpdate({pinned_message: {message_id: 9, date: 0, chat}}));
    await t.send(
      messageUpdate({message_auto_delete_timer_changed: {message_auto_delete_time: 60}}),
    );
    expect(t.sent()).toEqual([]);
  });

  it('answers a leftover button press with a popup, never an action', async () => {
    const t = setup();
    await t.send(callbackUpdate('v:4821:12:y'));
    expect(t.bot.calls).toEqual([
      {
        method: 'answerCallbackQuery',
        payload: expect.objectContaining({text: zh.buttonExpired()}) as unknown,
      },
    ]);
    expect(t.logs).toContain(`[bot] ${AMY.id} tapped v:4821:12:y`);
  });

  it('logs one line per message, newlines collapsed', async () => {
    const t = setup();
    await t.send(textUpdate('hello\nthere'));
    expect(t.logs).toContain(`[bot] ${AMY.id} -> hello there`);
  });
});

describe('who reaches the bot', () => {
  it('drops a blocked id without a reply, and logs it', async () => {
    const t = setup({blockedTelegramIds: [AMY.id]});
    await t.send(textUpdate('/start'));
    expect(t.bot.calls).toEqual([]);
    expect(t.logs).toEqual([`[bot] ignored an update from blocked id ${AMY.id}`]);
    expect(t.store.users.get(AMY.id)).toBeUndefined();
  });

  it('stays silent in a group (private chats only, D1)', async () => {
    const t = setup();
    await t.send(textUpdate('/start', AMY, {id: -100, type: 'group', title: 'G'}));
    expect(t.bot.calls).toEqual([]);
    expect(t.store.users.get(AMY.id)).toBeUndefined();
  });

  it('ignores updates without a sender, such as channel posts', async () => {
    const t = setup();
    await t.send({
      update_id: 77,
      channel_post: {
        message_id: 1,
        date: 0,
        chat: {id: -200, type: 'channel', title: 'C'},
        text: 'hi',
      },
    } as never);
    expect(t.bot.calls).toEqual([]);
  });

  it('counts every update for /health', async () => {
    const t = setup({blockedTelegramIds: [AMY.id]});
    await t.send(textUpdate('/start'));
    await t.send(textUpdate('/start', BOB));
    expect(t.metrics.snapshot().updates).toBe(2);
  });
});

describe('users', () => {
  it('records a user on first contact and keeps their names and language current', async () => {
    const t = setup();
    await t.send(textUpdate('/start'));
    expect(t.logs).toContain(`[bot] first contact from ${AMY.id}`);
    expect(t.store.users.get(AMY.id)).toMatchObject({
      first_name: 'Amy',
      username: 'amy',
      language_code: 'zh-hant',
    });

    t.tick(60_000);
    const renamed: User = {...AMY, username: 'amy_tw', language_code: undefined};
    await t.send(textUpdate('/help', renamed));
    const user = t.store.users.get(AMY.id)!;
    expect(user.username).toBe('amy_tw');
    // A client that stops sending its language keeps the last one: messages sent outside an update need it.
    expect(user.language_code).toBe('zh-hant');
    expect(user.last_seen_at).toBe(user.created_at + 60_000);
    expect(t.logs.filter((l) => l.includes('first contact'))).toHaveLength(1);
  });
});

describe('the invite-only gate (WHITELIST_ENABLED)', () => {
  it('stops a stranger with their id and a button that copies it', async () => {
    const t = setup({whitelistEnabled: true});
    await t.send(textUpdate('/start'));
    expect(t.sent()).toEqual([
      {
        chat_id: AMY.id,
        text: zh.inviteOnly(AMY.id),
        reply_markup: {inline_keyboard: [[{text: zh.copyMyIdButton(), copy_text: {text: '100'}}]]},
      },
    ]);
  });

  it('never stops the owner, and lets an approved user through', async () => {
    const t = setup({whitelistEnabled: true});
    t.store.users.approve(AMY.id, 1);
    await t.send(textUpdate('/start', OWNER));
    await t.send(textUpdate('/start'));
    expect(t.sent().map((s) => s.text)).toEqual([zh.welcome(), zh.welcome()]);
  });

  it('answers a gated button press with a popup', async () => {
    const t = setup({whitelistEnabled: true});
    await t.send(callbackUpdate('x'));
    expect(t.bot.calls).toEqual([
      {
        method: 'answerCallbackQuery',
        payload: expect.objectContaining({text: zh.inviteOnlyPopup(), show_alert: true}) as unknown,
      },
    ]);
  });

  it('is off by default: everyone gets in', async () => {
    const t = setup();
    await t.send(textUpdate('/start'));
    expect(t.sent().map((s) => s.text)).toEqual([zh.welcome()]);
  });
});

describe("the owner's /whitelist", () => {
  it('is an unknown command for anyone else, so it cannot be discovered', async () => {
    const t = setup({whitelistEnabled: true});
    t.store.users.approve(AMY.id, 1);
    await t.send(textUpdate(`/whitelist ${BOB.id}`));
    expect(t.sent().map((s) => s.text)).toEqual([zh.unknownCommand()]);
    expect(t.store.users.get(BOB.id)).toBeUndefined();
  });

  it('approves a stranger, tells them in their own language, and audits it', async () => {
    const t = setup({whitelistEnabled: true});
    await t.send(textUpdate('/start', BOB)); // gated: Bob sends his id to the owner
    await t.send(textUpdate(`/whitelist ${BOB.id}`, OWNER));
    expect(t.sent().slice(1)).toEqual([
      {chat_id: OWNER.id, text: zh.whitelistAdded('200（Bob）')},
      {chat_id: BOB.id, text: en.approvedNotice()},
    ]);
    expect(t.store.audit.recent()).toMatchObject([
      {action: 'whitelist_add', telegram_id: OWNER.id, detail: String(BOB.id)},
    ]);
    await t.send(textUpdate('/start', BOB));
    expect(t.sent().at(-1)).toEqual({chat_id: BOB.id, text: en.welcome()});
  });

  it('lists who is approved, and withdraws an approval', async () => {
    const t = setup({whitelistEnabled: true});
    await t.send(textUpdate('/start')); // Amy, gated
    await t.send(textUpdate(`/whitelist add ${AMY.id}`, OWNER));
    await t.send(textUpdate('/whitelist', OWNER));
    expect(t.sent().at(-1)?.text).toBe(zh.whitelistList(['100（@amy） · 2026-10-02']));

    await t.send(textUpdate(`/whitelist remove ${AMY.id}`, OWNER));
    expect(t.sent().at(-1)?.text).toBe(zh.whitelistRemoved('100（@amy）'));
    expect(t.store.audit.recent().map((a) => a.action)).toEqual([
      'whitelist_remove',
      'whitelist_add',
    ]);
    await t.send(textUpdate('/start'));
    expect(t.sent().at(-1)?.text).toBe(zh.inviteOnly(AMY.id));
  });

  it('says so when the gate is off, since the list then has no effect', async () => {
    const t = setup({whitelistEnabled: false});
    await t.send(textUpdate('/whitelist', OWNER));
    expect(t.sent()[0]?.text).toBe(`${zh.whitelistEmpty()}\n\n${zh.whitelistGateOff()}`);
  });

  it('still confirms to the owner when the approved user cannot be reached', async () => {
    const t = setup({whitelistEnabled: true}, (call) =>
      call.method === 'sendMessage' && call.payload.chat_id === 555
        ? {
            ok: false,
            error_code: 403,
            description: "Forbidden: bot can't initiate conversation with a user",
          }
        : {
            ok: true,
            result: {message_id: 1, date: 0, chat: {id: call.payload.chat_id, type: 'private'}},
          },
    );
    await t.send(textUpdate('/whitelist 555', OWNER));
    expect(t.sent()[0]).toEqual({chat_id: OWNER.id, text: zh.whitelistAdded('555')});
    expect(t.store.users.get(555)?.whitelisted_at).not.toBeNull();
    expect(t.logs.some((l) => l.startsWith('[bot] could not tell 555 they were approved'))).toBe(
      true,
    );
  });

  it('shows the usage for anything it does not understand', async () => {
    const t = setup();
    await t.send(textUpdate('/whitelist please', OWNER));
    await t.send(textUpdate('/whitelist remove', OWNER));
    expect(t.sent().map((s) => s.text)).toEqual([zh.whitelistUsage(), zh.whitelistUsage()]);
  });
});

describe('handler errors', () => {
  it('are counted and logged by bot.catch, and the bot carries on', async () => {
    const t = setup();
    t.store.close(); // every database call now throws
    // handleUpdate rethrows; long polling hands the error to bot.catch's handler and moves on, as here.
    await t.send(textUpdate('/start')).catch((err: unknown) => t.bot.errorHandler(err as never));
    expect(t.metrics.snapshot().handlerErrors).toBe(1);
    expect(t.logs.some((l) => l.startsWith('[bot] handler error') && l.includes('not open'))).toBe(
      true,
    );
  });
});

describe('sendReply', () => {
  it('splits a reply past 4096 characters: only the first part buzzes, the buttons sit under the last', async () => {
    const bot = offlineBot();
    const paragraph = 'x'.repeat(3000);
    await sendReply(bot.api, 7, {
      text: `${paragraph}\n\n${paragraph}`,
      buttons: [[{label: 'copy', copyText: '7'}], [{label: 'site', url: 'https://example.com'}]],
    });
    const parts = sentMessages(bot.calls);
    expect(parts.map((p) => p.text.length)).toEqual([3000, 3000]);
    expect(parts.every((p) => p.text.length <= TELEGRAM_TEXT_LIMIT)).toBe(true);
    expect(parts[0]).toEqual({chat_id: 7, text: paragraph});
    expect(parts[1]).toEqual({
      chat_id: 7,
      text: paragraph,
      disable_notification: true,
      reply_markup: {
        inline_keyboard: [
          [{text: 'copy', copy_text: {text: '7'}}],
          [{text: 'site', url: 'https://example.com'}],
        ],
      },
    });
  });

  it('sends a silent reply without a notification', async () => {
    const bot = offlineBot();
    await sendReply(bot.api, 7, {text: 'quiet', silent: true});
    expect(sentMessages(bot.calls)).toEqual([
      {chat_id: 7, text: 'quiet', disable_notification: true},
    ]);
  });
});
