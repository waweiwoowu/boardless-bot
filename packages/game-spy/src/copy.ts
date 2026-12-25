import {pick, type Issue, type Lang, type Rejection} from '@boardless/engine';
import {MAX_PLAYERS, MIN_PLAYERS, type RoleId, type Team} from './roles.js';
import {CATEGORIES, spiesOf, type SpySettings} from './settings.js';

/**
 * 誰是臥底's words, 繁體中文 and English (03 §11): role, side and category names, the settings menu, refusals and
 * /rules. The words of a pair are zh-TW only (Q25): an English client still gets Chinese words.
 */

const ROLE_NAMES: Readonly<Record<RoleId, readonly [string, string]>> = {
  civilian: ['平民', 'Civilian'],
  spy: ['臥底', 'Spy'],
  blank: ['白板', 'Blank'],
};

export function roleName(role: RoleId, lang: Lang): string {
  const [zh, en] = ROLE_NAMES[role];
  return pick(lang)(zh, en);
}

/** The role's mark on the board and in the records: 🙂 平民, 🕵️ 臥底, ⬜ 白板. */
export function roleMark(role: RoleId): string {
  return role === 'spy' ? '🕵️' : role === 'blank' ? '⬜' : '🙂';
}

export function teamName(team: Team, lang: Lang): string {
  return team === 'civilians'
    ? pick(lang)('平民方', 'the civilians')
    : pick(lang)('臥底方', 'the spies');
}

const CATEGORY_NAMES: Readonly<Record<(typeof CATEGORIES)[number], readonly [string, string]>> = {
  food: ['食物', 'Food'],
  drink: ['飲料', 'Drinks'],
  produce: ['蔬果', 'Fruit & veg'],
  snack: ['零食甜點', 'Snacks & sweets'],
  animal: ['動物', 'Animals'],
  home: ['居家用品', 'Around the house'],
  place: ['地點', 'Places'],
  transport: ['交通', 'Getting around'],
  job: ['職業', 'Jobs'],
  sport: ['運動休閒', 'Sports & pastimes'],
  body: ['身體', 'The body'],
  school: ['學校辦公', 'School & office'],
  nature: ['自然天氣', 'Nature & weather'],
  tech: ['3C 科技', 'Tech'],
  festival: ['節日文化', 'Festivals & customs'],
  clothing: ['穿搭', 'Clothes'],
};

/** A category's name: one of the list's, or the id itself for one another build knows. */
export function categoryName(id: string, lang: Lang): string {
  const names = CATEGORY_NAMES[id as (typeof CATEGORIES)[number]];
  return names ? pick(lang)(...names) : id;
}

export function difficultyName(level: string, lang: Lang): string {
  const t = pick(lang);
  switch (level) {
    case 'easy':
      return t('簡單', 'easy');
    case 'medium':
      return t('普通', 'medium');
    case 'hard':
      return t('困難', 'hard');
    default:
      return t('不限', 'any');
  }
}

/** "6 人・1 位臥底・沒有白板": the composition, as the lobby, the role card and the board say it. */
export function compositionLine(
  players: number,
  spies: number,
  blank: boolean,
  lang: Lang,
): string {
  const t = pick(lang);
  return [
    t(`${players} 人`, `${players} players`),
    t(`${spies} 位臥底`, `${spies} ${spies === 1 ? 'spy' : 'spies'}`),
    blank ? t('1 位白板', '1 blank') : t('沒有白板', 'no blank'),
  ].join(t('・', ' · '));
}

/** A stage's time limit: its duration, or 不限時 for 0 (Q29). `short`: for a stepper's button, `1:30` or 不限. */
export function limit(seconds: number, lang: Lang, short = false): string {
  const t = pick(lang);
  if (seconds === 0) return short ? t('不限', 'off') : t('不限時', 'no limit');
  return short && seconds > 60 && seconds % 60 > 0
    ? `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`
    : duration(seconds, lang);
}

