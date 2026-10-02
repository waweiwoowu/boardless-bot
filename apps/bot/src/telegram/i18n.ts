import type {Lang} from '../config.js';

/**
 * The language to speak to a user (03 §11): their own choice (`users.lang`, P1's `/lang`), else their Telegram
 * client's, else `DEFAULT_LANG` for clients that are neither Chinese nor English.
 */
export function langFor(
  stored: string | null | undefined,
  languageCode: string | null | undefined,
  fallback: Lang,
): Lang {
  if (stored === 'zh' || stored === 'en') return stored;
  const code = languageCode?.toLowerCase() ?? '';
  if (code.startsWith('en')) return 'en';
  if (code.startsWith('zh')) return 'zh';
  return fallback;
}

const pick =
  (lang: Lang) =>
  (zh: string, en: string): string =>
    lang === 'en' ? en : zh;

/** One entry of a command menu (`setMyCommands`). */
export interface MenuEntry {
  command: string;
  description: string;
}

/**
 * The bot's common strings, 繁體中文 and English (03 §11). Plain text: no Markdown, no parse mode, so a nickname
 * never needs escaping. Each game brings its own copy in its package (P2+); only what every table shares lives here.
 */
export function messages(lang: Lang) {
  const t = pick(lang);
  const menu = (): MenuEntry[] => [
    {command: 'start', description: t('開始使用與說明', 'Start and how it works')},
    {command: 'help', description: t('說明', 'Help')},
  ];
  return {
    // --- /start, /help and the fallbacks ---------------------------------------------------------------------
    welcome: () =>
      t(
        '👋 歡迎來到「免帶桌遊」！\n' +
          '出門忘了帶桌遊也沒關係：用手機就能和朋友開桌，玩阿瓦隆、狼人殺、誰是臥底。\n' +
          '機器人當主持人：發身分、保管每個秘密、自動計票，還會記錄戰績。\n\n' +
          '🚧 開桌功能還在準備中，很快就能玩了。\n' +
          '輸入 /help 看說明。',
        '👋 Welcome to Boardless!\n' +
          'Forgot the board games? Open a table with your friends right on your phones: Avalon, Werewolf, ' +
          "Who's the Spy.\n" +
          'The bot is the host: it deals the roles, keeps every secret, counts the votes and keeps score.\n\n' +
          '🚧 Tables are still being built and open soon.\n' +
          'Send /help for help.',
      ),
    help: () =>
      t(
        '📖 免帶桌遊・說明\n' +
          '現在可以用的指令：\n' +
          '/start 開始使用與說明\n' +
          '/help 說明\n\n' +
          '即將推出：/new 開新牌桌、/join 用桌號加入、/rules 遊戲規則。\n' +
          '每一局都在你和機器人的私訊裡進行，你的秘密只有你看得到。',
        '📖 Boardless help\n' +
          'Commands you can use now:\n' +
          '/start Start and how it works\n' +
          '/help This help\n\n' +
          'Coming soon: /new to open a table, /join to join one by its code, /rules for the rules.\n' +
          'Every game runs in your private chat with the bot, so your secrets stay yours.',
      ),
    unknownCommand: () =>
      t(
        '我不認識這個指令。輸入 /help 看看能做什麼。',
        "I don't know that command. Send /help to see what I can do.",
      ),
    textFallback: () =>
      t(
        '目前請用指令操作喔，輸入 /help 看說明。',
        'For now I only understand commands. Send /help for help.',
      ),
    nonText: () =>
      t(
        '我只看得懂文字和按鈕喔。輸入 /help 看說明。',
        'I only understand text and buttons. Send /help for help.',
      ),
    /** A popup (≤ 200 characters) for a button press the bot can't act on. */
    buttonExpired: () => t('這個按鈕已過期', 'This button has expired.'),

    // --- the invite-only gate (WHITELIST_ENABLED) ------------------------------------------------------------
    inviteOnly: (telegramId: number) =>
      t(
        '🔒「免帶桌遊」目前只開放受邀的玩家。\n' +
          '請把你的 ID 傳給管理員，開通後就能使用：\n' +
          `${telegramId}`,
        '🔒 Boardless is invite-only for now.\n' +
          'Send your id to the admin; you can play once it is approved:\n' +
          `${telegramId}`,
      ),
    /** The gate as a popup (≤ 200 characters), for a button press. */
    inviteOnlyPopup: () =>
      t(
        '🔒 目前只開放受邀的玩家，請先請管理員開通。',
        '🔒 Invite-only for now: ask the admin to approve you first.',
      ),
    copyMyIdButton: () => t('📋 複製我的 ID', '📋 Copy my id'),
    approvedNotice: () =>
      t(
        '✅ 你已經可以使用「免帶桌遊」了！輸入 /start 開始。',
        '✅ You can use Boardless now! Send /start to begin.',
      ),

    // --- the owner's /whitelist ------------------------------------------------------------------------------
    whitelistUsage: () =>
      t(
        '用法：\n' +
          '/whitelist — 列出已開通的人\n' +
          '/whitelist <ID> — 開通\n' +
          '/whitelist remove <ID> — 取消開通',
        'Usage:\n' +
          '/whitelist — list who is approved\n' +
          '/whitelist <id> — approve\n' +
          '/whitelist remove <id> — withdraw an approval',
      ),
    whitelistAdded: (who: string) => t(`✅ 已開通 ${who}`, `✅ Approved ${who}`),
    whitelistAlready: (who: string) => t(`${who} 已經開通了。`, `${who} is already approved.`),
    whitelistRemoved: (who: string) =>
      t(`🚫 已取消 ${who} 的開通。`, `🚫 Withdrew the approval of ${who}.`),
    whitelistNotListed: (who: string) => t(`${who} 不在開通名單上。`, `${who} isn't on the list.`),
    whitelistList: (lines: string[]) =>
      t(`📋 已開通 ${lines.length} 人：\n`, `📋 ${lines.length} approved:\n`) + lines.join('\n'),
    whitelistEmpty: () => t('還沒有人被開通。', 'Nobody is approved yet.'),
    whitelistGateOff: () =>
      t(
        '（邀請制目前沒有開啟：WHITELIST_ENABLED=false，所有人都能使用。）',
        '(The invite-only gate is off: WHITELIST_ENABLED=false, so everyone can use the bot.)',
      ),

    // --- command menus (04 §2; P1 adds /new, /join, /table, /leave, /name, /rules) ---------------------------
    menu,
    /** The owner's chat: everyone's commands plus the owner's own (03 §10). */
    ownerMenu: (): MenuEntry[] => [
      ...menu(),
      {
        command: 'whitelist',
        description: t(
          '邀請名單（/whitelist <ID> 開通）',
          'Invite list (/whitelist <id> approves)',
        ),
      },
    ],

    // --- the bot's profile (09 §3), synced at boot ------------------------------------------------------------
    botName: (testBot: boolean) =>
      testBot
        ? t('🧪 免帶桌遊（測試）', '🧪 Boardless (test)')
        : t(
            '免帶桌遊 Boardless｜阿瓦隆・狼人殺・誰是臥底',
            "Boardless | Avalon · Werewolf · Who's the Spy",
          ),
    /** Shown in an empty chat before /start (≤ 512 characters). */
    botDescription: () =>
      t(
        '和朋友出遊忘了帶桌遊？用「免帶桌遊」開一桌就好！\n' +
          '• /new 開新牌桌，把桌號給朋友\n' +
          '• 身分、任務卡、夜晚行動都在你的私訊裡\n' +
          '• 機器人當主持人，自動計票、記錄每一輪\n' +
          '• 結束後看完整復盤與你的戰績\n' +
          '支援：阿瓦隆、狼人殺（陸續推出）、誰是臥底（陸續推出）',
        'Off on a trip and forgot the board games? Open a table with Boardless!\n' +
          '• /new opens a table; give its code to your friends\n' +
          '• Roles, quest cards and night actions stay in your private chat\n' +
          '• The bot is the host: it counts votes and records every round\n' +
          '• After the game: the full review and your stats\n' +
          "Games: Avalon; Werewolf and Who's the Spy coming soon",
      ),
    /** The profile page and share card (≤ 120 characters). */
    botShortDescription: () =>
      t(
        '不用帶桌遊，手機就能開桌：阿瓦隆、狼人殺、誰是臥底。機器人當主持人，幫你記錄投票與戰績。',
        "Party games without the box: Avalon, Werewolf, Who's the Spy. The bot hosts, counts votes and keeps score.",
      ),
    // A dev or staging bot says so before anyone types, so the test bot can't be mistaken for the real one.
    testBotDescriptionPrefix: () =>
      t('🧪 這是測試用機器人，僅供測試。\n\n', '🧪 This is a TEST bot, for testing only.\n\n'),
    testBotShortDescriptionPrefix: () => t('🧪 測試版 · ', '🧪 TEST · '),
  };
}

export type Messages = ReturnType<typeof messages>;
