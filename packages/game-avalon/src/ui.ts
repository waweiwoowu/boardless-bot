import {
  buttonSeat,
  cardSeat,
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
  scriptText,
  settingLabel,
  settingValue,
  shortRoleName,
  sizesLine,
  teamName,
} from './copy.js';
import {ROLES, TEAM_OF, type RoleId, type Team} from './roles.js';
import type {AvalonAction, EndReason, Lapse, Proposal, QuestResult} from './rules.js';
import type {AvalonSettings} from './settings.js';
import type {AvalonView} from './view.js';

/**
 * Avalon's screens, 繁體中文 and English, drawn from views only (S1, S3). Two rules shape them (S4): **the board is
 * public** — it looks the same for every role, and a seat's own secret lives on its spoilered role card — and **the
 * quest prompt is the same for every member**, good or evil, before and after the card is played.
 */

const ICON = '🏰';

const sep = (lang: Lang): string => (lang === 'en' ? ', ' : '、');

/** "1 號 小明、4 號 Amy". */
function names(seats: readonly Seat[], ctx: RenderContext): string {
  return seats.map((s) => seatLabel(s, ctx)).join(sep(ctx.lang));
}

/** "1、4 號" / "#1, #4": numbers only, for short lines. */
function numbers(seats: readonly Seat[], lang: Lang): string {
  return lang === 'en' ? seats.map((s) => `#${s}`).join(', ') : `${seats.join('、')} 號`;
}

/** "1 小明": the compact form of the vote lists (05 §8). */
function compact(seat: Seat, ctx: RenderContext): string {
  const name = ctx.seats.find((s) => s.seat === seat)?.name;
  return name ? `${seat} ${name}` : String(seat);
}

const sizeOf = (view: AvalonView, round = view.round): number => view.sizes[round - 1] ?? 0;
const playing = (view: AvalonView): boolean =>
  view.stage === 'team' || view.stage === 'vote' || view.stage === 'quest';

/** ✅ ❌ ⏳ ⬜ ⬜: the five quests. */
function track(view: AvalonView): string {
  return [1, 2, 3, 4, 5]
    .map((round) => {
      const q = view.quests.find((x) => x.round === round);
      if (q) return q.success ? '✅' : '❌';
      return round === view.round && playing(view) ? '⏳' : '⬜';
    })
    .join(' ');
}

/** ●●○○○: rejections so far this round, out of the five that end the game. */
function rejections(view: AvalonView): string {
  const n = Math.max(0, view.attempt - 1);
  return '●'.repeat(n) + '○'.repeat(Math.max(0, 5 - n));
}

function fifthWarning(view: AvalonView, lang: Lang): string {
  const t = pick(lang);
  return view.fifthRejection === 'auto_approve'
    ? t(
        '🔨 本輪第 5 次提案：這支隊伍會自動通過',
        '🔨 The fifth proposal of the round: this team goes without a vote',
      )
    : t(
        '⚠️ 本輪第 5 次提案：再否決，邪惡方直接獲勝！',
        '⚠️ The fifth proposal of the round: one more rejection and evil wins!',
      );
}

function twoFailNote(lang: Lang): string {
  return pick(lang)(
    '（這一輪要 2 張失敗，任務才會失敗）',
    '(This quest fails only with two Fail cards.)',
  );
}

/** "🌊 湖中女神：3 號 小王｜拿過：5、3 號": who holds her, and who can't be examined any more. */
function ladyLine(holder: Seat, holders: readonly Seat[], ctx: RenderContext): string {
  const t = pick(ctx.lang);
  return (
    t(`🌊 湖中女神：${seatLabel(holder, ctx)}`, `🌊 Lady of the Lake: ${seatLabel(holder, ctx)}`) +
    (holders.length > 1
      ? t(`｜拿過：${numbers(holders, 'zh')}`, ` | has held her: ${numbers(holders, 'en')}`)
      : '')
  );
}

/** "🌊 3 號 小王 查驗了 5 號 Ken，湖中女神交給 5 號 Ken": a use, as everyone may know it. */
function ladyUseLine(use: {holder: Seat; target: Seat}, ctx: RenderContext): string {
  const t = pick(ctx.lang);
  return t(
    `🌊 ${seatLabel(use.holder, ctx)} 查驗了 ${seatLabel(use.target, ctx)}，湖中女神交給 ${seatLabel(use.target, ctx)}`,
    `🌊 ${seatLabel(use.holder, ctx)} examined ${seatLabel(use.target, ctx)}, who takes the Lady`,
  );
}

/** The default applied in a stage of a round (and proposal), if any. */
function lapseOf(
  view: AvalonView,
  stage: Lapse['stage'],
  round: number,
  attempt?: number,
): Lapse | undefined {
  return view.lapses.find(
    (l) =>
      l.stage === stage && l.round === round && (attempt === undefined || l.attempt === attempt),
  );
}

/**
 * A default, as everyone is told it (05 §4: the bot never decides silently): who didn't act, why — the deadline
 * (⏰), the host's ⏭️, or they had left (🚪) — and what it came to.
 */
function lapseLine(l: Lapse, view: AvalonView, ctx: RenderContext): string {
  const t = pick(ctx.lang);
  const mark = l.by === 'host' ? '⏭️' : l.by === 'absent' ? '🚪' : '⏰';
  const why =
    l.by === 'host'
      ? t('房主略過', 'the host skipped')
      : l.by === 'absent'
        ? t('已離開', 'left the table')
        : t('時間到', 'time ran out');
  const who = (lang: Lang) => numbers(l.seats, lang);
  switch (l.stage) {
    case 'team':
      return t(
        `${mark} 隊長沒送出隊伍（${why}）：系統用他選的人，再從隊長起順時針補齊`,
        `${mark} The leader sent no team (${why}): their picks, then the seats from the leader on clockwise`,
      );
    case 'vote':
      return t(
        `${mark} ${who('zh')}沒投票（${why}）：算作不贊成`,
        `${mark} ${who('en')} did not vote (${why}): not an approval`,
      );
    case 'quest':
      return t(
        `${mark} ${who('zh')}沒出牌（${why}）：以成功計`,
        `${mark} ${who('en')} played no card (${why}): counted as Success`,
      );
    case 'lady': {
      const use = view.lady?.uses.find((u) => u.round === l.round);
      return use?.target
        ? t(
            `${mark} 湖中女神沒按確定（${why}）：以選好的 ${seatLabel(use.target, ctx)} 為準`,
            `${mark} The Lady was not confirmed (${why}): her pick, ${seatLabel(use.target, ctx)}, stands`,
          )
        : t(
            `${mark} 湖中女神沒有選人（${why}）：這一輪不查驗`,
            `${mark} The Lady picked nobody (${why}): no examination this round`,
          );
    }
    case 'assassin':
      return view.assassination
        ? t(
            `${mark} 刺客沒按確定（${why}）：以選好的 ${seatLabel(view.assassination.target, ctx)} 為準`,
            `${mark} The Assassin did not confirm (${why}): the pick, ${seatLabel(view.assassination.target, ctx)}, stands`,
          )
        : t(
            `${mark} 刺客沒有選人（${why}）：刺殺失敗`,
            `${mark} The Assassin named nobody (${why}): no hit`,
          );
  }
}

function endText(reason: EndReason | null, lang: Lang): string {
  const t = pick(lang);
  switch (reason) {
    case 'three_fails':
      return t('😈 邪惡方獲勝！三個任務失敗。', '😈 Evil wins! Three quests failed.');
    case 'five_rejections':
      return t(
        '😈 邪惡方獲勝！同一輪 5 次提案都被否決。',
        '😈 Evil wins! Five teams were rejected in one round.',
      );
    case 'merlin_assassinated':
      return t('😈 邪惡方獲勝！刺客找到了梅林。', '😈 Evil wins! The Assassin found Merlin.');
    case 'assassin_missed':
      return t('🏆 正義方獲勝！刺客沒有找到梅林。', '🏆 Good wins! The Assassin missed Merlin.');
    case 'assassin_timeout':
      return t('🏆 正義方獲勝！刺客沒有出手。', '🏆 Good wins! The Assassin named nobody.');
    case 'three_successes':
      return t('🏆 正義方獲勝！三個任務成功。', '🏆 Good wins! Three quests succeeded.');
    default:
      return t('🏁 遊戲結束', '🏁 Game over');
  }
}

