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
  categoryName,
  compositionLine,
  difficultyName,
  issueText,
  lobbyLines,
  rejectionText,
  roleMark,
  roleName,
  rulesText,
  settingHint,
  settingLabel,
  settingValue,
  teamName,
} from './copy.js';
import {ROLES, TEAM_OF, type EndReason, type RoleId} from './roles.js';
import {DESCRIBE_MAX, type Choice, type Kind, type Reveal, type SpyAction} from './rules.js';
import type {SpySettings} from './settings.js';
import type {SpyView} from './view.js';

/**
 * 誰是臥底's screens, 繁體中文 and English, drawn from views only (S1, S3). **No secret in a message's text** (the
 * friends' rule, 2026-10-05): a seat's word is in the 👁 popup only, and the role card reads the same for everyone — the
 * 白板's too. People play on **one card** (20261225's 03). The board, the round's section and the prompts say the same
 * in more words, for the AI seats' requests: who speaks, who has voted, who is out — and their side once told.
 */

const ICON = '🕵️';

const sep = (lang: Lang): string => (lang === 'en' ? ', ' : '、');

/** "1 號 小明、4 號 Amy". */
function names(seats: readonly Seat[], ctx: RenderContext): string {
  return seats.map((s) => seatLabel(s, ctx)).join(sep(ctx.lang));
}

/** "1、4 號" / "#1, #4": numbers only, for short lines. */
function numbers(seats: readonly Seat[], lang: Lang): string {
  return lang === 'en' ? seats.map((s) => `#${s}`).join(', ') : `${seats.join('、')} 號`;
}

/** "1 小明": the compact form of buttons. */
function compact(seat: Seat, ctx: RenderContext): string {
  const name = ctx.seats.find((s) => s.seat === seat)?.name;
  return name ? `${seat} ${name}` : String(seat);
}

const roundName = (n: number, lang: Lang): string => pick(lang)(`第 ${n} 輪`, `Round ${n}`);

/** "🕵️ 臥底": a role with its mark. */
const shownRole = (role: RoleId, lang: Lang): string => `${roleMark(role)} ${roleName(role, lang)}`;

function endText(reason: EndReason | null, view: SpyView, lang: Lang): string {
  const t = pick(lang);
  switch (reason) {
    case 'spies_out':
      return view.blank
        ? t(
            '🏆 平民獲勝！臥底和白板全數出局。',
            '🏆 The civilians win! Every spy and the blank are out.',
          )
        : t('🏆 平民獲勝！臥底全數出局。', '🏆 The civilians win! Every spy is out.');
    case 'three_left':
      return t(
        '🕵️ 臥底方獲勝！只剩 3 人，臥底方還有人在。',
        '🕵️ The spies win! Three are left, and one of them is still in.',
      );
    case 'parity':
      return t(
        '🕵️ 臥底方獲勝！臥底方和平民一樣多了。',
        '🕵️ The spies win! They are as many as the civilians now.',
      );
    case 'blank_guessed':
      return t(
        '⬜ 白板猜中了平民的詞：臥底方獲勝！',
        '⬜ The blank guessed the civilians’ word: the spies win!',
      );
    default:
      return t('🏁 遊戲結束', '🏁 Game over');
  }
}

/** "🔤 平民的詞：牛奶｜臥底的詞：豆漿". */
function wordsLine(view: SpyView, lang: Lang): string {
  const w = view.words;
  if (!w) return '';
  return pick(lang)(
    `🔤 平民的詞：${w.civilian}｜臥底的詞：${w.spy}`,
    `🔤 The civilians’ word: ${w.civilian} | the spies’: ${w.spy}`,
  );
}

/** A seat out, in a few words: "6 號 小美 出局（🕵️ 臥底）" — its side when told. */
function outLine(view: SpyView, seat: Seat, ctx: RenderContext): string {
  const t = pick(ctx.lang);
  const role = view.outs.find((o) => o.seat === seat)?.role ?? null;
  const side = role ? t(`（${shownRole(role, 'zh')}）`, ` (${shownRole(role, 'en')})`) : '';
  return t(`${seatLabel(seat, ctx)} 出局${side}`, `${seatLabel(seat, ctx)} is out${side}`);
}

/** What a revealed vote came to: who is out, a tie (and its PK), or nobody. */
function revealOutcome(r: Reveal, view: SpyView, ctx: RenderContext): string {
  const t = pick(ctx.lang);
  if (r.out !== null) return outLine(view, r.out, ctx);
  if (r.top.length > 1) {
    return r.kind === 'round' && view.settings.exileTie === 'pk'
      ? t(
          `平票：${names(r.top, ctx)} PK（再描述一次，其他人再投）`,
          `A tie: ${names(r.top, ctx)} go to a PK (they describe again, the others vote again)`,
        )
      : t('平票：沒有人出局', 'A tie: nobody is out');
  }
  return t('沒有人得票：沒有人出局', 'No votes: nobody is out');
}

/** One round's outcome in a line, for the board and the review: who went out (or nobody), and how. */
function roundLines(view: SpyView, n: number, ctx: RenderContext): string[] {
  const t = pick(ctx.lang);
  const lines: string[] = [];
  for (const r of view.reveals.filter((x) => x.round === n)) {
    if (
      r.kind === 'round' &&
      r.out === null &&
      r.top.length > 1 &&
      view.settings.exileTie === 'pk'
    ) {
      continue; // its PK says how it ended
    }
    const votes = r.out === null ? 0 : r.ballots.filter((b) => b === r.out).length;
    const head = `${roundName(n, ctx.lang)}${r.kind === 'pk' ? ' PK' : ''}${t('：', ': ')}`;
    const tail = r.out !== null ? t(`，${votes} 票`, `, ${votes} votes`) : '';
    lines.push(
      head +
        (r.out !== null
          ? outLine(view, r.out, ctx) + tail
          : r.top.length > 1
            ? t('平票，沒有人出局', 'a tie, nobody out')
            : t('沒有人出局', 'nobody out')),
    );
  }
  for (const o of view.outs.filter((x) => x.round === n && x.how === 'left')) {
    const side = o.role ? t(`（${shownRole(o.role, 'zh')}）`, ` (${shownRole(o.role, 'en')})`) : '';
    lines.push(
      t(
        `🚪 ${seatLabel(o.seat, ctx)} 離開了：算出局${side}`,
        `🚪 ${seatLabel(o.seat, ctx)} left: out${side}`,
      ),
    );
  }
  const g = view.guess;
  if (g && g.round === n) lines.push(guessLine(g, ctx));
  return lines;
}

