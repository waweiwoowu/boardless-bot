import type {ZodType} from 'zod';
import type {Rng} from './rng.js';
import type {Lang, Mode, Seat} from './types.js';
import type {ButtonStyle, RenderContext, UiMessage} from './ui.js';

/**
 * The game-module contract (03 §3): every game is a pure **decider** — `decide` checks every rule and answers with
 * events, `evolve` folds an event into the state, and replaying the event log through `evolve` rebuilds the state
 * exactly. No Telegram, no database, no clock, no `Math.random()`: time arrives in the command, randomness through
 * an {@link Rng}. A game's rules are table-testable, and the runtime can recover any game from its log.
 *
 * **State and events are plain JSON** (objects, arrays, strings, finite numbers, booleans, null; never `undefined`,
 * a `Map` or a `Date`): events are stored as JSON and the state is snapshotted as JSON (`assertPlainJson` in the
 * test kit checks it).
 */

/** Who issues a command: a seat, the table's host (as host), or the system (a deadline). */
export type Actor = {seat: Seat} | 'host' | 'system';

export interface Command<A> {
  actor: Actor;
  /** When it happened (epoch ms). The only clock an engine ever reads. */
  now: number;
  action: A;
}

/** `decide`'s "no": the reason (a code the game's UI turns into words) and whether the reason itself is a secret. */
export interface Rejection {
  rejected: string;
  params?: Record<string, string | number>;
  /** The reason reveals something (Avalon: "good can only play Success"): it is never written to a log (S6). */
  secret?: boolean;
}

export function reject(
  reason: string,
  params?: Record<string, string | number>,
  secret?: boolean,
): Rejection {
  return {rejected: reason, ...(params ? {params} : {}), ...(secret ? {secret} : {})};
}

export function isRejection(value: unknown): value is Rejection {
  return (
    typeof value === 'object' &&
    value !== null &&
    !Array.isArray(value) &&
    typeof (value as Rejection).rejected === 'string'
  );
}

/** Every event names its type; the rest of its fields are the game's. */
export interface GameEvent {
  type: string;
}

/** An event as the log holds it. */
export interface StoredEvent<E> {
  seq: number;
  event: E;
}

/**
 * One choice a prompt offers: `arg` is its short code in the callback data (`v:4821:37:y` → `y`). A press never
 * carries the action itself: the runtime finds the option in the seat's **current** prompts, so a forged or stale
 * button can only ever pick something the game offers right now — and `decide` still checks it.
 */
export interface PromptOption<A> {
  arg: string;
  action: A;
  /**
   * An option nobody waits for (P5's live check: Werewolf's ⚡ 發動技能, on every living player's latest prompt by
   * day): it is a button like any other, but fake players and the test kit leave it, and a prompt whose options are
   * all aside counts as done — no deadline note, no reminder, not awaited.
   */
  aside?: boolean;
}

/**
 * What one seat may do now (03 §4). `key` names the kind (`vote`, `team`, `quest`, `night`…): at most one live
 * prompt per key per seat. `ns` is its callback namespace — short, lower-case, and not one the bot reserves for
 * itself (the runtime refuses those). A prompt **without options** is the seat's part, done: it stays on screen
 * without buttons until the phase ends (Avalon's "你已出牌"), and nobody waits on it.
 */
export interface Prompt<A> {
  key: string;
  ns: string;
  options: ReadonlyArray<PromptOption<A>>;
  /** What the UI needs to draw the prompt, and its retired form later: the round it belongs to, … */
  context?: Readonly<Record<string, string | number>>;
}

/** Whether a prompt waits on its seat: it offers something that isn't {@link PromptOption.aside}. */
export const isOpen = (prompt: Prompt<unknown>): boolean => prompt.options.some((o) => !o.aside);

/**
 * A deadline (03 §7): at `at`, the runtime dispatches `action` as the system, checked against the step it was set in.
 * Its `key` is the prompt kind it times: a prompt of that key says when it closes. With `from` (when it started
 * counting), the prompt also says how long it allows, and halfway the runtime sends the open prompt again to every
 * seat that hasn't acted — a new message, so it buzzes.
 */
export interface Deadline<A> {
  key: string;
  at: number;
  action: A;
  from?: number;
}

