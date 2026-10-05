import {
  aroundTable,
  nextAround,
  passTurn,
  reject,
  speakerOf,
  startTurns,
  turnDeadline,
  turnsDone,
  type Command,
  type Deadline,
  type GameModule,
  type Outcome,
  type Prompt,
  type PromptOption,
  type Rejection,
  type Rng,
  type Seat,
  type SetupInput,
  type Turns,
  type Viewer,
} from '@boardless/engine';
import {
  isWolf,
  ROLES,
  seatsWith,
  TEAM_OF,
  winner,
  type EndReason,
  type RoleId,
  type Team,
} from './roles.js';
import {
  composition,
  DEFAULT_SETTINGS,
  werewolfSettings,
  type WerewolfSettings,
} from './settings.js';

/**
 * 狼人殺 as a pure decider (06), with the bot as 主持人 so that nobody sits out. The night runs **in parallel** — the
 * guard, the wolves and the seer at once, the witch as soon as the wolves have decided — and dawn resolves it
 * deterministically (06 §4). The day: each death's last words and ability (the hunter's shot), speeches round the
 * table, the exile vote with one PK, the idiot's reveal, and a win check after every single death (06 §5, §6).
 *
 * **What a glance at a phone may not tell (S4, the friends' game):** in person every living player gets the same night
 * prompt — the same text, the same buttons — and what their pick means is their role's, said only in the 👁 popup; the
 * dead get the same "last words / ability" step whether or not they have one, so a hunter who doesn't shoot stays
 * hidden. Picks that only a role can't change (the seer's, the witch's) are refused by a popup, never by a missing
 * button.
 */

/**
 * Where the game is. `day` is the moment between two of the day's steps — a dawn, a vote revealed, a death dealt with —
 * inside one command: the next event always moves it on, so no prompt, phase or deadline ever rests on it.
 */
export type Stage = 'setup' | 'night' | 'day' | 'death' | 'speech' | 'vote' | 'over';

/** A round of speeches and its vote: the day's, or the PK between the players a vote tied. */
export type Kind = 'day' | 'pk';

/** What a seat does tonight — fixed at nightfall. `decoy`: a "suspect" pick that does nothing (in person only). */
export type NightTask = 'kill' | 'guard' | 'check' | 'witch' | 'decoy';

export type DeathCause = 'wolves' | 'poison' | 'exile' | 'shot';

/** A choice: null = none yet; 0 = nobody (空刀, 空守, no check, no potion, abstain); n ≥ 1 = seat n. */
export type Choice = number | null;

/** The night being played. Everything but `n`, `since` and whether the wolves have decided is secret. */
export interface Night {
  n: number;
  since: number;
  /** The earliest dawn: in person a shortest night plus a few seconds at random (06 §4), so dawn tells nothing. */
  minEnd: number;
  /** How long after the last move dawn comes (in person, a few seconds at random; 0 online). */
  endDelay: number;
  /** Each seat's task tonight (index = seat − 1), fixed at nightfall. */
  tasks: Array<NightTask | null>;
  /** Each seat's pick tonight — the wolves', the guard's, the seer's, the witch's, the decoys' — changeable until ✅. */
  picks: Choice[];
  /** Whether each seat has confirmed its pick (✅ 確定): final, for every role (the live check, 2026-10-05). */
  confirmed: boolean[];
  /** The order of each seat's latest pick (1, 2, …; 0 = none yet): the fake wolves follow the latest. */
  order: number[];
  /** How many picks were made tonight (the next one's `order`). */
  moves: number;
  /** The wolves' decision: null until every living wolf has confirmed (or the deadline); 0 = no kill. */
  kill: Choice;
  /** When the wolves decided: the witch's turn begins. */
  killAt: number | null;
  /**
   * The witch said no to the antidote (her first question, ✅ on 🙅): her pick starts again, for the poison (the owner's
   * live check, 2026-10-05 — the narrator asks "救嗎？" and then "毒嗎？").
   */
  saveDeclined: boolean;
  /** The witch's decision: saving the wolves' target, or a poison (0 = none). */
  witch: {save: boolean; poison: number} | null;
  /** Every pick is in: dawn comes at this time. */
  dawnAt: number | null;
}

/** A death: who, how (the night's causes are secret until the end), and when. */
export interface Death {
  seat: Seat;
  cause: DeathCause;
  /** The night it happened in (night deaths), else null. */
  night: number | null;
  /** The day it happened on (the exile, the hunter's shot), else null. */
  day: number | null;
}

/** What one night came to, for the review (06 §11): secret until the end. */
export interface NightRecord {
  n: number;
  /** The guard's pick: null with no living guard (or none made), 0 = 空守. */
  guard: number | null;
  /** The wolves' kill: 0 = 空刀. */
  kill: number;
  save: boolean;
  /** 0 = no poison. */
  poison: number;
  check: {seer: Seat; target: Seat} | null;
  /** Who died at dawn, in seat order. */
  deaths: Seat[];
}

/** A dead player's step: their last words (when they have them) and the moment to use an ability. */
export interface DeathStep {
  seat: Seat;
  lastWords: boolean;
  /** The hunter's target before confirming: the hunter's alone. */
  aim: Seat | null;
}

/** The round of speeches being held. */
export type Speeches = Turns & {day: number; kind: Kind};

/**
 * The vote being held: whom it may exile, who votes, the ballots so far (secret until the reveal) and who has confirmed
 * theirs (public: the board's ✅).
 */
export interface Vote {
  day: number;
  kind: Kind;
  candidates: Seat[];
  voters: Seat[];
  /** Per seat: null = no pick yet (or not a voter); 0 = abstain; n = for seat n. Changeable until ✅. */
  ballots: Choice[];
  /** Per seat: the ballot is confirmed (✅ 確定) and final (the owner's live check, 2026-10-05). */
  confirmed: boolean[];
}

/** A vote, revealed (06 §5): every ballot, the most-voted candidates and whom it exiled. Public. */
export interface Reveal {
  day: number;
  kind: Kind;
  candidates: Seat[];
  voters: Seat[];
  /** Per seat: null = not a voter, or no vote in time (counted as abstaining); 0 = abstained; n = for seat n. */
  ballots: Choice[];
  /** The candidates with the most votes; empty when nobody voted for anyone. */
  top: Seat[];
  /** The one the vote put out (a revealed idiot included); null when nobody. */
  exiled: Seat | null;
  /** The one voted out showed the idiot's card and lives. */
  idiot: boolean;
  /**
   * The voters who hadn't confirmed when a deadline or ⏭️ revealed the vote: a pick they made counted, no pick was an
   * abstention. Absent in a game from before rules version 3.
   */
  late?: Seat[];
}

export interface Shot {
  day: number;
  hunter: Seat;
  target: Seat;
}

/**
 * Seats that didn't act before a deadline (or the host's ⏭️, or that had left the table) and got the documented
 * default (06 §3, R-G4): at night a pick made stands, else no action (the wolves' picks that are in decide); in a vote
 * a pick made counts, else an abstention; a speech or a last word ended, an ability not used — a hunter's unconfirmed
 * aim stands. A night's are secret: who had something to do at night would say who has a role.
 */
export interface Lapse {
  stage: 'night' | 'death' | 'speech' | 'vote';
  night: number;
  day: number;
  by: 'timeout' | 'host' | 'absent';
  seats: Seat[];
}

export interface WerewolfState {
  players: number;
  settings: WerewolfSettings;
  /** Per seat (index = seat − 1). Secret (S1). */
  roles: RoleId[];
  /** Who is alive (public). */
  alive: boolean[];
  stage: Stage;
  /** The current night, or the last one (0 before the first). */
  night: number;
  /** The current day, or the last one (0 before the first dawn). */
  day: number;
  /** When the current stage (or speech) began: its deadline counts from here. */
  since: number;
  tonight: Night | null;
  /** The witch's potions (secret). */
  antidote: boolean;
  poison: boolean;
  /** Whom the guard protected last night: not again tonight (null after a 空守 night). Secret. */
  guardLast: Seat | null;
  /** The seer's checks (secret: the seer's own; the result comes from the roles). */
  checks: Array<{night: number; seer: Seat; target: Seat}>;
  /** Every night so far, for the review (secret until the end). */
  nights: NightRecord[];
  deaths: Death[];
  /** The dead players whose step is still to come; the first is the current one during a death step. */
  queue: Seat[];
  /** What follows the steps: the day's speeches (after a dawn) or the night (after an exile). */
  afterQueue: 'speeches' | 'night';
  step: DeathStep | null;
  /** Who died at the last dawn: the speeches start after the lowest of them (06 §5). */
  dawnDeaths: Seat[];
  speeches: Speeches | null;
  vote: Vote | null;
  reveals: Reveal[];
  shots: Shot[];
  /** The idiot, once revealed (public). */
  idiot: Seat | null;
  /** The decoys' last "suspect" picks of each night (secret: for the fun stats). */
  suspects: Array<{night: number; seat: Seat; target: Seat}>;
  lapses: Lapse[];
  winner: Team | null;
  reason: EndReason | null;
}

