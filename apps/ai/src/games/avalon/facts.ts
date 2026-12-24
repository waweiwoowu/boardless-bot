import type {ActRequest, News} from '@boardless/ai-protocol';
import type {Seat} from '@boardless/engine';
import {evilCount, rolesLine, type AvalonView} from '@boardless/game-avalon';

/**
 * 阿瓦隆 as an LLM reads it (0.2.0's 04 §13): the table's public record — the setup, the quests, every proposal with
 * its votes, what each seat did, the Lady's uses — and what was said, instead of the screens, drawn for a phone.
 *
 * **Nothing in it is the seat's own:** not its role, whom it sees, what the Lady showed it, nor its vote. The model that
 * writes a seat's words reads this and the code's plan (`llm.ts`) and never learns the role, so it can't let it slip;
 * and a prompt is the same length for Merlin and for the Assassin.
 */

/** The seat's view of the request: an 阿瓦隆 request carries an `AvalonView`. */
export const avalonView = (request: Pick<ActRequest, 'view'>): AvalonView =>
  request.view as unknown as AvalonView;

/** One line the seat heard (or said), filed under the quest and the proposal it was heard at. */
export interface Heard {
  round: number;
  attempt: number;
  seat: Seat;
  /** The game's channel: `table`, or `evil` (the evil team, during the assassination). */
  channel: string;
  text: string;
}

/** The lines kept, newest last, and how long one may be in the sheet. */
export const HEARD_KEPT = 60;
export const HEARD_MAX = 120;
/**
 * What a seat about to talk is shown of them: the last lines people said, and fewer of the AI players' (with more, they
 * took up each other's phrases, and every line said the same).
 */
export const HEARD_SHOWN = {people: 12, others: 4} as const;

function shownOf(request: ActRequest, heard: readonly Heard[]): Heard[] {
  const person = (h: Heard): boolean =>
    request.seats.find((s) => s.seat === h.seat)?.kind === 'human';
  const table = heard.filter((h) => h.channel !== 'evil');
  const kept = new Set([
    ...table.filter(person).slice(-HEARD_SHOWN.people),
    ...table.filter((h) => !person(h)).slice(-HEARD_SHOWN.others),
  ]);
  return table.filter((h) => kept.has(h));
}

/** The talk a request brings, filed under the proposal the table is at. */
export function heardOf(view: AvalonView, news: readonly News[]): Heard[] {
  return news.flatMap((n) =>
    n.kind === 'talk'
      ? [
          {
            round: view.round,
            attempt: view.attempt,
            seat: n.from,
            channel: n.channel,
            text: n.text.slice(0, HEARD_MAX),
          },
        ]
      : [],
  );
}

/**
 * What the record holds against a seat, or for it, in words: the reasons the model gives aloud. Without them it wrote
 * "邏輯太跳" and "太刻意" of everyone, and every seat repeated the one before.
 */
export function recordOf(
  view: AvalonView,
  seat: Seat,
  side: 'against' | 'for',
  lang: 'zh' | 'en',
): string[] {
  const t = (a: string, b: string): string => (lang === 'zh' ? a : b);
  const out: string[] = [];
  for (const q of view.quests) {
    if (q.success === (side === 'against')) continue;
    const p = view.proposals.findLast((x) => x.round === q.round);
    const on = q.team.includes(seat);
    if (on) {
      out.push(
        q.success
          ? t(`在成功的任務 ${q.round} 上`, `was on quest ${q.round}, which succeeded`)
          : t(`在失敗的任務 ${q.round} 上`, `was on quest ${q.round}, which failed`),
      );
    }
    if (p?.leader === seat && !q.success) {
      out.push(
        t(`任務 ${q.round} 失敗的隊伍是他派的`, `sent the team that failed quest ${q.round}`),
      );
    }
  }
  for (const q of view.quests) {
    const p = view.proposals.findLast((x) => x.round === q.round);
    const vote = p?.votes?.[seat - 1];
    if (vote === null || vote === undefined || (p && p.attempt >= 5)) continue;
    if (side === 'against' ? q.success === vote : q.success !== vote) continue;
    out.push(
      vote
        ? t(
            `贊成過${q.success ? '成功' : '失敗'}的任務 ${q.round} 那一隊`,
            `approved the team of quest ${q.round}, which ${q.success ? 'succeeded' : 'failed'}`,
          )
        : t(
            `反對過${q.success ? '成功' : '失敗'}的任務 ${q.round} 那一隊`,
            `rejected the team of quest ${q.round}, which ${q.success ? 'succeeded' : 'failed'}`,
          ),
    );
  }
  return out.slice(0, 3);
}

