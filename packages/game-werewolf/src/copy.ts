import {pick, type Issue, type Lang, type Rejection} from '@boardless/engine';
import {ROLES, TEAM_OF, type RoleId, type Team} from './roles.js';
import {composition, DEFAULT_SETTINGS, type WerewolfSettings} from './settings.js';

/**
 * 狼人殺's words, 繁體中文 and English (03 §11): role and team names, the settings menu, refusals and /rules.
 * Traditional-Chinese names follow zh Wikipedia, 冒險安迪 and 口袋狼人殺 (13).
 */

const ROLE_NAMES: Readonly<Record<RoleId, readonly [string, string]>> = {
  wolf: ['狼人', 'Werewolf'],
  villager: ['平民', 'Villager'],
  seer: ['預言家', 'Seer'],
  witch: ['女巫', 'Witch'],
  hunter: ['獵人', 'Hunter'],
  guard: ['守衛', 'Guard'],
  idiot: ['白痴', 'Idiot'],
};

/** One character (zh) or a short word (en), for the 👁 popup's lists, which must fit 200 characters. */
const TINY_NAMES: Readonly<Record<RoleId, readonly [string, string]>> = {
  wolf: ['狼', 'Wolf'],
  villager: ['民', 'Vil'],
  seer: ['預', 'Seer'],
  witch: ['女', 'Witch'],
  hunter: ['獵', 'Hunt'],
  guard: ['守', 'Guard'],
  idiot: ['白', 'Idiot'],
};

export function roleName(role: RoleId, lang: Lang): string {
  const [zh, en] = ROLE_NAMES[role];
  return pick(lang)(zh, en);
}

export function tinyRoleName(role: RoleId, lang: Lang): string {
  const [zh, en] = TINY_NAMES[role];
  return pick(lang)(zh, en);
}

export function teamName(team: Team, lang: Lang): string {
  return team === 'good' ? pick(lang)('好人陣營', 'Good') : pick(lang)('狼人陣營', 'the Wolves');
}

/** English plurals, where adding an "s" won't do (only the villagers and the wolves come more than once). */
const PLURALS: Partial<Record<RoleId, string>> = {wolf: 'Werewolves', villager: 'Villagers'};

/** "預言家、女巫、獵人、平民×3｜狼人×3": the roles in play, good then the wolves, repeats counted. */
export function rolesLine(roles: readonly RoleId[], lang: Lang): string {
  const t = pick(lang);
  const side = (team: Team) =>
    ROLES.filter((r) => TEAM_OF[r] === team && roles.includes(r))
      .map((r) => {
        const n = roles.filter((x) => x === r).length;
        const name = roleName(r, lang);
        return n > 1 ? t(`${name}×${n}`, `${n} ${PLURALS[r] ?? `${name}s`}`) : name;
      })
      .join(t('、', ', '));
  return `${side('good')}${t('｜', ' | ')}${side('wolves')}`;
}

/** "1 分 30 秒" / "1 min 30 s": a deadline, as the settings and the lobby card say it. */
export function duration(seconds: number, lang: Lang): string {
  const t = pick(lang);
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  if (m === 0) return t(`${s} 秒`, `${s} s`);
  if (s === 0) return t(`${m} 分`, `${m} min`);
  return t(`${m} 分 ${s} 秒`, `${m} min ${s} s`);
}

/** The win condition in a few words. */
export function winText(win: WerewolfSettings['win'], lang: Lang): string {
  return win === 'all'
    ? pick(lang)('屠城（狼人要殺光所有好人）', 'all-out (the wolves must kill every good player)')
    : pick(lang)(
        '屠邊（狼人殺光神職或殺光平民就贏）',
        'sides (the wolves win once every god or every villager is dead)',
      );
}

/** The house rules (📜) that differ from the defaults, each in a few words. */
function houseRuleChanges(settings: WerewolfSettings, lang: Lang): string[] {
  const keys = [
    'witchSelfSave',
    'witchSeesAfterSave',
    'guardSaveClash',
    'lastWords',
    'wolfSplit',
    'exileTie',
    'idiotImmune',
  ] as const;
  return keys
    .filter((k) => settings[k] !== DEFAULT_SETTINGS[k])
    .map((k) => `${settingLabel(k, lang)} ${settingValue(k, settings[k], lang)}`);
}