export type WerewolfAction =
  /** A night pick (0 = nobody): what it means is the seat's role's (kill, protect, check, potion, suspect). */
  | {type: 'night'; target: number}
  /**
   * ✅ 確定: the seat's pick is final — tonight's (the seer's check and the witch's answer happen now), or its ballot in
   * the vote being held.
   */
  | {type: 'confirm'}
  /** The dying hunter aims, then confirms. */
  | {type: 'aim'; target: Seat}
  | {type: 'shoot'}
  /** The dying player's step ends: last words said, no ability used. */
  | {type: 'pass'}
  | {type: 'endSpeech'}
  /** A ballot (0 = abstain), changeable until ✅. */
  | {type: 'vote'; target: number}
  /**
   * The defaults for whoever hasn't acted in `phase` (refused once it has moved on): `timeout` from the deadline,
   * `skip` from the host's ⏭️ (or the system, for seats that left); `dawn` when a finished night's shortest length is up.
   */
  | {type: 'timeout'; phase: string}
  | {type: 'skip'; phase: string}
  | {type: 'dawn'; phase: string};

/**
 * The game's events (08 §3 as built). **Every seat's move at night is one `NightMove`**, whatever the role — a pick,
 * and then its ✅ confirmation (`confirm`), the wolves', the guard's, the seer's, a decoy's, the witch's potion — and
 * the wolves' decision and the night's end are folded from them, never events of their own after a seat's move: the
 * dispatch's log line names the seat and the event types (S6), and `WitchActed` or a `WolvesDecided` after a tap
 * would say who the witch or a wolf is. Dawn always comes from the system's own deadline, never with the last move.
 * The night's defaults are folded from `DefaultsApplied` itself, a system event: a `NightMove` for each seat it
 * confirmed would have counted how many of the awaited were wolves.
 */
export type WerewolfEvent =
  | {type: 'Dealt'; players: number; settings: WerewolfSettings; roles: RoleId[]}
  /** `endDelay`: how long after the last move dawn comes in person (06 §4), drawn at nightfall. */
  | {type: 'NightFell'; night: number; at: number; minEnd: number; endDelay: number}
  /**
   * A seat's move tonight (0 = nobody): a pick, or with `confirm` the pick made final; `save`: the witch's confirmed
   * answer to the antidote saves the wolves' target (her 🙅 to it moves her on to the poison). Secret.
   */
  | {type: 'NightMove'; seat: Seat; target: number; confirm: boolean; save: boolean; at: number}
  /** The wolves' decision at a deadline or the host's ⏭️ (a system move), from the picks that are in. Secret. */
  | {type: 'WolvesDecided'; target: number; at: number}
  /** The night's deaths in action order — the wolves', then the poison — with their causes (secret). */
  | {
      type: 'DawnBroke';
      night: number;
      deaths: Array<{seat: Seat; cause: 'wolves' | 'poison'}>;
      at: number;
    }
  | {type: 'StepBegan'; seat: Seat; lastWords: boolean; at: number}
  | {type: 'HunterAimed'; seat: Seat; target: Seat}
  | {type: 'HunterShot'; seat: Seat; target: Seat}
  | {type: 'StepPassed'; seat: Seat}
  | {type: 'SpeechesBegan'; day: number; kind: Kind; order: Seat[]; at: number}
  | {type: 'SpeechEnded'; seat: Seat; at: number}
  | {
      type: 'VoteBegan';
      day: number;
      kind: Kind;
      candidates: Seat[];
      voters: Seat[];
      at: number;
    }
  /** A ballot picked (secret until the reveal), changeable until confirmed. */
  | {type: 'VoteCast'; seat: Seat; target: number}
  /** ✅: the seat's ballot is final (who has confirmed is public, the board's ✅; what, not until the reveal). */
  | {type: 'VoteConfirmed'; seat: Seat}
  | {
      type: 'VotesRevealed';
      day: number;
      kind: Kind;
      ballots: Choice[];
      top: Seat[];
      exiled: Seat | null;
    }
  | {type: 'IdiotRevealed'; seat: Seat}
  | {type: 'Exiled'; seat: Seat}
  /** `at`: when, so a night the defaults complete gets its dawn. */
  | ({type: 'DefaultsApplied'; at: number} & Lapse)
  | {type: 'GameOver'; winner: Team; reason: EndReason};

/** A death as a viewer knows it: a night death's cause stays hidden until the end. */
export interface DeathView {
  seat: Seat;
  night: number | null;
  day: number | null;
  cause: DeathCause | null;
}

/** What one viewer may know (S1). */
export interface WerewolfView {
  players: number;
  stage: Stage;
  night: number;
  day: number;
  /** The roles in play, in the game's order. Public: everyone knows the setup, nobody who has what. */
  inPlay: RoleId[];
  /** The table's rules (public: /rules says them). */
  settings: TableRules;
  alive: boolean[];
  deaths: DeathView[];
  /** Tonight: whether the wolves have decided — public, like a narrator's "狼人請閉眼". */
  wolvesDecided: boolean;
  /** The current dead player's step (public: every death gets one). */
  step: {seat: Seat; lastWords: boolean} | null;
  speeches: {day: number; kind: Kind; order: Seat[]; at: number; speaker: Seat | null} | null;
  /**
   * The vote being held: who may be voted out, who votes, who has voted (confirmed: ✅) — never how, nor who has only
   * picked, until the reveal.
   */
  vote: {day: number; kind: Kind; candidates: Seat[]; voters: Seat[]; voted: Seat[]} | null;
  reveals: Reveal[];
  shots: Shot[];
  idiot: Seat | null;
  /** The defaults applied by day (public); a night's only once the game is over. */
  lapses: Lapse[];
  winner: Team | null;
  reason: EndReason | null;
  /** Every seat's role: in the omniscient view, and in every view once the game is over. */
  roles: RoleId[] | null;
  /** Every night's actions: in the omniscient view only (the review). */
  nights: NightRecord[] | null;
  /** The viewer's seat and what only that seat knows. */
  me: Seat | null;
  myRole: RoleId | null;
  myTeam: Team | null;
  /** Tonight's task (the 👁 says what a pick means). */
  task: NightTask | null;
  /** Tonight's pick (the witch's: whom she saves or poisons; 0 = nobody). */
  myPick: Choice;
  /** Whether tonight's pick is final: confirmed (✅), or — a wolf's — overtaken by the pack's decision. */
  myConfirmed: boolean;
  /** A wolf's pack: every wolf seat, the viewer's included. */
  pack: Seat[] | null;
  /** A wolf, tonight: each living wolf's pick and whether it is confirmed, live, until the wolves have decided. */
  packPicks: Array<{seat: Seat; pick: Choice; confirmed: boolean}> | null;
  /** Tonight's target: to the wolves once decided, and to the witch while she may see it (0 = 空刀). */
  kill: Choice;
  /** The seer's checks and what each showed. */
  checks: Array<{night: number; target: Seat; wolf: boolean}> | null;
  /** The witch's potions, and whether her turn tonight is open, and what she did with it. */
  potions: {antidote: boolean; poison: boolean} | null;
  witchTurn: boolean;
  /** The witch's question now: the antidote first (when she can save), then the poison. */
  witchAsks: 'save' | 'poison' | null;
  witchDone: {save: boolean; poison: number} | null;
  /** The guard's pick of last night (not again tonight). */
  guardLast: Seat | null;
  /** A dying hunter: whether they may shoot (not if poisoned), and their aim before confirming. */
  canShoot: boolean | null;
  aim: Seat | null;
  /** The viewer's ballot in the vote being held, until it is revealed, and whether it is confirmed. */
  myVote: Choice;
  myVoteConfirmed: boolean;
  /** Every role, for a dead viewer when the table plays with 上帝視角 (in the 👁 popup only). */
  deadSight: RoleId[] | null;
}

/** The settings a view carries: the public rules of the table. */
export type TableRules = Pick<
  WerewolfSettings,
  | 'win'
  | 'witchSelfSave'
  | 'witchSeesAfterSave'
  | 'guardSaveClash'
  | 'lastWords'
  | 'wolfSplit'
  | 'exileTie'
  | 'idiotImmune'
  | 'deadSeeAll'
  | 'decoys'
  | 'timers'
>;

const seatsOf = (players: number): Seat[] => Array.from({length: players}, (_, i) => i + 1);
const isSeat = (state: WerewolfState, seat: number): boolean =>
  Number.isInteger(seat) && seat >= 1 && seat <= state.players;
const livingSeats = (state: WerewolfState): Seat[] =>
  seatsOf(state.players).filter((s) => state.alive[s - 1]);
const isLiving = (state: WerewolfState, seat: number): boolean =>
  isSeat(state, seat) && state.alive[seat - 1] === true;
const livingWolves = (state: WerewolfState): Seat[] =>
  livingSeats(state).filter((s) => isWolf(state.roles[s - 1]));
const fold = (state: WerewolfState, events: readonly WerewolfEvent[]): WerewolfState =>
  events.reduce(evolve, state);
const sortSeats = (seats: readonly Seat[]): Seat[] => [...seats].sort((a, b) => a - b);

function initial(): WerewolfState {
  return {
    players: 0,
    settings: DEFAULT_SETTINGS,
    roles: [],
    alive: [],
    stage: 'setup',
    night: 0,
    day: 0,
    since: 0,
    tonight: null,
    antidote: false,
    poison: false,
    guardLast: null,
    checks: [],
    nights: [],
    deaths: [],
    queue: [],
    afterQueue: 'speeches',
    step: null,
    dawnDeaths: [],
    speeches: null,
    vote: null,
    reveals: [],
    shots: [],
    idiot: null,
    suspects: [],
    lapses: [],
    winner: null,
    reason: null,
  };
}

