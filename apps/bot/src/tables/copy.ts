import type {DevStance, Lang, Mode} from '@boardless/engine';

const pick =
  (lang: Lang) =>
  (zh: string, en: string): string =>
    lang === 'en' ? en : zh;

/** "1 分 30 秒" / "1 min 30 s". */
export function duration(seconds: number, lang: Lang): string {
  const t = pick(lang);
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  if (m === 0) return t(`${s} 秒`, `${s} s`);
  if (s === 0) return t(`${m} 分`, `${m} min`);
  return t(`${m} 分 ${s} 秒`, `${m} min ${s} s`);
}

/** A value short enough for a button of half a row: what a host typed can be 20 characters. */
const clip = (value: string): string => {
  const chars = [...value];
  return chars.length > 12 ? `${chars.slice(0, 11).join('')}…` : value;
};

/**
 * The tables' and the game framework's own copy (04): the lobby card and its menus, joining and leaving, host
 * actions, and what the runtime says around a game. Plain text, seat first then the name (04 §13). The bot-level
 * strings (/start, /help, menus, the invite gate) stay in `copy/i18n.ts`; each game's copy is in its package.
 */
export function tableCopy(lang: Lang) {
  /** Where the host finds 🏁 and 🚪: behind a card's ⋯, or on the board. */
  const where = (card: boolean): [zh: string, en: string] =>
    card ? [' ⋯ 裡', 'behind ⋯'] : ['看板上', 'on the board'];
  const t = pick(lang);
  const people = (count: number): string =>
    t(`${count} 人`, `${count} player${count === 1 ? '' : 's'}`);
  const seatNo = (seat: number): string => t(`${seat} 號`, `#${seat}`);
  /** What a change of game (🎮) keeps — `ai`: AI players too. */
  const keeps = (ai: boolean): string =>
    ai
      ? t('桌號、座位和 AI 都留著。', 'The code, the seats and the AI players stay.')
      : t('桌號和座位都留著。', 'The code and the seats stay.');
  return {
    seatNo,
    /** "3 號 小王" / "#3 Amy". */
    seat: (seat: number, name: string) => `${seatNo(seat)} ${name}`,
    mode: (mode: Mode) => (mode === 'online' ? t('線上', 'Online') : t('面對面', 'In person')),

    // --- the lobby card (04 §4; short since 20261225's 04 §2) ----------------------------------------------------
    title: (icon: string, game: string, code: string) =>
      `${icon} ${game}｜${t('桌號', 'table')} ${code}`,
    /** "線上・9 人（6–12）", and whether it is locked or public. */
    tableLine: (at: {
      mode: Mode;
      count: number;
      min: number;
      max: number;
      locked: boolean;
      public: boolean;
    }) =>
      [
        at.mode === 'online' ? t('線上', 'Online') : t('面對面', 'In person'),
        t(`${at.count} 人（${at.min}–${at.max}）`, `${people(at.count)} (${at.min}–${at.max})`),
        ...(at.locked ? [t('🔒 已鎖', '🔒 locked')] : []),
        ...(at.public ? [t('📣 公開', '📣 public')] : []),
      ].join(t('・', ' · ')),
    /** The reader's own seat, in place of their name. */
    you: () => t('你', 'you'),
    /** Every setting, for `/rules` at the table. */
    settingsLine: (parts: string[]) => t('設定：', 'Settings: ') + parts.join(t('｜', ' · ')),
    /** The rules that aren't the default: the first few (`parts`) of `total`. */
    changedLine: (parts: string[], total: number) =>
      t('不同於預設：', 'Not the default: ') +
      parts.join(t('、', ', ')) +
      (total > parts.length ? t(`…等 ${total} 項`, ` and ${total - parts.length} more`) : ''),
    setting: (label: string, value: string) => t(`${label} ${value}`, `${label}: ${value}`),
    /** A line of the host's ⚙️ menu: tapping it moves to the next value. */
    settingButton: (label: string, value: string) => t(`${label}：${value}`, `${label}: ${value}`),
    /** A stepper's own button, between ➖ and ➕: its value in short. */
    stepperButton: (label: string, value: string) => `${label} ${value}`,
    /** A stepper's buttons (Q29): one value down or up its list. */
    stepDown: () => '➖',
    stepUp: () => '➕',
    issue: (text: string) => `⚠️ ${text}`,
    /** `game`: the last game's name, once the table has changed to another one (🎮). */
    lastGame: (result: string, game?: string) =>
      game === undefined
        ? t(`上一局：${result}`, `Last game: ${result}`)
        : t(`上一局（${game}）：${result}`, `Last game (${game}): ${result}`),
    /** 誰是臥底's pair on the post-game card, for those who played it (07 §5.5): rate it. */
    rateLine: (words: string) =>
      t(`🔤 上一局的詞：${words}——好玩嗎？`, `🔤 Last game's words: ${words} — any good?`),
    rateUpButton: () => t('👍 好玩', '👍 Good pair'),
    rateDownButton: () => t('👎 不好玩', '👎 Bad pair'),
    rated: (up: boolean) => (up ? t('👍 謝謝評分', '👍 Thanks!') : t('👎 謝謝評分', '👎 Thanks!')),
    unrated: () => t('已取消評分', 'Rating taken back'),
    lastWinners: (names: string) => `🏆 ${names}`,
    lastAborted: () => t('提前結束', 'ended early'),
    waiting: () => t('等房主開始', 'Waiting for the host to start'),
    finishedWaiting: () => t('等房主開下一局', 'Waiting for the host to start the next game'),
    /** How the friends get in, until there are enough of them. */
    invite: (code: string) =>
      t(`朋友直接打 ${code} 就能加入`, `Your friends just send ${code} to join`),
    shareText: (game: string, code: string) =>
      t(`一起來玩「${game}」！桌號 ${code}`, `Join my ${game} table! Code ${code}`),

    // lobby buttons
    settingsButton: () => t('⚙️ 設定', '⚙️ Settings'),
    seatsButton: () => t('🔀 座位', '🔀 Seats'),
    playersButton: () => t('👥 玩家', '👥 Players'),
    startButton: () => t('▶️ 開始遊戲', '▶️ Start'),
    againButton: () => t('🔁 再來一局', '🔁 Play again'),
    copyInviteButton: () => t('📋 複製連結', '📋 Copy link'),
    shareButton: () => t('📤 邀請', '📤 Invite'),
    rulesButton: () => t('📖 規則', '📖 Rules'),
    moreButton: () => t('⋯ 更多', '⋯ More'),
    publicButton: () => t('📣 公開', '📣 Public'),
    privateButton: () => t('🙈 改私人', '🙈 Private'),
    lockButton: () => t('🔒 鎖桌', '🔒 Lock'),
    unlockButton: () => t('🔓 解鎖', '🔓 Unlock'),
    closeButton: () => t('🏁 結束牌桌', '🏁 Close table'),
    leaveButton: () => t('🚪 離開', '🚪 Leave'),
    backButton: () => t('⬅️ 返回', '⬅️ Back'),
    randomButton: () => t('🎲 隨機', '🎲 Random'),
    resetButton: () => t('↩️ 重來', '↩️ Start over'),
    makeHostButton: () => t('👑 設為房主', '👑 Make host'),
    kickButton: () => t('👢 請離開', '👢 Remove'),
    /** `changed`: the table plays another game now (🎮), so "this game" would be the wrong one. */
    historyButton: (changed = false) =>
      changed ? t('📜 上一局紀錄', '📜 Last game’s record') : t('📜 本局紀錄', '📜 Game record'),
    changeGameButton: () => t('🎮 換遊戲', '🎮 Game'),

    // the host's pages, drawn on the host's own lobby card in its place
    /** ⚙️: "⚙️ 狼人殺・9 人", then what the settings come to. */
    settingsMenu: (game: string, count: number) =>
      t(`⚙️ ${game}・${count} 人`, `⚙️ ${game} · ${people(count)}`),
    defaultsButton: () => t('↩️ 恢復預設', '↩️ Defaults'),
    defaultsSet: () => t('↩️ 已恢復預設', '↩️ Back to the defaults'),
    /** ⋯: what is used once an evening. */
    moreMenu: (code: string) => t(`⋯ 更多・桌號 ${code}`, `⋯ More · table ${code}`),
    moreHint: () =>
      t(
        '📣 公開的牌桌不用桌號，誰都能點一下加入。',
        '📣 A public table needs no code: anyone can tap in.',
      ),
    seatsMenu: () =>
      t(
        '🔀 依順時針方向，從任何一人開始，依序點選每一位玩家：',
        '🔀 Tap every player in clockwise order, starting from anyone:',
      ),
    seatsSoFar: (names: string) => t(`已點：${names}`, `So far: ${names}`),
    playersMenu: () => t('👥 選一位玩家：', '👥 Choose a player:'),
    playerMenu: (label: string) => t(`${label}：`, `${label}:`),
    /** A group of settings: the button that opens its page, with its lead's value if it has one ("⏱️ 時限：開 ›"). */
    groupButton: (label: string, value?: string) =>
      `${label}${value === undefined ? '' : t(`：${clip(value)}`, `: ${clip(value)}`)} ›`,
    groupMenu: (label: string, count: number) =>
      t(`${label}・${count} 人`, `${label} · ${people(count)}`),
    /** A typed setting's question (6b: 🎨 自訂主題): the host's next message is its value. */
    typedSettingPrompt: (label: string, max: number, current: string, hint?: string) =>
      t(
        `${label}：直接傳一則訊息給我（${max} 字以內）。\n現在：${current}`,
        `${label}: just send me a message (up to ${max} characters).\nNow: ${current}`,
      ) + (hint ? `\n${hint}` : ''),
    typedSettingInvalid: (max: number) =>
      t(
        `這個不行：請傳 1–${max} 個字的一行文字。`,
        `That won't do: send one line of 1–${max} characters.`,
      ),
    typedSettingSet: (label: string, value: string) =>
      t(
        `✅ ${label}：${value}（牌桌卡片更新了）`,
        `✅ ${label}: ${value} (the table card is updated)`,
      ),
    clearSettingButton: () => t('🗑️ 不用了', '🗑️ Clear it'),

    // --- 🎮 換遊戲: the table plays another game (20261225's 04 §1) --------------------------------------------
    /** The host's 🎮 page: what stays, then a button per game. */
    changeGameMenu: (ai: boolean) =>
      t('🎮 換成哪個遊戲？\n', '🎮 Which game instead?\n') + keeps(ai),
    /** `/new` by the host of an open table: which way? `game`: what it plays now, with its icon. */
    ownTable: (code: string, game: string, ai: boolean) =>
      t(
        `🎮 你的牌桌 ${code} 還開著（${game}）。要換遊戲嗎？\n`,
        `🎮 Your table ${code} is still open (${game}). Change its game?\n`,
      ) + keeps(ai),
    /** …and when it can't change to the game asked for: it plays that one already, or there is no other. */
    ownTableSame: (code: string, game: string) =>
      t(
        `🎮 你的牌桌 ${code} 還開著（${game}）。要結束它、另開一桌嗎？所有人都會離開。`,
        `🎮 Your table ${code} is still open (${game}). Close it and open another? Everyone leaves it.`,
      ),
    changeToButton: (icon: string, game: string) =>
      t(`${icon} 換成${game}`, `${icon} Change to ${game}`),
    closeAndNewButton: () => t('🏁 結束這桌，另開一桌', '🏁 Close it, open another'),
    /** The toast of a change, `game` with its icon. */
    gameNow: (game: string) => t(`🎮 這桌現在玩 ${game}`, `🎮 This table now plays ${game}`),
    /** More people sit than the new game takes: the card says it, and ▶️ waits until it fits. */
    tooMany: (count: number, max: number) =>
      t(`最多 ${max} 人，現在 ${count} 人`, `${max} players at most, ${count} now`),
    /** On the card after a change: seats without a person that left, since the new game takes fewer. */
    goneSpare: (names: string, game: string, max: number) =>
      t(
        `👋 ${names} 離開了：${game}最多 ${max} 人`,
        `👋 ${names} left: ${game} seats ${max} at most`,
      ),
    /** …or AI players it has no player for. */
    goneUnplayed: (names: string, game: string) =>
      t(
        `👋 ${names} 離開了：${game}現在沒有可以接手的 AI 玩家`,
        `👋 ${names} left: ${game} has no AI player to take over right now`,
      ),

    // --- start, rematch, end ---------------------------------------------------------------------------------
    /** The start waits for its content (6b: a custom theme's batch from the local LLMs). */
    preparingLine: () =>
      t(
        '🎲 AI 正在照主題出題，好了就開始（最多 30 秒）…',
        '🎲 The AI is writing words for the theme; the game starts once they are ready (30 s at most)…',
      ),
    preparingWait: () =>
      t(
        '🎲 正在出題，好了就會開始，請稍候',
        '🎲 Writing the words: the game starts once they are ready',
      ),
    /** No pair of the theme to deal this time: the list's instead, said as the game starts. */
    themeMissed: (theme: string) =>
      t(
        `🎨 主題「${theme}」這局沒出成題，改用一般題庫。`,
        `🎨 No words for the theme “${theme}” this time: this game uses the word list.`,
      ),
    gameStarted: (online = false, ai = false) =>
      t(
        '🎲 遊戲開始！先看你的身分卡，看板會釘選在聊天室最上方。\n💡 打字或查紀錄後畫面被擠開了，輸入 /table 就會重新排好。',
        '🎲 The game is on! Read your role card first; the board gets pinned at the top of the chat.\n💡 If typing pushes things apart, /table lines them up again.',
      ) + (online ? `\n${tableCopy(lang).onlineTalk(ai)}` : ''),
    /** The same for a game on a card: nothing gets pinned or pushed apart, and its talk says who reads it. */
    gameStartedOnCard: () =>
      t('🎲 遊戲開始！先看你的身分卡。', '🎲 The game is on! Read your role card first.'),
    /** At an online table typing is table talk (04 §8) — and, with AI seats, the AI service reads it too (20261103's Q69). */
    onlineTalk: (ai = false) =>
      t(
        `💬 打字大家都看得到${ai ? '，AI 也是' : ''}`,
        `💬 Everyone reads what you type${ai ? ', the AI players too' : ''}`,
      ),
    /** Under a game's own words on who reads what is typed (`talkNote`), with AI seats at the table. */
    talkReadByAi: () => t('🤖 AI 也看得到', '🤖 The AI players do too'),
    channelTable: () => '💬',
    /** A relayed message: "💬 3 號 小王：……". */
    talkLine: (label: string, who: string, text: string) =>
      t(`${label} ${who}：${text}`, `${label} ${who}: ${text}`),
    /** The next message of a game's talk, once one is full. */
    talkFurther: () => t('💬 接上一則', '💬 Continued'),
    /** Under a refusal: what was typed, which the bot deleted, for whoever wants to send it again. */
    youTyped: (text: string) => t(`（你打的：${text}）`, `(You typed: ${text})`),
    talkTooFast: () => t('💬 慢一點：每秒最多轉傳一則。', '💬 Slow down: one message a second.'),
    cantTalkNow: () => t('💬 現在不能聊天。', "💬 You can't talk right now."),
    /**
     * Under a reply to something typed during a game (a typed vote, `/history`): the reply lands between the sections
     * and the prompt, and `/table` sends the board, the sections and the buttons again at the bottom.
     */
    tableHint: () =>
      t(
        '💡 輸入 /table，看板、結果和按鈕會重新排到最下面。',
        '💡 Type /table to bring the board, the results and your buttons back to the bottom.',
      ),
    cantStartCount: (count: number, min: number, max: number) =>
      t(
        `還不能開始：需要 ${min}–${max} 人，現在 ${count} 人`,
        `Can't start yet: needs ${min}–${max} players, ${count} now`,
      ),
    cantStartIssue: (issue: string) => t(`還不能開始：${issue}`, `Can't start yet: ${issue}`),
    hostOnly: () => t('只有房主可以這樣做', 'Only the host can do that'),
    notInLobby: () => t('遊戲中不能這樣做', 'Not while a game is on'),
    confirmEndGame: () => t('確定要結束本局嗎？', 'End this game now?'),
    confirmEndButton: () => t('🏁 確定結束', '🏁 End it'),
    confirmCloseTable: () =>
      t('確定要結束牌桌嗎？所有人都會離開。', 'Close the table? Everyone leaves it.'),
    confirmCloseButton: () => t('🏁 確定結束牌桌', '🏁 Close it'),
    confirmLeave: () =>
      t(
        '確定要離開嗎？本局會無法正常進行。',
        'Leave now? The game will not be able to go on normally.',
      ),
    confirmLeaveButton: () => t('🚪 確定離開', '🚪 Leave'),
    cancelButton: () => t('取消', 'Cancel'),
    cancelled: () => t('已取消', 'Cancelled'),

    // --- joining, leaving, closing ---------------------------------------------------------------------------
    /** The host's one buzz while friends join (20261225's Q6): there are enough of them now. */
    enoughPlayers: (count: number) =>
      t(`✅ 有 ${count} 人了，隨時可以開始！`, `✅ ${people(count)}: you can start any time!`),
    leftNotice: (name: string, count: number) =>
      t(`➖ ${name} 離開了（${count} 人）`, `➖ ${name} left (${count} players)`),
    youLeft: (code: string) => t(`👋 你已離開牌桌 ${code}。`, `👋 You left table ${code}.`),
    youWereRemoved: (code: string) =>
      t(`👢 房主請你離開了牌桌 ${code}。`, `👢 The host removed you from table ${code}.`),
    tableClosed: (code: string) =>
      t(`🏁 牌桌 ${code} 已結束，謝謝遊玩！`, `🏁 Table ${code} is closed. Thanks for playing!`),
    tableClosedByAdmin: (code: string) =>
      t(`🛠️ 管理員結束了牌桌 ${code}。`, `🛠️ The admin closed table ${code}.`),
    /** The owner's maintenance mode (/admin pause): before a deploy, between sessions. */
    maintenance: () =>
      t(
        '🛠️ 機器人維護中：暫時不能開新牌桌或開始新的一局，請稍後再試。',
        '🛠️ Under maintenance: no new tables or games for now. Try again soon.',
      ),
    tableIdleClosed: (code: string) =>
      t(
        `⌛ 牌桌 ${code} 閒置太久，已自動結束。`,
        `⌛ Table ${code} sat idle too long and was closed.`,
      ),
    youAreHost: (code: string) =>
      t(`👑 你現在是牌桌 ${code} 的房主。`, `👑 You are now the host of table ${code}.`),
    claimButton: () => t('👑 接手房主', '👑 Take over as host'),
    hostStillHere: (minutes: number) =>
      t(
        `房主 ${minutes} 分鐘內還有動作，不能接手`,
        `The host was active in the last ${minutes} minutes: no taking over`,
      ),
    hostClaimed: (label: string, minutes: number) =>
      t(
        `👑 ${label} 接手了房主：原房主超過 ${minutes} 分鐘沒有動作。`,
        `👑 ${label} took over as host: the host had been quiet for over ${minutes} minutes.`,
      ),
    seatLeftGame: (label: string) => t(`🚪 ${label} 離開了本局。`, `🚪 ${label} left the game.`),
    seatLeftHostHint: (card = false) =>
      t(
        `可以等他回來，或按${where(card)[0]}的 🏁 結束本局。`,
        `You can wait, or end the game with 🏁 ${where(card)[1]}.`,
      ),
    /** A seat left a game that has defaults: it goes on without them (04 §9). */
    seatLeftGoesOn: () =>
      t(
        '輪到他時，遊戲會自動替他套用預設，繼續進行。',
        "When it's their turn, the game gives them its default and goes on.",
      ),
    seatLeftHostEnd: (card = false) =>
      t(
        `房主也可以按${where(card)[0]}的 🏁 結束本局。`,
        `The host can also end the game with 🏁 ${where(card)[1]}.`,
      ),
    /** The host, when the game lets them take a seat that left out of it (Q22: Werewolf). */
    seatLeftHostRemove: (card = false) =>
      t(
        `房主可以按${where(card)[0]}的「🚪 讓他出局」：他就算出局（身分到遊戲結束才公布），遊戲照常進行。`,
        `The host can press "🚪 Take … out" ${where(card)[1]}: they count as out (their role told at the end), and the game goes on.`,
      ),
    removeSeatButton: (label: string) => t(`🚪 讓 ${label} 出局`, `🚪 Take ${label} out`),
    confirmRemove: (label: string) =>
      t(
        `🚪 讓 ${label} 出局？他已經離開牌桌：算作出局，身分到遊戲結束才公布，遊戲照常進行。這不能復原。`,
        `🚪 Take ${label} out? They left the table: they count as out, their role told at the end, and the game goes on. This can't be undone.`,
      ),
    confirmRemoveButton: () => t('🚪 確定出局', '🚪 Take them out'),
    seatUnreachable: (label: string, card = false) =>
      t(
        `📵 ${label} 收不到訊息（可能封鎖了機器人）。可以等待，或按${where(card)[0]}的 🏁 結束本局。`,
        `📵 ${label} can't be reached (blocked the bot?). Wait, or end the game with 🏁 ${where(card)[1]}.`,
      ),

    // --- answers to commands ----------------------------------------------------------------------------------
    notSeated: () =>
      t(
        '你目前不在任何牌桌。朋友開好桌了？直接打桌號就能加入。',
        "You're not at a table. A friend opened one? Just send its code to join.",
      ),
    alreadySeated: (code: string) =>
      t(
        `你已經在牌桌 ${code} 了（/table 查看，/leave 離開）。`,
        `You're already at table ${code} (/table shows it, /leave leaves it).`,
      ),
    tableNotFound: (code: string) =>
      t(`找不到桌號 ${code}，可能已經結束了。`, `No table ${code}; it may have closed.`),
    tableLocked: (code: string) =>
      t(`牌桌 ${code} 已鎖定，不接受新玩家。`, `Table ${code} is locked: no new players.`),
    tablePlaying: (code: string) =>
      t(
        `牌桌 ${code} 正在遊戲中，等這局結束再加入吧。`,
        `Table ${code} is mid-game; join when it ends.`,
      ),
    tableFull: (code: string, max: number) =>
      t(`牌桌 ${code} 已滿（最多 ${max} 人）。`, `Table ${code} is full (${max} players max).`),
    joinUsage: () =>
      t(
        '用法：/join 桌號（例：/join 4821），或直接輸入桌號。',
        'Usage: /join <code> (e.g. /join 4821), or just send the code.',
      ),
    kickUsage: () => t('用法：/kick 座號（例：/kick 3）', 'Usage: /kick <seat> (e.g. /kick 3)'),
    noSuchSeat: (seat: number) => t(`沒有 ${seat} 號。`, `There is no seat #${seat}.`),
    kickSelf: () => t('要離開請用 /leave。', 'To leave yourself, use /leave.'),
    unknownGame: (name: string) =>
      t(`我不認識「${name}」這個遊戲。`, `I don't know a game called "${name}".`),
    noGames: () => t('目前還沒有開放的遊戲，敬請期待！', 'No games are open yet. Coming soon!'),
    /** 🎲 開新桌's page: online or in person, and a button per game. */
    pickGame: () => t('🎲 開新桌：玩哪個？', '🎲 New table: which game?'),
    newTableButton: () => t('🎲 開新桌', '🎲 New table'),
    publicTablesButton: () => t('🌐 公開牌桌', '🌐 Public tables'),
    howToButton: () => t('📖 怎麼玩', '📖 How to play'),
    rulesPick: () => t('📖 要看哪個遊戲的規則？', '📖 Which game’s rules?'),
    publicTables: () =>
      t(
        '🌐 公開的牌桌，點一下加入。\n朋友的牌桌：直接打桌號。',
        '🌐 Public tables: tap one to join.\nA friend’s table: just send its code.',
      ),
    noPublicTables: () =>
      t(
        '🌐 現在沒有公開的牌桌。\n朋友的牌桌：直接打桌號。',
        '🌐 No public tables right now.\nA friend’s table: just send its code.',
      ),
    publicTableButton: (
      icon: string,
      game: string,
      code: string,
      host: string,
      count: number,
      max: number,
    ) =>
      t(
        `${icon} ${game}｜桌號 ${code}｜${host}（${count}/${max} 人）`,
        `${icon} ${game} | table ${code} | ${host} (${count}/${max})`,
      ),
    tableNotPublic: () =>
      t(
        '這桌已經改成私人牌桌了：要向房主拿桌號，再輸入 /join 桌號。',
        'That table is private now: ask the host for its code, then send /join <code>.',
      ),
    nameSet: (name: string) =>
      t(`✅ 你在牌桌上的名字是「${name}」。`, `✅ At tables you are now "${name}".`),
    nameUsage: (current: string) =>
      t(
        `你現在的名字是「${current}」。\n按下面的「✏️ 改名字」再輸入新名字，或直接輸入 /name 新名字，例如 /name 小明`,
        `You are "${current}".\nPress "✏️ Change my name" below and send the new one, or send /name <nickname>, e.g. /name Amy`,
      ),
    renameButton: () => t('✏️ 改名字', '✏️ Change my name'),
    renameAsk: (max: number) =>
      t(
        `✏️ 請直接輸入你的新名字（最多 ${max} 個字：文字、數字、空格）。`,
        `✏️ Send your new name (up to ${max} characters: letters, digits, spaces).`,
      ),
    nameInvalid: (max: number) =>
      t(
        `名字最多 ${max} 個字，只能用文字、數字、空格和 - _ . ·（不能有 / * 或表情符號）。`,
        `A name is up to ${max} characters of letters, digits, spaces and - _ . · (no / * or emoji).`,
      ),
    tableSettings: (line: string) => t(`\n\n這桌的設定 —— ${line}`, `\n\nThis table — ${line}`),
    noGameNow: () =>
      t(
        '現在沒有進行中的遊戲（/table 看牌桌）。',
        'No game is being played right now (/table shows the table).',
      ),
    noHistory: () => t('這桌還沒有玩完任何一局。', 'No game has been played at this table yet.'),

    // --- the runtime ------------------------------------------------------------------------------------------
    /** Under a timed prompt (03 §7): when it closes, and how long it allows. */
    deadline: (clock: string, seconds?: number) =>
      seconds === undefined
        ? t(`⏰ ${clock} 截止`, `⏰ Closes at ${clock}`)
        : t(
            `⏰ 限時 ${duration(seconds, 'zh')}（${clock} 截止）`,
            `⏰ ${duration(seconds, 'en')} to answer (closes at ${clock})`,
          ),
    /** A timed prompt's last seconds (Q30): the line counts down, edited in place. */
    countdown: (left: number, clock: string) =>
      t(`⏳ 剩 ${left} 秒（${clock} 截止）`, `⏳ ${left} s left (closes at ${clock})`),
    remindButton: () => t('🔔 提醒', '🔔 Remind'),
    skipButton: () => t('⏭️ 略過', '⏭️ Skip'),
    confirmSkipButton: () => t('⏭️ 確定略過', '⏭️ Skip now'),
    /** The host's 🔔, answered: how many players' phones it buzzed — never who (04 §9). */
    reminded: (n: number) =>
      n > 0
        ? t(`🔔 已提醒 ${n} 位玩家`, `🔔 Reminded ${n} player${n === 1 ? '' : 's'}`)
        : t('現在沒有要等的人', 'Nobody to wait for now'),
    /** 🔔 while whom the game awaits is a secret (Werewolf's night): no count, whoever is still awaited (F2). */
    remindedSecret: () => t('🔔 已提醒還沒確定的玩家', "🔔 Reminded whoever hasn't confirmed"),
    remindCooldown: () => t('剛提醒過了，等一下再按', 'Just reminded: give them a moment'),
    /** ⏭️ during the game's grace (Werewolf's night, Q21): when it can, and the 🔔 way to get there sooner. */
    skipTooSoon: (seconds: number, bell: number) =>
      t(
        `⏭️ 還不能略過：再等 ${seconds} 秒；或先按 🔔 提醒，${bell} 秒後就能略過。`,
        `⏭️ Not yet: wait ${seconds} s more, or press 🔔 first — ${bell} s later you can skip.`,
      ),
    skipGeneric: () =>
      t(
        '⏭️ 略過還沒行動的玩家？他們會套用這個階段的預設。',
        "⏭️ Skip the players who haven't acted? They get this stage's default.",
      ),
    promptClosed: () => t('⌛ 已結束', '⌛ Closed'),
    /**
     * In person, any refusal whose reason would tell a role (the witch's "wait for the wolves", the guard's "not the
     * same player twice"): the same words for everyone, on a screen a neighbour may glance at (the review before P6,
     * F7). The reason is in the seat's next 👁.
     */
    secretRefusal: () =>
      t('這一下沒有作用：按 👁 看為什麼', "That didn't do anything: tap 👁 to see why"),
    /** That next 👁: the reason, once, then the popup is the role again. */
    secretRefusalPeek: (reason: string) =>
      t(
        `⛔ 剛才那一下：${reason}\n（再按一次 👁 看身分）`,
        `⛔ What you just tapped: ${reason}\n(Tap 👁 again for your role.)`,
      ),
    /** The popup with what this seat knows: no secret is ever in a message's text (S5). */
    peekButton: () => t('👁 看身分', '👁 Show my role'),
    /** The role picture: blurred and protected, deleted again after a few seconds (a tapped spoiler stays open). */
    roleImageButton: () => t('🖼 角色圖', '🖼 Role picture'),
    roleImageCaption: (seconds: number) =>
      t(
        `🖼 你的角色（點一下顯示）｜${seconds} 秒後自動刪除`,
        `🖼 Your role (tap to reveal) | deleted in ${seconds} s`,
      ),
    /** Where it went: under everything, or right above a game's card, which stays the last message. */
    roleImageSent: (seconds: number, aboveCard = false) =>
      aboveCard
        ? t(
            `🖼 角色圖在上一則訊息，${seconds} 秒後刪除`,
            `🖼 Your picture is one message up, gone in ${seconds} s`,
          )
        : t(
            `🖼 角色圖在最下面，${seconds} 秒後刪除`,
            `🖼 Your picture is at the bottom, gone in ${seconds} s`,
          ),
    /** 🖼 once the game is over (the owner's check, 2026-10-13): the roles are out, so the picture stays. */
    roleImageCaptionKept: () => t('🖼 你的角色（點一下顯示）', '🖼 Your role (tap to reveal)'),
    roleImageKept: () => t('🖼 角色圖在最下面', '🖼 Your picture is at the bottom'),
    noRoleImage: () => t('這局沒有角色圖', 'No role picture in this game'),
    /** A finished game's result, alone in the chat until this is pressed (no timer since the owner's check, 2026-10-11). */
    outroButton: () => t('▶️ 看復盤', '▶️ See the review'),
    /** The review's own ▶️: the post-game card comes on it, so the review isn't pushed away (the friends' notes). */
    reviewButton: () => t('▶️ 繼續', '▶️ Continue'),
    reviewHint: () =>
      t(
        '聊完了，按「▶️ 繼續」回到牌桌。',
        'Done talking it over? Press "▶️ Continue" to go back to the table.',
      ),

    // --- a game on a card (20261225's 03) ---------------------------------------------------------------------------
    cardPeekButton: () => t('👁 身分', '👁 Role'),
    cardRecordButton: (open: boolean) => t('📜 紀錄', '📜 Record') + (open ? ' ✓' : ''),
    cardMoreButton: () => '⋯',
    cardSkipButton: () => t('⏭️ 跳過等待', '⏭️ Skip the wait'),
    /** Whom the game waits for: by number, or how many. */
    cardWaits: (seats: readonly number[]) =>
      t(`等 ${seats.join('、')} 號`, `waiting for ${seats.map((s) => `#${s}`).join(', ')}`),
    cardWaitsCount: (count: number) => t(`等 ${count} 人`, `waiting for ${count}`),
    cardClock: (clock: string) => `⏰ ${clock}`,
    cardCountdown: (left: number) => t(`⏳ 剩 ${left} 秒`, `⏳ ${left} s left`),

    /** The last section turns into the game's record and back, in place (no new message as /history sends). */
    recordButton: () => t('📜 本局紀錄', '📜 Game record'),
    recordBackButton: () => t('⬅️ 回到最新結果', '⬅️ Back to the latest'),
    /** A finished game's review turned into its record (📜, Q28) goes back with this. */
    reviewBackButton: () => t('⬅️ 回到復盤', '⬅️ Back to the review'),
    outroHint: () =>
      t(
        '按「▶️ 看復盤」看每個人的身分和經過。',
        'Press "▶️ See the review" for everyone’s role and how it went.',
      ),
    /** A new game's role card, alone in the chat until this is pressed or the intro runs out. */
    introButton: () => t('▶️ 看好了，繼續', '▶️ Got it, go on'),
    introHint: (seconds: number, card = false) =>
      card
        ? t(
            `看好了就按「▶️ 看好了，繼續」；${seconds} 秒後也會自動繼續。`,
            `Press "▶️ Got it, go on" when you are ready; it goes on by itself in ${seconds} s.`,
          )
        : t(
            `看好了就按「▶️ 看好了，繼續」；${seconds} 秒後看板也會自動出現。`,
            `Press "▶️ Got it, go on" when you are ready; the board shows up by itself in ${seconds} s.`,
          ),
    endGameButton: () => t('🏁 結束本局', '🏁 End game'),
    recovered: () =>
      t('🔄 已恢復：機器人剛剛重新啟動，可以繼續玩了。', '🔄 Back: the bot restarted; carry on.'),
    gameEnded: (reason: string) => {
      switch (reason) {
        case 'host_ended':
          return t('🏁 房主結束了本局。', '🏁 The host ended this game.');
        case 'idle':
          return t(
            '⌛ 本局閒置太久，已自動結束。',
            '⌛ This game sat idle too long and was ended.',
          );
        case 'everyone_left':
          return t('🚪 大家都離開了，本局結束。', '🚪 Everyone left; the game is over.');
        default:
          return t('⚙️ 系統更新，本局提前結束。', '⚙️ The bot was updated; this game ended early.');
      }
    },
    gameEndedBoard: () => t('🏁 本局提前結束', '🏁 Ended early'),
    gameMissing: () => t('這局遊戲已經結束了。', 'That game is over.'),

    // --- AI players (N6b): why a move of an AI seat wasn't applied, as its next request's news ----------------------
    aiNotOffered: () =>
      t(
        '這個選項現在不能選：只能選這次列出的選項。',
        "That option isn't offered now: pick one listed this time.",
      ),
    aiNoText: () => t('現在不能打字行動。', "Typed moves aren't read now."),
    aiNoCommand: (name: string) => t(`現在沒有 /${name} 這個指令。`, `There is no /${name} now.`),

    // --- AI players (N6b): the host's 🤖 on the lobby card (20261225's 04 §2) --------------------------------------
    /** One more AI player: the button, and with several to choose from the start of each one's (`about` after it). */
    aiAddButton: () => '🤖 +1',
    /** One AI player fewer: the one who sat down last. */
    aiRemoveButton: () => '🤖 −1',
    /** As many as it takes to be `size` people. */
    aiFillButton: (size: number) => t(`🤖 補到 ${size} 人`, `🤖 Fill to ${size}`),
    aiMenu: () => t('🤖 加哪一種 AI 玩家？', '🤖 Which AI player?'),
    aiOnlineOnly: () =>
      t(
        'AI 玩家只在線上桌：面對面說的話他們聽不到。',
        'AI players play at online tables only: they can’t hear what is said aloud.',
      ),
    aiDown: () =>
      t(
        '⚠️ AI 服務沒回應：AI 玩家先照預設打法出手',
        '⚠️ The AI service isn’t answering: AI players make the default moves for now',
      ),
    aiOff: () => t('AI 玩家暫停中，晚點再試。', 'AI players are switched off for now: try later.'),
    aiCapReached: (max: number) =>
      t(
        `各桌的 AI 玩家已經有 ${max} 位了，晚點再試。`,
        `There are ${max} AI players at the tables already: try later.`,
      ),
    /** The toast of a +1: "🤖 阿狼 入座（6/12）". */
    aiSeated: (name: string, count: number, max: number) =>
      t(`${name} 入座（${count}/${max}）`, `${name} sits down (${count}/${max})`),
    /** …of a −1: "🤖 阿狼 離開了（5/12）". */
    aiLeft: (name: string, count: number, max: number) =>
      t(`${name} 離開了（${count}/${max}）`, `${name} left (${count}/${max})`),
    /** …and of 補到 N 人, for `added` of them. */
    aiFilled: (added: number, count: number, max: number) =>
      t(
        `🤖 ${added} 位 AI 入座（${count}/${max}）`,
        `🤖 ${added} AI player${added === 1 ? '' : 's'} sat down (${count}/${max})`,
      ),

    // --- the owner's dev tools (16, dev only: 🎭 a pinned role, 矛盾 in Werewolf, 🔮 透視) -----------------------
    devButton: () => t('🧪 開發工具', '🧪 Dev tools'),
    /** What the owner's lobby card says is set: "🧪 開發：你會拿到 女巫｜🛡️ 開局：盾｜🔮 透視". */
    devLine: (parts: string[]) => t('🧪 開發：', '🧪 Dev: ') + parts.join(t('｜', ' · ')),
    devPinPart: (name: string, inPlay: boolean) =>
      inPlay
        ? t(`你會拿到 ${name}`, `you get ${name}`)
        : t(`你會拿到 ${name}（這局沒有：隨機發）`, `you get ${name} (not in this deal: random)`),
    devStancePart: (stance: DevStance) =>
      stance === 'shield'
        ? t('🛡️ 開局：盾', '🛡️ shield from the start')
        : t('🔱 開局：矛', '🔱 spear from the start'),
    devSightPart: () => t('🔮 透視', '🔮 god view'),
    /**
     * The dev menu on the owner's card, one line a part: 🎭 when the game takes a pinned role (`roles` to pick from, at
     * `count` players), 矛盾 when it has one, 🔮 when it can show roles.
     */
    devMenu: (pins: boolean, stance: boolean, sight: boolean, count: number, roles: number) =>
      [
        t(
          '🧪 開發工具（只有你看得到，正式版沒有）',
          '🧪 Dev tools (only you see them; never in prod)',
        ),
        ...(pins
          ? [
              roles > 0
                ? t(
                    `🎭 點一個角色，之後每局都發給你（${count} 人的牌）。`,
                    `🎭 Tap a role: every deal gives it to you (at ${count} players).`,
                  )
                : t(
                    `🎭 這些設定在 ${count} 人發不出牌。`,
                    `🎭 These settings deal nothing at ${count} players.`,
                  ),
            ]
          : []),
        ...(stance
          ? [
              t(
                '🔱 矛＝假玩家都衝著你來；🛡️ 盾＝別人選不到你。',
                '🔱 Spear: the fakes come for you. 🛡️ Shield: nobody can pick you.',
              ),
            ]
          : []),
        ...(sight
          ? [
              t(
                '🔮 透視＝看板列出假玩家的身分。',
                '🔮 God view: your board lists the fakes’ roles.',
              ),
            ]
          : []),
      ].join('\n'),
    /** 🎲 one fake player, or as many as it takes to be `size` people. */
    devFakeButton: () => t('🎲 假玩家 +1', '🎲 Fake +1'),
    devFillButton: (size: number) => t(`🎲 補到 ${size} 人`, `🎲 Fill to ${size}`),
    devRandomButton: () => t('🎲 隨機', '🎲 Random'),
    /** One of the 矛盾 buttons — on 🧪's menu and on the owner's board: 🔱 矛, 🛡️ 盾, 關. */
    devStanceButton: (stance: DevStance | null) =>
      stance === 'shield'
        ? t('🛡️ 盾', '🛡️ Shield')
        : stance === 'spear'
          ? t('🔱 矛', '🔱 Spear')
          : t('關', 'Off'),
    /** The board's 矛盾 pressed, or `/dev shield` / `/dev spear` during a game. */
    devStanceNow: (stance: DevStance | null) =>
      stance === 'shield'
        ? t('🛡️ 盾：別人選不到你', '🛡️ Shield: nobody else can pick you')
        : stance === 'spear'
          ? t('🔱 矛：假玩家都衝著你來', '🔱 Spear: the fake players all come for you')
          : t('矛盾關了：和大家一樣', 'Spear and shield off: like everyone else'),
    /** `/dev shield` / `/dev spear` in a lobby: what the next games start with. */
    devStancePref: (stance: DevStance | null) =>
      stance === 'shield'
        ? t(
            '🛡️ 盾：之後每局開局就開著，遊戲中用看板上的按鈕隨時換。',
            '🛡️ Shield: on from the start of every game from now on; your board’s buttons switch it.',
          )
        : stance === 'spear'
          ? t(
              '🔱 矛：之後每局開局就開著，遊戲中用看板上的按鈕隨時換。',
              '🔱 Spear: on from the start of every game from now on; your board’s buttons switch it.',
            )
          : t('矛盾：關。之後的遊戲照常。', 'Spear and shield: off. Games play as usual.'),
    devNoStance: (game: string) =>
      t(`${game}沒有矛盾（只有狼人殺有）。`, `${game} has no spear or shield (Werewolf only).`),
    devSightButton: (on: boolean) =>
      on ? t('🔮 透視：開', '🔮 God view: on') : t('🔮 透視：關', '🔮 God view: off'),
    /** 🔮 turned on or off (`/dev god`, 🧪's menu). */
    devSightNow: (on: boolean) =>
      on
        ? t(
            '🔮 透視：開。遊戲中你的看板會列出假玩家的身分。',
            '🔮 God view: on. Your board lists the fake players’ roles during a game.',
          )
        : t('🔮 透視：關。', '🔮 God view: off.'),
    devNoSight: (game: string) => t(`${game}沒有身分可以透視。`, `${game} has no roles to see.`),
    /** The owner's board with 🔮 on: a title, then a line per role. */
    devSightTitle: () => t('🔮 透視（假玩家）', '🔮 God view (fake players)'),
    /** One role's seats; `💀` marks a seat out of the game. */
    devSightLine: (role: string, seats: string[]) =>
      t(`${role}：${seats.join('、')}`, `${role}: ${seats.join(', ')}`),
    devNoRoles: (game: string) => t(`${game}沒有可以指定的角色。`, `${game} has no roles to pin.`),
    devGameOver: () => t('這局已經結束了。', 'This game is over.'),
    /** `/dev role 女巫`: the pin, for the next deal (this one, if the table is still in its lobby). */
    devRolePinned: (name: string, game: string, playing: boolean) =>
      t(
        `🎭 ${game}：${playing ? '下一局起' : '開局時'}你會拿到 ${name}（/dev role off 改回隨機）。`,
        `🎭 ${game}: ${playing ? 'from the next game' : 'when it starts'} you get ${name} (/dev role off for random).`,
      ),
    devRoleRandom: (game: string) =>
      t(`🎲 ${game}：角色改回隨機發。`, `🎲 ${game}: roles are dealt at random again.`),
    /** `/dev role` alone: the pin, and what this deal could give. */
    /** `pinned`: what the card says of the pin (`devPinPart`); undefined: random. */
    devRoleNow: (game: string, pinned: string | undefined, roles: string) =>
      t(
        `🎭 ${game}：${pinned ?? '隨機發'}。可以選：${roles}。\n` +
          '/dev role <角色> 指定，/dev role off 改回隨機；牌桌訊息的「🧪 開發工具」也可以選。',
        `🎭 ${game}: ${pinned ?? 'dealt at random'}. You can pick: ${roles}.\n` +
          '/dev role <role> to pin one, /dev role off for random — or 🧪 Dev tools on the table’s card.',
      ),
    devRoleUnknown: (name: string, roles: string) =>
      t(
        `這局沒有「${name}」。可以選：${roles}`,
        `No “${name}” in this deal. You can pick: ${roles}`,
      ),
  };
}

export type TableCopy = ReturnType<typeof tableCopy>;
