import {
  pick,
  seatLabel,
  seatStatusMark,
  TextBuilder,
  type GameUi,
  type Lang,
  type PlayerRecord,
  type Prompt,
  type RenderContext,
  type Seat,
  type Section,
  type UiButton,
  type UiMessage,
} from '@boardless/engine';
import {
  issueText,
  lobbyLines,
  rejectionText,
  roleName,
  rolesLine,
  rulesText,
  settingLabel,
  settingValue,
  teamName,
  tinyRoleName,
  winText,
} from './copy.js';
import {ROLES, TEAM_OF, type EndReason, type RoleId, type Team} from './roles.js';
import type {Choice, Reveal, Shot, WerewolfAction, WerewolfView} from './rules.js';
import type {WerewolfSettings} from './settings.js';

/**
 * 狼人殺's screens, 繁體中文 and English, drawn from views only (S1, S3). Three rules shape them (S4, the friends'
 * game): **the board is public** — the same for every role; **no secret is ever in a message's text** — a role, what
 * it knows and what a night pick means are in the 👁 popup; and **the night prompt is the same for everyone** who has
 * one, and so is a dead player's "last words / ability" step, so a glance at a phone tells nothing.
 */

const ICON = '🐺';

const sep = (lang: Lang): string => (lang === 'en' ? ', ' : '、');

/** "1 號 小明、4 號 Amy". */
function names(seats: readonly Seat[], ctx: RenderContext): string {
  return seats.map((s) => seatLabel(s, ctx)).join(sep(ctx.lang));
}

/** "1、4 號" / "#1, #4": numbers only, for short lines. */
function numbers(seats: readonly Seat[], lang: Lang): string {
  return lang === 'en' ? seats.map((s) => `#${s}`).join(', ') : `${seats.join('、')} 號`;
}

/** "1 小明": the compact form of buttons and vote lists. */
function compact(seat: Seat, ctx: RenderContext): string {
  const name = ctx.seats.find((s) => s.seat === seat)?.name;
  return name ? `${seat} ${name}` : String(seat);
}

const livingOf = (view: WerewolfView): Seat[] => view.alive.flatMap((a, i) => (a ? [i + 1] : []));

const deathOf = (view: WerewolfView, seat: Seat) => view.deaths.find((d) => d.seat === seat);

/** Day `n`'s shots in the order they happened: a hunter who died in the night shoots before the vote, an exiled one after it. */
function shotsOf(view: WerewolfView, n: number): {dawn: Shot[]; exile: Shot[]} {
  const shots = view.shots.filter((s) => s.day === n);
  const exiled = (s: Shot) => deathOf(view, s.hunter)?.cause === 'exile';
  return {dawn: shots.filter((s) => !exiled(s)), exile: shots.filter(exiled)};
}

function endText(reason: EndReason | null, lang: Lang): string {
  const t = pick(lang);
  switch (reason) {
    case 'wolves_dead':
      return t('🏆 好人陣營獲勝！狼人全數出局。', '🏆 Good wins! Every werewolf is out.');
    case 'gods_dead':
      return t('🐺 狼人陣營獲勝！神職全數出局。', '🐺 The wolves win! Every god is out.');
    case 'villagers_dead':
      return t('🐺 狼人陣營獲勝！平民全數出局。', '🐺 The wolves win! Every villager is out.');
    case 'good_dead':
      return t('🐺 狼人陣營獲勝！好人全數出局。', '🐺 The wolves win! Every good player is out.');
    default:
      return t('🏁 遊戲結束', '🏁 Game over');
  }
}

/** "第 2 夜" / "Night 2", "第 2 天" / "Day 2". */
const nightName = (n: number, lang: Lang): string => pick(lang)(`第 ${n} 夜`, `Night ${n}`);
const dayName = (n: number, lang: Lang): string => pick(lang)(`第 ${n} 天`, `Day ${n}`);

// --- the board ----------------------------------------------------------------------------------------------------

/**
 * The vote outcome in a few words: who was exiled, the idiot's reveal, a tie — which the day's vote sends to one PK
 * under the table's rule — or nobody.
 */
function revealOutcome(r: Reveal, view: WerewolfView, ctx: RenderContext): string {
  const t = pick(ctx.lang);
  if (r.exiled !== null) {
    // An idiot "exiled" showed the card and lives (06 §5).
    return r.idiot
      ? t(
          `${seatLabel(r.exiled, ctx)} 翻牌：是白痴，免於放逐`,
          `${seatLabel(r.exiled, ctx)} shows the card: the Idiot, not exiled`,
        )
      : t(`${seatLabel(r.exiled, ctx)} 被放逐`, `${seatLabel(r.exiled, ctx)} is exiled`);
  }
  if (r.top.length > 1) {
    return r.kind === 'day' && view.settings.exileTie === 'pk'
      ? t(`${numbers(r.top, 'zh')}平票 → PK`, `${numbers(r.top, 'en')} tied → a PK`)
      : t(
          `${numbers(r.top, 'zh')}平票：沒有人被放逐`,
          `${numbers(r.top, 'en')} tied: nobody is exiled`,
        );
  }
  return t('沒有人得票：沒有人被放逐', 'Nobody got a vote: nobody is exiled');
}

/** "💥 3 號 小王（獵人）開槍帶走了 7 號 阿傑". */
function shotLine(shot: {hunter: Seat; target: Seat}, ctx: RenderContext): string {
  return pick(ctx.lang)(
    `💥 ${seatLabel(shot.hunter, ctx)}（獵人）開槍帶走了 ${seatLabel(shot.target, ctx)}`,
    `💥 ${seatLabel(shot.hunter, ctx)} (the Hunter) shot ${seatLabel(shot.target, ctx)}`,
  );
}

/**
 * What has happened so far, night by night and day by day (the board's log, like Avalon's quest log): who died in the
 * night — never how — the hunter's shots, and each day's vote. Public facts only, the same for every role (S4).
 */
function gameLog(view: WerewolfView, ctx: RenderContext): string[] {
  const t = pick(ctx.lang);
  const lines: string[] = [];
  for (let n = 1; n <= view.day; n++) {
    const dead = view.deaths
      .filter((d) => d.night === n)
      .map((d) => d.seat)
      .sort((a, b) => a - b);
    lines.push(
      dead.length > 0
        ? `💀 ${nightName(n, ctx.lang)}${t('：', ': ')}${names(dead, ctx)}`
        : `☀️ ${nightName(n, ctx.lang)}${t('：平安夜', ': nobody died')}`,
    );
    const shots = shotsOf(view, n);
    for (const s of shots.dawn) lines.push(shotLine(s, ctx));
    const reveals = view.reveals.filter((r) => r.day === n);
    reveals.forEach((r) => {
      lines.push(
        `${r.kind === 'pk' ? '⚖️' : '🗳️'} ${dayName(n, ctx.lang)}${r.kind === 'pk' ? ' PK' : ''}${t('：', ': ')}` +
          revealOutcome(r, view, ctx),
      );
    });
    for (const s of shots.exile) lines.push(shotLine(s, ctx));
  }
  return lines;
}