/** What a living seat does tonight, from its role (and the witch's potions) at nightfall. */
function taskAtNightfall(state: WerewolfState, seat: Seat): NightTask | null {
  if (!state.alive[seat - 1]) return null;
  switch (state.roles[seat - 1]) {
    case 'wolf':
      return 'kill';
    case 'guard':
      return 'guard';
    case 'seer':
      return 'check';
    case 'witch':
      if (state.antidote || state.poison) return 'witch';
      break;
    default:
      break;
  }
  return state.settings.decoys ? 'decoy' : null;
}

const taskOf = (state: WerewolfState, seat: Seat): NightTask | null =>
  state.tonight?.tasks[seat - 1] ?? null;

/** Whether the witch may save herself tonight (06 §3). */
function selfSave(state: WerewolfState): boolean {
  const rule = state.settings.witchSelfSave;
  return rule === 'always' || (rule === 'first_night' && state.night === 1);
}

/** Whether the witch learns the wolves' target: while she has the antidote, or always with the house rule. */
const witchSees = (state: WerewolfState): boolean =>
  state.antidote || state.settings.witchSeesAfterSave;

/**
 * The witch's question now, in the narrator's order (the owner's live check, 2026-10-05: "救嗎？" then "毒嗎？"): the
 * antidote while she can save tonight's target and hasn't said no, then the poison — she may use it on a night she
 * still holds the antidote, on anyone but herself, the wolves' target too; one potion a night. Null before the wolves
 * decide and once she is done.
 */
function witchAsks(state: WerewolfState): 'save' | 'poison' | null {
  const night = state.tonight;
  if (!night || night.kill === null || night.witch !== null) return null;
  const witch = night.tasks.indexOf('witch') + 1;
  if (witch === 0) return null;
  const canSave = state.antidote && night.kill > 0 && (night.kill !== witch || selfSave(state));
  return canSave && !night.saveDeclined ? 'save' : 'poison';
}

/**
 * The living seats the night still waits for: the wolves until they decide, then the witch; the others until they
 * have confirmed their pick.
 */
function pendingAtNight(state: WerewolfState): Seat[] {
  const night = state.tonight;
  if (!night || state.stage !== 'night') return [];
  return seatsOf(state.players).filter((seat) => {
    switch (night.tasks[seat - 1]) {
      case 'kill':
        return night.kill === null && !night.confirmed[seat - 1];
      case 'guard':
      case 'check':
      case 'decoy':
        return !night.confirmed[seat - 1];
      case 'witch':
        return night.kill !== null && night.witch === null;
      default:
        return false;
    }
  });
}

/** The picks most made (空刀 counts as a pick), from a list of picks: one target, or the tied ones. */
function leaders(picks: readonly number[]): number[] {
  if (picks.length === 0) return [];
  const tally = new Map<number, number>();
  for (const p of picks) tally.set(p, (tally.get(p) ?? 0) + 1);
  const best = Math.max(...tally.values());
  return [...tally].filter(([, n]) => n === best).map(([p]) => p);
}

/** The living wolves' picks that are in (confirmed or not). */
function packPicksIn(state: WerewolfState): number[] {
  const night = state.tonight!;
  return livingWolves(state).flatMap((w) => {
    const p = night.picks[w - 1];
    return p === null || p === undefined ? [] : [p];
  });
}

/**
 * The wolves' decision from the picks that are in (06 §4): the target most of them picked — 空刀 counts as a pick —
 * and a tie is no kill; or, under the 'agree' house rule, no kill unless every pick is the same. Once every wolf has
 * confirmed there is no tie to break: the last one to confirm can't leave one (`decide`).
 */
function wolfKill(state: WerewolfState): number {
  const picks = packPicksIn(state);
  if (picks.length === 0) return 0;
  if (state.settings.wolfSplit === 'agree')
    return picks.every((p) => p === picks[0]) ? picks[0]! : 0;
  const top = leaders(picks);
  return top.length === 1 ? top[0]! : 0;
}

/** Whether a dead player may use an ability now: the hunter, unless poisoned (06 §1). */
function canShoot(state: WerewolfState, seat: Seat): boolean {
  if (state.roles[seat - 1] !== 'hunter') return false;
  const death = state.deaths.find((d) => d.seat === seat);
  return (
    death !== undefined && death.cause !== 'poison' && !state.shots.some((s) => s.hunter === seat)
  );
}

/** Whether a death comes with last words (06 §3): the night's by the house rule; every day death (exile, shot). */
function hasLastWords(state: WerewolfState, seat: Seat): boolean {
  const death = state.deaths.find((d) => d.seat === seat);
  if (!death || death.night === null) return true;
  switch (state.settings.lastWords) {
    case 'always':
      return true;
    case 'never':
      return false;
    default:
      return death.night === 1;
  }
}

/**
 * Night falls (06 §4). In person the shortest night ends a few seconds at random after its minimum, and dawn comes a
 * few seconds at random after the last move — both drawn now, so dawn says nothing about who acted last.
 */
function nightFalls(state: WerewolfState, now: number, rng: Rng): WerewolfEvent {
  const min = state.settings.nightMin;
  return {
    type: 'NightFell',
    night: state.night + 1,
    at: now,
    minEnd: min > 0 ? now + min * 1000 + rng.int(10_001) : now,
    endDelay: min > 0 ? 3000 + rng.int(5001) : 0,
  };
}

/** Every pick is in once the wolves have decided and nobody else is waited for. */
const nightComplete = (state: WerewolfState): boolean =>
  state.tonight !== null && state.tonight.kill !== null && pendingAtNight(state).length === 0;

/**
 * The night as one more move (or the wolves' decision at a deadline) leaves it, at `at`: once every pick is in, dawn
 * is set — at once online; in person a few seconds after the last move and never before the shortest night (06 §4,
 * §9). The system's 'dawn' deadline brings it.
 */
function settleNight(state: WerewolfState, at: number): WerewolfState {
  const night = state.tonight;
  if (!night || night.dawnAt !== null || !nightComplete(state)) return state;
  const dawnAt = state.settings.nightMin > 0 ? Math.max(night.minEnd, at + night.endDelay) : at;
  return {...state, tonight: {...night, dawnAt}};
}

/**
 * A seat's move tonight, folded by its task. A pick only changes the seat's pick; a confirmation makes it final.
 */
function nightMove(
  state: WerewolfState,
  event: Extract<WerewolfEvent, {type: 'NightMove'}>,
): WerewolfState {
  const night = state.tonight!;
  const i = event.seat - 1;
  if (event.confirm) return confirmPick(state, event.seat, event.target, event.at, false);
  const moves = night.moves + 1;
  return {
    ...state,
    tonight: {
      ...night,
      picks: night.picks.with(i, event.target),
      order: night.order.with(i, moves),
      moves,
    },
  };
}

/**
 * A seat's pick made final, by its ✅ or by the night's defaults (`lapsed`): the seer's check is recorded for good; the
 * witch's answer is taken — the antidote's save, or her 🙅 to it, after which her pick starts again for the poison
 * (unless it is gone, or a deadline ends her night); and the last living wolf's confirmation completes the pack's
 * decision, which opens the witch's turn.
 */
function confirmPick(
  state: WerewolfState,
  seat: Seat,
  target: number,
  at: number,
  lapsed: boolean,
): WerewolfState {
  const night = state.tonight!;
  const i = seat - 1;
  const task = night.tasks[i];
  const final: Night = {
    ...night,
    picks: night.picks.with(i, target),
    confirmed: night.confirmed.with(i, true),
  };
  if (task === 'witch') {
    const asks = witchAsks(state);
    const save = asks === 'save' && target > 0 && target === night.kill;
    if (asks === 'save' && !save && state.poison && !lapsed) {
      return {...state, tonight: {...night, saveDeclined: true, picks: night.picks.with(i, null)}};
    }
    const poison = asks === 'poison' ? target : 0;
    return {
      ...state,
      antidote: state.antidote && !save,
      poison: state.poison && poison === 0,
      tonight: {...final, witch: {save, poison}},
    };
  }
  const check = task === 'check' && target > 0 ? [{night: night.n, seer: seat, target}] : [];
  const confirmed: WerewolfState = {...state, checks: [...state.checks, ...check], tonight: final};
  if (task !== 'kill' || night.kill !== null) return confirmed;
  const decided = livingWolves(confirmed).every((w) => final.confirmed[w - 1]);
  return decided
    ? {...confirmed, tonight: {...final, kill: wolfKill(confirmed), killAt: at}}
    : confirmed;
}

/**
 * The night's defaults (a deadline, ⏭️, seats that left), folded from `DefaultsApplied`: whoever it names keeps the
 * pick they made, confirmed, else makes none — the witch's night ends there, whichever question she was on. The
 * wolves are left to the `WolvesDecided` that follows.
 */
function nightDefaults(state: WerewolfState, seats: readonly Seat[], at: number): WerewolfState {
  let s = state;
  for (const seat of seats) {
    const task = s.tonight!.tasks[seat - 1];
    if (task === null || task === undefined || task === 'kill') continue;
    if (task === 'witch' && witchAsks(s) === null) continue;
    s = confirmPick(s, seat, s.tonight!.picks[seat - 1] ?? 0, at, true);
  }
  return settleNight(s, at);
}

/**
 * Dawn (06 §4): the wolves' target dies unless guarded or saved — both at once (同守同救) kills by default — and the
 * poisoned dies whatever the guard did; the poison and the wolves on one seat are one death, by poison (the hunter
 * can't shoot). A win check after each death in action order: the wolves' kill first, then the poison.
 */
