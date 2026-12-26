import type {GameDef, GameResult, Lang, RenderContext, SeatInfo} from '@boardless/engine';
import {errorText} from '../log.js';
import type {GameRow} from '../store/games.js';
import {displayName} from '../store/users.js';
import {tableCopy} from '../tables/copy.js';
import {nameless} from './context.js';
import type {RunnerOptions, Runtime} from './live.js';

/** A review or a record that would pass Telegram's 4,096 characters is cut at this many. */
const MESSAGE_MAX = 4_000;

/** What people read of a game that is over: its review (復盤), and its record under that. */
export type PastText = 'review' | 'record';

/** A game that is over, as everyone may see it now. */
interface PastGame {
  def: GameDef;
  view: unknown;
  /** Whether it ended by its rules: a game ended early has no result and no review. */
  finished: boolean;
  rc: RenderContext;
}

/**
 * A game that is over (20261225's 03 §7): its result, its review and its record, rebuilt from the log whenever somebody
 * asks. So the 📜 of an evening's first game opens after its last one, and after a restart.
 */
export class FinishedGames {
  constructor(private readonly rt: Runtime) {}

  private get o(): RunnerOptions {
    return this.rt.o;
  }

  /**
   * What the card turns into at the end: the game's own words, or why it was ended early. Undefined when this build
   * can't read the game any more ({@link load}).
   */
  result(gameId: number, chatId: number, lang: Lang): GameResult | undefined {
    const game = this.o.store.games.get(gameId);
    if (game?.status === 'aborted') {
      return {title: tableCopy(lang).gameEnded(game.abort_reason ?? ''), table: []};
    }
    const past = this.load(gameId, chatId, lang);
    return past?.finished ? past.def.ui.result(past.view, past.rc) : undefined;
  }

  /** The review or the record as one message's text. Undefined: the game has none, or this build can't read it. */
  text(gameId: number, chatId: number, lang: Lang, what: PastText): string | undefined {
    const past = this.load(gameId, chatId, lang);
    if (!past || (what === 'review' && !past.finished)) return undefined;
    const {ui} = past.def;
    const messages =
      what === 'review' ? ui.summary(past.view, past.rc) : (ui.history?.(past.view, past.rc) ?? []);
    if (messages.length === 0) return undefined;
    const text = messages.map((m) => m.text).join('\n\n');
    if (text.length <= MESSAGE_MAX) return text;
    // The review begins with who was what; of the record the latest part is worth more.
    return what === 'review'
      ? `${text.slice(0, MESSAGE_MAX - 2)}\n…`
      : `…\n${text.slice(2 - MESSAGE_MAX)}`;
  }

  /**
   * A game that is over, rebuilt: the omniscient view of a finished one (S2), and of one ended early what its `reveal`
   * shows — nobody plays it on (15 §5) — else the public view. Undefined when it can't be: a game this build doesn't
   * have, other rules than it was played under, or a log that doesn't replay.
   */
  private load(gameId: number, chatId: number, lang: Lang): PastGame | undefined {
    const {store} = this.o;
    const game = store.games.get(gameId);
    const def = game && this.o.games.get(game.game_type);
    if (!game || game.status === 'playing' || def?.module.rulesVersion !== game.rules_version) {
      return undefined;
    }
    const {module} = def;
    try {
      const {state} = this.rt.recovery.rebuild(def, game);
      const finished = Boolean(module.outcome(state));
      const revealed = finished ? state : module.reveal?.(state);
      const view =
        revealed === undefined ? module.view(state, 'public') : module.view(revealed, 'omniscient');
      return {def, view, finished, rc: this.context(game, chatId, lang)};
    } catch (err) {
      this.o.log(`[game] g${gameId} does not replay any more: ${errorText(err)}`);
      return undefined;
    }
  }

  /** The table as it was in that game: its seats may have changed since. */
  private context(game: GameRow, chatId: number, lang: Lang): RenderContext {
    const {store} = this.o;
    const players = store.games.players(game.id);
    const seats = players.map((p): SeatInfo => {
      const user = p.user_id === null ? undefined : store.users.get(p.user_id);
      const name =
        p.kind !== 'human'
          ? (p.fake_name ?? nameless(p.kind, p.seat_no))
          : user
            ? displayName(user)
            : String(p.user_id);
      return {seat: p.seat_no, name, host: false, fake: p.kind === 'fake', status: 'active'};
    });
    const me = players.find((p) => p.user_id === chatId)?.seat_no;
    return {
      lang,
      code: store.tables.get(game.table_id)?.code ?? '',
      mode: game.mode,
      seats,
      ...(me === undefined ? {} : {me}),
    };
  }
}
