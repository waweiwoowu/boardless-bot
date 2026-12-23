import type {ActRequest, News} from '@boardless/ai-protocol';
import type {Lang} from '@boardless/engine';
import {compositionLine, roleName, type SpyView} from '@boardless/game-spy';

/**
 * 誰是臥底 as an LLM reads it (0.2.0's 04 §13): a fact sheet built from the seat's view and the table's names —
 * the word in 👁, the composition and the house rules, who is still in and who is out (a side only where the view tells
 * it), every description by round, every vote revealed, what the table said — instead of the screens, which repeat
 * the descriptions three times (the board's section, the record, the news). Nothing here that the seat's own view and
 * request don't hold.
 *
 * Each seat's name is in it once, where it is in or out; every other line names a seat by its number alone (since
 * `spy.steady`'s version 2: at eight seats the names were a tenth of the sheet, and the sheet grows each round).
 */

/** The seat's view of the request: a 誰是臥底 request carries a `SpyView`. */
export const spyView = (request: Pick<ActRequest, 'view'>): SpyView =>
  request.view as unknown as SpyView;

/** The table's talk the seat heard, newest last: the last {@link TALK_KEPT} (20 before `spy.steady`'s version 2). */
export const TALK_KEPT = 12;

export function factSheet(request: ActRequest, heard: readonly News[]): string {
  const view = spyView(request);
  const lang: Lang = request.game.lang;
  const zh = lang === 'zh';
  const t = (a: string, b: string): string => (zh ? a : b);
  const name = (seat: number): string =>
    request.seats.find((s) => s.seat === seat)?.name ?? t(`${seat} 號`, `#${seat}`);
  const me = request.seat;
  const you = (seat: number): string => (seat === me ? t('（你）', ' (you)') : '');
  /** A seat with its name: where it is in or out. */
  const who = (seat: number): string =>
    t(`${seat} 號 ${name(seat)}`, `#${seat} ${name(seat)}`) + you(seat);
  /** A seat by its number: everywhere else. */
  const num = (seat: number): string => t(`${seat} 號`, `#${seat}`) + you(seat);
  const kindOf = (round: number, kind: 'round' | 'pk'): string =>
    kind === 'pk'
      ? t(`第 ${round} 輪 PK`, `Round ${round}, PK`)
      : t(`第 ${round} 輪`, `Round ${round}`);

  const lines: string[] = [];
  lines.push(
    t('【你】', '[You] ') +
      who(me).replace(t('（你）', ' (you)'), '') +
      (view.amBlank
        ? t(
            '。你是白板：你沒有詞，別人不知道你是白板。',
            '. You are the blank: you have no word, and nobody knows you are the blank.',
          )
        : t(`。你的詞是「${view.myWord ?? ''}」。`, `. Your word is "${view.myWord ?? ''}".`)),
  );

  const s = view.settings;
  const rules = [
    compositionLine(view.players, view.spies, view.blank, lang),
    s.endAt === 'parity'
      ? t(
          '臥底方人數和平民一樣多時，臥底方贏',
          'the spies win once they are as many as the civilians',
        )
      : t(
          '只剩 3 人時臥底方還有人在，臥底方贏',
          'the spies win if one of them is left when 3 players are left',
        ),
    s.reveal
      ? t('出局的人會公布身分', 'who is out is shown as civilian, spy or blank')
      : t('出局的人不公布身分', 'who is out is not shown'),
    ...(view.blank && s.blankGuess
      ? [
          t(
            '白板被投出時可以猜平民的詞，猜中臥底方直接贏',
            'a blank voted out may guess the civilians’ word, and the spies win if it is right',
          ),
        ]
      : []),
  ];
  lines.push(t('【本局】', '[This table] ') + rules.join(t('；', '; ')) + t('。', '.'));

  const alive = view.alive.flatMap((a, i) => (a ? [i + 1] : []));
  lines.push(
    t(`【還在場：${alive.length} 人】`, `[Still in: ${alive.length}] `) +
      alive.map(who).join(t('、', ', ')),
  );
  if (view.outs.length > 0) {
    lines.push(t('【出局】', '[Out]'));
    for (const o of view.outs) {
      const how =
        o.how === 'left'
          ? t(`第 ${o.round} 輪離開了`, `left in round ${o.round}`)
          : t(`第 ${o.round} 輪被投出`, `voted out in round ${o.round}`);
      const role =
        o.role === null
          ? t('，身分沒有公布', ', side not shown')
          : t(`，是${roleName(o.role, lang)}`, `, a ${roleName(o.role, lang)}`);
      lines.push(`  ${who(o.seat)}${t('：', ': ')}${how}${role}`);
    }
  }
  if (view.spiesLeft !== null) {
    lines.push(
      t(`【臥底方還剩】${view.spiesLeft} 人`, `[The spies' side still in] ${view.spiesLeft}`),
    );
  }

  // The descriptions, round by round, in the order they were given.
  if (view.descriptions.length > 0) {
    lines.push(t('【描述】', '[Descriptions]'));
    let group = '';
    for (const d of view.descriptions) {
      const heading = kindOf(d.round, d.kind);
      if (heading !== group) {
        group = heading;
        lines.push(heading);
      }
      const said =
        d.text === null ? t('（沒有描述）', '(no description)') : t(`「${d.text}」`, `"${d.text}"`);
      lines.push(`  ${num(d.seat)}${t('：', ': ')}${said}`);
    }
  }

  // Every vote revealed: who voted for whom, and what came of it.
  if (view.reveals.length > 0) {
    lines.push(t('【投票】', '[Votes]'));
    for (const r of view.reveals) {
      const ballots = r.voters.map((voter) => {
        const choice = r.ballots[voter - 1];
        if (choice === null || choice === undefined) {
          return t(`${voter} 號沒投`, `#${voter} didn't vote`);
        }
        return choice === 0
          ? t(`${voter} 號棄票`, `#${voter} abstained`)
          : t(`${voter} 號→${choice} 號`, `#${voter}→#${choice}`);
      });
      const result =
        r.out !== null
          ? t(`${num(r.out)}出局`, `${num(r.out)} out`)
          : r.top.length > 1 && r.kind === 'round'
            ? t(
                `${r.top.map((x) => `${x} 號`).join('、')}平票，PK`,
                `${r.top.map((x) => `#${x}`).join(', ')} tied: a PK`,
              )
            : t('沒有人出局', 'nobody out');
      lines.push(
        `${kindOf(r.round, r.kind)}${t('：', ': ')}${ballots.join(t('、', ', '))}${t(' → ', ' → ')}${result}`,
      );
    }
  }

  if (view.guess) {
    const g = view.guess;
    lines.push(
      t(
        `【白板猜詞】${num(g.seat)}猜「${g.text ?? ''}」，${g.right ? '猜中了' : '沒猜中'}`,
        `[The blank's guess] ${num(g.seat)} guessed "${g.text ?? ''}": ${g.right ? 'right' : 'wrong'}`,
      ),
    );
  }

  const talk = heard
    .filter((n): n is Extract<News, {kind: 'talk'}> => n.kind === 'talk')
    .slice(-TALK_KEPT);
  if (talk.length > 0) {
    lines.push(t('【桌上的聊天】', '[Table talk]'));
    for (const n of talk) lines.push(`  ${num(n.from)}${t('：', ': ')}${n.text}`);
  }
  return lines.join('\n');
}