function dawn(state: WerewolfState, now: number, rng: Rng): WerewolfEvent[] {
  const night = state.tonight!;
  const guard = seatsWith(state.roles, 'guard').find((s) => night.tasks[s - 1] === 'guard');
  const guarded = guard === undefined ? null : night.picks[guard - 1];
  const kill = night.kill ?? 0;
  const save = night.witch?.save ?? false;
  const poison = night.witch?.poison ?? 0;
  const deaths: Array<{seat: Seat; cause: 'wolves' | 'poison'}> = [];
  if (kill > 0) {
    const protectedBy = guarded === kill;
    const dies =
      protectedBy && save ? state.settings.guardSaveClash === 'dies' : !protectedBy && !save;
    if (poison === kill) deaths.push({seat: kill, cause: 'poison'});
    else if (dies) deaths.push({seat: kill, cause: 'wolves'});
  }
  if (poison > 0 && poison !== kill) deaths.push({seat: poison, cause: 'poison'});
  const events: WerewolfEvent[] = [{type: 'DawnBroke', night: night.n, deaths, at: now}];
  const alive = [...state.alive];
  for (const d of deaths) {
    alive[d.seat - 1] = false;
    const won = winner(state.roles, alive, state.settings.win);
    if (won) return [...events, {type: 'GameOver', ...won}];
  }
  return [...events, ...proceed(fold(state, events), now, rng)];
}

/**
 * What comes next once a death is dealt with: the next dead player's step, else the day's speeches (after a dawn) or
 * the night (after an exile).
 */
function proceed(state: WerewolfState, now: number, rng: Rng): WerewolfEvent[] {
  const next = state.queue[0];
  if (next !== undefined) {
    return [{type: 'StepBegan', seat: next, lastWords: hasLastWords(state, next), at: now}];
  }
  return state.afterQueue === 'speeches'
    ? [beginSpeeches(state, now, rng)]
    : [nightFalls(state, now, rng)];
}

/**
 * The day's speeches (06 §5): round the table clockwise, starting after the lowest-numbered seat that died in the
 * night — on a 平安夜, from a living seat at random.
 */
function beginSpeeches(state: WerewolfState, now: number, rng: Rng): WerewolfEvent {
  const living = (s: Seat) => state.alive[s - 1] === true;
  const lowest = state.dawnDeaths.length > 0 ? Math.min(...state.dawnDeaths) : undefined;
  const start =
    (lowest !== undefined ? nextAround(state.players, lowest, living) : undefined) ??
    rng.pick(livingSeats(state));
  return {
    type: 'SpeechesBegan',
    day: state.day,
    kind: 'day',
    order: aroundTable(state.players, start, living),
    at: now,
  };
}

/**
 * The vote after a round of speeches (06 §5): every living player but a revealed idiot votes, for any living player
 * but a revealed idiot the table protects; in a PK only the tied are candidates, and they don't vote.
 */
function beginVote(state: WerewolfState, now: number, rng: Rng): WerewolfEvent[] {
  const round = state.speeches!;
  const living = livingSeats(state);
  const voters = living.filter((s) => s !== state.idiot);
  const candidates =
    round.kind === 'pk'
      ? sortSeats(round.order)
      : living.filter((s) => !(s === state.idiot && state.settings.idiotImmune));
  const began: WerewolfEvent = {
    type: 'VoteBegan',
    day: state.day,
    kind: round.kind,
    candidates,
    voters: round.kind === 'pk' ? voters.filter((s) => !candidates.includes(s)) : voters,
    at: now,
  };
  const after = fold(state, [began]);
  // A PK with nobody left to vote: nobody is exiled.
  return after.vote!.voters.length === 0 ? [began, ...reveal(after, now, rng)] : [began];
}

/**
 * The reveal (06 §5): the candidate with the most votes is exiled; a tie goes to one PK (the house rule), and a tie
 * there, or nobody voted for, exiles nobody. An idiot exiled shows the card and survives; anyone else dies — a win
 * check — and gets their last words.
 */
function reveal(state: WerewolfState, now: number, rng: Rng): WerewolfEvent[] {
  const vote = state.vote!;
  const counts = vote.candidates.map((c) => vote.ballots.filter((b) => b === c).length);
  const best = Math.max(0, ...counts);
  const top = best > 0 ? vote.candidates.filter((_, i) => counts[i] === best) : [];
  const exiled = top.length === 1 ? top[0]! : null;
  const events: WerewolfEvent[] = [
    {
      type: 'VotesRevealed',
      day: vote.day,
      kind: vote.kind,
      ballots: vote.ballots,
      top,
      exiled,
    },
  ];
  if (exiled !== null) {
    if (state.roles[exiled - 1] === 'idiot' && state.idiot !== exiled) {
      return [...events, {type: 'IdiotRevealed', seat: exiled}, nightFalls(state, now, rng)];
    }
    events.push({type: 'Exiled', seat: exiled});
    const after = fold(state, events);
    const won = winner(after.roles, after.alive, after.settings.win);
    if (won) return [...events, {type: 'GameOver', ...won}];
    return [...events, ...proceed(after, now, rng)];
  }
  if (top.length > 1 && vote.kind === 'day' && state.settings.exileTie === 'pk') {
    return [
      ...events,
      {type: 'SpeechesBegan', day: vote.day, kind: 'pk', order: sortSeats(top), at: now},
    ];
  }
  return [...events, nightFalls(state, now, rng)];
}

/** The hunter's shot: the target dies — a win check — and has their last words (a day death). */
function shoot(
  state: WerewolfState,
  hunter: Seat,
  target: Seat,
  now: number,
  rng: Rng,
): WerewolfEvent[] {
  const events: WerewolfEvent[] = [{type: 'HunterShot', seat: hunter, target}];
  const after = fold(state, events);
  const won = winner(after.roles, after.alive, after.settings.win);
  if (won) return [...events, {type: 'GameOver', ...won}];
  return [...events, ...proceed(after, now, rng)];
}

function pass(state: WerewolfState, seat: Seat, now: number, rng: Rng): WerewolfEvent[] {
  const events: WerewolfEvent[] = [{type: 'StepPassed', seat}];
  return [...events, ...proceed(fold(state, events), now, rng)];
}

function endSpeech(state: WerewolfState, seat: Seat, now: number, rng: Rng): WerewolfEvent[] {
  const events: WerewolfEvent[] = [{type: 'SpeechEnded', seat, at: now}];
  const after = fold(state, events);
  return turnsDone(after.speeches!) ? [...events, ...beginVote(after, now, rng)] : events;
}

/** Who the game is waiting for now (06 §12). At night it is never shown: it would say who has a role. */
function awaited(state: WerewolfState): Seat[] {
  switch (state.stage) {
    case 'night':
      return pendingAtNight(state);
    case 'death':
      return state.step ? [state.step.seat] : [];
    case 'speech': {
      const speaker = state.speeches ? speakerOf(state.speeches) : null;
      return speaker === null ? [] : [speaker];
    }
    case 'vote':
      return state.vote ? state.vote.voters.filter((s) => !state.vote!.confirmed[s - 1]) : [];
    default:
      return [];
  }
}

/**
 * The documented defaults (06 §3, §12; R-G4) for whoever the game waits for: at night a pick made stands, else no
 * action — the wolves decide from the picks that are in, and the witch's turn then opens with a deadline of its own —
 * in a vote a pick made counts and a missing one is an abstention, a speech or a last word ends, and an ability goes
 * unused unless the hunter had aimed (the aim stands, like Avalon's Assassin's pick).
 */
function defaults(
  state: WerewolfState,
  by: Lapse['by'],
  now: number,
  rng: Rng,
): WerewolfEvent[] | Rejection {
  const seats = awaited(state);
  if (seats.length === 0) return reject('stale');
  const lapse = (stage: Lapse['stage']): WerewolfEvent => ({
    type: 'DefaultsApplied',
    stage,
    night: state.night,
    day: state.day,
    by,
    seats,
    at: now,
  });
  switch (state.stage) {
    case 'night': {
      // Whoever hasn't confirmed: a pick made stands (like Avalon's Lady and Assassin), else no move — folded from the
      // system's own event (`nightDefaults`), so no seat's tap is linked to it and nothing counts the wolves among
      // them. A wolf who didn't pick counts out — the picks that are in decide — and then the witch's turn begins,
      // with a deadline of its own.
      const events: WerewolfEvent[] = [lapse('night')];
      if (state.tonight!.kill === null)
        events.push({type: 'WolvesDecided', target: wolfKill(state), at: now});
      return events;
    }
    case 'death': {
      const step = state.step!;
      const after = fold(state, [lapse('death')]);
      return [
        lapse('death'),
        ...(step.aim !== null && canShoot(state, step.seat)
          ? shoot(after, step.seat, step.aim, now, rng)
          : pass(after, step.seat, now, rng)),
      ];
    }
    case 'speech': {
      const after = fold(state, [lapse('speech')]);
      return [lapse('speech'), ...endSpeech(after, seats[0]!, now, rng)];
    }
    case 'vote': {
      // An unconfirmed pick counts; a missing vote counts as abstaining (06 §12) — the ballot stays empty, so the
      // reveal says it was missed.
      const after = fold(state, [lapse('vote')]);
      return [lapse('vote'), ...reveal(after, now, rng)];
    }
    default:
      return reject('wrong_stage');
  }
}

