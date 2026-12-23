import type {ActRequest, News} from '@boardless/ai-protocol';
import type {Lang} from '@boardless/engine';
import {
  roleName,
  rolesLine,
  TEAM_OF,
  type Kind,
  type RoleId,
  type WerewolfView,
} from '@boardless/game-werewolf';

/**
 * 狼人殺 as an LLM reads it (0.2.0's 04 §13): a fact sheet built from the seat's view and what it heard — its role and
 * what only it knows (the pack, the seer's checks, the witch's potions), the table's rules, who is alive and how the
 * others died, the elections, every vote revealed, the shots, and every speech and last word, day by day — instead of
 * the screens, drawn for a phone. Nothing here that the seat's own view, request and memory don't hold: a night death's
 * cause stays hidden until the end, as the view hides it.
 *
 * Each seat's name is in it once, where it is alive or out; every other line names a seat by its number alone (as
 * 誰是臥底's, since `spy.steady`'s version 2).
 */

/** The seat's view of the request: a 狼人殺 request carries a `WerewolfView`. */
export const werewolfView = (request: Pick<ActRequest, 'view'>): WerewolfView =>
  request.view as unknown as WerewolfView;

/** One line the seat heard (or said), filed under the day it was heard on. */
export interface Heard {
  day: number;
  seat: number;
  /** The game's channel: `speech`, `lastwords`, `wolves` (the pack at night), `dead`. */
  channel: string;
  text: string;
}

/** The lines kept, newest last, and how long one may be in the sheet. */
export const HEARD_KEPT = 80;
export const HEARD_MAX = 200;

/**
 * The talk a request brings, filed under the day the seat heard it on: a night's request carries the day before, as
 * the view's `day` moves at dawn. A last word is filed when its speaker died (the death's day), since a seat without
 * a night task may first hear the day's last words on the next day.
 */
export function heardOf(view: WerewolfView, news: readonly News[]): Heard[] {
  return news.flatMap((n) => {
    if (n.kind !== 'talk') return [];
    const death = view.deaths.find((d) => d.seat === n.from);
    const day =
      n.channel === 'lastwords' && death ? (death.day ?? death.night ?? view.day) : view.day;
    return [{day, seat: n.from, channel: n.channel, text: n.text.slice(0, HEARD_MAX)}];
  });
}

/** What the seat keeps besides the view: its own words and claims, the witch's potions. */
export interface Kept {
  heard: readonly Heard[];
  /** The role it last said it is, if any. */
  claim?: RoleId;
  /** The witch's potions, night by night: whom she saved or poisoned. */
  potions?: ReadonlyArray<{night: number; save?: number; poison?: number}>;
}

const KIND_ZH: Record<Kind, string> = {
  day: '放逐投票',
  pk: '放逐投票的 PK',
  sheriff: '警長投票',
  sheriffPk: '警長投票的 PK',
};
const KIND_EN: Record<Kind, string> = {
  day: 'the exile vote',
  pk: "the exile vote's PK",
  sheriff: 'the sheriff vote',
  sheriffPk: "the sheriff vote's PK",
};