/** One seat's result, written to `game_players` when the game ends. */
export interface SeatResult {
  seat: Seat;
  won: boolean;
  role?: string;
  team?: string;
  survived?: boolean;
  /**
   * The seat left the table during the game (recorded by the game's `leave`): its result isn't counted in anyone's
   * statistics — neither a win nor a loss (Q22, decided 2026-10-06).
   */
  left?: boolean;
}

/** How a game ended: the winning seats, a reason code (`assassin_missed`, `most_points`…) and every seat's result. */
export interface Outcome {
  winners: Seat[];
  reason: string;
  results: SeatResult[];
}

/** Who a view is for: one seat, everyone (the public board), or everything — which exists only once the game is over (S2). */
export type Viewer = {seat: Seat} | 'public' | 'omniscient';

/** A settings problem the host is shown instead of a silent fix ("派西維爾需要梅林"). */
export interface Issue {
  code: string;
  params?: Record<string, string | number>;
}

/** One line of the host's ⚙️ menu: a setting and the values a tap cycles through. */
export interface SettingField<S = any> {
  key: string;
  values: ReadonlyArray<string | number | boolean>;
  /**
   * Whether the field applies to these settings (Avalon's role toggles only under 自訂): a field that doesn't is
   * left out of the menu and of what the card and `/rules` say. Default: always.
   */
  shown?(settings: S): boolean;
  /**
   * Fields of one group (Avalon's roles, the timers, the rarer rules) get a page of their own, opened from the ⚙️ page by
   * one button labelled `settingLabel(group)`.
   */
  group?: string;
  /**
   * The group's button says this field's value (`⏱️ 時限：開 ›`): the first of the group's leads that applies. None: the
   * button is the group's name alone (`📜 規則細節 ›`).
   */
  lead?: boolean;
  /**
   * What the field comes to is said by the game's own lobby lines ({@link GameUi.lobby}: the roles in play), so the card
   * doesn't list it again among the rules that differ from the default.
   */
  setup?: boolean;
  /**
   * A number the host moves step by step (the two-account live check, Q29: the timers): the menu draws
   * `[ ➖ ] [ label: value ] [ ➕ ]`, ➖ and ➕ moving one value down or up the list. Put the values in order, the
   * first one "off" (a timer's `0`: 不限時, no deadline for that stage): only the middle button sets it — pressed
   * again, it gives back the value from before (else the mode's default) — and ➖ stops above it (the owner's check,
   * 2026-10-09; Q32).
   */
  stepper?: boolean;
  /**
   * A setting the host types (P6b: 誰是臥底's 自訂主題): its button asks for it, and the host's next text — up to `max`
   * characters — is the value; `null` clears it (the field's default). `values` is unused.
   */
  text?: {max: number};
  /**
   * What the bot must offer for the field to apply (`llm`: a custom theme is the local LLMs' to write): without it the
   * field is left out of the menu and the settings line, and the bot reads it as the mode's default.
   */
  needs?: string;
}

export interface SettingsSpec<S> {
  /** Parses stored or edited settings; values a newer schema doesn't know fall back to defaults. */
  schema: ZodType<S>;
  defaults(players: number, mode: Mode): S;
  /** Every problem with this combination for this many players and this mode; empty = the game can start. */
  validate(settings: S, players: number, mode: Mode): Issue[];
  /** Every setting. A ⚙️ button carries its field's index here, so a new one goes at the end. */
  fields: readonly SettingField<S>[];
  /**
   * The ⚙️ page's buttons in order, two to a row: a field's key, or a group's. Whatever it doesn't name comes after, in
   * the fields' order. The rarer a rule, the better it sits in a group: the page has to fit a phone (20261225's 04 §3).
   */
  menu?: readonly string[];
}

export interface SetupInput<S> {
  /** Seats 1…players. */
  players: number;
  settings: S;
  mode: Mode;
  rng: Rng;
  /**
   * When the first stage begins: the runtime passes the end of the intro (each chat's role card alone, up to 20 s),
   * so a deadline counted from it gives the whole time once the prompts are there.
   */
  now: number;
  /** The owner's dev tools' part of this deal (dev only: never set in prod). */
  dev?: DevDeal;
  /**
   * What the game's {@link GameModule.content} asked the bot for, drawn just before this deal (P6: 誰是臥底's word
   * pair). A pure engine can't read a pool or a history (the review before P6, 14 §7), so the bot draws it — from the
   * game's seed — and `setup` records it in the deal: a replay never needs it again. Absent for a game without one.
   */
  content?: unknown;
}