/** The phase (the step moves when it changes): the night; each dead player's step; each speech; each vote. */
function phaseOf(state: WerewolfState): string {
  switch (state.stage) {
    case 'night':
      return `night:${state.night}`;
    case 'death':
      return `death:${state.step?.seat ?? 0}`;
    case 'speech': {
      const round = state.speeches;
      return `speech:${state.day}:${round?.kind ?? 'day'}:${round ? (speakerOf(round) ?? 0) : 0}`;
    }
    case 'vote':
      return `vote:${state.day}:${state.vote?.kind ?? 'day'}`;
    default:
      return state.stage;
  }
}

/** A seat's ✅ tonight: its pick made final — `save` when it is the witch's yes to the antidote. */
function confirmMove(state: WerewolfState, seat: Seat, now: number): WerewolfEvent {
  const night = state.tonight!;
  const target = night.picks[seat - 1] ?? 0;
  const save =
    night.tasks[seat - 1] === 'witch' &&
    witchAsks(state) === 'save' &&
    target > 0 &&
    target === night.kill;
  return {type: 'NightMove', seat, target, confirm: true, save, at: now};
}

/**
 * A night pick: its meaning is the seat's task tonight, and whatever it means it is one `NightMove` (S6). It can be
 * changed until ✅; a confirmed pick is final for every role. Every refusal that would say a role is secret: never
 * logged, a popup like any other.
 */
function nightPick(
  state: WerewolfState,
  me: Seat,
  target: number,
  now: number,
): WerewolfEvent[] | Rejection {
  const night = state.tonight;
  if (state.stage !== 'night' || !night) return reject('wrong_stage');
  if (!state.alive[me - 1]) return reject('dead');
  const task = night.tasks[me - 1] ?? null;
  if (task === null) return reject('no_task', undefined, true);
  // The same refusal for every role: everyone confirms (in person, every prompt keeps its buttons all night).
  if (night.confirmed[me - 1]) return reject('confirmed');
  if (target !== 0 && !isLiving(state, target)) return reject('not_alive', {seat: target});
  const move: WerewolfEvent[] = [
    {type: 'NightMove', seat: me, target, confirm: false, save: false, at: now},
  ];
  const same = night.picks[me - 1] === target;
  switch (task) {
    case 'kill':
      // A wolf past a deadline's decision (the pack decides at the last confirmation otherwise).
      if (night.kill !== null) return reject('wolves_done', undefined, true);
      return same ? [] : move;
    case 'guard':
      // "Not the same player two nights running" doesn't count a 空守 night (06 §12).
      if (target !== 0 && target === state.guardLast) {
        return reject('guard_repeat', {seat: target}, true);
      }
      return same ? [] : move;
    case 'check':
      if (target === me) return reject('seer_self', undefined, true);
      return same ? [] : move;
    case 'witch': {
      if (night.kill === null) return reject('witch_wait', undefined, true);
      if (target !== 0) {
        if (witchAsks(state) === 'save') {
          // The antidote first: the wolves' target, or 🙅 — the poison is asked about next.
          if (target !== night.kill) return reject('witch_save_only', {seat: night.kill}, true);
        } else {
          if (!state.poison) return reject('witch_no_poison', undefined, true);
          if (target === me) return reject('witch_poison_self', undefined, true);
        }
      }
      return same ? [] : move;
    }
    case 'decoy':
      return same ? [] : move;
  }
}

/**
 * ✅ 確定 at night (the live check, 2026-10-05): the seat's pick becomes final — the seer's check and the witch's answer
 * take effect now. The pack decides once every living wolf has confirmed, so **the last wolf to confirm can't leave the
 * pack split**: under 'plurality' not a tie (they join one of the tied picks — there always is one), under 'agree'
 * not a pick that differs from one already confirmed. Both refusals are secret: only a wolf gets them.
 */
function nightConfirm(state: WerewolfState, me: Seat, now: number): WerewolfEvent[] | Rejection {
  const night = state.tonight;
  if (state.stage !== 'night' || !night) return reject('wrong_stage');
  if (!state.alive[me - 1]) return reject('dead');
  const task = night.tasks[me - 1] ?? null;
  if (task === null) return reject('no_task', undefined, true);
  if (night.confirmed[me - 1]) return reject('confirmed');
  const mine = night.picks[me - 1] ?? null;
  if (task === 'kill' && night.kill !== null) return reject('wolves_done', undefined, true);
  if (task === 'witch' && night.kill === null) return reject('witch_wait', undefined, true);
  if (mine === null) return reject('no_pick');
  if (task === 'kill') {
    const others = livingWolves(state).filter((w) => w !== me);
    const confirmedPicks = others
      .filter((w) => night.confirmed[w - 1])
      .map((w) => night.picks[w - 1] ?? 0);
    if (state.settings.wolfSplit === 'agree') {
      const theirs = confirmedPicks.find((p) => p !== mine);
      if (theirs !== undefined) return reject('wolf_agree', {target: theirs}, true);
    } else if (confirmedPicks.length === others.length) {
      const top = leaders([...confirmedPicks, mine]);
      if (top.length > 1) {
        return reject('wolf_tie', {tied: sortSeats(top).join(',')}, true);
      }
    }
  }
  return [confirmMove(state, me, now)];
}

/** Why a seat may not vote in the vote being held: a revealed idiot, a PK candidate, the dead. */
function voterRejection(state: WerewolfState, me: Seat): Rejection | undefined {
  const vote = state.vote!;
  if (vote.voters.includes(me)) return undefined;
  return reject(me === state.idiot ? 'idiot_no_vote' : state.alive[me - 1] ? 'not_voter' : 'dead');
}

/**
 * ✅ 確定 in a vote (the owner's live check, 2026-10-05: a tap by mistake was a vote cast): the ballot is final, and the
 * last confirmation reveals the vote.
 */
function voteConfirm(
  state: WerewolfState,
  me: Seat,
  now: number,
  rng: Rng,
): WerewolfEvent[] | Rejection {
  const vote = state.vote;
  if (state.stage !== 'vote' || !vote) return reject('wrong_stage');
  const refused = voterRejection(state, me);
  if (refused) return refused;
  if (vote.confirmed[me - 1]) return reject('vote_confirmed');
  if (vote.ballots[me - 1] === null) return reject('no_pick');
  const done: WerewolfEvent = {type: 'VoteConfirmed', seat: me};
  const after = fold(state, [done]);
  const last = after.vote!.voters.every((s) => after.vote!.confirmed[s - 1]);
  return last ? [done, ...reveal(after, now, rng)] : [done];
}

function decide(
  state: WerewolfState,
  command: Command<WerewolfAction>,
  rng: Rng,
): WerewolfEvent[] | Rejection {
  if (state.stage === 'over') return reject('game_over');
  if (state.stage === 'setup') return reject('not_started');
  const {actor, action, now} = command;
  if (action.type === 'timeout' || action.type === 'skip' || action.type === 'dawn') {
    const allowed =
      action.type === 'skip' ? actor === 'host' || actor === 'system' : actor === 'system';
    if (!allowed) return reject('not_a_seat');
    if (action.phase !== phaseOf(state)) return reject('stale');
    if (action.type === 'dawn') {
      const night = state.tonight;
      if (state.stage !== 'night' || !night || night.dawnAt === null) return reject('stale');
      return dawn(state, now, rng);
    }
    const by = action.type === 'timeout' ? 'timeout' : actor === 'host' ? 'host' : 'absent';
    return defaults(state, by, now, rng);
  }
  if (typeof actor !== 'object' || !isSeat(state, actor.seat)) return reject('not_a_seat');
  const me = actor.seat;
  switch (action.type) {
    case 'night':
      return nightPick(state, me, action.target, now);
    case 'confirm':
      return state.stage === 'vote'
        ? voteConfirm(state, me, now, rng)
        : nightConfirm(state, me, now);
    case 'aim':
    case 'shoot': {
      if (state.stage !== 'death' || state.step?.seat !== me) return reject('not_your_turn');
      if (!canShoot(state, me)) {
        // Either refusal would say what the player is: neither is ever logged (S6).
        return reject(
          state.roles[me - 1] === 'hunter' ? 'poisoned' : 'no_ability',
          undefined,
          true,
        );
      }
      if (action.type === 'aim') {
        if (!isLiving(state, action.target)) return reject('not_alive', {seat: action.target});
        if (state.step.aim === action.target) return [];
        return [{type: 'HunterAimed', seat: me, target: action.target}];
      }
      if (state.step.aim === null) return reject('no_aim', undefined, true);
      return shoot(state, me, state.step.aim, now, rng);
    }
    case 'pass':
      if (state.stage !== 'death' || state.step?.seat !== me) return reject('not_your_turn');
      return pass(state, me, now, rng);
    case 'endSpeech':
      if (state.stage !== 'speech' || !state.speeches || speakerOf(state.speeches) !== me) {
        return reject('not_speaker');
      }
      return endSpeech(state, me, now, rng);
    case 'vote': {
      // A pick, changeable until ✅ (`voteConfirm`).
      const vote = state.vote;
      if (state.stage !== 'vote' || !vote) return reject('wrong_stage');
      const refused = voterRejection(state, me);
      if (refused) return refused;
      if (vote.confirmed[me - 1]) return reject('vote_confirmed');
      if (action.target !== 0 && !vote.candidates.includes(action.target)) {
        return reject('vote_target', {seat: action.target});
      }
      if (vote.ballots[me - 1] === action.target) return [];
      return [{type: 'VoteCast', seat: me, target: action.target}];
    }
    default:
      return reject('unknown_action');
  }
}

