import {
  actRequest,
  announced,
  PROTOCOL,
  type ActRequest,
  type ActSeat,
  type GameEnd as AiGameEnd,
  type Move,
  type News,
} from '@boardless/ai-protocol';
import {deriveRng, isRejection, type Outcome} from '@boardless/engine';
import {tableCopy} from '../tables/copy.js';
import {renderContext, tableContext, type AiSeat, type TableContext} from './context.js';
import type {LiveGame, Runtime} from './live.js';

/**
 * What one move of an AI seat came to: applied, for a step gone by, or refused with the words to tell it — `secret`
 * when the game marks the refusal so (its seat would say a role: never logged, S6).
 */
export type AiMoveResult =
  {kind: 'ok'} | {kind: 'stale'} | {kind: 'refused'; text: string; secret: boolean};

/** What the bot asks with each request: the rest comes from the game and the table. */
export interface AiAsk {
  /** Counts this seat's requests at this step (the retries after a refusal, the news). */
  attempt: number;
  news: News[];
  now: number;
  respondBy: number;
}

/** A stored profile (`werewolf.steady@3`) as a request names it: without its version. */
export const profileId = (stored: string): string => stored.split('@')[0]!;

/**
 * The runtime's side of AI seats (0.2.0's N6b, 04 §6–§7): an AI seat is an audience whose screens go to the AI service
 * instead of the outbox. It reads exactly what a person in that seat would — `@boardless/ai-protocol`'s `observe`,
 * from the seat's view through the game's own UI — in the table's language (the host's); what a dispatch announces to
 * it is news (`onAiNews`); its moves come back as a person's would, looked up in its prompts now and dispatched at the
 * step it was asked at. Asking the service, waiting and falling back are `src/ai/`'s.
 */
export class AiView {
  constructor(private readonly rt: Runtime) {}

  /**
   * A game's id on the wire: its row's, and when it started, so a dev database reset that reuses an id never hands
   * the AI service another game's memory.
   */
  gameKey(live: LiveGame): string {
    return `${live.game.id}-${live.game.started_at.toString(36)}`;
  }

  /** The request for one AI seat now, or undefined when the game is over or the seat isn't an AI seat. */
  request(gameId: number, seat: number, ask: AiAsk): ActRequest | undefined {
    const live = this.rt.live.get(gameId);
    if (!live) return undefined;
    const ctx = tableContext(this.rt.o.store, live.game.table_id, this.rt.o.defaultLang);
    const me = ctx.ai.find((a) => a.seat === seat);
    if (!me) return undefined;
    return actRequest({
      def: live.def,
      state: live.state,
      seat,
      table: renderContext(ctx, me.lang),
      seats: this.seats(ctx),
      settings: JSON.parse(live.game.settings_json) as Record<string, unknown>,
      profile: profileId(me.profile),
      gameId: this.gameKey(live),
      step: ctx.table.step,
      ...ask,
    });
  }

  /**
   * One move of an AI seat, applied as a person's would be: a press looked up in the seat's **current** prompt of
   * that key, typed text through the game's `parseText`, a command through its `command` — dispatched at the step the
   * seat was asked at, so a move for a step gone by is stale. A refusal carries the words the seat is told (the
   * game's, as online; AI seats sit at online tables only).
   */
  move(gameId: number, seat: number, step: number, move: Move, now: number): AiMoveResult {
    const live = this.rt.live.get(gameId);
    if (!live) return {kind: 'stale'};
    const ctx = tableContext(this.rt.o.store, live.game.table_id, this.rt.o.defaultLang);
    if (ctx.table.step !== step) return {kind: 'stale'};
    const me = ctx.ai.find((a) => a.seat === seat);
    if (!me) return {kind: 'stale'};
    const {module, ui} = live.def;
    const copy = tableCopy(me.lang);
    let action: unknown;
    if ('prompt' in move) {
      const option = module
        .prompts(live.state, seat)
        .find((p) => p.key === move.prompt)
        ?.options.find((o) => o.arg === move.option);
      if (!option) return {kind: 'refused', text: copy.aiNotOffered(), secret: false};
      action = option.action;
    } else if ('text' in move) {
      action = module.parseText?.(live.state, seat, move.text);
      if (action === undefined) return {kind: 'refused', text: copy.aiNoText(), secret: false};
    } else {
      if (module.commands?.includes(move.command)) {
        action = module.command?.(live.state, seat, move.command, move.args ?? '');
      }
      if (action === undefined) {
        return {kind: 'refused', text: copy.aiNoCommand(move.command), secret: false};
      }
    }
    if (isRejection(action)) {
      return {kind: 'refused', text: ui.rejection(action, me.lang), secret: action.secret === true};
    }
    const result = this.rt.runner.dispatch(gameId, {seat}, action, {now, step});
    if (result.ok) return {kind: 'ok'};
    if (result.reason === 'rejected') {
      const {rejection} = result;
      return {
        kind: 'refused',
        text: ui.rejection(rejection, me.lang),
        secret: rejection.secret === true,
      };
    }
    return {kind: 'stale'};
  }

