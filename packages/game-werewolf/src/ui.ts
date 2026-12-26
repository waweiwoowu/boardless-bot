import {
  buttonSeat,
  cardSeat,
  packLines,
  pick,
  seatLabel,
  seatStatusMark,
  TextBuilder,
  type CardButton,
  type GameCard,
  type GameResult,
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
import {
  isWolf,
  ROLE_DEFS,
  ROLES,
  TEAM_OF,
  type EndReason,
  type RoleDef,
  type RoleId,
  type Team,
} from './roles.js';
import type {Choice, ElectionRecord, Kind, Moment, Reveal, Shot, WerewolfAction} from './rules.js';
import type {WerewolfSettings} from './settings.js';
import type {WerewolfView} from './view.js';

/**
 * 狼人殺's screens, 繁體中文 and English, drawn from views only (S1, S3). Three rules shape them (S4, the friends'
 * game): **the board is public** — the same for every role; **no secret is ever in a message's text** — a role, what
 * it knows and what a night pick means are in the 👁 popup; and **the night prompt is the same for everyone** who has
 * one, and so is a dead player's "last words / ability" step, so a glance at a phone tells nothing. P5's day is told
 * in the order it happened (the view's `log`): the sheriff election, the night's deaths, shots, the badge, a
 * self-destruct, a duel, the vote.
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

/** "2.5": half votes (the sheriff's ballot is 1.5) as people say them. */
const halves = (n: number): string => (n % 2 === 0 ? String(n / 2) : (n / 2).toFixed(1));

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

const isExile = (kind: Kind): boolean => kind === 'day' || kind === 'pk';

/** The day's public moments, in the order they happened. */
const momentsOf = (view: WerewolfView, day: number): Moment[] =>
  view.log.filter((m) => m.day === day);

// --- the day's moments, in words ------------------------------------------------------------------------------------

/**
 * The vote outcome in a few words: who was exiled, the idiot's reveal, a tie — which the day's vote sends to one PK
 * under the table's rule — or nobody. A sheriff vote: who is elected, or its PK.
 */
function revealOutcome(r: Reveal, view: WerewolfView, ctx: RenderContext): string {
  const t = pick(ctx.lang);
  if (!isExile(r.kind)) {
    if (r.top.length === 1) {
      return t(
        `${seatLabel(r.top[0]!, ctx)} 當選警長`,
        `${seatLabel(r.top[0]!, ctx)} is the sheriff`,
      );
    }
    if (r.top.length > 1) {
      return r.kind === 'sheriff'
        ? t(`${numbers(r.top, 'zh')}平票 → PK`, `${numbers(r.top, 'en')} tied → a PK`)
        : t(
            `${numbers(r.top, 'zh')}又平票：警徽流失`,
            `${numbers(r.top, 'en')} tied again: no sheriff`,
          );
    }
    return t('沒有人得票：警徽流失', 'Nobody got a vote: no sheriff');
  }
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

/** "💥 3 號 小王（獵人）開槍帶走了 7 號 阿傑" — the shooter's card is shown to shoot; the white wolf king's take. */
function shotLine(shot: Shot, ctx: RenderContext): string {
  const t = pick(ctx.lang);
  const who = seatLabel(shot.seat, ctx);
  const target = seatLabel(shot.target, ctx);
  if (ROLE_DEFS[shot.role].boom === 'take') {
    return t(
      `💥 ${who}（${roleName(shot.role, 'zh')}）自爆，帶走了 ${target}`,
      `💥 ${who} (the ${roleName(shot.role, 'en')}) took ${target} along`,
    );
  }
  return t(
    `💥 ${who}（${roleName(shot.role, 'zh')}）開槍帶走了 ${target}`,
    `💥 ${who} (the ${roleName(shot.role, 'en')}) shot ${target}`,
  );
}

/** "⭐ 3 號 小王把警徽交給 7 號 阿傑" / "⭐ 3 號 小王撕毀了警徽". */
function badgeLine(seat: Seat, to: number, ctx: RenderContext): string {
  const t = pick(ctx.lang);
  return to > 0
    ? t(
        `⭐ ${seatLabel(seat, ctx)} 把警徽交給 ${seatLabel(to, ctx)}`,
        `⭐ ${seatLabel(seat, ctx)} passed the badge to ${seatLabel(to, ctx)}`,
      )
    : t(`⭐ ${seatLabel(seat, ctx)} 撕毀了警徽`, `⭐ ${seatLabel(seat, ctx)} tore the badge up`);
}

/** "💥 5 號 Ken 自爆：狼人，直接天黑". */
function boomLine(seat: Seat, ctx: RenderContext): string {
  return pick(ctx.lang)(
    `💥 ${seatLabel(seat, ctx)} 自爆（狼人陣營）：沒有遺言，白天結束`,
    `💥 ${seatLabel(seat, ctx)} self-destructed (a werewolf): no last words, the day is over`,
  );
}

/** "⚔️ 3 號（騎士）和 5 號決鬥：…". */
function duelLine(view: WerewolfView, index: number, ctx: RenderContext): string {
  const t = pick(ctx.lang);
  const d = view.duels[index]!;
  const knight = seatLabel(d.seat, ctx);
  const target = seatLabel(d.target, ctx);
  return d.wolf
    ? t(
        `⚔️ ${knight}（騎士）和 ${target} 決鬥：是狼人，出局，白天結束`,
        `⚔️ ${knight} (the Knight) duelled ${target}: a werewolf — out, and the day is over`,
      )
    : t(
        `⚔️ ${knight}（騎士）和 ${target} 決鬥：是好人，騎士以死謝罪`,
        `⚔️ ${knight} (the Knight) duelled ${target}: good — the Knight is out`,
      );
}

/** How an election ended, in a few words. */
function electionOutcome(e: ElectionRecord, ctx: RenderContext): string {
  const t = pick(ctx.lang);
  switch (e.why) {
    case 'vote':
      return t(
        `${seatLabel(e.sheriff!, ctx)} 當選警長`,
        `${seatLabel(e.sheriff!, ctx)} is the sheriff`,
      );
    case 'alone':
      return t(
        `只有 ${seatLabel(e.sheriff!, ctx)} 在選：當選警長`,
        `${seatLabel(e.sheriff!, ctx)} ran alone: the sheriff`,
      );
    case 'nobody':
      return t('沒有人上警：沒有警長', 'Nobody ran: no sheriff');
    case 'everyone':
      return t('全員上警，沒有人投票：警徽流失', 'Everyone ran, nobody to vote: no sheriff');
    case 'withdrawn':
      return t('候選人都退水了：沒有警長', 'Every candidate withdrew: no sheriff');
    case 'tie':
      return t('PK 又平票：警徽流失', 'The PK tied again: no sheriff');
    case 'no_votes':
      return t('沒有人得票：警徽流失', 'Nobody got a vote: no sheriff');
    case 'boom':
      return t('有人自爆：警徽流失', 'A werewolf self-destructed: no sheriff');
    case 'deferred':
      return t(
        '有人自爆：警長競選延到明天',
        'A werewolf self-destructed: the election waits for tomorrow',
      );
  }
}

/** "🚪 3 號 小王 離開了遊戲，算出局": a seat the host took out after it left (Q22) — never what it was, until the end. */
function leftLine(m: Extract<Moment, {type: 'left'}>, ctx: RenderContext): string {
  const t = pick(ctx.lang);
  return (
    t(
      `🚪 ${seatLabel(m.seat, ctx)} 離開了遊戲，算出局`,
      `🚪 ${seatLabel(m.seat, ctx)} left the game: out`,
    ) + (m.badge ? t('（警徽流失）', ' (the badge is lost)') : '')
  );
}

/** "（⏭️ 房主略過）" after a night the host's ⏭️ cut short (F5, Q21): naming nobody — anyone may have been slow. */
function skipMark(view: WerewolfView, night: number, lang: Lang): string {
  return view.hostSkips.includes(night)
    ? pick(lang)('（⏭️ 房主略過）', ' (⏭️ skipped by the host)')
    : '';
}

/** "💀 第 1 夜：4 號 Amy、5 號 Ken" / "☀️ 第 1 夜：平安夜": a dawn, never how. */
function dawnLine(
  view: WerewolfView,
  m: Extract<Moment, {type: 'dawn'}>,
  ctx: RenderContext,
): string {
  const t = pick(ctx.lang);
  return (
    (m.deaths.length > 0
      ? `💀 ${nightName(m.night, ctx.lang)}${t('：', ': ')}${names(m.deaths, ctx)}`
      : `☀️ ${nightName(m.night, ctx.lang)}${t('：平安夜', ': nobody died')}`) +
    skipMark(view, m.night, ctx.lang)
  );
}

// --- the board ----------------------------------------------------------------------------------------------------

/**
 * What has happened so far, in the order it happened (the board's log, like Avalon's quest log): the sheriff
 * election, who died in the night — never how — the shots, the badge, a self-destruct, a duel, and each day's vote.
 * Public facts only, the same for every role (S4).
 */
function gameLog(view: WerewolfView, ctx: RenderContext): string[] {
  const t = pick(ctx.lang);
  return view.log.map((m) => {
    switch (m.type) {
      case 'election':
        return `⭐ ${dayName(m.day, ctx.lang)}${t('：', ': ')}${electionOutcome(view.elections[m.index]!, ctx)}`;
      case 'dawn':
        return dawnLine(view, m, ctx);
      case 'shot':
        return shotLine(view.shots[m.index]!, ctx);
      case 'badge':
        return badgeLine(m.seat, m.to, ctx);
      case 'boom':
        return t(
          `💥 ${dayName(m.day, 'zh')}：${seatLabel(m.seat, ctx)} 自爆`,
          `💥 ${dayName(m.day, 'en')}: ${seatLabel(m.seat, ctx)} self-destructed`,
        );
      case 'duel':
        return duelLine(view, m.index, ctx);
      case 'left':
        return leftLine(m, ctx);
      case 'vote': {
        const r = view.reveals[m.index]!;
        return (
          `${r.kind === 'pk' ? '⚖️' : '🗳️'} ${dayName(m.day, ctx.lang)}${r.kind === 'pk' ? ' PK' : ''}${t('：', ': ')}` +
          revealOutcome(r, view, ctx)
        );
      }
    }
  });
}

/** What is happening now, under the seats. */
function statusLines(view: WerewolfView, ctx: RenderContext): string[] {
  const t = pick(ctx.lang);
  const held = view.heldDawn
    ? [t('（昨晚的死訊，選完警長再公布）', '(Last night’s deaths are told after the election.)')]
    : [];
  switch (view.stage) {
    case 'night':
      return [
        t('🌙 天黑請閉眼：大家完成夜晚行動…', '🌙 Night falls: everyone makes their night move…'),
        view.wolvesDecided
          ? t('🐺 狼人：已經決定了', '🐺 The wolves: decided')
          : t('🐺 狼人：還在選…', '🐺 The wolves: still choosing…'),
      ];
    case 'enlist': {
      const e = view.election!;
      const living = livingOf(view).length;
      return [
        t(
          `⭐ 警長競選：要不要上警？（已決定 ${e.decided.length}/${living}）`,
          `⭐ The sheriff election: who runs? (${e.decided.length}/${living} decided)`,
        ),
        ...held,
      ];
    }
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
    case 'badge': {
      const seat = view.badge!.seat;
      return [
        t(
          `⭐ ${seatLabel(seat, ctx)}（警長）：移交或撕毀警徽中…`,
          `⭐ ${seatLabel(seat, ctx)} (the sheriff): passing the badge on, or tearing it…`,
        ),
      ];
    }
    case 'direction':
      return [
        t(
          `⭐ 警長 ${seatLabel(view.direction!.seat, ctx)}：決定今天的發言從哪邊開始…`,
          `⭐ The sheriff, ${seatLabel(view.direction!.seat, ctx)}: choosing where today’s speeches start…`,
        ),
      ];
    case 'speech': {
      const sp = view.speeches!;
      const speaker = sp.speaker;
      if (speaker === null) return [];
      const next = sp.order.slice(sp.at + 1);
      const where = `${sp.at + 1}/${sp.order.length}`;
      const who = seatLabel(speaker, ctx);
      const head =
        sp.kind === 'pk'
          ? t(`⚖️ PK 發言：${who}（${where}）`, `⚖️ PK speech: ${who} (${where})`)
          : sp.kind === 'sheriff'
            ? t(`⭐ 競選發言：${who}（${where}）`, `⭐ Campaign speech: ${who} (${where})`)
            : sp.kind === 'sheriffPk'
              ? t(`⭐ 警長 PK 發言：${who}（${where}）`, `⭐ Sheriff PK speech: ${who} (${where})`)
              : t(`🗣️ ${who} 發言中（${where}）`, `🗣️ ${who} is speaking (${where})`);
      return [
        head,
        ...(next.length > 0
          ? [t(`接下來：${numbers(next, 'zh')}`, `Then: ${numbers(next, 'en')}`)]
          : []),
        ...(sp.kind === 'sheriff' || sp.kind === 'sheriffPk' ? held : []),
      ];
    }
    case 'vote': {
      const v = view.vote!;
      const count = `${v.voted.length}/${v.voters.length}`;
      switch (v.kind) {
        case 'pk':
          return [
            t(
              `⚖️ PK 投票中（${numbers(v.candidates, 'zh')}）${count}`,
              `⚖️ PK vote (${numbers(v.candidates, 'en')}): ${count}`,
            ),
          ];
        case 'sheriff':
          return [t(`⭐ 警長投票中 ${count}`, `⭐ The sheriff vote: ${count}`), ...held];
        case 'sheriffPk':
          return [
            t(
              `⭐ 警長 PK 投票中（${numbers(v.candidates, 'zh')}）${count}`,
              `⭐ The sheriff PK vote (${numbers(v.candidates, 'en')}): ${count}`,
            ),
            ...held,
          ];
        default:
          return [t(`🗳️ 放逐投票中 ${count}`, `🗳️ Exile vote: ${count}`)];
      }
    }
    case 'over':
      return [endText(view.reason, ctx.lang)];
    default:
      return [];
  }
}

/** What a seat has shown in public: a shooter's role, the knight who duelled, the idiot, a werewolf's self-destruct. */
function shownMarks(view: WerewolfView, s: Seat, ctx: RenderContext): string[] {
  const t = pick(ctx.lang);
  const marks: string[] = [];
  const shot = view.shots.find((x) => x.seat === s);
  if (shot) marks.push(roleName(shot.role, ctx.lang));
  if (view.duels.some((d) => d.seat === s)) marks.push(roleName('knight', ctx.lang));
  if (view.idiot === s) marks.push(t('🃏 白痴', '🃏 Idiot'));
  const death = view.deaths.find((d) => d.seat === s);
  if (death?.cause === 'boom' && !shot) marks.push(t('💥 自爆', '💥 self-destructed'));
  if (view.duels.some((d) => d.target === s && d.wolf))
    marks.push(t('🐺 狼人陣營', '🐺 a werewolf'));
  return marks;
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
  const e = view.election;
  for (const info of ctx.seats) {
    const s = info.seat;
    const who =
      ` ${seatLabel(s, ctx)}` +
      (info.host ? ' 🏠' : '') +
      (s === ctx.me ? t('（你）', ' (you)') : '') +
      seatStatusMark(info);
    // What the seat is in the game, after a wide space: 💀 out, ⭐ the sheriff, what it has shown, its turn, its vote.
    const marks: string[] = [];
    const role = view.roles?.[s - 1];
    if (!view.alive[s - 1]) marks.push('💀');
    if (view.sheriff === s) marks.push(t('⭐ 警長', '⭐ sheriff'));
    if (view.stage === 'over' && role) {
      marks.push(roleName(role, ctx.lang) + (view.winner === TEAM_OF[role] ? ' 🏆' : ''));
    } else {
      // The owner's 矛盾 (16): public, so nobody wonders why the seat can't be picked — or is picked every time.
      if (view.alive[s - 1] && view.shielded.includes(s)) marks.push('🛡️');
      if (view.alive[s - 1] && view.speared.includes(s)) marks.push('🔱');
      marks.push(...shownMarks(view, s, ctx));
      if (e && view.alive[s - 1]) {
        if (!e.revealed) marks.push(e.decided.includes(s) ? '✅' : '⏳');
        else if (e.withdrawn.includes(s)) marks.push(t('🏳️ 退水', '🏳️ withdrew'));
        else if (e.ran.includes(s)) marks.push(t('🙋 競選', '🙋 running'));
      }
      if (view.step?.seat === s) marks.push('💬');
      if (view.badge?.seat === s) marks.push('⭐…');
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
 * ✅ 確定: green once there is a pick to confirm (`ready`), plain before — never grey, which Telegram Web can't show
 * (Q20): a press before a pick gets the game's "先點一位玩家" popup, the same for everyone.
 */
function confirmButton(ready: boolean, ctx: RenderContext, label?: [string, string]): UiButton {
  const t = pick(ctx.lang);
  return {
    label: label ? t(...label) : t('✅ 確定', '✅ Confirm'),
    option: 'ok',
    ...(ready ? {style: 'success' as const} : {}),
  };
}

/** ⚡ 發動技能 under a prompt that offers it (P5's live check): the same row for every living player by day. */
function abilityRows(p: Prompt<WerewolfAction>, ctx: RenderContext): UiButton[][] {
  return p.options.some((o) => o.arg === 'ab')
    ? [[{label: pick(ctx.lang)('⚡ 發動技能', '⚡ Use an ability'), option: 'ab'}]]
    : [];
}

/** A prompt's buttons with ⚡ under them, or no keyboard at all when there are none. */
function withAbilityRows(
  rows: UiButton[][],
  p: Prompt<WerewolfAction>,
  ctx: RenderContext,
): {buttons?: UiButton[][]} {
  const all = [...rows, ...abilityRows(p, ctx)];
  return all.length > 0 ? {buttons: all} : {};
}

/** A two-part night's steps (Q27): the first pick, then the second part's two questions. */
const TWO_PART_STEPS = 3;

/** The step a two-part night's prompt is on: the next one to answer, or — confirmed — the one just answered. */
const stepOf = (view: WerewolfView, answered: number): number =>
  view.myConfirmed ? Math.max(1, answered) : answered + 1;

/**
 * The night prompt: **the same for every role** (S4) — the same words and the same buttons, a living seat each, 🙅
 * and ✅ — so in person nobody can tell from a glance what anyone is doing. A pick can be changed until ✅ 確定 (the
 * live check, 2026-10-05: a tap by mistake, a wolves' tie); what it means (kill, protect, check, save or poison, or
 * just a "suspect") is in the 👁 popup the runtime puts under it. ✅ is green while there is a pick to confirm, and
 * plain before it and once it is final — which depends on the seat's own pick, never on its role.
 */
function nightPrompt(p: Prompt<WerewolfAction>, view: WerewolfView, ctx: RenderContext): UiMessage {
  const t = pick(ctx.lang);
  // The two-part night (Q27): where this seat is in its own night — the same words for anyone at that point. Three
  // steps, each named in the title (the owner's check, 2026-10-09: "clearer message for the steps flow").
  const asked = view.settings.twoPart ? view.nightAnswered : null;
  const night = nightName(view.night, ctx.lang);
  const title =
    asked === null
      ? `🌙 ${night}`
      : view.myConfirmed && asked >= TWO_PART_STEPS
        ? `🌙 ${night}${t(' · 3 步都完成了 ✅', ' · all 3 steps done ✅')}`
        : `🌙 ${night}${t(` · 第 ${stepOf(view, asked)}／3 步`, ` · step ${stepOf(view, asked)} of 3`)}${view.myConfirmed ? ' ✅' : ''}`;
  const b = new TextBuilder().line(title).line();
  if (view.myConfirmed) {
    // Not whom (the review before P6, F6): "已確定：3 號" glimpsed at night and 3 dead at dawn tells a neighbour who
    // the wolf or the witch was. The pick is in 👁, for every role; the buttons lose their ✓ too.
    b.line(t('✅ 已確定（選了誰：按 👁 看）', '✅ Confirmed (whom: see 👁)'));
    if (asked !== null && asked < TWO_PART_STEPS) {
      // The next steps come by an edit — a buzz would ring only the phones through the first step, and a wolf can't
      // still be on it once the pack has decided — so the wait says where to look.
      b.line(
        t(
          '⏳ 等狼人決定。第 2、3 步會直接出現在這則訊息裡（不會響），請一直看著手機。',
          '⏳ Waiting for the wolves. Steps 2 and 3 will appear right here, in this message (no sound): keep your eyes on your phone.',
        ),
      );
    } else {
      b.line(
        asked !== null
          ? t('⏳ 等其他人答完，天亮。', '⏳ Waiting for the others; then dawn.')
          : t('（等天亮…）', '(Waiting for dawn…)'),
      );
    }
  } else if (asked !== null && asked > 0) {
    b.line(
      t(
        '選一位玩家（或「🙅 不選」），再按「✅ 確定」。',
        'Pick a player (or "🙅 Nobody"), then tap "✅ Confirm".',
      ),
    );
    b.line(
      t(
        '這一步問什麼，看你的身分：按「👁 看身分」。',
        'What this step asks depends on your role: tap "👁 Show my role".',
      ),
    );
    // Q33: a refused tap is silent but for its alert — said to everyone alike, where the witch got stuck.
    b.line(
      t(
        '按了沒反應？按「👁 看身分」看為什麼。',
        'A tap did nothing? Tap "👁 Show my role" to see why.',
      ),
    );
    b.line();
    b.line(t('已選：', 'Picked: ') + choiceText(view.myPick, ctx));
  } else {
    b.line(
      t(
        '選一位玩家（或「🙅 不選」），再按「✅ 確定」。',
        'Pick a player (or "🙅 Nobody"), then tap "✅ Confirm".',
      ),
    );
    b.line(
      asked !== null
        ? t(
            '這一步做什麼，看你的身分：按「👁 看身分」。',
            'What this step does depends on your role: tap "👁 Show my role".',
          )
        : t(
            '這一選是什麼意思，看你的身分：按「👁 看身分」。',
            'What the pick does depends on your role: tap "👁 Show my role".',
          ),
    );
    // In person the night waits for every living player's ✅ — a villager's too, or only the host's ⏭️ ends it (the
    // owner's live check): said to everyone alike.
    if (view.settings.decoys) {
      b.line(
        asked !== null
          ? t(
              '每個人都有 3 步，平民也是：狼人決定後才有第 2、3 步；大家都答完了，天才會亮。',
              'Everyone has 3 steps, villagers too: steps 2 and 3 come once the wolves decide; dawn comes once all are answered.',
            )
          : t(
              '每個人都要按「✅ 確定」，平民也是：大家都確定了，天才會亮。',
              'Everyone taps "✅ Confirm", villagers too: dawn comes once everyone has.',
            ),
      );
      // (C) of Q27: whoever looks up first tells something.
      b.line(t('請一直看著手機，直到天亮。', 'Keep your eyes on your phone until dawn.'));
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
  if (p.options.length === 0) return b.build();
  const confirm = confirmButton(
    view.myPick !== null && !view.myConfirmed,
    ctx,
    view.myConfirmed ? ['✅ 已確定', '✅ Confirmed'] : undefined,
  );
  // ✓ marks the pick only while it can still change: once confirmed it would stay on screen all night (F6).
  const mine = (choice: number) => !view.myConfirmed && view.myPick === choice;
  return b.build({
    buttons: [
      ...seatRows(livingOf(view), ctx, mine),
      [{label: t('🙅 不選', '🙅 Nobody') + (mine(0) ? ' ✓' : ''), option: '0'}],
      [confirm],
    ],
  });
}

/**
 * The sheriff election's first question (06 §5, P5): 上警 or not, then ✅ — the same prompt for every living player,
 * the night's dead too (their deaths aren't told yet). Once confirmed, the choice without buttons.
 */
function enlistPrompt(
  p: Prompt<WerewolfAction>,
  view: WerewolfView,
  ctx: RenderContext,
): UiMessage {
  const t = pick(ctx.lang);
  const b = new TextBuilder().line(
    t(
      `⭐ 警長競選（${dayName(view.day, 'zh')}）`,
      `⭐ The sheriff election (${dayName(view.day, 'en')})`,
    ),
  );
  b.line();
  const chosen =
    view.myRun === null
      ? t('還沒有', 'nothing yet')
      : view.myRun
        ? t('🙋 上警', '🙋 run')
        : t('🙅 不上警', '🙅 not run');
  if (view.myRunConfirmed) {
    return b
      .line(t('✅ 你選了：', '✅ Your choice: ') + chosen)
      .line(t('（等大家決定…）', '(Waiting for the others…)'))
      .build(withAbilityRows([], p, ctx));
  }
  b.line(
    t(
      '要上警競選警長嗎？上警的人輪流發言，沒上警的人投票選出警長。',
      'Run for sheriff? The candidates speak in turn; everyone who doesn’t run votes.',
    ),
  )
    .line(
      t(
        '警長：放逐投票算 1.5 票，每天決定發言從哪邊開始、自己最後發言；出局時移交或撕毀警徽。',
        'The sheriff: 1.5 votes in the exile vote, chooses where each day’s speeches start and speaks last; when out, passes the badge on or tears it.',
      ),
    )
    .line(
      t(
        '選好再按「✅ 確定」。昨晚的死訊，選完警長再公布。',
        'Then tap "✅ Confirm". Last night’s deaths are told after the election.',
      ),
    )
    .line()
    .line(t('已選：', 'Picked: ') + chosen);
  return b.build(
    withAbilityRows(
      [
        [
          {label: t('🙋 上警', '🙋 Run') + (view.myRun === true ? ' ✓' : ''), option: 'y'},
          {label: t('🙅 不上警', '🙅 Don’t run') + (view.myRun === false ? ' ✓' : ''), option: 'n'},
        ],
        [confirmButton(view.myRun !== null, ctx)],
      ],
      p,
      ctx,
    ),
  );
}

/** 退水's buttons: 🏳️ (a pick), then ✅ to confirm or ↩️ to keep running. */
function withdrawRows(
  p: Prompt<WerewolfAction>,
  view: WerewolfView,
  ctx: RenderContext,
): UiButton[][] {
  const t = pick(ctx.lang);
  return view.myLeaving
    ? [
        [{label: t('↩️ 不退了', '↩️ Keep running'), option: 'w'}],
        [confirmButton(true, ctx, ['✅ 確定退水', '✅ Confirm: withdraw'])],
      ]
    : [[{label: t('🏳️ 退水（退出競選）', '🏳️ Withdraw'), option: 'w'}]];
}

/**
 * A candidate's prompt while another candidate speaks (P5): 退水 at any speech — a pick, then ✅ (a withdrawn
 * candidate has no vote).
 */
function campaignPrompt(
  p: Prompt<WerewolfAction>,
  view: WerewolfView,
  ctx: RenderContext,
): UiMessage {
  const t = pick(ctx.lang);
  const speaker = view.speeches?.speaker;
  const b = new TextBuilder().line(t('⭐ 你正在競選警長', '⭐ You are running for sheriff')).line();
  if (speaker !== null && speaker !== undefined) {
    b.line(
      t(`現在 ${seatLabel(speaker, ctx)} 發言。`, `${seatLabel(speaker, ctx)} is speaking now.`),
    );
  }
  b.line(
    view.myLeaving
      ? t(
          '確定要退水嗎？退水後不能再競選，也不能投票。',
          'Withdraw for good? You can’t run again, nor vote.',
        )
      : t(
          '想退出競選，就按「🏳️ 退水」再確定（退水的人不能投票）。',
          'To leave the race, tap "🏳️ Withdraw" and confirm (no vote then).',
        ),
  );
  // Silent: it comes again with every speaker (a new phase), and only the speaker's own turn should buzz.
  return b.build({...withAbilityRows(withdrawRows(p, view, ctx), p, ctx), silent: true});
}

/**
 * A dead player's step: **the same for everyone who dies** — their last words (when they have them), and the moment
 * to use an ability. Anyone may aim, and then the 💥 button shows — the same screen for everyone — but only an
 * ability's 💥 is accepted (anyone else's gets a popup and they tap ⏭️), so a hunter who doesn't shoot stays hidden,
 * on screen and in the log (the review before P6, F10).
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
  const target = view.aim === null ? '' : seatLabel(view.aim, ctx);
  return b.build({
    buttons: [
      ...seatRows(livingOf(view), ctx, (s) => view.aim === s),
      [{label: t('⏭️ 結束', '⏭️ Done'), option: 'x'}],
      ...(confirm
        ? [
            [
              {
                label:
                  view.ability === 'take'
                    ? t(`💥 確定帶走 ${target}`, `💥 Take ${target} along`)
                    : t(`💥 確定開槍 ${target}`, `💥 Shoot ${target}`),
                option: 'ok',
                style: 'danger' as const,
              },
            ],
          ]
        : []),
    ],
  });
}

/**
 * The badge (P5): the sheriff — out, or the idiot who showed the card — passes it to a living player or tears it,
 * then ✅. Public: everyone knows who holds the badge.
 */
function badgePrompt(p: Prompt<WerewolfAction>, view: WerewolfView, ctx: RenderContext): UiMessage {
  const t = pick(ctx.lang);
  const out = view.me !== null && !view.alive[view.me - 1];
  const b = new TextBuilder()
    .line(t('⭐ 你的警徽', '⭐ Your badge'))
    .line()
    .line(
      out
        ? t('你出局了，先處理警徽：', 'You are out: first, the badge.')
        : t('翻牌的白痴不能再當警長：', 'A revealed idiot can’t stay sheriff:'),
    )
    .line(
      t(
        '把警徽交給一位玩家，或按「🗑️ 撕毀警徽」，再按「✅ 確定」。',
        'Pass it to a player, or tap "🗑️ Tear it up", then "✅ Confirm".',
      ),
    )
    .line()
    .line(
      t('已選：', 'Picked: ') +
        (view.myBadgePick === null
          ? t('還沒有', 'nothing yet')
          : view.myBadgePick === 0
            ? t('🗑️ 撕毀', '🗑️ tear it up')
            : t(
                `交給 ${seatLabel(view.myBadgePick, ctx)}`,
                `to ${seatLabel(view.myBadgePick, ctx)}`,
              )),
    );
  const seats = p.options.flatMap((o) =>
    /^\d+$/.test(o.arg) && o.arg !== '0' ? [Number(o.arg)] : [],
  );
  return b.build({
    buttons: [
      ...seatRows(seats, ctx, (s) => view.myBadgePick === s),
      [
        {
          label: t('🗑️ 撕毀警徽', '🗑️ Tear it up') + (view.myBadgePick === 0 ? ' ✓' : ''),
          option: '0',
        },
      ],
      [confirmButton(view.myBadgePick !== null, ctx)],
    ],
  });
}

/** Where the day's speeches start (P5): the sheriff's two ways round, each naming its first speaker. */
function directionPrompt(view: WerewolfView, ctx: RenderContext): UiMessage {
  const t = pick(ctx.lang);
  const d = view.direction!;
  return new TextBuilder()
    .line(
      t(
        '⭐ 你是警長：今天的發言從哪邊開始？',
        '⭐ You are the sheriff: where do today’s speeches start?',
      ),
    )
    .line()
    .line(t('你最後發言（歸票）。', 'You speak last.'))
    .build({
      buttons: [
        [
          {
            label: t(
              `➡️ 從 ${seatLabel(d.cw, ctx)} 開始（順時針）`,
              `➡️ From ${seatLabel(d.cw, ctx)} (clockwise)`,
            ),
            option: 'cw',
          },
        ],
        [
          {
            label: t(
              `⬅️ 從 ${seatLabel(d.ccw, ctx)} 開始（逆時針）`,
              `⬅️ From ${seatLabel(d.ccw, ctx)} (counterclockwise)`,
            ),
            option: 'ccw',
          },
        ],
      ],
    });
}

function speechPrompt(
  p: Prompt<WerewolfAction>,
  view: WerewolfView,
  ctx: RenderContext,
): UiMessage {
  const t = pick(ctx.lang);
  const sp = view.speeches;
  const where = sp ? `${sp.at + 1}/${sp.order.length}` : '';
  const head =
    sp?.kind === 'pk'
      ? t(`⚖️ PK：輪到你發言（${where}）`, `⚖️ PK: your turn to speak (${where})`)
      : sp?.kind === 'sheriff'
        ? t(
            `⭐ 競選警長：輪到你發言（${where}）`,
            `⭐ The sheriff election: your turn to speak (${where})`,
          )
        : sp?.kind === 'sheriffPk'
          ? t(
              `⭐ 警長 PK：輪到你發言（${where}）`,
              `⭐ The sheriff PK: your turn to speak (${where})`,
            )
          : t(
              `🗣️ 輪到你發言（${dayName(view.day, 'zh')}，${where}）`,
              `🗣️ Your turn to speak (${dayName(view.day, 'en')}, ${where})`,
            );
  const b = new TextBuilder()
    .line(head)
    .line()
    .line(
      ctx.mode === 'online'
        ? t('你打的字會轉給同桌的每個人。', 'What you type goes to everyone at the table.')
        : t('直接說給大家聽。', 'Just talk to the table.'),
    )
    .line(t('說完按「⏭️ 結束發言」。', 'Tap "⏭️ Done" when you have finished.'));
  const campaign = sp?.kind === 'sheriff';
  if (campaign) {
    b.line(
      view.myLeaving
        ? t(
            '確定要退水嗎？退水後不能再競選，也不能投票。',
            'Withdraw for good? You can’t run again, nor vote.',
          )
        : t(
            '想退出競選就按「🏳️ 退水」再確定（退水的人不能投票）。',
            'To leave the race, tap "🏳️ Withdraw" and confirm (no vote then).',
          ),
    );
  }
  return b.build(
    withAbilityRows(
      [
        [{label: t('⏭️ 結束發言', '⏭️ Done'), option: 'x'}],
        ...(campaign ? withdrawRows(p, view, ctx) : []),
      ],
      p,
      ctx,
    ),
  );
}

/**
 * A vote — the exile vote and its PK, the sheriff's and its PK (P5): a candidate or 🙅, which can change, then ✅ 確定
 * (the owner's live check, 2026-10-05: a tap by mistake was a vote cast, and the last one revealed the vote at once).
 * Once confirmed, the prompt says the vote without buttons; the last confirmation reveals the vote. The sheriff's
 * exile ballot counts 1.5 — public, like the badge.
 */
function votePrompt(p: Prompt<WerewolfAction>, view: WerewolfView, ctx: RenderContext): UiMessage {
  const t = pick(ctx.lang);
  const v = view.vote!;
  const b = new TextBuilder();
  switch (v.kind) {
    case 'pk':
      b.line(
        t(
          `⚖️ ${dayName(v.day, 'zh')} PK 投票：${names(v.candidates, ctx)}`,
          `⚖️ ${dayName(v.day, 'en')}, the PK vote: ${names(v.candidates, ctx)}`,
        ),
      );
      break;
    case 'sheriff':
      b.line(
        t(
          `⭐ 警長投票：${names(v.candidates, ctx)}`,
          `⭐ The sheriff vote: ${names(v.candidates, ctx)}`,
        ),
      );
      break;
    case 'sheriffPk':
      b.line(
        t(
          `⭐ 警長 PK 投票：${names(v.candidates, ctx)}`,
          `⭐ The sheriff PK vote: ${names(v.candidates, ctx)}`,
        ),
      );
      break;
    default:
      b.line(t(`🗳️ ${dayName(v.day, 'zh')}放逐投票`, `🗳️ ${dayName(v.day, 'en')}: the exile vote`));
  }
  const ballot = view.myVote === 0 ? t('🙅 棄票', '🙅 abstain') : choiceText(view.myVote, ctx);
  b.line();
  if (view.myVoteConfirmed) {
    return b
      .line(t('✅ 你投了：', '✅ Your vote: ') + ballot)
      .line(t('（等大家投完…）', '(Waiting for the others…)'))
      .build(withAbilityRows([], p, ctx));
  }
  const sheriffVote = !isExile(v.kind);
  b.line(
    sheriffVote
      ? t(
          '投給你想選的警長，或按「🙅 棄票」，再按「✅ 確定」。',
          'Vote for the sheriff you want, or tap "🙅 Abstain", then "✅ Confirm".',
        )
      : t(
          '投給你想放逐的人，或按「🙅 棄票」，再按「✅ 確定」。',
          'Vote for who should leave, or tap "🙅 Abstain", then "✅ Confirm".',
        ),
  ).line(t('確定前都可以改。', 'You can change it until you confirm.'));
  if (!sheriffVote && view.sheriff !== null && view.sheriff === view.me) {
    b.line(t('⭐ 你是警長：你的票算 1.5 票。', '⭐ You are the sheriff: your vote counts 1.5.'));
  }
  b.line().line(t('已選：', 'Picked: ') + ballot);
  return b.build(
    withAbilityRows(
      [
        // The prompt's own choices: a voter's own seat is left out where the table forbids it (Q24).
        ...seatRows(
          p.options.flatMap((o) =>
            o.action.type === 'vote' && o.action.target > 0 ? [o.action.target] : [],
          ),
          ctx,
          (s) => view.myVote === s,
        ),
        [{label: t('🙅 棄票', '🙅 Abstain') + (view.myVote === 0 ? ' ✓' : ''), option: '0'}],
        [confirmButton(view.myVote !== null, ctx)],
      ],
      p,
      ctx,
    ),
  );
}

/**
 * ⚡ 發動技能's own prompt (P5's live check). Closed, it is the latest message of a living player who has no other
 * prompt while a day ability could be used — who speaks now, and ⚡ — the same for every role. Opened (after the
 * player's own tap), it is theirs: a werewolf's 💥 自爆, the knight's ⚔️ per other living player, or why not now, or
 * "no ability by day" — and ↩️ (the owner's second look, 2026-10-06: the knight saw only 💥 in the election).
 * Silent, like the campaign's prompt: it comes again with every speaker, and only the speaker's turn should buzz.
 */
function abilityPrompt(
  p: Prompt<WerewolfAction>,
  view: WerewolfView,
  ctx: RenderContext,
): UiMessage {
  const t = pick(ctx.lang);
  const b = new TextBuilder();
  const duels = p.options.flatMap((o) => (/^d\d+$/.test(o.arg) ? [Number(o.arg.slice(1))] : []));
  const boom = p.options.some((o) => o.arg === 'b');
  if (p.options.some((o) => o.arg === 'c')) {
    // Opened: this seat's own abilities (the owner's live check: the knight saw only 💥 in the election).
    b.line(t('⚡ 發動技能', '⚡ Use an ability')).line();
    const mine = String(p.context?.['mine'] ?? 'none').split(',');
    for (const note of mine) {
      switch (note) {
        case 'boom':
          b.line(
            t(
              '💥 你可以自爆：直接出局、沒有遺言，然後天黑。',
              '💥 You may self-destruct: out at once, no last words, and night falls.',
            ),
          );
          break;
        case 'take':
          b.line(
            t(
              '💥 你可以自爆，並帶走一人（自爆後再選）：沒有遺言，然後天黑。',
              '💥 You may self-destruct and take one along (picked after): no last words, and night falls.',
            ),
          );
          break;
        case 'boom_off':
          b.line(t('💥 這桌不能自爆。', '💥 Self-destruct is off at this table.'));
          break;
        case 'boom_later':
          b.line(
            t(
              '💥 自爆要等白天發言或競選時。',
              '💥 Self-destruct waits for the day’s speeches or the election.',
            ),
          );
          break;
        case 'duel':
          b.line(
            t(
              '⚔️ 點一位玩家決鬥（一局一次）：他是狼人就出局並天黑；是好人你就出局。',
              '⚔️ Tap a player to duel (once a game): a werewolf is out and night falls; anyone else, you are.',
            ),
          );
          break;
        case 'duel_later':
          b.line(
            t(
              '⚔️ 決鬥要等白天發言時（競選警長時不行）。',
              '⚔️ The duel waits for the day’s speeches (not in the sheriff election).',
            ),
          );
          break;
        case 'duel_used':
          b.line(t('⚔️ 你已經決鬥過了。', '⚔️ Your duel is used.'));
          break;
        default:
          b.line(t('你沒有白天能發動的技能。', 'You have no ability to use by day.'));
      }
    }
    b.line(t('按「↩️ 返回」關掉。', '"↩️ Back" closes this.'));
    const rows: UiButton[][] = [];
    for (let i = 0; i < duels.length; i += 3) {
      rows.push(
        duels.slice(i, i + 3).map((s) => ({label: `⚔️ ${compact(s, ctx)}`, option: `d${s}`})),
      );
    }
    if (boom) rows.push([{label: t('💥 自爆', '💥 Self-destruct'), option: 'b', style: 'danger'}]);
    rows.push([{label: t('↩️ 返回', '↩️ Back'), option: 'c'}]);
    return b.build({buttons: rows, silent: true});
  }
  const sp = view.speeches;
  const speaker = sp?.speaker;
  if (view.stage === 'enlist' || !sp) {
    b.line(
      view.vote && !isExile(view.vote.kind)
        ? t('⭐ 警長投票中，等結果…', '⭐ The sheriff vote is on: wait for the result…')
        : t('⭐ 警長競選中…', '⭐ The sheriff election is on…'),
    );
  } else if (speaker !== null && speaker !== undefined) {
    const where = `${sp.at + 1}/${sp.order.length}`;
    const who = seatLabel(speaker, ctx);
    b.line(
      sp.kind === 'sheriff' || sp.kind === 'sheriffPk'
        ? t(
            `⭐ 競選警長：現在 ${who} 發言（${where}）`,
            `⭐ The election: ${who} is speaking (${where})`,
          )
        : sp.kind === 'pk'
          ? t(`⚖️ PK：現在 ${who} 發言（${where}）`, `⚖️ The PK: ${who} is speaking (${where})`)
          : t(`🗣️ 現在 ${who} 發言（${where}）`, `🗣️ ${who} is speaking (${where})`),
    );
  }
  // Only what the moment allows: no duel in the election, no self-destruct at a table without it.
  const can = String(p.context?.['abilities'] ?? 'boom,duel').split(',');
  const what = [
    ...(can.includes('boom') ? [t('狼人自爆', 'a werewolf’s self-destruct')] : []),
    ...(can.includes('duel') ? [t('騎士決鬥', 'the knight’s duel')] : []),
  ].join(t('、', ', '));
  b.line().line(
    t(
      `要發動技能（${what}），按「⚡ 發動技能」。`,
      `To use an ability (${what}), tap "⚡ Use an ability".`,
    ),
  );
  return b.build({buttons: abilityRows(p, ctx), silent: true});
}

function prompt(p: Prompt<WerewolfAction>, view: WerewolfView, ctx: RenderContext): UiMessage {
  switch (p.key) {
    case 'night':
      return nightPrompt(p, view, ctx);
    case 'enlist':
      return enlistPrompt(p, view, ctx);
    case 'campaign':
      return campaignPrompt(p, view, ctx);
    case 'death':
      return deathPrompt(p, view, ctx);
    case 'badge':
      return badgePrompt(p, view, ctx);
    case 'direction':
      return directionPrompt(view, ctx);
    case 'speech':
      return speechPrompt(p, view, ctx);
    case 'ability':
      return abilityPrompt(p, view, ctx);
    default:
      return votePrompt(p, view, ctx);
  }
}

// --- the day section ---------------------------------------------------------------------------------------------

/** The weight of a ballot in a revealed vote, in half votes: the sheriff's exile ballot is 1.5 (P5). */
const weightOf = (r: Reveal, voter: Seat): number =>
  isExile(r.kind) && r.sheriff === voter ? 3 : 2;

/** One revealed vote, seat by seat (06 §5): "5 號 Ken：4 票（1、2、3、8）" — the sheriff's ballot marked ⭐. */
function revealLines(r: Reveal, view: WerewolfView, ctx: RenderContext): string[] {
  const t = pick(ctx.lang);
  const votersOf = (c: Seat) => r.ballots.flatMap((b, i) => (b === c ? [i + 1] : []));
  const mark = (s: Seat) => `${s}${weightOf(r, s) === 3 ? '⭐' : ''}`;
  const lines = r.candidates
    .map((c) => {
      const by = votersOf(c);
      return {c, by, n: by.reduce((sum, s) => sum + weightOf(r, s), 0)};
    })
    .filter((x) => x.by.length > 0)
    .sort((a, b) => b.n - a.n || a.c - b.c)
    .map(({c, by, n}) =>
      t(
        `${seatLabel(c, ctx)}：${halves(n)} 票（${by.map(mark).join('、')}）`,
        `${seatLabel(c, ctx)}: ${halves(n)} vote${n === 2 ? '' : 's'} (${by.map(mark).join(', ')})`,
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
    const {mark: sign, why} = lapseWords(lapse?.by ?? 'timeout', ctx.lang);
    const missed = late.filter((s) => r.ballots[s - 1] === null);
    const stood = late.filter((s) => r.ballots[s - 1] !== null);
    if (stood.length > 0) {
      lines.push(
        t(
          `${sign} ${numbers(stood, 'zh')}沒按確定（${why}）：以選好的為準`,
          `${sign} ${numbers(stood, 'en')} did not confirm (${why}): the pick counts`,
        ),
      );
    }
    if (missed.length > 0) {
      lines.push(
        t(
          `${sign} ${numbers(missed, 'zh')}沒投票（${why}）：算作棄票`,
          `${sign} ${numbers(missed, 'en')} did not vote (${why}): counted as abstaining`,
        ),
      );
    }
  }
  return lines;
}

/** Why a default applied, in a mark and a few words: the clock, the host's ⏭️, or a seat that left. */
function lapseWords(by: 'timeout' | 'host' | 'absent', lang: Lang): {mark: string; why: string} {
  const t = pick(lang);
  if (by === 'host') return {mark: '⏭️', why: t('房主略過', 'the host skipped')};
  if (by === 'absent') return {mark: '🚪', why: t('已離開', 'left the table')};
  return {mark: '⏰', why: t('時間到', 'time ran out')};
}

/** The voters whose ballot never came (a deadline, the host's ⏭️, a seat that left). */
const missedVotes = (r: Reveal): Seat[] => r.voters.filter((s) => r.ballots[s - 1] === null);

/** A vote's block in the day section: its title, seat by seat, what came of it, the idiot's card. */
function voteBlock(r: Reveal, view: WerewolfView, ctx: RenderContext): string[] {
  const t = pick(ctx.lang);
  const title =
    r.kind === 'pk'
      ? t(
          `⚖️ PK 投票（${numbers(r.candidates, 'zh')}）`,
          `⚖️ The PK vote (${numbers(r.candidates, 'en')})`,
        )
      : r.kind === 'sheriff'
        ? t('⭐ 警長投票', '⭐ The sheriff vote')
        : r.kind === 'sheriffPk'
          ? t(
              `⭐ 警長 PK 投票（${numbers(r.candidates, 'zh')}）`,
              `⭐ The sheriff PK vote (${numbers(r.candidates, 'en')})`,
            )
          : t('🗳️ 放逐投票', '🗳️ The exile vote');
  const lines = [title, ...revealLines(r, view, ctx), `→ ${revealOutcome(r, view, ctx)}`];
  if (r.idiot) {
    lines.push(
      view.settings.idiotImmune
        ? t(
            '🃏 白痴之後不能投票，也不會再被放逐',
            '🃏 The Idiot votes no more, and can’t be exiled now',
          )
        : t('🃏 白痴之後不能投票', '🃏 The Idiot votes no more'),
    );
  }
  return lines;
}

/**
 * The election's block (P5): who ran and who withdrew, the sheriff votes seat by seat, and the result — for one that
 * ended (`record`), or the one being held.
 */
function electionBlock(
  view: WerewolfView,
  day: number,
  record: ElectionRecord | null,
  ctx: RenderContext,
): string[] {
  const t = pick(ctx.lang);
  const live = record === null ? view.election : null;
  const ran = record?.ran ?? (live?.revealed ? live.ran : []);
  const withdrawn = record?.withdrawn ?? live?.withdrawn ?? [];
  const lines = [t('⭐ 警長競選', '⭐ The sheriff election')];
  if (live && !live.revealed) {
    lines.push(
      t(
        `大家在決定要不要上警（${live.decided.length}/${livingOf(view).length}）`,
        `Everyone is deciding whether to run (${live.decided.length}/${livingOf(view).length})`,
      ),
    );
  }
  if (ran.length > 0) lines.push(t(`上警：${names(ran, ctx)}`, `Running: ${names(ran, ctx)}`));
  const enlistLapse = view.lapses.find((l) => l.stage === 'enlist' && l.day === day);
  if (enlistLapse) {
    const {mark, why} = lapseWords(enlistLapse.by, ctx.lang);
    lines.push(
      t(
        `${mark} ${numbers(enlistLapse.seats, 'zh')}沒按確定（${why}）：選好的算數，沒選的算不上警`,
        `${mark} ${numbers(enlistLapse.seats, 'en')} did not confirm (${why}): a pick stands, none is not running`,
      ),
    );
  }
  if (withdrawn.length > 0) {
    lines.push(t(`退水：${names(withdrawn, ctx)}`, `Withdrew: ${names(withdrawn, ctx)}`));
  }
  // Each vote of the election (the PK too) gets a blank line before it, as the exile vote does.
  for (const r of view.reveals.filter((x) => x.day === day && !isExile(x.kind))) {
    lines.push('', ...voteBlock(r, view, ctx));
  }
  // A vote's last line already says what a vote decided (elected, tied again, no votes).
  const decided = record?.why === 'vote' || record?.why === 'tie' || record?.why === 'no_votes';
  if (record && !decided) lines.push(`→ ${electionOutcome(record, ctx)}`);
  return lines;
}

/**
 * The day section: the latest day in the order it happened (P5) — the sheriff election, the night's deaths (never how;
 * after the election, while it is held), a shot, the badge, a self-destruct, a duel, the vote seat by seat with its PK,
 * what came of it, the idiot's card. The board keeps every day's line, 📜 every vote. Public facts, the same for every
 * role (S4).
 */
function sections(view: WerewolfView, ctx: RenderContext): Section[] {
  const n = view.day;
  if (n === 0) return [{key: 'day', message: null}];
  const t = pick(ctx.lang);
  const b = new TextBuilder()
    .line(t(`📊 ${dayName(n, 'zh')}的結果`, `📊 ${dayName(n, 'en')}: what happened`))
    .line();
  const blocks: string[][] = [];
  const moments = momentsOf(view, n);
  // The election being held comes first: the day began with it.
  if (view.election && view.election.day === n) blocks.push(electionBlock(view, n, null, ctx));
  for (const m of moments) {
    switch (m.type) {
      case 'election':
        blocks.push(electionBlock(view, n, view.elections[m.index]!, ctx));
        break;
      case 'dawn': {
        const night = m.night;
        blocks.push([
          m.deaths.length > 0
            ? t(
                `🌙 ${nightName(night, 'zh')}出局：${names(m.deaths, ctx)}`,
                `🌙 ${nightName(night, 'en')}: ${names(m.deaths, ctx)} died`,
              )
            : t(
                `🌙 ${nightName(night, 'zh')}：平安夜，沒有人出局`,
                `🌙 ${nightName(night, 'en')}: a quiet night, nobody died`,
              ),
          // The host's ⏭️ cut the night short (F5, Q21): told to everyone, naming nobody.
          ...(view.hostSkips.includes(night)
            ? [
                t(
                  '⏭️ 房主略過了夜晚：還沒確定的人，選好的算數，沒選的今晚不行動。',
                  '⏭️ The host skipped the rest of the night: an unconfirmed pick stood, no pick was no move.',
                ),
              ]
            : []),
        ]);
        break;
      }
      case 'shot':
        blocks.push([shotLine(view.shots[m.index]!, ctx)]);
        break;
      case 'badge':
        blocks.push([badgeLine(m.seat, m.to, ctx)]);
        break;
      case 'boom':
        blocks.push([boomLine(m.seat, ctx)]);
        break;
      case 'duel':
        blocks.push([duelLine(view, m.index, ctx)]);
        break;
      case 'left':
        blocks.push([leftLine(m, ctx)]);
        break;
      case 'vote':
        blocks.push(voteBlock(view.reveals[m.index]!, view, ctx));
        break;
    }
  }
  if (view.heldDawn) {
    blocks.push([
      view.election
        ? t(
            `🌙 ${nightName(view.night, 'zh')}：死訊選完警長再公布`,
            `🌙 ${nightName(view.night, 'en')}: told after the election`,
          )
        : t(
            `🌙 ${nightName(view.night, 'zh')}：死訊等一下公布`,
            `🌙 ${nightName(view.night, 'en')}: told in a moment`,
          ),
    ]);
  }
  // A vote, the election and a night's deaths start a block of their own (a blank line before them); a shot, the
  // badge, a self-destruct or a duel follows what it came from.
  blocks.forEach((block, i) => {
    if (i > 0 && (block.length > 1 || block[0]!.startsWith('🌙'))) b.line();
    for (const line of block) b.line(line);
  });
  return [{key: 'day', message: b.build({silent: true})}];
}

// --- announcements ------------------------------------------------------------------------------------------------

/**
 * The only announcement is the end. Dawn, a shot, the idiot's card, the election, a self-destruct and a duel are on the
 * card, and in an AI seat's day section: they add no message each.
 */
function announce(before: WerewolfView, after: WerewolfView, ctx: RenderContext): UiMessage[] {
  return before.stage !== 'over' && after.stage === 'over'
    ? [{text: endText(after.reason, ctx.lang), onCard: true}]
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

/** Whether the day is on: the moment a werewolf's `/boom` or the knight's `/duel` belongs to (the 👁 says so then). */
const byDay = (view: WerewolfView): boolean =>
  view.stage !== 'night' && view.stage !== 'over' && view.stage !== 'setup';

/** A wolf's lines in 👁: the pack, tonight's picks (the pack's, live) or the kill, and by day the self-destruct. */
function wolfLines(view: WerewolfView, role: RoleId, ctx: RenderContext): string[] {
  const t = pick(ctx.lang);
  const parts: string[] = [];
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
  // By day (at night the pack's picks fill the popup): the wolf king's shot and the self-destruct, while alive.
  const alive = view.me !== null && view.alive[view.me - 1];
  if (byDay(view) && alive) {
    if (role === 'wolfKing') {
      parts.push(
        t(
          '被放逐或被狼刀時可開槍帶走一人（被毒、被技能殺、自爆不行）',
          'exiled or killed by the pack, you may shoot one (not poisoned, by a skill, or self-destructed)',
        ),
      );
    }
    if (view.settings.boom) {
      parts.push(
        role === 'whiteWolf'
          ? t(
              '白天發言或競選時可自爆（⚡ 發動技能或 /boom），帶走一人',
              'by day, ⚡ or /boom self-destructs and takes one along',
            )
          : t(
              '白天發言或競選時可自爆（⚡ 發動技能或 /boom）',
              'by day, ⚡ or /boom self-destructs',
            ),
      );
    }
  }
  return parts;
}

/** The dying player's ability now, in 👁 (P5: the wolf king's shot, the white wolf king's take). */
function abilityLine(view: WerewolfView, ctx: RenderContext): string | null {
  const t = pick(ctx.lang);
  switch (view.ability) {
    case 'shoot':
      return t('現在可以開槍：點一位，再確定', 'you may shoot now: tap one, then confirm');
    case 'take':
      return t('現在可以帶走一人：點一位，再確定', 'you may take one along: tap one, then confirm');
    case 'poisoned':
      return t('你是被毒死的，不能開槍', 'you were poisoned: no shot');
    case 'lost':
      return t('這樣出局不能發動技能', 'this way out, no ability');
    default:
      return null;
  }
}

/**
 * The 👁 popup (≤ 200 characters): the role, what it knows, and — at night — what a pick means for it and what it
 * picked; by day what a werewolf or the knight may type (P5). Seat numbers only, so it fits at twelve seats.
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
  // A two-part night's second part (Q27): the role's pick is made — its instruction gives way to the question's.
  const choosing = night && !view.myConfirmed && (view.nightAnswered ?? 0) === 0;
  const ability = abilityLine(view, ctx);
  if (isWolf(role)) {
    parts.push(...wolfLines(view, role, ctx));
    if (ability) parts.push(ability);
  }
  switch (role) {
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
      if (choosing) {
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
      if (view.settings.twoPart && night && (view.nightAnswered ?? 0) === 0) {
        // The first part (Q27): a suspect, like a villager's.
        parts.push(
          view.myConfirmed
            ? t(`懷疑 ${view.myNightPick ?? 0} 號`, `suspect: #${view.myNightPick ?? 0}`)
            : t(
                '第 1 步點的是懷疑對象（賽後統計），選好按 ✅；狼人決定後，第 2 步問解藥、第 3 步問毒藥',
                'step 1: a suspect (for the stats), then ✅; once the wolves decide, step 2 the antidote, step 3 the poison',
              ),
        );
      } else if (view.witchDone) {
        const d = view.witchDone;
        parts.push(
          d.save
            ? t(`今晚救了 ${d.saved} 號`, `tonight: saved #${d.saved}`)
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
        // A night she is saving (two parts): "今晚救了 3 號" below says whom — not "看不到刀口" before it.
        if (view.witchSaving === null) {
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
        }
        // What the pick will do once confirmed, so a tap by mistake is seen before ✅.
        const mine = view.myPick;
        const twoQuestions = view.settings.twoPart;
        // A step whose potion she can't use (two parts, Q33) is a guess, like anyone's: any seat or 🙅, no effect.
        const guessed = (m: number | null) =>
          m === null
            ? []
            : [
                m === 0
                  ? t('已選：不選', 'picked: nobody')
                  : t(`已選：猜 ${m} 號`, `picked: #${m}`),
              ];
        if (view.witchAsks === 'save' && twoQuestions && !canSaveNow(view)) {
          // Two parts: the question comes every night — a guess when the antidote can't be used.
          parts.push(
            t(
              '第 2 步・解藥：今晚不能用——這一步只是猜，點誰都沒有作用，選好按 ✅',
              'step 2, antidote: not tonight — this step is only a guess, no effect; then ✅',
            ),
            ...guessed(mine),
          );
        } else if (view.witchAsks === 'save') {
          parts.push(
            twoQuestions
              ? t(
                  `第 2 步・解藥：點 ${kill} 號＝救，🙅＝不救，再按 ✅（第 3 步問毒藥）`,
                  `step 2, antidote: tap #${kill} = save, 🙅 = no, then ✅ (step 3: the poison)`,
                )
              : t(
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
          if (clashKills(view)) parts.push(clashLine(ctx));
        } else if (view.witchSaving !== null) {
          // Two parts: a night she saved, one potion — the poison's step is a guess (Q33).
          parts.push(
            t(
              `今晚救了 ${view.witchSaving} 號；一晚只能用一瓶藥：第 3 步只是猜，點誰都沒有作用，選好按 ✅`,
              `tonight: saving #${view.witchSaving}; one potion a night: step 3 is only a guess, no effect; then ✅`,
            ),
            ...guessed(mine),
          );
        } else if (twoQuestions && !p?.poison) {
          // Two parts, the poison gone: its step is a guess too (Q33).
          parts.push(
            t(
              '第 3 步・毒藥用完了：這一步只是猜，點誰都沒有作用，選好按 ✅',
              'step 3, no poison left: this step is only a guess, no effect; then ✅',
            ),
            ...guessed(mine),
          );
        } else {
          const step = twoQuestions ? t('第 3 步・', 'step 3, ') : '';
          parts.push(
            step +
              (p?.poison
                ? t(
                    '毒藥：點一位＝毒，🙅＝不用，再按 ✅',
                    'poison: tap one = poison, 🙅 = none, then ✅',
                  )
                : t('毒藥用完了：按 🙅 再按 ✅', 'no poison left: 🙅, then ✅')),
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
          choosing
            ? t('點座號＝守護（🙅＝空守），再按 ✅', 'tap a seat = guard (🙅 = none), then ✅')
            : view.myNightPick === 0
              ? t('今晚空守', 'tonight: nobody')
              : t(`今晚守 ${view.myNightPick} 號`, `tonight: guard #${view.myNightPick}`),
        );
        if (clashKills(view)) parts.push(clashLine(ctx));
      }
      break;
    case 'hunter':
      parts.push(
        ability ??
          t('出局時可開槍帶走一人（被毒死不行）', 'when out, you may shoot one (not if poisoned)'),
      );
      break;
    case 'idiot':
      parts.push(
        t(
          '被投票放逐時翻牌免死，之後不能投票',
          'voted out, you show the card and live, but vote no more',
        ),
      );
      break;
    case 'knight': {
      const used = view.duels.some((d) => d.seat === view.me);
      if (used) parts.push(t('已經決鬥過了', 'your duel is used'));
      else if (!night) {
        parts.push(
          t(
            '白天發言時可決鬥一次（⚡ 發動技能或 /duel 座號，競選時不行）：是狼人就出局並天黑；是好人你就出局',
            'by day, ⚡ or /duel <seat> once (not in the election): a wolf is out and night falls; else you are',
          ),
        );
      }
      break;
    }
    default:
      break;
  }
  if (night && view.task === 'decoy') {
    // Once confirmed, what was picked: the prompt no longer says it (F6), so 👁 does — like every role's.
    const suspect = view.myNightPick;
    parts.push(
      !choosing && suspect !== null
        ? suspect === 0
          ? t('今晚沒有懷疑誰', 'tonight: no suspect')
          : t(`今晚懷疑 ${suspect} 號`, `tonight: you suspect #${suspect}`)
        : t(
            '晚上點的只是懷疑對象（賽後統計），選好按 ✅',
            'at night your pick is only a suspect (for the stats); then ✅',
          ),
    );
  }
  // The second part's guesses (Q27): for anyone but the witch, what the question is — it does nothing.
  const guess = night && view.settings.twoPart && view.task !== 'witch' ? view.nightAnswered : null;
  if ((guess === 1 || guess === 2) && !view.myConfirmed) {
    parts.push(
      guess === 1
        ? t(
            '第 2 步：猜猜今晚誰被刀了（只是猜，沒有作用），選好按 ✅',
            'step 2: guess who was attacked tonight (just a guess), then ✅',
          )
        : t(
            '第 3 步：你最懷疑誰是狼（只是猜），選好按 ✅',
            'step 3: whom do you suspect most (just a guess), then ✅',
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

/**
 * Whether a guard's protection and the witch's antidote on one seat kill it at this table (同守同救: 死亡), with both
 * roles in play — so the guard's and the witch's 👁 say so while it can bite (the two-account live check, 15 L4: a
 * self-save that "didn't work").
 */
function clashKills(view: WerewolfView): boolean {
  return (
    view.settings.guardSaveClash === 'dies' &&
    view.inPlay.includes('guard') &&
    view.inPlay.includes('witch')
  );
}

const clashLine = (ctx: RenderContext): string =>
  pick(ctx.lang)('同守同救會死', 'guarded and saved = dies');

/**
 * Whether the witch can use the antidote tonight, from her own view (she sees the target while she holds it): in a
 * two-part night her antidote question comes every night, a 🙅 when it can't (Q27).
 */
function canSaveNow(view: WerewolfView): boolean {
  const kill = view.kill;
  if (!view.potions?.antidote || kill === null || kill <= 0) return false;
  if (kill !== view.me) return true;
  const rule = view.settings.witchSelfSave;
  return rule === 'always' || (rule === 'first_night' && view.night === 1);
}

/** "守 3｜刀 7｜救 7｜驗 5 = 狼": one night's actions, from the omniscient view (the review and the record). */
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
  // A death nobody would explain otherwise: guarded and saved, the target dies (同守同救, the two-account live check).
  if (rec.save && rec.kill > 0 && rec.guard === rec.kill && rec.deaths.includes(rec.kill)) {
    parts.push(t(`同守同救：${rec.kill} 號出局`, `guarded and saved: #${rec.kill} died`));
  }
  if (rec.poison > 0) parts.push(t(`女巫毒 ${rec.poison}`, `witch poisons ${rec.poison}`));
  if (rec.check) {
    const wolf = isWolf(roles[rec.check.target - 1]);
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
    const found = checks.filter((c) => isWolf(roles[c.target - 1])).length;
    lines.push(
      t(
        `🔮 預言家 ${seatLabel(seer, ctx)}：查驗 ${checks.length} 次，查到 ${found} 隻狼`,
        `🔮 The seer, ${seatLabel(seer, ctx)}: ${checks.length} checks, ${found} wolves found`,
      ),
    );
  }
  // The sheriff the table elected (P5): which side the badge went to.
  const elected = view.elections.find((e) => e.sheriff !== null);
  if (elected && elected.sheriff !== null && roles[elected.sheriff - 1]) {
    const role = roles[elected.sheriff - 1]!;
    lines.push(
      t(
        `⭐ 選出的警長：${seatLabel(elected.sheriff, ctx)}（${roleName(role, 'zh')}）`,
        `⭐ The sheriff elected: ${seatLabel(elected.sheriff, ctx)} (the ${roleName(role, 'en')})`,
      ),
    );
  }
  // The good player whose exile votes went to wolves most often (at least twice).
  let best: {seat: Seat; hits: number; votes: number} | undefined;
  for (let seat = 1; seat <= view.players; seat++) {
    if (roles[seat - 1] === undefined || TEAM_OF[roles[seat - 1]!] !== 'good') continue;
    const ballots = view.reveals.flatMap((r) => {
      const b = r.ballots[seat - 1];
      return isExile(r.kind) && b !== null && b !== undefined && b > 0 ? [b] : [];
    });
    const hits = ballots.filter((b) => isWolf(roles[b - 1])).length;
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
  const survivors = roles.flatMap((r, i) => (isWolf(r) && view.alive[i] ? [i + 1] : []));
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

/** A day's moments but its dawn, each in one line, for the review: the election, shots, the badge, the votes. */
function dayLines(n: number, view: WerewolfView, ctx: RenderContext): string[] {
  const t = pick(ctx.lang);
  return momentsOf(view, n).flatMap((m) => {
    switch (m.type) {
      case 'dawn':
        return [];
      case 'election':
        return [`⭐ ${electionOutcome(view.elections[m.index]!, ctx)}`];
      case 'shot':
        return [shotLine(view.shots[m.index]!, ctx)];
      case 'badge':
        return [badgeLine(m.seat, m.to, ctx)];
      case 'boom':
        return [
          t(`💥 ${seatLabel(m.seat, ctx)} 自爆`, `💥 ${seatLabel(m.seat, ctx)} self-destructed`),
        ];
      case 'duel':
        return [duelLine(view, m.index, ctx)];
      case 'left':
        return [leftLine(m, ctx)];
      case 'vote': {
        const r = view.reveals[m.index]!;
        const votes =
          r.exiled === null
            ? 0
            : r.ballots.reduce<number>(
                (sum, b, i) => (b === r.exiled ? sum + weightOf(r, i + 1) : sum),
                0,
              );
        const head = `☀️ ${dayName(n, ctx.lang)}${r.kind === 'pk' ? ' PK' : ''}${t('：', ': ')}`;
        const tail =
          r.exiled !== null ? t(`（${halves(votes)} 票）`, ` (${halves(votes)} votes)`) : '';
        return [head + revealOutcome(r, view, ctx) + tail];
      }
    }
  });
}

/** The end: which side won, how when it is the wolves, and every seat's role — the wolves, the gods, the villagers. */
function result(view: WerewolfView, ctx: RenderContext): GameResult {
  const t = pick(ctx.lang);
  const roles = view.roles ?? [];
  const side = (which: RoleDef['side']): string =>
    ROLES.filter((role) => ROLE_DEFS[role].side === which && roles.includes(role))
      .map((role) => {
        const seats = roles.flatMap((r, i) => (r === role ? [cardSeat(i + 1, ctx)] : []));
        return `${roleName(role, ctx.lang)} ${seats.join(sep(ctx.lang))}`;
      })
      .join(t('・', ' · '));
  const how =
    view.reason === 'gods_dead'
      ? t('神職全數出局', 'Every god is out')
      : view.reason === 'villagers_dead'
        ? t('平民全數出局', 'Every villager is out')
        : view.reason === 'good_dead'
          ? t('好人全數出局', 'Every good player is out')
          : undefined;
  const when =
    view.night > view.day ? nightName(view.night, ctx.lang) : dayName(view.day, ctx.lang);
  return {
    title:
      (view.winner === 'good'
        ? t('🏆 好人贏了！', '🏆 Good wins!')
        : t('🐺 狼人贏了！', '🐺 The wolves win!')) +
      t('｜', ' | ') +
      when,
    table: [
      ...(how === undefined ? [] : [how, '']),
      `🐺 ${side('wolf')}`,
      ...(['god', 'villager'] as const).map(side).filter((line) => line !== ''),
    ],
  };
}

/**
 * The post-game review (復盤, 06 §11), from the omniscient view: every role, each night's actions — the guard, the
 * wolves, the witch, the seer — each day's election, exile, shots, self-destructs and duels, then the highlights.
 * Players love this part.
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
    if (n <= view.day) lines.push(...dayLines(n, view, ctx));
  }
  const best = highlights(view, ctx);
  if (best.length > 0) lines.push('', t('✨ 本局亮點', '✨ Highlights'), ...best);
  return [{text: lines.join('\n'), silent: true}];
}

/**
 * The game's record (`/history`, 📜): every night's deaths and every day's moments — the election, the votes seat by
 * seat, shots, the badge, self-destructs and duels — public facts while the game runs; once it is over, every role (🐺
 * on the wolves' numbers) and each night's actions.
 */
function history(view: WerewolfView, ctx: RenderContext): UiMessage[] {
  const t = pick(ctx.lang);
  const wolf = (s: Seat) => (view.roles && isWolf(view.roles[s - 1]) ? '🐺' : '');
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
  const voteLine = (r: Reveal): string[] => {
    const counts = r.candidates
      .map((c) => {
        const by = r.ballots.flatMap((b, j) => (b === c ? [j + 1] : []));
        return {c, by, n: by.reduce((sum, s) => sum + weightOf(r, s), 0)};
      })
      .filter((x) => x.by.length > 0)
      .sort((a, b) => b.n - a.n || a.c - b.c)
      .map(({c, by, n}) => {
        const from = by.map((s) => `${s}${wolf(s)}${weightOf(r, s) === 3 ? '⭐' : ''}`).join(' ');
        return t(
          `${c} 號${wolf(c)} ${halves(n)} 票（${from}）`,
          `#${c}${wolf(c)} ${halves(n)} (${from})`,
        );
      });
    const abstained = r.ballots.flatMap((b, j) => (b === 0 ? [j + 1] : []));
    const missed = missedVotes(r);
    const label =
      r.kind === 'pk'
        ? t(' ⚖️ PK：', ' ⚖️ PK: ')
        : r.kind === 'sheriff'
          ? t(' ⭐ 警長投票：', ' ⭐ Sheriff vote: ')
          : r.kind === 'sheriffPk'
            ? t(' ⭐ 警長 PK：', ' ⭐ Sheriff PK: ')
            : t(' 🗳️ 放逐投票：', ' 🗳️ Exile vote: ');
    return [
      label +
        (counts.length > 0 ? counts.join(t('｜', ' | ')) : t('沒有人得票', 'no votes')) +
        (abstained.length > 0
          ? t(`｜棄票（${abstained.join(' ')}）`, ` | abstained (${abstained.join(' ')})`)
          : '') +
        (missed.length > 0
          ? t(`｜沒投（${missed.join(' ')}）`, ` | no vote (${missed.join(' ')})`)
          : ''),
      `  → ${revealOutcome(r, view, ctx)}`,
    ];
  };
  for (let n = 1; n <= view.day; n++) {
    const moments = momentsOf(view, n);
    const dawn = moments.find((m): m is Extract<Moment, {type: 'dawn'}> => m.type === 'dawn');
    if (dawn) {
      lines.push(
        `🌙 ${nightName(n, ctx.lang)}${t('：', ': ')}` +
          (dawn.deaths.length > 0
            ? t(
                `${dawn.deaths.map((s) => `${s}${wolf(s)}`).join('、')} 號出局`,
                `out: ${dawn.deaths.map((s) => `#${s}${wolf(s)}`).join(', ')}`,
              )
            : t('平安夜', 'nobody died')) +
          skipMark(view, n, ctx.lang),
      );
      const actions = nightActions(n, view, ctx);
      if (actions) lines.push(`    ${actions}`);
    }
    const day = moments.filter((m) => m.type !== 'dawn');
    if (day.length > 0) lines.push(`☀️ ${dayName(n, ctx.lang)}`);
    for (const m of day) {
      switch (m.type) {
        case 'election': {
          const e = view.elections[m.index]!;
          if (e.ran.length > 0) {
            lines.push(
              t(` ⭐ 上警：${e.ran.join(' ')}`, ` ⭐ Ran: ${e.ran.join(' ')}`) +
                (e.withdrawn.length > 0
                  ? t(`｜退水：${e.withdrawn.join(' ')}`, ` | withdrew: ${e.withdrawn.join(' ')}`)
                  : ''),
            );
          }
          for (const r of view.reveals.filter((x) => x.day === n && !isExile(x.kind))) {
            lines.push(...voteLine(r));
          }
          if (e.why !== 'vote' && e.why !== 'tie' && e.why !== 'no_votes') {
            lines.push(`  → ${electionOutcome(e, ctx)}`);
          }
          break;
        }
        case 'shot': {
          const s = view.shots[m.index]!;
          lines.push(` 💥 ${s.seat}${wolf(s.seat)} → ${s.target}${wolf(s.target)}`);
          break;
        }
        case 'badge':
          lines.push(
            m.to > 0
              ? ` ⭐ ${m.seat} → ${m.to}`
              : t(` ⭐ ${m.seat} 撕毀警徽`, ` ⭐ ${m.seat} tore the badge`),
          );
          break;
        case 'boom':
          lines.push(
            t(` 💥 ${m.seat}${wolf(m.seat)} 自爆`, ` 💥 #${m.seat}${wolf(m.seat)} self-destructed`),
          );
          break;
        case 'duel': {
          const d = view.duels[m.index]!;
          lines.push(
            ` ⚔️ ${d.seat} → ${d.target}${wolf(d.target)}` +
              (d.wolf
                ? t('：狼人出局', ': the wolf is out')
                : t('：騎士出局', ': the knight is out')),
          );
          break;
        }
        case 'vote':
          lines.push(...voteLine(view.reveals[m.index]!));
          break;
        case 'left':
          lines.push(
            t(
              ` 🚪 ${m.seat}${wolf(m.seat)} 離開，算出局`,
              ` 🚪 #${m.seat}${wolf(m.seat)} left: out`,
            ) + (m.badge ? t('（警徽流失）', ' (the badge is lost)') : ''),
          );
          break;
        default:
          break;
      }
    }
    lines.push('');
  }
  return [{text: lines.join('\n').trimEnd(), silent: true}];
}

/** "57%": a rate. */
const rate = (part: number, whole: number): string => `${Math.round((part / whole) * 100)}%`;

/**
 * A player's Werewolf record in words (/stats, 08 §4.3): the two sides; then (in detail) each role, the days
 * survived, the first night's deaths, the exile votes cast on wolves (as good), each god's numbers — the seer's finds,
 * the witch's saves and poisons, the guard's blocks, the hunter's shots, the knight's duels — the sheriff's badge, the
 * werewolves' self-destructs and the special wolves' shots and takes, and the night "suspects" that were wolves.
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
  // Averaged over the games that counted the days (from P5 on), not every game played.
  if (n('daysGames') > 0) {
    const days = (n('daysSurvived') / n('daysGames')).toFixed(1);
    play.push(t(`📅 平均存活 ${days} 天`, `📅 ${days} days survived on average`));
  }
  if (n('diedNight1') > 0) {
    play.push(
      t(
        `🌙 第一晚就出局 ${n('diedNight1')} 次`,
        `🌙 Out on the first night ${n('diedNight1')} times`,
      ),
    );
  }
  if (n('sheriff') > 0) {
    play.push(
      t(
        `⭐ 當過警長 ${n('sheriff')} 次（選上 ${n('elected')} 次），勝 ${n('sheriffWins')} 次`,
        `⭐ Sheriff ${n('sheriff')} times (elected ${n('elected')}), won ${n('sheriffWins')}`,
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
  const knight = r.byRole.knight ?? {};
  if (n('duels', knight) > 0) {
    play.push(
      t(
        `⚔️ 騎士：決鬥 ${n('duels', knight)} 次，抓到狼 ${n('duelsWolf', knight)} 次`,
        `⚔️ Knight: ${n('duels', knight)} duels, ${n('duelsWolf', knight)} wolves`,
      ),
    );
  }
  const king = r.byRole.wolfKing ?? {};
  if (n('shots', king) > 0) {
    play.push(
      t(
        `🔫 狼王：開槍 ${n('shots', king)} 次，帶走好人 ${n('shotsGood', king)} 次`,
        `🔫 Wolf King: ${n('shots', king)} shots, ${n('shotsGood', king)} good players`,
      ),
    );
  }
  const white = r.byRole.whiteWolf ?? {};
  if (n('takes', white) > 0) {
    play.push(
      t(
        `🐺 白狼王：帶走 ${n('takes', white)} 人（好人 ${n('takesGood', white)}）`,
        `🐺 White Wolf King: took ${n('takes', white)} along (${n('takesGood', white)} good)`,
      ),
    );
  }
  if (n('booms') > 0) {
    play.push(t(`💥 自爆 ${n('booms')} 次`, `💥 Self-destructed ${n('booms')} times`));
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
 * night (that would say who has a role), never whether a dying player has aimed, nor what a sheriff picked.
 */
function skipText(view: WerewolfView, ctx: RenderContext): string {
  const t = pick(ctx.lang);
  const nobody = t('⏭️ 現在沒有要等的人。', '⏭️ Nobody is being waited for.');
  switch (view.stage) {
    case 'night':
      // What it really does (the review before P6, F4): an unconfirmed pick stands, and the wolves' picks that are in
      // decide — after which the witch still gets her turn. The same words whoever is still awaited (F2).
      return (
        t(
          '⏭️ 略過：還沒按確定的人，選好的就算數，沒選的今晚不行動；狼人若還沒決定，以已選的為準',
          "⏭️ Skip: whoever hasn't confirmed — a pick made stands, none is no move tonight; if the wolves haven't decided, the picks that are in decide",
        ) +
        (view.inPlay.includes('witch')
          ? t('（女巫之後仍有她的回合）。', ' (the witch still gets her turn after that).')
          : t('。', '.')) +
        t(
          '\n天亮時會告訴大家房主略過了夜晚（不說是誰）。',
          '\nAt dawn everyone is told the host skipped the night (naming nobody).',
        )
      );
    case 'enlist': {
      const e = view.election!;
      const missing = livingOf(view).filter((s) => !e.decided.includes(s));
      return t(
        `⏭️ 略過：還沒按確定的 ${numbers(missing, 'zh')}，選好的算數，沒選的算不上警；然後公布誰上警。`,
        `⏭️ Skip: ${numbers(missing, 'en')} haven't confirmed — a pick stands, none is not running; then who runs is told.`,
      );
    }
    case 'death':
      return view.step
        ? t(
            `⏭️ 略過：結束 ${seatLabel(view.step.seat, ctx)} 的遺言與技能時間。`,
            `⏭️ Skip: end ${seatLabel(view.step.seat, ctx)}'s last words and ability.`,
          )
        : nobody;
    case 'badge':
      return view.badge
        ? t(
            `⏭️ 略過：${seatLabel(view.badge.seat, ctx)} 的警徽，選好的就交出，沒選就撕毀。`,
            `⏭️ Skip: ${seatLabel(view.badge.seat, ctx)}'s badge goes where picked, or is torn up.`,
          )
        : nobody;
    case 'direction':
      return view.direction
        ? t(
            `⏭️ 略過：警長 ${seatLabel(view.direction.seat, ctx)} 沒選，發言順時針。`,
            `⏭️ Skip: the sheriff, ${seatLabel(view.direction.seat, ctx)}, hasn't chosen: clockwise.`,
          )
        : nobody;
    case 'speech':
      return view.speeches?.speaker
        ? t(
            `⏭️ 略過：結束 ${seatLabel(view.speeches.speaker, ctx)} 的發言，換下一位。`,
            `⏭️ Skip: end ${seatLabel(view.speeches.speaker, ctx)}'s speech; the next one speaks.`,
          )
        : nobody;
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
      return nobody;
  }
}

// --- the card -----------------------------------------------------------------------------------------------------

/** "2、3、5": seats by number alone, for a line of many. */
const bare = (seats: readonly Seat[], lang: Lang): string => seats.join(sep(lang));

/** "4 小美、5 大雄": seats as a card's text says them. */
const called = (seats: readonly Seat[], ctx: RenderContext): string =>
  seats.map((s) => cardSeat(s, ctx)).join(sep(ctx.lang));

/** How many of the day's headlines a card has, by day and in the night after: the rest is behind 📜. */
const HEADLINES = {day: 3, night: 2};

/**
 * Who is still in, the sheriff, who is out, and what the whole table knows of a living player: the idiot's or the knight's
 * card, 🚪 a seat that left, 🛡️ and 🔱 the owner's dev 矛盾. `brief`: without the count while everyone is still in.
 */
function stateLines(view: WerewolfView, ctx: RenderContext, brief: boolean): string[] {
  const t = pick(ctx.lang);
  const living = livingOf(view);
  const out = view.alive.flatMap((a, i) => (a ? [] : [i + 1]));
  const shown: Array<[Seat, RoleId]> = [
    ...(view.idiot === null ? [] : [[view.idiot, 'idiot'] as [Seat, RoleId]]),
    ...view.duels.map((d): [Seat, RoleId] => [d.seat, 'knight']),
  ];
  const some = (icon: string, seats: readonly Seat[]) =>
    seats.length > 0 ? [`${icon} ${bare(seats, ctx.lang)}`] : [];
  return packLines([
    ...(brief && out.length === 0
      ? []
      : [t(`活著 ${living.length}/${view.players}`, `Alive ${living.length}/${view.players}`)]),
    ...(view.sheriff === null ? [] : [`⭐ ${cardSeat(view.sheriff, ctx)}`]),
    ...some('💀', out),
    ...shown
      .filter(([s]) => living.includes(s))
      .map(([s, role]) => `🃏 ${s} ${roleName(role, ctx.lang)}`),
    ...some(
      '🚪',
      living.filter((s) => view.departed.includes(s)),
    ),
    ...some('🛡️', view.shielded),
    ...some('🔱', view.speared),
  ]);
}

/** One thing that happened, as a card says it, and the vote that did it. */
interface Headline {
  line: string;
  vote?: Reveal;
}

/** What an election came to, in a few words. */
function electionShort(e: ElectionRecord, ctx: RenderContext): string {
  const t = pick(ctx.lang);
  switch (e.why) {
    case 'vote':
      return t(
        `${cardSeat(e.sheriff!, ctx)} 當選警長`,
        `${cardSeat(e.sheriff!, ctx)}: the sheriff`,
      );
    case 'alone':
      return t(
        `只有 ${cardSeat(e.sheriff!, ctx)} 競選，當選警長`,
        `${cardSeat(e.sheriff!, ctx)} ran alone: the sheriff`,
      );
    case 'nobody':
      return t('沒有人競選，沒有警長', 'Nobody ran: no sheriff');
    case 'everyone':
      return t('全員競選，沒人投票，沒有警長', 'Everyone ran: no sheriff');
    case 'withdrawn':
      return t('競選的人都退水，沒有警長', 'All withdrew: no sheriff');
    case 'tie':
      return t('PK 又平票，沒有警長', 'The PK tied: no sheriff');
    case 'no_votes':
      return t('沒有人得票，沒有警長', 'No votes: no sheriff');
    case 'boom':
      return t('有人自爆，沒有警長', 'A self-destruct: no sheriff');
    case 'deferred':
      return t('有人自爆，明天再選警長', 'A self-destruct: election tomorrow');
  }
}

/** What a vote came to, in a few words. */
function voteShort(r: Reveal, view: WerewolfView, ctx: RenderContext): string {
  const t = pick(ctx.lang);
  if (r.exiled !== null) {
    const who = cardSeat(r.exiled, ctx);
    return r.idiot
      ? t(`${who} 是白痴，留下來`, `${who} is the Idiot: stays`)
      : t(`${who} 被放逐`, `${who} is exiled`);
  }
  if (r.top.length === 0) return t('沒有人得票', 'Nobody got a vote');
  const again = r.kind === 'sheriff' || (r.kind === 'day' && view.settings.exileTie === 'pk');
  const tied = called(r.top, ctx);
  return again
    ? t(`${tied} 平票，進 PK`, `${tied} tied: a PK`)
    : t(`${tied} 平票，沒人被放逐`, `${tied} tied: nobody exiled`);
}

/** One of the day's moments as a card says it: how nobody died, never how anybody did in the night (06 §4). */
function headline(m: Moment, view: WerewolfView, ctx: RenderContext): Headline {
  const t = pick(ctx.lang);
  switch (m.type) {
    case 'election': {
      const e = view.elections[m.index]!;
      const voted = e.why === 'vote' || e.why === 'tie' || e.why === 'no_votes';
      const vote = voted
        ? view.reveals.filter((r) => r.day === m.day && !isExile(r.kind)).at(-1)
        : undefined;
      return {line: `⭐ ${electionShort(e, ctx)}`, ...(vote ? {vote} : {})};
    }
    case 'dawn': {
      const who = called(m.deaths, ctx);
      return {
        line:
          (m.deaths.length > 0
            ? t(`🌙 昨晚 ${who} 出局`, `🌙 Last night: ${who} out`)
            : t('🌙 昨晚平安夜', '🌙 Last night: nobody died')) + skipMark(view, m.night, ctx.lang),
      };
    }
    case 'shot': {
      // The shooter's card is shown to shoot; the white wolf king's take reads the same.
      const shot = view.shots[m.index]!;
      const [who, target] = [cardSeat(shot.seat, ctx), cardSeat(shot.target, ctx)];
      return {
        line: t(
          `💥 ${who}（${roleName(shot.role, 'zh')}）帶走 ${target}`,
          `💥 ${who} (${roleName(shot.role, 'en')}) took ${target}`,
        ),
      };
    }
    case 'badge': {
      const torn = view.lapses.find(
        (l) => l.stage === 'badge' && l.day === m.day && l.seats.includes(m.seat),
      );
      const mark = torn ? `${lapseWords(torn.by, ctx.lang).mark} ` : '';
      const who = cardSeat(m.seat, ctx);
      return {
        line:
          `⭐ ${mark}` +
          (m.to > 0
            ? t(
                `${who} 把警徽給 ${cardSeat(m.to, ctx)}`,
                `${who} gave ${cardSeat(m.to, ctx)} the badge`,
              )
            : t(`${who} 撕掉警徽`, `${who} tore up the badge`)),
      };
    }
    case 'boom':
      return {
        line: t(
          `💥 ${cardSeat(m.seat, ctx)} 自爆，是狼人`,
          `💥 ${cardSeat(m.seat, ctx)} self-destructed: a wolf`,
        ),
      };
    case 'duel': {
      const d = view.duels[m.index]!;
      const [knight, target] = [cardSeat(d.seat, ctx), cardSeat(d.target, ctx)];
      return {
        line: d.wolf
          ? t(
              `⚔️ 騎士 ${knight} 決鬥 ${target}：狼人，出局`,
              `⚔️ Knight ${knight} duelled ${target}: a wolf, out`,
            )
          : t(
              `⚔️ 騎士 ${knight} 決鬥 ${target}：好人，騎士出局`,
              `⚔️ Knight ${knight} duelled ${target}: good, the Knight is out`,
            ),
      };
    }
    case 'left':
      return {
        line:
          t(`🚪 ${cardSeat(m.seat, ctx)} 離開，算出局`, `🚪 ${cardSeat(m.seat, ctx)} left: out`) +
          (m.badge ? t('，沒有警長了', ', no sheriff now') : ''),
      };
    case 'vote': {
      const r = view.reveals[m.index]!;
      return {line: `${r.kind === 'pk' ? '⚖️' : '🗳️'} ${voteShort(r, view, ctx)}`, vote: r};
    }
  }
}

/** Who voted for whom, by number — the sheriff's ballot, 1.5 votes, with ⭐ — and whose the system cast (04 §1). */
function tallyLines(r: Reveal, view: WerewolfView, lang: Lang): string[] {
  const t = pick(lang);
  const mark = (s: Seat) => `${s}${weightOf(r, s) === 3 ? '⭐' : ''}`;
  const late = r.late ?? missedVotes(r);
  const lapse = view.lapses.find(
    (l) => l.stage === 'vote' && l.day === r.day && l.seats.join() === late.join(),
  );
  const sign = lapseWords(lapse?.by ?? 'timeout', lang).mark;
  const missed = late.filter((s) => r.ballots[s - 1] === null);
  const stood = late.filter((s) => r.ballots[s - 1] !== null);
  const abstained = r.ballots.flatMap((b, i) => (b === 0 ? [i + 1] : []));
  return packLines([
    ...r.candidates
      .map((c) => {
        const by = r.ballots.flatMap((b, i) => (b === c ? [i + 1] : []));
        return {c, by, n: by.reduce((sum, s) => sum + weightOf(r, s), 0)};
      })
      .filter((x) => x.by.length > 0)
      .sort((a, b) => b.n - a.n || a.c - b.c)
      .map(({c, by}) =>
        t(`${c} 號（${by.map(mark).join('、')}）`, `#${c} (${by.map(mark).join(', ')})`),
      ),
    ...(abstained.length > 0
      ? [t(`棄票 ${bare(abstained, 'zh')}`, `Abstained ${bare(abstained, 'en')}`)]
      : []),
    ...(missed.length > 0
      ? [t(`${sign} ${bare(missed, 'zh')} 沒投`, `${sign} ${bare(missed, 'en')} didn’t vote`)]
      : []),
    ...(stood.length > 0
      ? [t(`${sign} ${bare(stood, 'zh')} 沒按 ✅`, `${sign} ${bare(stood, 'en')} didn’t press ✅`)]
      : []),
  ]);
}

/** The latest day's last few headlines, the last vote among them seat by seat: what the next move is judged on. */
function newsLines(view: WerewolfView, ctx: RenderContext, most: number): string[] {
  // The sheriff vote that tied is told with its election, which is still going on.
  const tied = view.election
    ? view.reveals.filter((r) => r.day === view.day && !isExile(r.kind))
    : [];
  const news: Headline[] = [
    ...momentsOf(view, view.day).map((m) => headline(m, view, ctx)),
    ...tied.map((r) => ({line: `⭐ ${voteShort(r, view, ctx)}`, vote: r})),
  ].slice(-most);
  const last = news.filter((x) => x.vote).at(-1);
  return news.flatMap((x) => [x.line, ...(x === last ? tallyLines(x.vote!, view, ctx.lang) : [])]);
}

/** Who runs for sheriff and who withdrew, each on a line that is always there: a 退水 mid-speech moves no button. */
function raceLines(view: WerewolfView, lang: Lang): string[] {
  const e = view.election;
  if (!e?.revealed) return [];
  const t = pick(lang);
  const lapse = view.lapses.find((l) => l.stage === 'enlist' && l.day === view.day);
  const mark = lapse ? lapseWords(lapse.by, lang).mark : '';
  const left = bare(e.withdrawn, lang);
  return [
    t(`競選：${bare(e.ran, 'zh')} 號`, `Running: ${bare(e.ran, 'en')}`),
    t(`退水：${left ? `${left} 號` : '無'}`, `Withdrew: ${left || 'none'}`),
    ...(lapse
      ? [
          t(
            `${mark} ${bare(lapse.seats, 'zh')} 沒按 ✅`,
            `${mark} ${bare(lapse.seats, 'en')} didn’t press ✅`,
          ),
        ]
      : []),
  ];
}

/** The night's deaths wait for the election to end. */
const heldLines = (view: WerewolfView, lang: Lang): string[] =>
  view.heldDawn
    ? [pick(lang)('🌙 昨晚的死訊，選完警長再公布', '🌙 Last night: told after the election')]
    : [];

/** The options that are seats, the ✓ and 🚪 in front: the app cuts a long name at its end. */
function seatChoices(
  p: Prompt<WerewolfAction>,
  ctx: RenderContext,
  chosen: (seat: Seat) => boolean,
): CardButton[] {
  return p.options
    .filter((o) => /^[1-9]\d*$/.test(o.arg))
    .map((o) => {
      const seat = Number(o.arg);
      const gone = ctx.seats.find((s) => s.seat === seat)?.status === 'left';
      return {
        label: `${chosen(seat) ? '✓ ' : ''}${gone ? '🚪 ' : ''}${buttonSeat(seat, ctx)}`,
        prompt: p.key,
        option: o.arg,
      };
    });
}

/** The option for nobody, ticked in place of its icon, and ✅ beside it: always there, coloured once there is a pick. */
function pickRow(
  p: Prompt<WerewolfAction>,
  none: {icon: string; label: string; chosen: boolean},
  ready: boolean,
  confirm: string,
): CardButton[] {
  return [
    {label: `${none.chosen ? '✓' : none.icon} ${none.label}`, prompt: p.key, option: '0'},
    {label: confirm, prompt: p.key, option: 'ok', ...(ready ? {style: 'success' as const} : {})},
  ];
}

/** What a stage asks of a seat, before ⚡: the card without what every stage's has. */
type Asked = Omit<GameCard, 'chapter' | 'out'>;

/** The night (S4): the same words and buttons for every living player, whatever their pick does; only 👁 says that. */
function nightCard(
  view: WerewolfView,
  p: Prompt<WerewolfAction> | undefined,
  ctx: RenderContext,
): Asked {
  const t = pick(ctx.lang);
  const open = p !== undefined && p.options.length > 0;
  const answered = view.settings.twoPart ? view.nightAnswered : null;
  const step = answered === null ? 0 : stepOf(view, answered);
  const steps =
    answered === null
      ? ''
      : view.myConfirmed && answered >= TWO_PART_STEPS
        ? t('・3 步都好了 ✅', ' · all 3 steps ✅')
        : t(`・第 ${step}/${TWO_PART_STEPS} 步`, ` · step ${step} of ${TWO_PART_STEPS}`);
  // ✓ only while the pick can change: a confirmed one would stay on the screen all night (F6).
  const mine = (choice: number) => !view.myConfirmed && view.myPick === choice;
  return {
    title: `🌙 ${nightName(view.night, ctx.lang)}${steps}`,
    table: [
      ...stateLines(view, ctx, true),
      ...newsLines(view, ctx, HEADLINES.night),
      view.wolvesDecided
        ? t('🐺 狼人決定了', '🐺 The wolves have decided')
        : t('🐺 狼人還在選…', '🐺 The wolves are choosing…'),
    ],
    advice: !p
      ? t('等天亮…', 'Waiting for dawn…')
      : view.myConfirmed
        ? view.settings.decoys
          ? t('✅ 選好了，繼續看著手機', '✅ Done: keep looking at your phone')
          : t('✅ 選好了，等天亮', '✅ Done, waiting for dawn')
        : view.settings.decoys
          ? t('👉 每人都選一個，再按 ✅（看 👁）', '👉 Everyone picks, then ✅ (see 👁)')
          : t('👉 選一個人，再按 ✅（看 👁）', '👉 Pick a player, then ✅ (see 👁)'),
    ...(open
      ? {
          choices: seatChoices(p, ctx, mine),
          rows: [
            pickRow(
              p,
              {icon: '🙅', label: t('不選', 'Nobody'), chosen: mine(0)},
              view.myPick !== null && !view.myConfirmed,
              view.myConfirmed ? t('✅ 已確定', '✅ Confirmed') : t('✅ 確定', '✅ Confirm'),
            ),
          ],
        }
      : {}),
  };
}

/** 上警 or not, the same for every living player, the night's dead too: their deaths aren't told yet. */
function enlistCard(
  view: WerewolfView,
  p: Prompt<WerewolfAction> | undefined,
  day: string,
  ctx: RenderContext,
): Asked {
  const t = pick(ctx.lang);
  const asked = p?.options.some((o) => o.arg === 'ok') ? p : undefined;
  const choice = (option: 'y' | 'n', run: boolean, icon: string, label: string): CardButton => ({
    label: `${view.myRun === run ? '✓' : icon} ${label}`,
    prompt: 'enlist',
    option,
  });
  return {
    title: `${asked ? t('⭐ 要競選警長嗎？', '⭐ Run for sheriff?') : t('⭐ 競選警長', '⭐ The sheriff election')}｜${day}`,
    table: [
      ...stateLines(view, ctx, true),
      ...newsLines(view, ctx, HEADLINES.day),
      t('競選的人輪流發言，其他人投票', 'Who runs speaks; the others vote'),
      t('警長的一票算 1.5 票', 'The sheriff’s vote counts 1.5'),
      ...heldLines(view, ctx.lang),
    ],
    ...(view.myRunConfirmed
      ? {mine: view.myRun ? t('✅ 你要競選', '✅ You run') : t('✅ 你不競選', '✅ You don’t run')}
      : {}),
    waits: livingOf(view).filter((s) => !view.election?.decided.includes(s)),
    ...(asked
      ? {
          rows: [
            [
              choice('y', true, '🙋', t('上警', 'Run')),
              choice('n', false, '🙅', t('不上警', 'Don’t run')),
            ],
            [
              {
                label: t('✅ 確定', '✅ Confirm'),
                prompt: 'enlist',
                option: 'ok',
                ...(view.myRun !== null ? {style: 'success' as const} : {}),
              },
            ],
          ],
        }
      : {}),
  };
}

/** ⭐ the election, ⚖️ a PK, 🗣️ the day: what a round of speeches or a vote is about, at a glance. */
const kindIcon = (kind: Kind, day: string): string =>
  kind === 'day' ? day : kind === 'pk' ? '⚖️' : '⭐';

/** A speech: who speaks, who is next, and — in the campaign — 退水, for every candidate at any time. */
function speechCard(
  view: WerewolfView,
  p: Prompt<WerewolfAction> | undefined,
  day: string,
  ctx: RenderContext,
): Asked {
  const t = pick(ctx.lang);
  const sp = view.speeches!;
  const mine = sp.speaker !== null && sp.speaker === view.me;
  const icon = kindIcon(sp.kind, '🗣️');
  const turn =
    sp.kind === 'day'
      ? t('輪到你發言', 'Your turn to speak')
      : sp.kind === 'sheriff'
        ? t('輪到你競選發言', 'Your campaign speech')
        : t('輪到你 PK 發言', 'Your PK speech');
  const who = sp.speaker === null ? '' : cardSeat(sp.speaker, ctx);
  // In the campaign only the next one: who withdraws mid-speech then never makes the line any longer.
  const next = sp.order.slice(sp.at + 1, sp.at + (sp.kind === 'sheriff' ? 2 : 4));
  const has = (arg: string) => p?.options.some((o) => o.arg === arg) ?? false;
  const button = (label: string, option: string, style?: CardButton['style']): CardButton[] => [
    {label, prompt: p!.key, option, ...(style ? {style} : {})},
  ];
  return {
    title: `${icon} ${mine ? turn : t(`${who} 發言中`, `${who} speaks`)}｜${day}`,
    table: [
      ...stateLines(view, ctx, false),
      ...newsLines(view, ctx, HEADLINES.day),
      ...raceLines(view, ctx.lang),
      ...heldLines(view, ctx.lang),
      `${sp.at + 1}/${sp.order.length}` +
        (next.length > 0
          ? t(`　接著 ${bare(next, 'zh')} 號`, `  next: ${bare(next, 'en')}`)
          : t('　接著投票', '  next: the vote')),
    ],
    ...(view.myLeaving && has('ok')
      ? {advice: t('👉 退水後不能再競選，也不能投票', '👉 No running again and no vote')}
      : mine && ctx.mode === 'online'
        ? {advice: t('👉 打字就是發言，說完按 ⏭️', '👉 Type to speak, then ⏭️')}
        : {}),
    // ↩️ stands exactly where 🏳️ stood and ✅ above everything, so a double tap never withdraws.
    rows: [
      ...(has('ok') ? [button(t('✅ 確定退水', '✅ Withdraw'), 'ok', 'danger')] : []),
      ...(has('x') ? [button(t('⏭️ 說完了', '⏭️ Done'), 'x')] : []),
      ...(has('w')
        ? [
            button(
              view.myLeaving ? t('↩️ 不退了', '↩️ Keep running') : t('🏳️ 退水', '🏳️ Withdraw'),
              'w',
            ),
          ]
        : []),
    ],
  };
}

/** A vote — the exile vote, the sheriff's, their PKs: whom, who still votes, and the reader's own ballot once it is in. */
function voteCard(
  view: WerewolfView,
  p: Prompt<WerewolfAction> | undefined,
  day: string,
  ctx: RenderContext,
): Asked {
  const t = pick(ctx.lang);
  const v = view.vote!;
  const asked = p?.options.some((o) => o.arg === 'ok') ? p : undefined;
  const pk = v.kind === 'pk' || v.kind === 'sheriffPk';
  const question = isExile(v.kind)
    ? pk
      ? t('PK 投票：放逐誰？', 'The PK: exile whom?')
      : t('投票：放逐誰？', 'Vote: exile whom?')
    : pk
      ? t('PK 投票：誰當警長？', 'The PK: who is sheriff?')
      : t('投票：選誰當警長？', 'Vote: who is sheriff?');
  const going = isExile(v.kind)
    ? t(pk ? 'PK 投票中' : '放逐投票中', pk ? 'The PK vote' : 'The exile vote')
    : t(pk ? '警長 PK 投票中' : '警長投票中', pk ? 'The sheriff PK vote' : 'The sheriff vote');
  return {
    title: `${kindIcon(v.kind, '🗳️')} ${asked ? question : going}｜${day}`,
    table: [
      ...stateLines(view, ctx, false),
      ...newsLines(view, ctx, HEADLINES.day),
      ...raceLines(view, ctx.lang),
      ...heldLines(view, ctx.lang),
    ],
    // Public, like the badge.
    ...(asked && isExile(v.kind) && view.sheriff !== null && view.sheriff === view.me
      ? {advice: t('⭐ 你是警長，你的票算 1.5 票', '⭐ You are the sheriff: 1.5 votes')}
      : {}),
    ...(view.myVoteConfirmed
      ? {
          mine:
            view.myVote === null || view.myVote === 0
              ? t('✅ 你棄票', '✅ You abstained')
              : t(`✅ 你投 ${cardSeat(view.myVote, ctx)}`, `✅ For ${cardSeat(view.myVote, ctx)}`),
        }
      : {}),
    waits: v.voters.filter((s) => !v.voted.includes(s)),
    ...(asked
      ? {
          choices: seatChoices(asked, ctx, (s) => view.myVote === s),
          rows: [
            pickRow(
              asked,
              {icon: '🙅', label: t('棄票', 'Abstain'), chosen: view.myVote === 0},
              view.myVote !== null,
              t('✅ 確定', '✅ Confirm'),
            ),
          ],
        }
      : {}),
  };
}

/** A dead player's step (F10): the same for everyone who dies, whose 💥 comes with any aim and works for an ability's. */
function deathCard(
  view: WerewolfView,
  p: Prompt<WerewolfAction> | undefined,
  day: string,
  ctx: RenderContext,
): Asked {
  const t = pick(ctx.lang);
  const {seat, lastWords} = view.step!;
  const who = cardSeat(seat, ctx);
  const title = p
    ? lastWords
      ? t('💀 你出局了，說遺言吧', '💀 You are out: last words')
      : t('💀 你出局了，沒有遺言', '💀 You are out')
    : lastWords
      ? t(`💀 ${who} 說遺言`, `💀 ${who}: last words`)
      : t(`💀 ${who} 出局了`, `💀 ${who} is out`);
  return {
    title: `${title}｜${day}`,
    table: [
      ...stateLines(view, ctx, false),
      ...newsLines(view, ctx, HEADLINES.day),
      ...(lastWords
        ? []
        : [t('沒有遺言；有技能的話，現在用', 'No last words; an ability is used now')]),
    ],
    ...(p
      ? {
          advice:
            lastWords && ctx.mode === 'online'
              ? t('👉 打字就是遺言；有技能就點人', '👉 Type them. Ability: tap a player')
              : t('👉 有技能就點一個人，沒有按 ⏭️', '👉 Ability: tap a player. None: ⏭️'),
          choices: seatChoices(p, ctx, (s) => view.aim === s),
          rows: [
            [
              {label: t('⏭️ 結束', '⏭️ Done'), prompt: p.key, option: 'x'},
              // Beside ⏭️, so that no row moves once somebody is picked.
              ...(p.options.some((o) => o.arg === 'ok') && view.aim !== null
                ? [
                    {
                      label: t(`💥 帶走 ${view.aim} 號`, `💥 Take out #${view.aim}`),
                      prompt: p.key,
                      option: 'ok',
                      style: 'danger' as const,
                    },
                  ]
                : []),
            ],
          ],
        }
      : {}),
  };
}

/** The badge, passed on or torn: public, like everything about the sheriff. */
function badgeCard(
  view: WerewolfView,
  p: Prompt<WerewolfAction> | undefined,
  day: string,
  ctx: RenderContext,
): Asked {
  const t = pick(ctx.lang);
  const {seat} = view.badge!;
  const who = cardSeat(seat, ctx);
  return {
    title: `${p ? t('⭐ 警徽交給誰？', '⭐ Who gets the badge?') : t(`⭐ ${who} 交警徽`, `⭐ ${who}: the badge`)}｜${day}`,
    table: [
      ...stateLines(view, ctx, false),
      ...newsLines(view, ctx, HEADLINES.day),
      ...(view.alive[seat - 1]
        ? [t('翻牌的白痴不能再當警長', 'A revealed Idiot can’t stay sheriff')]
        : []),
    ],
    ...(p
      ? {
          choices: seatChoices(p, ctx, (s) => view.myBadgePick === s),
          rows: [
            pickRow(
              p,
              {icon: '🗑️', label: t('撕掉', 'Tear it up'), chosen: view.myBadgePick === 0},
              view.myBadgePick !== null,
              t('✅ 確定', '✅ Confirm'),
            ),
          ],
        }
      : {}),
  };
}

/** The sheriff's choice of who begins. */
function directionCard(
  view: WerewolfView,
  p: Prompt<WerewolfAction> | undefined,
  day: string,
  ctx: RenderContext,
): Asked {
  const t = pick(ctx.lang);
  const d = view.direction!;
  const [cw, ccw] = [buttonSeat(d.cw, ctx), buttonSeat(d.ccw, ctx)];
  const who = cardSeat(d.seat, ctx);
  return {
    title: `${p ? t('⭐ 發言從誰開始？', '⭐ Who speaks first?') : t(`⭐ ${who} 選順序`, `⭐ ${who}: the order`)}｜${day}`,
    table: [...stateLines(view, ctx, false), ...newsLines(view, ctx, HEADLINES.day)],
    ...(p
      ? {
          advice: t('👉 你最後發言（歸票）', '👉 You speak last'),
          rows: [
            [{label: t(`➡️ ${cw}（順時針）`, `➡️ ${cw} (clockwise)`), prompt: p.key, option: 'cw'}],
            [
              {
                label: t(`⬅️ ${ccw}（逆時針）`, `⬅️ ${ccw} (counterclockwise)`),
                prompt: p.key,
                option: 'ccw',
              },
            ],
          ],
        }
      : {}),
  };
}

/** What ⚡'s screen tells its opener: what they can do now, or why not. On their own phone, after their own tap. */
function abilityNote(note: string, lang: Lang): string {
  const t = pick(lang);
  switch (note) {
    case 'boom':
      return t('💥 自爆：馬上出局，沒有遺言，天黑', '💥 Out at once, no last words; night falls');
    case 'take':
      return t('💥 自爆後再選一人帶走，然後天黑', '💥 Then take one along; night falls');
    case 'boom_off':
      return t('💥 這桌不能自爆', '💥 No self-destruct at this table');
    case 'boom_later':
      return t('💥 自爆要等發言或競選時', '💥 Only in speeches or the election');
    case 'duel':
      return t('⚔️ 跟誰決鬥？不是狼人，你就出局', '⚔️ Duel whom? Not a wolf: you are out');
    case 'duel_later':
      return t('⚔️ 決鬥要等白天發言時', '⚔️ Duels wait for the day’s speeches');
    case 'duel_used':
      return t('⚔️ 你已經決鬥過了', '⚔️ You have duelled already');
    default:
      return t('⚡ 你沒有白天能用的技能', '⚡ You have no ability by day');
  }
}

/**
 * ⚡ on a living player's card while a day ability could be used: always the game's last row, whatever their role. Opened,
 * ↩️ stands there and 💥 above everything, so that no second tap of a double one does anything, and nothing under a finger
 * is 💥.
 */
function withAbilityOn(
  asked: Asked,
  prompts: readonly Prompt<WerewolfAction>[],
  ctx: RenderContext,
): Asked {
  const t = pick(ctx.lang);
  const p = prompts.find((x) => x.options.some((o) => o.arg === 'ab' || o.arg === 'c'));
  if (!p) return asked;
  const rows = asked.rows ?? [];
  if (p.options.some((o) => o.arg === 'ab')) {
    const label = t('⚡ 發動技能', '⚡ Use an ability');
    return {...asked, rows: [...rows, [{label, prompt: p.key, option: 'ab'}]]};
  }
  const duels = p.options.filter((o) => /^d\d+$/.test(o.arg));
  const boom = p.options.some((o) => o.arg === 'b');
  const [note = 'none'] = String(p.context?.['mine'] ?? 'none').split(',');
  return {
    ...asked,
    advice: abilityNote(note, ctx.lang),
    choices: [
      ...(asked.choices ?? []),
      ...duels.map((o) => ({
        label: `⚔️ ${buttonSeat(Number(o.arg.slice(1)), ctx)}`,
        prompt: p.key,
        option: o.arg,
      })),
    ],
    rows: [
      ...(boom
        ? [
            [
              {
                label: t('💥 自爆', '💥 Self-destruct'),
                prompt: p.key,
                option: 'b',
                style: 'danger' as const,
              },
            ],
          ]
        : []),
      ...rows,
      [{label: t('↩️ 返回', '↩️ Back'), prompt: p.key, option: 'c'}],
    ],
  };
}

function stageCard(
  view: WerewolfView,
  prompts: readonly Prompt<WerewolfAction>[],
  day: string,
  ctx: RenderContext,
): Asked {
  const of = (...keys: string[]) => prompts.find((p) => keys.includes(p.key));
  switch (view.stage) {
    case 'night':
      return nightCard(view, of('night'), ctx);
    case 'enlist':
      return enlistCard(view, of('enlist'), day, ctx);
    case 'speech':
      return speechCard(view, of('speech', 'campaign'), day, ctx);
    case 'vote':
      return voteCard(view, of('vote'), day, ctx);
    case 'death':
      return deathCard(view, of('death'), day, ctx);
    case 'badge':
      return badgeCard(view, of('badge'), day, ctx);
    case 'direction':
      return directionCard(view, of('direction'), day, ctx);
    default:
      return {
        title: view.stage === 'over' ? endText(view.reason, ctx.lang) : `${ICON} ${day}`,
        table: [...stateLines(view, ctx, false), ...newsLines(view, ctx, HEADLINES.day)],
      };
  }
}

/** The talk's heading over what is said now: the night or the day, and by day which of its phases. */
function chapterOf(view: WerewolfView, lang: Lang): string {
  const t = pick(lang);
  if (view.stage === 'night') return nightName(view.night, lang);
  const phase = (): string => {
    const kind = view.speeches?.kind ?? view.vote?.kind;
    if (view.stage === 'enlist' || kind === 'sheriff')
      return t('⭐ 競選警長', '⭐ Sheriff election');
    if (kind === 'sheriffPk') return t('⭐ 警長 PK', '⭐ Sheriff PK');
    if (kind === 'pk') return t('⚖️ 放逐 PK', '⚖️ Exile PK');
    switch (view.stage) {
      case 'direction':
      case 'speech':
        return t('🗣️ 白天發言', '🗣️ Speeches');
      case 'vote':
        return t('🗳️ 放逐投票', '🗳️ Exile vote');
      case 'death':
        return view.step?.lastWords ? t('💀 遺言', '💀 Last words') : t('💀 出局', '💀 Out');
      case 'badge':
        return t('⭐ 警徽', '⭐ The badge');
      default:
        return '';
    }
  };
  return [dayName(view.day, lang), phase()].filter(Boolean).join(t('・', ' · '));
}

/**
 * The one message a person plays on (20261225's 03 §2): what is asked and when, who is still in, the day's latest news with
 * its last vote seat by seat, and the options. **The same for every role** (S4): at night every living player's card
 * has the same words and buttons, a dead player's step reads the same for a hunter and a villager, and ⚡ is on every
 * living player's. It never says whom the night waits for, nor what a pick does: that is behind 👁.
 */
function card(
  view: WerewolfView,
  prompts: readonly Prompt<WerewolfAction>[],
  ctx: RenderContext,
): GameCard {
  const day = dayName(view.day, ctx.lang);
  return {
    ...withAbilityOn(stageCard(view, prompts, day, ctx), prompts, ctx),
    chapter: chapterOf(view, ctx.lang),
    ...(view.me !== null && !view.alive[view.me - 1] ? {out: true as const} : {}),
  };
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
  card,
  prompt,
  sections,
  announce,
  roleCard,
  peek,
  result,
  summary,
  history,
  lobby: lobbyLines,
  rules: rulesText,
  // The dev tools' 🎭 buttons (16): a role id from another build reads as itself.
  roleName: (role, lang) =>
    (ROLES as readonly string[]).includes(role) ? roleName(role as RoleId, lang) : role,
  settingLabel,
  settingValue,
  issue: issueText,
  rejection: rejectionText,
  skipText,
  channel,
  talkNote: (lang) =>
    pick(lang)(
      '💬 輪到你發言時打字，大家都看得到\n🐺 夜裡狼人打字，只有狼隊友看得到',
      '💬 On your turn, everyone reads you\n🐺 At night, only the wolves read a wolf',
    ),
  record,
  ack: (action, lang) => {
    const t = pick(lang);
    switch (action.type) {
      case 'night':
      case 'vote':
      case 'run':
      case 'badge':
        // The same for every role and every pick: a toast can be glimpsed (S4).
        return t('✅ 已選（再按「✅ 確定」）', '✅ Picked (then "✅ Confirm")');
      case 'confirm':
        return t('✅ 已確定', '✅ Confirmed');
      case 'shoot':
        return t('💥 已發動', '💥 Done');
      case 'pass':
        return t('✅ 好的', '✅ OK');
      case 'endSpeech':
        return t('✅ 發言結束', '✅ Done');
      case 'direction':
        return t('✅ 好的', '✅ OK');
      case 'boom':
        return t('💥 你自爆了', '💥 You self-destructed');
      case 'duel':
        return t('⚔️ 決鬥！', '⚔️ A duel!');
      case 'ability':
        // The same for anyone who opens or closes it.
        return action.open ? t('⚡ 技能', '⚡ Abilities') : t('↩️ 好的', '↩️ OK');
      default:
        // The aim and the 退水 pick: the prompt itself shows them.
        return '';
    }
  },
};
