import type {GameRegistry, Lang, UiMessage} from '@boardless/engine';
import {categoryName, difficultyName} from '@boardless/game-spy';
import type {AiPlayers} from '../ai/players.js';
import type {Backups} from './backup.js';
import type {Answer, Caller} from '../app/caller.js';
import {errorText, type Log} from '../log.js';
import type {Store} from '../store/database.js';
import type {ProfileResultRow} from '../store/stats.js';
import type {TableRow} from '../store/tables.js';
import {displayName} from '../store/users.js';
import type {TableService} from '../tables/service.js';
import {encodeCallback, type CallbackData} from '../transport/callback.js';
import type {Outbox} from '../transport/outbox.js';
import type {EndpointHealth} from '@boardless/llm';
import type {WordLlm, WordPool} from '../words/pool.js';

export interface AdminOptions {
  store: Store;
  games: GameRegistry;
  tables: TableService;
  outbox: Outbox;
  /** Absent where the process takes no backups (most tests). */
  backups?: Backups | undefined;
  log: Log;
  now: () => number;
  /** What /admin says it runs: "0.1.0+3f1c2ab (prod)". */
  build: string;
  startedAt: number;
  /** `TZ`, for the times it shows. */
  tz: string;
  backupKeepDays: number;
  /** 誰是臥底's word generator (6b): its LLMs and pool, when the process has them. */
  wordLlm?: WordLlm | undefined;
  pool?: WordPool | undefined;
  /** AI players (N6b), when the process has an AI service: their switch, and what `/admin` says of them. */
  ai?: AiPlayers | undefined;
}

/** How long `/admin` waits for the word generator's servers to say whether they answer. */
const PROBE_WAIT_MS = 5_000;

const pick =
  (lang: Lang) =>
  (zh: string, en: string): string =>
    lang === 'en' ? en : zh;

/** "2 小時 5 分" / "2 h 5 min". */
function span(ms: number, lang: Lang): string {
  const t = pick(lang);
  const minutes = Math.floor(ms / 60_000);
  if (minutes < 60) return t(`${minutes} 分`, `${minutes} min`);
  const hours = Math.floor(minutes / 60);
  if (hours < 48) return t(`${hours} 小時 ${minutes % 60} 分`, `${hours} h ${minutes % 60} min`);
  return t(`${Math.floor(hours / 24)} 天`, `${Math.floor(hours / 24)} days`);
}

/**
 * The owner's `/admin` (03 §10, 04 §2): what the bot is doing — its build, the open tables, the outbox, the backups —
 * and the owner's levers: end a stuck table, pause new tables and games before a deploy (maintenance mode), take a
 * backup now, switch AI players off (Q70) — and each AI profile's results by role (Q71). Owner only: for anyone else `/admin` answers like an unknown command and its buttons have expired.
 */
export class Admin {
  constructor(private readonly o: AdminOptions) {}

  /** `/admin [end <code> | pause | resume | backup | ai [on|off]]`. */
  command(caller: Caller, args: readonly string[]): void {
    const t = pick(caller.lang);
    const [sub, arg] = args;
    switch (sub) {
      case undefined:
        // The servers are asked first (5 s at most), so the words section says what they do now (6b).
        return void this.probed().then(() =>
          this.o.outbox.send(caller.user.telegram_id, this.overview(caller.lang)),
        );
      case 'end': {
        const code = (arg ?? '').normalize('NFKC').trim();
        if (!code)
          return this.reply(caller, t('用法：/admin end 桌號', 'Usage: /admin end <code>'));
        const closed = this.o.tables.adminClose(code, caller.user.telegram_id);
        return this.reply(
          caller,
          closed
            ? t(`🛠️ 已結束牌桌 ${code}。`, `🛠️ Table ${code} is closed.`)
            : t(`找不到進行中的牌桌 ${code}。`, `No open table ${code}.`),
        );
      }
      case 'pause':
      case 'resume':
        this.pause(caller, sub === 'pause');
        return this.reply(caller, this.pausedLine(caller.lang));
      case 'backup':
        return this.backup(caller);
      case 'ai': {
        const word = (arg ?? '').normalize('NFKC').trim().toLowerCase();
        if (!this.o.ai) return this.reply(caller, this.aiLines(caller.lang)[0]!);
        if (word === 'on' || word === 'off') this.switchAi(caller, word === 'on');
        else if (word !== '') return this.reply(caller, this.usage(caller.lang));
        return this.reply(caller, this.aiLines(caller.lang)[0]!);
      }
      default:
        return this.reply(caller, this.usage(caller.lang));
    }
  }