export function factSheet(request: ActRequest, kept: Kept): string {
  const view = werewolfView(request);
  const lang: Lang = request.game.lang;
  const zh = lang === 'zh';
  const t = (a: string, b: string): string => (zh ? a : b);
  const list = (items: readonly string[]): string => items.join(t('、', ', '));
  const name = (seat: number): string =>
    request.seats.find((s) => s.seat === seat)?.name ?? t(`${seat} 號`, `#${seat}`);
  const me = request.seat;
  const you = (seat: number): string => (seat === me ? t('（你）', ' (you)') : '');
  /** A seat with its name: where it is alive or out. */
  const who = (seat: number): string =>
    t(`${seat} 號 ${name(seat)}`, `#${seat} ${name(seat)}`) + you(seat);
  /** A seat by its number: everywhere else. */
  const num = (seat: number): string => t(`${seat} 號`, `#${seat}`) + you(seat);
  const nums = (seats: readonly number[]): string =>
    seats.length === 0 ? t('沒有人', 'nobody') : list(seats.map(num));
  const role = (r: RoleId): string => roleName(r, lang);
  const s = view.settings;

  const lines: string[] = [];

  // Who the seat is, and what only it knows.
  const myRole = view.myRole;
  if (myRole) {
    const team =
      TEAM_OF[myRole] === 'good' ? t('好人陣營', 'the good side') : t('狼人陣營', 'the wolves');
    lines.push(
      t(
        `【你】${me} 號 ${name(me)}。你的身分：${role(myRole)}（${team}）。`,
        `[You] #${me} ${name(me)}. Your role: ${role(myRole)} (${team}).`,
      ),
    );
  }
  if (view.pack) {
    const mates = view.pack.filter((x) => x !== me);
    const living = mates.filter((x) => view.alive[x - 1]);
    lines.push(
      t(
        `【你的狼隊友】${nums(mates)}（還活著：${nums(living)}）。只有你們知道彼此是狼。`,
        `[Your packmates] ${nums(mates)} (alive: ${nums(living)}). Only the pack knows who the wolves are.`,
      ),
    );
  }
  if (view.checks) {
    lines.push(
      t('【你的查驗】', '[Your checks] ') +
        (view.checks.length === 0
          ? t('還沒有。', 'none yet.')
          : list(
              view.checks.map((c) =>
                t(
                  `第 ${c.night} 夜：${c.target} 號是${c.wolf ? '狼人' : '好人'}`,
                  `night ${c.night}: #${c.target} is ${c.wolf ? 'a werewolf' : 'good'}`,
                ),
              ),
            ) + t('。', '.')),
    );
  }
  if (view.potions) {
    const used = (kept.potions ?? []).map((p) =>
      p.save !== undefined
        ? t(`第 ${p.night} 夜救了 ${p.save} 號`, `night ${p.night}: saved #${p.save}`)
        : t(`第 ${p.night} 夜毒了 ${p.poison} 號`, `night ${p.night}: poisoned #${p.poison}`),
    );
    lines.push(
      t(
        `【你的藥】解藥${view.potions.antidote ? '還在' : '用掉了'}、毒藥${view.potions.poison ? '還在' : '用掉了'}`,
        `[Your potions] the antidote ${view.potions.antidote ? 'unused' : 'used'}, the poison ${view.potions.poison ? 'unused' : 'used'}`,
      ) +
        (used.length > 0 ? t(`（${list(used)}）`, ` (${list(used)})`) : '') +
        t('。', '.'),
    );
  }
  if (view.guardLast !== null) {
    lines.push(
      t(
        `【你的守護】昨晚守了 ${view.guardLast} 號：今晚不能再守他。`,
        `[Your guard] last night you guarded #${view.guardLast}: not again tonight.`,
      ),
    );
  }
  if (kept.claim) {
    lines.push(
      t(
        `【你對外的說法】你說過自己是${role(kept.claim)}：前後要一致。`,
        `[What you told the table] you said you are the ${role(kept.claim)}: stay consistent.`,
      ),
    );
  }

  // The table.
  const rules = [
    t(
      `${view.players} 人：${rolesLine(view.inPlay, lang)}`,
      `${view.players} players: ${rolesLine(view.inPlay, lang)}`,
    ),
    s.win === 'sides'
      ? t(
          '屠邊：狼人殺光所有神職或所有平民就贏，好人讓所有狼人出局就贏',
          'the wolves win once every god or every villager is dead; the good side once every wolf is',
        )
      : t(
          '屠城：狼人殺光所有好人才贏，好人讓所有狼人出局就贏',
          'the wolves win once every good player is dead; the good side once every wolf is',
        ),
    ...(s.sheriff
      ? [
          t(
            '有警長：第一天先選，放逐投票時警長算 1.5 票，死時交出或撕掉警徽',
            'a sheriff, elected on the first day: their exile vote counts 1.5, and they pass or tear the badge at death',
          ),
        ]
      : []),
    s.witchSelfSave === 'never'
      ? t('女巫不能自救', 'the witch may never save herself')
      : s.witchSelfSave === 'always'
        ? t('女巫可以自救', 'the witch may save herself')
        : t('女巫只有第一夜能自救', 'the witch may save herself on the first night only'),
    s.lastWords === 'always'
      ? t('夜裡死的人有遺言', 'night deaths get last words')
      : s.lastWords === 'never'
        ? t('夜裡死的人沒有遺言', 'night deaths get no last words')
        : t('只有第一夜死的人有遺言', 'only the first night’s dead get last words'),
    t('被放逐的人有遺言', 'the exiled get last words'),
    ...(s.boom ? [t('狼人白天可以自爆', 'a werewolf may self-destruct by day')] : []),
  ];
  lines.push(t('【本局】', '[This table] ') + rules.join(t('；', '; ')) + t('。', '.'));

  lines.push(t('【現在】', '[Now] ') + now(view, me, lang));

  const alive = view.alive.flatMap((a, i) => (a ? [i + 1] : []));
  lines.push(
    t(`【還活著：${alive.length} 人】`, `[Alive: ${alive.length}] `) + list(alive.map(who)),
  );
  if (view.sheriff !== null) {
    lines.push(t(`【警長】${num(view.sheriff)}`, `[The sheriff] ${num(view.sheriff)}`));
  }
  if (view.deaths.length > 0) {
    lines.push(t('【出局】', '[Out]'));
    for (const d of view.deaths)
      lines.push(`  ${who(d.seat)}${t('：', ': ')}${death(view, d, lang)}`);
  }
  if (view.idiot !== null) {
    lines.push(
      t(
        `【白痴】${num(view.idiot)}被放逐時翻牌，是白痴：還活著，但不能投票`,
        `[The idiot] ${num(view.idiot)} showed the idiot's card when exiled: alive, without a vote`,
      ),
    );
  }

  // The elections and every vote revealed, in order.
  for (const e of view.elections) {
    const result =
      e.sheriff !== null
        ? t(`${num(e.sheriff)}當選`, `${num(e.sheriff)} elected`)
        : e.why === 'deferred'
          ? t('延到下一天', 'put off to the next day')
          : t('沒有人當選，警徽流失', 'nobody elected: the badge is lost');
    lines.push(
      t(
        `【第 ${e.day} 天警長競選】上警：${nums(e.ran)}；退水：${nums(e.withdrawn)}；${result}`,
        `[Day ${e.day}'s sheriff election] ran: ${nums(e.ran)}; withdrew: ${nums(e.withdrawn)}; ${result}`,
      ),
    );
  }
  if (view.reveals.length > 0) {
    lines.push(t('【投票】', '[Votes]'));
    for (const r of view.reveals) {
      const ballots = r.voters.map((voter) => {
        const choice = r.ballots[voter - 1];
        if (choice === null || choice === undefined)
          return t(`${voter} 號沒投`, `#${voter} didn't vote`);
        return choice === 0
          ? t(`${voter} 號棄票`, `#${voter} abstained`)
          : t(`${voter} 號→${choice} 號`, `#${voter}→#${choice}`);
      });
      const exile = r.kind === 'day' || r.kind === 'pk';
      const result = !exile
        ? r.top.length === 1
          ? t(`${num(r.top[0]!)}最多票`, `${num(r.top[0]!)} most votes`)
          : t('平票', 'a tie')
        : r.exiled !== null
          ? r.idiot
            ? t(`${num(r.exiled)}被放逐，翻牌是白痴`, `${num(r.exiled)} exiled, the idiot`)
            : t(`${num(r.exiled)}被放逐`, `${num(r.exiled)} exiled`)
          : r.top.length > 1
            ? t(
                `${r.top.map((x) => `${x} 號`).join('、')}平票`,
                `${r.top.map((x) => `#${x}`).join(', ')} tied`,
              )
            : t('沒有人被放逐', 'nobody exiled');
      const sheriff =
        r.sheriff !== null
          ? t(`（警長 ${r.sheriff} 號 1.5 票）`, ` (the sheriff #${r.sheriff}: 1.5)`)
          : '';
      const kind = zh ? `第 ${r.day} 天${KIND_ZH[r.kind]}` : `Day ${r.day}, ${KIND_EN[r.kind]}`;
      lines.push(`  ${kind}${t('：', ': ')}${list(ballots)} → ${result}${sheriff}`);
    }
  }
  for (const shot of view.shots) {
    lines.push(
      t(
        `【開槍】第 ${shot.day} 天 ${shot.seat} 號亮出${role(shot.role)}，帶走 ${shot.target} 號`,
        `[A shot] day ${shot.day}: #${shot.seat} showed the ${role(shot.role)} and took #${shot.target}`,
      ),
    );
  }
  for (const duel of view.duels) {
    lines.push(
      t(
        `【決鬥】第 ${duel.day} 天騎士 ${duel.seat} 號和 ${duel.target} 號決鬥：${duel.wolf ? `${duel.target} 號是狼人，出局` : `${duel.target} 號不是狼人，騎士出局`}`,
        `[A duel] day ${duel.day}: the knight #${duel.seat} duelled #${duel.target}: ${duel.wolf ? `#${duel.target} was a werewolf, out` : `#${duel.target} was not a werewolf; the knight is out`}`,
      ),
    );
  }
  for (const m of view.log) {
    if (m.type === 'boom') {
      lines.push(
        t(
          `【自爆】第 ${m.day} 天 ${m.seat} 號自爆：是狼人`,
          `[A self-destruct] day ${m.day}: #${m.seat} self-destructed, a werewolf`,
        ),
      );
    } else if (m.type === 'badge') {
      lines.push(
        t(
          m.to > 0
            ? `【警徽】第 ${m.day} 天警長 ${m.seat} 號把警徽交給 ${m.to} 號`
            : `【警徽】第 ${m.day} 天警長 ${m.seat} 號撕掉了警徽`,
          m.to > 0
            ? `[The badge] day ${m.day}: the sheriff #${m.seat} passed the badge to #${m.to}`
            : `[The badge] day ${m.day}: the sheriff #${m.seat} tore the badge`,
        ),
      );
    }
  }

  // Tonight, as the seat knows it.
  if (view.stage === 'night' && view.packPicks) {
    const picks = view.packPicks.map((p) =>
      p.pick === null
        ? t(`${p.seat} 號還沒選`, `#${p.seat} hasn't picked`)
        : t(
            `${p.seat} 號選 ${p.pick === 0 ? '不殺' : `${p.pick} 號`}${p.confirmed ? '（確定）' : ''}`,
            `#${p.seat} picks ${p.pick === 0 ? 'nobody' : `#${p.pick}`}${p.confirmed ? ' (confirmed)' : ''}`,
          ),
    );
    lines.push(t('【今晚狼隊的刀】', "[The pack's picks tonight] ") + list(picks));
  }
  if (view.stage === 'night' && view.witchTurn && view.kill !== null) {
    lines.push(
      view.kill === 0
        ? t('【今晚】狼人沒有殺人。', '[Tonight] the wolves killed nobody.')
        : t(
            `【今晚】狼人殺了 ${num(view.kill)}。`,
            `[Tonight] the wolves killed ${num(view.kill)}.`,
          ),
    );
  }

  // What was said, day by day, in the order heard.
  if (kept.heard.length > 0) {
    lines.push(t('【發言】', '[What was said]'));
    let day = -1;
    for (const h of kept.heard) {
      if (h.day !== day) {
        day = h.day;
        lines.push(t(`第 ${day} 天`, `Day ${day}`));
      }
      const tag =
        h.channel === 'lastwords'
          ? t('（遺言）', ' (last words)')
          : h.channel === 'wolves'
            ? t('（狼隊夜聊）', ' (the pack, at night)')
            : h.channel === 'dead'
              ? t('（死者聊天）', ' (the dead)')
              : '';
      lines.push(`  ${num(h.seat)}${tag}${t('：', ': ')}${h.text}`);
    }
  }
  return lines.join('\n');
}

