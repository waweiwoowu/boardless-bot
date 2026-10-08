import {pick, type Issue, type Lang, type Rejection} from '@boardless/engine';
import {ROLES, TEAM_OF, teamSizes, twoFailQuest, type RoleId, type Team} from './roles.js';
import {composition, type AvalonSettings} from './settings.js';

/**
 * Avalon's words, 繁體中文 and English (03 §11): role and team names, the settings menu, rules, refusals and the
 * eyes-closed script. Traditional-Chinese role names follow 桌遊資料備忘 / 冒險安迪 (13).
 */

const ROLE_NAMES: Readonly<Record<RoleId, readonly [string, string]>> = {
  merlin: ['梅林', 'Merlin'],
  percival: ['派西維爾', 'Percival'],
  servant: ['亞瑟的忠臣', 'Loyal Servant of Arthur'],
  assassin: ['刺客', 'Assassin'],
  morgana: ['莫甘娜', 'Morgana'],
  mordred: ['莫德雷德', 'Mordred'],
  oberon: ['奧伯倫', 'Oberon'],
  minion: ['莫德雷德的爪牙', 'Minion of Mordred'],
};

/** Shorter names for lists: 忠臣, 爪牙. */
const SHORT_NAMES: Partial<Record<RoleId, readonly [string, string]>> = {
  servant: ['忠臣', 'Servant'],
  minion: ['爪牙', 'Minion'],
};

export function roleName(role: RoleId, lang: Lang): string {
  const [zh, en] = ROLE_NAMES[role];
  return pick(lang)(zh, en);
}

export function shortRoleName(role: RoleId, lang: Lang): string {
  const [zh, en] = SHORT_NAMES[role] ?? ROLE_NAMES[role];
  return pick(lang)(zh, en);
}

export function teamName(team: Team, lang: Lang): string {
  return team === 'good' ? pick(lang)('正義方', 'Good') : pick(lang)('邪惡方', 'Evil');
}

/** "梅林、派西維爾、忠臣×2｜刺客、莫甘娜": the roles in play, good then evil, repeats counted. */
export function rolesLine(roles: readonly RoleId[], lang: Lang): string {
  const t = pick(lang);
  const side = (team: Team) =>
    ROLES.filter((r) => TEAM_OF[r] === team && roles.includes(r))
      .map((r) => {
        const n = roles.filter((x) => x === r).length;
        const name = shortRoleName(r, lang);
        return n > 1 ? t(`${name}×${n}`, `${n} ${name}s`) : name;
      })
      .join(t('、', ', '));
  return `${side('good')}${t('｜', ' | ')}${side('evil')}`;
}

/** "1 分 30 秒" / "1 min 30 s": a deadline, as the settings and the lobby card say it. */
/** A stage's time limit: its duration, or 不限時 for 0 (Q29). */
export function limit(seconds: number, lang: Lang): string {
  return seconds === 0 ? pick(lang)('不限時', 'no limit') : duration(seconds, lang);
}

export function duration(seconds: number, lang: Lang): string {
  const t = pick(lang);
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  if (m === 0) return t(`${s} 秒`, `${s} s`);
  if (s === 0) return t(`${m} 分`, `${m} min`);
  return t(`${m} 分 ${s} 秒`, `${m} min ${s} s`);
}

/** "2・3・2・4*・3": the team sizes, with the quest that needs two Fails starred. */
export function sizesLine(players: number, lang: Lang): string {
  const two = twoFailQuest(players);
  return teamSizes(players)
    .map((n, i) => `${n}${two === i + 1 ? '*' : ''}`)
    .join(lang === 'en' ? ' · ' : '・');
}

