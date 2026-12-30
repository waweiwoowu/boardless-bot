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
  // The command menu (04 §2). The hidden aliases (/create, /open) and the host's typed fallbacks (/go, /end,
  // /kick) work without being listed.
  const menu = (): MenuEntry[] => [
    {command: 'start', description: t('開始使用與說明', 'Start and how it works')},
    {command: 'new', description: t('開新牌桌', 'Open a new table')},
    {
      command: 'join',
      description: t('用桌號加入（例：/join 4821）', 'Join a table by its code (e.g. /join 4821)'),
    },
    {command: 'table', description: t('目前牌桌、座位與設定', 'Your table, seats and settings')},
    {command: 'leave', description: t('離開牌桌', 'Leave the table')},
    {command: 'role', description: t('再看一次我的身分', 'Show my role again')},
    {
      command: 'name',
      description: t('設定暱稱（例：/name 小明）', 'Set your nickname (e.g. /name Amy)'),
    },
    {command: 'rules', description: t('遊戲規則', 'Game rules')},
    {
      command: 'stats',
      description: t('我的戰績（例：/stats 阿瓦隆）', 'My record (e.g. /stats avalon)'),
    },
    {
      command: 'top',
      description: t('排行榜（一起玩過的人）', 'Leaderboard (people you played with)'),
    },
    {command: 'lang', description: t('語言：繁體中文／English', 'Language: English / 繁體中文')},
    {command: 'help', description: t('怎麼玩', 'How to play')},
  ];
  return {
    // --- /start, /help and the fallbacks ---------------------------------------------------------------------
    /** /start: what this is, and how to join; the rest is the buttons under it (20261225's 04 §4). */
    welcome: (digits: number) =>
      t(
        '👋 免帶桌遊\n' +
          '用手機和朋友玩桌遊，機器人當主持人。\n\n' +
          `朋友開好桌了？直接打 ${digits} 位數桌號。`,
        '👋 Boardless\n' +
          'Board games with friends, on your phones. The bot is the host.\n\n' +
          `A friend opened a table? Just send its ${digits}-digit code.`,
      ),
    /** 📖 怎麼玩: /help, and the button of that name. A button per game, for its rules, stands under it. */
    help: () =>
      t(
        '📖 怎麼玩\n' +
          '1. 一個人開桌，把桌號告訴大家。\n' +
          '2. 其他人直接打桌號加入。\n' +
          '3. 人到齊，房主按「開始遊戲」。\n' +
          '身分和秘密只有自己看得到。\n\n' +
          '⌨️ 也可以打指令\n' +
          '/new 開新桌　/join 公開牌桌\n' +
          '/table 牌桌叫回最下面\n' +
          '/role 我的身分　/leave 離開\n' +
          '/name 改暱稱　/lang 語言\n' +
          '/stats 戰績　/top 排行榜\n' +
          '/rules 規則　/help 這一頁\n\n' +
          '看規則，點一個遊戲：',
        '📖 How to play\n' +
          '1. One of you opens a table and shares its code.\n' +
          '2. The others just send that code.\n' +
          '3. When everyone is in, the host starts.\n' +
          'Your secrets show on your phone only.\n\n' +
          '⌨️ Commands work too\n' +
          '/new new table, /join public ones\n' +
          '/table your table, back at the bottom\n' +
          '/role my role, /leave leave it\n' +
          '/name nickname, /lang language\n' +
          '/stats my record, /top leaderboard\n' +
          '/rules rules, /help this page\n\n' +
          'The rules of a game:',
      ),
    unknownCommand: () =>
      t(
        '我不認識這個指令。輸入 /help 看看能做什麼。',
        "I don't know that command. Send /help to see what I can do.",
      ),
    /** A mistyped command close to a real one (`/histroy`): the friends' game, 2026-10-04. */
    didYouMean: (typed: string, meant: string) =>
      t(
        `沒有 /${typed} 這個指令，你是要 /${meant} 嗎？`,
        `There is no /${typed}. Did you mean /${meant}?`,
      ),
    /** Plain text from someone without a table that isn't a code; the start buttons stand under it. */
    textFallback: (digits: number) =>
      t(
        `這句我看不懂。要加入朋友的牌桌，直接打 ${digits} 位數桌號。`,
        `I didn't get that. To join a friend's table, just send its ${digits}-digit code.`,
      ),
    nonText: () => t('我只看得懂文字和按鈕喔。', 'I only understand text and buttons.'),
    /** A popup (≤ 200 characters) for a button press the bot can't act on. */
    buttonExpired: () => t('這個按鈕已過期', 'This button has expired.'),

    // --- /lang: the language the bot speaks to this user ------------------------------------------------------
    /** The picker: what is used now, and whether it is the user's own choice or their Telegram app's language. */
    langNow: (chosen: boolean) =>
      t(
        `🌐 目前使用：繁體中文（${chosen ? '你選的' : '依你的 Telegram 語言'}）\n選擇機器人跟你說話的語言：`,
        `🌐 Now: English (${chosen ? 'your choice' : "your Telegram app's language"})\nChoose the language the bot speaks to you:`,
      ),
    langAutoButton: () => t('🔄 跟隨 Telegram', '🔄 Follow Telegram'),
    /** After a switch, in the new language. */
    langSet: (chosen: boolean) =>
      chosen
        ? t(
            '✅ 好的，之後都用繁體中文。（指令選單仍依 Telegram 的語言顯示。）',
            "✅ OK: English from now on. (The command menu follows your Telegram app's language.)",
          )
        : t(
            '✅ 好的，之後跟隨你的 Telegram 語言。',
            "✅ OK: the bot follows your Telegram app's language again.",
          ),
    langUsage: () =>
      t(
        '用法：/lang zh（繁體中文）、/lang en（English）、/lang auto（跟隨 Telegram），或直接輸入 /lang 用按鈕選。',
        'Usage: /lang en (English), /lang zh (繁體中文), /lang auto (follow Telegram), or just /lang for buttons.',
      ),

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
    /** The gate once the owner has been asked, as a message and as a popup (≤ 200 characters). */
    inviteOnlyAsked: () =>
      t(
        '🔒「免帶桌遊」目前只開放受邀的玩家。\n已經幫你問管理員了，開通後會在這裡告訴你。',
        "🔒 Boardless is invite-only for now.\nI've asked the admin to let you in. Once they do, I'll tell you here.",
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

    // --- somebody at the gate, for the owner ------------------------------------------------------------------
    /** The first line of the message about one person; who it is follows, a line each. */
    gateAsk: () => t('🚪 有人想加入「免帶桌遊」：', '🚪 Somebody wants to use Boardless:'),
    gateLetIn: () => t('✅ 已開通：', '✅ Let in:'),
    gateDismissed: () => t('✖️ 已忽略，不會再問你：', "✖️ Dismissed, I won't ask again:"),
    noUsername: () => t('（沒有使用者名稱）', '(no username)'),
    /** The two buttons; on the list, with the number of the person they are for. */
    letInButton: (n?: number) => t('✅ 開通', '✅ Let in') + (n === undefined ? '' : ` ${n}`),
    dismissButton: (n?: number) => t('✖️ 忽略', '✖️ Dismiss') + (n === undefined ? '' : ` ${n}`),
    waitingList: (people: string[], total: number, page: number, pages: number) => {
      const at = pages > 1 ? t(`（${page}/${pages}）`, ` (${page}/${pages})`) : '';
      return [
        t(
          `🚪 還沒開通 ${total} 人，最近的在前${at}：`,
          `🚪 ${total} not let in, latest first${at}:`,
        ),
        ...people,
      ].join('\n');
    },
    nobodyWaiting: () => t('沒有人在等了。', 'Nobody is waiting any more.'),
    newerButton: () => t('◀️ 較近的', '◀️ Newer'),
    olderButton: () => t('較早的 ▶️', 'Older ▶️'),

    // --- the owner's /whitelist ------------------------------------------------------------------------------
    whitelistUsage: () =>
      t(
        '用法：\n' +
          '/whitelist — 列出已開通和還在等的人\n' +
          '/whitelist <ID> — 開通\n' +
          '/whitelist remove <ID> — 取消開通',
        'Usage:\n' +
          '/whitelist — list who is approved, and who is waiting\n' +
          '/whitelist <id> — approve\n' +
          '/whitelist remove <id> — withdraw an approval',
      ),
    whitelistAdded: (who: string) => t(`✅ 已開通 ${who}`, `✅ Approved ${who}`),
    whitelistAlready: (who: string) => t(`${who} 已經開通了。`, `${who} is already approved.`),
    whitelistRemoved: (who: string) =>
      t(`🚫 已取消 ${who} 的開通。`, `🚫 Withdrew the approval of ${who}.`),
    whitelistDismissed: (who: string) => t(`✖️ 已忽略 ${who}`, `✖️ Dismissed ${who}`),
    whitelistNotListed: (who: string) => t(`${who} 不在開通名單上。`, `${who} isn't on the list.`),
    whitelistList: (lines: string[]) =>
      t(`📋 已開通 ${lines.length} 人：\n`, `📋 ${lines.length} approved:\n`) + lines.join('\n'),
    whitelistEmpty: () => t('還沒有人被開通。', 'Nobody is approved yet.'),
    whitelistGateOff: () =>
      t(
        '（邀請制目前沒有開啟：WHITELIST_ENABLED=false，所有人都能使用。）',
        '(The invite-only gate is off: WHITELIST_ENABLED=false, so everyone can use the bot.)',
      ),

    // --- command menus (04 §2) ----------------------------------------------------------------------------
    menu,
    /** The owner's chat: everyone's commands plus the owner's own (03 §10); /dev where the dev tools run. */
    ownerMenu: (dev = false): MenuEntry[] => [
      ...menu(),
      {
        command: 'whitelist',
        description: t(
          '邀請名單：誰已開通、誰在等',
          'Invite list: who is approved, who is waiting',
        ),
      },
      {
        command: 'admin',
        description: t('管理：牌桌、維護模式、備份', 'Admin: tables, maintenance, backups'),
      },
      ...(dev
        ? [
            {
              command: 'dev',
              description: t(
                '開發工具：假玩家、換座位、指定角色、矛盾、透視',
                'Dev tools: fake players, seats, your role, spear and shield, god view',
              ),
            },
          ]
        : []),
    ],
    /** The owner's `/dev` (dev tools, outside prod only). */
    devUsage: () =>
      t(
        '🧪 開發工具（只在測試機器人）：\n' +
          '/dev fake 6 — 加 6 位假玩家到你的牌桌（大廳中）\n' +
          '/dev as 3 — 和 3 號假玩家交換座位，替他行動\n' +
          '/dev role 女巫 — 之後每局都發給你這個角色（/dev role off 改回隨機）\n' +
          '/dev shield — 狼人殺的盾 🛡️：別人的刀、毒、票、槍、決鬥都選不到你\n' +
          '/dev spear — 狼人殺的矛 🔱：假玩家的刀、毒、票、槍、決鬥都衝著你來（盾和矛一次一個；大廳中：之後開局就開著；遊戲中：立刻換；off 關掉）\n' +
          '/dev god — 透視 🔮：遊戲中按 ⋯，列出假玩家的身分\n' +
          '牌桌訊息上的「🧪 開發工具」也能選角色、矛盾和透視；遊戲中按 ⋯，「🛡️ 盾／🔱 矛／關」隨時換。',
        '🧪 Dev tools (test bot only):\n' +
          '/dev fake 6 — seat 6 fake players at your table (in the lobby)\n' +
          '/dev as 3 — swap seats with fake player #3 and play as them\n' +
          '/dev role witch — every game from now on deals you this role (/dev role off for random)\n' +
          '/dev shield — the Werewolf shield 🛡️: nobody else’s kill, poison, vote, shot or duel can pick you\n' +
          '/dev spear — the Werewolf spear 🔱: the fake players’ kill, poison, votes, shots and duels all come for you (one of the two at a time; in the lobby: on from the next game; in a game: at once; off turns it off)\n' +
          '/dev god — god view 🔮: in a game, ⋯ lists the fake players’ roles\n' +
          '🧪 Dev tools on the table’s card picks a role, the spear or shield, and god view too; in a game, 🛡️ / 🔱 / Off behind ⋯ switches it.',
      ),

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
          '支援：阿瓦隆、狼人殺、誰是臥底',
        'Off on a trip and forgot the board games? Open a table with Boardless!\n' +
          '• /new opens a table; give its code to your friends\n' +
          '• Roles, quest cards and night actions stay in your private chat\n' +
          '• The bot is the host: it counts votes and records every round\n' +
          '• After the game: the full review and your stats\n' +
          "Games: Avalon, Werewolf and Who's the Spy",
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