/** How a seat left the game, as the viewer may know it: a night death's cause only once the game is over. */
function death(view: WerewolfView, d: WerewolfView['deaths'][number], lang: Lang): string {
  const zh = lang === 'zh';
  const t = (a: string, b: string): string => (zh ? a : b);
  if (d.night !== null && d.cause === null) {
    return t(
      `第 ${d.night} 夜死亡（夜裡怎麼死的，遊戲結束才公布）`,
      `died in night ${d.night} (how, nobody is told until the end)`,
    );
  }
  const when = d.day ?? d.night ?? view.day;
  switch (d.cause) {
    case 'wolves':
      return t(`第 ${when} 夜被狼人殺死`, `killed by the wolves in night ${when}`);
    case 'poison':
      return t(`第 ${when} 夜被女巫毒死`, `poisoned by the witch in night ${when}`);
    case 'exile':
      return t(`第 ${when} 天被放逐`, `exiled on day ${when}`);
    case 'shot':
      return t(`第 ${when} 天被開槍帶走`, `shot on day ${when}`);
    case 'boom':
      return t(`第 ${when} 天自爆`, `self-destructed on day ${when}`);
    case 'take':
      return t(`第 ${when} 天被白狼王帶走`, `taken by the white wolf king on day ${when}`);
    case 'duel':
      return t(`第 ${when} 天死於決鬥`, `died in a duel on day ${when}`);
    case 'left':
      return t(`第 ${when} 天離開了`, `left on day ${when}`);
    default:
      return t(`第 ${when} 天出局`, `out on day ${when}`);
  }
}

