import type {GameDef} from '@boardless/engine';
import {toyGame} from '@boardless/engine/toy';
import {avalonGame} from '@boardless/game-avalon';
import {spyGame} from '@boardless/game-spy';
import {werewolfGame} from '@boardless/game-werewolf';
import {GrammyError, HttpError} from 'grammy';
import type {User} from 'grammy/types';
import {afterEach, describe, expect, it} from 'vitest';
import type {BotConfig} from '../src/config.js';
import {buildCore, type Core} from '../src/app/core.js';
import {ManualScheduler} from '../src/runtime/scheduler.js';
import {startButtons} from '../src/tables/entry.js';
import {maskedTap, wireBot} from '../src/telegram/bot.js';
import {messages} from '../src/copy/i18n.js';
import {TELEGRAM_TEXT_LIMIT} from '../src/telegram/message-limit.js';
import {inlineKeyboard, telegramErrorKind, TelegramTransport} from '../src/telegram/transport.js';
import {TransportError} from '../src/transport/transport.js';
import type {WordLlm} from '../src/words/pool.js';
import {testConfig} from './helpers/config.js';
import {mockLlm} from './helpers/llm.js';
import {
  AMY,
  botInfo,
  callbackUpdate,
  messageUpdate,
  offlineBot,
  sentMessage,
  sentMessages,
  textUpdate,
  type ApiCall,
  type FakeAnswer,
} from './helpers/offline-bot.js';
import {T0} from './helpers/world.js';

const zh = messages('zh');
const en = messages('en');

const OWNER: User = {id: 999, is_bot: false, first_name: 'Owner', language_code: 'zh-hant'};
const BOB: User = {id: 200, is_bot: false, first_name: 'Bob', language_code: 'en-US'};
const KEN: User = {id: 300, is_bot: false, first_name: 'Ken', language_code: 'zh-tw'};

const cores: Core[] = [];
afterEach(() => {
  for (const c of cores.splice(0)) c.store.close();
});

/**
 * The bot as it runs — the whole core, the Telegram transport, grammY's middleware and handlers — over an offline
 * Bot API and a hand-driven clock. `send` hands grammY an update and waits until every message has gone out.
 */
function setup(
  overrides: Partial<BotConfig> = {},
  answer?: (call: ApiCall) => FakeAnswer,
  games: readonly GameDef[] = [toyGame as GameDef],
  wordLlm?: WordLlm,
) {
  const config = testConfig({ownerTelegramId: OWNER.id, ...overrides});
  const logs: string[] = [];
  const scheduler = new ManualScheduler(T0);
  const core = buildCore(config, {
    dbPath: ':memory:',
    log: (line) => logs.push(line),
    scheduler,
    seed: () => 'seed',
    code: () => '4821',
    fakeDelay: () => 0,
    games,
    ...(wordLlm ? {wordLlm} : {}),
  });
  cores.push(core);
  const bot = offlineBot(answer);
  core.outbox.attach(new TelegramTransport(bot.api));
  const ownerFirstContacts: number[] = [];
  wireBot(bot, {
    ...core,
    log: (line) => logs.push(line),
    now: () => scheduler.now(),
    onOwnerFirstContact: () => ownerFirstContacts.push(scheduler.now()),
  });
  const settle = async () => {
    for (;;) {
      await core.outbox.drain();
      if (scheduler.runDue() === 0) return core.outbox.drain();
    }
  };
  return {
    bot,
    core,
    store: core.store,
    metrics: core.metrics,
    logs,
    ownerFirstContacts,
    send: async (update: Parameters<typeof bot.handleUpdate>[0]) => {
      await bot.handleUpdate(update);
      await settle();
    },
    sent: () => sentMessages(bot.calls),
    calls: (method: string) => bot.calls.filter((c) => c.method === method).map((c) => c.payload),
    tick: (ms: number) => scheduler.advance(ms),
  };
}

/** The start buttons as Telegram gets them. */
const startMarkup = (lang: 'zh' | 'en') => ({
  inline_keyboard: startButtons(lang).map((row) =>
    row.map((b) => ({text: b.label, callback_data: 'data' in b ? b.data : ''})),
  ),
});