export function duration(seconds: number, lang: Lang): string {
  const t = pick(lang);
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  if (m === 0) return t(`${s} 秒`, `${s} s`);
  if (s === 0) return t(`${m} 分`, `${m} min`);
  return t(`${m} 分 ${s} 秒`, `${m} min ${s} s`);
}

/** The end condition in a few words. */
export function endAtText(endAt: SpySettings['endAt'], lang: Lang): string {
  return endAt === 'parity'
    ? pick(lang)(
        '臥底方和平民一樣多時臥底方勝',
        'the spies win once they are as many as the civilians',
      )
    : pick(lang)('只剩 3 人時臥底方還在就勝', 'the spies win if one of them is in when 3 are left');
}

/**
 * What the settings come to at this many players (20261225's 04 §2), in one line: who is dealt what, and the words when
 * the host chose some — "1 位臥底・飲料題". The words are Chinese for everyone, which an English reader is told.
 */
export function lobbyLines(settings: SpySettings, players: number, lang: Lang): string[] {
  const t = pick(lang);
  // Before four have joined, the four-player deal: what the table would play.
  const count = Math.min(MAX_PLAYERS, Math.max(MIN_PLAYERS, players));
  const spies = spiesOf(settings, count);
  const parts = [
    t(`${spies} 位臥底`, `${spies} ${spies === 1 ? 'spy' : 'spies'}`),
    ...(settings.blank ? [t('1 位白板', '1 blank')] : []),
    ...(settings.theme !== null
      ? [t(`主題「${settings.theme}」`, `theme “${settings.theme}”`)]
      : settings.category !== 'any'
        ? [t(`${categoryName(settings.category, 'zh')}題`, categoryName(settings.category, 'en'))]
        : []),
    ...(settings.difficulty !== 'any'
      ? [
          t(
            `${difficultyName(settings.difficulty, 'zh')}難度`,
            difficultyName(settings.difficulty, 'en'),
          ),
        ]
      : []),
    ...(lang === 'en' ? ['words in Chinese'] : []),
  ];
  return [
    (count === players ? '' : t(`${count} 人時：`, `At ${count} players: `)) +
      parts.join(t('・', ' · ')),
  ];
}

// --- the host's ⚙️ menu ---------------------------------------------------------------------------------------

export function settingLabel(key: string, lang: Lang): string {
  const t = pick(lang);
  switch (key) {
    case 'spies':
      return t('🕵️ 臥底', '🕵️ Spies');
    case 'blank':
      return t('⬜ 白板', '⬜ Blank');
    case 'words':
      return t('題目', 'Words');
    case 'category':
      return t('類別', 'Category');
    case 'difficulty':
      return t('難度', 'Difficulty');
    case 'houserules':
      return t('📜 規則細節', '📜 Finer rules');
    case 'reveal':
      return t('出局公布身分', 'Out: side told');
    case 'endAt':
      return t('臥底獲勝', 'The spies win');
    case 'blankGuess':
      return t('白板出局猜詞', 'The blank guesses');
    case 'exileTie':
      return t('平票', 'A tied vote');
    case 'order':
      return t('每輪發言', 'Each round starts');
    case 'timers':
      return t('⏱️ 時限', '⏱️ Timers');
    case 'timerset':
      return t('⏱️ 時限', '⏱️ Timers');
    case 'describeSeconds':
      return t('描述', 'Describe');
    case 'voteSeconds':
      return t('投票', 'Vote');
    case 'guessSeconds':
      return t('白板猜詞', 'The guess');
    case 'theme':
      return t('🎨 自訂主題', '🎨 Custom theme');
    default:
      return key;
  }
}

