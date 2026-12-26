import type {GameDef, Lang, UiButton} from '@boardless/engine';
import {errorText} from '../log.js';
import {tableCopy} from '../tables/copy.js';
import {encodeCallback} from '../transport/callback.js';
import type {Audience, TableContext} from './context.js';
import type {LiveGame, RunnerOptions, Runtime} from './live.js';

/**
 * How long a new game's card stays on its first page for whoever doesn't press ▶️ (the owner's live run, 2026-10-03:
 * nobody's role may scroll away under the rest). The first stage's clock starts when this is over.
 */
export const INTRO_MS = 20_000;

/** A game that has just begun: its timer, and what the bot has to say about this deal. */
interface Beginning {
  timer: unknown;
  note: ((lang: Lang) => string) | undefined;
}

/**
 * The card's first page (20261225's 03 §7): a new game asks each player to look at their role, 👁 and 🖼 right there,
 * and ▶️ turns the same message into the game; so does {@link INTRO_MS}. Which chats are still on it is the card's to
 * know (its page `start`); here are the game's timer and what the page says: the same for every role.
 */
export class GameStart {
  constructor(private readonly rt: Runtime) {}

  private get o(): RunnerOptions {
    return this.rt.o;
  }

  /** In memory: after a restart every chat is on the game. */
  private readonly beginnings = new Map<number, Beginning>();

  /** How long a new game of this kind stays on its first page: not at all without a role to look at. */
  lasts(def: GameDef, readers: number): number {
    return def.ui.peek && readers > 0 ? (this.o.introMs ?? INTRO_MS) : 0;
  }

  begin(gameId: number, ms: number, note?: (lang: Lang) => string): void {
    const timer = this.o.scheduler.setTimeout(() => {
      this.beginnings.delete(gameId);
      try {
        this.rt.card.startsNow(gameId);
      } catch (err) {
        this.o.log(`[game] g${gameId} start failed: ${errorText(err)}`);
      }
    }, ms);
    this.beginnings.set(gameId, {timer, note});
  }

  /** Whether a game's cards still begin with this page. */
  on(gameId: number): boolean {
    return this.beginnings.has(gameId);
  }

  /** What the page says: what to do, then what this deal is made of, public like the lobby card's own lines. */
  text(live: LiveGame, ctx: TableContext, a: Audience): {title: string; table: string[]} {
    const copy = tableCopy(a.lang);
    const {game, def} = live;
    const note = this.beginnings.get(game.id)?.note?.(a.lang);
    const settings: unknown = JSON.parse(game.settings_json);
    return {
      title: copy.startPage(),
      table: [
        ...(def.ui.lobby?.(settings, game.player_count, a.lang) ?? []),
        ...(ctx.ai.length > 0 ? [copy.startAi(ctx.ai.map((x) => x.seat))] : []),
        ...(note === undefined ? [] : [note]),
      ],
    };
  }

  /** 👁 and 🖼, then ▶️, which is answered by state: a fast player may have moved the game on already. */
  rows(live: LiveGame, ctx: TableContext, a: Audience): UiButton[][] {
    const copy = tableCopy(a.lang);
    return [
      [
        {label: copy.peekButton(), data: this.data(live, ctx, 'pk', '')},
        ...this.picture(live, ctx, a),
      ],
      [{label: copy.readyButton(), data: this.data(live, ctx, 'h', 'ready')}],
    ];
  }

  /** 🖼, when the seat's role has a picture: every role of a game has one, its placeholder at least. */
  picture(live: LiveGame, ctx: TableContext, a: Audience): UiButton[] {
    if (!this.rt.images.hasRoleImage(live, a.seat)) return [];
    const label = tableCopy(a.lang).roleImageButton();
    return [{label, data: this.data(live, ctx, 'pk', 'img')}];
  }

  private data(live: LiveGame, ctx: TableContext, ns: 'pk' | 'h', arg: string): string {
    return encodeCallback({ns, code: ctx.table.code, step: live.game.start_step, arg});
  }

  forget(gameId: number): void {
    this.o.scheduler.clearTimeout(this.beginnings.get(gameId)?.timer);
    this.beginnings.delete(gameId);
  }

  /** Every timer stops (shutdown, or a test's simulated restart). */
  stop(): void {
    for (const gameId of [...this.beginnings.keys()]) this.forget(gameId);
  }
}