describe('/start and /help', () => {
  it('answers /start in 繁體中文 for a Chinese client, in its own chat', async () => {
    const t = setup();
    await t.send(textUpdate('/start'));
    expect(t.sent()).toEqual([
      {chat_id: AMY.id, text: zh.welcome(4), reply_markup: startMarkup('zh')},
    ]);
    expect(zh.welcome(4)).toContain('直接打 4 位數桌號');
  });

  it('answers /start in English for an English client', async () => {
    const t = setup();
    await t.send(textUpdate('/start', BOB));
    expect(t.sent()).toEqual([
      {chat_id: BOB.id, text: en.welcome(4), reply_markup: startMarkup('en')},
    ]);
  });

  it('speaks DEFAULT_LANG to a client that is neither Chinese nor English, or says nothing', async () => {
    const japanese: User = {id: 300, is_bot: false, first_name: 'Ken', language_code: 'ja'};
    const silent: User = {id: 301, is_bot: false, first_name: 'Lin'};
    const t = setup({defaultLang: 'en'});
    await t.send(textUpdate('/start', japanese));
    await t.send(textUpdate('/start', silent));
    expect(t.sent().map((s) => s.text)).toEqual([en.welcome(4), en.welcome(4)]);
    const z = setup();
    await z.send(textUpdate('/start', japanese));
    expect(z.sent().map((s) => s.text)).toEqual([zh.welcome(4)]);
  });

  it('logs a deep link’s payload; `join_<code>` joins that table (04 §3)', async () => {
    const t = setup();
    await t.send(textUpdate('/start ref_abc'));
    expect(t.sent().map((s) => s.text)).toEqual([zh.welcome(4)]);
    expect(t.logs).toContain(`[bot] ${AMY.id} started with payload "ref_abc"`);
    await t.send(textUpdate('/start join_4821'));
    expect(t.sent().at(-1)?.text).toBe('找不到桌號 4821，可能已經結束了。');
  });

  it('answers /help with every command', async () => {
    const t = setup();
    await t.send(textUpdate('/help'));
    await t.send(textUpdate('/help', BOB));
    expect(t.sent().map((s) => s.text)).toEqual([zh.help(), en.help()]);
    for (const m of [zh, en]) {
      for (const {command} of m.menu()) {
        if (command !== 'start') expect(m.help()).toContain(`/${command}`);
      }
    }
  });
});