function board(view: AvalonView, ctx: RenderContext): UiMessage {
  const t = pick(ctx.lang);
  const b = new TextBuilder();
  // Blank lines between the blocks (the owner's ask after the live checks: the text was too tight to read).
  b.line(`${ICON} ${t('阿瓦隆', 'Avalon')}｜${t('桌號', 'table')} ${ctx.code}`);
  b.line();
  b.line(t('任務：', 'Quests: ') + track(view));
  b.line(
    t('各輪人數：', 'Team sizes: ') +
      sizesLine(view.players, ctx.lang) +
      (view.twoFails ? t('（* 需 2 張失敗）', ' (* needs 2 Fails)') : ''),
  );
  if (view.lady) b.line(ladyLine(view.lady.holder, view.lady.holders, ctx));
  if (playing(view)) {
    b.line(
      t(
        `第 ${view.round} 輪・第 ${view.attempt} 次提案`,
        `Round ${view.round} · proposal ${view.attempt}`,
      ) +
        (view.attempt > 1
          ? t(`　否決 ${rejections(view)}`, ` · rejected ${rejections(view)}`)
          : ''),
    );
    if (view.attempt >= 5 && view.stage !== 'quest') b.line(fifthWarning(view, ctx.lang));
  }
  b.line();
  for (const info of ctx.seats) {
    const s = info.seat;
    const who =
      ` ${seatLabel(s, ctx)}` +
      (info.host ? ' 🏠' : '') +
      (s === ctx.me ? t('（你）', ' (you)') : '') +
      seatStatusMark(info);
    // What the seat is doing in the game, after a wide space: 👑 leads, ⚔️ on the team, ✅/🃏 done, ⏳ waited for.
    const marks: string[] = [];
    const role = view.roles?.[s - 1];
    if (view.stage === 'over' && role) {
      marks.push(shortRoleName(role, ctx.lang) + (view.winner === TEAM_OF[role] ? ' 🏆' : ''));
    } else {
      if (playing(view) && s === view.leader) marks.push('👑');
      if (view.lady?.holder === s) marks.push('🌊');
      if (view.team.includes(s)) marks.push('⚔️');
      if (view.stage === 'vote') marks.push(view.voted.includes(s) ? '✅' : '⏳');
      if (view.stage === 'quest' && view.team.includes(s)) {
        marks.push(view.played.includes(s) ? '🃏' : '⏳');
      }
    }
    b.line(marks.length > 0 ? `${who}　${marks.join(' ')}` : who);
  }
  // Every quest so far, between the seats and what is happening now.
  const log = questLog(view, ctx);
  if (log.length > 0) {
    b.line();
    for (const line of log) b.line(line);
  }
  if (view.stage !== 'setup') b.line();
  switch (view.stage) {
    case 'team':
      b.line(
        view.withdrawn
          ? t(
              `↩️ 隊長 ${seatLabel(view.leader, ctx)} 撤回了隊伍，正在重選 ${sizeOf(view)} 人…`,
              `↩️ The leader, ${seatLabel(view.leader, ctx)}, took the team back and is picking ${sizeOf(view)} again…`,
            )
          : t(
              `⏳ 隊長 ${seatLabel(view.leader, ctx)} 正在選 ${sizeOf(view)} 人…`,
              `⏳ The leader, ${seatLabel(view.leader, ctx)}, is picking ${sizeOf(view)}…`,
            ),
      );
      break;
    case 'vote':
      b.line(
        t(
          `🗳️ 投票中 ${view.voted.length}/${view.players}`,
          `🗳️ Voting: ${view.voted.length}/${view.players}`,
        ),
      );
      break;
    case 'quest':
      b.line(
        t(
          `⚔️ 任務中：已出牌 ${view.played.length}/${view.team.length}`,
          `⚔️ On the quest: ${view.played.length}/${view.team.length} cards in`,
        ),
      );
      break;
    case 'lady':
      if (view.lady) {
        b.line(
          t(
            `🌊 湖中女神：${seatLabel(view.lady.holder, ctx)} 正在選一位查驗…`,
            `🌊 The Lady of the Lake: ${seatLabel(view.lady.holder, ctx)} is choosing whom to examine…`,
          ),
        );
      }
      break;
    case 'assassin':
      b.line(
        t(
          '🗡️ 三個任務成功！刺客正在找梅林…',
          '🗡️ Three successes! The Assassin is looking for Merlin…',
        ),
      );
      break;
    case 'over':
      b.line(endText(view.reason, ctx.lang));
      break;
    default:
      break;
  }
  return b.build({silent: true});
}

// --- the card -----------------------------------------------------------------------------------------------------

/** "2、3、5": seats by number alone, for a line of many. */
const bare = (seats: readonly Seat[], lang: Lang): string => seats.join(sep(lang));

/** ⏰ time ran out, ⏭️ the host skipped, 🚪 they had left: why a default was applied, in one mark. */
const lapseMark = (l: Lapse): string => (l.by === 'host' ? '⏭️' : l.by === 'absent' ? '🚪' : '⏰');

/** "任務 ✅ ❌ ⏳ 5 5　否決 2/5": the quests (those to come by their size) and how close five rejections are. */
function questsLine(view: AvalonView, lang: Lang): string {
  const t = pick(lang);
  const quests = view.sizes
    .map((size, i) => {
      const q = view.quests.find((x) => x.round === i + 1);
      if (q) return questMark(q);
      return playing(view) && view.round === i + 1 ? '⏳' : String(size);
    })
    .join(' ');
  const rejected = Math.max(0, view.attempt - 1);
  return (
    t(`任務 ${quests}`, `Quests ${quests}`) +
    (playing(view) ? t(`　否決 ${rejected}/5`, `  Rejected ${rejected}/5`) : '')
  );
}

/** Who voted for a team and who against, by number: what the next vote is judged on. */
function votesLine(p: Proposal, view: AvalonView, lang: Lang): string {
  const t = pick(lang);
  if (p.auto) return t('🔨 第 5 次提案，自動通過', '🔨 Fifth team: went without a vote');
  const of = (vote: boolean | null) =>
    (p.votes ?? []).flatMap((v, i) => (v === vote ? [i + 1] : []));
  const side = (seats: Seat[]) => (seats.length > 0 ? bare(seats, lang) : t('無', 'none'));
  const none = of(null);
  const lapse = lapseOf(view, 'vote', p.round, p.attempt);
  return [
    `👍 ${side(of(true))}`,
    `👎 ${side(of(false))}`,
    ...(none.length > 0
      ? [`${lapse ? lapseMark(lapse) : '⏳'} ${bare(none, lang)} ${t('沒投', 'no vote')}`]
      : []),
  ].join(t('　', '  '));
}

/** How a quest went, in a few words: "✅ 任務成功", "❌ 2 張失敗", and "✅ 成功，1 張失敗" where it takes two. */
function questShort(q: QuestResult, lang: Lang): string {
  const t = pick(lang);
  const fails = t(`${q.fails} 張失敗`, failsEn(q.fails));
  if (!q.success) return `❌ ${fails}`;
  return q.fails > 0
    ? t(`✅ 成功，${fails}`, `✅ Success, ${fails}`)
    : t('✅ 任務成功', '✅ Success');
}

/** The team voted on or on the quest was filled up by the system, its leader's time being up. */
function filledLines(view: AvalonView, lang: Lang): string[] {
  const l = lapseOf(view, 'team', view.round, view.attempt);
  if (!l) return [];
  const mark = lapseMark(l);
  return [pick(lang)(`${mark} 隊長沒送出，由系統補齊`, `${mark} Not sent in time: filled up`)];
}

/**
 * The last team put to the vote: who was on it, what became of it, who voted how, and whose card the system played.
 * While that team is on its quest, it is the team the quest is about.
 */
function lastTeamLines(view: AvalonView, ctx: RenderContext): string[] {
  const t = pick(ctx.lang);
  const p = view.proposals.filter((x) => x.approved !== null).at(-1);
  if (!p) return [];
  const q = p.approved ? view.quests.find((x) => x.round === p.round) : undefined;
  const unplayed = q && lapseOf(view, 'quest', q.round);
  const team = p.team.map((s) => cardSeat(s, ctx)).join(sep(ctx.lang));
  const nums = bare(p.team, ctx.lang);
  return [
    view.stage === 'quest'
      ? t(`⚔️ 隊員：${team}`, `⚔️ Team: ${team}`)
      : t(`上一隊 ${nums}：`, `Last team ${nums}: `) +
        (q ? questShort(q, ctx.lang) : t('否決', 'rejected')),
    ...(view.stage === 'quest' ? filledLines(view, ctx.lang) : []),
    votesLine(p, view, ctx.lang),
    ...(unplayed
      ? [
          t(
            `${lapseMark(unplayed)} ${bare(unplayed.seats, 'zh')} 沒出牌，算成功`,
            `${lapseMark(unplayed)} ${bare(unplayed.seats, 'en')}: no card, a Success`,
          ),
        ]
      : []),
  ];
}

/** Who holds the Lady; for the round after she was used, who examined whom instead — never what they saw. */
function ladyLines(view: AvalonView, ctx: RenderContext): string[] {
  const {lady} = view;
  if (!lady || !playing(view)) return [];
  const t = pick(ctx.lang);
  const use = lady.uses.find((u) => u.round === view.round - 1);
  const lapse = use && lapseOf(view, 'lady', use.round);
  const mark = lapse ? `${lapseMark(lapse)} ` : '';
  if (!use) {
    const holder = cardSeat(lady.holder, ctx);
    return [t(`🌊 湖中女神：${holder}`, `🌊 The Lady: ${holder}`)];
  }
  const by = cardSeat(use.holder, ctx);
  if (use.target === null) return [`🌊 ${mark}${t(`${by} 沒有查驗`, `${by}: nobody examined`)}`];
  const target = cardSeat(use.target, ctx);
  return [
    `🌊 ${mark}${t(`${by} 查驗了 ${target}，女神給 ${use.target} 號`, `${by} examined ${target}, now the holder`)}`,
  ];
}

/** A house rule that decides this very round, said while it can still be used: the last proposal, the two-Fail quest. */
function roundNotes(view: AvalonView, lang: Lang): string[] {
  const t = pick(lang);
  return [
    ...(view.twoFails === view.round
      ? [t('🛡️ 這輪要 2 張失敗才算失敗', '🛡️ This quest takes two Fails')]
      : []),
    ...(view.attempt >= 5 && view.stage !== 'quest'
      ? [
          view.fifthRejection === 'auto_approve'
            ? t('🔨 第 5 次提案：不投票，直接出發', '🔨 Fifth team: it goes without a vote')
            : t('⚠️ 再否決一次，邪惡方就贏了！', '⚠️ Rejected again, evil wins!'),
        ]
      : []),
  ];
}