  /** The overview's buttons (`ad:0:0:<verb>`): the owner only; the overview is edited in place. */
  press(caller: Caller, cb: CallbackData, messageId?: number): Answer {
    if (!caller.owner)
      return {text: pick(caller.lang)('這個按鈕已過期', 'This button has expired.')};
    switch (cb.arg) {
      case 'pause':
      case 'resume':
        this.pause(caller, cb.arg === 'pause');
        break;
      case 'backup':
        this.backup(caller);
        break;
      case 'aion':
      case 'aioff':
        if (!this.o.ai)
          return {text: pick(caller.lang)('這個按鈕已過期', 'This button has expired.')};
        this.switchAi(caller, cb.arg === 'aion');
        break;
      case 'refresh':
        break;
      default:
        return {text: pick(caller.lang)('這個按鈕已過期', 'This button has expired.')};
    }
    if (messageId !== undefined) {
      const id = messageId;
      void this.probed().then(() =>
        this.o.outbox.edit(caller.user.telegram_id, id, this.overview(caller.lang)),
      );
    }
    return {};
  }

  /** The word generator's servers asked whether they answer (`probe`), waited for 5 s at most; at once without them. */
  private probed(): Promise<void> {
    const probing = this.o.wordLlm?.probe?.();
    if (!probing) return Promise.resolve();
    return Promise.race([
      probing,
      new Promise<void>((resolve) => setTimeout(resolve, PROBE_WAIT_MS).unref()),
    ]);
  }

  private pause(caller: Caller, on: boolean): void {
    if (this.o.tables.isPaused() === on) return;
    this.o.tables.setPaused(on);
    this.o.store.audit.record(
      {action: on ? 'maintenance_on' : 'maintenance_off', telegramId: caller.user.telegram_id},
      this.o.now(),
    );
    this.o.log(`[admin] maintenance ${on ? 'on' : 'off'}`);
  }

  /** AI players on or off (Q70), audited; in memory, like maintenance mode. */
  private switchAi(caller: Caller, on: boolean): void {
    const ai = this.o.ai;
    if (!ai || ai.enabled === on) return;
    ai.setEnabled(on);
    this.o.store.audit.record(
      {action: on ? 'ai_on' : 'ai_off', telegramId: caller.user.telegram_id},
      this.o.now(),
    );
    this.o.log(`[admin] AI players ${on ? 'on' : 'off'}`);
  }

  /** A backup now; the owner hears when it is done (it runs beside the bot, off the update loop). */
  private backup(caller: Caller): void {
    const t = pick(caller.lang);
    const {backups} = this.o;
    if (!backups) return this.reply(caller, t('這裡不做備份。', 'This process takes no backups.'));
    backups
      .run(this.o.now())
      .then(({file}) =>
        this.reply(
          caller,
          t(
            `💾 備份好了：${file.name}（共 ${backups.list().length} 份）`,
            `💾 Backed up: ${file.name} (${backups.list().length} kept)`,
          ),
        ),
      )
      .catch((err: unknown) => {
        this.o.log(`[backup] failed: ${errorText(err)}`);
        this.reply(
          caller,
          t(`備份失敗：${errorText(err)}`, `The backup failed: ${errorText(err)}`),
        );
      });
  }

  private overview(lang: Lang): UiMessage {
    const t = pick(lang);
    const {store, games} = this.o;
    const now = this.o.now();
    const open = store.tables.open();
    const status = (s: TableRow['status']) =>
      s === 'playing'
        ? t('遊戲中', 'playing')
        : s === 'finished'
          ? t('局間', 'between games')
          : t('大廳', 'lobby');
    const lines = [
      t(`🛠️ 管理｜boardless ${this.o.build}`, `🛠️ Admin | boardless ${this.o.build}`),
      t(`已運行 ${span(now - this.o.startedAt, 'zh')}`, `Up ${span(now - this.o.startedAt, 'en')}`),
      '',
      t(
        `牌桌 ${open.length} 張（遊戲中 ${open.filter((x) => x.status === 'playing').length}）${open.length ? '：' : ''}`,
        `${open.length} open table(s) (${open.filter((x) => x.status === 'playing').length} playing)${open.length ? ':' : ''}`,
      ),
    ];
    for (const table of open) {
      const game = games.get(table.game_type);
      const host = store.users.get(table.host_user_id);
      lines.push(
        ` ${table.code} ${game ? `${game.ui.icon} ${game.ui.name(lang)}` : table.game_type}` +
          t('｜', ' | ') +
          status(table.status) +
          t('｜', ' | ') +
          t(
            `${store.seats.list(table.id).length} 人`,
            `${store.seats.list(table.id).length} seated`,
          ) +
          t('｜', ' | ') +
          t(`房主 ${host ? displayName(host) : '?'}`, `host ${host ? displayName(host) : '?'}`) +
          t('｜', ' | ') +
          t(
            `閒置 ${span(now - table.updated_at, 'zh')}`,
            `idle ${span(now - table.updated_at, 'en')}`,
          ),
      );
    }
    const out = this.o.outbox.stats();
    lines.push(
      '',
      t(
        `外送：排隊 ${out.queued}、失敗 ${out.failed}、略過 ${out.dropped}`,
        `Outbox: ${out.queued} queued, ${out.failed} failed, ${out.dropped} dropped`,
      ),
      this.pausedLine(lang),
      this.backupLine(lang),
      ...this.wordLines(lang),
      ...this.aiLines(lang),
      '',
      this.usage(lang),
    );
    const data = (arg: string) => encodeCallback({ns: 'ad', code: '0', step: 0, arg});
    const paused = this.o.tables.isPaused();
    const ai = this.o.ai;
    return {
      text: lines.join('\n'),
      buttons: [
        [
          paused
            ? {label: t('▶️ 結束維護', '▶️ End maintenance'), data: data('resume')}
            : {label: t('⏸️ 維護模式', '⏸️ Maintenance'), data: data('pause')},
          {label: t('💾 立刻備份', '💾 Back up now'), data: data('backup')},
        ],
        [
          ...(ai
            ? [
                ai.enabled
                  ? {label: t('🤖 關掉 AI 玩家', '🤖 Switch AI players off'), data: data('aioff')}
                  : {label: t('🤖 打開 AI 玩家', '🤖 Switch AI players on'), data: data('aion')},
              ]
            : []),
          {label: t('🔄 重新整理', '🔄 Refresh'), data: data('refresh')},
        ],
      ],
    };
  }