/** What is happening now, under the seats. */
function statusLines(view: WerewolfView, ctx: RenderContext): string[] {
  const t = pick(ctx.lang);
  switch (view.stage) {
    case 'night':
      return [
        t('🌙 天黑請閉眼：大家完成夜晚行動…', '🌙 Night falls: everyone makes their night move…'),
        view.wolvesDecided
          ? t('🐺 狼人：已經決定了', '🐺 The wolves: decided')
          : t('🐺 狼人：還在選…', '🐺 The wolves: still choosing…'),
      ];
    case 'death': {
      const step = view.step!;
      return [
        step.lastWords
          ? t(
              `💬 ${seatLabel(step.seat, ctx)} 出局：遺言時間（有技能也在這時發動）`,
              `💬 ${seatLabel(step.seat, ctx)} is out: last words (and any ability)`,
            )
          : t(
              `⏳ ${seatLabel(step.seat, ctx)} 出局：沒有遺言，等他決定是否發動技能…`,
              `⏳ ${seatLabel(step.seat, ctx)} is out: no last words; any ability now…`,
            ),
      ];
    }
    case 'speech': {
      const sp = view.speeches!;
      const speaker = sp.speaker;
      if (speaker === null) return [];
      const next = sp.order.slice(sp.at + 1);
      const head =
        sp.kind === 'pk'
          ? t(
              `⚖️ PK 發言：${seatLabel(speaker, ctx)}（${sp.at + 1}/${sp.order.length}）`,
              `⚖️ PK speech: ${seatLabel(speaker, ctx)} (${sp.at + 1}/${sp.order.length})`,
            )
          : t(
              `🗣️ ${seatLabel(speaker, ctx)} 發言中（${sp.at + 1}/${sp.order.length}）`,
              `🗣️ ${seatLabel(speaker, ctx)} is speaking (${sp.at + 1}/${sp.order.length})`,
            );
      return next.length > 0
        ? [head, t(`接下來：${numbers(next, 'zh')}`, `Then: ${numbers(next, 'en')}`)]
        : [head];
    }
    case 'vote': {
      const v = view.vote!;
      const count = `${v.voted.length}/${v.voters.length}`;
      return [
        v.kind === 'pk'
          ? t(
              `⚖️ PK 投票中（${numbers(v.candidates, 'zh')}）${count}`,
              `⚖️ PK vote (${numbers(v.candidates, 'en')}): ${count}`,
            )
          : t(`🗳️ 放逐投票中 ${count}`, `🗳️ Exile vote: ${count}`),
      ];
    }
    case 'over':
      return [endText(view.reason, ctx.lang)];
    default:
      return [];
  }
}

function board(view: WerewolfView, ctx: RenderContext): UiMessage {
  const t = pick(ctx.lang);
  const b = new TextBuilder();
  b.line(`${ICON} ${t('狼人殺', 'Werewolf')}｜${t('桌號', 'table')} ${ctx.code}`);
  b.line();
  const living = livingOf(view).length;
  const when =
    view.stage === 'night'
      ? `🌙 ${nightName(view.night, ctx.lang)}`
      : view.stage === 'over'
        ? t('🏁 遊戲結束', '🏁 Game over')
        : `☀️ ${dayName(view.day, ctx.lang)}`;
  b.line(`${when}${t(`｜存活 ${living}/${view.players}`, ` · ${living}/${view.players} alive`)}`);
  b.line();
  for (const info of ctx.seats) {
    const s = info.seat;
    const who =
      ` ${seatLabel(s, ctx)}` +
      (info.host ? ' 🏠' : '') +
      (s === ctx.me ? t('（你）', ' (you)') : '') +
      seatStatusMark(info);
    // What the seat is in the game, after a wide space: 💀 out, what it has shown, its turn, its vote.
    const marks: string[] = [];
    const role = view.roles?.[s - 1];
    if (!view.alive[s - 1]) marks.push('💀');
    if (view.stage === 'over' && role) {
      marks.push(roleName(role, ctx.lang) + (view.winner === TEAM_OF[role] ? ' 🏆' : ''));
    } else {
      if (view.shots.some((x) => x.hunter === s)) marks.push(t('獵人', 'Hunter'));
      if (view.idiot === s) marks.push(t('🃏 白痴', '🃏 Idiot'));
      if (view.step?.seat === s) marks.push('💬');
      if (view.speeches?.speaker === s) marks.push('🗣️');
      if (view.speeches?.kind === 'pk' && view.speeches.order.includes(s)) marks.push('⚖️');
      if (view.vote) {
        if (view.vote.kind === 'pk' && view.vote.candidates.includes(s)) marks.push('⚖️');
        if (view.vote.voters.includes(s)) marks.push(view.vote.voted.includes(s) ? '✅' : '⏳');
      }
    }
    b.line(marks.length > 0 ? `${who}　${marks.join(' ')}` : who);
  }
  const log = gameLog(view, ctx);
  if (log.length > 0) {
    b.line();
    for (const line of log) b.line(line);
  }
  const status = statusLines(view, ctx);
  if (status.length > 0) {
    b.line();
    for (const line of status) b.line(line);
  }
  return b.build({silent: true});
}

// --- the prompts --------------------------------------------------------------------------------------------------

/** Seat buttons, three to a row (four from ten seats), ✓ on the one chosen. */
function seatRows(
  seats: readonly Seat[],
  ctx: RenderContext,
  chosen: (seat: Seat) => boolean,
): UiButton[][] {
  const width = seats.length > 9 ? 4 : 3;
  const rows: UiButton[][] = [];
  for (let i = 0; i < seats.length; i += width) {
    rows.push(
      seats.slice(i, i + width).map((s) => ({
        label: `${compact(s, ctx)}${chosen(s) ? ' ✓' : ''}`,
        option: String(s),
      })),
    );
  }
  return rows;
}

/** "7 號 小林", "沒有人": a pick as the prompt shows it. */
function choiceText(choice: Choice, ctx: RenderContext): string {
  const t = pick(ctx.lang);
  if (choice === null) return t('還沒有', 'nobody yet');
  return choice === 0 ? t('🙅 不選', '🙅 nobody') : seatLabel(choice, ctx);
}

/**
 * The night prompt: **the same for every role** (S4) — the same words and the same buttons, a living seat each, 🙅
 * and ✅ — so in person nobody can tell from a glance what anyone is doing. A pick can be changed until ✅ 確定 (the
 * live check, 2026-10-05: a tap by mistake, a wolves' tie); what it means (kill, protect, check, save or poison, or
 * just a "suspect") is in the 👁 popup the runtime puts under it. ✅ is grey until there is a pick, and once it is
 * confirmed — which depends on the seat's own pick, never on its role.
 */