/** The seats to pick from, the ✓ and 🚪 in front: the app cuts a long name at its end. */
function seatChoices(
  p: Prompt<AvalonAction>,
  ctx: RenderContext,
  chosen: (seat: Seat) => boolean,
): CardButton[] {
  return p.options
    .filter((o) => o.arg !== 'ok')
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

/** What confirms a pick: always there, so that no button moves once somebody is picked, and coloured then. */
const confirmButton = (
  p: Prompt<AvalonAction>,
  label: string,
  style: CardButton['style'],
  ready: boolean,
): CardButton => ({label, prompt: p.key, option: 'ok', ...(ready && style ? {style} : {})});

/** 贊成 and 反對, the reader's own vote ticked and the only one still coloured, and the leader's ↩️ under them. */
function voteRows(p: Prompt<AvalonAction>, view: AvalonView, lang: Lang): CardButton[][] {
  const choice = (
    option: 'y' | 'n',
    approve: boolean,
    style: 'success' | 'danger',
  ): CardButton => ({
    label: voteLabel(approve, lang).replace(/^\S+/u, (icon) =>
      view.myVote === approve ? '✓' : icon,
    ),
    prompt: p.key,
    option,
    ...(view.myVote === null || view.myVote === approve ? {style} : {}),
  });
  const has = (arg: string) => p.options.some((o) => o.arg === arg);
  return [
    ...(has('y') ? [[choice('y', true, 'success'), choice('n', false, 'danger')]] : []),
    ...(has('w') ? [[{...withdrawButton(lang), prompt: p.key, option: 'w'}]] : []),
  ];
}

/**
 * The one message a person plays on (20261225's 03 §2): what is asked and where in the game, the quests and the last
 * team's votes, which a team and a vote are judged on, and the options. The same words for every role (S4): a member's
 * card at a quest is the same good or evil, and while the Assassin chooses every card has the same first line, the
 * Assassin's too, and says nothing of whom the table waits for.
 */
function card(
  view: AvalonView,
  prompts: readonly Prompt<AvalonAction>[],
  ctx: RenderContext,
): GameCard {
  const t = pick(ctx.lang);
  const round = t(`第 ${view.round} 輪`, `Round ${view.round}`);
  /** The talk's heading over what is said now. */
  const chapter = (phase: string): string => `${round}${t('・', ' · ')}${phase}`;
  const nth = view.attempt;
  const asked = prompts.find((p) => p.options.length > 0);
  const leader = cardSeat(view.leader, ctx);
  const size = sizeOf(view);
  const table = [questsLine(view, ctx.lang), ...lastTeamLines(view, ctx), ...ladyLines(view, ctx)];
  // Taken back this turn: the votes cast on that team are gone, and nobody ever sees them.
  const back = view.withdrawals.find((w) => w.round === view.round && w.attempt === view.attempt);
  const taken = back
    ? [
        t(
          `↩️ 隊長撤回了 ${bare(back.team, 'zh')}，票不算`,
          `↩️ ${bare(back.team, 'en')} taken back, votes void`,
        ),
      ]
    : [];
  // The holder's own: what she showed is behind 👁, never on the card (S5).
  const seen = view.lady?.findings.at(-1);
  const showed =
    seen && seen.holder === view.me && seen.round === view.round - 1 && view.attempt === 1
      ? {
          advice: t(
            `👉 ${cardSeat(seen.target, ctx)} 是哪一方：看 👁`,
            `👉 Which side is ${cardSeat(seen.target, ctx)}? See 👁`,
          ),
        }
      : {};
  switch (view.stage) {
    case 'team': {
      const draft = view.draft ?? [];
      return {
        title:
          (asked
            ? t(`👑 你是隊長：選 ${size} 人出任務`, `👑 You lead: pick ${size}`)
            : t(`👑 ${leader} 選 ${size} 人中`, `👑 ${leader} picks ${size}`)) + `｜${round}`,
        table: [...table, ...taken, ...roundNotes(view, ctx.lang)],
        ...showed,
        ...(asked
          ? {
              choices: seatChoices(asked, ctx, (s) => draft.includes(s)),
              rows: [
                [
                  confirmButton(
                    asked,
                    t(
                      `✅ 確認隊伍（${draft.length}/${size}）`,
                      `✅ Confirm (${draft.length}/${size})`,
                    ),
                    'success',
                    draft.length === size,
                  ),
                ],
              ],
            }
          : {}),
        chapter: chapter(t(`👑 第 ${nth} 次提案`, `👑 Proposal ${nth}`)),
      };
    }
    case 'vote': {
      const open = asked?.options.some((o) => o.arg === 'y') ?? false;
      const team = view.team.map((s) => cardSeat(s, ctx)).join(sep(ctx.lang));
      return {
        title:
          (!open
            ? t('🗳️ 投票中', '🗳️ The vote')
            : view.myVote === null
              ? t('🗳️ 投票：這隊出任務嗎？', '🗳️ Send this team?')
              : t('🗳️ 投好了，還可以改', '🗳️ Voted (can change)')) + `｜${round}`,
        table: [
          ...table,
          ...taken,
          '',
          t(`👑 ${leader} 提名：${team}`, `👑 ${leader} named: ${team}`),
          ...filledLines(view, ctx.lang),
          ...roundNotes(view, ctx.lang),
        ],
        ...showed,
        ...(view.myVote === null
          ? {}
          : {
              mine: view.myVote ? t('✅ 你投贊成', '✅ Approved') : t('❌ 你投反對', '❌ Rejected'),
            }),
        waits: ctx.seats.map((s) => s.seat).filter((s) => !view.voted.includes(s)),
        ...(asked ? {rows: voteRows(asked, view, ctx.lang)} : {}),
        chapter: chapter(t(`🗳️ 第 ${nth} 次提案投票`, `🗳️ Vote on proposal ${nth}`)),
      };
    }
    case 'quest':
      return {
        title:
          (asked ? t('⚔️ 請出牌', '⚔️ Play your card') : t('⚔️ 出任務中', '⚔️ On the quest')) +
          `｜${round}`,
        table: [...table, ...roundNotes(view, ctx.lang)],
        // Once the card is in it says so, never which one, good and evil alike (D10, S4).
        ...(view.me !== null && view.played.includes(view.me)
          ? {mine: t('🃏 你已出牌', '🃏 Card played')}
          : {}),
        waits: view.team.filter((s) => !view.played.includes(s)),
        ...(asked
          ? {
              advice: t('👉 出了不能改；只公布失敗張數', '👉 Final; only the Fails are counted'),
              rows: [
                [
                  {
                    label: t('✅ 成功', '✅ Success'),
                    prompt: asked.key,
                    option: 's',
                    style: 'success',
                  },
                  {label: t('❌ 失敗', '❌ Fail'), prompt: asked.key, option: 'f', style: 'danger'},
                ],
              ],
            }
          : {}),
        chapter: chapter(t('⚔️ 出任務', '⚔️ The quest')),
      };
    case 'lady': {
      const target = view.lady?.pick ?? null;
      const holder = view.lady ? cardSeat(view.lady.holder, ctx) : '';
      return {
        title:
          (asked
            ? t('🌊 湖中女神：查驗誰？', '🌊 The Lady: examine whom?')
            : t(`🌊 ${holder} 選人查驗中`, `🌊 ${holder} examines`)) + `｜${round}`,
        table,
        ...(asked
          ? {
              advice: t('👉 結果只有你知道，女神交給對方', '👉 Only you learn it; they get her'),
              choices: seatChoices(asked, ctx, (s) => s === target),
              rows: [
                [
                  confirmButton(
                    asked,
                    t('🌊 確定查驗', '🌊 Examine') +
                      (target === null ? '' : ` ${buttonSeat(target, ctx)}`),
                    'primary',
                    target !== null,
                  ),
                ],
              ],
            }
          : {}),
        chapter: chapter(t('🌊 湖中女神', '🌊 The Lady of the Lake')),
      };
    }
    case 'assassin':
      return {
        title: t('🗡️ 三個任務成功，刺客在找梅林', '🗡️ The Assassin looks for Merlin'),
        table: [
          ...table,
          '',
          t('😈 邪惡方：按 👁 看全隊，和刺客討論', '😈 Evil: 👁 shows your team; talk it over'),
          ...(ctx.mode === 'online'
            ? [t('（邪惡方打的字只有邪惡方看得到）', '(What evil types, evil alone reads)')]
            : []),
          t('🏰 正義方：等刺客決定', '🏰 Good: wait for the Assassin'),
        ],
        ...(asked
          ? {
              advice: t('👉 你覺得誰是梅林？猜中就贏', '👉 Who is Merlin? Right, and evil wins'),
              choices: seatChoices(asked, ctx, (s) => s === view.target),
              rows: [
                [
                  confirmButton(
                    asked,
                    t('🗡️ 確定刺殺', '🗡️ Name Merlin') +
                      (view.target === null
                        ? ''
                        : `${t(' ', ': ')}${buttonSeat(view.target, ctx)}`),
                    'danger',
                    view.target !== null,
                  ),
                ],
              ],
            }
          : {}),
        chapter: t('🗡️ 刺殺梅林', '🗡️ The assassination'),
      };
    default:
      return {title: endText(view.reason, ctx.lang)};
  }
}

// --- the prompts --------------------------------------------------------------------------------------------------

/** Seat buttons, three to a row (four at a ten-seat table: 04 §10, "buttons are 3–4 per row"). */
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

function teamPrompt(view: AvalonView, ctx: RenderContext): UiMessage {
  const t = pick(ctx.lang);
  const size = sizeOf(view);
  const draft = view.draft ?? [];
  const example = Array.from({length: size}, (_, i) => i + 1).join(' ');
  const b = new TextBuilder()
    .line(
      t(
        `👑 你是第 ${view.round} 輪隊長：請選 ${size} 人出任務`,
        `👑 You lead round ${view.round}: pick ${size} players for the quest`,
      ),
    )
    .line()
    .line(
      t(
        `（點座位選人，或直接輸入座號，例如：${example}）`,
        `(Tap the seats, or type their numbers, e.g. ${example}.)`,
      ),
    );
  if (view.twoFails === view.round) b.line(twoFailNote(ctx.lang));
  if (view.attempt >= 5) b.line(fifthWarning(view, ctx.lang));
  if (view.withdrawn) {
    b.line(
      t(
        '↩️ 你撤回過一次了：這次送出的隊伍就直接投票，不能再撤回。',
        '↩️ You took a team back once: the next one goes to the vote for good.',
      ),
    );
  }
  b.line();
  b.line(
    draft.length > 0
      ? t(
          `已選：${names(draft, ctx)}（${draft.length}/${size}）`,
          `Picked: ${names(draft, ctx)} (${draft.length}/${size})`,
        )
      : t(`已選：還沒有（0/${size}）`, `Picked: nobody yet (0/${size})`),
  );
  const seats = ctx.seats.map((s) => s.seat);
  return b.build({
    buttons: [
      ...seatRows(seats, ctx, (s) => draft.includes(s)),
      [
        // Green once the count is right (the friends' game: two leaders pressed it short); before that a plain
        // button whose press `decide` refuses with the count it needs — never a grey one, which Telegram Web
        // can't show (Q20).
        {
          label: t(
            `✅ 確認隊伍（${draft.length}/${size}）`,
            `✅ Confirm (${draft.length}/${size})`,
          ),
          option: 'ok',
          ...(draft.length === size ? {style: 'success' as const} : {}),
        },
      ],
    ],
  });
}

function voteLabel(approve: boolean, lang: Lang): string {
  return approve ? pick(lang)('✅ 贊成', '✅ Approve') : pick(lang)('❌ 反對', '❌ Reject');
}

/** "👑 隊長：…" and "⚔️ 提名：…": who leads a proposal and whom they named, one line each. */
function leaderAndTeam(
  b: TextBuilder,
  leader: Seat,
  team: readonly Seat[],
  ctx: RenderContext,
): void {
  const t = pick(ctx.lang);
  b.line(t(`👑 隊長：${seatLabel(leader, ctx)}`, `👑 Leader: ${seatLabel(leader, ctx)}`));
  b.line(t(`⚔️ 提名：${names(team, ctx)}`, `⚔️ Team: ${names(team, ctx)}`));
}

/** The leader's way back to team building, once per turn, under their vote (the friends' house rule). */
function withdrawButton(lang: Lang): UiButton {
  return {label: pick(lang)('↩️ 撤回重選（限一次）', '↩️ Take it back (once)'), option: 'w'};
}

/**
 * The vote; once a locked vote is in, the same text without the vote buttons until the reveal. The leader's also
 * offers ↩️ — take the team back and pick again — until they have used it once this turn.
 */
function votePrompt(p: Prompt<AvalonAction>, view: AvalonView, ctx: RenderContext): UiMessage {
  const t = pick(ctx.lang);
  const b = new TextBuilder()
    .line(
      t(
        `🗳️ 第 ${view.round} 輪・第 ${view.attempt} 次提案`,
        `🗳️ Round ${view.round} · proposal ${view.attempt}`,
      ),
    )
    .line();
  leaderAndTeam(b, view.leader, view.team, ctx);
  const filled = lapseOf(view, 'team', view.round, view.attempt);
  if (filled) b.line(lapseLine(filled, view, ctx));
  // A team taken back this turn: said here, in the vote that replaces it, not in a message of its own.
  const back = view.withdrawals.find((w) => w.round === view.round && w.attempt === view.attempt);
  if (back) {
    b.line(
      t(
        `↩️ 隊長撤回了原本的隊伍（${numbers(back.team, 'zh')}）後重選：剛才的票不算、也不公開。`,
        `↩️ The leader took the first team (${numbers(back.team, 'en')}) back and picked again: the votes cast on it don't count and stay unseen.`,
      ),
    );
  }
  if (view.attempt >= 5) b.line(fifthWarning(view, ctx.lang));
  const canVote = p.options.some((o) => o.arg === 'y');
  const canWithdraw = p.options.some((o) => o.arg === 'w');
  const withdrawRow = canWithdraw ? [[withdrawButton(ctx.lang)]] : [];
  const withdrawNote = t(
    '（大家投完前，你可以撤回這支隊伍、重選一次）',
    '(Until everyone has voted, you can take this team back and pick again, once.)',
  );
  if (!canVote) {
    if (view.myVote !== null) {
      b.line().line(
        t(
          `你投了：${voteLabel(view.myVote, 'zh')}（不能改）；等大家投完…`,
          `Your vote: ${voteLabel(view.myVote, 'en')} (final); waiting for the others…`,
        ),
      );
    }
    if (canWithdraw) b.line(withdrawNote);
    return withdrawRow.length > 0 ? b.build({buttons: withdrawRow}) : b.build();
  }
  b.line()
    .line(t('贊成這支隊伍出任務嗎？', 'Send this team on the quest?'))
    .line(
      // Online a typed word is table talk, never a vote (Q23): only in person is typing one.
      ctx.mode === 'online'
        ? t(
            '（請按按鈕投票：打的字會轉給同桌）',
            '(Vote with the buttons: what you type goes to the table.)',
          )
        : t('（也可以輸入「贊成」或「反對」）', '(You can also type approve or reject.)'),
    );
  if (view.myVote !== null) {
    b.line();
    b.line(
      t(
        `你投了：${voteLabel(view.myVote, 'zh')}（大家投完前都可以改）`,
        `Your vote: ${voteLabel(view.myVote, 'en')} (you can change it until everyone has voted)`,
      ),
    );
  }
  if (canWithdraw) b.line(withdrawNote);
  const mark = (approve: boolean) => (view.myVote === approve ? ' ✓' : '');
  return b.build({
    buttons: [
      [
        {label: voteLabel(true, ctx.lang) + mark(true), option: 'y', style: 'success'},
        {label: voteLabel(false, ctx.lang) + mark(false), option: 'n', style: 'danger'},
      ],
      ...withdrawRow,
    ],
  });
}

/**
 * The same message for every member, good or evil (S4): nothing in it depends on the reader's role. Once the card
 * is in (a prompt without options) it says so — never which card — and counts the cards in until the quest resolves.
 */
function questPrompt(p: Prompt<AvalonAction>, view: AvalonView, ctx: RenderContext): UiMessage {
  const t = pick(ctx.lang);
  const b = new TextBuilder()
    .line(t(`⚔️ 第 ${view.round} 輪任務`, `⚔️ Quest ${view.round}`))
    .line()
    .line(t(`隊員：${names(view.team, ctx)}`, `Team: ${names(view.team, ctx)}`));
  if (view.twoFails === view.round) b.line(twoFailNote(ctx.lang));
  b.line();
  if (p.options.length === 0) {
    const n = `${view.played.length}/${view.team.length}`;
    b.line(
      t(`🃏 你已出牌，等其他隊員…（${n}）`, `🃏 Your card is in; waiting for the others… (${n})`),
    );
    return b.build();
  }
  b.line(
    t(
      '請出牌：正義方只能出成功，邪惡方可以出成功或失敗。',
      'Play your card: good can only play Success; evil may play either.',
    ),
  );
  b.line(
    t(
      '出牌後不能改；只會公布失敗的張數，不會公布誰出的。',
      'A card is final. Only the number of Fails is shown, never who played them.',
    ),
  );
  return b.build({
    buttons: [
      [
        {label: t('✅ 成功', '✅ Success'), option: 's', style: 'success'},
        {label: t('❌ 失敗', '❌ Fail'), option: 'f', style: 'danger'},
      ],
    ],
  });
}

function assassinPrompt(p: Prompt<AvalonAction>, view: AvalonView, ctx: RenderContext): UiMessage {
  const t = pick(ctx.lang);
  const targets = p.options.flatMap((o) => (o.action.type === 'target' ? [o.action.seat] : []));
  const b = new TextBuilder()
    .line(
      t(
        '🗡️ 刺殺梅林：三個任務成功了，這是邪惡方最後的機會！',
        "🗡️ Name Merlin: three quests succeeded, and this is evil's last chance!",
      ),
    )
    .line()
    .line(
      t(
        '和邪惡夥伴討論後，選出你認為是梅林的玩家（也可以輸入座號）。',
        'Talk it over with your partners, then pick who you think is Merlin (or type the seat number).',
      ),
    )
    .line()
    .line(
      view.target !== null
        ? t(`已選：${seatLabel(view.target, ctx)}`, `Picked: ${seatLabel(view.target, ctx)}`)
        : t('已選：還沒有', 'Picked: nobody yet'),
    );
  return b.build({
    buttons: [
      ...seatRows(targets, ctx, (s) => s === view.target),
      ...(view.target !== null
        ? [
            [
              {
                label: t(
                  `🗡️ 確定刺殺 ${seatLabel(view.target, ctx)}`,
                  `🗡️ Name ${seatLabel(view.target, ctx)} as Merlin`,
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

/** The Lady's holder picks someone who never held her, then confirms (like the Assassin). */
function ladyPrompt(p: Prompt<AvalonAction>, view: AvalonView, ctx: RenderContext): UiMessage {
  const t = pick(ctx.lang);
  const targets = p.options.flatMap((o) => (o.action.type === 'ladyPick' ? [o.action.seat] : []));
  const chosen = view.lady?.pick ?? null;
  const b = new TextBuilder()
    .line(
      t(
        `🌊 湖中女神：第 ${view.round} 輪任務後，由你查驗一位玩家`,
        `🌊 The Lady of the Lake: after quest ${view.round}, you examine one player`,
      ),
    )
    .line()
    .line(
      t(
        '你會祕密看到他是正義方還是邪惡方，然後湖中女神交給他。拿過湖中女神的人不能被查驗。（也可以輸入座號）',
        'You alone see whether they are good or evil; then they take the Lady. Nobody who has held her can be examined. (Or type the seat number.)',
      ),
    )
    .line()
    .line(
      chosen !== null
        ? t(`已選：${seatLabel(chosen, ctx)}`, `Picked: ${seatLabel(chosen, ctx)}`)
        : t('已選：還沒有', 'Picked: nobody yet'),
    );
  return b.build({
    buttons: [
      ...seatRows(targets, ctx, (s) => s === chosen),
      ...(chosen !== null
        ? [
            [
              {
                label: t(
                  `🌊 確定查驗 ${seatLabel(chosen, ctx)}`,
                  `🌊 Examine ${seatLabel(chosen, ctx)}`,
                ),
                option: 'ok',
                style: 'primary' as const,
              },
            ],
          ]
        : []),
    ],
  });
}

function prompt(p: Prompt<AvalonAction>, view: AvalonView, ctx: RenderContext): UiMessage {
  switch (p.key) {
    case 'team':
      return teamPrompt(view, ctx);
    case 'vote':
      return votePrompt(p, view, ctx);
    case 'quest':
      return questPrompt(p, view, ctx);
    case 'lady':
      return ladyPrompt(p, view, ctx);
    default:
      return assassinPrompt(p, view, ctx);
  }
}

/**
 * The vote section (05 §8): the last revealed proposal, titled as such — the votes, seat by seat, and what follows,
 * with the quest's outcome once it is over. Drawn from the current view, so "the next leader" is said only while it is
 * true.
 */
function proposalResult(p: Proposal, view: AvalonView, ctx: RenderContext): UiMessage {
  const t = pick(ctx.lang);
  const head = t(
    `第 ${p.round} 輪・第 ${p.attempt} 次提案`,
    `Round ${p.round} · proposal ${p.attempt}`,
  );
  const b = new TextBuilder();
  const yes = (p.votes ?? []).flatMap((v, i) => (v === true ? [i + 1] : []));
  const no = (p.votes ?? []).flatMap((v, i) => (v === false ? [i + 1] : []));
  const none = (p.votes ?? []).flatMap((v, i) => (v === null ? [i + 1] : []));
  // A title, and no 🗳️: this is the last result, not the vote to answer below it (P3's live checks — the two looked
  // alike in the chat).
  if (p.auto) {
    b.line(t('📊 上次提案結果', '📊 The last proposal'));
    b.line(t(`🔨 ${head}：自動通過`, `🔨 ${head}: approved without a vote`));
  } else {
    b.line(t('📊 上次投票結果', '📊 The last vote'));
    b.line(
      p.approved
        ? t(
            `${head}：通過（${yes.length} 贊成／${no.length} 反對）`,
            `${head}: approved (${yes.length}–${no.length})`,
          )
        : t(
            `${head}：否決（${yes.length} 贊成／${no.length} 反對）`,
            `${head}: rejected (${yes.length}–${no.length})`,
          ),
    );
  }
  b.line();
  leaderAndTeam(b, p.leader, p.team, ctx);
  if (!p.auto) {
    const list = (seats: Seat[]) =>
      seats.length > 0 ? seats.map((s) => compact(s, ctx)).join('　') : t('（無）', '(none)');
    b.line()
      .line(`✅ ${list(yes)}`)
      .line(`❌ ${list(no)}`);
    if (none.length > 0) b.line(t(`⏳ 沒投：${list(none)}`, `⏳ No vote: ${list(none)}`));
  }
  const lapses = (['team', 'vote'] as const).flatMap((stage) => {
    const l = lapseOf(view, stage, p.round, p.attempt);
    return l ? [lapseLine(l, view, ctx)] : [];
  });
  if (lapses.length > 0) {
    b.line();
    for (const line of lapses) b.line(line);
  }
  b.line();
  if (p.approved) {
    // Once the quest is over, how it went (edited in place when it resolves).
    const q = view.quests.find((x) => x.round === p.round);
    const outcome = q ? `${questMark(q)} ${questOutcome(q, ctx.lang, view.players)}` : undefined;
    b.line(
      outcome
        ? t(
            `→ ${numbers(p.team, 'zh')}出任務：${outcome}`,
            `→ ${numbers(p.team, 'en')} went on the quest: ${outcome}`,
          )
        : t(`→ ${numbers(p.team, 'zh')}出任務`, `→ ${numbers(p.team, 'en')} go on the quest`),
    );
  } else if (view.stage === 'over') {
    b.line(t('→ 第 5 次否決', '→ The fifth rejection'));
  } else if (view.round === p.round && view.attempt === p.attempt + 1) {
    b.line(
      t(
        `→ 本輪否決 ${p.attempt}/5；下一任隊長：${seatLabel(view.leader, ctx)}`,
        `→ Rejected ${p.attempt}/5 this round; the next leader is ${seatLabel(view.leader, ctx)}`,
      ),
    );
  } else {
    b.line(t(`→ 本輪否決 ${p.attempt}/5`, `→ Rejected ${p.attempt}/5 this round`));
  }
  return b.build({silent: true});
}

/** "1 Fail", "2 Fails" (English only: the Chinese counts with 張). */
const failsEn = (n: number): string => `${n} Fail${n === 1 ? '' : 's'}`;

/** "成功（0 張失敗）": how a quest went — its count of Fails only (D10) — after its mark (✅/❌). */
function questOutcome(q: QuestResult, lang: Lang, players: number): string {
  const t = pick(lang);
  const two = players >= 7 && q.round === 4;
  if (q.success) {
    return two && q.fails === 1
      ? t('成功（1 張失敗；這一輪要 2 張失敗才算失敗）', 'success (1 Fail; this quest needed two)')
      : t(`成功（${q.fails} 張失敗）`, `success (${failsEn(q.fails)})`);
  }
  return t(`失敗（${q.fails} 張失敗）`, `failed (${failsEn(q.fails)})`);
}

const questMark = (q: QuestResult): string => (q.success ? '✅' : '❌');

/** "❌ 第 1 輪任務：失敗（1 張失敗）": the first line of a quest's block, its result mark first like the track. */
function questLine(q: QuestResult, lang: Lang, players: number): string {
  const t = pick(lang);
  return `${questMark(q)} ${t(`第 ${q.round} 輪任務：`, `Quest ${q.round}: `)}${questOutcome(q, lang, players)}`;
}

/** The quest log's detail lines sit under their quest's result. */
const INDENT = '　';

/**
 * The quest log on the board (the owner's ask after P3's live checks, in place of a last-quest section): every quest
 * so far, its result, who led it and who went — and under it a card the deadline played as Success and the Lady's
 * use after it. Public facts only, the same for every role (S4): never who played which card.
 */
function questLog(view: AvalonView, ctx: RenderContext): string[] {
  const t = pick(ctx.lang);
  const lines: string[] = [];
  for (const q of view.quests) {
    lines.push(questLine(q, ctx.lang, view.players));
    const leader = view.proposals.find((p) => p.round === q.round && p.approved)?.leader;
    if (leader !== undefined) {
      lines.push(
        INDENT + t(`👑 隊長：${seatLabel(leader, ctx)}`, `👑 Leader: ${seatLabel(leader, ctx)}`),
      );
    }
    lines.push(INDENT + t(`⚔️ 隊員：${names(q.team, ctx)}`, `⚔️ Team: ${names(q.team, ctx)}`));
    const missed = lapseOf(view, 'quest', q.round);
    if (missed) lines.push(INDENT + lapseLine(missed, view, ctx));
    const ladyLapse = lapseOf(view, 'lady', q.round);
    if (ladyLapse) lines.push(INDENT + lapseLine(ladyLapse, view, ctx));
    const use = view.lady?.uses.find((u) => u.round === q.round);
    if (use && use.target !== null) {
      lines.push(INDENT + ladyUseLine({holder: use.holder, target: use.target}, ctx));
    }
  }
  return lines;
}

/**
 * The status section under the board: the last revealed proposal; the board's quest log has every quest. Public facts
 * only, the same for every role (S4).
 */
function sections(view: AvalonView, ctx: RenderContext): Section[] {
  const vote = view.proposals.filter((p) => p.approved !== null).at(-1);
  return [{key: 'vote', message: vote ? proposalResult(vote, view, ctx) : null}];
}

/**
 * Three successes: the evil team shows itself to its own (Oberon included, 05 §8) and the Assassin chooses. The
 * visible text is the same for everyone; what differs by role is under the spoiler.
 */
function assassinationCall(after: AvalonView, ctx: RenderContext): UiMessage {
  const t = pick(ctx.lang);
  // The same text for everyone; the evil team (Oberon included, 05 §8) is in each evil player's 👁 popup.
  const lines = [
    t(
      '🗡️ 三個任務都成功了！最後一步：刺客要找出梅林。',
      '🗡️ Three quests succeeded! One last step: the Assassin tries to find Merlin.',
    ),
    t(
      '邪惡方：按「👁 看身分」看全隊名單，和刺客討論；正義方：等刺客決定。',
      'Evil: press "👁 Show my role" for the whole evil team and help the Assassin; good: wait for the decision.',
    ),
  ];
  // Online, what an evil player types now reaches the evil team only (04 §8) — a rule, not a secret.
  if (ctx.mode === 'online') {
    lines.push(
      t(
        '（線上：這段時間邪惡方打的字，只有邪惡方看得到。）',
        '(Online: until then, what evil players type reaches the evil team only.)',
      ),
    );
  }
  return {text: lines.join('\n'), onCard: true};
}

function announce(before: AvalonView, after: AvalonView, ctx: RenderContext): UiMessage[] {
  const t = pick(ctx.lang);
  const out: UiMessage[] = [];
  if (before.round === 0 && after.round >= 1) {
    // No opening line: the board names the first leader (👑, "隊長 … 正在選") and the Lady's holder (🌊), and the
    // vote prompt the leader again — one message less while the role card is still being read (2026-10-03).
    const host = ctx.seats.find((s) => s.host)?.seat;
    if (after.knowledge === 'script' && host !== undefined && host === ctx.me) {
      out.push({text: scriptText(after.inPlay, ctx.lang), silent: true});
    }
  }
  // What the Lady showed: to the holder alone, and only in the 👁 popup, like the role (S5) — the message names whom
  // they examined, which everyone learns from the board's quest log anyway.
  const seen = after.lady?.findings ?? [];
  if (after.stage !== 'over' && seen.length > (before.lady?.findings.length ?? 0)) {
    const target = seatLabel(seen.at(-1)!.target, ctx);
    out.push({
      text: t(
        `🌊 你用湖中女神查驗了 ${target}：結果按「👁 看身分」看（只會跳出小視窗）。\n要不要說、怎麼說都由你。`,
        `🌊 You examined ${target} with the Lady: press "👁 Show my role" for what she showed (a popup only).\nTell it or not, as you like.`,
      ),
      protect: true,
      silent: true,
      onCard: true,
    });
  }
  // Votes and quests are not announced: the card says their results, and an AI seat's board and section.
  if (before.stage !== 'assassin' && after.stage === 'assassin') {
    out.push(assassinationCall(after, ctx));
  }
  if (before.stage !== 'over' && after.stage === 'over') {
    const a = after.assassination;
    const lines: string[] = [];
    const late = lapseOf(after, 'assassin', after.round);
    if (late) lines.push(lapseLine(late, after, ctx));
    if (a) {
      lines.push(
        a.hit
          ? t(
              `🗡️ 刺客 ${seatLabel(a.assassin, ctx)} 刺殺了 ${seatLabel(a.target, ctx)}：是梅林！`,
              `🗡️ The Assassin, ${seatLabel(a.assassin, ctx)}, named ${seatLabel(a.target, ctx)}: Merlin!`,
            )
          : t(
              `🗡️ 刺客 ${seatLabel(a.assassin, ctx)} 刺殺了 ${seatLabel(a.target, ctx)}：不是梅林。`,
              `🗡️ The Assassin, ${seatLabel(a.assassin, ctx)}, named ${seatLabel(a.target, ctx)}: not Merlin.`,
            ),
      );
    }
    lines.push(endText(after.reason, ctx.lang));
    out.push({text: lines.join('\n'), onCard: true});
  }
  return out;
}

/**
 * The role card: the same text for every role (S4), and no secret in it — the role and what it knows are in the 👁
 * popup (`peek`), which closes again. A spoiler once tapped stays open on a phone, and a friend who borrowed one read
 * a role that way (the friends' game, 2026-10-04).
 */
function roleCard(view: AvalonView, ctx: RenderContext): UiMessage {
  const t = pick(ctx.lang);
  const b = new TextBuilder()
    .line(t('🎭 你的身分：按下面的「👁 看身分」', '🎭 Your role: press "👁 Show my role" below'))
    .line(
      t(
        '（會跳出一個小視窗，按確定就關掉，畫面上不會留下）',
        '(A small window pops up and closes on OK: nothing stays on the screen.)',
      ),
    )
    .line();
  // Every role in this game (public: the setup, not who has what) — whether Mordred or Oberon is about.
  b.line(t('本局角色：', 'Roles in this game: ') + rolesLine(view.inPlay, ctx.lang));
  if (view.knowledge === 'script') {
    b.line(t('閉眼確認身分由房主唸稿帶領。', 'The host reads the eyes-closed script.'));
  }
  b.line(
    t(
      '只有你能看；/role 可以再傳一次這張卡。',
      'Only you can see it; /role sends this card again.',
    ),
  );
  return b.build({protect: true, silent: true});
}

/** The 👁 popup (≤ 200 characters): seat numbers only, no names, so it always fits. */
function peek(view: AvalonView, ctx: RenderContext): string {
  const t = pick(ctx.lang);
  if (view.myRole === null || view.myTeam === null)
    return t('你不在這局遊戲裡', "You're not in this game");
  const parts = [
    t(
      `你是${roleName(view.myRole, 'zh')}（${teamName(view.myTeam, 'zh')}）`,
      `You are ${roleName(view.myRole, 'en')} (${teamName(view.myTeam, 'en')})`,
    ),
  ];
  if (view.evilTeam) {
    parts.push(
      t(
        `邪惡方全員：${numbers(view.evilTeam, 'zh')}`,
        `the evil team: ${numbers(view.evilTeam, 'en')}`,
      ),
    );
  } else if (view.knowledge === 'bot') {
    // What the role knows, then what it should keep in mind (05 §7) — the role card's lines until the friends'
    // game moved every secret into this popup; seat numbers only, so it fits 200 characters at ten seats.
    const has = (r: RoleId) => view.inPlay.includes(r);
    if (view.myRole === 'merlin' && view.seenEvil) {
      parts.push(
        t(`邪惡方：${numbers(view.seenEvil, 'zh')}`, `evil: ${numbers(view.seenEvil, 'en')}`) +
          (has('mordred') ? t('（莫德雷德不在名單上）', ' (Mordred is not on the list)') : ''),
      );
    } else if (view.myRole === 'percival' && view.merlinCandidates?.length) {
      const c = view.merlinCandidates;
      parts.push(t(`梅林：${c.join(' 或 ')} 號`, `Merlin: ${c.map((s) => `#${s}`).join(' or ')}`));
    } else if (view.myRole === 'oberon') {
      parts.push(
        t('你不認識其他邪惡方', 'you know no other evil player') +
          (has('merlin') ? t('；梅林看得到你', '; Merlin sees you') : ''),
      );
    } else if (view.myTeam === 'evil' && view.seenEvil?.length) {
      parts.push(
        t(`夥伴：${numbers(view.seenEvil, 'zh')}`, `partners: ${numbers(view.seenEvil, 'en')}`) +
          (has('oberon') ? t('（奧伯倫不在名單上）', ' (Oberon is not on the list)') : ''),
      );
    } else if (view.myRole === 'servant') {
      parts.push(t('沒有額外資訊', 'no extra knowledge'));
    }
    if (view.myRole === 'assassin') {
      parts.push(t('三個任務成功後由你刺殺梅林', 'after three successes you name Merlin'));
    } else if (view.stage === 'assassin' && view.assassin === view.me) {
      // The Assassin left the table (Q22): the evil team's lowest seat still at it names Merlin.
      parts.push(t('刺客離開了：由你代替刺殺梅林', 'the Assassin left: you name Merlin'));
    }
    if (view.myRole === 'morgana' && has('percival')) {
      parts.push(t('派西維爾把你當成梅林候選', 'Percival sees you as a Merlin candidate'));
    }
    if (view.myRole === 'mordred' && has('merlin')) {
      parts.push(t('梅林看不到你', "Merlin can't see you"));
    }
  }
  // What the Lady showed this seat (at most three uses: it still fits 200 characters).
  for (const f of view.lady?.findings ?? []) {
    parts.push(
      t(
        `湖中女神：${f.target} 號${f.team === 'evil' ? '邪惡' : '正義'}`,
        `Lady: #${f.target} ${f.team}`,
      ),
    );
  }
  return parts.join(ctx.lang === 'en' ? ' | ' : '｜');
}

/**
 * One proposal on the vote track (05 §9): ` 1-1 👑4 → 1,4　通過`, then its votes on a line of their own, indented
 * (`    ✅ 1 3 4　❌ 2 5`) — one line each was too long for a phone.
 */
function trackLines(p: Proposal, mark: (s: Seat) => string, lang: Lang): string[] {
  const t = pick(lang);
  // A wide space between the parts in Chinese, two plain ones in English.
  const gap = t('　', '  ');
  const seats = (list: readonly Seat[]) => list.map((s) => `${s}${mark(s)}`);
  const head = ` ${p.round}-${p.attempt} 👑${p.leader}${mark(p.leader)} → ${seats(p.team).join(',')}`;
  if (p.auto) return [head + gap + t('🔨 自動通過', '🔨 auto-approved')];
  if (!p.votes) return [head + gap + t('🗳️ 投票中', '🗳️ voting')];
  const yes = p.votes.flatMap((v, i) => (v === true ? [i + 1] : []));
  const no = p.votes.flatMap((v, i) => (v === false ? [i + 1] : []));
  const none = p.votes.flatMap((v, i) => (v === null ? [i + 1] : []));
  let votes = `    ✅ ${seats(yes).join(' ') || '-'}${gap}❌ ${seats(no).join(' ') || '-'}`;
  if (none.length) votes += `${gap}⏳ ${seats(none).join(' ')}`;
  return [head + gap + (p.approved ? t('通過', 'approved') : t('否決', 'rejected')), votes];
}

/** A round's heading on the vote track: its team size, then how its quest went (or that it is being played). */
function roundHeading(round: number, view: AvalonView, lang: Lang): string {
  const t = pick(lang);
  const gap = t('　', '  ');
  const head = t(
    `第 ${round} 輪（${sizeOf(view, round)} 人）`,
    `Round ${round} (${sizeOf(view, round)} players)`,
  );
  const q = view.quests.find((x) => x.round === round);
  if (q) {
    // ⏰: some cards were counted as Success when time ran out.
    const late = lapseOf(view, 'quest', round) ? ' ⏰' : '';
    return (
      head +
      gap +
      (q.success
        ? t(`⚔️ 成功（${q.fails} 失敗）`, `⚔️ success (${failsEn(q.fails)})`)
        : t(`⚔️ 失敗（${q.fails} 失敗）`, `⚔️ failed (${failsEn(q.fails)})`)) +
      late
    );
  }
  const sent = view.proposals.some((p) => p.round === round && p.approved);
  return sent ? head + gap + t('⚔️ 任務中', '⚔️ on the quest') : head;
}

/**
 * The vote track (05 §9): every proposal, grouped by round under the round's quest result, with its leader, team
 * and votes — public facts only while the game runs; a blank line between the rounds. Once it is over (the
 * omniscient view) evil seats carry 😈, which is where the patterns jump out. Never who played a Fail (D10).
 */
function history(view: AvalonView, ctx: RenderContext): UiMessage[] {
  const t = pick(ctx.lang);
  const evil = (s: Seat) => (view.roles && TEAM_OF[view.roles[s - 1]!] === 'evil' ? '😈' : '');
  const lines = [t(`📜 投票紀錄｜阿瓦隆 ${ctx.code}`, `📜 Vote track | Avalon ${ctx.code}`), ''];
  if (view.roles) {
    const side = (team: Team) =>
      view
        .roles!.flatMap((r, i) =>
          TEAM_OF[r] === team ? [`${i + 1} ${shortRoleName(r, ctx.lang)}`] : [],
        )
        .join(sep(ctx.lang));
    lines.push(
      `${teamName('good', ctx.lang)}${t('：', ': ')}${side('good')}`,
      `😈 ${teamName('evil', ctx.lang)}${t('：', ': ')}${side('evil')}`,
      '',
    );
  }
  if (view.proposals.length === 0) {
    lines.push(t('（還沒有任何提案）', '(No proposals yet.)'));
    return [{text: lines.join('\n'), silent: true}];
  }
  const gap = t('　', '  ');
  /** A team its leader took back (↩️): its number and team, never its votes. */
  const withdrawalLine = (w: AvalonView['withdrawals'][number]) =>
    ` ${w.round}-${w.attempt} 👑${w.leader}${evil(w.leader)} → ${w.team.map((s) => `${s}${evil(s)}`).join(',')}` +
    `${gap}${t('↩️ 撤回', '↩️ taken back')}`;
  for (let round = 1; round <= 5; round++) {
    const ps = view.proposals.filter((p) => p.round === round);
    const ws = view.withdrawals.filter((w) => w.round === round);
    if (ps.length === 0 && ws.length === 0) continue;
    lines.push(roundHeading(round, view, ctx.lang));
    // In the order they happened: by attempt, a team taken back (↩️) before the proposal that took its number — the
    // two-account live check (15 L3) saw every ↩️ of a round listed first, with two leaders taking back.
    const entries = [
      ...ws.map((w) => ({attempt: w.attempt, back: 0, lines: [withdrawalLine(w)]})),
      ...ps.map((p) => {
        // ⏰: a team the system filled in when the leader's time ran out (or the host skipped).
        const [head, ...rest] = trackLines(p, evil, ctx.lang);
        const filled = lapseOf(view, 'team', p.round, p.attempt) !== undefined;
        return {attempt: p.attempt, back: 1, lines: [filled ? `${head} ⏰` : head!, ...rest]};
      }),
    ].sort((a, b) => a.attempt - b.attempt || a.back - b.back);
    for (const entry of entries) lines.push(...entry.lines);
    // The Lady after this round's quest: who examined whom (public; 😈 marks evil once the game is over).
    const use = view.lady?.uses.find((u) => u.round === round);
    if (use) {
      lines.push(
        ` 🌊 ${use.holder}${evil(use.holder)} ` +
          (use.target === null ? t('沒有查驗', 'not used') : `→ ${use.target}${evil(use.target)}`),
      );
    }
    lines.push('');
  }
  const rejected = [1, 2, 3, 4, 5]
    .map((round) => ({
      round,
      n: view.proposals.filter((p) => p.round === round && p.approved === false).length,
    }))
    .filter((x) => x.n > 0);
  if (rejected.length > 0) {
    lines.push(
      t('否決：', 'Rejections: ') +
        rejected
          .map((x) => t(`第 ${x.round} 輪 ${x.n} 次`, `round ${x.round} ×${x.n}`))
          .join(sep(ctx.lang)),
    );
  }
  return [{text: lines.join('\n').trimEnd(), silent: true}];
}

/**
 * Two or three highlights of the game for the review (08 §5): the leader whose teams went through, the good player
 * who read the table best, the leader rejected most — from the public record and the roles revealed at the end.
 * Never a quest card (D10).
 */
function highlights(view: AvalonView, ctx: RenderContext): string[] {
  const t = pick(ctx.lang);
  const roles = view.roles ?? [];
  const evil = (s: Seat) => roles[s - 1] !== undefined && TEAM_OF[roles[s - 1]!] === 'evil';
  const seats = Array.from({length: view.players}, (_, i) => i + 1);
  /** The seat with the most of `score` (at least `min`); the lowest seat wins a tie. */
  const best = (score: (s: Seat) => number, min: number) => {
    let top: Seat | undefined;
    for (const s of seats)
      if (score(s) >= min && (top === undefined || score(s) > score(top))) top = s;
    return top;
  };
  const led = (s: Seat) => view.proposals.filter((p) => p.leader === s && !p.auto);
  const lines: string[] = [];
  const builder = best((s) => led(s).filter((p) => p.approved).length, 2);
  if (builder !== undefined) {
    const mine = led(builder);
    const passed = mine.filter((p) => p.approved).length;
    lines.push(
      t(
        `👑 最會組隊：${seatLabel(builder, ctx)}（提案 ${mine.length} 次，通過 ${passed} 次）`,
        `👑 Best at building a team: ${seatLabel(builder, ctx)} (${passed} of ${mine.length} teams approved)`,
      ),
    );
  }
  // A good player's vote read right: approving a team without evil, rejecting one with evil.
  const reads = (s: Seat) =>
    view.proposals.flatMap((p) =>
      p.votes && p.votes[s - 1] != null ? [p.votes[s - 1] === !p.team.some(evil)] : [],
    );
  const reader = best((s) => (evil(s) ? -1 : reads(s).filter(Boolean).length), 3);
  if (reader !== undefined) {
    const mine = reads(reader);
    lines.push(
      t(
        `🎯 最會看人：${seatLabel(reader, ctx)}（${mine.length} 票裡 ${mine.filter(Boolean).length} 票看對）`,
        `🎯 Sharpest eye: ${seatLabel(reader, ctx)} (${mine.filter(Boolean).length} of ${mine.length} votes right)`,
      ),
    );
  }
  const rejected = best((s) => led(s).filter((p) => p.approved === false).length, 2);
  if (rejected !== undefined) {
    const n = led(rejected).filter((p) => p.approved === false).length;
    lines.push(
      t(
        `🙅 最常被否決：${seatLabel(rejected, ctx)}（${n} 次）`,
        `🙅 Rejected most: ${seatLabel(rejected, ctx)} (${n} times)`,
      ),
    );
  }
  return lines;
}

/** "57%": a rate; nothing to divide by gives no line at all (see `record`). */
const rate = (part: number, whole: number): string => `${Math.round((part / whole) * 100)}%`;

/**
 * A player's Avalon record in words (/stats, 08 §4.2, §5): the two teams; then (in detail) each role — Merlin's
 * survivals, the Assassin's hits — and how they lead, vote and fare on quests, and the Lady. Numbers only from
 * public facts and the roles revealed at the end: never a quest card (D10).
 */
function record(r: PlayerRecord, lang: Lang, detail: boolean): string[] {
  const t = pick(lang);
  const n = (k: string, from: Record<string, number> = r.totals) => from[k] ?? 0;
  const teamLine = (['good', 'evil'] as const)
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
  const merlin = r.byRole.merlin ?? {};
  const assassin = r.byRole.assassin ?? {};
  const survival =
    n('merlinHunted', merlin) > 0
      ? t(
          `存活 ${n('merlinSurvived', merlin)}/${n('merlinHunted', merlin)}`,
          `survived ${n('merlinSurvived', merlin)}/${n('merlinHunted', merlin)}`,
        )
      : '';
  const hits =
    n('assassinations', assassin) > 0
      ? t(
          `命中 ${n('assassinHits', assassin)}/${n('assassinations', assassin)}`,
          `hit ${n('assassinHits', assassin)}/${n('assassinations', assassin)}`,
        )
      : '';
  const lines = teamLine ? [teamLine] : [];
  if (!detail) {
    const special = [
      ...(survival ? [`${roleName('merlin', lang)} ${survival}`] : []),
      ...(hits ? [`${roleName('assassin', lang)} ${hits}`] : []),
    ];
    if (special.length > 0) lines.push(special.join(t('｜', ' | ')));
    return lines;
  }
  // Each role played, in the game's order (good first).
  const roles = [...r.roles].sort(
    (a, b) => ROLES.indexOf(a.role as RoleId) - ROLES.indexOf(b.role as RoleId),
  );
  if (roles.length > 0) {
    lines.push('', t('角色：', 'Roles:'));
    for (const x of roles) {
      const role = x.role as RoleId;
      const extra = role === 'merlin' ? survival : role === 'assassin' ? hits : '';
      lines.push(
        `  ${ROLES.includes(role) ? shortRoleName(role, lang) : x.role} ` +
          t(
            `${x.games} 局　勝 ${x.wins}（${rate(x.wins, x.games)}）`,
            `${x.games} · won ${x.wins} (${rate(x.wins, x.games)})`,
          ) +
          (extra ? t(`　${extra}`, ` · ${extra}`) : ''),
      );
    }
  }
  const play: string[] = [];
  if (n('proposals') > 0) {
    play.push(
      t(
        `👑 當隊長 ${n('proposals')} 次：通過 ${rate(n('proposalsApproved'), n('proposals'))}，帶自己 ${rate(n('proposalsWithSelf'), n('proposals'))}`,
        `👑 Led ${n('proposals')} teams: ${rate(n('proposalsApproved'), n('proposals'))} approved, ${rate(n('proposalsWithSelf'), n('proposals'))} with yourself`,
      ),
    );
  }
  if (n('votes') > 0) {
    const good = r.byTeam.good ?? {};
    // Trust accuracy counts for good players only (08 §4.2): evil knows who is evil.
    const accurate =
      n('votes', good) > 0
        ? t(
            `；當正義方時看對 ${rate(n('accurateVotes', good), n('votes', good))}`,
            `; read right as good ${rate(n('accurateVotes', good), n('votes', good))}`,
          )
        : '';
    play.push(
      t(
        `🗳️ 投票 ${n('votes')} 次：贊成 ${rate(n('approvals'), n('votes'))}${accurate}`,
        `🗳️ Voted ${n('votes')} times: ${rate(n('approvals'), n('votes'))} approvals${accurate}`,
      ),
    );
  }
  if (n('quests') > 0) {
    play.push(
      t(
        `⚔️ 出任務 ${n('quests')} 次：失敗 ${n('questsFailed')} 次`,
        `⚔️ On ${n('quests')} quests: ${n('questsFailed')} failed`,
      ),
    );
  }
  if (n('ladyChecks') > 0) {
    play.push(
      t(
        `🌊 湖中女神：查驗 ${n('ladyChecks')} 次，查到邪惡方 ${n('ladyFoundEvil')} 次`,
        `🌊 Lady of the Lake: ${n('ladyChecks')} examined, ${n('ladyFoundEvil')} evil found`,
      ),
    );
  }
  if (play.length > 0) lines.push('', ...play);
  return lines;
}

/** The end: the quests beside who won, then both sides, with the Assassin's shot (or what else decided it) between them. */
function result(view: AvalonView, ctx: RenderContext): GameResult {
  const t = pick(ctx.lang);
  const roles = view.roles ?? [];
  const side = (team: Team): string =>
    ROLES.filter((role) => TEAM_OF[role] === team && roles.includes(role))
      .map((role) => {
        const seats = roles.flatMap((r, i) => (r === role ? [cardSeat(i + 1, ctx)] : []));
        return `${shortRoleName(role, ctx.lang)} ${seats.join(sep(ctx.lang))}`;
      })
      .join(t('・', ' · '));
  const a = view.assassination;
  const how = a
    ? a.hit
      ? t(
          `🗡️ 刺殺 ${cardSeat(a.target, ctx)}，就是梅林`,
          `🗡️ Named ${cardSeat(a.target, ctx)}: Merlin`,
        )
      : t(`🗡️ 刺殺 ${cardSeat(a.target, ctx)}，沒中`, `🗡️ Named ${cardSeat(a.target, ctx)}: a miss`)
    : view.reason === 'assassin_timeout'
      ? t('🗡️ 刺客沒有出手', '🗡️ The Assassin named nobody')
      : view.reason === 'five_rejections'
        ? t('同一輪 5 次提案都被否決', 'Five teams rejected in one round')
        : undefined;
  const quests = view.quests.map((q) => (q.success ? '✅' : '❌')).join(' ');
  const played = quests === '' ? '' : t(`｜任務 ${quests}`, ` | Quests ${quests}`);
  return {
    title:
      (view.winner === 'good'
        ? t('🏆 正義贏了！', '🏆 Good wins!')
        : t('😈 邪惡贏了！', '😈 Evil wins!')) + played,
    table: [`😈 ${side('evil')}`, ...(how === undefined ? [] : [how]), side('good')],
  };
}

/** The post-game review (復盤), from the omniscient view: the roles, the quests, the Assassin — then the vote track. */
function summary(view: AvalonView, ctx: RenderContext): UiMessage[] {
  const t = pick(ctx.lang);
  const roles = view.roles ?? [];
  const side = (team: Team) =>
    roles
      .flatMap((r, i) =>
        TEAM_OF[r] === team
          ? [
              `${seatLabel(i + 1, ctx)}${t(`（${shortRoleName(r, 'zh')}）`, ` (${shortRoleName(r, 'en')})`)}`,
            ]
          : [],
      )
      .join(sep(ctx.lang));
  const lines = [
    t(`📜 復盤｜阿瓦隆 ${ctx.code}`, `📜 Review | Avalon ${ctx.code}`),
    endText(view.reason, ctx.lang),
    '',
    `${teamName('good', ctx.lang)}${t('：', ': ')}${side('good')}`,
    `${teamName('evil', ctx.lang)}${t('：', ': ')}${side('evil')}`,
    '',
    t('任務：', 'Quests: ') + track(view),
  ];
  const found = view.lady?.findings ?? [];
  if (found.length > 0) {
    lines.push(
      t('🌊 湖中女神：', '🌊 Lady of the Lake: ') +
        found
          .map((f) =>
            t(
              `${f.holder} 號 → ${f.target} 號（${teamName(f.team, 'zh')}）`,
              `#${f.holder} → #${f.target} (${teamName(f.team, 'en')})`,
            ),
          )
          .join(sep(ctx.lang)),
    );
  }
  const a = view.assassination;
  if (view.reason === 'assassin_timeout') {
    // Whoever was to name Merlin: the Assassin, or the stand-in for one who left (Q22).
    const assassin = view.assassin ?? roles.indexOf('assassin') + 1;
    lines.push(
      t(
        `🗡️ 刺客 ${seatLabel(assassin, ctx)} 沒有出手`,
        `🗡️ The Assassin, ${seatLabel(assassin, ctx)}, named nobody`,
      ),
    );
  }
  if (a) {
    const role = roles[a.target - 1];
    lines.push(
      t(
        `🗡️ 刺客 ${seatLabel(a.assassin, ctx)} 刺殺了 ${seatLabel(a.target, ctx)}（${role ? shortRoleName(role, 'zh') : '?'}）`,
        `🗡️ The Assassin, ${seatLabel(a.assassin, ctx)}, named ${seatLabel(a.target, ctx)} (${role ? shortRoleName(role, 'en') : '?'})`,
      ),
    );
  }
  const best = highlights(view, ctx);
  if (best.length > 0) lines.push('', t('✨ 本局亮點', '✨ Highlights'), ...best);
  lines.push('', t('誰出了失敗，永遠不會公開。', 'Who played the Fail cards is never revealed.'));
  return [{text: lines.join('\n'), silent: true}];
}

/**
 * What the host's ⏭️ would do now (05 §4's defaults), from the host's own view: who it waits for is public, but
 * never whether the Lady's holder or the Assassin has picked, nor who the Assassin is.
 */
function skipText(view: AvalonView, ctx: RenderContext): string {
  const t = pick(ctx.lang);
  const seats = Array.from({length: view.players}, (_, i) => i + 1);
  switch (view.stage) {
    case 'team':
      return t(
        `⏭️ 略過：隊長 ${seatLabel(view.leader, ctx)} 還沒送出隊伍。系統會用他選的人，再從隊長起順時針補齊，然後大家投票。`,
        `⏭️ Skip: the leader, ${seatLabel(view.leader, ctx)}, hasn't sent a team. The system fills it — their picks, then the seats from the leader on clockwise — and the vote begins.`,
      );
    case 'vote': {
      const missing = seats.filter((s) => !view.voted.includes(s));
      return t(
        `⏭️ 略過：還沒投票的 ${numbers(missing, 'zh')}會算作不贊成，然後公布結果。`,
        `⏭️ Skip: ${numbers(missing, 'en')}, who haven't voted, count as not approving; then the votes are revealed.`,
      );
    }
    case 'quest': {
      const missing = view.team.filter((s) => !view.played.includes(s));
      return t(
        `⏭️ 略過：還沒出牌的 ${numbers(missing, 'zh')}會以成功計，然後公布任務結果。`,
        `⏭️ Skip: ${numbers(missing, 'en')}, who haven't played, count as Success; then the quest resolves.`,
      );
    }
    case 'lady':
      return t(
        `⏭️ 略過：湖中女神${view.lady ? ` ${seatLabel(view.lady.holder, ctx)}` : ''} 還沒查驗。選好了人就以那位為準；還沒選，這一輪就不查驗。`,
        `⏭️ Skip: the Lady${view.lady ? `'s holder, ${seatLabel(view.lady.holder, ctx)},` : ''} hasn't examined anyone. A pick stands; with none, she isn't used this round.`,
      );
    case 'assassin':
      return t(
        '⏭️ 略過：刺客還沒出手。選好了人就以那位為準；還沒選，就算刺殺失敗，正義方獲勝。',
        "⏭️ Skip: the Assassin hasn't named anyone. A pick stands; with none, the assassination misses and good wins.",
      );
    default:
      return t('⏭️ 現在沒有要等的人。', '⏭️ Nobody is being waited for.');
  }
}

export const avalonUi: GameUi<AvalonView, AvalonAction, AvalonSettings> = {
  // The 🖼 role picture: one per role, in assets/roles (placeholders until real art replaces them).
  roleImage: (view) => (view.myRole ? `roles/${view.myRole}` : undefined),
  name: (lang) => pick(lang)('阿瓦隆', 'Avalon'),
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
  channel: (channel, lang) => (channel === 'evil' ? pick(lang)('😈 邪惡方', '😈 Evil') : '💬'),
  record,
  ack: (action, lang) => {
    const t = pick(lang);
    switch (action.type) {
      case 'draft':
        return t(
          `✅ 已選 ${numbers(action.team, 'zh')}：按「✅ 確認隊伍」送出`,
          `✅ Picked ${numbers(action.team, 'en')}: tap ✅ Confirm to send the team`,
        );
      case 'propose':
        return t('✅ 隊伍已送出', '✅ Team sent');
      case 'vote':
        // The same for both votes: a toast can be glimpsed.
        return t('✅ 已投票', '✅ Voted');
      case 'withdraw':
        return t('↩️ 已撤回：重新選人', '↩️ Taken back: pick again');
      case 'card':
        // The same for both cards (D10, S4).
        return t('🃏 已出牌', '🃏 Card played');
      case 'ladyExamine':
        return t('🌊 已查驗', '🌊 Examined');
      case 'assassinate':
        return t('🗡️ 已出手', '🗡️ Done');
      default:
        // Picking seats and a target: the prompt itself shows the change.
        return '';
    }
  },
};