/** The night just ended, as the review will tell it. */
function nightRecord(state: WerewolfState, deaths: readonly Seat[]): NightRecord {
  const night = state.tonight!;
  const guard = seatsWith(state.roles, 'guard').find((s) => night.tasks[s - 1] === 'guard');
  const seer = seatsWith(state.roles, 'seer').find((s) => night.tasks[s - 1] === 'check');
  const check = seer === undefined ? 0 : (night.picks[seer - 1] ?? 0);
  return {
    n: night.n,
    guard: guard === undefined ? null : (night.picks[guard - 1] ?? null),
    kill: night.kill ?? 0,
    save: night.witch?.save ?? false,
    poison: night.witch?.poison ?? 0,
    check: seer !== undefined && check > 0 ? {seer, target: check} : null,
    deaths: sortSeats(deaths),
  };
}

function evolve(state: WerewolfState, event: WerewolfEvent): WerewolfState {
  switch (event.type) {
    case 'Dealt':
      return {
        ...initial(),
        players: event.players,
        settings: event.settings,
        roles: event.roles,
        alive: Array<boolean>(event.players).fill(true),
        // The witch's two potions, when she plays.
        antidote: event.roles.includes('witch'),
        poison: event.roles.includes('witch'),
      };
    case 'NightFell':
      return {
        ...state,
        stage: 'night',
        night: event.night,
        since: event.at,
        step: null,
        speeches: null,
        vote: null,
        tonight: {
          n: event.night,
          since: event.at,
          minEnd: event.minEnd,
          endDelay: event.endDelay,
          tasks: seatsOf(state.players).map((s) => taskAtNightfall(state, s)),
          picks: Array<Choice>(state.players).fill(null),
          confirmed: Array<boolean>(state.players).fill(false),
          order: Array<number>(state.players).fill(0),
          moves: 0,
          kill: null,
          killAt: null,
          saveDeclined: false,
          witch: null,
          dawnAt: null,
        },
      };
    case 'NightMove':
      return settleNight(nightMove(state, event), event.at);
    case 'WolvesDecided':
      return settleNight(
        {...state, tonight: {...state.tonight!, kill: event.target, killAt: event.at}},
        event.at,
      );
    case 'DawnBroke': {
      const night = state.tonight!;
      const dead = event.deaths.map((d) => d.seat);
      const guard = seatsWith(state.roles, 'guard').find((s) => night.tasks[s - 1] === 'guard');
      const guarded = guard === undefined ? null : night.picks[guard - 1];
      const suspects = seatsOf(state.players).flatMap((seat) => {
        const target = night.picks[seat - 1];
        return night.tasks[seat - 1] === 'decoy' &&
          target !== null &&
          target !== undefined &&
          target > 0
          ? [{night: night.n, seat, target}]
          : [];
      });
      return {
        ...state,
        stage: 'day',
        day: event.night,
        since: event.at,
        alive: state.alive.map((a, i) => a && !dead.includes(i + 1)),
        deaths: [
          ...state.deaths,
          ...event.deaths.map((d) => ({
            seat: d.seat,
            cause: d.cause,
            night: event.night,
            day: null,
          })),
        ],
        nights: [...state.nights, nightRecord(state, dead)],
        // Tomorrow the guard can't protect the same player — unless tonight was a 空守 night.
        guardLast: guarded !== null && guarded !== undefined && guarded > 0 ? guarded : null,
        suspects: [...state.suspects, ...suspects],
        dawnDeaths: sortSeats(dead),
        queue: sortSeats(dead),
        afterQueue: 'speeches',
        tonight: null,
      };
    }
    case 'StepBegan':
      return {
        ...state,
        stage: 'death',
        since: event.at,
        speeches: null,
        vote: null,
        step: {seat: event.seat, lastWords: event.lastWords, aim: null},
      };
    case 'HunterAimed':
      return state.step ? {...state, step: {...state.step, aim: event.target}} : state;
    case 'HunterShot':
      return {
        ...state,
        alive: state.alive.with(event.target - 1, false),
        deaths: [...state.deaths, {seat: event.target, cause: 'shot', night: null, day: state.day}],
        shots: [...state.shots, {day: state.day, hunter: event.seat, target: event.target}],
        // The hunter's step is over; the one they shot is next.
        queue: [event.target, ...state.queue.slice(1)],
        stage: 'day',
        step: null,
      };
    case 'StepPassed':
      return {...state, stage: 'day', queue: state.queue.slice(1), step: null};
    case 'SpeechesBegan':
      return {
        ...state,
        stage: 'speech',
        day: event.day,
        since: event.at,
        step: null,
        vote: null,
        speeches: {...startTurns(event.order, event.at), day: event.day, kind: event.kind},
      };
    case 'SpeechEnded':
      return state.speeches
        ? {
            ...state,
            since: event.at,
            speeches: {...state.speeches, ...passTurn(state.speeches, event.at)},
          }
        : state;
    case 'VoteBegan':
      return {
        ...state,
        stage: 'vote',
        since: event.at,
        vote: {
          day: event.day,
          kind: event.kind,
          candidates: event.candidates,
          voters: event.voters,
          ballots: Array<Choice>(state.players).fill(null),
          confirmed: Array<boolean>(state.players).fill(false),
        },
      };
    case 'VoteCast':
      return state.vote
        ? {
            ...state,
            vote: {...state.vote, ballots: state.vote.ballots.with(event.seat - 1, event.target)},
          }
        : state;
    case 'VoteConfirmed':
      return state.vote
        ? {
            ...state,
            vote: {...state.vote, confirmed: state.vote.confirmed.with(event.seat - 1, true)},
          }
        : state;
    case 'VotesRevealed': {
      const vote = state.vote;
      return {
        ...state,
        stage: 'day',
        vote: null,
        reveals: [
          ...state.reveals,
          {
            day: event.day,
            kind: event.kind,
            candidates: vote?.candidates ?? [],
            voters: vote?.voters ?? [],
            ballots: event.ballots,
            top: event.top,
            exiled: event.exiled,
            idiot: false,
            late: vote ? vote.voters.filter((s) => !vote.confirmed[s - 1]) : [],
          },
        ],
      };
    }
    case 'IdiotRevealed': {
      const last = state.reveals.at(-1);
      return {
        ...state,
        idiot: event.seat,
        reveals: last ? state.reveals.with(-1, {...last, idiot: true}) : state.reveals,
      };
    }
    case 'Exiled':
      return {
        ...state,
        alive: state.alive.with(event.seat - 1, false),
        deaths: [...state.deaths, {seat: event.seat, cause: 'exile', night: null, day: state.day}],
        queue: [event.seat],
        afterQueue: 'night',
      };
    case 'DefaultsApplied': {
      const {stage, night, day, by, seats} = event;
      const after =
        stage === 'night' && state.stage === 'night'
          ? nightDefaults(state, seats, event.at)
          : state;
      return {...after, lapses: [...state.lapses, {stage, night, day, by, seats}]};
    }
    case 'GameOver':
      return {
        ...state,
        stage: 'over',
        winner: event.winner,
        reason: event.reason,
        step: null,
        speeches: null,
        vote: null,
        tonight: null,
      };
  }
}

function view(state: WerewolfState, viewer: Viewer): WerewolfView {
  const over = state.stage === 'over';
  if (viewer === 'omniscient' && !over) {
    throw new Error('the omniscient view exists only once the game is over (S2)');
  }
  const all = viewer === 'omniscient' || over;
  const me = typeof viewer === 'object' && isSeat(state, viewer.seat) ? viewer.seat : null;
  const myRole = me === null ? null : (state.roles[me - 1] ?? null);
  const night = state.stage === 'night' ? state.tonight : null;
  const task = me !== null && night ? (night.tasks[me - 1] ?? null) : null;
  const wolf = myRole === 'wolf';
  const witch = myRole === 'witch';
  const witchTurn = witch && task === 'witch' && night !== null && night.kill !== null;
  const myPick: Choice = me === null || !night ? null : (night.picks[me - 1] ?? null);
  // A wolf's pick is final once the pack has decided, confirmed or not (a deadline decides with the picks in).
  const myConfirmed =
    me !== null &&
    night !== null &&
    (night.confirmed[me - 1] === true || (task === 'kill' && night.kill !== null));
  const dead = me !== null && !state.alive[me - 1];
  const s = state.settings;
  return {
    players: state.players,
    stage: state.stage,
    night: state.night,
    day: state.day,
    inPlay: [...state.roles].sort((a, b) => ROLES.indexOf(a) - ROLES.indexOf(b)),
    settings: {
      win: s.win,
      witchSelfSave: s.witchSelfSave,
      witchSeesAfterSave: s.witchSeesAfterSave,
      guardSaveClash: s.guardSaveClash,
      lastWords: s.lastWords,
      wolfSplit: s.wolfSplit,
      exileTie: s.exileTie,
      idiotImmune: s.idiotImmune,
      deadSeeAll: s.deadSeeAll,
      decoys: s.decoys,
      timers: s.timers,
    },
    alive: state.alive,
    deaths: state.deaths.map((d) => ({
      seat: d.seat,
      night: d.night,
      day: d.day,
      // How someone died in the night is never said (06 §4) — until the end.
      cause: all || d.night === null ? d.cause : null,
    })),
    wolvesDecided: night !== null && night.kill !== null,
    step:
      state.stage === 'death' && state.step
        ? {seat: state.step.seat, lastWords: state.step.lastWords}
        : null,
    speeches:
      state.stage === 'speech' && state.speeches
        ? {
            day: state.speeches.day,
            kind: state.speeches.kind,
            order: state.speeches.order,
            at: state.speeches.at,
            speaker: speakerOf(state.speeches),
          }
        : null,
    vote:
      state.stage === 'vote' && state.vote
        ? {
            day: state.vote.day,
            kind: state.vote.kind,
            candidates: state.vote.candidates,
            voters: state.vote.voters,
            voted: state.vote.voters.filter((v) => state.vote!.confirmed[v - 1]),
          }
        : null,
    reveals: state.reveals,
    shots: state.shots,
    idiot: state.idiot,
    lapses: state.lapses.filter((l) => all || l.stage !== 'night'),
    winner: state.winner,
    reason: state.reason,
    roles: all ? state.roles : null,
    nights: viewer === 'omniscient' ? state.nights : null,
    me,
    myRole,
    myTeam: myRole === null ? null : TEAM_OF[myRole],
    task,
    myPick,
    myConfirmed,
    pack: wolf ? seatsWith(state.roles, 'wolf') : null,
    packPicks:
      wolf && night && night.kill === null
        ? livingWolves(state).map((w) => ({
            seat: w,
            pick: night.picks[w - 1] ?? null,
            confirmed: night.confirmed[w - 1] === true,
          }))
        : null,
    kill:
      night && night.kill !== null && ((wolf && task === 'kill') || (witchTurn && witchSees(state)))
        ? night.kill
        : null,
    checks:
      myRole === 'seer'
        ? state.checks
            .filter((c) => c.seer === me)
            .map((c) => ({
              night: c.night,
              target: c.target,
              wolf: isWolf(state.roles[c.target - 1]),
            }))
        : null,
    potions: witch ? {antidote: state.antidote, poison: state.poison} : null,
    witchTurn,
    witchAsks: witch && task === 'witch' && night ? witchAsks(state) : null,
    witchDone: witch && night ? night.witch : null,
    guardLast: myRole === 'guard' ? state.guardLast : null,
    canShoot:
      me !== null && state.stage === 'death' && state.step?.seat === me
        ? canShoot(state, me)
        : null,
    aim: me !== null && state.stage === 'death' && state.step?.seat === me ? state.step.aim : null,
    myVote:
      me !== null && state.stage === 'vote' && state.vote
        ? (state.vote.ballots[me - 1] ?? null)
        : null,
    myVoteConfirmed:
      me !== null && state.stage === 'vote' && state.vote?.confirmed[me - 1] === true,
    deadSight: dead && s.deadSeeAll && !over ? state.roles : null,
  };
}