/**
 * How the owner's dev tools rig a deal for testing (16, 2026-10-12: a 6-player game restarted some twenty times to be
 * dealt the witch). Only the dev tools set it — `buildCore` builds them outside prod only — and a game honours what it
 * can: the deal is recorded as dealt, so a replay needs nothing of this.
 */
export interface DevDeal {
  /**
   * Seats dealt a chosen role (🎭): after the shuffle, the game swaps it in from a seat that drew it ({@link pinRoles}),
   * so the rest of the deal stays as random as before. A role this deal doesn't hand out is left alone.
   */
  pins?: ReadonlyArray<{seat: Seat; role: string}>;
  /** Seats whose 矛盾 is set from the start (🛡️ or 🔱; a game with {@link GameModule.stance} only). */
  stances?: ReadonlyArray<{seat: Seat; stance: DevStance}>;
}

/**
 * The owner's 矛盾 on a seat (16, dev only): **`shield`** (盾, 🛡️) — nobody else's move can take the seat out of the
 * game — or **`spear`** (矛, 🔱) — the fake players aim their moves at it, to draw a kill, a vote or a shot. One at a
 * time: a seat has one stance or none. What each one does is the game's own rules (Werewolf: 06 §14).
 */
export type DevStance = 'shield' | 'spear';

/**
 * Whom {@link GameModule.autoplay} plays for: **`fake`**, the dev tools' fake player, or **`fallback`**, an AI seat's turn
 * that its AI player didn't play (0.2.0's Q72: no answer in time, refused three times, the AI service down or switched
 * off). A fallback stands in for a player who didn't choose, so it never makes a move a player makes only of their own
 * accord (Werewolf's self-destruct); what it does play is the fake player's.
 */
export type AutoplayFor = 'fake' | 'fallback';

export interface GameModule<State, Action, Event extends GameEvent, Settings, View> {
  /** `avalon`, `werewolf`, `spy` (`toy` in dev). */
  readonly id: string;
  /** Stored with each game; bumped when a rules change means an older log can't be replayed (03 §6). */
  readonly rulesVersion: number;
  /**
   * How many it seats. `usual`: the sizes people usually play it at, smallest first, which the host's 🤖 補到 N 人 fills the
   * table up to (20261225's 04 §2); absent: only one AI player at a time.
   */
  readonly players: {min: number; max: number; usual?: readonly number[]};
  /** What `/new` and `/rules` accept: `阿瓦隆`, `avalon`, … */
  readonly aliases: readonly string[];
  /** Registered only outside prod: real players never see it (the toy game). */
  readonly devOnly?: boolean;
  /**
   * The content a deal needs from outside the engine, by kind (P6: 誰是臥底's `wordPair`): the bot's content source of
   * that kind draws it before `setup`, which gets it as {@link SetupInput.content} and records it in the deal. The bot
   * refuses to start a game whose kind it has no source for.
   */
  readonly content?: string;
  readonly settings: SettingsSpec<Settings>;