  private pausedLine(lang: Lang): string {
    const t = pick(lang);
    return this.o.tables.isPaused()
      ? t(
          '🛠️ 維護模式：開（不能開新桌、開新局；進行中的照常）',
          '🛠️ Maintenance: on (no new tables or games; games in progress go on)',
        )
      : t('維護模式：關', 'Maintenance: off');
  }

  /** "10/17 04:00" in `TZ`. */
  private when(at: number): string {
    const p = Object.fromEntries(
      new Intl.DateTimeFormat('en-GB', {
        timeZone: this.o.tz,
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        hourCycle: 'h23',
      })
        .formatToParts(at)
        .map((x) => [x.type, x.value]),
    ) as Record<string, string>;
    return `${p.month}/${p.day} ${p.hour}:${p.minute}`;
  }

  /**
   * 誰是臥底's words (6b): the pairs by source — the static list's and the LLM's, how many nobody has been dealt, the
   * custom themes', how many retired — then the LLMs (the primary answering or the fallback taking over) and what the
   * pool is doing.
   */
  private wordLines(lang: Lang): string[] {
    const t = pick(lang);
    const {static: list, llm, themed} = this.o.store.wordPairs.summary();
    const retired = list.retired + llm.retired + themed.retired;
    const counts = t(
      `🔤 詞庫：內建 ${list.open} 組（還沒出過 ${list.unused}）、AI ${llm.open} 組（還沒出過 ${llm.unused}）` +
        (themed.open ? `、自訂主題 ${themed.open} 組` : '') +
        (retired ? `、退役 ${retired}` : ''),
      `🔤 Words: ${list.open} built in (${list.unused} not dealt yet), ${llm.open} by the LLM ` +
        `(${llm.unused} not dealt yet)` +
        (themed.open ? `, ${themed.open} for custom themes` : '') +
        (retired ? `, ${retired} retired` : ''),
    );
    const {pool, wordLlm} = this.o;
    if (!pool || !wordLlm) {
      return [counts, t('🧠 AI 出題：關（只用內建詞庫）', '🧠 LLM: off (the static list only)')];
    }
    const {primary, fallback} = wordLlm.models;
    // What each server last did — a call, the background check, the probe /admin just ran — never "answering" for a
    // server nobody has asked (the owner's check, 2026-10-17: 正常 with both down).
    const health = wordLlm.health?.() ?? {};
    const state = (h: EndpointHealth | undefined) =>
      h === undefined
        ? t('還沒問過', 'not asked yet')
        : h.ok
          ? t('正常', 'answering')
          : t('連不上', 'not answering');
    const servers =
      t(`主機 ${primary} ${state(health.primary)}`, `primary ${primary} ${state(health.primary)}`) +
      (fallback
        ? t(
            `、備援 ${fallback} ${state(health.fallback)}`,
            `, fallback ${fallback} ${state(health.fallback)}`,
          )
        : t('，沒有備援', ', no fallback')) +
      (wordLlm.primaryDown() ? t('（改用備援中）', ' (on the fallback)') : '');
    const s = pool.status();
    const cell = (key: string) => {
      const [category = '', difficulty = ''] = key.split('/');
      return `${categoryName(category, lang)}${t('・', ' · ')}${difficultyName(difficulty, lang)}`;
    };
    const error = (s.lastError ?? '').slice(0, 80);
    const doing = s.filling
      ? t(`補充中：${cell(s.filling)}`, `filling ${cell(s.filling)}`)
      : s.pausedUntil
        ? t(
            `暫停到 ${this.when(s.pausedUntil)}（${error}）`,
            `waiting until ${this.when(s.pausedUntil)} (${error})`,
          )
        : s.due > s.stale
          ? t(`${s.due - s.stale} 格等著補充`, `${s.due - s.stale} cell(s) to refill`)
          : t(`每格至少 ${s.target} 組`, `at least ${s.target} a cell`);
    const notes = [
      ...(s.stale
        ? [t(`${s.stale} 格暫時出不了新詞`, `${s.stale} cell(s) out of new pairs for now`)]
        : []),
      t(`這次開機補了 ${s.added} 組`, `${s.added} added since the boot`),
    ];
    return [
      counts,
      t(`🧠 AI 出題：${servers}｜${doing}`, `🧠 LLM: ${servers} | ${doing}`),
      `   ${notes.join(t('；', '; '))}`,
    ];
  }