function nightPrompt(p: Prompt<WerewolfAction>, view: WerewolfView, ctx: RenderContext): UiMessage {
  const t = pick(ctx.lang);
  const b = new TextBuilder().line(`🌙 ${nightName(view.night, ctx.lang)}`).line();
  if (view.myConfirmed) {
    b.line(t('✅ 已確定：', '✅ Confirmed: ') + choiceText(view.myPick, ctx));
    b.line(t('（等天亮…）', '(Waiting for dawn…)'));
  } else {
    b.line(
      t(
        '選一位玩家（或「🙅 不選」），再按「✅ 確定」。',
        'Pick a player (or "🙅 Nobody"), then tap "✅ Confirm".',
      ),
    );
    b.line(
      t(
        '這一選是什麼意思，看你的身分：按「👁 看身分」。',
        'What the pick does depends on your role: tap "👁 Show my role".',
      ),
    );
    // In person the night waits for every living player's ✅ — a villager's too, or only the host's ⏭️ ends it (the
    // owner's live check): said to everyone alike.
    if (view.settings.decoys) {
      b.line(
        t(
          '每個人都要按「✅ 確定」，平民也是：大家都確定了，天才會亮。',
          'Everyone taps "✅ Confirm", villagers too: dawn comes once everyone has.',
        ),
      );
    }
    b.line();
    b.line(t('已選：', 'Picked: ') + choiceText(view.myPick, ctx));
  }
  // What 👁 keeps up to date tonight (the owner's live check): every role named, so the line is the same for all (S4).
  b.line();
  b.line(
    t(
      '👁 看身分會隨時更新：狼人看隊友選了誰，女巫看今晚誰被刀（還有解藥時），預言家看查驗結果。',
      '👁 stays up to date: wolves see their packmates’ picks, the witch who was attacked (while she has the antidote), the seer what the checks showed.',
    ),
  );
  b.line(
    view.wolvesDecided
      ? t('🐺 狼人：已經決定了', '🐺 The wolves: decided')
      : t('🐺 狼人：還在選…', '🐺 The wolves: still choosing…'),
  );
  if (p.options.length === 0) return b.build({peek: true});
  const confirm: UiButton = p.options.some((o) => o.arg === 'ok')
    ? {label: t('✅ 確定', '✅ Confirm'), option: 'ok', style: 'success'}
    : {
        label: view.myConfirmed ? t('✅ 已確定', '✅ Confirmed') : t('✅ 確定', '✅ Confirm'),
        disabled: true,
      };
  return b.build({
    peek: true,
    buttons: [
      ...seatRows(livingOf(view), ctx, (s) => view.myPick === s),
      [{label: t('🙅 不選', '🙅 Nobody') + (view.myPick === 0 ? ' ✓' : ''), option: '0'}],
      [confirm],
    ],
  });
}

/**
 * A dead player's step: **the same for everyone who dies** — their last words (when they have them), and the moment
 * to use an ability. Only a hunter's aim is ever accepted; everyone else's tap gets a popup and they tap ⏭️, so a
 * hunter who doesn't shoot stays hidden. Once the hunter has aimed, the confirm button shows.
 */
function deathPrompt(p: Prompt<WerewolfAction>, view: WerewolfView, ctx: RenderContext): UiMessage {
  const t = pick(ctx.lang);
  const step = view.step;
  const b = new TextBuilder().line(t('💀 你出局了。', '💀 You are out.')).line();
  if (step?.lastWords) {
    b.line(
      ctx.mode === 'online'
        ? t(
            '💬 遺言時間：你打的字會轉給同桌的每個人。',
            '💬 Your last words: what you type goes to everyone at the table.',
          )
        : t('💬 遺言時間：直接說給大家聽。', '💬 Your last words: say them out loud.'),
    );
  } else {
    b.line(t('（這次沒有遺言。）', '(No last words this time.)'));
  }
  b.line(
    t(
      '有出局時能發動的技能，就點一位玩家；沒有就按「⏭️ 結束」。',
      'If you have an ability to use now, tap a player; if not, tap "⏭️ Done".',
    ),
  );
  if (view.aim !== null) {
    b.line().line(t(`已選：${seatLabel(view.aim, ctx)}`, `Picked: ${seatLabel(view.aim, ctx)}`));
  }
  const confirm = p.options.some((o) => o.arg === 'ok') && view.aim !== null;
  return b.build({
    peek: true,
    buttons: [
      ...seatRows(livingOf(view), ctx, (s) => view.aim === s),
      [{label: t('⏭️ 結束', '⏭️ Done'), option: 'x'}],
      ...(confirm
        ? [
            [
              {
                label: t(
                  `💥 確定開槍 ${seatLabel(view.aim!, ctx)}`,
                  `💥 Shoot ${seatLabel(view.aim!, ctx)}`,
                ),
                option: 'ok',
                style: 'danger' as const,
              },
            ],
          ]
        : []),
    ],
  });
}

function speechPrompt(view: WerewolfView, ctx: RenderContext): UiMessage {
  const t = pick(ctx.lang);
  const sp = view.speeches;
  const where = sp ? `${sp.at + 1}/${sp.order.length}` : '';
  const head =
    sp?.kind === 'pk'
      ? t(`⚖️ PK：輪到你發言（${where}）`, `⚖️ PK: your turn to speak (${where})`)
      : t(
          `🗣️ 輪到你發言（${dayName(view.day, 'zh')}，${where}）`,
          `🗣️ Your turn to speak (${dayName(view.day, 'en')}, ${where})`,
        );
  return new TextBuilder()
    .line(head)
    .line()
    .line(
      ctx.mode === 'online'
        ? t('你打的字會轉給同桌的每個人。', 'What you type goes to everyone at the table.')
        : t('直接說給大家聽。', 'Just talk to the table.'),
    )
    .line(t('說完按「⏭️ 結束發言」。', 'Tap "⏭️ Done" when you have finished.'))
    .build({buttons: [[{label: t('⏭️ 結束發言', '⏭️ Done'), option: 'x'}]]});
}

/**
 * The exile vote (and the PK's): a candidate or 🙅, which can change, then ✅ 確定 (the owner's live check, 2026-10-05:
 * a tap by mistake was a vote cast, and the last one revealed the vote at once). Once confirmed, the prompt says the
 * vote without buttons; the last confirmation reveals the vote.
 */
function votePrompt(p: Prompt<WerewolfAction>, view: WerewolfView, ctx: RenderContext): UiMessage {
  const t = pick(ctx.lang);
  const v = view.vote!;
  const b = new TextBuilder();
  if (v.kind === 'pk') {
    b.line(
      t(
        `⚖️ ${dayName(v.day, 'zh')} PK 投票：${names(v.candidates, ctx)}`,
        `⚖️ ${dayName(v.day, 'en')}, the PK vote: ${names(v.candidates, ctx)}`,
      ),
    );
  } else {
    b.line(t(`🗳️ ${dayName(v.day, 'zh')}放逐投票`, `🗳️ ${dayName(v.day, 'en')}: the exile vote`));
  }
  const ballot = view.myVote === 0 ? t('🙅 棄票', '🙅 abstain') : choiceText(view.myVote, ctx);
  b.line();
  if (view.myVoteConfirmed) {
    return b
      .line(t('✅ 你投了：', '✅ Your vote: ') + ballot)
      .line(t('（等大家投完…）', '(Waiting for the others…)'))
      .build();
  }
  b.line(
    t(
      '投給你想放逐的人，或按「🙅 棄票」，再按「✅ 確定」。',
      'Vote for who should leave, or tap "🙅 Abstain", then "✅ Confirm".',
    ),
  )
    .line(t('確定前都可以改。', 'You can change it until you confirm.'))
    .line()
    .line(t('已選：', 'Picked: ') + ballot);
  const confirm: UiButton = p.options.some((o) => o.arg === 'ok')
    ? {label: t('✅ 確定', '✅ Confirm'), option: 'ok', style: 'success'}
    : {label: t('✅ 確定', '✅ Confirm'), disabled: true};
  return b.build({
    buttons: [
      ...seatRows(v.candidates, ctx, (s) => view.myVote === s),
      [{label: t('🙅 棄票', '🙅 Abstain') + (view.myVote === 0 ? ' ✓' : ''), option: '0'}],
      [confirm],
    ],
  });
}

