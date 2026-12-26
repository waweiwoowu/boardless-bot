import type {GameCard, GameResult, GameUi, Issue, Prompt, Rejection} from '../contract.js';
import type {Lang, Seat} from '../types.js';
import {
  cardSeat,
  pick,
  seatLabel,
  seatStatusMark,
  TextBuilder,
  type RenderContext,
  type UiButton,
  type UiMessage,
} from '../ui.js';
import type {ToyAction, ToyChoice, ToyRound, ToyView} from './rules.js';

/** The toy game's screens, in 繁體中文 and English. Everything is drawn from views (S1, S3). */

const ICON = '🧪';

function names(seats: readonly Seat[], ctx: RenderContext): string {
  return seats.map((s) => seatLabel(s, ctx)).join(ctx.lang === 'en' ? ', ' : '、');
}

/** The seats that picked `choice` in a round. */
function pickedBy(round: ToyRound, choice: ToyChoice | null): Seat[] {
  return round.votes.flatMap((v, i) => (v === choice ? [i + 1] : []));
}

function counts(round: ToyRound): [number, number] {
  return [pickedBy(round, 1).length, pickedBy(round, 2).length];
}

/** One revealed round, as the result announcement and the summary show it. */
function roundLines(round: ToyRound, ctx: RenderContext): string[] {
  const t = pick(ctx.lang);
  const lines: string[] = [];
  for (const choice of [1, 2] as const) {
    const seats = pickedBy(round, choice);
    if (seats.length) lines.push(t(`投 ${choice}：`, `Picked ${choice}: `) + names(seats, ctx));
  }
  const none = pickedBy(round, null);
  if (none.length) lines.push(t('沒投：', 'No pick: ') + names(none, ctx));
  return lines;
}

function resultHeadline(round: ToyRound, ctx: RenderContext): string {
  const t = pick(ctx.lang);
  const [ones, twos] = counts(round);
  const score = `${Math.max(ones, twos)}${t(' 對 ', '–')}${Math.min(ones, twos)}`;
  return round.tie
    ? t(
        `🗳️ 第 ${round.round} 輪結果：平手（${ones} 對 ${twos}）→ 幸運數字是 ${round.winner}，${round.winner} 勝出`,
        `🗳️ Round ${round.round}: a tie (${ones}–${twos}) → the lucky number is ${round.winner}, so ${round.winner} wins`,
      )
    : t(
        `🗳️ 第 ${round.round} 輪結果：${round.winner} 勝出（${score}）`,
        `🗳️ Round ${round.round}: ${round.winner} wins (${score})`,
      );
}

function board(view: ToyView, ctx: RenderContext): UiMessage {
  const t = pick(ctx.lang);
  const b = new TextBuilder();
  b.line(`${ICON} ${t('多數決（測試）', 'Majority (test)')}｜${t('桌號', 'table')} ${ctx.code}`);
  if (view.over) {
    b.line(t('🏁 遊戲結束', '🏁 Game over'));
  } else {
    const status = t(
      `🗳️ 投票中 ${view.voted.length}/${view.players}`,
      `🗳️ Picking ${view.voted.length}/${view.players}`,
    );
    b.line(
      `${t(`第 ${view.round}/${view.rounds} 輪`, `Round ${view.round}/${view.rounds}`)}・${status}`,
    );
    if (view.voteSeconds > 0) {
      b.line(t(`⏱ 每輪限時 ${view.voteSeconds} 秒`, `⏱ ${view.voteSeconds} s per round`));
    }
  }
  for (const info of ctx.seats) {
    const seat = info.seat;
    const score = view.scores[seat - 1] ?? 0;
    const flags =
      (info.host ? ' 🏠' : '') +
      (seat === ctx.me ? t('（你）', ' (you)') : '') +
      seatStatusMark(info);
    const mark = view.over
      ? view.winners?.includes(seat)
        ? ' 🏆'
        : ''
      : view.voted.includes(seat)
        ? ' ✅'
        : ' ⏳';
    b.line(`${seatLabel(seat, ctx)}${flags}　${t(`${score} 分`, `${score} pt`)}${mark}`);
  }
  // Only once it is public: the oracle reads it on the spoilered role card, never on the board (S4).
  b.line(t('幸運數字：', 'Lucky number: ') + (view.luckyPublic ? view.lucky : '？'));
  return b.build({silent: true});
}