  initial(): State;
  /** The opening events: roles dealt, first leader… */
  setup(input: SetupInput<Settings>): Event[];
  /** **Every** rule check lives here. An empty list = accepted, nothing changed (e.g. the same vote twice). */
  decide(state: State, command: Command<Action>, rng: Rng): Event[] | Rejection;
  /** A pure fold. */
  evolve(state: State, event: Event): State;
  /**
   * The current phase. When it changes, the table's step advances — every older button becomes stale — and a
   * snapshot is written (03 §6, §8).
   */
  phase(state: State): string;
  /** What `viewer` may know (S1). `omniscient` only once `outcome` is defined (S2; the runtime enforces it too). */
  view(state: State, viewer: Viewer): View;
  /** What this seat may do now. */
  prompts(state: State, seat: Seat): Prompt<Action>[];
  /** Defined once the game is over. */
  outcome(state: State): Outcome | undefined;
  /**
   * A game ended early (the host's 🏁, an idle or closed table) as its record shows it: nobody plays it on, so every
   * secret is out, as at the end — the state marked over, without an outcome (no result, no statistics). The runtime
   * asks the omniscient view of it for the record only (the two-account live check: a "failed" self-save nobody could
   * check). Without it, an ended game's record is the public view.
   */
  reveal?(state: State): State;
  /** Open deadlines and the action that closes each. */
  deadlines?(state: State): Deadline<Action>[];
  /**
   * What the host's ⏭️ applies now (04 §9): the phase's documented defaults for every seat that hasn't acted — what
   * its deadline would do — dispatched as the host; dispatched as the system when every seat still awaited has left
   * the table. Undefined when nobody is awaited.
   */
  skip?(state: State): Action | undefined;
  /**
   * The seats the game is waiting for now — public, the board shows them: the host's 🔔 and a deadline's halfway
   * reminder go to them, and ⏭️'s defaults apply to them. Default: the seats with a prompt that offers something
   * (wrong where a seat that acted may still change its mind, like an Avalon vote: such a game says who it awaits).
   */
  awaited?(state: State): Seat[];
  /**
   * A seat left the table during the game (04 §9): the action that records it, dispatched by the system at once —
   * so the log knows, the statistics leave the seat out (`SeatResult.left`), and the game can go on without it
   * (Avalon: a departed Assassin's call passes to the evil team). Undefined: nothing to record.
   */
  leave?(state: State, seat: Seat): Action | undefined;
  /**
   * The host's 🚪 for a seat that left (Q22): the action that takes it out of the game — Werewolf: out, as a death,
   * its role hidden until the end — dispatched as the host after a confirmation. Undefined: not now (already out, or
   * the game has nothing of the kind).
   */
  remove?(state: State, seat: Seat): Action | undefined;
  /**
   * Whether whom the game awaits is a secret now (Werewolf's night: who still has a move to make would say who has a
   * role; Avalon's assassination: it is the Assassin). Then the host's board keeps 🔔 and ⏭️ for the whole phase, whoever is awaited; 🔔 answers without a
   * count; and a ⏭️ with nothing left to skip looks like one that skipped (the review before P6, F2). `awaited` still
   * tells the runtime whom a reminder goes to. Default: never.
   */
  waitSecret?(state: State): boolean;
  /**
   * The earliest time the host's ⏭️ may apply the defaults now, when the phase has a grace (Werewolf's night: the
   * shortest night plus 30 s, so a host can't cut a role's turn short — F5, Q21). The bot also lets it through 20 s
   * after a 🔔 in the same phase. Undefined: at once.
   */
  skipAfter?(state: State): number | undefined;
  /**
   * Typed input from a seat (`1 3 4` as a team): the action, a {@link Rejection} that explains why the text can't be
   * used (`12` at a ten-seat table), or undefined when the text isn't for the game.
   */
  parseText?(state: State, seat: Seat, text: string): Action | Rejection | undefined;
  /**
   * The typed commands the game reads (P5: Werewolf's `/boom`, `/duel 5`), lower-case and without the slash: moves
   * that must not be a button anyone could see on a phone (06 §9: a wolf-only button would show). The bot tries them
   * after its own commands, for a player seated at a table playing the game, and masks them in its log there (S6).
   */
  readonly commands?: readonly string[];
  /**
   * One of {@link commands}, typed by a seat (`/duel 5` → `duel`, `5`): the action, a {@link Rejection} that says why
   * it can't be used now, or undefined when the command isn't the game's. A refusal that would tell what the seat is
   * (a villager's `/boom`) is marked secret, like any other.
   */
  command?(state: State, seat: Seat, name: string, args: string): Action | Rejection | undefined;
  /**
   * Table talk at an online table (04 §8): who hears what this seat types now, and on which channel (the UI labels
   * it); null = nobody (the seat can't talk now). Default: everyone else, on `table`. Avalon's evil players talk only
   * to each other during the assassination. The routing may follow secrets — it is acted on, never shown — but a
   * receiver learns the sender is on that channel. `passing`: in a game on a card, the line goes from everyone's talk
   * once this phase is over (what the werewolves said at night).
   */
  talk?(state: State, seat: Seat): {channel: string; to: Seat[]; passing?: true} | null;
  /**
   * A fake player's move (dev), or an AI seat's fallback ({@link AutoplayFor}; `fake` when not given); without it, both
   * pick a random option of a random open prompt.
   */
  autoplay?(state: State, seat: Seat, rng: Rng, playsFor?: AutoplayFor): Action | undefined;
  /**
   * The roles a deal at this count hands out, repeats included, in the game's order — public, like the lobby's roles
   * line; undefined when these settings don't work at this count. The dev tools' 🎭 offers them ({@link DevDeal.pins}).
   */
  composition?(settings: Settings, players: number): readonly string[] | undefined;
  /**
   * Dev only (16): the action that sets the owner's 矛盾 on a seat — {@link DevStance}, or null for neither. The game's
   * own rules say what each does (Werewolf: the shield in `decide`, the spear in the fake players' `autoplay`). The dev
   * tools dispatch it as the system; no prompt ever offers it. Undefined: not now (over).
   */
  stance?(state: State, seat: Seat, stance: DevStance | null): Action | undefined;
  /** Dev only: the seats whose 矛盾 was ever set, with the stance they have now (null: off). */
  stances?(state: State): ReadonlyArray<{seat: Seat; stance: DevStance | null}>;
  /**
   * Dev only (16, 🔮 透視): who holds which role — every seat, `out` once it is out of the game (Werewolf's dead), one of
   * {@link composition}'s roles named by {@link GameUi.roleName}. The dev tools show the fake players' on the owner's
   * board; nothing else may ever read it.
   */
  seatRoles?(state: State): ReadonlyArray<{seat: Seat; role: string; out?: boolean}>;
  /** Whether an event's payload is secret: masked in logs, hidden from history (08 §2 `secret`). */
  secret?(event: Event): boolean;
  /**
   * The one exception to the append-only log (D10, 08 §1): when `appended` is about to be stored, the earlier events
   * whose payloads must be rewritten (Avalon erases quest-card values when the quest resolves). Called inside the
   * commit; `history()` reads the stored log.
   */
  scrub?(
    appended: readonly Event[],
    history: () => ReadonlyArray<StoredEvent<Event>>,
  ): Array<StoredEvent<Event>>;
  /**
   * {@link scrub}'s counterpart for a game **ended early** (P7, 11 R26): the earlier events whose payloads must be
   * rewritten because the resolution that would have erased them will never come (Avalon: the cards of a quest still
   * being played). Called inside the commit that ends the game, and at boot for games ended before a build had it —
   * so it must return nothing for a log that is already clean.
   */
  scrubEnded?(history: () => ReadonlyArray<StoredEvent<Event>>): Array<StoredEvent<Event>>;
  /** Per-seat numbers for statistics, from the final state (08 §4). */
  stats?(state: State): Array<{seat: Seat; stats: Record<string, number>}>;
}