describe('everything else a player sends', () => {
  it('answers an unknown command and plain text with what to do; a bare code joins', async () => {
    const t = setup();
    await t.send(textUpdate('/frobnicate'));
    await t.send(textUpdate('hello'));
    await t.send(textUpdate('4821'));
    expect(t.sent().map((s) => s.text)).toEqual([
      zh.unknownCommand(),
      zh.textFallback(4),
      '找不到桌號 4821，可能已經結束了。',
    ]);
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

  it('answers a leftover or forged button press with a popup, never an action', async () => {
    const t = setup();
    await t.send(callbackUpdate('v:4821:12:1'));
    await t.send(callbackUpdate('cfm:abc:ok'));
    expect(t.bot.calls.map((c) => [c.method, c.payload.text])).toEqual([
      ['answerCallbackQuery', zh.buttonExpired()],
      ['answerCallbackQuery', zh.buttonExpired()],
    ]);
  });

  it('logs one line per message, newlines collapsed', async () => {
    const t = setup();
    await t.send(textUpdate('hello\nthere'));
    expect(t.logs).toContain(`[bot] ${AMY.id} -> hello there`);
  });
});

describe('secrets stay out of the log (S6)', () => {
  it('masks a game button’s choice, and keeps the bot’s own buttons readable', () => {
    expect(maskedTap('v:4821:37:1')).toBe('v:4821:37:*');
    expect(maskedTap('q:4821:41:f')).toBe('q:4821:41:*');
    expect(maskedTap('h:4821:3:go')).toBe('h:4821:3:go');
    expect(maskedTap('pk:4821:52:')).toBe('pk:4821:52:');
    expect(maskedTap('cfm:abc:ok')).toBe('cfm:abc:ok');
  });

  it('masks what a player types at a playing table (a typed vote is a secret too)', async () => {
    const t = setup();
    await t.send(textUpdate('/new toy'));
    await t.send(textUpdate('4821', BOB));
    await t.send(textUpdate('4821', KEN));
    await t.send(textUpdate('/go'));
    await t.send(textUpdate('2', BOB));
    expect(t.logs).toContain(`[bot] ${BOB.id} -> (text at a playing table)`);
    expect(t.logs).not.toContain(`[bot] ${BOB.id} -> 2`);
    expect(t.logs).toContain(`[game] 4821 g1 seat:2 -> Voted`);
    // A command the bot doesn't read itself is a game's move there (Werewolf's /boom, /duel 5): masked too. The
    // bot's own commands stay readable.
    await t.send(textUpdate('/duel 3', BOB));
    expect(t.logs).toContain(`[bot] ${BOB.id} -> (command at a playing table)`);
    expect(t.logs.some((l) => l.includes('/duel'))).toBe(false);
    await t.send(textUpdate('/table', BOB));
    expect(t.logs).toContain(`[bot] ${BOB.id} -> /table`);
  });

  it('masks table talk at an online table, in the lobby too (it is relayed, never logged)', async () => {
    const t = setup();
    await t.send(textUpdate('/new toy'));
    const table = t.store.tables.openByCode('4821')!;
    t.store.tables.setMode(table.id, 'online', T0);
    await t.send(textUpdate('4821', BOB));
    await t.send(textUpdate('see you all soon', BOB));
    expect(t.logs).toContain(`[bot] ${BOB.id} -> (text at an online table)`);
    expect(t.logs.some((l) => l.includes('see you all soon'))).toBe(false);
    // The host got it, relayed.
    expect(t.sent().at(-1)).toMatchObject({chat_id: AMY.id, text: '💬 2 號 Bob：see you all soon'});
  });

  it('masks a host’s typed setting — 誰是臥底’s custom theme — like table talk (6b)', async () => {
    const t = setup({}, undefined, [spyGame as GameDef], mockLlm().llm);
    await t.send(textUpdate('/new 誰是臥底'));
    await t.send(callbackUpdate(button(t, AMY.id, '設定')));
    await t.send(callbackUpdate(button(t, AMY.id, '題目')));
    await t.send(callbackUpdate(button(t, AMY.id, '自訂主題')));
    await t.send(textUpdate('我們公司的尾牙'));
    expect(t.logs).toContain(`[bot] ${AMY.id} -> (a typed setting)`);
    expect(t.logs.some((l) => l.includes('尾牙'))).toBe(false);
    // Set: the next text is logged as any lobby text again.
    await t.send(textUpdate('hello'));
    expect(t.logs).toContain(`[bot] ${AMY.id} -> hello`);
  });

  it('names a typed setting as one at an online table too, not as table talk (6b, the friends’ games)', async () => {
    const t = setup({}, undefined, [spyGame as GameDef], mockLlm().llm);
    await t.send(textUpdate('/new 誰是臥底'));
    t.store.tables.setMode(t.store.tables.openByCode('4821')!.id, 'online', T0);
    await t.send(callbackUpdate(button(t, AMY.id, '設定')));
    await t.send(callbackUpdate(button(t, AMY.id, '題目')));
    await t.send(callbackUpdate(button(t, AMY.id, '自訂主題')));
    await t.send(textUpdate('我們公司的尾牙'));
    expect(t.logs).toContain(`[bot] ${AMY.id} -> (a typed setting)`);
    expect(t.logs).not.toContain(`[bot] ${AMY.id} -> (text at an online table)`);
    expect(t.logs.some((l) => l.includes('尾牙'))).toBe(false);
    // Set: the next text is the online table's talk again, masked as such.
    await t.send(textUpdate('hello'));
    expect(t.logs).toContain(`[bot] ${AMY.id} -> (text at an online table)`);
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

  it('drops an update from another bot without a reply or a user row (P1’s live run)', async () => {
    const t = setup();
    const other: User = {id: 4242, is_bot: true, first_name: 'SomeBot'};
    await t.send(textUpdate('/start', other));
    await t.send(messageUpdate({sticker: {file_id: 'x'}}, other));
    expect(t.bot.calls).toEqual([]);
    expect(t.logs).toEqual([
      `[bot] ignored an update from bot ${other.id}`,
      `[bot] ignored an update from bot ${other.id}`,
    ]);
    expect(t.store.users.get(other.id)).toBeUndefined();
  });

  it('deletes its own "pinned a message" notice, quietly (P3’s live checks)', async () => {
    const t = setup();
    const self = botInfo as User;
    const chat = {id: AMY.id, type: 'private', first_name: AMY.first_name};
    const notice = messageUpdate({pinned_message: {message_id: 9, date: 0, chat}}, self, chat);
    await t.send(notice);
    // Anything else from itself is dropped without a call.
    await t.send(messageUpdate({text: 'echo'}, self, chat));
    expect(t.bot.calls.map((c) => [c.method, c.payload])).toEqual([
      ['deleteMessage', {chat_id: AMY.id, message_id: notice.message!.message_id}],
    ]);
    expect(t.logs).toEqual([]);
    expect(t.store.users.get(self.id)).toBeUndefined();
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

  it('sets the owner’s chat menu on the owner’s first contact (it could not be set before)', async () => {
    const t = setup();
    await t.send(textUpdate('/start'));
    expect(t.ownerFirstContacts).toEqual([]);
    await t.send(textUpdate('/start', OWNER));
    await t.send(textUpdate('/help', OWNER));
    expect(t.ownerFirstContacts).toHaveLength(1);
  });
});

describe('the invite-only gate (WHITELIST_ENABLED)', () => {
  /** The message about Amy, as the owner gets it (a message with buttons is widened as it leaves: widen.ts). */
  const aboutAmy = {
    chat_id: OWNER.id,
    text: expect.stringMatching(new RegExp(`^${zh.gateAsk()}.*\\nAmy\\n@amy\\nID 100`)) as unknown,
    disable_notification: true,
    reply_markup: {
      inline_keyboard: [
        [
          {text: zh.letInButton(), callback_data: 'wl:0:0:in_100', style: 'success'},
          {text: zh.dismissButton(), callback_data: 'wl:0:0:no_100'},
        ],
      ],
    },
  };

  it('stops a stranger, and asks the owner once, without a sound', async () => {
    const t = setup({whitelistEnabled: true});
    await t.send(textUpdate('/start'));
    expect(t.sent()).toEqual([aboutAmy, {chat_id: AMY.id, text: zh.inviteOnlyAsked()}]);
    await t.send(textUpdate('hello?'));
    await t.send(messageUpdate({sticker: {file_id: 'x'}}));
    expect(t.sent().slice(2)).toEqual([
      {chat_id: AMY.id, text: zh.inviteOnlyAsked()},
      {chat_id: AMY.id, text: zh.inviteOnlyAsked()},
    ]);
    expect(t.logs.filter((l) => l.startsWith('[bot] asked the owner'))).toEqual([
      '[bot] asked the owner about 100',
    ]);
  });

  it("lets a stranger in with the owner's tap: told once, and at the bot's games from then on", async () => {
    const t = setup({whitelistEnabled: true});
    await t.send(textUpdate('/start'));
    await t.send(callbackUpdate('wl:0:0:in_100', OWNER));
    await t.send(callbackUpdate('wl:0:0:in_100', OWNER));
    expect(t.calls('editMessageText')[0]).toMatchObject({
      chat_id: OWNER.id,
      message_id: 5,
      text: `${zh.gateLetIn()}\nAmy\n@amy\nID 100`,
      reply_markup: {inline_keyboard: []},
    });
    expect(t.sent().slice(2)).toEqual([{chat_id: AMY.id, text: zh.approvedNotice()}]);
    await t.send(textUpdate('/start'));
    expect(t.sent().at(-1)?.text).toBe(zh.welcome(4));
  });

  it("takes nobody else's tap: the buttons have expired, let in or not", async () => {
    const t = setup({whitelistEnabled: true});
    t.store.users.approve(KEN.id, 1);
    await t.send(textUpdate('/start'));
    await t.send(callbackUpdate('wl:0:0:in_100', KEN));
    await t.send(callbackUpdate('wl:0:0:in_100')); // Amy herself
    expect(t.calls('answerCallbackQuery').map((c) => c.text)).toEqual([
      zh.buttonExpired(),
      zh.inviteOnlyAsked(),
    ]);
    expect(t.calls('editMessageText')).toEqual([]);
    expect(t.store.users.get(AMY.id)?.whitelisted_at).toBeNull();
  });

  it('never stops the owner, and lets an approved user through', async () => {
    const t = setup({whitelistEnabled: true});
    t.store.users.approve(AMY.id, 1);
    await t.send(textUpdate('/start', OWNER));
    await t.send(textUpdate('/start'));
    expect(t.sent().map((s) => s.text)).toEqual([zh.welcome(4), zh.welcome(4)]);
  });

  it('answers a gated button press with a popup, and asks the owner all the same', async () => {
    const t = setup({whitelistEnabled: true});
    await t.send(callbackUpdate('x'));
    expect(t.calls('answerCallbackQuery')).toEqual([
      expect.objectContaining({text: zh.inviteOnlyAsked(), show_alert: true}),
    ]);
    expect(t.sent()).toEqual([aboutAmy]);
  });

  it('tells the first person their id while there is no owner: how a new bot’s owner finds it', async () => {
    const t = setup({whitelistEnabled: true, ownerTelegramId: undefined});
    await t.send(textUpdate('/start'));
    expect(t.sent()).toEqual([
      {
        chat_id: AMY.id,
        text: expect.stringMatching(/^🔒[^]*\n100[^\d]*$/) as unknown,
        reply_markup: {inline_keyboard: [[{text: zh.copyMyIdButton(), copy_text: {text: '100'}}]]},
      },
    ]);
  });

  it('lets everyone in while it is off', async () => {
    const t = setup({whitelistEnabled: false});
    await t.send(textUpdate('/start'));
    expect(t.sent().map((s) => s.text)).toEqual([zh.welcome(4)]);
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
    await t.send(textUpdate('/start', BOB)); // gated: the owner is asked
    await t.send(textUpdate(`/whitelist ${BOB.id}`, OWNER));
    expect(t.sent().slice(2)).toEqual([
      {chat_id: OWNER.id, text: zh.whitelistAdded('200（Bob）')},
      {chat_id: BOB.id, text: en.approvedNotice()},
    ]);
    expect(t.store.audit.recent()).toMatchObject([
      {action: 'whitelist_add', telegram_id: OWNER.id, detail: String(BOB.id)},
      {action: 'whitelist_ask', telegram_id: BOB.id, detail: String(BOB.id)},
    ]);
    await t.send(textUpdate('/start', BOB));
    expect(t.sent().at(-1)?.text).toBe(en.welcome(4));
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
      'whitelist_ask',
    ]);
    // She doesn't ask again: her own id is all she gets.
    const before = t.sent().length;
    await t.send(textUpdate('/start'));
    expect(
      t
        .sent()
        .slice(before)
        .map((s) => s.chat_id),
    ).toEqual([AMY.id]);
    expect(t.sent().at(-1)?.text).toContain(zh.inviteOnly(AMY.id));
  });

  it('shows who is waiting under the list, and a tap there draws it again', async () => {
    const t = setup({whitelistEnabled: true});
    await t.send(textUpdate('/start'));
    await t.send(textUpdate('/start', BOB));
    await t.send(textUpdate('/whitelist', OWNER));
    const [approved, waiting] = t.sent().slice(-2);
    expect(approved).toEqual({chat_id: OWNER.id, text: zh.whitelistEmpty()});
    expect(waiting?.reply_markup?.inline_keyboard).toHaveLength(2);
    await t.send(callbackUpdate('wl:0:1:no_200', OWNER));
    const [edit] = t.calls('editMessageText');
    expect(edit?.text).toMatch(new RegExp(`^${zh.whitelistDismissed('200（Bob）')}`));
    expect(JSON.stringify(edit?.reply_markup)).toContain('wl:0:1:in_100');
    expect(JSON.stringify(edit?.reply_markup)).not.toContain('_200');
    // Bob is told nothing.
    expect(t.sent().filter((s) => s.chat_id === BOB.id)).toHaveLength(1);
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
        : sentMessage(call),
    );
    await t.send(textUpdate('/whitelist 555', OWNER));
    expect(t.sent()[0]).toEqual({chat_id: OWNER.id, text: zh.whitelistAdded('555')});
    expect(t.store.users.get(555)?.whitelisted_at).not.toBeNull();
    expect(t.logs.some((l) => l.startsWith('[outbox] 555 send failed (blocked)'))).toBe(true);
  });

  it('shows the usage for anything it does not understand', async () => {
    const t = setup();
    await t.send(textUpdate('/whitelist please', OWNER));
    await t.send(textUpdate('/whitelist remove', OWNER));
    expect(t.sent().map((s) => s.text)).toEqual([zh.whitelistUsage(), zh.whitelistUsage()]);
  });
});

describe('a table through Telegram', () => {
  it('opens, fills, starts and plays: cards pinned, buttons carry step tokens, presses answered at once', async () => {
    const t = setup();
    await t.send(textUpdate('/new toy'));
    const [card] = t.sent();
    // Blanks at the end of its longest line make the card, and so its buttons, as wide as a phone lets it be.
    expect(card?.text).toMatch(/^🧪 多數決（測試）｜桌號 4821\u3000+\u2800\n/);
    expect(t.calls('pinChatMessage')).toEqual([
      expect.objectContaining({chat_id: AMY.id, disable_notification: true}),
    ]);
    await t.send(textUpdate('/join 4821', BOB));
    await t.send(textUpdate('4821', KEN));
    // The host's ▶️ (on the host's latest card) carries `h:<code>:<step>:go`.
    type Keyboard = {inline_keyboard: Array<Array<{text: string; callback_data?: string}>>};
    const start = [...t.calls('sendMessage'), ...t.calls('editMessageText')]
      .filter((p) => p.chat_id === AMY.id)
      .flatMap((p) => (p.reply_markup as Keyboard | undefined)?.inline_keyboard.flat() ?? [])
      .filter((b) => b.text.startsWith('▶️'))
      .at(-1)!;
    expect(start.callback_data).toMatch(/^h:4821:\d+:go$/);
    expect(start.text).toBe('▶️ 開始遊戲');
    await t.send(callbackUpdate(start.callback_data!));
    expect(t.store.tables.openByCode('4821')?.status).toBe('playing');
    // The game's first page: look at your role, then ▶️ — answered by state, quietly.
    const last = () =>
      t
        .sent()
        .filter((s) => s.chat_id === BOB.id)
        .at(-1)!;
    const first = last();
    expect(first).toMatchObject({disable_notification: true});
    expect(first.text).toMatch(
      /^🎲 Here we go! Your role first\nTap 👁 to see it, OK to put it away\./,
    );
    const [[peek], [ready]] = first.reply_markup!.inline_keyboard as [
      [{callback_data: string}],
      [{callback_data: string}],
    ];
    expect(peek.callback_data).toMatch(/^pk:4821:\d+:$/);
    expect(ready).toMatchObject({text: '▶️ Ready'});
    expect(ready.callback_data).toMatch(/^h:4821:\d+:ready$/);
    const pinned = t.calls('pinChatMessage').filter((p) => p.chat_id === BOB.id).length;
    const sent = t.sent().length;
    let answered = t.calls('answerCallbackQuery').length;
    await t.send(callbackUpdate(ready.callback_data, BOB));
    expect(t.calls('answerCallbackQuery').slice(answered)).toEqual([
      expect.not.objectContaining({text: expect.anything() as unknown}),
    ]);
    // The same message is the game now: nothing sent, nothing pinned.
    expect(t.sent()).toHaveLength(sent);
    expect(t.calls('pinChatMessage').filter((p) => p.chat_id === BOB.id).length).toBe(pinned);
    const game = t
      .calls('editMessageText')
      .filter((p) => p.chat_id === BOB.id)
      .at(-1)!;
    const [one] = (game.reply_markup as Keyboard).inline_keyboard[0]!;
    expect(one).toMatchObject({
      text: 'Ball 1',
      callback_data: expect.stringMatching(/^v:4821:\d+:1$/) as unknown,
    });
    answered = t.calls('answerCallbackQuery').length;
    await t.send(callbackUpdate(String(one!.callback_data), BOB));
    expect(t.calls('answerCallbackQuery').slice(answered)).toEqual([
      expect.objectContaining({text: '✅ Picked'}),
    ]);
    expect(t.logs).toContain(
      `[bot] ${BOB.id} tapped ${String(one!.callback_data).replace(/:1$/, ':*')}`,
    );
  });
});

type Keyboard = {inline_keyboard: Array<Array<{text: string; callback_data?: string}>>};

/** The newest button in a chat whose label contains `label`: its callback data. */
function button(t: ReturnType<typeof setup>, chatId: number, label: string): string {
  const found = [...t.calls('sendMessage'), ...t.calls('editMessageText')]
    .filter((p) => p.chat_id === chatId)
    .flatMap((p) => (p.reply_markup as Keyboard | undefined)?.inline_keyboard.flat() ?? [])
    .filter((b) => b.text.includes(label))
    .at(-1);
  if (!found?.callback_data) throw new Error(`no button "${label}"`);
  return found.callback_data;
}

describe('Avalon through Telegram (P2)', () => {
  it('a team typed as `1 3 4`, confirmed and voted on: presses answered at once, choices masked', async () => {
    const t = setup({}, undefined, [avalonGame as GameDef]);
    await t.send(textUpdate('/new 阿瓦隆', OWNER));
    await t.send(textUpdate('/dev fake 7', OWNER));
    await t.send(callbackUpdate(button(t, OWNER.id, '設定'), OWNER));
    await t.send(callbackUpdate(button(t, OWNER.id, '首任隊長'), OWNER)); // random → seat 1
    await t.send(textUpdate('/go', OWNER));
    await t.send(callbackUpdate(button(t, OWNER.id, '準備好了'), OWNER));
    const prompt = t
      .calls('editMessageText')
      .filter((p) => p.chat_id === OWNER.id)
      .at(-1)!;
    expect(prompt.text).toMatch(/^👑 你是隊長：選 3 人出任務｜第 1 輪/);
    expect((prompt.reply_markup as Keyboard).inline_keyboard.map((row) => row.length)).toEqual([
      2, 2, 2, 2, 1, 3,
    ]);
    // Typed seat numbers become the draft: the card is edited, and what was typed goes.
    const typed = textUpdate('1 3 4', OWNER);
    const sent = t.calls('sendMessage').length;
    await t.send(typed);
    expect(t.logs).toContain(`[bot] ${OWNER.id} -> (text at a playing table)`);
    expect(t.calls('sendMessage')).toHaveLength(sent);
    expect(t.calls('deleteMessage')).toContainEqual({
      chat_id: OWNER.id,
      message_id: typed.message!.message_id,
    });
    const confirm = button(t, OWNER.id, '確認隊伍（3/3）');
    expect(confirm).toMatch(/^t:4821:\d+:ok$/);
    let answered = t.calls('answerCallbackQuery').length;
    await t.send(callbackUpdate(confirm, OWNER));
    expect(t.calls('answerCallbackQuery').slice(answered)).toEqual([
      expect.objectContaining({text: '✅ 隊伍已送出'}),
    ]);
    // Everyone votes; the seven fakes already have. The owner's press closes the vote.
    const approve = button(t, OWNER.id, '贊成');
    expect(approve).toMatch(/^v:4821:\d+:y$/);
    answered = t.calls('answerCallbackQuery').length;
    await t.send(callbackUpdate(approve, OWNER));
    expect(t.calls('answerCallbackQuery').slice(answered)).toEqual([
      expect.objectContaining({text: '✅ 已投票'}),
    ]);
    expect(t.logs).toContain(`[bot] ${OWNER.id} tapped ${approve.replace(/:y$/, ':*')}`);
    expect(t.logs.some((l) => l.includes(':y'))).toBe(false);
    expect(
      t
        .sent()
        .some((s) => s.chat_id === OWNER.id && /^(⚔️|👑|🗳️)[^]*\n👍 [\d、]+　👎 /u.test(s.text)),
    ).toBe(true);
    // A stale confirm, pressed again after the vote opened, is refused.
    answered = t.calls('answerCallbackQuery').length;
    await t.send(callbackUpdate(confirm, OWNER));
    expect(t.calls('answerCallbackQuery').slice(answered)).toEqual([
      expect.objectContaining({text: zh.buttonExpired()}),
    ]);
  });
});

describe('誰是臥底 through Telegram: a game on one card (20261225’s 03)', () => {
  it('deletes what a player types at the table, and nothing is pinned', async () => {
    const t = setup({}, undefined, [spyGame as GameDef]);
    await t.send(textUpdate('/new 誰是臥底', OWNER));
    await t.send(textUpdate('/dev fake 5', OWNER));
    // Between games what is typed stays.
    expect(t.calls('deleteMessage')).toEqual([]);
    await t.send(textUpdate('/go', OWNER));
    await t.send(callbackUpdate(button(t, OWNER.id, '準備好了'), OWNER));
    const pinned = t.calls('pinChatMessage').length;
    const typed = textUpdate('隨便說一句', OWNER);
    await t.send(typed);
    expect(t.calls('deleteMessage')).toContainEqual({
      chat_id: OWNER.id,
      message_id: typed.message!.message_id,
    });
    expect(t.calls('pinChatMessage')).toHaveLength(pinned);
    expect(t.logs.join('\n')).not.toContain('隨便說一句');
    // The card is what came last.
    const last = t
      .sent()
      .filter((s) => s.chat_id === OWNER.id)
      .at(-1)!;
    const row = last.reply_markup!.inline_keyboard.at(-1)!;
    expect(row.map((b) => b.text)).toEqual(['👁 身分', '📜 紀錄', '⋯']);
    expect(row[2]!.callback_data).toMatch(/^h:4821:\d+:cm$/);
  });
});

describe('no grey buttons (Q20: Telegram Web, 14 F11)', () => {
  it('sends a card whose ✅ waits for a pick with a plain button; its press says why, the same for everyone', async () => {
    const t = setup({}, undefined, [werewolfGame as GameDef]);
    await t.send(textUpdate('/new 狼人殺', OWNER));
    await t.send(textUpdate('/dev fake 5', OWNER));
    await t.send(textUpdate('/go', OWNER));
    await t.send(callbackUpdate(button(t, OWNER.id, '準備好了'), OWNER));
    const night = [...t.calls('sendMessage'), ...t.calls('editMessageText')]
      .filter((p) => p.chat_id === OWNER.id && String(p.text).startsWith('🌙 第 1 夜'))
      .at(-1)!;
    const rows = (night.reply_markup as Keyboard).inline_keyboard;
    // What Telegram gets: every button pressable — no `disabled` anywhere (Web shows such a message as unsupported).
    for (const b of rows.flat()) {
      expect(Object.keys(b).sort()).toEqual(
        'style' in b ? ['callback_data', 'style', 'text'] : ['callback_data', 'text'],
      );
    }
    expect(rows.slice(-2)).toEqual([
      [
        {text: '🙅 不選', callback_data: expect.stringMatching(/^nt:4821:\d+:0$/)},
        {text: '✅ 確定', callback_data: expect.stringMatching(/^nt:4821:\d+:ok$/)},
      ],
      [
        {text: '👁 身分', callback_data: expect.stringMatching(/^pk:4821:\d+:$/)},
        {text: '📜 紀錄', callback_data: expect.stringMatching(/^h:4821:\d+:rec$/)},
        {text: '⋯', callback_data: expect.stringMatching(/^h:4821:\d+:cm$/)},
      ],
    ]);
    const answered = t.calls('answerCallbackQuery').length;
    await t.send(callbackUpdate(rows.at(-2)![1]!.callback_data!, OWNER));
    expect(t.calls('answerCallbackQuery').slice(answered)).toEqual([
      expect.objectContaining({text: '先點一位玩家（或 🙅），再按 ✅ 確定', show_alert: true}),
    ]);
  });
});

describe('handler errors', () => {
  it('are counted and logged by bot.catch, and the bot carries on', async () => {
    const t = setup();
    t.store.close(); // every database call now throws
    // handleUpdate rethrows; long polling hands the error to bot.catch's handler and moves on, as here.
    await t.bot
      .handleUpdate(textUpdate('/start'))
      .catch((err: unknown) => t.bot.errorHandler(err as never));
    expect(t.metrics.snapshot().handlerErrors).toBe(1);
    expect(t.logs.some((l) => l.startsWith('[bot] handler error') && l.includes('not open'))).toBe(
      true,
    );
    cores.splice(0); // already closed
  });

  it('a press answered too late (sent while the bot was down) is one quiet line, not a handler error', async () => {
    const t = setup({}, (call) =>
      call.method === 'answerCallbackQuery'
        ? {
            ok: false,
            error_code: 400,
            description:
              'Bad Request: query is too old and response timeout expired or query ID is invalid',
          }
        : call.method === 'sendMessage'
          ? sentMessage(call)
          : {ok: true, result: true},
    );
    await t.send(callbackUpdate('h:4821:3:go'));
    expect(t.metrics.snapshot().handlerErrors).toBe(0);
    expect(t.logs).toContain(`[bot] ${AMY.id} press answered too late (the query expired)`);
    // Any other failure to answer is still an error.
    const u = setup({}, (call) =>
      call.method === 'answerCallbackQuery'
        ? {ok: false, error_code: 400, description: 'Bad Request: something else'}
        : {ok: true, result: true},
    );
    await expect(u.bot.handleUpdate(callbackUpdate('h:4821:3:go'))).rejects.toThrow(
      'something else',
    );
  });
});

describe('TelegramTransport', () => {
  it('splits a text past 4096 characters: only the first part buzzes, the buttons sit under the last', async () => {
    const bot = offlineBot();
    const transport = new TelegramTransport(bot.api);
    const paragraph = 'x'.repeat(3000);
    await transport.send(7, {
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
    expect(bot.calls[0]?.payload.link_preview_options).toEqual({is_disabled: true});
  });

  it('makes a message with buttons as wide when it is edited as when it was sent', async () => {
    const bot = offlineBot();
    const transport = new TelegramTransport(bot.api);
    const card = {text: '第 1 輪\n等 5 人', buttons: [[{label: '✅', data: 'v:1:2:ok'}]]};
    await transport.edit(7, await transport.send(7, card), card);
    const [sent, edited] = bot.calls.map((c) => c.payload.text);
    expect(sent).toMatch(/^第 1 輪\u3000+\u2800\n等 5 人$/);
    expect(edited).toBe(sent);
  });

  it('sends spoilers as entities, protected and silent when asked, and returns the message id', async () => {
    const bot = offlineBot();
    const id = await new TelegramTransport(bot.api).send(7, {
      text: 'role: Merlin',
      spoilers: [{offset: 6, length: 6}],
      silent: true,
      protect: true,
    });
    expect(id).toBeGreaterThan(0);
    expect(sentMessages(bot.calls)).toEqual([
      {
        chat_id: 7,
        text: 'role: Merlin',
        entities: [{type: 'spoiler', offset: 6, length: 6}],
        disable_notification: true,
        protect_content: true,
      },
    ]);
  });

  it('renders coloured and callback buttons, and edits with no buttons as an empty keyboard', async () => {
    expect(
      inlineKeyboard([
        [
          {label: '✅', data: 'v:1:2:y', style: 'success'},
          {label: '❌', data: 'v:1:2:n', style: 'danger'},
        ],
        [{label: 'copy', copyText: '4821'}],
      ]),
    ).toEqual({
      inline_keyboard: [
        [
          {text: '✅', style: 'success', callback_data: 'v:1:2:y'},
          {text: '❌', style: 'danger', callback_data: 'v:1:2:n'},
        ],
        [{text: 'copy', copy_text: {text: '4821'}}],
      ],
    });
    expect(() => inlineKeyboard([[{label: 'x', option: '1'}]])).toThrow(/unbound option/);
    const bot = offlineBot();
    await new TelegramTransport(bot.api).edit(7, 3, {text: 'done'});
    expect(bot.calls[0]).toEqual({
      method: 'editMessageText',
      payload: {
        chat_id: 7,
        message_id: 3,
        text: 'done',
        reply_markup: {inline_keyboard: []},
        link_preview_options: {is_disabled: true},
      },
    });
  });

  it('turns Bot API errors into what the outbox acts on', async () => {
    const error = (code: number, description: string) =>
      new GrammyError('call failed', {ok: false, error_code: code, description}, 'sendMessage', {});
    expect(telegramErrorKind(error(403, 'Forbidden: bot was blocked by the user'))).toBe('blocked');
    expect(telegramErrorKind(error(400, 'Bad Request: message is not modified: …'))).toBe(
      'not_modified',
    );
    expect(telegramErrorKind(error(400, 'Bad Request: message to edit not found'))).toBe(
      'not_found',
    );
    expect(telegramErrorKind(error(400, "Bad Request: message can't be edited"))).toBe('not_found');
    expect(telegramErrorKind(error(400, 'Bad Request: chat not found'))).toBe('blocked');
    expect(telegramErrorKind(error(429, 'Too Many Requests: retry after 40'))).toBe('rate_limited');
    expect(telegramErrorKind(error(400, "Bad Request: can't parse entities"))).toBe('failed');
    expect(
      telegramErrorKind(new HttpError('Network request failed', new Error('ECONNRESET'))),
    ).toBe('network');
    const bot = offlineBot(() => ({
      ok: false,
      error_code: 403,
      description: 'Forbidden: user is deactivated',
    }));
    await expect(new TelegramTransport(bot.api).send(7, {text: 'x'})).rejects.toEqual(
      expect.objectContaining({kind: 'blocked'}) as TransportError,
    );
  });
});