function prompt(p: Prompt<WerewolfAction>, view: WerewolfView, ctx: RenderContext): UiMessage {
  switch (p.key) {
    case 'night':
      return nightPrompt(p, view, ctx);
    case 'death':
      return deathPrompt(p, view, ctx);
    case 'speech':
      return speechPrompt(view, ctx);
    default:
      return votePrompt(p, view, ctx);
  }
}

/** A prompt whose phase is over is deleted: the board and the vote section say what came of it (like Avalon). */
function retired(): null {
  return null;
}

// --- the vote section --------------------------------------------------------------------------------------------

/** One revealed vote, seat by seat (06 §5): "5 號 Ken：4 票（1、2、3、8）". */
function revealLines(r: Reveal, view: WerewolfView, ctx: RenderContext): string[] {
  const t = pick(ctx.lang);
  const votersOf = (c: Seat) => r.ballots.flatMap((b, i) => (b === c ? [i + 1] : []));
  const lines = r.candidates
    .map((c) => ({c, by: votersOf(c)}))
    .filter((x) => x.by.length > 0)
    .sort((a, b) => b.by.length - a.by.length || a.c - b.c)
    .map(({c, by}) =>
      t(
        `${seatLabel(c, ctx)}：${by.length} 票（${by.join('、')}）`,
        `${seatLabel(c, ctx)}: ${by.length} vote${by.length === 1 ? '' : 's'} (${by.join(', ')})`,
      ),
    );
  const abstained = r.ballots.flatMap((b, i) => (b === 0 ? [i + 1] : []));
  if (abstained.length > 0) {
    lines.push(t(`棄票：${numbers(abstained, 'zh')}`, `Abstained: ${numbers(abstained, 'en')}`));
  }
  // The voters a deadline (or ⏭️, or leaving) overtook, and why (04 §1: a default is said aloud): a pick they hadn't
  // confirmed counted, a missing vote was an abstention (06 §12).
  const late = r.late ?? missedVotes(r);
  if (late.length > 0) {
    const lapse = view.lapses.find(
      (l) => l.stage === 'vote' && l.day === r.day && l.seats.join() === late.join(),
    );
    const by = lapse?.by ?? 'timeout';
    const why =
      by === 'host'
        ? t('房主略過', 'the host skipped')
        : by === 'absent'
          ? t('已離開', 'left the table')
          : t('時間到', 'time ran out');
    const mark = by === 'host' ? '⏭️' : by === 'absent' ? '🚪' : '⏰';
    const missed = late.filter((s) => r.ballots[s - 1] === null);
    const stood = late.filter((s) => r.ballots[s - 1] !== null);
    if (stood.length > 0) {
      lines.push(
        t(
          `${mark} ${numbers(stood, 'zh')}沒按確定（${why}）：以選好的為準`,
          `${mark} ${numbers(stood, 'en')} did not confirm (${why}): the pick counts`,
        ),
      );
    }
    if (missed.length > 0) {
      lines.push(
        t(
          `${mark} ${numbers(missed, 'zh')}沒投票（${why}）：算作棄票`,
          `${mark} ${numbers(missed, 'en')} did not vote (${why}): counted as abstaining`,
        ),
      );
    }
  }
  return lines;
}

/** The voters whose ballot never came (a deadline, the host's ⏭️, a seat that left). */
const missedVotes = (r: Reveal): Seat[] => r.voters.filter((s) => r.ballots[s - 1] === null);

/**
 * The day section (the live check, 2026-10-05: a message for every dawn and every shot felt like spam): **one message
 * for the latest day, edited in place** — the night's deaths (never how), a shot, the vote seat by seat with its PK,
 * what came of it, the idiot's card, an exiled hunter's shot. Like Avalon's vote section it is silent: the next prompt
 * buzzes. The board keeps every day's line; `/history` and 📜 every vote. Public facts, the same for every role (S4).
 */
function sections(view: WerewolfView, ctx: RenderContext): Section[] {
  const n = view.day;
  if (n === 0) return [{key: 'day', message: null}];
  const t = pick(ctx.lang);
  const b = new TextBuilder()
    .line(t(`📊 ${dayName(n, 'zh')}的結果`, `📊 ${dayName(n, 'en')}: what happened`))
    .line();
  const dead = view.deaths
    .filter((d) => d.night === n)
    .map((d) => d.seat)
    .sort((a, b) => a - b);
  b.line(
    dead.length > 0
      ? t(
          `🌙 ${nightName(n, 'zh')}出局：${names(dead, ctx)}`,
          `🌙 ${nightName(n, 'en')}: ${names(dead, ctx)} died`,
        )
      : t(
          `🌙 ${nightName(n, 'zh')}：平安夜，沒有人出局`,
          `🌙 ${nightName(n, 'en')}: a quiet night, nobody died`,
        ),
  );
  const shots = shotsOf(view, n);
  for (const s of shots.dawn) b.line(shotLine(s, ctx));
  for (const r of view.reveals.filter((x) => x.day === n)) {
    b.line();
    b.line(
      r.kind === 'pk'
        ? t(
            `⚖️ PK 投票（${numbers(r.candidates, 'zh')}）`,
            `⚖️ The PK vote (${numbers(r.candidates, 'en')})`,
          )
        : t('🗳️ 放逐投票', '🗳️ The exile vote'),
    );
    for (const line of revealLines(r, view, ctx)) b.line(line);
    b.line(`→ ${revealOutcome(r, view, ctx)}`);
    if (r.idiot) {
      b.line(
        view.settings.idiotImmune
          ? t(
              '🃏 白痴之後不能投票，也不會再被放逐',
              '🃏 The Idiot votes no more, and can’t be exiled now',
            )
          : t('🃏 白痴之後不能投票', '🃏 The Idiot votes no more'),
      );
    }
  }
  for (const s of shots.exile) b.line(shotLine(s, ctx));
  return [{key: 'day', message: b.build({silent: true})}];
}

// --- announcements ------------------------------------------------------------------------------------------------

/**
 * The only announcement is the end. Dawn, a hunter's shot and the idiot's card are in the day section, edited in
 * place (the live check, 2026-10-05): they no longer add a message each.
 */
function announce(before: WerewolfView, after: WerewolfView, ctx: RenderContext): UiMessage[] {
  return before.stage !== 'over' && after.stage === 'over'
    ? [{text: endText(after.reason, ctx.lang)}]
    : [];
}

// --- the role card and 👁 ------------------------------------------------------------------------------------------

