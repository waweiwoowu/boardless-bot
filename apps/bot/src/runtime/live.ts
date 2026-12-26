import type {GameEnd as AiGameEnd, News} from '@boardless/ai-protocol';
import type {
  GameDef,
  GameEvent,
  GameRegistry,
  Lang,
  Rejection,
  RenderContext,
} from '@boardless/engine';
import type {AssetCatalog} from '../art/catalog.js';
import {langFor} from '../copy/i18n.js';
import type {Log} from '../log.js';
import type {Store} from '../store/database.js';
import type {GameRow} from '../store/games.js';
import type {UiKind} from '../store/ui-messages.js';
import type {UserRow} from '../store/users.js';
import type {Outbox, Slot, Track} from '../transport/outbox.js';
import type {AiView} from './ai.js';
import type {CardView} from './card.js';
import {renderContext, type Audience, type TableContext} from './context.js';
import type {ContentPrepare, ContentSources} from './content.js';
import type {Deadlines} from './deadlines.js';
import type {DevView} from './dev.js';
import type {IntroOutro} from './intro-outro.js';
import type {Recovery} from './recovery.js';
import type {Render} from './render.js';
import type {RoleImages} from './role-image.js';
import type {GameRunner} from './runner.js';
import type {Scheduler} from './scheduler.js';
import type {GameStart} from './start.js';
import type {TalkLog} from './talk.js';

/** A game being played: its row, its rules and UI, and its state rebuilt from the log (03 §9: cached in memory). */
export interface LiveGame {
  game: GameRow;
  def: GameDef;
  state: unknown;
  /** The last event's seq. */
  seq: number;
  phase: string;
}

export type DispatchResult =
  | {ok: true; events: readonly GameEvent[]; ended: boolean}
  | {ok: false; reason: 'stale' | 'no_game'}
  | {ok: false; reason: 'rejected'; rejection: Rejection};

/** What a button press on a game prompt came to, for the callback's answer. */
export type PressResult =
  {kind: 'ok'; toast: string} | {kind: 'rejected'; text: string} | {kind: 'stale'};

/** A game ended: finished (`aborted` null), or ended early for a reason (host_ended, idle, rules_changed…). */
export interface GameEnd {
  tableId: number;
  gameId: number;
  aborted: string | null;
}

export interface RunnerOptions {
  store: Store;
  /** Every game's images (the 🖼 role picture). Absent: no pictures (some tests). */
  assets?: AssetCatalog;
  games: GameRegistry;
  outbox: Outbox;
  scheduler: Scheduler;
  log: Log;
  defaultLang: Lang;
  /** The time zone a deadline's clock time is shown in (`TZ`). Default Asia/Taipei. */
  tz?: string;
  /** 128 crypto-random bits per game by default (03 §6); the tests pass a fixed source. */
  seed?: () => string;
  /** After a game's end has been committed: the table service shows the post-game card. */
  onGameEnded?: (end: GameEnd) => void;
  /** After every accepted dispatch, a start and a recovery: the dev tools' fake players take their turn. */
  onAfterDispatch?: (gameId: number) => void;
  /** How long a new game's card stays on its first page (`INTRO_MS`, start.ts); 0 = no such page (most tests). */
  introMs?: number;
  /** Whether a finished game shows each chat its result alone first (the outro); off in most tests. Default: on. */
  outro?: boolean;
  /** A chat's outro is over: the table service shows it the post-game card. */
  onOutroDone?: (tableId: number, chatId: number) => void;
  /**
   * The owner's chat when the dev tools are on (never in prod): their card's ⋯ carries the 矛盾 buttons while their
   * seat has one set (16), and — with {@link devSight} — the fake players' roles.
   */
  devOwner?: number;
  /** Whether the owner's 🔮 透視 is on (16, dev only): their card's ⋯ lists the fake players' roles. */
  devSight?: () => boolean;
  /**
   * The content a game's deal may need, by kind (P6: `wordPair`, 誰是臥底's word pair): asked in the runner's `start`
   * before the game's `setup`. A game whose kind has no source here can't start.
   */
  content?: ContentSources;
  /** What a kind of content needs before a start (6b: a custom theme's batch), by kind: the runner's `prepare`. */
  prepare?: Readonly<Record<string, ContentPrepare>>;
  /**
   * What a dispatch announced to an AI seat (N6b), as news for its next request: the AI players (`src/ai/`) keep it.
   * Never at the end, which is {@link onAiEnded}'s.
   */
  onAiNews?: (gameId: number, seat: number, news: News[]) => void;
  /** A game with AI seats is over, finished or ended early: what the AI service is told (`POST /v1/games/:id/end`). */
  onAiEnded?: (gameId: number, end: AiGameEnd) => void;
}

/** What the parts call back on the facade ({@link GameRunner}). */
export type Facade = Pick<GameRunner, 'awaited' | 'dispatch' | 'drop' | 'removable' | 'skipText'>;

/**
 * The runner's shared context (05 §3, N4): the options, the live games, and the helpers every part draws with. The
 * facade ({@link GameRunner}) builds it and its parts, and each part reaches the others through it — at call time,
 * never while they are built.
 */
export class Runtime {
  readonly live = new Map<number, LiveGame>();
  readonly byTable = new Map<number, number>();
  /** The parts, set once by the facade's constructor. */
  dev!: DevView;
  recovery!: Recovery;
  images!: RoleImages;
  deadlines!: Deadlines;
  start!: GameStart;
  intro!: IntroOutro;
  render!: Render;
  card!: CardView;
  talk!: TalkLog;
  ai!: AiView;

  private readonly clockFormat: Intl.DateTimeFormat;

  constructor(
    readonly o: RunnerOptions,
    readonly runner: Facade,
  ) {
    this.clockFormat = new Intl.DateTimeFormat('en-GB', {
      timeZone: o.tz ?? 'Asia/Taipei',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hourCycle: 'h23',
    });
  }

  /** A deadline's clock time, "20:01:42". */
  clock(at: number): string {
    return this.clockFormat.format(at);
  }

  liveAt(tableId: number): LiveGame | undefined {
    const gameId = this.byTable.get(tableId);
    return gameId === undefined ? undefined : this.live.get(gameId);
  }

  /** The user's game and seat, if they are playing one — at the table `code` names, when given. */
  seatOf(user: UserRow, code?: string): {live: LiveGame; seat: number; step: number} | undefined {
    if (user.active_table_id === null) return undefined;
    const live = this.liveAt(user.active_table_id);
    if (!live) return undefined;
    const table = this.o.store.tables.get(user.active_table_id);
    if (!table || (code !== undefined && table.code !== code)) return undefined;
    const seat = this.o.store.seats.ofUser(table.id, user.telegram_id);
    if (!seat || seat.status === 'left') return undefined;
    return {live, seat: seat.seat_no, step: table.step};
  }

  slot(ctx: TableContext, a: Audience, kind: UiKind, key?: string): Slot {
    return {chatId: a.chatId, tableId: ctx.table.id, kind, ...(key === undefined ? {} : {key})};
  }

  track(live: LiveGame, a: Audience, step: number): Track {
    return {gameId: live.game.id, seat: a.seat, step};
  }

  rc(ctx: TableContext, a: Audience): RenderContext {
    return renderContext(ctx, a.lang, a.seat);
  }

  /** A chat's language outside an update: the user's own choice, else their client's (the fan-out's rule). */
  langOf(chatId: number): Lang {
    const user = this.o.store.users.get(chatId);
    return user ? langFor(user.lang, user.language_code, this.o.defaultLang) : this.o.defaultLang;
  }
}