/**
 * The same choices for every task, so every night prompt looks alike (S4): each living seat, 🙅 nobody, and ✅ once
 * the seat has a pick it may still confirm — which depends on the seat's own pick, never on its role (a wolf whose
 * pack has decided shows as confirmed).
 */
function nightOptions(state: WerewolfState, seat: Seat): Array<PromptOption<WerewolfAction>> {
  const night = state.tonight!;
  const task = night.tasks[seat - 1];
  const open =
    night.picks[seat - 1] !== null &&
    !night.confirmed[seat - 1] &&
    !(task === 'kill' && night.kill !== null);
  return [
    ...livingSeats(state).map((s) => ({
      arg: String(s),
      action: {type: 'night', target: s} as const,
    })),
    {arg: '0', action: {type: 'night', target: 0}},
    ...(open ? [{arg: 'ok', action: {type: 'confirm'} as const}] : []),
  ];
}

function prompts(state: WerewolfState, seat: Seat): Prompt<WerewolfAction>[] {
  if (!isSeat(state, seat)) return [];
  switch (state.stage) {
    case 'night': {
      const night = state.tonight!;
      const task = taskOf(state, seat);
      if (task === null) return [];
      const prompt = (open: boolean): Prompt<WerewolfAction>[] => [
        {
          key: 'night',
          ns: 'nt',
          options: open ? nightOptions(state, seat) : [],
          context: {night: night.n},
        },
      ];
      // In person everyone alive has the same prompt, with the same buttons, all night (06 §9): a refusal — a pick
      // already confirmed included — comes as a popup, never as a missing button. Online only who can act has one,
      // and a confirmed pick loses its buttons.
      if (state.settings.decoys) return prompt(true);
      const done = night.confirmed[seat - 1];
      switch (task) {
        case 'kill':
          return prompt(night.kill === null && !done);
        case 'witch':
          return night.kill === null ? [] : prompt(night.witch === null);
        default:
          return prompt(!done);
      }
    }
    case 'death': {
      const step = state.step;
      if (!step || step.seat !== seat) return [];
      // The same for every dead player: a seat to aim at, or ⏭️ — only the hunter's aim is ever accepted.
      const options: Array<PromptOption<WerewolfAction>> = [
        ...livingSeats(state).map((s) => ({
          arg: String(s),
          action: {type: 'aim', target: s} as const,
        })),
        {arg: 'x', action: {type: 'pass'}},
      ];
      if (step.aim !== null && canShoot(state, seat))
        options.push({arg: 'ok', action: {type: 'shoot'}});
      return [{key: 'death', ns: 'dt', options, context: {seat}}];
    }
    case 'speech':
      if (!state.speeches || speakerOf(state.speeches) !== seat) return [];
      return [
        {
          key: 'speech',
          ns: 'sp',
          options: [{arg: 'x', action: {type: 'endSpeech'}}],
          context: {day: state.day},
        },
      ];
    case 'vote': {
      // A candidate or 🙅, then ✅ once there is a pick; a confirmed ballot is the seat's part done (no buttons).
      const vote = state.vote;
      if (!vote || !vote.voters.includes(seat)) return [];
      const options: Array<PromptOption<WerewolfAction>> = vote.confirmed[seat - 1]
        ? []
        : [
            ...vote.candidates.map((c) => ({
              arg: String(c),
              action: {type: 'vote', target: c} as const,
            })),
            {arg: '0', action: {type: 'vote', target: 0}},
            ...(vote.ballots[seat - 1] !== null
              ? [{arg: 'ok', action: {type: 'confirm'} as const}]
              : []),
          ];
      return [{key: 'vote', ns: 'v', options, context: {day: vote.day}}];
    }
    default:
      return [];
  }
}

function outcome(state: WerewolfState): Outcome | undefined {
  if (state.stage !== 'over' || state.winner === null || state.reason === null) return undefined;
  const won = state.winner;
  const results = seatsOf(state.players).map((seat) => {
    const role = state.roles[seat - 1]!;
    return {
      seat,
      won: TEAM_OF[role] === won,
      role,
      team: TEAM_OF[role],
      survived: state.alive[seat - 1] === true,
    };
  });
  return {winners: results.filter((r) => r.won).map((r) => r.seat), reason: state.reason, results};
}

/**
 * The stage's deadline (03 §7), with the timers on. The night's is one for everyone — the same "⏰" on every night
 * prompt — and grows when the wolves decide late, so the witch still has half a night. A finished night's dawn is
 * the system's own deadline (the shortest night), timers or not.
 */
function deadlines(state: WerewolfState): Deadline<WerewolfAction>[] {
  const s = state.settings;
  const phase = phaseOf(state);
  const timeout: WerewolfAction = {type: 'timeout', phase};
  switch (state.stage) {
    case 'night': {
      const night = state.tonight;
      if (!night) return [];
      if (night.dawnAt !== null)
        return [{key: 'dawn', at: night.dawnAt, action: {type: 'dawn', phase}}];
      if (!s.timers) return [];
      const end = night.since + s.nightSeconds * 1000;
      const witchWindow = Math.max(15, Math.round(s.nightSeconds / 2)) * 1000;
      const witchOpen =
        night.killAt !== null && night.witch === null && night.tasks.includes('witch');
      const at = witchOpen ? Math.max(end, night.killAt! + witchWindow) : end;
      return [{key: 'night', at, from: night.since, action: timeout}];
    }
    case 'death':
      return s.timers
        ? [{key: 'death', at: state.since + s.lastWordsSeconds * 1000, action: timeout}]
        : [];
    case 'speech': {
      const d =
        s.timers && state.speeches
          ? turnDeadline(state.speeches, 'speech', s.speechSeconds, timeout)
          : undefined;
      return d ? [d] : [];
    }
    case 'vote':
      return s.timers
        ? [
            {
              key: 'vote',
              at: state.since + s.voteSeconds * 1000,
              from: state.since,
              action: timeout,
            },
          ]
        : [];
    default:
      return [];
  }
}

/** The host's ⏭️: the stage's defaults, now, for whoever it is waiting for. */
function skip(state: WerewolfState): WerewolfAction | undefined {
  return awaited(state).length > 0 ? {type: 'skip', phase: phaseOf(state)} : undefined;
}

/**
 * Table talk at an online table (06 §8): at night the wolves talk among themselves and nobody else talks; by day only
 * the speaker is heard (their speech), and a dead player's last words reach everyone; the dead otherwise talk only to
 * the dead. During a vote nobody talks.
 */
function talk(state: WerewolfState, seat: Seat): {channel: string; to: Seat[]} | null {
  if (!isSeat(state, seat)) return null;
  const others = seatsOf(state.players).filter((s) => s !== seat);
  if (state.stage === 'over') return {channel: 'table', to: others};
  if (state.stage === 'death' && state.step?.seat === seat && state.step.lastWords) {
    return {channel: 'lastwords', to: others};
  }
  if (!state.alive[seat - 1]) {
    return {channel: 'dead', to: others.filter((s) => !state.alive[s - 1])};
  }
  switch (state.stage) {
    case 'night':
      return isWolf(state.roles[seat - 1])
        ? {channel: 'wolves', to: livingWolves(state).filter((s) => s !== seat)}
        : null;
    case 'speech':
      return state.speeches && speakerOf(state.speeches) === seat
        ? {channel: 'speech', to: others}
        : null;
    default:
      return null;
  }
}