/**
 * What the lobby card says about the settings at this many players (04 §4): the roles, the win condition, the house
 * rules that differ from the standard ones, and the timers.
 */
export function lobbyLines(settings: WerewolfSettings, players: number, lang: Lang): string[] {
  const t = pick(lang);
  // Before six have joined, the six-player setup: what the table would play.
  const count = Math.min(12, Math.max(6, players));
  const roles = composition(settings, count);
  const lines: string[] = [];
  if (roles) {
    lines.push(t(`角色（${count} 人）：`, `Roles (${count} players): `) + rolesLine(roles, lang));
  }
  lines.push(t('勝利條件：', 'To win: ') + winText(settings.win, lang));
  const changes = houseRuleChanges(settings, lang);
  lines.push(
    changes.length === 0
      ? t('📜 本桌規則：標準（/rules 看細節）', '📜 House rules: standard (/rules has them)')
      : t('📜 本桌規則（和標準不同）：', '📜 House rules (not the standard): ') +
          changes.join(t('、', '; ')),
  );
  if (settings.timers) {
    lines.push(
      t('⏱️ 時限：', '⏱️ Timers: ') +
        [
          t('夜晚 ', 'night ') + duration(settings.nightSeconds, lang),
          t('發言 ', 'speech ') + duration(settings.speechSeconds, lang),
          t('投票 ', 'vote ') + duration(settings.voteSeconds, lang),
          t('遺言 ', 'last words ') + duration(settings.lastWordsSeconds, lang),
        ].join(t('・', ' · ')),
    );
  }
  return lines;
}

// --- the host's ⚙️ menu ---------------------------------------------------------------------------------------

export function settingLabel(key: string, lang: Lang): string {
  const t = pick(lang);
  switch (key) {
    case 'roles':
      return t('角色', 'Roles');
    case 'roleset':
      return t('🎭 選擇角色', '🎭 Pick the roles');
    case 'wolves':
      return t('狼人數', 'Werewolves');
    case 'seer':
      return t('預言家', 'Seer');
    case 'witch':
      return t('女巫', 'Witch');
    case 'hunter':
      return t('獵人', 'Hunter');
    case 'guard':
      return t('守衛', 'Guard');
    case 'idiot':
      return t('白痴', 'Idiot');
    case 'houserules':
      return t('📜 本桌規則', '📜 House rules');
    case 'win':
      return t('勝利條件', 'To win');
    case 'witchSelfSave':
      return t('女巫自救', 'Witch saves herself');
    case 'witchSeesAfterSave':
      return t('解藥用完後看刀口', 'Target after the antidote');
    case 'guardSaveClash':
      return t('同守同救', 'Guarded and saved');
    case 'lastWords':
      return t('夜晚死者遺言', 'Last words at night');
    case 'wolfSplit':
      return t('狼人意見不同', 'Wolves disagree');
    case 'exileTie':
      return t('放逐平票', 'A tied exile vote');
    case 'idiotImmune':
      return t('翻牌的白痴', 'A revealed idiot');
    case 'deadSeeAll':
      return t('👻 上帝視角', '👻 The dead see all');
    case 'decoys':
      return t('🌙 夜晚大家都點', '🌙 Everyone taps at night');
    case 'nightMin':
      return t('🌙 夜晚最短', '🌙 Shortest night');
    case 'timers':
      return t('⏱️ 時限', '⏱️ Timers');
    case 'timerset':
      return t('⏱️ 各階段時限', '⏱️ Each stage’s time');
    case 'nightSeconds':
      return t('夜晚', 'Night');
    case 'speechSeconds':
      return t('發言', 'Speech');
    case 'voteSeconds':
      return t('投票', 'Vote');
    case 'lastWordsSeconds':
      return t('遺言／技能', 'Last words');
    default:
      return key;
  }
}