export function settingValue(key: string, value: unknown, lang: Lang, short = false): string {
  const t = pick(lang);
  switch (key) {
    case 'spies':
      return value === 0 ? t('依人數', 'by count') : t(`${value} 位`, String(value));
    case 'blank':
      return value ? t('有', 'in') : t('無', 'out');
    case 'category':
      return value === 'any' || typeof value !== 'string'
        ? t('隨機', 'any')
        : categoryName(value, lang);
    case 'difficulty':
      return typeof value === 'string' ? difficultyName(value, lang) : String(value);
    case 'reveal':
      return value ? t('公布', 'told') : t('不公布', 'hidden');
    case 'endAt':
      return value === 'parity' ? t('人數一樣多', 'at parity') : t('剩 3 人', 'at 3 left');
    case 'blankGuess':
      return value ? t('可以', 'allowed') : t('不行', 'no');
    case 'exileTie':
      return value === 'none' ? t('沒人出局', 'nobody out') : t('PK 一次', 'one PK');
    case 'order':
      return value === 'next' ? t('接著輪', 'in turn') : t('隨機', 'at random');
    case 'timers':
      return value ? t('開', 'on') : t('關', 'off');
    case 'describeSeconds':
    case 'voteSeconds':
    case 'guessSeconds':
      return typeof value === 'number' ? limit(value, lang, short) : String(value);
    case 'theme':
      return typeof value === 'string' && value !== '' ? value : t('無', 'none');
    default:
      return String(value);
  }
}

/** What to type for 🎨 自訂主題 (P6b): examples of a theme. */
export function settingHint(key: string, lang: Lang): string | undefined {
  return key === 'theme'
    ? pick(lang)(
        '例如：京都旅行、哈利波特、我們公司、夜市小吃——AI 會用它出題',
        'e.g. a trip to Kyoto, Harry Potter, our office, night-market food — the AI writes words for it',
      )
    : undefined;
}

export function issueText(issue: Issue, lang: Lang): string {
  const t = pick(lang);
  const p = issue.params ?? {};
  switch (issue.code) {
    case 'too_many_spies': {
      const against = Number(p.spies) + Number(p.blank);
      return t(
        `${p.players} 人放 ${p.spies} 位臥底${Number(p.blank) > 0 ? '和白板' : ''}，平民要比臥底方多：少放一些`,
        `${p.players} players with ${against} against the civilians: they must outnumber them — fewer spies`,
      );
    }
    case 'guess_needs_reveal':
      return t(
        '白板猜詞要開「出局公布身分」（一猜大家就知道誰是白板）',
        'The blank’s guess needs "Out: side told" (guessing shows who the blank was anyway)',
      );
    default:
      return issue.code;
  }
}

/** A refusal as a popup (≤ 200 characters). */
export function rejectionText(rejection: Rejection, lang: Lang): string {
  const t = pick(lang);
  const p = rejection.params ?? {};
  switch (rejection.rejected) {
    case 'game_over':
      return t('遊戲已經結束了', 'The game is over');
    case 'not_a_seat':
      return t('你不在這局遊戲裡', "You're not in this game");
    case 'out':
      return t('你已經出局了', "You're out of the game");
    case 'not_speaker':
      return t('還沒輪到你描述', "It isn't your turn to describe");
    case 'empty':
      return t('沒有字：打一句話再送出', 'Nothing there: type a sentence and send it');
    case 'too_long':
      return t(
        `一句話就好（最多 ${p.max} 個字）`,
        `One sentence will do (${p.max} characters at most)`,
      );
    case 'has_word':
      return t(
        '描述不能包含你的詞：換個說法再送出',
        'Your description says your word: say it another way',
      );
    case 'not_voter':
      return t('你這一輪不能投票', "You don't vote in this round");
    case 'vote_self':
      return t('不能投給自己', "You can't vote for yourself");
    case 'vote_target':
      return t(`不能投給 ${p.seat} 號`, `You can't vote for #${p.seat}`);
    case 'vote_confirmed':
      return t('你已經確定了，等大家投完', 'Your vote is confirmed: wait for the others');
    case 'no_pick':
      return t(
        '先點一位玩家（或 🙅），再按 ✅ 確定',
        'Tap a player (or 🙅) first, then ✅ Confirm',
      );
    case 'not_your_turn':
      return t('現在不是你的時間', "It isn't your moment");
    case 'wrong_stage':
    case 'stale':
      return t('這一步已經過去了', 'That step is over');
    default:
      return t('現在不能這樣做', "You can't do that now");
  }
}