/** What the lobby card says about the settings at this many players (04 §4): the roles and the team sizes. */
export function lobbyLines(settings: AvalonSettings, players: number, lang: Lang): string[] {
  const t = pick(lang);
  // Before five have joined, the five-player setup: what the table would play.
  const count = Math.min(10, Math.max(5, players));
  const roles = composition(settings, count);
  const lines: string[] = [];
  if (roles) {
    lines.push(t(`角色（${count} 人）：`, `Roles (${count} players): `) + rolesLine(roles, lang));
  }
  const two = twoFailQuest(count) !== null;
  lines.push(
    t('各輪任務人數：', 'Team sizes: ') +
      sizesLine(count, lang) +
      (two ? t('（* 需 2 張失敗）', ' (* needs 2 Fails)') : ''),
  );
  if (settings.lady) {
    lines.push(
      t(
        '🌊 湖中女神：第 2、3、4 輪任務後使用',
        '🌊 Lady of the Lake: used after quests 2, 3 and 4',
      ) + (count < 7 ? t('（建議 7 人以上）', ' (suggested from 7 players)') : ''),
    );
  }
  if (settings.timers) {
    const parts = [
      t('選隊伍 ', 'team ') + limit(settings.teamSeconds, lang),
      t('投票 ', 'vote ') + limit(settings.voteSeconds, lang),
      t('出任務 ', 'quest ') + limit(settings.questSeconds, lang),
      ...(settings.lady ? [t('湖中女神 ', 'Lady ') + limit(settings.ladySeconds, lang)] : []),
      t('刺殺 ', 'Assassin ') + limit(settings.assassinSeconds, lang),
    ];
    lines.push(t('⏱️ 時限：', '⏱️ Timers: ') + parts.join(t('・', ' · ')));
  }
  if (settings.roles === 'custom') {
    // Allowed, but worth saying (05 §3).
    if (settings.morgana && !settings.percival) {
      lines.push(
        t('（沒有派西維爾時，莫甘娜沒有作用）', '(Without Percival, Morgana has nothing to fool)'),
      );
    }
    if (settings.mordred && !settings.merlin) {
      lines.push(
        t('（沒有梅林時，莫德雷德沒有作用）', '(Without Merlin, Mordred has nobody to hide from)'),
      );
    }
  }
  return lines;
}

// --- the host's ⚙️ menu ---------------------------------------------------------------------------------------

export function settingLabel(key: string, lang: Lang): string {
  const t = pick(lang);
  switch (key) {
    case 'roles':
      return t('角色', 'Roles');
    case 'merlin':
      return t('梅林與刺客', 'Merlin & Assassin');
    case 'percival':
      return t('派西維爾', 'Percival');
    case 'morgana':
      return t('莫甘娜', 'Morgana');
    case 'mordred':
      return t('莫德雷德', 'Mordred');
    case 'oberon':
      return t('奧伯倫', 'Oberon');
    case 'roleset':
      return t('🎭 選擇角色', '🎭 Pick the roles');
    case 'knowledge':
      return t('身分資訊', 'Role info');
    case 'fifthRejection':
      return t('第 5 次否決', '5th rejection');
    case 'firstLeader':
      return t('首任隊長', 'First leader');
    case 'voteChanges':
      return t('改票', 'Changing a vote');
    case 'lady':
      return t('🌊 湖中女神', '🌊 Lady of the Lake');
    case 'withdraw':
      return t('↩️ 隊長可撤回一次', '↩️ Leader may take a team back');
    case 'timers':
      return t('⏱️ 時限', '⏱️ Timers');
    case 'timerset':
      return t('⏱️ 各階段時限', '⏱️ Each stage’s time');
    case 'teamSeconds':
      return t('選隊伍', 'Picking a team');
    case 'voteSeconds':
      return t('投票', 'Voting');
    case 'questSeconds':
      return t('出任務', 'Quest cards');
    case 'ladySeconds':
      return t('湖中女神（開啟時）', 'Lady of the Lake (when on)');
    case 'assassinSeconds':
      return t('刺殺', 'Naming Merlin');
    default:
      return key;
  }
}