/** The role card: the same text for every role (S4), no secret in it — the role is in the 👁 popup. */
function roleCard(view: WerewolfView, ctx: RenderContext): UiMessage {
  const t = pick(ctx.lang);
  return new TextBuilder()
    .line(t('🎭 你的身分：按下面的「👁 看身分」', '🎭 Your role: press "👁 Show my role" below'))
    .line(
      t(
        '（會跳出一個小視窗，按確定就關掉，畫面上不會留下）',
        '(A small window pops up and closes on OK: nothing stays on the screen.)',
      ),
    )
    .line()
    .line(t('本局角色：', 'Roles in this game: ') + rolesLine(view.inPlay, ctx.lang))
    .line(t('勝利條件：', 'To win: ') + winText(view.settings.win, ctx.lang))
    .line(
      t(
        '只有你能看；/role 可以再傳一次這張卡。',
        'Only you can see it; /role sends this card again.',
      ),
    )
    .build({protect: true, silent: true});
}

/** "7 號" / "#7", "空刀"…: a pick in the popup's few characters. */
function shortChoice(choice: Choice, lang: Lang, none: [string, string]): string {
  if (choice === null) return pick(lang)('未選', 'none yet');
  return choice === 0 ? pick(lang)(...none) : pick(lang)(`${choice} 號`, `#${choice}`);
}

/**
 * The 👁 popup (≤ 200 characters): the role, what it knows, and — at night — what a pick means for it and what it
 * picked. Seat numbers only, so it fits at twelve seats.
 */
function peek(view: WerewolfView, ctx: RenderContext): string {
  const t = pick(ctx.lang);
  const role = view.myRole;
  if (role === null || view.myTeam === null || view.me === null) {
    return t('你不在這局遊戲裡', "You're not in this game");
  }
  const parts = [
    t(
      `你是${roleName(role, 'zh')}（${teamName(view.myTeam, 'zh')}）`,
      `You are the ${roleName(role, 'en')} (${teamName(view.myTeam, 'en')})`,
    ),
  ];
  const dead = !view.alive[view.me - 1];
  if (dead) parts.push(t('已出局', 'out'));
  const night = view.stage === 'night' && view.task !== null;
  switch (role) {
    case 'wolf': {
      // The pack, the dead ones said as such (they still count: a wolf knows whom it lost).
      const mates = (view.pack ?? []).filter((s) => s !== view.me);
      const living = mates.filter((s) => view.alive[s - 1]);
      const out = mates.filter((s) => !view.alive[s - 1]);
      parts.push(
        mates.length === 0
          ? t('只有你一隻狼', 'the only werewolf')
          : t(
              `狼隊友：${living.length > 0 ? numbers(living, 'zh') : '都出局了'}` +
                (out.length > 0 && living.length > 0 ? `（${numbers(out, 'zh')}已出局）` : ''),
              `pack: ${living.length > 0 ? numbers(living, 'en') : 'all out'}` +
                (out.length > 0 && living.length > 0 ? ` (${numbers(out, 'en')} out)` : ''),
            ),
      );
      if (view.packPicks) {
        // The pack's picks as they come, ✓ once confirmed: a tie is broken before the last wolf confirms.
        parts.push(
          t('今晚：', 'tonight: ') +
            view.packPicks
              .map(
                (p) =>
                  `${p.seat}→${shortChoice(p.pick, ctx.lang, ['空刀', 'no kill'])}${p.confirmed ? '✓' : ''}`,
              )
              .join(t('、', ', ')),
        );
        if (!view.myConfirmed) {
          parts.push(
            t(
              '點座號＝刀人（🙅＝空刀），再按 ✅；狼人都確定才算數，最後確定的不能平票',
              'tap a seat = kill, 🙅 = none, then ✅; decided once all wolves confirm (no tie)',
            ),
          );
        }
      } else if (view.kill !== null) {
        parts.push(
          view.kill > 0
            ? t(`今晚刀 ${view.kill} 號`, `tonight: kill #${view.kill}`)
            : t('今晚空刀', 'tonight: no kill'),
        );
      }
      break;
    }
    case 'seer': {
      const checks = view.checks ?? [];
      if (checks.length > 0) {
        parts.push(
          t('查驗：', 'checked: ') +
            checks
              .map((c) =>
                t(
                  `${c.target} 號${c.wolf ? '狼人' : '好人'}`,
                  `#${c.target} ${c.wolf ? 'wolf' : 'good'}`,
                ),
              )
              .join(t('、', ', ')),
        );
      }
      if (night && !view.myConfirmed) {
        parts.push(t('點座號＝查驗，再按 ✅ 看結果', 'tap a seat = check, then ✅ for the result'));
      }
      break;
    }
    case 'witch': {
      const p = view.potions;
      if (p) {
        parts.push(
          t(
            `解藥 ${p.antidote ? 1 : 0}・毒藥 ${p.poison ? 1 : 0}`,
            `antidote ${p.antidote ? 1 : 0}, poison ${p.poison ? 1 : 0}`,
          ),
        );
      }
      if (view.witchDone) {
        const d = view.witchDone;
        parts.push(
          d.save
            ? t(`今晚救了 ${view.kill} 號`, `tonight: saved #${view.kill}`)
            : d.poison > 0
              ? t(`今晚毒了 ${d.poison} 號`, `tonight: poisoned #${d.poison}`)
              : t('今晚沒用藥', 'tonight: no potion'),
        );
      } else if (view.witchTurn) {
        // The narrator's two questions (the owner's live check, 2026-10-05): the antidote, then the poison.
        const kill = view.kill;
        const self = kill !== null && kill > 0 && kill === view.me;
        const rule = view.settings.witchSelfSave;
        const selfSave = rule === 'always' || (rule === 'first_night' && view.night === 1);
        parts.push(
          kill === null
            ? t('看不到刀口', 'you don’t see the target')
            : kill === 0
              ? t('今晚空刀', 'no one was attacked')
              : self
                ? t('今晚被刀：你自己', 'attacked: you') +
                  (p?.antidote && !selfSave ? t('（不能自救）', ' (no self-save)') : '')
                : t(`今晚被刀：${kill} 號`, `attacked: #${kill}`),
        );
        // What the pick will do once confirmed, so a tap by mistake is seen before ✅.
        const mine = view.myPick;
        if (view.witchAsks === 'save') {
          parts.push(
            t(
              `解藥：點 ${kill} 號＝救，🙅＝不救，再按 ✅（不救就接著問毒藥）`,
              `antidote: tap #${kill} = save, 🙅 = no, then ✅ (no: the poison next)`,
            ),
          );
          if (mine !== null) {
            parts.push(
              mine === 0
                ? t('已選：不救', 'picked: no save')
                : t(`已選：救 ${mine} 號`, `picked: save #${mine}`),
            );
          }
        } else {
          parts.push(
            p?.poison
              ? t(
                  '毒藥：點一位＝毒，🙅＝不用，再按 ✅',
                  'poison: tap one = poison, 🙅 = none, then ✅',
                )
              : t('毒藥用完了：按 🙅 再按 ✅', 'no poison left: 🙅, then ✅'),
          );
          if (mine !== null) {
            parts.push(
              mine === 0
                ? t('已選：不用毒', 'picked: no poison')
                : t(`已選：毒 ${mine} 號`, `picked: poison #${mine}`),
            );
          }
        }
      } else if (night) {
        parts.push(t('等狼人決定後再選', 'wait for the wolves, then choose'));
      }
      break;
    }
    case 'guard':
      if (view.guardLast !== null) {
        parts.push(
          t(
            `昨晚守 ${view.guardLast} 號，今晚不能再守`,
            `guarded #${view.guardLast} last night: not again`,
          ),
        );
      }
      if (night) {
        parts.push(
          !view.myConfirmed
            ? t('點座號＝守護（🙅＝空守），再按 ✅', 'tap a seat = guard (🙅 = none), then ✅')
            : view.myPick === 0
              ? t('今晚空守', 'tonight: nobody')
              : t(`今晚守 ${view.myPick} 號`, `tonight: guard #${view.myPick}`),
        );
      }
      break;
    case 'hunter':
      if (view.canShoot !== null) {
        parts.push(
          view.canShoot
            ? t('現在可以開槍：點一位，再確定', 'you may shoot now: tap one, then confirm')
            : t('你是被毒死的，不能開槍', 'you were poisoned: no shot'),
        );
      } else {
        parts.push(
          t('出局時可開槍帶走一人（被毒死不行）', 'when out, you may shoot one (not if poisoned)'),
        );
      }
      break;
    case 'idiot':
      parts.push(
        t(
          '被投票放逐時翻牌免死，之後不能投票',
          'voted out, you show the card and live, but vote no more',
        ),
      );
      break;
    default:
      break;
  }
  if (night && view.task === 'decoy') {
    parts.push(
      t(
        '晚上點的只是懷疑對象（賽後統計），選好按 ✅',
        'at night your pick is only a suspect (for the stats); then ✅',
      ),
    );
  }
  if (view.deadSight) {
    parts.push(
      t('全部身分：', 'everyone: ') +
        view.deadSight.map((r, i) => `${i + 1}${tinyRoleName(r, ctx.lang)}`).join(' '),
    );
  }
  return parts.join(t('｜', ' | '));
}