export function settingValue(key: string, value: unknown, lang: Lang): string {
  const t = pick(lang);
  switch (key) {
    case 'roles':
      return value === 'custom' ? t('自訂', 'custom') : t('標準', 'standard');
    case 'wolves':
      return value === 0 ? t('依人數', 'as standard') : String(value);
    case 'seer':
    case 'witch':
    case 'hunter':
    case 'guard':
    case 'idiot':
      return value ? t('有', 'in') : t('無', 'out');
    case 'win':
      return value === 'all' ? t('屠城', 'all-out') : t('屠邊', 'sides');
    case 'witchSelfSave':
      return value === 'never'
        ? t('不行', 'never')
        : value === 'always'
          ? t('每晚都可以', 'any night')
          : t('只有第一晚', 'first night only');
    case 'witchSeesAfterSave':
      return value ? t('看得到', 'shown') : t('看不到', 'hidden');
    case 'guardSaveClash':
      return value === 'survives' ? t('存活', 'survives') : t('死亡', 'dies');
    case 'lastWords':
      return value === 'always'
        ? t('每晚都有', 'every night')
        : value === 'never'
          ? t('都沒有', 'never')
          : t('只有第一晚', 'first night only');
    case 'wolfSplit':
      return value === 'agree' ? t('不刀', 'no kill') : t('票多的刀', 'most picks');
    case 'exileTie':
      return value === 'none' ? t('沒人出局', 'nobody out') : t('PK 一次', 'one PK');
    case 'idiotImmune':
      return value ? t('不能再被放逐', 'can’t be exiled') : t('可以再被放逐', 'can be exiled');
    case 'deadSeeAll':
    case 'decoys':
    case 'timers':
      return value ? t('開', 'on') : t('關', 'off');
    case 'nightMin':
      return value === 0 || typeof value !== 'number' ? t('關', 'off') : duration(value, lang);
    case 'nightSeconds':
    case 'speechSeconds':
    case 'voteSeconds':
    case 'lastWordsSeconds':
      return typeof value === 'number' ? duration(value, lang) : String(value);
    default:
      return String(value);
  }
}