export function settingValue(key: string, value: unknown, lang: Lang): string {
  const t = pick(lang);
  switch (key) {
    case 'roles':
      return value === 'basic'
        ? t('基本版', 'basic')
        : value === 'custom'
          ? t('自訂', 'custom')
          : t('標準', 'standard');
    case 'merlin':
    case 'percival':
    case 'morgana':
    case 'mordred':
    case 'oberon':
      return value ? t('有', 'in') : t('無', 'out');
    case 'knowledge':
      return value === 'script'
        ? t('閉眼唸稿', 'eyes-closed script')
        : t('機器人告知', 'the bot tells');
    case 'fifthRejection':
      return value === 'auto_approve' ? t('自動通過', 'auto-approve') : t('邪惡方勝', 'evil wins');
    case 'firstLeader':
      return value === 'seat1' ? t('1 號', 'seat #1') : t('隨機', 'random');
    case 'voteChanges':
      return value === 'locked' ? t('不能改', 'locked') : t('公布前可改', 'until the reveal');
    case 'lady':
    case 'timers':
    case 'withdraw':
      return value ? t('開', 'on') : t('關', 'off');
    case 'teamSeconds':
    case 'voteSeconds':
    case 'questSeconds':
    case 'ladySeconds':
    case 'assassinSeconds':
      return typeof value === 'number' ? limit(value, lang) : String(value);
    default:
      return String(value);
  }
}