/**
 * A fake wolf's pick (dev): the pick a packmate confirmed (the most confirmed, the latest of a tie), else the latest
 * pick a packmate made — so a person playing a wolf leads the fakes, who follow whoever moved last — else a random
 * prey (空刀 now and then).
 */
function fakeWolfPick(state: WerewolfState, seat: Seat, rng: Rng): number {
  const night = state.tonight!;
  const latest = (seats: Seat[]): number | undefined => {
    const by = [...seats].sort((a, b) => night.order[b - 1]! - night.order[a - 1]!);
    return by.length > 0 ? (night.picks[by[0]! - 1] ?? undefined) : undefined;
  };
  const mates = livingWolves(state).filter((w) => w !== seat && night.picks[w - 1] !== null);
  const sure = mates.filter((w) => night.confirmed[w - 1]);
  if (sure.length > 0) {
    const top = leaders(sure.map((w) => night.picks[w - 1]!));
    return top.length === 1
      ? top[0]!
      : latest(sure.filter((w) => top.includes(night.picks[w - 1]!)))!;
  }
  const led = latest(mates);
  if (led !== undefined) return led;
  // Nobody else has picked: keep the pick made, or make one.
  const mine = night.picks[seat - 1];
  if (mine !== null && mine !== undefined) return mine;
  const prey = livingSeats(state).filter((s) => !isWolf(state.roles[s - 1]));
  return prey.length === 0 || rng.int(100) < 8 ? 0 : rng.pick(prey);
}

/** A fake player's night pick (dev), before confirming it. */
function fakeNightPick(state: WerewolfState, seat: Seat, task: NightTask, rng: Rng): number {
  const others = livingSeats(state).filter((s) => s !== seat);
  switch (task) {
    case 'kill':
      return fakeWolfPick(state, seat, rng);
    case 'guard': {
      const allowed = livingSeats(state).filter((s) => s !== state.guardLast);
      return rng.int(100) < 10 ? 0 : rng.pick(allowed);
    }
    case 'check': {
      const unchecked = others.filter((s) => !state.checks.some((c) => c.target === s));
      return unchecked.length > 0 ? rng.pick(unchecked) : 0;
    }
    case 'witch': {
      // The antidote's question: a save more often than not; then the poison's, now and then (never the target seen).
      const kill = state.tonight!.kill ?? 0;
      if (witchAsks(state) === 'save') return rng.int(100) < 60 ? kill : 0;
      const victims = others.filter((s) => !(witchSees(state) && s === kill));
      return state.poison && victims.length > 0 && rng.int(100) < 25 ? rng.pick(victims) : 0;
    }
    case 'decoy':
      return others.length > 0 ? rng.pick(others) : 0;
  }
}

/**
 * A fake player's move (dev): at night a pick, then ✅ — the wolves follow the pack (`fakeWolfPick`) and confirm once
 * every packmate has picked; the guard, the seer and the decoys pick at random; the witch saves more often than she
 * poisons. A dying hunter shoots; speeches end at once; votes go at random (an abstention now and then), then ✅.
 * Nothing once the seat has done its part.
 */
function autoplay(state: WerewolfState, seat: Seat, rng: Rng): WerewolfAction | undefined {
  switch (state.stage) {
    case 'night': {
      const night = state.tonight;
      const task = taskOf(state, seat);
      if (!night || task === null || night.confirmed[seat - 1]) return undefined;
      if (task === 'kill' && night.kill !== null) return undefined;
      if (task === 'witch' && (night.kill === null || night.witch !== null)) return undefined;
      const pick = night.picks[seat - 1] ?? null;
      if (task === 'kill') {
        const want = fakeWolfPick(state, seat, rng);
        if (pick !== want) return {type: 'night', target: want};
        const waiting = livingWolves(state).some((w) => w !== seat && night.picks[w - 1] === null);
        return waiting ? undefined : {type: 'confirm'};
      }
      return pick === null
        ? {type: 'night', target: fakeNightPick(state, seat, task, rng)}
        : {type: 'confirm'};
    }
    case 'death': {
      const step = state.step;
      if (!step || step.seat !== seat) return undefined;
      if (canShoot(state, seat)) {
        return step.aim === null
          ? {type: 'aim', target: rng.pick(livingSeats(state))}
          : {type: 'shoot'};
      }
      return {type: 'pass'};
    }
    case 'speech':
      return state.speeches && speakerOf(state.speeches) === seat ? {type: 'endSpeech'} : undefined;
    case 'vote': {
      const vote = state.vote;
      if (!vote || !vote.voters.includes(seat) || vote.confirmed[seat - 1]) return undefined;
      if (vote.ballots[seat - 1] !== null) return {type: 'confirm'};
      const others = vote.candidates.filter((c) => c !== seat);
      return {
        type: 'vote',
        target: others.length === 0 || rng.int(100) < 10 ? 0 : rng.pick(others),
      };
    }
    default:
      return undefined;
  }
}

/**
 * Per-seat numbers for statistics (08 §4.3), from the final state: the first night's deaths, the seer's checks, the
 * witch's saves and poisons, the hunter's shots, the guard's protection, the exile votes, being exiled, and the decoys'
 * "suspect" picks that were wolves.
 */
function stats(state: WerewolfState): Array<{seat: Seat; stats: Record<string, number>}> {
  const wolf = (seat: Seat) => isWolf(state.roles[seat - 1]);
  return seatsOf(state.players).map((seat) => {
    const role = state.roles[seat - 1];
    const death = state.deaths.find((d) => d.seat === seat);
    const ballots = state.reveals.flatMap((r) => {
      const b = r.ballots[seat - 1];
      return b !== null && b !== undefined && b > 0 ? [b] : [];
    });
    const out: Record<string, number> = {
      votes: ballots.length,
      votesOnWolves: ballots.filter(wolf).length,
      exiled: death?.cause === 'exile' ? 1 : 0,
      diedNight1: death?.night === 1 ? 1 : 0,
    };
    if (role === 'seer') {
      const mine = state.checks.filter((c) => c.seer === seat);
      out.checks = mine.length;
      out.checksWolf = mine.filter((c) => wolf(c.target)).length;
    }
    if (role === 'witch') {
      const saved = state.nights.filter((n) => n.save && n.kill > 0);
      const poisoned = state.nights.filter((n) => n.poison > 0);
      out.saves = saved.length;
      out.savesGood = saved.filter((n) => !wolf(n.kill)).length;
      out.poisons = poisoned.length;
      out.poisonsWolf = poisoned.filter((n) => wolf(n.poison)).length;
    }
    if (role === 'hunter') {
      const shots = state.shots.filter((s) => s.hunter === seat);
      out.shots = shots.length;
      out.shotsWolf = shots.filter((s) => wolf(s.target)).length;
    }
    if (role === 'guard') {
      const guarded = state.nights.filter((n) => n.guard !== null && n.guard > 0);
      out.guards = guarded.length;
      // A kill the guard alone stopped: they protected the wolves' target, who lived without the witch's help.
      out.guardBlocks = guarded.filter(
        (n) => n.kill > 0 && n.guard === n.kill && !n.save && !n.deaths.includes(n.kill),
      ).length;
    }
    const suspects = state.suspects.filter((x) => x.seat === seat);
    if (suspects.length > 0) {
      out.suspects = suspects.length;
      out.suspectsWolf = suspects.filter((x) => wolf(x.target)).length;
    }
    return {seat, stats: out};
  });
}

export const werewolfRules: GameModule<
  WerewolfState,
  WerewolfAction,
  WerewolfEvent,
  WerewolfSettings,
  WerewolfView
> = {
  id: 'werewolf',
  // 2: every night pick is confirmed (✅), and the pack decides on the last confirmation (the live check, 2026-10-05).
  // 3: the vote is confirmed too; the witch is asked about the antidote, then the poison; the night's defaults are
  // folded from DefaultsApplied (the second live check, 2026-10-05).
  rulesVersion: 3,
  players: {min: 6, max: 12},
  // 09: the names `/new` and `/rules` accept.
  aliases: ['狼人殺', '狼人杀', '狼人', 'wolf', 'werewolves'],
  settings: werewolfSettings,
  initial,
  setup({players, settings, rng, now}: SetupInput<WerewolfSettings>): WerewolfEvent[] {
    const roles = composition(settings, players);
    if (!roles) throw new Error(`no Werewolf setup for ${players} players with these settings`);
    const dealt: WerewolfEvent = {type: 'Dealt', players, settings, roles: rng.shuffle(roles)};
    return [dealt, nightFalls(evolve(initial(), dealt), now, rng)];
  },
  decide,
  evolve,
  phase: phaseOf,
  view,
  prompts,
  outcome,
  deadlines,
  skip,
  awaited,
  talk,
  // No parseText: every move is a button (the owner's live check, 2026-10-05) — typed text is table talk online.
  autoplay,
  secret: (event) =>
    event.type === 'Dealt' ||
    event.type === 'NightMove' ||
    event.type === 'WolvesDecided' ||
    event.type === 'DawnBroke' ||
    event.type === 'HunterAimed' ||
    event.type === 'VoteCast' ||
    (event.type === 'DefaultsApplied' && event.stage === 'night'),
  stats,
};
