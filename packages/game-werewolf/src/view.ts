import {speakerOf, type Seat, type Viewer} from '@boardless/engine';
import {
  isWolf,
  ROLES,
  TEAM_OF,
  wolfSeats,
  type DeathCause,
  type EndReason,
  type RoleId,
  type Team,
} from './roles.js';
import {
  ability,
  dayOrder,
  deathOf,
  departedOf,
  hasAbility,
  heldDawn,
  isSeat,
  livingWolves,
  pickFinal,
  rolePick,
  seatsOf,
  stancesOf,
  twoPart,
  witchAsks,
  witchSees,
  type Choice,
  type Duel,
  type ElectionRecord,
  type Kind,
  type Lapse,
  type Moment,
  type NightRecord,
  type NightTask,
  type Reveal,
  type Shot,
  type Stage,
  type WerewolfState,
} from './rules.js';
import type {WerewolfSettings} from './settings.js';

/**
 * What one viewer of 狼人殺 may know (S1): {@link WerewolfView}, and {@link view}, which builds it from the
 * state for a seat, for the public, or — once the game is over — for the omniscient viewer. The screens draw from
 * it and nothing else, and an AI seat gets exactly what its person would (0.2.0's 04 §6): plain JSON, which the
 * test kit checks after every command. The helpers it shares with the rules are `rules.ts`'s.
 */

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
   * The vote being held: who may be chosen, who votes, who has voted (confirmed: ✅) — never how, nor who has only
   * picked, until the reveal.
   */
  vote: {day: number; kind: Kind; candidates: Seat[]; voters: Seat[]; voted: Seat[]} | null;
  reveals: Reveal[];
  shots: Shot[];
  idiot: Seat | null;
  /** The defaults applied by day (public); a night's only once the game is over. */
  lapses: Lapse[];
  /**
   * The nights the host's ⏭️ cut short (public, naming nobody: anyone may have been slow), told at dawn (F5, Q21) —
   * whose defaults they were stays a night's secret until the end.
   */
  hostSkips: number[];
  /** The sheriff (P5): public. */
  sheriff: Seat | null;
  /** The election being held: who has decided (✅) and, once told, who runs and who withdrew. Public. */
  election: {
    day: number;
    decided: Seat[];
    revealed: boolean;
    ran: Seat[];
    withdrawn: Seat[];
  } | null;
  elections: ElectionRecord[];
  /** The night's deaths wait for the election to end (public: "told after the election"). */
  heldDawn: boolean;
  /** The badge step: whose (public). */
  badge: {seat: Seat} | null;
  /** The sheriff choosing where the day's speeches start: the first speaker each way round (public). */
  direction: {seat: Seat; cw: Seat; ccw: Seat} | null;
  duels: Duel[];
  /** The public moments, in the order they happened. */
  log: Moment[];
  /** The seats that left the table (public). */
  departed: Seat[];
  /** The seats with the owner's dev shield on now (16, public: 🛡️ on the board). */
  shielded: Seat[];
  /** The seats with the owner's dev spear on now (16, public: 🔱 on the board). */
  speared: Seat[];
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
  /** A wolf's pack: every werewolf seat (the special ones too), the viewer's included. */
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
  /** What she did tonight, once she did it — and whom she saved (she was told when she saved: the view's `kill` is gone
   * once the antidote is spent, the two-account live check's "今晚救了 null 號"). */
  witchDone: {save: boolean; poison: number; saved: Seat | null} | null;
  /** The guard's pick of last night (not again tonight). */
  guardLast: Seat | null;
  /**
   * The dying player's ability now (their own, at their step): shoot (the hunter, the wolf king), take (the white
   * wolf king after his self-destruct); `poisoned` / `lost`: a role with one that this death doesn't allow.
   */
  ability: 'shoot' | 'take' | 'poisoned' | 'lost' | null;
  aim: Seat | null;
  /** The viewer's ballot in the vote being held, until it is revealed, and whether it is confirmed. */
  myVote: Choice;
  myVoteConfirmed: boolean;
  /** The viewer's 上警 choice and whether it is confirmed (P5). */
  myRun: boolean | null;
  myRunConfirmed: boolean;
  /** A candidate's 退水, picked but not confirmed. */
  myLeaving: boolean;
  /** The sheriff's pick at the badge step (0 = tear). */
  myBadgePick: Choice;
  /**
   * A two-part night (Q27): how many of tonight's three questions this seat has confirmed (0 its pick, 1–2 the second
   * part's, 3 done); null otherwise.
   */
  nightAnswered: number | null;
  /** The witch, in a two-part night: the seat she said yes to the antidote for, until her night ends. */
  witchSaving: Seat | null;
  /** This seat's move of the night as its role makes it — its first-part pick in two parts — for its own 👁. */
  myNightPick: Choice;
  /**
   * Every role, for a dead viewer when the table plays with 上帝視角 (in the 👁 popup only) — once the viewer's own steps
   * are over: never during its badge, its last words, its shot or take, nor while it waits for them (the two-account
   * live check, 15 L1: every role on screen during the hunter's aim and the last words).
   */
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
  | 'selfVote'
  | 'deadSeeAll'
  | 'decoys'
  | 'timers'
  | 'sheriff'
  | 'boom'
  | 'campaignBoom'
  | 'twoPart'