/**
 * A game's UI half (03 §3): views in, transport-neutral messages out. It never sees the state or an event — only
 * views — so it can't leak what a seat may not know (S1, S3).
 */
export interface GameUi<View, Action, Settings = unknown> {
  /** `阿瓦隆` / `Avalon`. */
  name(lang: Lang): string;
  /** The emoji in titles: 🏰, 🐺, 🕵️ (🧪 for the toy game). */
  readonly icon: string;
  /** The pinned board for one seat (or the public one): silent, edited in place. */
  board(view: View, ctx: RenderContext): UiMessage;
  /** A live prompt: text and buttons (`{option: arg}`). */
  prompt(prompt: Prompt<Action>, view: View, ctx: RenderContext): UiMessage;
  /**
   * The one live message a person plays the game on (20261225's 03): what is asked, the table as this question needs it,
   * the options of the seat's `prompts`. The runtime adds the deadline and the last row (👁, 📜, ⋯), keeps it the last
   * message of the chat, and shows no board, no sections and no prompts beside it: those are then drawn for AI seats
   * only. Absent: the game is drawn as a board, sections and prompts. Drawn from the view alone, in the same words for
   * every role. While a question is open and the reader does nothing, its lines, its rows and its longest line stay as
   * they are.
   */
  card?(view: View, prompts: readonly Prompt<Action>[], ctx: RenderContext): GameCard;
  /**
   * A prompt once it closed, edited in place without buttons ("🗳️ 你投了：✅ 贊成"); null deletes it instead, when the
   * game's sections already show the outcome (Avalon). Default: its text, marked ⌛.
   */
  retired?(prompt: Prompt<Action>, view: View, ctx: RenderContext): UiMessage | null;
  /**
   * The game's status sections under the board (Avalon's last vote): one message per `key` per chat,
   * **edited in place** as the game moves instead of a new message per result, and drawn from the seat's view like
   * the board, so the runtime can redraw them (a restart, `/lang`, `/table`). `null`: nothing to show yet. Silent,
   * without buttons, and public like the board (S4). They stay as they are when the game ends. **The order is the
   * chat's, top to bottom**: when a section first appears, the ones after it are sent again below it — put the one
   * that changes most often last.
   */
  sections?(view: View, ctx: RenderContext): Section[];
  /**
   * What this seat is told about what just happened, from the difference between its view before and after one
   * dispatch: results, reveals, game over (S3). At the start, `before` is the view of `initial()`: what the opening
   * says (Avalon's first leader).
   */
  announce(before: View, after: View, ctx: RenderContext): UiMessage[];
  /**
   * Sent at the start (spoilered, `protect_content`); the runtime adds the 👁 button. When what it says changes during
   * the game (Avalon's Lady of the Lake), the runtime edits it in place — but not at the end, where every secret
   * comes out anyway.
   */
  roleCard?(view: View, ctx: RenderContext): UiMessage;
  /**
   * The seat's role picture, as an asset id (`roles/merlin`): the runtime's 🖼 button on the role card sends it,
   * blurred and protected, and deletes it again after a few seconds. Undefined: no picture for this seat.
   */
  roleImage?(view: View): string | undefined;
  /** The 👁 popup: the role again, ≤ 200 characters. */
  peek?(view: View, ctx: RenderContext): string;
  /** The post-game review (復盤), from the omniscient view. */
  summary(view: View, ctx: RenderContext): UiMessage[];
  /**
   * The game's record (`/history`, 📜 本局紀錄; Avalon's vote track): from a seat's view while the game runs, so only
   * what that seat may know; from the omniscient view once it is over, with the reveal.
   */
  history?(view: View, ctx: RenderContext): UiMessage[];
  /**
   * What these settings come to at this many players, in as few words as it takes: the roles in play, one line on the
   * lobby card. `detail`: with what a host who sets the rules wants beside it (Avalon's team sizes), on the ⚙️ page and in
   * `/rules`. With fewer players than the game needs, the smallest game's, which the line then says. The composition of a
   * game is public; never anything dealt. The rules that differ from the default are the bot's to list.
   */
  lobby?(settings: Settings, players: number, lang: Lang, detail?: boolean): string[];
  /** `/rules <game>`. */
  rules(lang: Lang): string;
  /** A role's name, one of {@link GameModule.composition}'s (the dev tools' 🎭 buttons and `/dev role`). */
  roleName?(role: string, lang: Lang): string;
  settingLabel(key: string, lang: Lang): string;
  /** A setting's value in words. `short`: on a stepper's button, a third of a row wide (a time as `1:30`, 不限時 as 不限). */
  settingValue(key: string, value: unknown, lang: Lang, short?: boolean): string;
  /** What to type for a typed setting (a field's `text`, 6b): a line of examples under its question. */
  settingHint?(key: string, lang: Lang): string | undefined;
  issue(issue: Issue, lang: Lang): string;
  /** A rejection as a popup (≤ 200 characters). */
  rejection(rejection: Rejection, lang: Lang): string;
  /** The short toast after an accepted press ("已投票 ✅"). Default: ✅. */
  ack?(action: Action, lang: Lang): string;
  /**
   * What the host's ⏭️ would do now, for its confirmation ("還沒投票的會算作不贊成"), from the host's own view: never
   * anything the host may not know (during Avalon's assassination, not who the Assassin is).
   */
  skipText?(view: View, ctx: RenderContext): string;
  /** A relayed message's label on one of the game's `talk` channels ("😈 邪惡方"). Default: 💬. */
  channel?(channel: string, lang: Lang): string;
  /**
   * Who reads what is typed, where that isn't the whole table all the time (狼人殺): the first lines of an online game's
   * talk on a card, the same for everyone. Default: everyone does.
   */
  talkNote?(lang: Lang): string;
  /**
   * A player's record in words (`/stats`, 08 §5): one or two lines for the overview, or (`detail`) the whole card for
   * `/stats <game>` — teams, roles, the game's own numbers. The bot writes the games, wins and streaks above it.
   */
  record?(record: PlayerRecord, lang: Lang, detail: boolean): string[];
}