// --- /rules ---------------------------------------------------------------------------------------------------

export function rulesText(lang: Lang): string {
  return pick(lang)(
    '🕵️ 誰是臥底（4–12 人）\n' +
      '每個人拿到一個詞：大部分人（平民）拿到同一個，少數人（臥底）拿到相近但不同的詞，也可以加一位沒有詞的白板。除了白板，沒有人知道自己是平民還是臥底。\n\n' +
      '每一輪：\n' +
      '• 從隨機一位開始順時針，每個人用一句話描述自己的詞，不能說出詞本身（第一輪不會從白板開始）。面對面時用說的，說完按「✅ 說完了」；線上時直接打字送出，機器人轉給大家（包含你的詞會被退回）。\n' +
      '• 描述完，大家投票：點一位你覺得是臥底的人（不能投自己），或按「🙅 棄票」，再按「✅ 確定」；確定前都可以改。大家都確定了才公布。\n' +
      '• 票最多的人出局，公布他是平民、臥底還是白板（本桌規則可以不公布）。平票就讓平票的人再描述一次、其他人再投一次（PK）；再平票就沒人出局。\n\n' +
      '勝利：臥底和白板全部出局，平民勝。只剩 3 人時臥底或白板還在，臥底方勝（本桌規則也可以改成：臥底方和平民一樣多時就勝）。白板和臥底同一邊。\n' +
      '白板猜詞（本桌規則，預設關）：白板被投出時可以猜平民的詞，猜中臥底方直接獲勝。\n\n' +
      '你的詞在「👁 看身分」裡（跳出的小視窗，按確定就關掉）；/role 再看一次，/table 把牌桌叫回最下面。\n' +
      '詞語來自機器人的題庫（只有中文）；結束後可以在牌桌訊息上給這組詞 👍 或 👎。',
    "🕵️ Who's the Spy (4–12 players)\n" +
      'Everyone gets a word: most players (the civilians) the same one, a few (the spies) a word close to it — and ' +
      'there may be one blank, with no word. Only the blank knows what it is: nobody else knows which side they are on.\n\n' +
      'Each round:\n' +
      '• From a random player, clockwise, everyone describes their word in one sentence, without saying it (round 1 ' +
      'never starts with the blank). In person you say it out loud and tap "✅ Done"; online you type it and the bot ' +
      'passes it on (a description with your word in it comes back).\n' +
      '• Then everyone votes: tap who you think is a spy (not yourself), or "🙅 Abstain", then "✅ Confirm"; it can ' +
      'change until you confirm. The votes are shown once everyone has confirmed.\n' +
      '• The most voted is out, and the table is told whether they were a civilian, a spy or the blank (a house rule ' +
      'can keep it hidden). A tie: the tied describe again and the others vote again (a PK); another tie and nobody is out.\n\n' +
      'Winning: every spy and the blank out, and the civilians win. With 3 players left and a spy or the blank among ' +
      'them, the spies win (a house rule: once they are as many as the civilians). The blank is on the spies’ side.\n' +
      'The blank’s guess (a house rule, off by default): voted out, the blank may guess the civilians’ word; right, ' +
      'and the spies win at once.\n\n' +
      'Your word is in "👁 Show my role" (a popup that closes on OK); /role shows your card again, /table brings ' +
      'the table back to the bottom.\n' +
      'The words come from the bot’s list (in Chinese only); after the game, rate the pair 👍 or 👎 on the table’s card.',
  );
}