>;

export function view(state: WerewolfState, viewer: Viewer): WerewolfView {
  const over = state.stage === 'over';
  if (viewer === 'omniscient' && !over) {
    throw new Error('the omniscient view exists only once the game is over (S2)');
  }
  const all = viewer === 'omniscient' || over;
  const me = typeof viewer === 'object' && isSeat(state, viewer.seat) ? viewer.seat : null;
  const myRole = me === null ? null : (state.roles[me - 1] ?? null);
  const night = state.stage === 'night' ? state.tonight : null;
  const task = me !== null && night ? (night.tasks[me - 1] ?? null) : null;
  const wolf = isWolf(myRole ?? undefined);
  const witch = myRole === 'witch';
  const myAnswered =
    me !== null && night !== null && twoPart(state) ? (night.answered[me - 1] ?? 0) : null;
  // Two parts: her turn is the second part's — once she is through the first.
  const witchTurn =
    witch &&
    task === 'witch' &&
    night !== null &&
    night.kill !== null &&
    (myAnswered === null || myAnswered >= 1);
  const myPick: Choice = me === null || !night ? null : (night.picks[me - 1] ?? null);
  // A wolf's pick is final once the pack has decided, confirmed or not (a deadline decides with the picks in).
  const myConfirmed = me !== null && night !== null && pickFinal(state, me);
  const dead = me !== null && !state.alive[me - 1];
  const myStep = me !== null && state.stage === 'death' && state.step?.seat === me;
  // A dead seat whose badge or step is still to come, or under way (`queue` holds the current one first).
  const stepsAhead =
    me !== null &&
    (state.queue.includes(me) || state.step?.seat === me || state.badge?.seat === me);
  const s = state.settings;
  const e = state.election;
  const sheriff = state.sheriff;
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
      // A deal from before Q24 has no such setting: allowed, as it was played.
      selfVote: s.selfVote !== false,
      deadSeeAll: s.deadSeeAll,
      decoys: s.decoys,
      timers: s.timers,
      sheriff: s.sheriff,
      boom: s.boom,
      campaignBoom: s.campaignBoom,
      // In effect only with decoys (Q27); a deal from before has no such setting: one part.
      twoPart: twoPart(state),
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
    hostSkips: [
      ...new Set(
        state.lapses.filter((l) => l.stage === 'night' && l.by === 'host').map((l) => l.night),
      ),
    ],
    sheriff,
    election: e
      ? {
          day: e.day,
          decided: seatsOf(state.players).filter((x) => e.decided[x - 1]),
          revealed: e.revealed,
          ran: e.revealed ? e.ran : [],
          withdrawn: e.withdrawn,
        }
      : null,
    elections: state.elections,
    heldDawn: heldDawn(state) && !over,
    badge: state.stage === 'badge' && state.badge ? {seat: state.badge.seat} : null,
    direction:
      state.stage === 'direction' && sheriff !== null
        ? {seat: sheriff, cw: dayOrder(state, 'cw')[0]!, ccw: dayOrder(state, 'ccw')[0]!}
        : null,
    duels: state.duels,
    log: state.log,
    departed: departedOf(state),
    shielded: stancesOf(state)
      .filter((s) => s.stance === 'shield')
      .map((s) => s.seat),
    speared: stancesOf(state)
      .filter((s) => s.stance === 'spear')
      .map((s) => s.seat),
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
    pack: wolf ? wolfSeats(state.roles) : null,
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
    witchDone:
      witch && night && night.witch
        ? {...night.witch, saved: night.witch.save ? night.kill : null}
        : null,
    guardLast: myRole === 'guard' ? state.guardLast : null,
    ability: myStep
      ? (ability(state, me) ??
        (hasAbility(myRole ?? undefined)
          ? deathOf(state, me)?.cause === 'poison'
            ? 'poisoned'
            : 'lost'
          : null))
      : null,
    aim: myStep ? state.step!.aim : null,
    myVote:
      me !== null && state.stage === 'vote' && state.vote
        ? (state.vote.ballots[me - 1] ?? null)
        : null,
    myVoteConfirmed:
      me !== null && state.stage === 'vote' && state.vote?.confirmed[me - 1] === true,
    myRun: me !== null && e ? (e.runs[me - 1] ?? null) : null,
    myRunConfirmed: me !== null && e !== null && e.decided[me - 1] === true,
    myLeaving: me !== null && e !== null && e.leaving[me - 1] === true,
    myBadgePick: me !== null && state.badge?.seat === me ? state.badge.pick : null,
    deadSight: dead && !stepsAhead && s.deadSeeAll && !over ? state.roles : null,
    nightAnswered: myAnswered,
    myNightPick: me === null || !night ? null : rolePick(night, me),
    witchSaving: witch && night !== null && night.saving === true ? night.kill : null,
  };
}