export function issueText(issue: Issue, lang: Lang): string {
  const t = pick(lang);
  const p = issue.params ?? {};
  switch (issue.code) {
    case 'script_in_person':
      return t(
        '閉眼唸稿只適用面對面；線上請用「機器人告知」',
        'The eyes-closed script needs one table; online, let the bot tell',
      );
    case 'percival_needs_merlin':
      return t('派西維爾需要梅林', 'Percival needs Merlin');
    case 'too_many_evil':
      return t(
        `${p.players} 人局只有 ${p.evil} 個邪惡方，選了 ${p.specials} 個邪惡角色`,
        `${p.players} players have ${p.evil} evil seats, and ${p.specials} evil roles are picked`,
      );
    case 'too_many_good':
      return t(
        `${p.players} 人局只有 ${p.good} 個正義方，選了 ${p.specials} 個正義角色`,
        `${p.players} players have ${p.good} good seats, and ${p.specials} good roles are picked`,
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
    case 'not_leader':
      return t('只有隊長可以選人', 'Only the leader picks the team');
    case 'team_full':
      return t(
        `已經選滿 ${p.need} 人了：先點一位取消`,
        `The team is full (${p.need}): tap someone to drop them first`,
      );
    case 'team_size':
      return t(
        `需要 ${p.need} 人，你選了 ${p.got} 人`,
        `The team needs ${p.need}; you have ${p.got}`,
      );
    case 'seat_range':
      return t(
        `沒有 ${p.seat} 號：這桌是 1–${p.players} 號`,
        `There is no seat #${p.seat}: this table has #1–#${p.players}`,
      );
    case 'seat_duplicate':
      return t(`${p.seat} 號重複了`, `Seat #${p.seat} is there twice`);
    case 'vote_locked':
      return t('這桌設定投票後不能改', 'At this table a vote is final');
    case 'withdraw_off':
      return t('這桌沒有開放隊長撤回', 'At this table a team cannot be taken back');
    case 'withdrawn_once':
      return t('每位隊長只能撤回一次', 'A leader can take a team back only once');
    case 'not_on_team':
      return t('你不在這次任務的隊伍裡', "You're not on this quest");
    case 'card_played':
      return t('你已經出過牌了', 'You have played your card');
    case 'good_must_succeed':
      return t('你是正義方，只能出成功', 'You are good: you can only play Success');
    case 'not_assassin':
      return t('只有刺客可以刺殺', 'Only the Assassin names Merlin');
    case 'target_evil':
      return t('只能刺殺正義方的玩家', 'The Assassin names a good player');
    case 'no_target':
      return t('先選一位要刺殺的玩家', 'Pick who to name first');
    case 'one_target':
      return t('只能選一位：輸入一個座號', 'Name one player: type one seat number');
    case 'not_holder':
      return t('只有湖中女神的持有者可以查驗', 'Only the Lady’s holder examines');
    case 'lady_self':
      return t('不能查驗自己', "You can't examine yourself");
    case 'lady_held':
      return t(
        `${p.seat} 號拿過湖中女神，不能被查驗`,
        `#${p.seat} has held the Lady and can't be examined`,
      );
    case 'no_pick':
      return t('先選一位要查驗的玩家', 'Pick who to examine first');
    case 'stale':
      return t('這一步已經過去了', 'That step is over');
    default:
      return t('現在不能這樣做', "You can't do that now");
  }
}

// --- /rules and the eyes-closed script --------------------------------------------------------------------------

export function rulesText(lang: Lang): string {
  return pick(lang)(
    '🏰 阿瓦隆（5–10 人）\n' +
      '正義方（亞瑟的忠臣）對抗邪惡方（莫德雷德的爪牙）。開局時機器人私訊發身分，邪惡方互相認得（奧伯倫除外）。\n\n' +
      '每一輪：\n' +
      '• 隊長選人出任務：點座位按鈕，或直接輸入座號（例：1 3 4），再按 ✅ 確認隊伍。\n' +
      '• 所有人（包括隊長）同時投贊成或反對；過半數贊成才通過，平手算否決。\n' +
      '• 否決：隊長順時針交給下一位，同一輪再提案。同一輪第 5 次否決，邪惡方獲勝。\n' +
      '• 通過：隊員祕密出牌。正義方只能出成功，邪惡方可以出成功或失敗。只要 1 張失敗，任務就失敗——7 人以上的第 4 輪要 2 張失敗。\n' +
      '• 只公布失敗張數；是誰出的失敗，永遠不會公開，遊戲結束後也不會。\n\n' +
      '結局：3 個任務失敗，邪惡方獲勝。3 個任務成功，刺客還有一次機會：猜中梅林，邪惡方獲勝；猜錯，正義方獲勝。\n\n' +
      '湖中女神（房主可在設定開啟）：開局交給首任隊長右手邊的人。第 2、3、4 輪任務後，持有者祕密查看一位玩家是正義方還是邪惡方，再把湖中女神交給他；拿過的人不能被查驗。查到什麼只有持有者知道，要不要說、說真話還是假話都可以。\n\n' +
      '隊長撤回（本桌規則，房主可在設定關閉）：投票結束前，隊長可以撤回隊伍、重選一次；剛才的票不算，也不公開。下一支隊伍就不能再撤回，換下一位隊長才有新的一次。\n\n' +
      '角色：\n' +
      '• 梅林：知道邪惡方是誰（莫德雷德除外），但不能被刺客認出來。\n' +
      '• 派西維爾：知道誰是梅林——如果莫甘娜在場，會看到兩位候選人。\n' +
      '• 亞瑟的忠臣：沒有額外資訊。\n' +
      '• 刺客：三個任務成功後，由刺客刺殺梅林。\n' +
      '• 莫甘娜：在派西維爾眼中看起來像梅林。\n' +
      '• 莫德雷德：梅林看不到莫德雷德。\n' +
      '• 奧伯倫：不認識其他邪惡方，其他邪惡方也不認識奧伯倫；梅林看得到奧伯倫。\n' +
      '• 莫德雷德的爪牙：普通的邪惡方。\n\n' +
      '各輪任務人數：5 人 2・3・2・3・3｜6 人 2・3・4・3・4｜7 人 2・3・3・4*・4｜8–10 人 3・4・4・5*・5（* 需 2 張失敗）\n' +
      '指令：/role 再看一次身分，/table 看板與按鈕；投票紀錄：按投票結果或復盤下面的「📜 本局紀錄」。',
    '🏰 Avalon (5–10 players)\n' +
      "Good (Arthur's loyal servants) against Evil (Mordred's minions). The bot deals the roles in private; the " +
      'evil players know each other (except Oberon).\n\n' +
      'Each round:\n' +
      '• The leader picks a team: tap the seats, or type their numbers (e.g. 1 3 4), then ✅ confirm.\n' +
      '• Everyone, the leader too, votes at once; more than half must approve, a tie rejects.\n' +
      '• Rejected: the next player clockwise leads and proposes again. A fifth rejection in one round: evil wins.\n' +
      '• Approved: the team plays cards in secret. Good can only play Success; evil may play either. One Fail ' +
      'fails the quest; with 7+ players, quest 4 needs two.\n' +
      '• Only the number of Fails is shown. Who played them is never revealed, not even after the game.\n\n' +
      'The end: three failed quests and evil wins. Three successful quests, and the Assassin gets one guess: ' +
      'name Merlin and evil wins; miss and good wins.\n\n' +
      'The Lady of the Lake (the host can switch her on): she starts with the player to the first leader’s right. ' +
      'After quests 2, 3 and 4 her holder secretly sees whether one player is good or evil, then hands her to that ' +
      'player; nobody who has held her can be examined. Only the holder knows the result, and may tell it — truly ' +
      'or not.\n\n' +
      'Taking a team back (a house rule; the host can switch it off): until the last vote is in, the leader may ' +
      'take the team back and pick again, once; the votes cast on it don’t count and are never shown. The next team ' +
      'can’t be taken back; the next leader gets their own once.\n\n' +
      'Roles:\n' +
      '• Merlin knows the evil players (except Mordred), and must not be found by the Assassin.\n' +
      '• Percival knows Merlin; with Morgana in play, Percival sees two candidates.\n' +
      '• Loyal Servant of Arthur: no extra knowledge.\n' +
      '• Assassin: names Merlin after three successes.\n' +
      '• Morgana looks like Merlin to Percival.\n' +
      '• Mordred is hidden from Merlin.\n' +
      "• Oberon doesn't know the other evil players and they don't know Oberon; Merlin sees Oberon.\n" +
      '• Minion of Mordred: a plain evil player.\n\n' +
      'Team sizes: 5 players 2·3·2·3·3 | 6: 2·3·4·3·4 | 7: 2·3·3·4*·4 | 8–10: 3·4·4·5*·5 (* needs 2 Fails)\n' +
      'Commands: /role shows your role again, /table the board and buttons; the vote track: "📜 Game record" under the vote results or the review.',
  );
}

/**
 * The classic eyes-closed script (05 §7), trimmed to the roles in play and numbered, for the host to read aloud
 * when the table chose 閉眼唸稿.
 */
export function scriptText(roles: readonly RoleId[], lang: Lang): string {
  const t = pick(lang);
  const has = (r: RoleId) => roles.includes(r);
  const steps: string[] = [
    t(
      '所有人閉上眼睛，手握拳放在面前。',
      'Everyone, close your eyes and put your fists in front of you.',
    ),
  ];
  steps.push(
    has('oberon')
      ? t(
          '邪惡方（奧伯倫除外）請睜眼，確認彼此身分。……邪惡方請閉眼。',
          'Evil players, except Oberon, open your eyes and look at each other. … Evil, close your eyes.',
        )
      : t(
          '邪惡方請睜眼，確認彼此身分。……邪惡方請閉眼。',
          'Evil players, open your eyes and look at each other. … Evil, close your eyes.',
        ),
  );
  if (has('merlin')) {
    steps.push(
      has('mordred')
        ? t(
            '邪惡方（莫德雷德除外）請豎起大拇指。梅林請睜眼，看看誰是邪惡方。',
            'Evil players, except Mordred, raise your thumbs. Merlin, open your eyes and see the evil players.',
          )
        : t(
            '邪惡方請豎起大拇指。梅林請睜眼，看看誰是邪惡方。',
            'Evil players, raise your thumbs. Merlin, open your eyes and see the evil players.',
          ),
      t('邪惡方放下拇指。梅林請閉眼。', 'Evil, put your thumbs down. Merlin, close your eyes.'),
    );
  }
  if (has('percival') && has('merlin')) {
    steps.push(
      has('morgana')
        ? t(
            '梅林與莫甘娜請豎起大拇指。派西維爾請睜眼，找出梅林。',
            'Merlin and Morgana, raise your thumbs. Percival, open your eyes and find Merlin.',
          )
        : t(
            '梅林請豎起大拇指。派西維爾請睜眼，認識梅林。',
            'Merlin, raise your thumb. Percival, open your eyes and see Merlin.',
          ),
      has('morgana')
        ? t(
            '梅林與莫甘娜放下拇指。派西維爾請閉眼。',
            'Merlin and Morgana, thumbs down. Percival, close your eyes.',
          )
        : t('梅林放下拇指。派西維爾請閉眼。', 'Merlin, thumb down. Percival, close your eyes.'),
    );
  }
  steps.push(t('所有人請睜眼，遊戲開始。', 'Everyone, open your eyes. The game begins.'));
  return [
    t('📖 閉眼腳本（請房主唸出來）', '📖 The eyes-closed script (for the host to read aloud)'),
    ...steps.map((s, i) => `${i + 1}. ${s}`),
  ].join('\n');
}