/**
 * A player's record in one game (08 §4), summed by the bot from `game_players` for `/stats`: games and wins, per
 * team and per role, and every number the game's `stats()` wrote — summed over all those games, per team and per
 * role. The game's UI words it (`GameUi.record`).
 */
export interface PlayerRecord {
  games: number;
  wins: number;
  /** Most played first. */
  teams: Array<{team: string; games: number; wins: number}>;
  roles: Array<{role: string; games: number; wins: number}>;
  totals: Record<string, number>;
  byTeam: Record<string, Record<string, number>>;
  byRole: Record<string, Record<string, number>>;
}

/** A button of the card: an option of one of the seat's prompts, by the prompt's key. */
export interface CardButton {
  label: string;
  style?: ButtonStyle;
  prompt: string;
  option: string;
}

/** What a game says on a seat's card ({@link GameUi.card}): plain text, no secret in it. */
export interface GameCard {
  /** The first line: what is asked, or what goes on, and where in the game. A phone's notification shows it. */
  title: string;
  /** The table, as this question needs it. A line too long for the screen is cut by the runtime. */
  table?: readonly string[];
  /** One line of advice, only where the buttons don't already say it. */
  advice?: string;
  /** Something about this seat's own part, beside whom the game waits for ("✅ 你投 3 小安"). */
  mine?: string;
  /**
   * Whom the game waits for: the runtime says it in one place, by number or, for many, how many. Left out where the
   * title says it, and wherever it is a secret.
   */
  waits?: readonly Seat[];
  /**
   * Like things to pick from, a button each (the seats of a vote), above `rows`: the runtime lays them out, as few to a
   * row as the screen has room for, so that each button is as wide as it can be.
   */
  choices?: readonly CardButton[];
  /** The other options, in rows: two to a row at most. */
  rows?: readonly (readonly CardButton[])[];
  /** The part of the game the table talk now belongs to ("第 2 輪"): a line of its own in the talk when it changes. */
  chapter?: string;
  /**
   * This seat is out of the game, and everyone knows: its phone stays silent where everyone else's rings alike, while
   * whom the game waits for is a secret (狼人殺's night).
   */
  out?: true;
}