/** Where the game is, in a line. */
function now(view: WerewolfView, me: number, lang: Lang): string {
  const zh = lang === 'zh';
  const t = (a: string, b: string): string => (zh ? a : b);
  switch (view.stage) {
    case 'night':
      return t(`第 ${view.night} 夜。`, `night ${view.night}.`);
    case 'enlist':
      return t(
        `第 ${view.day} 天，警長競選：決定要不要上警。昨晚的死訊選完警長才公布。`,
        `day ${view.day}, the sheriff election: who runs. Last night's deaths are told after it.`,
      );
    case 'speech': {
      const sp = view.speeches;
      if (!sp) return t(`第 ${view.day} 天。`, `day ${view.day}.`);
      const speaker =
        sp.speaker === null
          ? ''
          : sp.speaker === me
            ? t('，輪到你', ', your turn')
            : t(`，${sp.speaker} 號在說`, `, #${sp.speaker} speaking`);
      const kind =
        sp.kind === 'sheriff'
          ? t('警長競選發言', "the sheriff candidates' speeches")
          : sp.kind === 'sheriffPk'
            ? t('警長競選的 PK 發言', "the sheriff election's PK speeches")
            : sp.kind === 'pk'
              ? t('放逐投票平票後的 PK 發言', 'the PK speeches after a tied exile vote')
              : t('白天發言', "the day's speeches");
      return t(
        `第 ${sp.day} 天，${kind}（順序：${sp.order.map((x) => `${x} 號`).join('、')}）${speaker}。`,
        `day ${sp.day}, ${kind} (in order: ${sp.order.map((x) => `#${x}`).join(', ')})${speaker}.`,
      );
    }
    case 'vote': {
      const v = view.vote;
      if (!v) return t(`第 ${view.day} 天。`, `day ${view.day}.`);
      return zh
        ? `第 ${v.day} 天，${KIND_ZH[v.kind]}：候選 ${v.candidates.map((x) => `${x} 號`).join('、')}。`
        : `day ${v.day}, ${KIND_EN[v.kind]}: the candidates ${v.candidates.map((x) => `#${x}`).join(', ')}.`;
    }
    case 'death':
      return view.step?.seat === me
        ? t(
            `第 ${view.day} 天：你出局了，這是你的最後一步。`,
            `day ${view.day}: you are out; this is your last step.`,
          )
        : t(
            `第 ${view.day} 天：${view.step?.seat ?? '?'} 號出局。`,
            `day ${view.day}: #${view.step?.seat ?? '?'} is out.`,
          );
    case 'badge':
      return t(
        `第 ${view.day} 天：警長出局，交出警徽。`,
        `day ${view.day}: the sheriff is out and passes the badge.`,
      );
    case 'direction':
      return t(
        `第 ${view.day} 天：警長決定發言順序。`,
        `day ${view.day}: the sheriff picks where the speeches start.`,
      );
    default:
      return t(`第 ${view.day} 天。`, `day ${view.day}.`);
  }
}