/** What a person plays on: the question, the scores, a button per number. */
function card(view: ToyView, prompts: readonly Prompt<ToyAction>[], ctx: RenderContext): GameCard {
  const t = pick(ctx.lang);
  const seats = ctx.seats.map((s) => s.seat);
  return {
    title: t(`選 1 或 2｜第 ${view.round} 輪`, `Pick 1 or 2 | round ${view.round}`),
    table: seats.map((s) => `${cardSeat(s, ctx)} ${view.scores[s - 1] ?? 0}`),
    waits: seats.filter((s) => !view.voted.includes(s)),
    rows: prompts.map((p) =>
      p.options.map((o) => ({
        label: (view.myVote === Number(o.arg) ? '✓ ' : '') + t(`${o.arg} 號球`, `Ball ${o.arg}`),
        prompt: p.key,
        option: o.arg,
      })),
    ),
    chapter: t(`第 ${view.round} 輪`, `Round ${view.round}`),
  };
}

function prompt(p: Prompt<ToyAction>, view: ToyView, ctx: RenderContext): UiMessage {
  const t = pick(ctx.lang);
  const b = new TextBuilder()
    .line(
      t(
        `🗳️ 第 ${view.round}/${view.rounds} 輪：選 1 或 2`,
        `🗳️ Round ${view.round}/${view.rounds}: pick 1 or 2`,
      ),
    )
    .line(
      t(
        '多數的一方每人得 1 分；平手時幸運數字勝出。',
        'Everyone on the majority side scores 1; a tie goes to the lucky number.',
      ),
    )
    .line(t('（也可以直接輸入 1 或 2）', '(You can also type 1 or 2.)'));
  if (view.myVote !== null) {
    b.line(
      t(
        `你目前選：${view.myVote}（大家投完前都可以改）`,
        `Your pick: ${view.myVote} (you can change it until everyone has picked)`,
      ),
    );
  }
  const buttons: UiButton[] = p.options.map((o) => ({
    label: view.myVote === Number(o.arg) ? `${o.arg} ✓` : o.arg,
    option: o.arg,
  }));
  return b.build({buttons: [buttons]});
}

function announce(before: ToyView, after: ToyView, ctx: RenderContext): UiMessage[] {
  const t = pick(ctx.lang);
  const out: UiMessage[] = [];
  for (const round of after.history.slice(before.history.length)) {
    out.push({text: [resultHeadline(round, ctx), ...roundLines(round, ctx)].join('\n')});
  }
  if (after.over && !before.over) {
    const winners = after.winners ?? [];
    const best = Math.max(0, ...after.scores);
    out.push({
      text: t(
        `🏆 遊戲結束！贏家：${names(winners, ctx)}（${best} 分）`,
        `🏆 Game over! ${winners.length > 1 ? 'Winners' : 'Winner'}: ${names(winners, ctx)} (${best} pt)`,
      ),
      onCard: true,
    });
  }
  return out;
}

function result(view: ToyView, ctx: RenderContext): GameResult {
  const t = pick(ctx.lang);
  const best = Math.max(0, ...view.scores);
  return {
    title: t(`🏆 遊戲結束｜最高 ${best} 分`, `🏆 Game over | best: ${best}`),
    table: ctx.seats.map(
      ({seat}) =>
        `${cardSeat(seat, ctx)} ${view.scores[seat - 1] ?? 0}${view.winners?.includes(seat) ? ' 🏆' : ''}`,
    ),
  };
}

/** The visible lines are the same for every role (S4); only the spoilered span differs. */
function roleCard(view: ToyView, ctx: RenderContext): UiMessage {
  const t = pick(ctx.lang);
  return new TextBuilder()
    .line(t('🎭 你的身分（點一下顯示）：', '🎭 Your role (tap to reveal):'))
    .spoiler(roleText(view, ctx.lang))
    .line()
    .line(t('平手時，幸運數字勝出。', 'A tie goes to the lucky number.'))
    .build({protect: true, silent: true});
}

function roleText(view: ToyView, lang: Lang): string {
  const t = pick(lang);
  return view.myRole === 'oracle'
    ? t(`先知：幸運數字是 ${view.lucky}`, `Oracle: the lucky number is ${view.lucky}`)
    : t('村民：你不知道幸運數字', "Villager: you don't know the lucky number");
}

/** One line per revealed round. */
function historyLines(view: ToyView, ctx: RenderContext): string[] {
  const t = pick(ctx.lang);
  return view.history.map((round) => {
    const head = round.tie
      ? t(
          `第 ${round.round} 輪：平手 → ${round.winner} 勝出`,
          `Round ${round.round}: tie → ${round.winner}`,
        )
      : t(
          `第 ${round.round} 輪：${round.winner} 勝出`,
          `Round ${round.round}: ${round.winner} wins`,
        );
    const lines = roundLines(round, ctx);
    return ctx.lang === 'en' ? `${head} (${lines.join('; ')})` : `${head}（${lines.join('；')}）`;
  });
}