/** One status section: its key (one message per key per chat) and what it shows now. */
export interface Section {
  key: string;
  message: UiMessage | null;
  /**
   * News everyone should see (P5's live check: a shot, a duel, a self-destruct edited into a section far up the chat
   * went unnoticed): when it differs from the section's `bump` in the seat's previous view, the section is sent again
   * at the bottom of the chat — the old one deleted, still silent — instead of edited in place. The chat doesn't grow.
   */
  bump?: string;
}

/** A role not built yet, or a picture that isn't a role: its id — its folder's name under `ART_DIR` — and its names. */
export interface ArtName {
  id: string;
  zh: string;
  en: string;
}

/**
 * What a game's role pictures may be called (20261012_role-images 04, 06): the folders the bot reads under
 * `ART_DIR/<game>/` — `roles/<id>/` and `extras/<id>/`, each a pool of pictures with any file names. The bot stays
 * generic: it tells a role it deals from one kept for later, and either from a misspelt folder ("did you mean…").
 */
export interface GameArt {
  /** Every role the game deals, by id (`roles/<id>`, the asset ids `GameUi.roleImage` names): its pictures are dealt. */
  roles: readonly string[];
  /** Roles not built yet whose ids are fixed — a reserved id is a promise: their pictures wait, kept for later. */
  reserved: readonly ArtName[];
  /** Pictures that aren't roles (a card back, the Lady of the Lake): `extras/<id>/`, kept for later. */
  extras: readonly ArtName[];
}

/**
 * A game as the registry holds it: its rules and its UI. The `any` defaults are what let one list hold games of
 * different types; each game is fully typed inside its own package.
 */
export interface GameDef<
  State = any,
  Action = any,
  Event extends GameEvent = any,
  Settings = any,
  View = any,
> {
  module: GameModule<State, Action, Event, Settings, View>;
  ui: GameUi<View, Action, Settings>;
  /**
   * The game's images: an absolute folder holding `manifest.json` (asset id → `{file, alt?}`) and the files (PNG or
   * JPEG), shipped with the game's package (`packages/game-<id>/assets/`) — the placeholders, the picture a role shows
   * while its folder under `ART_DIR` is empty. Absent: a game without pictures.
   */
  assets?: string;
  /** The ids its role pictures go by under `ART_DIR` ({@link GameArt}). Absent: a game without role art. */
  art?: GameArt;
}
