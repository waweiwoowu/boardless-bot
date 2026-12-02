import type {GameDef, Prompt, RenderContext, Seat} from '@boardless/engine';
import {
  PROTOCOL,
  type ActPrompt,
  type ActRequest,
  type ActSeat,
  type News,
  type Rendered,
  type Talk,
} from './contract.js';

/** What an AI seat sees of a game now: the parts of a request that come from the game. */
export interface Observation {
  view: Record<string, unknown>;
  prompts: ActPrompt[];
  talk: Talk | null;
  rendered: Rendered;
  rules: string;
}

/** The engine's `isOpen`, which this package can't import (types only): whether a prompt waits on its seat. */
const open = (options: ReadonlyArray<{aside?: boolean}>): boolean => options.some((o) => !o.aside);

/**
 * What a person in that seat would see (04 §6), built from that seat's view and prompts by the game's own UI — the
 * screens people read — and from nothing else: never the state, another seat's view or the omniscient one. Pure, so
 * the bot and the arena send the same request for the same game.
 */
export function observe(
  def: GameDef,
  state: unknown,
  seat: Seat,
  table: RenderContext,
): Observation {
  const {module, ui} = def;
  const ctx: RenderContext = {...table, me: seat};
  const view = module.view(state, {seat});
  const deadlines = module.deadlines?.(state) ?? [];
  const prompt = (p: Prompt<unknown>): ActPrompt => {
    const message = ui.prompt(p, view, ctx);
    const labels = new Map(
      (message.buttons ?? [])
        .flat()
        .flatMap((b) => ('option' in b ? [[b.option, b.label] as const] : [])),
    );
    // The line a timed prompt ends with on a phone: only while it waits on the seat.
    const deadline = open(p.options) ? deadlines.find((d) => d.key === p.key)?.at : undefined;
    return {
      key: p.key,
      text: message.text,
      options: p.options.map((o) => ({
        arg: o.arg,
        label: labels.get(o.arg) ?? o.arg,
        ...(o.aside ? {aside: true} : {}),
      })),
      ...(deadline === undefined ? {} : {deadline}),
    };
  };
  const route = module.talk ? module.talk(state, seat) : {channel: 'table'};
  const roleCard = ui.roleCard?.(view, ctx).text;
  const peek = ui.peek?.(view, ctx);
  const record = ui.history?.(view, ctx).map((m) => m.text);
  return {
    view,
    // A prompt without options is the seat's part, done: nothing to decide.
    prompts: module
      .prompts(state, seat)
      .filter((p) => p.options.length > 0)
      .map(prompt),
    // Where a `say` would go, never who hears it: the routing may follow secrets.
    talk: route && {channel: route.channel, label: ui.channel?.(route.channel, ctx.lang) ?? '💬'},
    rendered: {
      board: ui.board(view, ctx).text,
      sections: (ui.sections?.(view, ctx) ?? []).flatMap((s) =>
        s.message ? [s.message.text] : [],
      ),
      ...(roleCard === undefined ? {} : {roleCard}),
      ...(peek === undefined ? {} : {peek}),
      ...(record === undefined ? {} : {record: record.join('\n\n')}),
    },
    rules: ui.rules(ctx.lang),
  };
}

/** What a seat is told about one dispatch, from its view before and after: the announcements, as news. */
export function announced(
  def: GameDef,
  before: unknown,
  after: unknown,
  seat: Seat,
  table: RenderContext,
): News[] {
  const {module, ui} = def;
  return ui
    .announce(module.view(before, {seat}), module.view(after, {seat}), {...table, me: seat})
    .map((m) => ({kind: 'announce', text: m.text}));
}

export interface RequestInput {
  def: GameDef;
  state: unknown;
  seat: Seat;
  /** The table as the screens draw it; its language and mode are the request's. */
  table: RenderContext;
  /** The same seats, as a request names them. */
  seats: ActSeat[];
  settings: Record<string, unknown>;
  profile: string;
  gameId: string;
  step: number;
  /** Counts the requests for this seat at this step: the retries after a refusal, the news. */
  attempt: number;
  now: number;
  respondBy: number;
  /** Since the seat's last request. */
  news?: News[];
}

/** A whole request for one seat: {@link observe}'s parts, and what the bot or the arena knows of the table. */
export function actRequest(input: RequestInput): ActRequest {
  const {def, seat, table, step} = input;
  return {
    protocol: PROTOCOL,
    id: `${input.gameId}:${seat}:${step}:${input.attempt}`,
    profile: input.profile,
    game: {
      id: input.gameId,
      type: def.module.id,
      rulesVersion: def.module.rulesVersion,
      mode: table.mode,
      lang: table.lang,
    },
    seat,
    step,
    now: input.now,
    respondBy: input.respondBy,
    seats: input.seats,
    settings: input.settings,
    news: input.news ?? [],
    ...observe(def, input.state, seat, table),
  };
}

/**
 * Whether the game waits on the seat: some prompt offers an option that isn't `aside`. Otherwise the request is news
 * (Q85): an answer may say something or use an aside option, and the bot plays nothing for a seat that doesn't answer.
 */
export function waits(request: Pick<ActRequest, 'prompts'>): boolean {
  return request.prompts.some((p) => open(p.options));
}