function guessLine(g: NonNullable<SpyView['guess']>, ctx: RenderContext): string {
  const t = pick(ctx.lang);
  if (g.text === null)
    return t(
      `⬜ 白板 ${seatLabel(g.seat, ctx)} 沒有猜`,
      `⬜ The blank, ${seatLabel(g.seat, ctx)}, didn’t guess`,
    );
  return g.right
    ? t(
        `⬜ 白板 ${seatLabel(g.seat, ctx)} 猜「${g.text}」：猜中了！`,
        `⬜ The blank, ${seatLabel(g.seat, ctx)}, guessed "${g.text}": right!`,
      )
    : t(
        `⬜ 白板 ${seatLabel(g.seat, ctx)} 猜「${g.text}」：沒猜中`,
        `⬜ The blank, ${seatLabel(g.seat, ctx)}, guessed "${g.text}": wrong`,
      );
}

/** "還剩 5 人：臥底方還有 1 位" — only while every exit was told (the reveal). */
function leftLine(view: SpyView, ctx: RenderContext): string | null {
  // Before anyone is out it would only repeat the composition.
  if (view.spiesLeft === null || view.stage === 'over' || view.outs.length === 0) return null;
  const living = view.alive.filter(Boolean).length;
  return pick(ctx.lang)(
    `還剩 ${living} 人：臥底方還有 ${view.spiesLeft} 位`,
    `${living} left: ${view.spiesLeft} of the spies’ side still in`,
  );
}

// --- the board ------------------------------------------------------------------------------------------------

/** A custom theme with no pair this game (P6b): said in the record and the review, so nobody looks for it in the words. */
function missedThemeLine(theme: string, lang: Lang): string {
  return pick(lang)(
    `🎨 主題「${theme}」這局沒出成題，用的是一般題庫的詞`,
    `🎨 No words for the theme “${theme}” this game: these are the word list's`,
  );
}

function board(view: SpyView, ctx: RenderContext): UiMessage {
  const t = pick(ctx.lang);
  const b = new TextBuilder();
  b.line(`${ICON} ${t('誰是臥底', "Who's the Spy")}｜${t('桌號', 'table')} ${ctx.code}`);
  if (view.missedTheme) b.line(missedThemeLine(view.missedTheme, ctx.lang));
  b.line();
  const living = view.alive.filter(Boolean).length;
  const stage =
    view.stage === 'over'
      ? t('🏁 遊戲結束', '🏁 Game over')
      : view.stage === 'vote'
        ? t('🗳️ 投票中', '🗳️ voting')
        : view.stage === 'guess'
          ? t('⬜ 白板猜詞中', '⬜ the blank is guessing')
          : view.turns?.kind === 'pk'
            ? t('⚖️ PK 描述中', '⚖️ the PK describes')
            : t('🗣️ 描述中', '🗣️ describing');
  b.line(
    view.stage === 'over'
      ? stage
      : `${roundName(view.round, ctx.lang)}｜${stage}${t(`｜還在 ${living}/${view.players}`, ` · ${living}/${view.players} in`)}`,
  );
  b.line();
  const spoken = new Set(
    view.turns
      ? view.descriptions
          .filter((d) => d.round === view.turns!.round && d.kind === view.turns!.kind)
          .map((d) => d.seat)
      : [],
  );
  const pk =
    view.turns?.kind === 'pk'
      ? view.turns.order
      : view.vote?.kind === 'pk'
        ? view.vote.candidates
        : [];
  for (const info of ctx.seats) {
    const s = info.seat;
    const who =
      ` ${seatLabel(s, ctx)}` +
      (info.host ? ' 🏠' : '') +
      (s === ctx.me ? t('（你）', ' (you)') : '') +
      seatStatusMark(info);
    const marks: string[] = [];
    const role = view.roles?.[s - 1];
    const out = view.outs.find((o) => o.seat === s);
    if (view.stage === 'over' && role) {
      if (!view.alive[s - 1]) marks.push('💀');
      marks.push(shownRole(role, ctx.lang) + (view.winner === TEAM_OF[role] ? ' 🏆' : ''));
    } else if (out) {
      marks.push('💀' + (out.role ? ` ${shownRole(out.role, ctx.lang)}` : ''));
    } else {
      if (pk.includes(s)) marks.push('⚖️');
      if (view.turns?.speaker === s) marks.push('🗣️');
      else if (view.stage === 'describe' && spoken.has(s)) marks.push('✓');
      if (view.vote?.voters.includes(s)) marks.push(view.vote.voted.includes(s) ? '✅' : '⏳');
    }
    if (view.guessing === s) marks.push(t('⬜ 猜詞中', '⬜ guessing'));
    b.line(marks.length > 0 ? `${who}　${marks.join(' ')}` : who);
  }
  // The rounds so far, a line each.
  const log = Array.from({length: view.round}, (_, i) => roundLines(view, i + 1, ctx)).flat();
  if (log.length > 0) {
    b.line();
    for (const line of log) b.line(line);
  }
  b.line();
  if (view.stage === 'over') {
    b.line(endText(view.reason, view, ctx.lang));
    b.line(wordsLine(view, ctx.lang));
  } else {
    if (view.turns && view.stage === 'describe') {
      b.line(
        t('🗣️ 發言順序：', '🗣️ Speaking order: ') +
          view.turns.order
            .map((s) => (s === view.turns!.speaker ? `▶${s}` : String(s)))
            .join(' → '),
      );
    }
    const left = leftLine(view, ctx);
    if (left) b.line(left);
  }
  b.line(
    t('本局：', 'This game: ') + compositionLine(view.players, view.spies, view.blank, ctx.lang),
  );
  return b.build({silent: true});
}

// --- the card -----------------------------------------------------------------------------------------------------

/** Who went out in the last vote, or why nobody did: "上一票：3 小安 出局（臥底）". */
function lastVoteLine(r: Reveal, view: SpyView, ctx: RenderContext): string {
  const t = pick(ctx.lang);
  const head = t('上一票：', 'Last vote: ');
  if (r.out !== null) {
    const role = view.outs.find((o) => o.seat === r.out)?.role;
    const side = role ? t(`（${roleName(role, 'zh')}）`, ` (${roleName(role, 'en')})`) : '';
    return head + t(`${cardSeat(r.out, ctx)} 出局${side}`, `${cardSeat(r.out, ctx)} is out${side}`);
  }
  if (r.top.length < 2) return head + t('沒人得票', 'no votes');
  const pk = r.kind === 'round' && view.settings.exileTie === 'pk' && view.round === r.round;
  return (
    head +
    (pk
      ? t(`平票，${numbers(r.top, 'zh')} PK`, `a tie, a PK of ${numbers(r.top, 'en')}`)
      : t('平票，沒人出局', 'a tie, nobody is out'))
  );
}