// --- the record, the review, the stats -----------------------------------------------------------------------------

/** "4 號：守 3｜刀 7｜救 7｜驗 5 = 狼": one night's actions, from the omniscient view (the review and the record). */
function nightActions(n: number, view: WerewolfView, ctx: RenderContext): string {
  const t = pick(ctx.lang);
  const rec = view.nights?.find((x) => x.n === n);
  if (!rec) return '';
  const roles = view.roles ?? [];
  const parts: string[] = [];
  if (rec.guard !== null) {
    parts.push(rec.guard > 0 ? t(`守 ${rec.guard}`, `guard ${rec.guard}`) : t('空守', 'no guard'));
  }
  parts.push(rec.kill > 0 ? t(`狼刀 ${rec.kill}`, `wolves ${rec.kill}`) : t('空刀', 'no kill'));
  if (rec.save) parts.push(t(`女巫救 ${rec.kill}`, `witch saves ${rec.kill}`));
  if (rec.poison > 0) parts.push(t(`女巫毒 ${rec.poison}`, `witch poisons ${rec.poison}`));
  if (rec.check) {
    const wolf = roles[rec.check.target - 1] === 'wolf';
    parts.push(
      t(
        `驗 ${rec.check.target} = ${wolf ? '狼' : '好人'}`,
        `check ${rec.check.target} = ${wolf ? 'wolf' : 'good'}`,
      ),
    );
  }
  return parts.join(t('｜', ' | '));
}

/** Two or three highlights for the review (08 §5), from the public record and the roles revealed at the end. */
function highlights(view: WerewolfView, ctx: RenderContext): string[] {
  const t = pick(ctx.lang);
  const roles = view.roles ?? [];
  const lines: string[] = [];
  const seer = roles.indexOf('seer') + 1;
  const checks = (view.nights ?? []).flatMap((n) => (n.check ? [n.check] : []));
  if (seer > 0 && checks.length > 0) {
    const found = checks.filter((c) => roles[c.target - 1] === 'wolf').length;
    lines.push(
      t(
        `🔮 預言家 ${seatLabel(seer, ctx)}：查驗 ${checks.length} 次，查到 ${found} 隻狼`,
        `🔮 The seer, ${seatLabel(seer, ctx)}: ${checks.length} checks, ${found} wolves found`,
      ),
    );
  }
  // The good player whose exile votes went to wolves most often (at least twice).
  let best: {seat: Seat; hits: number; votes: number} | undefined;
  for (let seat = 1; seat <= view.players; seat++) {
    if (roles[seat - 1] === undefined || TEAM_OF[roles[seat - 1]!] !== 'good') continue;
    const ballots = view.reveals.flatMap((r) => {
      const b = r.ballots[seat - 1];
      return b !== null && b !== undefined && b > 0 ? [b] : [];
    });
    const hits = ballots.filter((b) => roles[b - 1] === 'wolf').length;
    if (hits >= 2 && (!best || hits > best.hits)) best = {seat, hits, votes: ballots.length};
  }
  if (best) {
    lines.push(
      t(
        `🎯 最會投票：${seatLabel(best.seat, ctx)}（${best.votes} 票裡 ${best.hits} 票投給狼人）`,
        `🎯 Sharpest vote: ${seatLabel(best.seat, ctx)} (${best.hits} of ${best.votes} votes on wolves)`,
      ),
    );
  }
  const survivors = roles.flatMap((r, i) => (r === 'wolf' && view.alive[i] ? [i + 1] : []));
  if (view.winner === 'wolves' && survivors.length > 0) {
    lines.push(
      t(
        `🐺 活到最後的狼：${names(survivors, ctx)}`,
        `🐺 The wolves still standing: ${names(survivors, ctx)}`,
      ),
    );
  }
  return lines;
}

/** "好人陣營：1 號 小明（預言家）、…": each side, every seat and its role. */
function sideLine(team: Team, view: WerewolfView, ctx: RenderContext): string {
  const t = pick(ctx.lang);
  const roles = view.roles ?? [];
  const seats = roles
    .flatMap((r, i) => (TEAM_OF[r] === team ? [{seat: i + 1, role: r}] : []))
    .map(
      ({seat, role}) =>
        `${seatLabel(seat, ctx)}${t(`（${roleName(role, 'zh')}）`, ` (${roleName(role, 'en')})`)}`,
    );
  return `${teamName(team, ctx.lang)}${t('：', ': ')}${seats.join(sep(ctx.lang))}`;
}

/** The day's outcome in a few words, for the review: who was exiled, and how the vote went. */
function dayLine(n: number, view: WerewolfView, ctx: RenderContext): string[] {
  const t = pick(ctx.lang);
  const reveals = view.reveals.filter((r) => r.day === n);
  return reveals.map((r) => {
    const votes = r.exiled === null ? 0 : r.ballots.filter((b) => b === r.exiled).length;
    const head = `${dayName(n, ctx.lang)}${r.kind === 'pk' ? ' PK' : ''}${t('：', ': ')}`;
    const tail = r.exiled !== null ? t(`（${votes} 票）`, ` (${votes} votes)`) : '';
    return head + revealOutcome(r, view, ctx) + tail;
  });
}