export function issueText(issue: Issue, lang: Lang): string {
  const t = pick(lang);
  const p = issue.params ?? {};
  switch (issue.code) {
    case 'too_many_wolves':
      return t(
        `${p.players} 人局最多 ${Math.ceil(Number(p.players) / 2) - 1} 個狼人，選了 ${p.wolves} 個`,
        `${p.players} players take at most ${Math.ceil(Number(p.players) / 2) - 1} werewolves; ${p.wolves} are picked`,
      );
    case 'too_many_roles':
      return t(
        `${p.players} 人放不下 ${p.wolves} 個狼人和 ${p.gods} 個神職`,
        `${p.players} seats can't hold ${p.wolves} werewolves and ${p.gods} gods`,
      );
    case 'sides_needs_god':
      return t('屠邊至少要有一個神職', 'The sides rule needs at least one god');
    case 'sides_needs_villager':
      return t('屠邊至少要有一個平民', 'The sides rule needs at least one villager');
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
    case 'dead':
      return t('你已經出局了', "You're out of the game");
    case 'no_task':
      return t('你今晚沒有要做的事', 'You have nothing to do tonight');
    case 'not_alive':
      return t(`${p.seat} 號已經出局了`, `#${p.seat} is out of the game`);
    case 'wolves_done':
      return t('狼人今晚已經決定了', 'The wolves have decided for tonight');
    case 'guard_repeat':
      return t(
        `不能連續兩晚守同一個人（昨晚守了 ${p.seat} 號）`,
        `You can't guard the same player two nights running (#${p.seat} last night)`,
      );
    case 'confirmed':
      return t('你今晚已經確定了，等天亮', 'Your pick tonight is confirmed: wait for dawn');
    case 'no_pick':
      return t(
        '先點一位玩家（或 🙅），再按 ✅ 確定',
        'Tap a player (or 🙅) first, then ✅ Confirm',
      );
    case 'wolf_tie': {
      const tied = String(p.tied ?? '')
        .split(',')
        .map((x) => (x === '0' ? t('空刀', 'no kill') : t(`${x} 號`, `#${x}`)))
        .join(t('、', ', '));
      return t(
        `你最後確定，會平票（${tied}）：改選其中一個再按 ✅`,
        `You confirm last and it would tie (${tied}): pick one of them, then ✅`,
      );
    }
    case 'wolf_agree': {
      const target = Number(p.target);
      const what = target === 0 ? t('空刀', 'no kill') : t(`刀 ${target} 號`, `kill #${target}`);
      return t(
        `這桌狼人要一致：隊友已確定${what}`,
        `This table’s wolves must agree: a packmate confirmed ${what}`,
      );
    }
    case 'seer_self':
      return t('不能查驗自己', "You can't check yourself");
    case 'witch_wait':
      return t(
        '狼人還沒決定：等一下再選（按 👁 看）',
        'The wolves haven’t decided yet: wait, then choose (see 👁)',
      );
    case 'witch_save_only':
      return t(
        `先問解藥：點 ${p.seat} 號＝救，🙅＝不救，再按 ✅；不救就接著問毒藥`,
        `The antidote first: tap #${p.seat} to save, or 🙅, then ✅; the poison comes next`,
      );
    case 'witch_no_poison':
      return t('毒藥已經用完了：只能按 🙅', 'The poison is gone: you can only tap 🙅');
    case 'witch_poison_self':
      return t('不能毒自己', "You can't poison yourself");
    case 'not_your_turn':
      return t('現在不是你的出局時間', "It isn't your moment");
    case 'no_ability':
      return t(
        '你沒有出局時可以發動的技能：按「⏭️ 結束」',
        'You have no ability to use: tap "⏭️ Done"',
      );
    case 'poisoned':
      return t(
        '你是被毒死的，不能開槍：按「⏭️ 結束」',
        'You were poisoned and can’t shoot: tap "⏭️ Done"',
      );
    case 'no_aim':
      return t('先點一位要開槍的玩家', 'Tap who to shoot first');
    case 'not_speaker':
      return t('還沒輪到你發言', "It isn't your turn to speak");
    case 'not_voter':
      return t('你這一輪不能投票', "You don't vote in this round");
    case 'idiot_no_vote':
      return t('翻牌的白痴不能投票', 'A revealed idiot can’t vote');
    case 'vote_target':
      return t(`不能投給 ${p.seat} 號`, `You can't vote for #${p.seat}`);
    case 'vote_confirmed':
      return t('你已經確定了，等大家投完', 'Your vote is confirmed: wait for the others');
    case 'stale':
      return t('這一步已經過去了', 'That step is over');
    default:
      return t('現在不能這樣做', "You can't do that now");
  }
}

// --- /rules ---------------------------------------------------------------------------------------------------