/** Who voted for whom, by number: "3（1、2、5、6）　5（3、4）　🙅（7）". */
function ballotsLine(r: Reveal, lang: Lang): string {
  const t = pick(lang);
  const by = (choice: Choice) => r.ballots.flatMap((b, i) => (b === choice ? [i + 1] : []));
  const entry = (label: string, voters: Seat[]) =>
    t(`${label}（${voters.join('、')}）`, `${label} (${voters.join(', ')})`);
  return [
    ...r.candidates
      .map((c) => ({c, voters: by(c)}))
      .filter((x) => x.voters.length > 0)
      .sort((a, b) => b.voters.length - a.voters.length || a.c - b.c)
      .map((x) => entry(String(x.c), x.voters)),
    ...(by(0).length > 0 ? [entry('🙅', by(0))] : []),
  ].join('　');
}

/** What happened since the last round began, a line each: the last vote, who left, what the 白板 guessed. */
function newsLines(view: SpyView, ctx: RenderContext): string[] {
  const t = pick(ctx.lang);
  const recent = (round: number) => round >= view.round - 1;
  const vote = view.reveals.at(-1);
  const left = view.outs.filter((o) => o.how === 'left' && recent(o.round));
  const g = view.guess;
  return [
    ...(vote && recent(vote.round)
      ? [
          lastVoteLine(vote, view, ctx),
          // Who voted for whom is what a description is judged on; at the next vote it makes room for the words said.
          ...(view.stage === 'describe' && vote.ballots.some((b) => b !== null)
            ? [ballotsLine(vote, ctx.lang)]
            : []),
        ]
      : []),
    ...(left.length > 0
      ? [
          t('🚪 離開：', '🚪 Left: ') +
            left
              .map((o) => {
                const side = o.role
                  ? t(`（${roleName(o.role, 'zh')}）`, ` (${roleName(o.role, 'en')})`)
                  : '';
                return cardSeat(o.seat, ctx) + side;
              })
              .join(sep(ctx.lang)),
        ]
      : []),
    ...(g && recent(g.round) && !g.right
      ? [
          g.text === null
            ? t('⬜ 白板沒有猜', '⬜ The blank didn’t guess')
            : t(`⬜ 白板猜「${g.text}」，沒中`, `⬜ The blank guessed "${g.text}": wrong`),
        ]
      : []),
  ];
}

/**
 * What everyone said, online, a line per seat — and in person, where it was said out loud, only who has spoken. In a PK
 * the tied seats alone.
 */
function saidLines(
  view: SpyView,
  kind: Kind,
  seats: readonly Seat[],
  ctx: RenderContext,
): string[] {
  const t = pick(ctx.lang);
  const of = (seat: Seat) =>
    view.descriptions.find((d) => d.round === view.round && d.kind === kind && d.seat === seat);
  const speaker = view.stage === 'describe' ? view.turns?.speaker : undefined;
  if (view.mode === 'in_person') {
    // At the vote they are on the buttons.
    if (view.stage !== 'describe') return [];
    return packLines(
      seats.map((s) => cardSeat(s, ctx) + (s === speaker ? '🗣️' : of(s) ? '✓' : '')),
      3,
    );
  }
  return seats.map((s) => {
    const said = of(s);
    const who = cardSeat(s, ctx);
    if (said?.text) return t(`${who}：${said.text}`, `${who}: ${said.text}`);
    if (said) return who + t('（跳過）', ' (skipped)');
    return `${who}　${s === speaker ? '🗣️' : '…'}`;
  });
}

/** The vote's buttons: the seats and 🙅 to pick from, then ✅. */
function voteButtons(
  p: Prompt<SpyAction>,
  view: SpyView,
  ctx: RenderContext,
): Pick<GameCard, 'choices' | 'rows'> {
  const t = pick(ctx.lang);
  const seats = p.options.flatMap((o) =>
    o.action.type === 'vote' && o.action.target > 0 ? [o.action.target] : [],
  );
  // The ✓ comes first: a long name is cut at its end.
  const choice = (target: number, label: string): CardButton => ({
    label: (view.myVote === target ? '✓ ' : '') + label,
    prompt: p.key,
    option: String(target),
  });
  return {
    choices: [
      ...seats.map((s) => choice(s, buttonSeat(s, ctx))),
      choice(0, t('🙅 棄票', '🙅 Abstain')),
    ],
    rows: [
      [
        {
          label: t('✅ 確定', '✅ Confirm'),
          prompt: p.key,
          option: 'ok',
          ...(view.myVote !== null ? {style: 'success'} : {}),
        },
      ],
    ],
  };
}

/**
 * The one message a person plays on (20261225's 03 §2): what is asked and where in the game, what this question needs of
 * the table, the options. The same words for every side: a word is behind 👁 only.
 */