  /**
   * AI players (N6b, 04 §11): the switch, the seats against the cap, the profiles offered, whether the service
   * answers — then each AI profile's results by role (Q71), the AI seats of finished games, ten profiles at most.
   */
  private aiLines(lang: Lang): string[] {
    const t = pick(lang);
    const lines: string[] = [];
    const ai = this.o.ai?.status();
    if (!ai) {
      lines.push(
        t(
          '🤖 AI 玩家：沒有 AI 服務（AI_SERVICE_URL 沒設）',
          '🤖 AI players: no AI service (AI_SERVICE_URL unset)',
        ),
      );
    } else {
      const service =
        ai.failing !== null
          ? t(`連不上（${ai.failing}）`, `not answering (${ai.failing})`)
          : ai.lastAnswerAt !== null
            ? t(
                `正常（${this.when(ai.lastAnswerAt)} 回答過）`,
                `answering (last at ${this.when(ai.lastAnswerAt)})`,
              )
            : t('還沒問過', 'not asked yet');
      lines.push(
        t(
          `🤖 AI 玩家：${ai.enabled ? '開' : '關（AI 座位照預設打法出手）'}｜在座 ${ai.seats}/${ai.maxSeats}｜方案 ${ai.profiles} 種｜服務${service}`,
          `🤖 AI players: ${ai.enabled ? 'on' : 'off (AI seats play the default moves)'} | ${ai.seats}/${ai.maxSeats} seated | ${ai.profiles} profile(s) | service ${service}`,
        ),
      );
    }
    const byProfile = new Map<string, ProfileResultRow[]>();
    for (const row of this.o.store.stats.aiResults()) {
      byProfile.set(row.ai_profile, [...(byProfile.get(row.ai_profile) ?? []), row]);
    }
    for (const [profile, rows] of [...byProfile].slice(0, 10)) {
      const games = rows.reduce((n, r) => n + r.games, 0);
      const wins = rows.reduce((n, r) => n + r.wins, 0);
      const game = this.o.games.get(rows[0]!.game_type);
      const role = (r: ProfileResultRow) =>
        r.role === null ? '?' : (game?.ui.roleName?.(r.role, lang) ?? r.role);
      const roles = rows.map((r) => `${role(r)} ${r.wins}/${r.games}`).join(t('、', ', '));
      lines.push(
        t(
          `   ${profile}：${games} 局 ${wins} 勝（${roles}）`,
          `   ${profile}: ${wins} of ${games} won (${roles})`,
        ),
      );
    }
    return lines;
  }

  private backupLine(lang: Lang): string {
    const t = pick(lang);
    const {backups} = this.o;
    if (!backups) return t('備份：這裡不做備份', 'Backups: none in this process');
    const list = backups.list();
    const newest = list[0];
    if (!newest) return t('備份：還沒有', 'Backups: none yet');
    const when = this.when(newest.at);
    return t(
      `備份：最近 ${when}，共 ${list.length} 份（保留 ${this.o.backupKeepDays} 天）`,
      `Backups: last ${when}, ${list.length} kept (${this.o.backupKeepDays} days)`,
    );
  }

  private usage(lang: Lang): string {
    return pick(lang)(
      '/admin end 桌號：結束一桌\n/admin pause：維護模式（暫停開新桌、開新局）\n/admin resume：結束維護\n/admin backup：立刻備份\n/admin ai on|off：打開／關掉 AI 玩家',
      '/admin end <code>: close a table\n/admin pause: maintenance (no new tables or games)\n/admin resume: end it\n/admin backup: back up now\n/admin ai on|off: switch AI players on or off',
    );
  }

  private reply(caller: Caller, text: string): void {
    this.o.outbox.send(caller.user.telegram_id, {text});
  }
}