function history(view: ToyView, ctx: RenderContext): UiMessage[] {
  const t = pick(ctx.lang);
  const rounds = historyLines(view, ctx);
  return [
    {
      text: [
        t('📜 紀錄', '📜 Record'),
        ...(rounds.length > 0 ? rounds : [t('還沒有結果', 'Nothing yet')]),
      ].join('\n'),
      silent: true,
    },
  ];
}

function summary(view: ToyView, ctx: RenderContext): UiMessage[] {
  const t = pick(ctx.lang);
  const b = new TextBuilder().line(t('📜 復盤', '📜 Review'));
  b.line(
    view.oracle !== null
      ? t(
          `先知：${seatLabel(view.oracle, ctx)}｜幸運數字：${view.lucky}`,
          `Oracle: ${seatLabel(view.oracle, ctx)} | lucky number: ${view.lucky}`,
        )
      : t(
          `本局沒有先知｜幸運數字：${view.lucky}`,
          `No oracle this game | lucky number: ${view.lucky}`,
        ),
  );
  for (const line of historyLines(view, ctx)) b.line(line);
  b.line(
    t('得分：', 'Scores: ') +
      ctx.seats
        .map((s) => `${seatLabel(s.seat, ctx)} ${view.scores[s.seat - 1] ?? 0}`)
        .join(ctx.lang === 'en' ? ', ' : '｜'),
  );
  return [b.build({silent: true})];
}

function rules(lang: Lang): string {
  return pick(lang)(
    '🧪 多數決（測試用）\n' +
      '開發用的小遊戲，用來測試牌桌和遊戲框架；正式版不會出現。\n' +
      '• 每一輪，每個人祕密選 1 或 2。\n' +
      '• 全部選完（或時間到）一起公布：多數的一方每人得 1 分。\n' +
      '• 平手時「幸運數字」勝出。開局時會抽出幸運數字，只有「先知」（設定開啟時，隨機一人）知道。\n' +
      '• 打完設定的輪數，分數最高的人獲勝，可以同時有好幾位贏家。\n' +
      '• 按按鈕或直接輸入 1、2 都可以；公布前都能改。',
    '🧪 Majority (for testing)\n' +
      'A tiny dev-only game for testing tables and the game framework; real players never see it.\n' +
      '• Each round, everyone secretly picks 1 or 2.\n' +
      '• When everyone has picked (or time is up), the picks are revealed: everyone on the majority side scores 1.\n' +
      '• A tie goes to the lucky number, drawn at the start and known only to the oracle (one random player, when ' +
      'the setting is on).\n' +
      '• After the last round, the highest score wins; there can be several winners.\n' +
      '• Tap a button or type 1 or 2; you can change your pick until the reveal.',
  );
}

export const toyUi: GameUi<ToyView, ToyAction> = {
  name: (lang) => pick(lang)('多數決（測試）', 'Majority (test)'),
  icon: ICON,
  board,
  card,
  prompt,
  announce,
  roleCard,
  peek: (view, ctx) => pick(ctx.lang)('你是', 'You are: ') + roleText(view, ctx.lang),
  result,
  summary,
  history,
  rules,
  settingLabel: (key, lang) => {
    const t = pick(lang);
    if (key === 'rounds') return t('輪數', 'Rounds');
    if (key === 'oracle') return t('先知', 'Oracle');
    if (key === 'voteSeconds') return t('投票時限', 'Vote timer');
    return key;
  },
  settingValue: (key, value, lang) => {
    const t = pick(lang);
    if (key === 'rounds') return t(`${String(value)} 輪`, `${String(value)}`);
    if (key === 'oracle') return value ? t('開', 'on') : t('關', 'off');
    if (key === 'voteSeconds') {
      return value === 0 ? t('無', 'off') : t(`${String(value)} 秒`, `${String(value)} s`);
    }
    return String(value);
  },
  issue: (issue: Issue, lang) => {
    const t = pick(lang);
    if (issue.code === 'oracle_needs_3') {
      return t('先知需要至少 3 位玩家', 'The oracle needs at least 3 players');
    }
    return issue.code;
  },
  rejection: (rejection: Rejection, lang) => {
    const t = pick(lang);
    switch (rejection.rejected) {
      case 'game_over':
        return t('遊戲已經結束了', 'The game is over');
      case 'not_a_seat':
        return t('你不在這局遊戲裡', "You're not in this game");
      case 'bad_choice':
        return t('只能選 1 或 2', 'Pick 1 or 2');
      default:
        return t('現在不能這樣做', "You can't do that now");
    }
  },
  ack: (action, lang) =>
    action.type === 'vote' ? pick(lang)('✅ 已投票', '✅ Picked') : pick(lang)('✅', '✅'),
};