/**
 * The post-game review (復盤, 06 §11), from the omniscient view: every role, each night's actions — the guard, the
 * wolves, the witch, the seer — each day's exile and the hunter's shots, then the highlights. Players love this part.
 */
function summary(view: WerewolfView, ctx: RenderContext): UiMessage[] {
  const t = pick(ctx.lang);
  const lines = [
    t(`📜 復盤｜狼人殺 ${ctx.code}`, `📜 Review | Werewolf ${ctx.code}`),
    endText(view.reason, ctx.lang),
    '',
    sideLine('good', view, ctx),
    sideLine('wolves', view, ctx),
    '',
  ];
  const last = Math.max(view.night, view.day);
  for (let n = 1; n <= last; n++) {
    const actions = nightActions(n, view, ctx);
    if (actions) lines.push(`🌙 ${nightName(n, ctx.lang)}${t('：', ': ')}${actions}`);
    if (n <= view.day) {
      const shots = shotsOf(view, n);
      for (const s of shots.dawn) lines.push(shotLine(s, ctx));
      for (const line of dayLine(n, view, ctx)) lines.push(`☀️ ${line}`);
      for (const s of shots.exile) lines.push(shotLine(s, ctx));
    }
  }
  const best = highlights(view, ctx);
  if (best.length > 0) lines.push('', t('✨ 本局亮點', '✨ Highlights'), ...best);
  lines.push(
    '',
    t(
      '📜 每一天誰投給誰、每一夜誰出局：輸入 /history',
      '📜 Who voted for whom each day, who died each night: send /history',
    ),
  );
  return [{text: lines.join('\n'), silent: true}];
}

/**
 * The game's record (`/history`, 📜): every night's deaths and every day's votes, seat by seat — public facts while
 * the game runs; once it is over, every role (🐺 on the wolves' numbers) and each night's actions.
 */
function history(view: WerewolfView, ctx: RenderContext): UiMessage[] {
  const t = pick(ctx.lang);
  const wolf = (s: Seat) => (view.roles && view.roles[s - 1] === 'wolf' ? '🐺' : '');
  const lines = [t(`📜 本局紀錄｜狼人殺 ${ctx.code}`, `📜 Game record | Werewolf ${ctx.code}`), ''];
  if (view.roles) {
    lines.push(
      view.roles.map((r, i) => `${i + 1} ${roleName(r, ctx.lang)}`).join(t('｜', ' | ')),
      '',
    );
  }
  if (view.day === 0) {
    lines.push(t('（第一夜還沒結束）', '(The first night isn’t over yet.)'));
    return [{text: lines.join('\n'), silent: true}];
  }
  for (let n = 1; n <= view.day; n++) {
    const dead = view.deaths
      .filter((d) => d.night === n)
      .map((d) => d.seat)
      .sort((a, b) => a - b);
    lines.push(
      `🌙 ${nightName(n, ctx.lang)}${t('：', ': ')}` +
        (dead.length > 0
          ? t(
              `${dead.map((s) => `${s}${wolf(s)}`).join('、')} 號出局`,
              `out: ${dead.map((s) => `#${s}${wolf(s)}`).join(', ')}`,
            )
          : t('平安夜', 'nobody died')),
    );
    const actions = nightActions(n, view, ctx);
    if (actions) lines.push(`    ${actions}`);
    const reveals = view.reveals.filter((r) => r.day === n);
    const shots = shotsOf(view, n);
    const shot = (s: Shot) => ` 💥 ${s.hunter}${wolf(s.hunter)} → ${s.target}${wolf(s.target)}`;
    if (reveals.length > 0 || shots.dawn.length > 0 || shots.exile.length > 0) {
      lines.push(`☀️ ${dayName(n, ctx.lang)}`);
    }
    for (const s of shots.dawn) lines.push(shot(s));
    reveals.forEach((r) => {
      const counts = r.candidates
        .map((c) => ({c, by: r.ballots.flatMap((b, j) => (b === c ? [j + 1] : []))}))
        .filter((x) => x.by.length > 0)
        .sort((a, b) => b.by.length - a.by.length || a.c - b.c)
        .map(({c, by}) => {
          const from = by.map((s) => `${s}${wolf(s)}`).join(' ');
          return t(
            `${c} 號${wolf(c)} ${by.length} 票（${from}）`,
            `#${c}${wolf(c)} ${by.length} (${from})`,
          );
        });
      const abstained = r.ballots.flatMap((b, j) => (b === 0 ? [j + 1] : []));
      const missed = missedVotes(r);
      const label =
        r.kind === 'pk' ? t(' ⚖️ PK：', ' ⚖️ PK: ') : t(' 🗳️ 放逐投票：', ' 🗳️ Exile vote: ');
      lines.push(
        label +
          (counts.length > 0 ? counts.join(t('｜', ' | ')) : t('沒有人得票', 'no votes')) +
          (abstained.length > 0
            ? t(`｜棄票（${abstained.join(' ')}）`, ` | abstained (${abstained.join(' ')})`)
            : '') +
          (missed.length > 0
            ? t(`｜沒投（${missed.join(' ')}）`, ` | no vote (${missed.join(' ')})`)
            : ''),
      );
      lines.push(`  → ${revealOutcome(r, view, ctx)}`);
    });
    for (const s of shots.exile) lines.push(shot(s));
    lines.push('');
  }
  return [{text: lines.join('\n').trimEnd(), silent: true}];
}

/** "57%": a rate. */
const rate = (part: number, whole: number): string => `${Math.round((part / whole) * 100)}%`;

/**
 * A player's Werewolf record in words (/stats, 08 §4.3): the two sides; then (in detail) each role, the first night's
 * deaths, the exile votes cast on wolves (as good), and each god's numbers — the seer's finds, the witch's saves and
 * poisons, the guard's blocks, the hunter's shots — and the night "suspects" that were wolves.
 */