function card(view: SpyView, prompts: readonly Prompt<SpyAction>[], ctx: RenderContext): GameCard {
  const t = pick(ctx.lang);
  const round = roundName(view.round, ctx.lang);
  const kind = view.turns?.kind ?? view.vote?.kind ?? 'round';
  const pk = kind === 'pk';
  /** The talk's heading over what is said now. */
  const chapter = (phase: string): string => `${round}${t('・', ' · ')}${phase}`;
  const living = view.alive.flatMap((alive, i) => (alive ? [i + 1] : []));
  const asked = prompts.find((p) => p.options.length > 0);
  const news = newsLines(view, ctx);
  if (view.stage === 'describe' && view.turns) {
    const {turns} = view;
    const where = t(
      `${round} ${turns.at + 1}/${turns.order.length}`,
      `${round}, ${turns.at + 1}/${turns.order.length}`,
    );
    const seats = pk ? [...turns.order].sort((a, b) => a - b) : living;
    const who = turns.speaker === null ? '' : cardSeat(turns.speaker, ctx);
    const online = ctx.mode === 'online';
    return {
      title:
        (asked
          ? pk
            ? t('⚖️ PK：輪到你描述', '⚖️ PK: your turn')
            : t('🗣️ 輪到你描述', '🗣️ Your turn')
          : pk
            ? t(`⚖️ PK：${who} 描述中`, `⚖️ PK: ${who} describes`)
            : t(`🕵️ ${who} 描述中`, `🕵️ ${who} describes`)) + `｜${where}`,
      table: [...news, ...saidLines(view, kind, seats, ctx)],
      ...(asked
        ? {
            advice: online
              ? t('👉 打一句話描述你的詞', '👉 Type a line about your word')
              : t('👉 說一句話描述你的詞', '👉 Say a line about your word'),
            rows: [
              [
                online
                  ? {label: t('⏭️ 跳過', '⏭️ Skip'), prompt: asked.key, option: 'x'}
                  : {
                      label: t('✅ 說完了', '✅ Done'),
                      prompt: asked.key,
                      option: 'x',
                      style: 'success',
                    },
              ],
            ],
          }
        : {}),
      chapter: chapter(pk ? t('⚖️ PK 描述', '⚖️ PK, describing') : t('🗣️ 描述', '🗣️ Describing')),
    };
  }
  if (view.stage === 'vote' && view.vote) {
    const {vote} = view;
    const missing = vote.voters.filter((s) => !vote.voted.includes(s));
    return {
      title:
        (asked
          ? pk
            ? t('⚖️ PK 投票：誰是臥底？', '⚖️ PK: who is the spy?')
            : t('🗳️ 投票：誰是臥底？', '🗳️ Vote: who is the spy?')
          : pk
            ? t('⚖️ PK 投票中', '⚖️ The PK vote')
            : t('🗳️ 投票中', '🗳️ The vote')) + `｜${round}`,
      table: [...news, ...saidLines(view, kind, pk ? vote.candidates : living, ctx)],
      waits: missing,
      ...(view.myVoteConfirmed
        ? {
            mine:
              view.myVote === null || view.myVote === 0
                ? t('✅ 你棄票', '✅ You abstained')
                : t(
                    `✅ 你投 ${cardSeat(view.myVote, ctx)}`,
                    `✅ You: ${cardSeat(view.myVote, ctx)}`,
                  ),
          }
        : {}),
      ...(asked ? voteButtons(asked, view, ctx) : {}),
      chapter: chapter(pk ? t('⚖️ PK 投票', '⚖️ PK vote') : t('🗳️ 投票', '🗳️ The vote')),
    };
  }
  if (view.stage === 'guess' && view.guessing !== null) {
    const who = cardSeat(view.guessing, ctx);
    return {
      title:
        (asked
          ? t('⬜ 猜出平民的詞就贏', '⬜ Guess their word and win')
          : t(`⬜ ${who} 是白板，正在猜詞`, `⬜ ${who}, the blank, guesses`)) + `｜${round}`,
      table: news,
      ...(asked
        ? {
            advice: t('👉 打出你猜的詞，只有一次機會', '👉 Type your guess: one try'),
            rows: [[{label: t('🙅 不猜', '🙅 No guess'), prompt: asked.key, option: '0'}]],
          }
        : {}),
      chapter: chapter(t('⬜ 白板猜詞', '⬜ The blank guesses')),
    };
  }
  return {title: endText(view.reason, view, ctx.lang)};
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

function choiceText(choice: Choice, ctx: RenderContext): string {
  const t = pick(ctx.lang);
  if (choice === null) return t('還沒有', 'nobody yet');
  return choice === 0 ? t('🙅 棄票', '🙅 abstain') : seatLabel(choice, ctx);
}

/**
 * A speaker's turn (07 §4). In person they say it out loud and tap ✅ 說完了; online their next message is the
 * description (refused when it says their word), ⏭️ passes. The 👁 row under it (the runtime's) shows their word
 * again — the same prompt for every speaker, whatever their side.
 */
function describePrompt(view: SpyView, ctx: RenderContext): UiMessage {
  const t = pick(ctx.lang);
  const turns = view.turns!;
  const where = `${turns.at + 1}/${turns.order.length}`;
  const b = new TextBuilder()
    .line(
      turns.kind === 'pk'
        ? t(
            `⚖️ PK：輪到你再描述一次（${where}）`,
            `⚖️ The PK: your turn to describe again (${where})`,
          )
        : t(
            `🗣️ 輪到你描述（${roundName(turns.round, 'zh')}，${where}）`,
            `🗣️ Your turn to describe (${roundName(turns.round, 'en')}, ${where})`,
          ),
    )
    .line();
  if (ctx.mode === 'online') {
    b.line(
      t(
        `打一句話描述你的詞（最多 ${DESCRIBE_MAX} 字，不能說出你的詞），送出就會轉給大家。`,
        `Type one sentence about your word (${DESCRIBE_MAX} characters at most, without the word): it goes to everyone.`,
      ),
    ).line(t('不想描述就按「⏭️ 跳過」。', 'Tap "⏭️ Skip" to say nothing.'));
  } else {
    b.line(
      t(
        '用一句話描述你的詞，不要說出它。',
        'Describe your word in one sentence, without saying it.',
      ),
    ).line(t('說完按「✅ 說完了」。', 'Tap "✅ Done" when you have said it.'));
  }
  b.line(t('（你的詞：按 👁 看）', '(Your word: tap 👁)'));
  return b.build({
    buttons: [
      [
        ctx.mode === 'online'
          ? {label: t('⏭️ 跳過', '⏭️ Skip'), option: 'x'}
          : {label: t('✅ 說完了', '✅ Done'), option: 'x', style: 'success'},
      ],
    ],
  });
}

/**
 * A vote — a round's or its PK: another living player or 🙅, changeable, then ✅ 確定 (green once there is a pick,
 * never grey: Q20). Once confirmed, the prompt says the ballot without buttons.
 */
function votePrompt(p: Prompt<SpyAction>, view: SpyView, ctx: RenderContext): UiMessage {
  const t = pick(ctx.lang);
  const v = view.vote!;
  const b = new TextBuilder();
  b.line(
    v.kind === 'pk'
      ? t(
          `⚖️ ${roundName(v.round, 'zh')} PK 投票：${names(v.candidates, ctx)}`,
          `⚖️ ${roundName(v.round, 'en')}, the PK vote: ${names(v.candidates, ctx)}`,
        )
      : t(`🗳️ ${roundName(v.round, 'zh')}投票`, `🗳️ ${roundName(v.round, 'en')}: the vote`),
  );
  b.line();
  if (view.myVoteConfirmed) {
    return b
      .line(t('✅ 你投了：', '✅ Your vote: ') + choiceText(view.myVote, ctx))
      .line(t('（等大家投完…）', '(Waiting for the others…)'))
      .build();
  }
  b.line(
    t(
      '投給你覺得是臥底的人，或按「🙅 棄票」，再按「✅ 確定」。',
      'Vote for who you think is a spy, or tap "🙅 Abstain", then "✅ Confirm".',
    ),
  )
    .line(t('確定前都可以改。', 'You can change it until you confirm.'))
    .line()
    .line(t('已選：', 'Picked: ') + choiceText(view.myVote, ctx));
  const seats = p.options.flatMap((o) =>
    o.action.type === 'vote' && o.action.target > 0 ? [o.action.target] : [],
  );
  return b.build({
    buttons: [
      ...seatRows(seats, ctx, (s) => view.myVote === s),
      [{label: t('🙅 棄票', '🙅 Abstain') + (view.myVote === 0 ? ' ✓' : ''), option: '0'}],
      [
        {
          label: t('✅ 確定', '✅ Confirm'),
          option: 'ok',
          ...(view.myVote !== null ? {style: 'success' as const} : {}),
        },
      ],
    ],
  });
}

/** The 白板 voted out, with the guess variant (07 §6): the guess is typed; 🙅 doesn't guess. */
function guessPrompt(ctx: RenderContext): UiMessage {
  const t = pick(ctx.lang);
  return new TextBuilder()
    .line(t('⬜ 你出局了，你是白板！', '⬜ You are out — and you were the blank!'))
    .line()
    .line(
      t(
        '猜猜平民的詞：直接打字送出，只有一次機會。猜中了，臥底方獲勝！',
        'Guess the civilians’ word: type it and send it — one try. Right, and the spies win!',
      ),
    )
    .line(t('不猜就按「🙅 不猜」。', 'Tap "🙅 No guess" to pass.'))
    .build({buttons: [[{label: t('🙅 不猜', '🙅 No guess'), option: '0'}]]});
}

function prompt(p: Prompt<SpyAction>, view: SpyView, ctx: RenderContext): UiMessage {
  switch (p.key) {
    case 'describe':
      return describePrompt(view, ctx);
    case 'guess':
      return guessPrompt(ctx);
    default:
      return votePrompt(p, view, ctx);
  }
}

// --- the round's section -----------------------------------------------------------------------------------------

/** Whether a round has anything the section shows yet: a typed description (online), a vote, a leaver, the guess. */
function shows(view: SpyView, n: number): boolean {
  return (
    (view.mode === 'online' && view.descriptions.some((d) => d.round === n)) ||
    view.reveals.some((r) => r.round === n) ||
    view.outs.some((o) => o.round === n && o.how === 'left') ||
    view.guess?.round === n
  );
}

/** A revealed vote seat by seat: "6 號 小美：4 票（1、2、4、5）", abstentions, the voters a default overtook. */
function revealLines(r: Reveal, view: SpyView, ctx: RenderContext): string[] {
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
  if (r.late.length > 0) {
    const lapse = view.lapses.find((l) => l.stage === 'vote' && l.round === r.round);
    const by = lapse?.by ?? 'timeout';
    const why =
      by === 'host'
        ? t('房主略過', 'the host skipped')
        : by === 'absent'
          ? t('已離開', 'left')
          : t('時間到', 'time ran out');
    const sign = by === 'host' ? '⏭️' : by === 'absent' ? '🚪' : '⏰';
    const missed = r.late.filter((s) => r.ballots[s - 1] === null);
    const stood = r.late.filter((s) => r.ballots[s - 1] !== null);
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

/** A round's descriptions (online): "3 號 小王：「早餐常常會配它」", or （未發言）. */
function descriptionLines(view: SpyView, n: number, kind: Kind, ctx: RenderContext): string[] {
  const t = pick(ctx.lang);
  return view.descriptions
    .filter((d) => d.round === n && d.kind === kind)
    .map((d) =>
      d.text === null
        ? t(`${seatLabel(d.seat, ctx)}：（未發言）`, `${seatLabel(d.seat, ctx)}: (said nothing)`)
        : t(`${seatLabel(d.seat, ctx)}：「${d.text}」`, `${seatLabel(d.seat, ctx)}: "${d.text}"`),
    );
}

/**
 * The round's section (07 §4, §5's relay): the latest round — online its
 * descriptions as they are typed, then its vote seat by seat, the PK, who is out and their side, the 白板's guess; in
 * person the vote onwards (the descriptions were said out loud), the last round's until the next is revealed. Public
 * facts, the same for every seat (S4).
 */
function sections(view: SpyView, ctx: RenderContext): Section[] {
  let n = view.round;
  while (n > 0 && !shows(view, n)) n -= 1;
  if (n === 0) return [{key: 'round', message: null}];
  const t = pick(ctx.lang);
  const b = new TextBuilder().line(`📊 ${roundName(n, ctx.lang)}`);
  for (const kind of ['round', 'pk'] as const) {
    const said = view.mode === 'online' ? descriptionLines(view, n, kind, ctx) : [];
    const r = view.reveals.find((x) => x.round === n && x.kind === kind);
    if (said.length > 0) {
      b.line().line(
        kind === 'pk'
          ? t('⚖️ PK 描述', '⚖️ The PK’s descriptions')
          : t('🗣️ 描述', '🗣️ Descriptions'),
      );
      for (const line of said) b.line(line);
    }
    if (r) {
      b.line().line(
        kind === 'pk' ? t('⚖️ PK 投票', '⚖️ The PK vote') : t('🗳️ 投票', '🗳️ The vote'),
      );
      for (const line of revealLines(r, view, ctx)) b.line(line);
      b.line(`→ ${revealOutcome(r, view, ctx)}`);
    }
  }
  const tail = [
    ...view.outs
      .filter((o) => o.round === n && o.how === 'left')
      .map((o) => {
        const side = o.role
          ? t(`（${shownRole(o.role, 'zh')}）`, ` (${shownRole(o.role, 'en')})`)
          : '';
        return t(
          `🚪 ${seatLabel(o.seat, ctx)} 離開了：算出局${side}`,
          `🚪 ${seatLabel(o.seat, ctx)} left: out${side}`,
        );
      }),
    ...(view.guess?.round === n ? [guessLine(view.guess, ctx)] : []),
  ];
  if (tail.length > 0) b.line().line(tail.join('\n'));
  // Who is left, after a vote that put someone out — as it stands now (nothing changes before the next vote).
  const left = leftLine(view, ctx);
  if (left && view.reveals.some((r) => r.round === n && r.out !== null)) b.line().line(left);
  return [{key: 'round', message: b.build({silent: true})}];
}

// --- announcements, the role card and 👁 ---------------------------------------------------------------------------

/** The only announcement is the end, with both words: the card says the rest, and an AI seat's section. */
function announce(before: SpyView, after: SpyView, ctx: RenderContext): UiMessage[] {
  return before.stage !== 'over' && after.stage === 'over'
    ? [
        {
          text: `${endText(after.reason, after, ctx.lang)}\n${wordsLine(after, ctx.lang)}`,
          onCard: true,
        },
      ]
    : [];
}

/** The role card: the same for every seat — the 白板's too (S4); the word is in the 👁 popup only. */
function roleCard(view: SpyView, ctx: RenderContext): UiMessage {
  const t = pick(ctx.lang);
  return new TextBuilder()
    .line(t('🔤 你的詞：按下面的「👁 看身分」', '🔤 Your word: press "👁 Show my role" below'))
    .line(
      t(
        '（會跳出一個小視窗，按確定就關掉，畫面上不會留下）',
        '(A small window pops up and closes on OK: nothing stays on the screen.)',
      ),
    )
    .line()
    .line(
      t('本局：', 'This game: ') + compositionLine(view.players, view.spies, view.blank, ctx.lang),
    )
    .line(
      t(
        '輪到你時，用一句話描述你的詞——不能說出它。你是平民還是臥底，沒有人會告訴你。',
        'When it is your turn, describe your word in one sentence — without saying it. Nobody tells you which side you are on.',
      ),
    )
    .line(
      t(
        '只有你能看；/role 可以再傳一次這張卡。',
        'Only you can see it; /role sends this card again.',
      ),
    )
    .build({protect: true, silent: true});
}

/** The 👁 popup (≤ 200 characters): the seat's word — or that it is the 白板 — and, out, its side if told. */
function peek(view: SpyView, ctx: RenderContext): string {
  const t = pick(ctx.lang);
  if (view.me === null) return t('你不在這局遊戲裡', "You're not in this game");
  if (view.stage === 'over' && view.words) {
    const role = view.roles?.[view.me - 1];
    return (
      t(
        `平民：${view.words.civilian}｜臥底：${view.words.spy}`,
        `Civilians: ${view.words.civilian} | spies: ${view.words.spy}`,
      ) + (role ? t(`\n你是${roleName(role, 'zh')}`, `\nYou were ${roleName(role, 'en')}`) : '')
    );
  }
  const out = view.outs.find((o) => o.seat === view.me);
  const side = out?.role
    ? t(
        `\n你出局了：你是${roleName(out.role, 'zh')}`,
        `\nYou are out: you were ${roleName(out.role, 'en')}`,
      )
    : '';
  if (view.amBlank) {
    return (
      t(
        '⬜ 你是白板：你沒有詞。\n聽別人描述，猜猜大家的詞，假裝你也有，別被發現！',
        "⬜ You are the blank: you have no word.\nListen, guess the others' word, act as if you had it — don't get caught!",
      ) +
      (view.guessing === view.me
        ? t(
            '\n現在猜平民的詞：直接打字送出。',
            '\nNow guess the civilians’ word: type it and send it.',
          )
        : side)
    );
  }
  return (
    t(`🔤 你的詞：${view.myWord}`, `🔤 Your word: ${view.myWord}`) +
    t(
      '\n不能說出它；輪到你時，用一句話描述它。',
      '\nDon’t say it; describe it in one sentence when it is your turn.',
    ) +
    side
  );
}

// --- the review, the record, /stats ------------------------------------------------------------------------------

/** "🙂 平民：1 號 小明、…": each role, its seats. */
function roleLines(view: SpyView, ctx: RenderContext): string[] {
  const t = pick(ctx.lang);
  const roles = view.roles ?? [];
  return ROLES.flatMap((role) => {
    const seats = roles.flatMap((r, i) => (r === role ? [i + 1] : []));
    return seats.length > 0
      ? [`${shownRole(role, ctx.lang)}${t('：', ': ')}${names(seats, ctx)}`]
      : [];
  });
}

/** Two or three highlights for the review (08 §5), from the votes and the roles told at the end. */
function highlights(view: SpyView, ctx: RenderContext): string[] {
  const t = pick(ctx.lang);
  const roles = view.roles ?? [];
  const spySide = (s: Seat) => roles[s - 1] !== undefined && TEAM_OF[roles[s - 1]!] === 'spies';
  const lines: string[] = [];
  // The civilian whose votes found the spies' side most often (at least twice).
  let best: {seat: Seat; hits: number; votes: number} | undefined;
  for (let seat = 1; seat <= view.players; seat++) {
    if (roles[seat - 1] !== 'civilian') continue;
    const ballots = view.reveals.flatMap((r) => {
      const b = r.ballots[seat - 1];
      return b !== null && b !== undefined && b > 0 ? [b] : [];
    });
    const hits = ballots.filter(spySide).length;
    if (hits >= 2 && (!best || hits > best.hits)) best = {seat, hits, votes: ballots.length};
  }
  if (best) {
    lines.push(
      t(
        `🎯 最會抓臥底：${seatLabel(best.seat, ctx)}（${best.votes} 票裡 ${best.hits} 票投中臥底方）`,
        `🎯 Sharpest eye: ${seatLabel(best.seat, ctx)} (${best.hits} of ${best.votes} votes on the spies’ side)`,
      ),
    );
  }
  // The spy who lasted longest.
  const spies = roles.flatMap((r, i) => (r === 'spy' ? [i + 1] : []));
  const lasted = spies
    .map((s) => ({s, out: view.outs.find((o) => o.seat === s)?.round ?? null}))
    .sort((a, b) => (b.out ?? Infinity) - (a.out ?? Infinity));
  const top = lasted[0];
  // Worth saying once a spy lasted past the first vote.
  if (top && (top.out === null || top.out > 1)) {
    lines.push(
      top.out === null
        ? t(
            `🕵️ 臥底 ${seatLabel(top.s, ctx)} 撐到最後`,
            `🕵️ The spy ${seatLabel(top.s, ctx)} lasted to the end`,
          )
        : t(
            `🕵️ 撐最久的臥底：${seatLabel(top.s, ctx)}（${roundName(top.out, 'zh')}出局）`,
            `🕵️ The spy who lasted longest: ${seatLabel(top.s, ctx)} (out in ${roundName(top.out, 'en').toLowerCase()})`,
          ),
    );
  }
  return lines;
}

/** The end: who the spies were, both words, and the civilians when it is they who won. */
function result(view: SpyView, ctx: RenderContext): GameResult {
  const t = pick(ctx.lang);
  const roles = view.roles ?? [];
  const of = (role: RoleId): Seat[] => roles.flatMap((r, i) => (r === role ? [i + 1] : []));
  const list = (seats: readonly Seat[]) => seats.map((s) => cardSeat(s, ctx)).join(sep(ctx.lang));
  const won = view.winner === 'civilians';
  const how =
    view.reason === 'three_left'
      ? t('只剩 3 人，臥底方還有人在', 'Three left, one of them on the spies’ side')
      : view.reason === 'parity'
        ? t('臥底方和平民一樣多了', 'The spies are as many as the civilians')
        : view.reason === 'blank_guessed'
          ? t('⬜ 白板猜中了平民的詞', '⬜ The blank guessed the word')
          : undefined;
  const {civilian = '', spy = ''} = view.words ?? {};
  const spies = of('spy');
  const blanks = of('blank');
  const left = view.outs.filter((o) => o.how === 'left').map((o) => o.seat);
  const winners = won ? of('civilian').filter((s) => !left.includes(s)) : [];
  return {
    title:
      (won
        ? t('🏆 平民贏了！', '🏆 The civilians win!')
        : t('🕵️ 臥底贏了！', '🕵️ The spies win!')) +
      t('｜', ' | ') +
      roundName(view.round, ctx.lang),
    table: [
      ...(how === undefined ? [] : [how, '']),
      t(
        `臥底：${list(spies)}（${spy}）`,
        `${spies.length > 1 ? 'Spies' : 'Spy'}: ${list(spies)} (${spy})`,
      ),
      ...(blanks.length > 0 ? [t(`白板：${list(blanks)}`, `Blank: ${list(blanks)}`)] : []),
      t(`平民的詞：${civilian}`, `The civilians’ word: ${civilian}`),
      ...(winners.length > 0 ? ['', `🏅 ${list(winners)}`] : []),
    ],
  };
}

/** The post-game review (復盤), from the omniscient view: both words, every role, each round's outcome, highlights. */
function summary(view: SpyView, ctx: RenderContext): UiMessage[] {
  const t = pick(ctx.lang);
  const pair = view.pair;
  const lines = [
    t(`📜 復盤｜誰是臥底 ${ctx.code}`, `📜 Review | Who's the Spy ${ctx.code}`),
    endText(view.reason, view, ctx.lang),
    ...(view.missedTheme ? [missedThemeLine(view.missedTheme, ctx.lang)] : []),
    '',
    wordsLine(view, ctx.lang) +
      (pair?.theme
        ? t(
            `（主題「${pair.theme}」・${difficultyName(pair.difficulty, 'zh')}）`,
            ` (the theme “${pair.theme}” · ${difficultyName(pair.difficulty, 'en')})`,
          )
        : pair && pair.category
          ? t(
              `（${categoryName(pair.category, 'zh')}・${difficultyName(pair.difficulty, 'zh')}）`,
              ` (${categoryName(pair.category, 'en')} · ${difficultyName(pair.difficulty, 'en')})`,
            )
          : ''),
    ...roleLines(view, ctx),
    '',
  ];
  for (let n = 1; n <= view.round; n++) lines.push(...roundLines(view, n, ctx));
  const best = highlights(view, ctx);
  if (best.length > 0) lines.push('', t('✨ 本局亮點', '✨ Highlights'), ...best);
  return [{text: lines.join('\n'), silent: true}];
}

/**
 * The game's record (`/history`, 📜): each round's descriptions (online) and its votes seat by seat — public facts
 * while the game runs; once it is over, the words and every role (🕵️ on the spies' numbers, ⬜ on the 白板's).
 */
function history(view: SpyView, ctx: RenderContext): UiMessage[] {
  const t = pick(ctx.lang);
  const mark = (s: Seat) => {
    const r = view.roles?.[s - 1];
    return r === 'spy' ? '🕵️' : r === 'blank' ? '⬜' : '';
  };
  const lines = [
    t(`📜 本局紀錄｜誰是臥底 ${ctx.code}`, `📜 Game record | Who's the Spy ${ctx.code}`),
    ...(view.missedTheme ? [missedThemeLine(view.missedTheme, ctx.lang)] : []),
    '',
  ];
  if (view.words) lines.push(wordsLine(view, ctx.lang), '');
  for (let n = 1; n <= view.round; n++) {
    lines.push(roundName(n, ctx.lang));
    for (const kind of ['round', 'pk'] as const) {
      if (view.mode === 'online') {
        for (const d of view.descriptions.filter((x) => x.round === n && x.kind === kind)) {
          lines.push(
            ` ${kind === 'pk' ? '⚖️' : '🗣️'} ${d.seat}${mark(d.seat)}${t('：', ': ')}` +
              (d.text === null ? t('（未發言）', '(nothing)') : `「${d.text}」`),
          );
        }
      }
      const r = view.reveals.find((x) => x.round === n && x.kind === kind);
      if (!r) continue;
      const counts = r.candidates
        .map((c) => ({c, by: r.ballots.flatMap((b, j) => (b === c ? [j + 1] : []))}))
        .filter((x) => x.by.length > 0)
        .sort((a, b) => b.by.length - a.by.length || a.c - b.c)
        .map(({c, by}) =>
          t(
            `${c} 號${mark(c)} ${by.length} 票（${by.map((s) => `${s}${mark(s)}`).join(' ')}）`,
            `#${c}${mark(c)} ${by.length} (${by.map((s) => `${s}${mark(s)}`).join(' ')})`,
          ),
        );
      const abstained = r.ballots.flatMap((b, j) => (b === 0 ? [j + 1] : []));
      lines.push(
        (kind === 'pk' ? t(' ⚖️ PK 投票：', ' ⚖️ PK vote: ') : t(' 🗳️ 投票：', ' 🗳️ Vote: ')) +
          (counts.length > 0 ? counts.join(t('｜', ' | ')) : t('沒有人得票', 'no votes')) +
          (abstained.length > 0
            ? t(`｜棄票（${abstained.join(' ')}）`, ` | abstained (${abstained.join(' ')})`)
            : ''),
        `  → ${revealOutcome(r, view, ctx)}`,
      );
    }
    for (const o of view.outs.filter((x) => x.round === n && x.how === 'left')) {
      lines.push(
        t(` 🚪 ${o.seat}${mark(o.seat)} 離開，算出局`, ` 🚪 #${o.seat}${mark(o.seat)} left: out`),
      );
    }
    if (view.guess?.round === n) lines.push(` ${guessLine(view.guess, ctx)}`);
    lines.push('');
  }
  return [{text: lines.join('\n').trimEnd(), silent: true}];
}

/** "57%": a rate. */
const rate = (part: number, whole: number): string => `${Math.round((part / whole) * 100)}%`;

/**
 * A player's 誰是臥底 record in words (/stats, 08 §4.4): the two sides; then (in detail) each role, the votes on the
 * spies' side (as a civilian), the rounds a spy lasted, the round-1 exits, the 白板's guesses, the descriptions typed.
 */
function record(r: PlayerRecord, lang: Lang, detail: boolean): string[] {
  const t = pick(lang);
  const n = (k: string, from: Record<string, number> = r.totals) => from[k] ?? 0;
  const teamLine = (['civilians', 'spies'] as const)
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
  const civilian = r.byRole.civilian ?? {};
  const eye =
    n('votes', civilian) > 0
      ? t(
          `當平民時投中臥底方 ${rate(n('votesOnSpies', civilian), n('votes', civilian))}`,
          `As a civilian, ${rate(n('votesOnSpies', civilian), n('votes', civilian))} of votes on the spies’ side`,
        )
      : '';
  if (!detail) {
    if (eye) lines.push(eye);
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
        `  ${ROLES.includes(role) ? shownRole(role, lang) : x.role} ` +
          t(
            `${x.games} 局　勝 ${x.wins}（${rate(x.wins, x.games)}）`,
            `${x.games} · won ${x.wins} (${rate(x.wins, x.games)})`,
          ),
      );
    }
  }
  const play: string[] = [];
  if (eye) play.push(`🎯 ${eye}`);
  const spy = r.byRole.spy;
  const spyGames = r.roles.find((x) => x.role === 'spy')?.games ?? 0;
  if (spy && spyGames > 0) {
    play.push(
      t(
        `🕵️ 當臥底平均撐 ${(n('rounds', spy) / spyGames).toFixed(1)} 輪，第一輪就被抓 ${n('outRound1', spy)} 次`,
        `🕵️ As a spy: ${(n('rounds', spy) / spyGames).toFixed(1)} rounds on average, caught in round 1 ${n('outRound1', spy)} times`,
      ),
    );
  }
  const blank = r.byRole.blank ?? {};
  if (n('guesses', blank) > 0) {
    play.push(
      t(
        `⬜ 白板猜詞 ${n('guesses', blank)} 次，猜中 ${n('guessesRight', blank)} 次`,
        `⬜ As the blank: ${n('guesses', blank)} guesses, ${n('guessesRight', blank)} right`,
      ),
    );
  }
  if (n('described') > 0) {
    play.push(
      t(`🗣️ 線上打字描述 ${n('described')} 次`, `🗣️ ${n('described')} descriptions typed online`),
    );
  }
  if (play.length > 0) lines.push('', ...play);
  return lines;
}

/** What the host's ⏭️ would do now (03 §7's defaults), from the host's own view: never how anyone has voted. */
function skipText(view: SpyView, ctx: RenderContext): string {
  const t = pick(ctx.lang);
  const nobody = t('⏭️ 現在沒有要等的人。', '⏭️ Nobody is being waited for.');
  switch (view.stage) {
    case 'describe': {
      const speaker = view.turns?.speaker;
      if (!speaker) return nobody;
      return ctx.mode === 'online'
        ? t(
            `⏭️ 略過：${seatLabel(speaker, ctx)} 這次不描述（算未發言），換下一位。`,
            `⏭️ Skip: ${seatLabel(speaker, ctx)} says nothing this time; the next one speaks.`,
          )
        : t(
            `⏭️ 略過：結束 ${seatLabel(speaker, ctx)} 的描述，換下一位。`,
            `⏭️ Skip: end ${seatLabel(speaker, ctx)}'s turn; the next one speaks.`,
          );
    }
    case 'vote': {
      const v = view.vote!;
      const missing = v.voters.filter((s) => !v.voted.includes(s));
      return t(
        `⏭️ 略過：還沒按確定的 ${numbers(missing, 'zh')}，選好的就算數，沒選的算作棄票；然後公布結果。`,
        `⏭️ Skip: ${numbers(missing, 'en')} haven't confirmed — a pick made counts, none is an abstention; then the votes are revealed.`,
      );
    }
    case 'guess':
      return view.guessing
        ? t(
            `⏭️ 略過：白板 ${seatLabel(view.guessing, ctx)} 不猜，遊戲繼續。`,
            `⏭️ Skip: the blank, ${seatLabel(view.guessing, ctx)}, doesn't guess; the game goes on.`,
          )
        : nobody;
    default:
      return nobody;
  }
}

/** A relayed message's label on one of the game's channels. */
function channel(name: string, lang: Lang): string {
  return name === 'out' ? pick(lang)('👻 出局者', '👻 Out') : '💬';
}

export const spyUi: GameUi<SpyView, SpyAction, SpySettings> = {
  name: (lang) => pick(lang)('誰是臥底', "Who's the Spy"),
  icon: ICON,
  board,
  prompt,
  card,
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
  settingHint,
  issue: issueText,
  rejection: rejectionText,
  skipText,
  channel,
  record,
  ack: (action, lang) => {
    const t = pick(lang);
    switch (action.type) {
      case 'vote':
        // The same for every pick: a toast can be glimpsed (S4).
        return t('✅ 已選（再按「✅ 確定」）', '✅ Picked (then "✅ Confirm")');
      case 'confirm':
        return t('✅ 已確定', '✅ Confirmed');
      case 'describe':
        return t('🗣️ 已送出', '🗣️ Sent');
      case 'endTurn':
        return t('✅ 好的', '✅ OK');
      case 'guess':
        return t('⬜ 已送出', '⬜ Sent');
      case 'pass':
        return t('🙅 不猜', '🙅 No guess');
      default:
        return '';
    }
  },
};
