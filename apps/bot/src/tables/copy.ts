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

/**
 * The tables' and the game framework's own copy (04): the lobby card and its menus, joining and leaving, host
 * actions, and what the runtime says around a game. Plain text, seat first then the name (04 §13). The bot-level
 * strings (/start, /help, menus, the invite gate) stay in `copy/i18n.ts`; each game's copy is in its package.
 */
export function tableCopy(lang: Lang) {
  const t = pick(lang);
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
    mode: (mode: Mode) => (mode === 'online' ? t('線上', 'online') : t('面對面', 'in person')),

    // --- the lobby card (04 §4) --------------------------------------------------------------------------------
    title: (icon: string, game: string, code: string) =>
      `${icon} ${game}｜${t('桌號', 'table')} ${code}`,
    hostAndMode: (host: string, mode: Mode) =>
      t(`房主：${host}　模式：`, `Host: ${host} · mode: `) +
      (mode === 'online' ? t('線上', 'online') : t('面對面', 'in person')),
    players: (count: number, min: number, max: number) =>
      t(`玩家 ${count} 人（需要 ${min}–${max} 人）`, `Players: ${count} (needs ${min}–${max})`),
    you: () => t('（你）', ' (you)'),
    settingsLine: (parts: string[]) => t('設定：', 'Settings: ') + parts.join(t('｜', ' · ')),
    setting: (label: string, value: string) => t(`${label} ${value}`, `${label}: ${value}`),
    /** A line of the host's ⚙️ menu: tapping it moves to the next value. */
    settingButton: (label: string, value: string) => t(`${label}：${value}`, `${label}: ${value}`),
    /** A stepper's buttons (Q29): one value down or up its list. */
    stepDown: () => '➖',
    stepUp: () => '➕',
    issue: (text: string) => `⚠️ ${text}`,
    locked: () => t('🔒 已鎖桌：不接受新玩家', '🔒 Locked: no new players'),
    publicTable: () =>
      t(
        '📣 公開牌桌：別人只要輸入 /join 就看得到、點一下就能加入',
        '📣 Public: anyone who sends /join sees this table and can join with a tap',
      ),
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
    waiting: (seat: number) =>
      t(`你是 ${seat} 號。等待房主開始…`, `You are seat #${seat}. Waiting for the host to start…`),
    finishedWaiting: () =>
      t(
        '等房主決定：再來一局、換遊戲，或結束牌桌。',
        'Waiting for the host: another round, another game, or close the table.',
      ),
    invite: (code: string) =>
      t(
        `邀請朋友：輸入 /join ${code}，或把邀請連結傳給他們。`,
        `Invite friends: they send /join ${code}, or open the invite link.`,
      ),
    shareText: (game: string, code: string) =>
      t(`一起來玩「${game}」！桌號 ${code}`, `Join my ${game} table! Code ${code}`),

    // lobby buttons
    settingsButton: () => t('⚙️ 設定', '⚙️ Settings'),
    seatsButton: () => t('🔀 座位', '🔀 Seats'),
    playersButton: () => t('👥 玩家', '👥 Players'),
    startButton: (count: number) => t(`▶️ 開始遊戲（${count} 人）`, `▶️ Start (${count} players)`),
    againButton: (count: number) => t(`🔁 再來一局（${count} 人）`, `🔁 Play again (${count})`),
    copyInviteButton: () => t('📋 複製邀請連結', '📋 Copy invite link'),
    shareButton: () => t('📤 分享', '📤 Share'),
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
    changeGameButton: () => t('🎮 換遊戲', '🎮 Change game'),

    // the host's menus, drawn on the host's own lobby card
    settingsMenu: () => t('⚙️ 點一下切換設定：', '⚙️ Tap a setting to change it:'),
    modeSetting: (mode: Mode) =>
      t('模式：', 'Mode: ') + (mode === 'online' ? t('線上', 'online') : t('面對面', 'in person')),
    modeNote: () =>
      t(
        '（切換模式：你改過的設定會保留，其他的換成該模式的預設）',
        "(switching the mode keeps what you changed; the rest takes that mode's defaults)",
      ),
    seatsMenu: () =>
      t(
        '🔀 依順時針方向，從任何一人開始，依序點選每一位玩家：',
        '🔀 Tap every player in clockwise order, starting from anyone:',
      ),
    seatsSoFar: (names: string) => t(`已點：${names}`, `So far: ${names}`),
    playersMenu: () => t('👥 選一位玩家：', '👥 Choose a player:'),
    playerMenu: (label: string) => t(`${label}：`, `${label}:`),
    /** A group of settings (Avalon's 🎭 選擇角色): the button that opens it, and its menu's heading. */
    groupButton: (label: string) => `${label} ›`,
    groupMenu: (label: string) => t(`${label}：點一下切換`, `${label}: tap one to change it`),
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
    gameStarted: (online = false) =>
      t(
        '🎲 遊戲開始！先看你的身分卡，看板會釘選在聊天室最上方。\n💡 打字或查紀錄後畫面被擠開了，輸入 /table 就會重新排好。',
        '🎲 The game is on! Read your role card first; the board gets pinned at the top of the chat.\n💡 If typing pushes things apart, /table lines them up again.',
      ) + (online ? `\n${tableCopy(lang).onlineTalk()}` : ''),
    /** At an online table (04 §8): typing here is table talk. */
    onlineTalk: () =>
      t(
        '💬 線上牌桌：在這裡打的字會轉給同桌的人（能開語音更好）。',
        '💬 Online table: what you type here goes to the others (a voice call is even better).',
      ),
    channelTable: () => '💬',
    /** A relayed message: "💬 3 號 小王：……". */
    talkLine: (label: string, who: string, text: string) =>
      t(`${label} ${who}：${text}`, `${label} ${who}: ${text}`),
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
    joinedNotice: (name: string, count: number) =>
      t(`➕ ${name} 加入了（${count} 人）`, `➕ ${name} joined (${count} players)`),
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
    seatLeftHostHint: () =>
      t(
        '可以等他回來，或按看板上的 🏁 結束本局。',
        'You can wait, or end the game with 🏁 on the board.',
      ),
    /** A seat left a game that has defaults: it goes on without them (04 §9). */
    seatLeftGoesOn: () =>
      t(
        '輪到他時，遊戲會自動替他套用預設，繼續進行。',
        "When it's their turn, the game gives them its default and goes on.",
      ),
    seatLeftHostEnd: () =>
      t(
        '房主也可以按看板上的 🏁 結束本局。',
        'The host can also end the game with 🏁 on the board.',
      ),
    /** The host, when the game lets them take a seat that left out of it (Q22: Werewolf). */
    seatLeftHostRemove: () =>
      t(
        '房主可以按看板上的「🚪 讓他出局」：他就算出局（身分到遊戲結束才公布），遊戲照常進行。',
        'The host can press "🚪 Take … out" on the board: they count as out (their role told at the end), and the game goes on.',
      ),
    removeSeatButton: (label: string) => t(`🚪 讓 ${label} 出局`, `🚪 Take ${label} out`),
    confirmRemove: (label: string) =>
      t(
        `🚪 讓 ${label} 出局？他已經離開牌桌：算作出局，身分到遊戲結束才公布，遊戲照常進行。這不能復原。`,
        `🚪 Take ${label} out? They left the table: they count as out, their role told at the end, and the game goes on. This can't be undone.`,
      ),
    confirmRemoveButton: () => t('🚪 確定出局', '🚪 Take them out'),
    seatUnreachable: (label: string) =>
      t(
        `📵 ${label} 收不到訊息（可能封鎖了機器人）。可以等待，或按看板上的 🏁 結束本局。`,
        `📵 ${label} can't be reached (blocked the bot?). Wait, or end the game with 🏁 on the board.`,
      ),

    // --- answers to commands ----------------------------------------------------------------------------------
    notSeated: () =>
      t(
        '你目前不在任何牌桌。用 /new 開新牌桌，或用 /join 桌號 加入朋友的牌桌。',
        "You're not at a table. Open one with /new, or join a friend's with /join <code>.",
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
    pickGame: () => t('要玩哪個遊戲？', 'Which game?'),
    rulesPick: () => t('📖 要看哪個遊戲的規則？', '📖 Which game’s rules?'),
    publicTables: () =>
      t(
        '📣 公開的牌桌（點一下加入）：\n私人牌桌要輸入桌號：/join 4821，或直接傳桌號。',
        '📣 Public tables (tap one to join):\nA private table needs its code: /join 4821, or just send the code.',
      ),
    noPublicTables: () =>
      t(
        '現在沒有公開的牌桌。\n私人牌桌要輸入桌號：/join 4821，或直接傳桌號；也可以 /new 自己開一桌。',
        'No public tables right now.\nA private table needs its code: /join 4821, or just send the code; or /new opens one.',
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
    roleImageSent: (seconds: number) =>
      t(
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
    introHint: (seconds: number) =>
      t(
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

    // --- AI players (N6b): the host's 🤖 menu on the lobby card (04 §10) -------------------------------------------
    aiButton: () => t('🤖 AI 玩家', '🤖 AI players'),
    aiMenu: () =>
      t(
        '🤖 AI 玩家：按一下就有一位入座。他們只看得到自己座位看得到的，也會讀這桌的聊天；要請走就到 👥 玩家。',
        '🤖 AI players: tap to seat one. Each sees only what its seat sees, and reads the table’s chat; remove one under 👥 Players.',
      ),
    /** A profile's +1: its line for the lobby (`about`). */
    aiAddButton: (about: string) => `🤖 +1 ${about}`,
    aiFakeButton: () => t('🎲 假玩家（測試）+1', '🎲 Fake player (test) +1'),
    aiNone: () =>
      t('這個遊戲現在沒有 AI 玩家可以加。', 'There are no AI players for this game right now.'),
    aiOnlineOnly: () =>
      t(
        'AI 玩家只在線上桌：面對面說的話他們聽不到。',
        'AI players play at online tables only: they can’t hear what is said aloud.',
      ),
    aiDown: () =>
      t(
        '⚠️ AI 服務暫時沒回應：現在入座的 AI 玩家會先照預設打法出手。',
        '⚠️ The AI service isn’t answering: AI players seated now play the default moves until it is back.',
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
    /** On the lobby card while AI seats sit (Q69). */
    aiReadsTalk: () => t('🤖 AI 玩家會讀這桌的聊天。', '🤖 AI players read this table’s chat.'),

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
                    `🎭 指定角色：點一個，之後每局開始都發給你，直到選 🎲 隨機。這局的角色（${count} 人）：`,
                    `🎭 Pin a role: tap one and every game dealt from now on gives it to you, until 🎲 Random. This deal’s roles (${count} players):`,
                  )
                : t(
                    `🎭 指定角色：這些設定在 ${count} 人發不出牌，先改設定或人數。`,
                    `🎭 Pin a role: these settings deal nothing at ${count} players; change them or the count first.`,
                  ),
            ]
          : []),
        ...(stance
          ? [
              t(
                '🔱🛡️ 矛盾（一次一個，每局開局就開著，遊戲中用看板上的按鈕隨時換）：🔱 矛＝假玩家的刀、毒、票、槍、決鬥和警徽都衝著你來（守衛和解藥不救你），用來測試獵人、狼王這些死了才發動的角色；🛡️ 盾＝別人的刀、毒、放逐票、開槍和決鬥都選不到你。',
                '🔱🛡️ Spear and shield (one at a time, on from the start of every game; switch any time with your board’s buttons): 🔱 Spear = the fake players’ kill, poison, votes, shots, duels and badge all go to you (the guard and the antidote never save you) — to test the hunter, the wolf king and every role that acts when it dies; 🛡️ Shield = nobody else’s kill, poison, exile vote, shot or duel can pick you.',
              ),
            ]
          : []),
        ...(sight
          ? [
              t(
                '🔮 透視：開著的話，遊戲中你的看板會列出每個假玩家的身分（真人的不列）。',
                '🔮 God view: when on, your board lists every fake player’s role during a game (not real players’).',
              ),
            ]
          : []),
      ].join('\n'),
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