  /**
   * How long an AI seat "thinks" before its move lands (04 §8): drawn from the game's seed, the seat, the step and
   * the attempt — never its role — so a witch's AI isn't slower than a villager's, and a scripted run replays.
   */
  think(
    gameId: number,
    seat: number,
    step: number,
    attempt: number,
    range: [number, number],
  ): number {
    const live = this.rt.live.get(gameId);
    const [min, max] = range;
    if (!live || max <= min) return min;
    return min + deriveRng(live.game.seed, `think:${seat}:${step}:${attempt}`).int(max - min + 1);
  }

  /** A dispatch's effects for the AI seats (Render's `effects`): what it announced to each, as news. */
  effects(
    live: LiveGame,
    before: {state: unknown} | undefined,
    ctx: TableContext,
    opts: {ended?: boolean},
  ): void {
    // At the end the game's outcome and record go to the service instead (`ended`).
    if (!before || opts.ended || !this.rt.o.onAiNews) return;
    for (const a of ctx.ai) {
      const news = announced(
        live.def,
        before.state,
        live.state,
        a.seat,
        renderContext(ctx, a.lang),
      );
      if (news.length > 0) this.rt.o.onAiNews(live.game.id, a.seat, news);
    }
  }

  /**
   * A game with AI seats is over: finished with its outcome and the record with every role (public now, S2), or ended
   * early with neither. Before the table service's `onGameEnded`, while the seats are as they were played.
   */
  ended(live: LiveGame, outcome: Outcome | null): void {
    if (!this.rt.o.onAiEnded) return;
    const ctx = tableContext(this.rt.o.store, live.game.table_id, this.rt.o.defaultLang);
    const first: AiSeat | undefined = ctx.ai[0];
    if (!first) return;
    const {module, ui} = live.def;
    const rc = renderContext(ctx, first.lang);
    const record =
      outcome && ui.history
        ? ui
            .history(module.view(live.state, 'omniscient'), rc)
            .map((m) => m.text)
            .join('\n\n')
        : undefined;
    const end: AiGameEnd = {
      protocol: PROTOCOL,
      game: {
        id: this.gameKey(live),
        type: module.id,
        rulesVersion: module.rulesVersion,
        mode: live.game.mode,
        lang: first.lang,
      },
      outcome: outcome && {
        winners: outcome.winners,
        reason: outcome.reason,
        results: outcome.results.map((r) => ({
          seat: r.seat,
          won: r.won,
          ...(r.role === undefined ? {} : {role: r.role}),
          ...(r.team === undefined ? {} : {team: r.team}),
          ...(r.survived === undefined ? {} : {survived: r.survived}),
          ...(r.left === undefined ? {} : {left: r.left}),
        })),
      },
      ...(record === undefined ? {} : {record}),
    };
    this.rt.o.onAiEnded(live.game.id, end);
  }

  /** The table's seats as a request names them: public. */
  private seats(ctx: TableContext): ActSeat[] {
    return ctx.seats.map((s, i) => ({
      seat: s.seat_no,
      name: ctx.infos[i]!.name,
      kind: s.kind,
      status: s.status,
    }));
  }
}