export function rulesText(lang: Lang): string {
  return pick(lang)(
    '🐺 狼人殺（6–12 人）\n' +
      '好人陣營（神職＋平民）對抗狼人陣營。機器人當主持人：發身分、帶夜晚、算票、宣布結果，大家都能玩。\n\n' +
      '夜晚（大家同時進行）：每個人點一位（或 🙅），再按「✅ 確定」；確定前都可以改，確定後就不能改。\n' +
      '• 狼人：一起選一個人殺（可以空刀，也可以刀自己人）。按 👁 看隊友選了誰（✓＝已確定）。每隻狼都確定了才決定：選最多的那位；最後確定的人不能造成平票，要改選其中一位。\n' +
      '• 預言家：查驗一人是好人還是狼人，確定後結果在 👁。\n' +
      '• 守衛：守護一人（可以守自己），不能連續兩晚守同一人。\n' +
      '• 女巫：一瓶解藥、一瓶毒藥，整局各一次，一晚只能用一瓶。狼人決定後，先問解藥：看到誰被殺，點他＝救，🙅＝不救，按 ✅；不救就接著問毒藥：點一位＝毒（被殺的人也可以），🙅＝不用，按 ✅。\n' +
      '• 面對面時，每個活著的人都會收到一樣的夜晚按鈕：平民點的只是「懷疑對象」（賽後統計用），這樣看別人的手機也看不出誰有身分。\n\n' +
      '天亮：公布昨晚出局的人（不說原因）。同守同救的人會死；被毒的人一定死。\n' +
      '白天：\n' +
      '• 每位出局者輪流「遺言與技能」：有遺言就說；獵人可以開槍帶走一人（被毒死不行）。沒有技能的人按「⏭️ 結束」。\n' +
      '• 從昨晚出局者的下一位開始，順時針輪流發言（平安夜隨機起頭），說完按「⏭️ 結束發言」。\n' +
      '• 放逐投票：每人投一位或棄票，再按「✅ 確定」（確定前都可以改）；大家都確定了才公布。票最多的人出局並發表遺言；平票就讓平票的人 PK 發言、其他人再投一次，再平就沒人出局。\n' +
      '• 白痴被投出時翻牌免死，之後不能投票。\n\n' +
      '勝利：狼人全部出局，好人勝。屠邊：神職全部出局或平民全部出局，狼人勝；屠城：好人全部出局，狼人勝。每次有人出局都會檢查。\n\n' +
      '本桌規則（房主可在設定改）：女巫只有第一晚可以自救；同守同救會死；只有第一晚死者有遺言（白天出局的都有）；狼人意見不同時選最多的；放逐平票 PK 一次；翻牌的白痴不能再被放逐。\n' +
      '指令：/role 再看一次身分，/history 本局紀錄，/table 看板與按鈕。',
    '🐺 Werewolf (6–12 players)\n' +
      'Good (the gods and the villagers) against the Wolves. The bot is the narrator: it deals, runs the night, ' +
      'counts the votes and tells the results, so everyone plays.\n\n' +
      'The night (everyone at once): tap a player (or 🙅), then "✅ Confirm"; a pick can change until it is ' +
      'confirmed, and not after.\n' +
      '• The werewolves pick one player to kill together (no kill, or a wolf, is allowed). 👁 shows the pack’s ' +
      'picks (✓ = confirmed). It is decided once every wolf has confirmed: the most picked; the last to confirm ' +
      'may not leave a tie, and joins one of the tied picks.\n' +
      '• The seer checks one player: good or a werewolf, shown in 👁 once confirmed.\n' +
      '• The guard protects one player (themselves too), never the same one two nights running.\n' +
      '• The witch has one antidote and one poison a game, one a night. Once the wolves have decided, the antidote ' +
      'first: she sees who they attacked, taps them to save them or 🙅, then ✅; no save, and the poison next: a ' +
      'player (the attacked one too) or 🙅, then ✅.\n' +
      '• In person every living player gets the same night buttons: a villager’s pick is only a "suspect" (for ' +
      'the stats), so no screen shows who has a role.\n\n' +
      'Dawn: who died in the night, without how. Guarded and saved at once dies; poisoned always dies.\n' +
      'The day:\n' +
      '• Each dead player in turn: last words, when they have them, and an ability — the hunter may shoot someone ' +
      '(not if poisoned). Everyone else taps "⏭️ Done".\n' +
      '• Speeches go clockwise from the seat after the first night death (from a random seat after a quiet ' +
      'night); "⏭️ Done" ends one.\n' +
      '• The exile vote: one player or abstain, then "✅ Confirm" (it can change until then); revealed once ' +
      'everyone has confirmed. The most voted is out, with last words. A tie: the tied speak again and the others ' +
      'vote once more; another tie and nobody is out.\n' +
      '• The idiot, voted out, shows the card and survives, but votes no more.\n\n' +
      'Winning: every werewolf out and good wins. Sides: every god out, or every villager out, and the wolves ' +
      'win; all-out: every good player out. Checked after every death.\n\n' +
      'House rules (the host can change them): the witch saves herself on the first night only; guarded and saved ' +
      'dies; last words for the first night’s dead only (the day’s always); the wolves split goes to the most ' +
      'picked; one PK on a tied exile; a revealed idiot can’t be exiled again.\n' +
      'Commands: /role shows your role again, /history the game record, /table the board and buttons.',
  );
}