export function factSheet(
  request: ActRequest,
  heard: readonly Heard[],
  opts: {whole?: boolean} = {},
): string {
  const view = avalonView(request);
  const zh = request.game.lang === 'zh';
  const t = (a: string, b: string): string => (zh ? a : b);
  const list = (items: readonly string[]): string => items.join(t('、', ', '));
  const me = request.seat;
  const num = (seat: Seat): string => t(`${seat} 號`, `#${seat}`);
  /** Seats by their numbers: `1、4、6 號`, `#1, #4, #6`. */
  const nums = (seats: readonly Seat[]): string =>
    seats.length === 0
      ? t('沒有人', 'nobody')
      : zh
        ? `${seats.join('、')} 號`
        : seats.map((s) => `#${s}`).join(', ');
  const all = Array.from({length: view.players}, (_, i) => i + 1);
  const evil = evilCount(view.players);
  const lines: string[] = [];

  lines.push(
    t('【本局】', '[This table] ') +
      [
        t(
          `${view.players} 人：${rolesLine(view.inPlay, 'zh')}（好人 ${view.players - evil} 個、壞人 ${evil} 個）`,
          `${view.players} players: ${rolesLine(view.inPlay, 'en')} (${view.players - evil} good, ${evil} evil)`,
        ),
        t(
          `五個任務的人數：${view.sizes.join('、')}`,
          `team sizes, quest 1 to 5: ${view.sizes.join(', ')}`,
        ),
        ...(view.twoFails === null
          ? []
          : [
              t(
                `第 ${view.twoFails} 個任務要兩張失敗才算失敗`,
                `quest ${view.twoFails} fails only with two Fails`,
              ),
            ]),
        view.fifthRejection === 'evil_wins'
          ? t(
              '同一個任務連續五次提案被否決，壞人直接贏',
              'five rejected proposals in a row on one quest: evil wins',
            )
          : t(
              '同一個任務的第五次提案不用投票，直接出任務',
              "a quest's fifth proposal goes without a vote",
            ),
      ].join(t('；', '; ')) +
      t('。', '.'),
  );
  lines.push(
    t('【玩家】', '[Players] ') +
      list(
        all.map((seat) => {
          const name = request.seats.find((s) => s.seat === seat)?.name ?? '';
          return `${num(seat)} ${name}${seat === me ? t('（你）', ' (you)') : ''}`;
        }),
      ),
  );

  // The quests, then every proposal in order with its votes.
  const wins = view.quests.filter((q) => q.success).length;
  if (view.quests.length > 0) {
    lines.push(
      t(
        `【任務】好人 ${wins} 勝、壞人 ${view.quests.length - wins} 勝`,
        `[Quests] good ${wins}, evil ${view.quests.length - wins}`,
      ),
    );
    for (const q of view.quests) {
      const cards = t(`${q.fails} 張失敗`, `${q.fails} Fail${q.fails === 1 ? '' : 's'}`);
      const how = q.success
        ? t('成功', 'succeeded') + (q.fails > 0 ? t(`（有 ${cards}）`, ` (with ${cards})`) : '')
        : t(`失敗（${cards}）`, `failed (${cards})`);
      lines.push(
        t(
          `  任務 ${q.round}：${nums(q.team)} → ${how}`,
          `  quest ${q.round}: ${nums(q.team)}: ${how}`,
        ),
      );
    }
  }
  // The one being voted on is the plan's to tell.
  const settled = view.proposals.filter((p) => p.approved !== null);
  if (settled.length > 0) {
    lines.push(t('【提案和投票】', '[Proposals and votes]'));
    for (const p of settled) {
      const by = (approve: boolean): Seat[] => all.filter((s) => p.votes?.[s - 1] === approve);
      const votes = p.votes
        ? t(
            `贊成 ${nums(by(true))}；反對 ${nums(by(false))} → ${p.approved ? '通過' : '否決'}`,
            `approved by ${nums(by(true))}; rejected by ${nums(by(false))}: ${p.approved ? 'passed' : 'rejected'}`,
          )
        : t('不用投票，直接出任務', 'went without a vote');
      lines.push(
        t(
          `  任務 ${p.round} 第 ${p.attempt} 次：隊長 ${num(p.leader)}派 ${nums(p.team)}；${votes}`,
          `  quest ${p.round}, proposal ${p.attempt}: leader ${num(p.leader)} sent ${nums(p.team)}; ${votes}`,
        ),
      );
    }
  }
  // What each seat did, counted: the model miscounts it from the lists.
  if (view.quests.length > 0) {
    lines.push(t('【每個人的紀錄】', '[Each player so far]'));
    const failed = view.quests.filter((q) => !q.success);
    for (const seat of all) {
      const on = view.quests.filter((q) => q.team.includes(seat));
      const quests =
        on.length === 0
          ? t('還沒出過任務', 'on no quest yet')
          : list(
              on.map((q) =>
                t(
                  `任務 ${q.round} ${q.success ? '成功' : '失敗'}`,
                  `quest ${q.round} ${q.success ? 'succeeded' : 'failed'}`,
                ),
              ),
            );
      // The team that went on a failed quest: who let it go.
      const votes = failed.flatMap((q) => {
        const p = view.proposals.findLast((x) => x.round === q.round);
        const vote = p?.votes?.[seat - 1];
        return vote === null || vote === undefined
          ? []
          : [
              t(
                `對失敗的任務 ${q.round} 投${vote ? '贊成' : '反對'}`,
                `${vote ? 'approved' : 'rejected'} the team of failed quest ${q.round}`,
              ),
            ];
      });
      lines.push(
        `  ${num(seat)}${seat === me ? t('（你）', ' (you)') : ''}${t('：', ': ')}${[quests, ...votes].join(t('；', '; '))}`,
      );
    }
  }
  const uses = (view.lady?.uses ?? []).filter((u) => u.target !== null);
  if (view.lady) {
    lines.push(
      t('【湖中女神】', '[The Lady of the Lake] ') +
        [
          t(`現在在 ${num(view.lady.holder)}手上`, `held by ${num(view.lady.holder)}`),
          ...uses.map((u) =>
            t(
              `任務 ${u.round} 後 ${num(u.holder)}看了 ${num(u.target!)}（結果只有 ${num(u.holder)}知道）`,
              `after quest ${u.round} ${num(u.holder)} examined ${num(u.target!)} (only ${num(u.holder)} saw the result)`,
            ),
          ),
        ].join(t('；', '; ')),
    );
  }
  if (view.departed.length > 0) {
    lines.push(t(`【離開的人】${nums(view.departed)}`, `[Left the table] ${nums(view.departed)}`));
  }

  // What was said, in the order heard.
  const said = opts.whole ? heard : shownOf(request, heard);
  if (said.length > 0) {
    lines.push(t('【大家說的話】', '[What was said]'));
    let at = '';
    for (const h of said) {
      const when = t(
        `任務 ${h.round} 第 ${h.attempt} 次提案`,
        `quest ${h.round}, proposal ${h.attempt}`,
      );
      if (when !== at) {
        at = when;
        lines.push(when);
      }
      const tag = h.channel === 'evil' ? t('（壞人頻道）', ' (the evil channel)') : '';
      lines.push(
        `  ${num(h.seat)}${h.seat === me ? t('（你）', ' (you)') : ''}${tag}${t('：', ': ')}${h.text}`,
      );
    }
  }
  return lines.join('\n');
}