function record(r: PlayerRecord, lang: Lang, detail: boolean): string[] {
  const t = pick(lang);
  const n = (k: string, from: Record<string, number> = r.totals) => from[k] ?? 0;
  const teamLine = (['good', 'wolves'] as const)
    .flatMap((team) => {
      const x = r.teams.find((y) => y.team === team);
      return x
        ? [
            t(
              `${teamName(team, 'zh')} ${x.games} 局 ${rate(x.wins, x.games)}`,
              `${teamName(team, 'en')} ${x.games} · ${rate(x.wins, x.games)}`,
            ),
          ]
        : [];
    })
    .join(t('｜', ' | '));
  const lines = teamLine ? [teamLine] : [];
  const seer = r.byRole.seer ?? {};
  const seerLine =
    n('checks', seer) > 0
      ? t(
          `預言家查到狼 ${n('checksWolf', seer)}/${n('checks', seer)}`,
          `Seer: ${n('checksWolf', seer)}/${n('checks', seer)} wolves found`,
        )
      : '';
  if (!detail) {
    if (seerLine) lines.push(seerLine);
    return lines;
  }
  const roles = [...r.roles].sort(
    (a, b) => ROLES.indexOf(a.role as RoleId) - ROLES.indexOf(b.role as RoleId),
  );
  if (roles.length > 0) {
    lines.push('', t('角色：', 'Roles:'));
    for (const x of roles) {
      const role = x.role as RoleId;
      lines.push(
        `  ${ROLES.includes(role) ? roleName(role, lang) : x.role} ` +
          t(
            `${x.games} 局　勝 ${x.wins}（${rate(x.wins, x.games)}）`,
            `${x.games} · won ${x.wins} (${rate(x.wins, x.games)})`,
          ),
      );
    }
  }
  const play: string[] = [];
  if (n('diedNight1') > 0) {
    play.push(
      t(
        `🌙 第一晚就出局 ${n('diedNight1')} 次`,
        `🌙 Out on the first night ${n('diedNight1')} times`,
      ),
    );
  }
  const good = r.byTeam.good ?? {};
  if (n('votes', good) > 0) {
    play.push(
      t(
        `🗳️ 當好人時投了 ${n('votes', good)} 張放逐票：投中狼人 ${rate(n('votesOnWolves', good), n('votes', good))}`,
        `🗳️ As good, ${n('votes', good)} exile votes: ${rate(n('votesOnWolves', good), n('votes', good))} on wolves`,
      ),
    );
  }
  if (n('exiled', good) > 0) {
    play.push(
      t(
        `😢 當好人時被放逐 ${n('exiled', good)} 次`,
        `😢 Exiled as good ${n('exiled', good)} times`,
      ),
    );
  }
  if (seerLine) play.push(`🔮 ${seerLine}`);
  const witch = r.byRole.witch ?? {};
  if (n('saves', witch) + n('poisons', witch) > 0) {
    play.push(
      t(
        `🧪 女巫：救人 ${n('saves', witch)} 次（救到好人 ${n('savesGood', witch)}），毒人 ${n('poisons', witch)} 次（毒到狼 ${n('poisonsWolf', witch)}）`,
        `🧪 Witch: ${n('saves', witch)} saves (${n('savesGood', witch)} good), ${n('poisons', witch)} poisons (${n('poisonsWolf', witch)} wolves)`,
      ),
    );
  }
  const guard = r.byRole.guard ?? {};
  if (n('guards', guard) > 0) {
    play.push(
      t(
        `🛡️ 守衛：守了 ${n('guards', guard)} 晚，擋下 ${n('guardBlocks', guard)} 刀`,
        `🛡️ Guard: ${n('guards', guard)} nights guarded, ${n('guardBlocks', guard)} kills stopped`,
      ),
    );
  }
  const hunter = r.byRole.hunter ?? {};
  if (n('shots', hunter) > 0) {
    play.push(
      t(
        `💥 獵人：開槍 ${n('shots', hunter)} 次，帶走狼 ${n('shotsWolf', hunter)} 次`,
        `💥 Hunter: ${n('shots', hunter)} shots, ${n('shotsWolf', hunter)} wolves`,
      ),
    );
  }
  if (n('suspects') > 0) {
    play.push(
      t(
        `🤔 夜晚的懷疑：${n('suspects')} 次，猜中狼 ${n('suspectsWolf')} 次`,
        `🤔 Night suspects: ${n('suspects')}, ${n('suspectsWolf')} were wolves`,
      ),
    );
  }
  if (play.length > 0) lines.push('', ...play);
  return lines;
}

/**
 * What the host's ⏭️ would do now (06 §3's defaults), from the host's own view — never who has something to do at
 * night (that would say who has a role), never whether a dying player has aimed.
 */
function skipText(view: WerewolfView, ctx: RenderContext): string {
  const t = pick(ctx.lang);
  switch (view.stage) {
    case 'night':
      return t(
        '⏭️ 略過：還沒完成夜晚行動的人，今晚就當作不行動。',
        "⏭️ Skip: whoever hasn't made their night move makes none tonight.",
      );
    case 'death':
      return view.step
        ? t(
            `⏭️ 略過：結束 ${seatLabel(view.step.seat, ctx)} 的遺言與技能時間。`,
            `⏭️ Skip: end ${seatLabel(view.step.seat, ctx)}'s last words and ability.`,
          )
        : t('⏭️ 現在沒有要等的人。', '⏭️ Nobody is being waited for.');
    case 'speech':
      return view.speeches?.speaker
        ? t(
            `⏭️ 略過：結束 ${seatLabel(view.speeches.speaker, ctx)} 的發言，換下一位。`,
            `⏭️ Skip: end ${seatLabel(view.speeches.speaker, ctx)}'s speech; the next one speaks.`,
          )
        : t('⏭️ 現在沒有要等的人。', '⏭️ Nobody is being waited for.');
    case 'vote': {
      // Never who has picked: a ballot is secret until the reveal.
      const v = view.vote!;
      const missing = v.voters.filter((s) => !v.voted.includes(s));
      return t(
        `⏭️ 略過：還沒按確定的 ${numbers(missing, 'zh')}，選好的就算數，沒選的算作棄票；然後公布結果。`,
        `⏭️ Skip: ${numbers(missing, 'en')} haven't confirmed — a pick made counts, none is an abstention; then the votes are revealed.`,
      );
    }
    default:
      return t('⏭️ 現在沒有要等的人。', '⏭️ Nobody is being waited for.');
  }
}

/** A relayed message's label on one of the game's channels (06 §8). */
function channel(name: string, lang: Lang): string {
  const t = pick(lang);
  switch (name) {
    case 'wolves':
      return t('🐺 狼人', '🐺 Wolves');
    case 'dead':
      return t('👻 出局者', '👻 The dead');
    case 'speech':
      return '🗣️';
    case 'lastwords':
      return t('💬 遺言', '💬 Last words');
    default:
      return '💬';
  }
}

export const werewolfUi: GameUi<WerewolfView, WerewolfAction, WerewolfSettings> = {
  // The 🖼 role picture: one per role, in assets/roles (placeholders until real art replaces them).
  roleImage: (view) => (view.myRole ? `roles/${view.myRole}` : undefined),
  name: (lang) => pick(lang)('狼人殺', 'Werewolf'),
  icon: ICON,
  board,
  prompt,
  retired,
  sections,
  announce,
  roleCard,
  peek,
  summary,
  history,
  lobby: lobbyLines,
  rules: rulesText,
  settingLabel,
  settingValue,
  issue: issueText,
  rejection: rejectionText,
  skipText,
  channel,
  record,
  ack: (action, lang) => {
    const t = pick(lang);
    switch (action.type) {
      case 'night':
      case 'vote':
        // The same for every role and every pick: a toast can be glimpsed (S4).
        return t('✅ 已選（再按「✅ 確定」）', '✅ Picked (then "✅ Confirm")');
      case 'confirm':
        return t('✅ 已確定', '✅ Confirmed');
      case 'shoot':
        return t('💥 已開槍', '💥 Shot');
      case 'pass':
        return t('✅ 好的', '✅ OK');
      case 'endSpeech':
        return t('✅ 發言結束', '✅ Done');
      default:
        // The hunter's aim: the prompt itself shows it.
        return '';
    }
  },
};
