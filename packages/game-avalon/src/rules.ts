import {
  isRejection,
  parseSeatList,
  pinRoles,
  reject,
  type Command,
  type Deadline,
  type GameModule,
  type Mode,
  type Outcome,
  type Prompt,
  type Rejection,
  type Rng,
  type Seat,
  type SetupInput,
  type StoredEvent,
  type Viewer,
} from '@boardless/engine';
import {
  evilSeats,
  failsNeeded,
  isEvil,
  knowledgeOf,
  nextLeader,
  ROLES,
  TEAM_OF,
  teamSize,
  teamSizes,
  twoFailQuest,
  type RoleId,
  type Team,
} from './roles.js';
import {avalonSettings, composition, DEFAULT_SETTINGS, type AvalonSettings} from './settings.js';

/**
 * 阿瓦隆 as a pure decider (05): team building → vote → quest → … → assassination → game over, over the two
 * official tables. The leader picks a team (buttons or typed seat numbers), everyone votes, the team plays quest
 * cards (good can only succeed), and three results decide the game — then the Assassin gets one guess at Merlin.
 *
 * **Quest cards are never attributed (D10, S8).** A card's value lives in the state only until its quest resolves;
 * then the state keeps the number of Fails and nothing else, and `scrub` erases the values from the stored log in
 * the same commit. No view — the omniscient one included — ever holds a card, and the prompt a member sees after
 * playing doesn't say which card it was. A member's card is final on the tap: since only an evil player could ever
 * change one, a second card in the log would mark its seat evil.
 */

export type Card = 'success' | 'fail';

/** Where the game is: picking a team, voting on it, on the quest, the Lady of the Lake, the Assassin's guess, or over. */
export type Stage = 'setup' | 'team' | 'vote' | 'quest' | 'lady' | 'assassin' | 'over';

export type EndReason =
  | 'three_fails'
  | 'five_rejections'
  | 'merlin_assassinated'
  | 'assassin_missed'
  /** The Assassin named nobody before the deadline (or the host's ⏭️): no assassination, good wins. */
  | 'assassin_timeout'
  | 'three_successes';

/** The stages that wait on someone, and so have a deadline and a ⏭️. */
export type Timed = 'team' | 'vote' | 'quest' | 'lady' | 'assassin';

/**
 * Seats that didn't act before a deadline (or the host's ⏭️, or that had left the table) and got the documented
 * default (05 §4): the leader's draft filled up, a missing vote not an approval, a missing card a Success, the
 * Lady's or the Assassin's pick confirmed — or, with none, the Lady not used and the assassination missed. Public:
 * the board showed whom the table was waiting for.
 */
export interface Lapse {
  stage: Timed;
  round: number;
  attempt: number;
  by: 'timeout' | 'host' | 'absent';
  seats: Seat[];
}

/** One proposal on the vote track (05 §9): who led, whom they named and, once revealed, every vote. */
export interface Proposal {
  round: number;
  /** Which proposal of the round: 1–5. */
  attempt: number;
  leader: Seat;
  team: Seat[];
  /** Per seat (index = seat − 1), once revealed; null while the vote runs, and for an auto-approved team. */
  votes: Array<boolean | null> | null;
  /** Null while the vote runs. */
  approved: boolean | null;
  /** The fifth team of a round under the auto-approve variant: it went without a vote. */
  auto: boolean;
}

/**
 * A team its leader took back during the vote (the friends' house rule, 2026-10-04): once per leader's turn, before
 * the last vote is in. Public — everyone saw the team; the votes cast on it are never revealed.
 */
export interface Withdrawal {
  round: number;
  attempt: number;
  leader: Seat;
  team: Seat[];
}

/** One quest's public result: how many Fail cards were played, never by whom (D10). */
export interface QuestResult {
  round: number;
  team: Seat[];
  fails: number;
  /** Quest 4 with 7+ players needs two Fails to fail. */
  success: boolean;
}

export interface Assassination {
  assassin: Seat;
  target: Seat;
  hit: boolean;
}

/**
 * The Lady of the Lake (05 §1): she starts at the first leader's right; after quests 2, 3 and 4 her holder secretly
 * sees one player's loyalty, and that player takes her. Nobody who has held her can be examined.
 */
export interface Lady {
  holder: Seat;
  /** Everyone who has held her, the holder included: they can't be examined. */
  holders: Seat[];
  /** The holder's pick before confirming: seen by the holder only. */
  pick: Seat | null;
  /** Her uses so far. Who looked at whom is public; what they saw is the holder's alone (until the end). */
  uses: LadyUse[];
}

export interface LadyUse {
  /** The quest she was used after. */
  round: number;
  holder: Seat;
  /** Null: not used — her holder let the deadline pass without a pick (or the host skipped); she stays. */
  target: Seat | null;
}

/** What a viewer knows of the Lady's results: the holder their own, everyone all of them once the game is over. */
export interface LadyFinding {
  round: number;
  holder: Seat;
  target: Seat;
  team: Team;
}

export interface AvalonState {
  players: number;
  settings: AvalonSettings;
  /** Per seat (index = seat − 1). Secret until the end (S1). */
  roles: RoleId[];
  stage: Stage;
  /** The quest being played for: 1–5 (0 before setup). */
  round: number;
  /** The proposal of this round: 1–5. */
  attempt: number;
  leader: Seat;
  /** The team the leader is picking: seen by the leader only. */
  draft: Seat[];
  /** Every proposal so far; the one being voted on or played is the last. */
  proposals: Proposal[];
  /** The current proposal's votes (index = seat − 1): secret until all are in. */
  votes: Array<boolean | null>;
  /** The current quest's cards (index = seat − 1): never in a view, dropped when the quest resolves (D10). */
  cards: Array<Card | null>;
  /** The members who have played this quest's card: public, like a card handed in at the table. */
  played: Seat[];
  quests: QuestResult[];
  /** The Assassin's pick before confirming: seen by the Assassin only. */
  target: Seat | null;
  assassination: Assassination | null;
  winner: Team | null;
  reason: EndReason | null;
  /** The Lady of the Lake; null when the table plays without her. Absent from a state an older build saved (P2). */
  lady?: Lady | null;
  /** When the current stage began (epoch ms): its deadline counts from here. Absent in a state from before P3. */
  since?: number;
  /** Every default applied so far (05 §4). Absent in a state from before P3. */
  lapses?: Lapse[];
  /** This leader has taken a team back already: the next one goes to the vote for good. Absent before 2026-10-04. */
  withdrawn?: boolean;
  /** Every team taken back so far (public). Absent before 2026-10-04. */
  withdrawals?: Withdrawal[];
  /** How the table plays: online, typed text is table talk, not a vote (Q23). Absent before 2026-10-06: in person. */
  mode?: Mode;
  /** The seats that left the table during the game (public, 04 §9; Q22). Absent before 2026-10-06. */
  departed?: Seat[];
}

export type AvalonAction =
  | {type: 'toggle'; seat: Seat}
  | {type: 'draft'; team: Seat[]}
  | {type: 'propose'}
  | {type: 'vote'; approve: boolean}
  /** The leader takes the team back before the last vote is in, once per turn, and picks again. */
  | {type: 'withdraw'}
  | {type: 'card'; card: Card}
  | {type: 'ladyPick'; seat: Seat}
  | {type: 'ladyExamine'}
  | {type: 'target'; seat: Seat}
  | {type: 'assassinate'}
  /** A seat left the table (the system, at once: `leave`). */
  | {type: 'left'; seat: Seat}
  /**
   * The defaults for whoever hasn't acted in `phase` (refused once the phase has moved on): `timeout` from the
   * deadline (the system), `skip` from the host's ⏭️ — or from the system, when everyone awaited has left the table.
   */
  | {type: 'timeout'; phase: string}
  | {type: 'skip'; phase: string};

/**
 * The game's events (08 §3 as built). `at` on the events that open a stage is when it began: the deadlines count
 * from it (absent in a log from before P3, whose games had no deadlines).
 */
export type AvalonEvent =
  /** `mode`: how the table plays (absent in a log from before the review before P6: in person). */
  | {type: 'Dealt'; players: number; settings: AvalonSettings; roles: RoleId[]; mode?: Mode}
  | {type: 'TeamBuilding'; round: number; attempt: number; leader: Seat; at?: number}
  | {type: 'DraftChanged'; team: Seat[]}
  | {type: 'TeamProposed'; round: number; attempt: number; leader: Seat; team: Seat[]; at?: number}
  | {type: 'VoteCast'; seat: Seat; approve: boolean}
  /** Back to team building for the same leader and proposal number, the team as their draft; its votes are dropped. */
  | {
      type: 'TeamWithdrawn';
      round: number;
      attempt: number;
      leader: Seat;
      team: Seat[];
      at?: number;
    }
  | {
      type: 'VotesRevealed';
      round: number;
      attempt: number;
      votes: Array<boolean | null>;
      approved: boolean;
      at?: number;
    }
  | {type: 'TeamAutoApproved'; round: number; attempt: number; at?: number}
  /** `card` is erased to null when the quest resolves (`scrub`). */
  | {type: 'QuestCardPlayed'; seat: Seat; card: Card | null}
  | {type: 'QuestResolved'; round: number; team: Seat[]; fails: number; success: boolean}
  /** The Lady goes to the first leader's right (setup), then to each player she examines. */
  | {type: 'LadyGiven'; seat: Seat}
  | {type: 'LadyStarted'; round: number; at?: number}
  | {type: 'LadyPicked'; seat: Seat}
  | {type: 'LadyExamined'; round: number; holder: Seat; target: Seat}
  /** Her holder let the deadline pass without a pick: not used this round, and she stays. */
  | {type: 'LadySkipped'; round: number; holder: Seat}
  | {type: 'AssassinationStarted'; at?: number}
  | {type: 'TargetChanged'; seat: Seat}
  | {type: 'AssassinationResolved'; assassin: Seat; target: Seat; hit: boolean}
  /** A seat left the table during the game (public): its result isn't counted (Q22), and it names nobody as Merlin. */
  | {type: 'SeatLeft'; seat: Seat}
  /** Who didn't act in time, and got the default (05 §4); the events that apply it follow. */
  | ({type: 'DefaultsApplied'} & Lapse)
  | {type: 'GameOver'; winner: Team; reason: EndReason};

/** What one viewer may know (S1). */
export interface AvalonView {
  players: number;
  stage: Stage;
  round: number;
  attempt: number;
  leader: Seat;
  /** Team size of quests 1–5, and the quest that needs two Fails (4 at 7+ players). */
  sizes: number[];
  twoFails: number | null;
  /** The roles in play, good first. Public: everyone knows the setup, nobody knows who has what. */
  inPlay: RoleId[];
  knowledge: AvalonSettings['knowledge'];
  fifthRejection: AvalonSettings['fifthRejection'];
  voteChanges: AvalonSettings['voteChanges'];
  /** The team being voted on, or on the quest; empty otherwise. */
  team: Seat[];
  /** Who has voted on this proposal, who has played this quest's card: public. */
  voted: Seat[];
  played: Seat[];
  proposals: Proposal[];
  quests: QuestResult[];
  assassination: Assassination | null;
  winner: Team | null;
  reason: EndReason | null;
  /** Every seat's role: in the omniscient view, and in every view once the game is over. */
  roles: RoleId[] | null;
  /** The viewer's seat and what only that seat knows. */
  me: Seat | null;
  myRole: RoleId | null;
  myTeam: Team | null;
  /** Merlin's evil players, an evil role's partners (05 §3); null when the role sees none. */
  seenEvil: Seat[] | null;
  /** Percival's Merlin candidates. */
  merlinCandidates: Seat[] | null;
  /** Once the assassination starts, an evil seat sees the whole evil team, Oberon included. */
  evilTeam: Seat[] | null;
  /** My vote on the current proposal, until it is revealed. */
  myVote: boolean | null;
  /** The leader's team in the making (the leader only). */
  draft: Seat[] | null;
  /** The Assassin's pick before confirming (the Assassin only). */
  target: Seat | null;
  /** The Lady of the Lake, when the table plays with her: public but for the pick and the findings. */
  lady: LadyView | null;
  /** The defaults applied so far (05 §4): public, like the seats the board showed the table waiting for. */
  lapses: Lapse[];
  /** The current leader has taken a team back already this turn (public). */
  withdrawn: boolean;
  /** Every team taken back so far (public). */
  withdrawals: Withdrawal[];
  /** The seats that left the table during the game (public). */
  departed: Seat[];
  /**
   * Who names Merlin — the Assassin, or a stand-in when the Assassin has left (Q22): to that seat itself during the
   * assassination (its teammates never learn which of them is the Assassin), and to everyone once it is over.
   */
  assassin: Seat | null;
}

export interface LadyView {
  holder: Seat;
  holders: Seat[];
  uses: LadyUse[];
  /** The holder's pick before confirming (the holder only). */
  pick: Seat | null;
  /** What this viewer saw as a holder; every result once the game is over (S2). */
  findings: LadyFinding[];
}

const seatsOf = (players: number): Seat[] => Array.from({length: players}, (_, i) => i + 1);
const isSeat = (state: AvalonState, seat: number): boolean =>
  Number.isInteger(seat) && seat >= 1 && seat <= state.players;
const sorted = (seats: readonly Seat[]): Seat[] => [...seats].sort((a, b) => a - b);
const sameSeats = (a: readonly Seat[], b: readonly Seat[]): boolean =>
  a.length === b.length && sorted(a).every((s, i) => s === sorted(b)[i]);

function initial(): AvalonState {
  return {
    players: 0,
    settings: DEFAULT_SETTINGS,
    roles: [],
    stage: 'setup',
    round: 0,
    attempt: 0,
    leader: 0,
    draft: [],
    proposals: [],
    votes: [],
    cards: [],
    played: [],
    quests: [],
    target: null,
    assassination: null,
    winner: null,
    reason: null,
    lady: null,
    withdrawn: false,
    withdrawals: [],
  };
}

/** The seat to `seat`'s right: seats are numbered clockwise (04 §5), so the one before it, wrapping. */
export function rightOf(seat: Seat, players: number): Seat {
  return ((seat - 2 + players) % players) + 1;
}

/** The quests after which the Lady is used (05 §1): 2, 3 and 4, when the game goes on. */
const LADY_ROUNDS: readonly number[] = [2, 3, 4];

/** Who the Lady's holder may examine: anyone who never held her (the holder included). */
function ladyTargets(state: AvalonState, lady: Lady): Seat[] {
  return seatsOf(state.players).filter((s) => !lady.holders.includes(s));
}

/** The proposal being voted on or played: the last one, once the leader has confirmed it. */
function current(state: AvalonState): Proposal | undefined {
  const last = state.proposals.at(-1);
  return last && last.round === state.round && last.attempt === state.attempt ? last : undefined;
}

/** The team on the table: the proposal being voted on, or on its quest. */
function teamOf(state: AvalonState): Seat[] {
  return state.stage === 'vote' || state.stage === 'quest' ? (current(state)?.team ?? []) : [];
}

/**
 * Who names Merlin: the Assassin — or, when the Assassin has left the table, the evil team's lowest-numbered seat
 * still at it (Q22, decided 2026-10-06; a departed Assassin used to hand good the win). Null when no evil seat is
 * left.
 */
function assassinOf(state: AvalonState): Seat | null {
  const gone = state.departed ?? [];
  const assassin = state.roles.indexOf('assassin') + 1;
  if (assassin > 0 && !gone.includes(assassin)) return assassin;
  return evilSeats(state.roles).find((s) => !gone.includes(s)) ?? null;
}

/**
 * What follows a quest's result: three of a kind ends it (or calls the Assassin); else, after quests 2–4, the Lady
 * of the Lake when the table plays with her; else the next round.
 */
function afterQuest(
  state: AvalonState,
  quests: readonly QuestResult[],
  now: number,
): AvalonEvent[] {
  const successes = quests.filter((q) => q.success).length;
  const failures = quests.length - successes;
  if (failures >= 3) return [{type: 'GameOver', winner: 'evil', reason: 'three_fails'}];
  if (successes >= 3) {
    // No Merlin in play (custom): nobody to assassinate, and three successes win for good (05 §10).
    return state.roles.includes('merlin') && assassinOf(state) !== null
      ? [{type: 'AssassinationStarted', at: now}]
      : [{type: 'GameOver', winner: 'good', reason: 'three_successes'}];
  }
  if (state.lady && LADY_ROUNDS.includes(state.round)) {
    return [{type: 'LadyStarted', round: state.round, at: now}];
  }
  return [nextRound(state, now)];
}

/** The next round's first proposal: the lead passes clockwise. */
function nextRound(state: AvalonState, now: number): AvalonEvent {
  return {
    type: 'TeamBuilding',
    round: state.round + 1,
    attempt: 1,
    leader: nextLeader(state.leader, state.players),
    at: now,
  };
}

/**
 * The reveal once every vote is in: more than half must approve, a tie rejects (05 §1). A missing vote (null, when
 * the deadline passed) is not an approval: it can't help a team reach its majority (05 §4).
 */
function reveal(state: AvalonState, votes: Array<boolean | null>, now: number): AvalonEvent[] {
  const approvals = votes.filter((v) => v === true).length;
  const approved = approvals * 2 > state.players;
  const events: AvalonEvent[] = [
    {type: 'VotesRevealed', round: state.round, attempt: state.attempt, votes, approved, at: now},
  ];
  if (approved) return events;
  if (state.attempt >= 5) {
    events.push({type: 'GameOver', winner: 'evil', reason: 'five_rejections'});
  } else {
    events.push({
      type: 'TeamBuilding',
      round: state.round,
      attempt: state.attempt + 1,
      leader: nextLeader(state.leader, state.players),
      at: now,
    });
  }
  return events;
}

/** A team going to the vote — or, a round's fifth under the auto-approve variant, straight on its quest. */
function proposal(state: AvalonState, team: Seat[], now: number): AvalonEvent[] {
  const proposed: AvalonEvent = {
    type: 'TeamProposed',
    round: state.round,
    attempt: state.attempt,
    leader: state.leader,
    team,
    at: now,
  };
  // The "hammer": under the variant, a round's fifth team goes without a vote (D9 keeps it off by default).
  if (state.attempt >= 5 && state.settings.fifthRejection === 'auto_approve') {
    return [
      proposed,
      {type: 'TeamAutoApproved', round: state.round, attempt: state.attempt, at: now},
    ];
  }
  return [proposed];
}

/** A quest's result once its cards are in — a missing card counts as Success (05 §4) — and what follows it. */
function resolveQuest(
  state: AvalonState,
  cards: ReadonlyArray<Card | null>,
  now: number,
): AvalonEvent[] {
  const fails = cards.filter((c) => c === 'fail').length;
  const result: QuestResult = {
    round: state.round,
    team: teamOf(state),
    fails,
    success: fails < failsNeeded(state.players, state.round),
  };
  return [{type: 'QuestResolved', ...result}, ...afterQuest(state, [...state.quests, result], now)];
}

/** The Lady's holder looks at `target`, who takes her; then the next round. */
function examine(state: AvalonState, target: Seat, now: number): AvalonEvent[] {
  return [
    {type: 'LadyExamined', round: state.round, holder: state.lady!.holder, target},
    nextRound(state, now),
  ];
}

/** The Assassin names `target`: Merlin, and evil wins; anyone else, and good wins. */
function assassinate(state: AvalonState, target: Seat): AvalonEvent[] {
  const hit = state.roles[target - 1] === 'merlin';
  return [
    {type: 'AssassinationResolved', assassin: assassinOf(state)!, target, hit},
    hit
      ? {type: 'GameOver', winner: 'evil', reason: 'merlin_assassinated'}
      : {type: 'GameOver', winner: 'good', reason: 'assassin_missed'},
  ];
}

/** Who a stage is waiting for — the seats a deadline or ⏭️ gives the defaults to. Public: the board shows it. */
function awaited(state: AvalonState): Seat[] {
  switch (state.stage) {
    case 'team':
      return [state.leader];
    case 'vote':
      return seatsOf(state.players).filter((s) => state.votes[s - 1] === null);
    case 'quest':
      return teamOf(state).filter((s) => !state.played.includes(s));
    case 'lady':
      return state.lady ? [state.lady.holder] : [];
    case 'assassin': {
      const assassin = assassinOf(state);
      return assassin === null ? [] : [assassin];
    }
    default:
      return [];
  }
}

/** The leader's team when time runs out: their picks, then themselves, then the seats after them clockwise. */
function filledTeam(state: AvalonState): Seat[] {
  const size = teamSize(state.players, state.round);
  const team = [...state.draft];
  for (let i = 0; i < state.players && team.length < size; i++) {
    const seat = ((state.leader - 1 + i) % state.players) + 1;
    if (!team.includes(seat)) team.push(seat);
  }
  return sorted(team);
}

/**
 * The documented defaults (05 §4) for whoever the stage is waiting for: who they were (`DefaultsApplied`, public),
 * then what it comes to — the leader's team filled up, the missing votes not approvals, the missing cards Successes,
 * the Lady's or the Assassin's pick confirmed; with no pick, the Lady not used this round and the assassination
 * missed.
 */
function defaults(state: AvalonState, by: Lapse['by'], now: number): AvalonEvent[] | Rejection {
  const {stage} = state;
  if (
    stage !== 'team' &&
    stage !== 'vote' &&
    stage !== 'quest' &&
    stage !== 'lady' &&
    stage !== 'assassin'
  ) {
    return reject('wrong_stage');
  }
  const lapse: AvalonEvent = {
    type: 'DefaultsApplied',
    stage,
    round: state.round,
    attempt: state.attempt,
    by,
    seats: awaited(state),
  };
  switch (stage) {
    case 'team':
      return [lapse, ...proposal(state, filledTeam(state), now)];
    case 'vote':
      return [lapse, ...reveal(state, state.votes, now)];
    case 'quest':
      return [lapse, ...resolveQuest(state, state.cards, now)];
    case 'lady': {
      const lady = state.lady;
      if (!lady) return reject('wrong_stage');
      return lady.pick !== null
        ? [lapse, ...examine(state, lady.pick, now)]
        : [
            lapse,
            {type: 'LadySkipped', round: state.round, holder: lady.holder},
            nextRound(state, now),
          ];
    }
    case 'assassin':
      return state.target !== null
        ? [lapse, ...assassinate(state, state.target)]
        : [lapse, {type: 'GameOver', winner: 'good', reason: 'assassin_timeout'}];
  }
}

/** The phase (the step moves when it changes): a key that changes exactly when every prompt should be renewed. */
function phaseOf(state: AvalonState): string {
  switch (state.stage) {
    case 'team':
      return `team:${state.round}-${state.attempt}`;
    case 'vote':
      return `vote:${state.round}-${state.attempt}`;
    case 'quest':
      return `quest:${state.round}`;
    case 'lady':
      return `lady:${state.round}`;
    default:
      return state.stage;
  }
}

/** The leader's checks for picking and confirming a team. */
function asLeader(state: AvalonState, seat: Seat): Rejection | undefined {
  if (state.stage !== 'team') return reject('wrong_stage');
  if (seat !== state.leader) return reject('not_leader');
  return undefined;
}

function asAssassin(state: AvalonState, seat: Seat): Rejection | undefined {
  if (state.stage !== 'assassin') return reject('wrong_stage');
  if (seat !== assassinOf(state)) return reject('not_assassin');
  return undefined;
}

/** The Lady's holder, during her stage: the Lady, or why not. */
function asHolder(state: AvalonState, seat: Seat): Lady | Rejection {
  if (state.stage !== 'lady' || !state.lady) return reject('wrong_stage');
  if (seat !== state.lady.holder) return reject('not_holder');
  return state.lady;
}

function decide(
  state: AvalonState,
  command: Command<AvalonAction>,
  _rng: Rng,
): AvalonEvent[] | Rejection {
  if (state.stage === 'over') return reject('game_over');
  if (state.stage === 'setup') return reject('not_started');
  const {actor, action, now} = command;
  if (action.type === 'left') {
    // The table says a seat left (04 §9): recorded once, publicly. When it was the last evil seat at an assassination,
    // nobody is left to name Merlin: the quests stand, and good wins.
    if (actor !== 'system') return reject('not_a_seat');
    if (!isSeat(state, action.seat) || (state.departed ?? []).includes(action.seat)) return [];
    const events: AvalonEvent[] = [{type: 'SeatLeft', seat: action.seat}];
    const after = events.reduce(evolve, state);
    if (state.stage === 'assassin' && assassinOf(after) === null) {
      events.push({type: 'GameOver', winner: 'good', reason: 'three_successes'});
    }
    return events;
  }
  if (action.type === 'timeout' || action.type === 'skip') {
    // The deadline's action comes from the system; ⏭️ from the host, or the system for seats that left the table.
    const allowed =
      action.type === 'timeout' ? actor === 'system' : actor === 'host' || actor === 'system';
    if (!allowed) return reject('not_a_seat');
    if (action.phase !== phaseOf(state)) return reject('stale');
    const by = action.type === 'timeout' ? 'timeout' : actor === 'host' ? 'host' : 'absent';
    return defaults(state, by, now);
  }
  if (typeof actor !== 'object' || !isSeat(state, actor.seat)) return reject('not_a_seat');
  const me = actor.seat;
  const size = teamSize(state.players, state.round);
  switch (action.type) {
    case 'toggle': {
      const no = asLeader(state, me);
      if (no) return no;
      if (!isSeat(state, action.seat)) {
        return reject('seat_range', {seat: action.seat, players: state.players});
      }
      if (state.draft.includes(action.seat)) {
        return [{type: 'DraftChanged', team: state.draft.filter((s) => s !== action.seat)}];
      }
      if (state.draft.length >= size) return reject('team_full', {need: size});
      return [{type: 'DraftChanged', team: sorted([...state.draft, action.seat])}];
    }
    case 'draft': {
      const no = asLeader(state, me);
      if (no) return no;
      const team = action.team;
      const outside = team.find((s) => !isSeat(state, s));
      if (outside !== undefined)
        return reject('seat_range', {seat: outside, players: state.players});
      const twice = team.find((s, i) => team.indexOf(s) !== i);
      if (twice !== undefined) return reject('seat_duplicate', {seat: twice});
      if (team.length !== size) return reject('team_size', {need: size, got: team.length});
      if (sameSeats(team, state.draft)) return [];
      return [{type: 'DraftChanged', team: sorted(team)}];
    }
    case 'propose': {
      const no = asLeader(state, me);
      if (no) return no;
      if (state.draft.length !== size) {
        return reject('team_size', {need: size, got: state.draft.length});
      }
      return proposal(state, state.draft, now);
    }
    case 'vote': {
      if (state.stage !== 'vote') return reject('wrong_stage');
      const mine = state.votes[me - 1] ?? null;
      if (mine === action.approve) return [];
      if (mine !== null && state.settings.voteChanges === 'locked') return reject('vote_locked');
      const votes = state.votes.with(me - 1, action.approve);
      const cast: AvalonEvent = {type: 'VoteCast', seat: me, approve: action.approve};
      return votes.includes(null) ? [cast] : [cast, ...reveal(state, votes, now)];
    }
    case 'withdraw': {
      // Until the last vote is in (that one reveals the votes and moves the stage on), once per leader's turn.
      if (state.stage !== 'vote') return reject('wrong_stage');
      if (me !== state.leader) return reject('not_leader');
      if (state.settings.withdraw === false) return reject('withdraw_off');
      if (state.withdrawn) return reject('withdrawn_once');
      const team = current(state)?.team;
      if (!team) return reject('wrong_stage');
      return [
        {
          type: 'TeamWithdrawn',
          round: state.round,
          attempt: state.attempt,
          leader: me,
          team,
          at: now,
        },
      ];
    }
    case 'card': {
      if (state.stage !== 'quest') return reject('wrong_stage');
      const team = teamOf(state);
      if (!team.includes(me)) return reject('not_on_team');
      if (state.played.includes(me)) return reject('card_played');
      if (action.card !== 'success' && action.card !== 'fail') return reject('bad_card');
      // The reason itself says the seat is good: never logged (S6).
      if (action.card === 'fail' && !isEvil(state.roles[me - 1]!)) {
        return reject('good_must_succeed', undefined, true);
      }
      const played: AvalonEvent = {type: 'QuestCardPlayed', seat: me, card: action.card};
      if (state.played.length + 1 < team.length) return [played];
      return [played, ...resolveQuest(state, state.cards.with(me - 1, action.card), now)];
    }
    case 'ladyPick': {
      const lady = asHolder(state, me);
      if (isRejection(lady)) return lady;
      if (!isSeat(state, action.seat)) {
        return reject('seat_range', {seat: action.seat, players: state.players});
      }
      if (action.seat === me) return reject('lady_self');
      if (lady.holders.includes(action.seat)) return reject('lady_held', {seat: action.seat});
      if (lady.pick === action.seat) return [];
      return [{type: 'LadyPicked', seat: action.seat}];
    }
    case 'ladyExamine': {
      const lady = asHolder(state, me);
      if (isRejection(lady)) return lady;
      if (lady.pick === null) return reject('no_pick');
      return examine(state, lady.pick, now);
    }
    case 'target': {
      const no = asAssassin(state, me);
      if (no) return no;
      if (!isSeat(state, action.seat)) {
        return reject('seat_range', {seat: action.seat, players: state.players});
      }
      // The Assassin names a good player (05 §6); the refusal names an evil seat, so it stays out of the log.
      if (isEvil(state.roles[action.seat - 1]!)) return reject('target_evil', undefined, true);
      if (state.target === action.seat) return [];
      return [{type: 'TargetChanged', seat: action.seat}];
    }
    case 'assassinate': {
      const no = asAssassin(state, me);
      if (no) return no;
      if (state.target === null) return reject('no_target');
      return assassinate(state, state.target);
    }
    default:
      return reject('unknown_action');
  }
}

/** When the stage an event opens began: its deadline counts from it (an event from before P3 has no time). */
const began = (at: number | undefined): {since?: number} => (at === undefined ? {} : {since: at});

function evolve(state: AvalonState, event: AvalonEvent): AvalonState {
  switch (event.type) {
    case 'Dealt':
      return {
        ...initial(),
        players: event.players,
        settings: event.settings,
        roles: event.roles,
        ...(event.mode ? {mode: event.mode} : {}),
        votes: Array<boolean | null>(event.players).fill(null),
        cards: Array<Card | null>(event.players).fill(null),
      };
    case 'TeamBuilding':
      return {
        ...state,
        stage: 'team',
        round: event.round,
        attempt: event.attempt,
        leader: event.leader,
        draft: [],
        votes: Array<boolean | null>(state.players).fill(null),
        withdrawn: false,
        ...began(event.at),
      };
    case 'TeamWithdrawn':
      // The proposal is gone (the next one takes its number); its votes are dropped unrevealed.
      return {
        ...state,
        stage: 'team',
        draft: event.team,
        votes: Array<boolean | null>(state.players).fill(null),
        withdrawn: true,
        ...began(event.at),
        proposals: state.proposals.filter(
          (p) => !(p.round === event.round && p.attempt === event.attempt),
        ),
        withdrawals: [
          ...(state.withdrawals ?? []),
          {round: event.round, attempt: event.attempt, leader: event.leader, team: event.team},
        ],
      };
    case 'DraftChanged':
      return {...state, draft: event.team};
    case 'TeamProposed':
      return {
        ...state,
        stage: 'vote',
        draft: [],
        votes: Array<boolean | null>(state.players).fill(null),
        ...began(event.at),
        proposals: [
          ...state.proposals,
          {
            round: event.round,
            attempt: event.attempt,
            leader: event.leader,
            team: event.team,
            votes: null,
            approved: null,
            auto: false,
          },
        ],
      };
    case 'VoteCast':
      return {...state, votes: state.votes.with(event.seat - 1, event.approve)};
    case 'VotesRevealed':
      return {
        ...state,
        // A rejected team waits here for what comes next in the same commit (the next proposal, or the end).
        stage: event.approved ? 'quest' : state.stage,
        ...began(event.at),
        votes: Array<boolean | null>(state.players).fill(null),
        cards: Array<Card | null>(state.players).fill(null),
        played: [],
        proposals: state.proposals.map((p) =>
          p.round === event.round && p.attempt === event.attempt
            ? {...p, votes: event.votes, approved: event.approved}
            : p,
        ),
      };
    case 'TeamAutoApproved':
      return {
        ...state,
        stage: 'quest',
        ...began(event.at),
        cards: Array<Card | null>(state.players).fill(null),
        played: [],
        proposals: state.proposals.map((p) =>
          p.round === event.round && p.attempt === event.attempt
            ? {...p, approved: true, auto: true}
            : p,
        ),
      };
    case 'QuestCardPlayed':
      return {
        ...state,
        // An erased card (null) still counts as played: the log keeps "seat N submitted" (D10).
        cards: state.cards.with(event.seat - 1, event.card),
        played: [...state.played, event.seat],
      };
    case 'QuestResolved':
      return {
        ...state,
        // The cards go: from here on only the number of Fails exists, in the state and in the log (D10).
        cards: Array<Card | null>(state.players).fill(null),
        played: [],
        quests: [
          ...state.quests,
          {round: event.round, team: event.team, fails: event.fails, success: event.success},
        ],
      };
    case 'LadyGiven':
      return {...state, lady: {holder: event.seat, holders: [event.seat], pick: null, uses: []}};
    case 'LadyStarted':
      return state.lady
        ? {...state, stage: 'lady', ...began(event.at), lady: {...state.lady, pick: null}}
        : state;
    case 'LadyPicked':
      return state.lady ? {...state, lady: {...state.lady, pick: event.seat}} : state;
    case 'LadyExamined': {
      if (!state.lady) return state;
      const {holders, uses} = state.lady;
      return {
        ...state,
        // She passes to the player she examined, who can't be examined from now on.
        lady: {
          holder: event.target,
          holders: [...holders, event.target],
          pick: null,
          uses: [...uses, {round: event.round, holder: event.holder, target: event.target}],
        },
      };
    }
    case 'LadySkipped':
      // Not used this round: she stays with her holder, who may use her after the next quest.
      return state.lady
        ? {
            ...state,
            lady: {
              ...state.lady,
              pick: null,
              uses: [...state.lady.uses, {round: event.round, holder: event.holder, target: null}],
            },
          }
        : state;
    case 'AssassinationStarted':
      return {...state, stage: 'assassin', target: null, ...began(event.at)};
    case 'TargetChanged':
      return {...state, target: event.seat};
    case 'AssassinationResolved':
      return {
        ...state,
        assassination: {assassin: event.assassin, target: event.target, hit: event.hit},
      };
    case 'DefaultsApplied': {
      const {stage, round, attempt, by, seats} = event;
      return {...state, lapses: [...(state.lapses ?? []), {stage, round, attempt, by, seats}]};
    }
    case 'SeatLeft':
      return {
        ...state,
        departed: [...(state.departed ?? []), event.seat],
        // A departed Assassin's pick goes with them: whoever names Merlin now picks afresh.
        target:
          state.stage === 'assassin' && assassinOf(state) === event.seat ? null : state.target,
      };
    case 'GameOver':
      return {...state, stage: 'over', winner: event.winner, reason: event.reason};
    default:
      // An event a newer build added (a rollback with a game in flight): recovery ends the game instead of folding
      // it to undefined (the review before P6, F3).
      throw new Error(`Avalon can't fold an unknown event: ${(event as {type: string}).type}`);
  }
}

function view(state: AvalonState, viewer: Viewer): AvalonView {
  const over = state.stage === 'over';
  if (viewer === 'omniscient' && !over) {
    throw new Error('the omniscient view exists only once the game is over (S2)');
  }
  const me = typeof viewer === 'object' && isSeat(state, viewer.seat) ? viewer.seat : null;
  const myRole = me === null ? null : (state.roles[me - 1] ?? null);
  const myTeam = myRole === null ? null : TEAM_OF[myRole];
  const knows = me === null ? null : knowledgeOf(state.roles, me);
  return {
    players: state.players,
    stage: state.stage,
    round: state.round,
    attempt: state.attempt,
    leader: state.leader,
    sizes: [...teamSizes(state.players)],
    twoFails: state.players > 0 ? twoFailQuest(state.players) : null,
    inPlay: [...state.roles].sort((a, b) => ROLES.indexOf(a) - ROLES.indexOf(b)),
    knowledge: state.settings.knowledge,
    fifthRejection: state.settings.fifthRejection,
    voteChanges: state.settings.voteChanges,
    team: teamOf(state),
    voted:
      state.stage === 'vote'
        ? seatsOf(state.players).filter((s) => state.votes[s - 1] !== null)
        : [],
    played: state.stage === 'quest' ? state.played : [],
    proposals: state.proposals,
    quests: state.quests,
    assassination: state.assassination,
    winner: state.winner,
    reason: state.reason,
    roles: over ? state.roles : null,
    me,
    myRole,
    myTeam,
    seenEvil: knows?.evil ?? null,
    merlinCandidates: knows?.merlinCandidates ?? null,
    evilTeam:
      myTeam === 'evil' && (state.stage === 'assassin' || over) ? evilSeats(state.roles) : null,
    myVote: me !== null && state.stage === 'vote' ? (state.votes[me - 1] ?? null) : null,
    draft: me !== null && state.stage === 'team' && me === state.leader ? state.draft : null,
    target:
      me !== null && state.stage === 'assassin' && me === assassinOf(state) ? state.target : null,
    lady: ladyView(state, me, over),
    lapses: state.lapses ?? [],
    withdrawn: state.withdrawn ?? false,
    withdrawals: state.withdrawals ?? [],
    departed: state.departed ?? [],
    assassin: over
      ? assassinOf(state)
      : me !== null && state.stage === 'assassin' && assassinOf(state) === me
        ? me
        : null,
  };
}

/** The Lady as a viewer sees her: public but for the holder's pick, and the results only the holder saw (S1). */
function ladyView(state: AvalonState, me: Seat | null, over: boolean): LadyView | null {
  const lady = state.lady;
  if (!lady) return null;
  // A use that examined someone (not one the deadline skipped), seen by its holder — or by all, once it is over.
  const findings = lady.uses.flatMap((u): LadyFinding[] =>
    u.target !== null && (over || u.holder === me)
      ? [
          {
            round: u.round,
            holder: u.holder,
            target: u.target,
            team: TEAM_OF[state.roles[u.target - 1]!],
          },
        ]
      : [],
  );
  return {
    holder: lady.holder,
    holders: lady.holders,
    uses: lady.uses,
    pick: me !== null && state.stage === 'lady' && me === lady.holder ? lady.pick : null,
    findings,
  };
}

const VOTE_OPTIONS = [
  {arg: 'y', action: {type: 'vote', approve: true}},
  {arg: 'n', action: {type: 'vote', approve: false}},
] as const satisfies ReadonlyArray<{arg: string; action: AvalonAction}>;

const WITHDRAW_OPTION = {arg: 'w', action: {type: 'withdraw'}} as const satisfies {
  arg: string;
  action: AvalonAction;
};

/** The same two cards for every member, good or evil (S4): a good player's Fail is refused with a popup. */
const QUEST_OPTIONS = [
  {arg: 's', action: {type: 'card', card: 'success'}},
  {arg: 'f', action: {type: 'card', card: 'fail'}},
] as const satisfies ReadonlyArray<{arg: string; action: AvalonAction}>;

function prompts(state: AvalonState, seat: Seat): Prompt<AvalonAction>[] {
  if (!isSeat(state, seat)) return [];
  const context = {round: state.round, attempt: state.attempt};
  switch (state.stage) {
    case 'team':
      if (seat !== state.leader) return [];
      return [
        {
          key: 'team',
          ns: 't',
          options: [
            ...seatsOf(state.players).map((s) => ({
              arg: String(s),
              action: {type: 'toggle', seat: s} as const,
            })),
            {arg: 'ok', action: {type: 'propose'}},
          ],
          context,
        },
      ];
    // A part done stays on screen without buttons until the phase ends (a locked vote, a card in), then the prompt
    // is deleted: the sections show the outcome.
    case 'vote': {
      const locked = state.settings.voteChanges === 'locked' && state.votes[seat - 1] !== null;
      // The leader may take the team back once per turn, whether or not they have voted.
      const options: Array<{arg: string; action: AvalonAction}> = locked ? [] : [...VOTE_OPTIONS];
      if (seat === state.leader && !state.withdrawn && state.settings.withdraw !== false) {
        options.push(WITHDRAW_OPTION);
      }
      return [{key: 'vote', ns: 'v', options, context}];
    }
    case 'quest': {
      if (!teamOf(state).includes(seat)) return [];
      const done = state.played.includes(seat);
      return [
        {key: 'quest', ns: 'q', options: done ? [] : QUEST_OPTIONS, context: {round: state.round}},
      ];
    }
    case 'lady': {
      // `l` is the bot's own namespace (the /lang picker): the Lady's is `ld`.
      const lady = state.lady;
      if (!lady || seat !== lady.holder) return [];
      return [
        {
          key: 'lady',
          ns: 'ld',
          options: [
            ...ladyTargets(state, lady).map((s) => ({
              arg: String(s),
              action: {type: 'ladyPick', seat: s} as const,
            })),
            {arg: 'ok', action: {type: 'ladyExamine'}},
          ],
          context: {round: state.round},
        },
      ];
    }
    case 'assassin': {
      if (seat !== assassinOf(state)) return [];
      const targets = seatsOf(state.players).filter((s) => !isEvil(state.roles[s - 1]!));
      return [
        {
          key: 'assassin',
          ns: 'a',
          options: [
            ...targets.map((s) => ({arg: String(s), action: {type: 'target', seat: s} as const})),
            {arg: 'ok', action: {type: 'assassinate'}},
          ],
        },
      ];
    }
    default:
      return [];
  }
}

function outcome(state: AvalonState): Outcome | undefined {
  if (state.stage !== 'over' || state.winner === null || state.reason === null) return undefined;
  const winner = state.winner;
  const results = seatsOf(state.players).map((seat) => {
    const role = state.roles[seat - 1]!;
    // A seat that left isn't credited with the result, nor charged with it (Q22).
    const left = (state.departed ?? []).includes(seat);
    return {
      seat,
      won: TEAM_OF[role] === winner,
      role,
      team: TEAM_OF[role],
      ...(left ? {left: true} : {}),
    };
  });
  return {
    winners: results.filter((r) => r.won).map((r) => r.seat),
    reason: state.reason,
    results,
  };
}

const TIMED: readonly Stage[] = ['team', 'vote', 'quest', 'lady', 'assassin'];

/** The current stage's deadline in seconds, when the table plays with timers (05 §4). */
function stageSeconds(state: AvalonState): number | null {
  const s = state.settings;
  if (!s.timers) return null;
  switch (state.stage) {
    case 'team':
      return s.teamSeconds;
    case 'vote':
      return s.voteSeconds;
    case 'quest':
      return s.questSeconds;
    case 'lady':
      return s.ladySeconds;
    case 'assassin':
      return s.assassinSeconds;
    default:
      return null;
  }
}

/**
 * The stage's deadline (03 §7): counted from when it began, keyed by the stage's prompt, closed by the defaults
 * (`defaults`). None without timers, nor for a stage from a log older than P3 (no start time).
 */
function deadlines(state: AvalonState): Deadline<AvalonAction>[] {
  const seconds = stageSeconds(state);
  // 0 = 不限時 for this stage (Q29): no deadline, no reminder, no countdown — the host's ⏭️ still works.
  if (!seconds || !state.since) return [];
  return [
    {
      key: state.stage,
      at: state.since + seconds * 1000,
      from: state.since,
      action: {type: 'timeout', phase: phaseOf(state)},
    },
  ];
}

/** The host's ⏭️: the stage's defaults, now, for whoever it is waiting for. */
function skip(state: AvalonState): AvalonAction | undefined {
  return TIMED.includes(state.stage) && awaited(state).length > 0
    ? {type: 'skip', phase: phaseOf(state)}
    : undefined;
}

/**
 * Table talk at an online table (04 §8): everyone hears everyone — except during the assassination, when the evil
 * team (Oberon included: it has just shown itself, 05 §8) talks among itself about who Merlin is.
 */
function talk(state: AvalonState, seat: Seat): {channel: string; to: Seat[]} | null {
  if (!isSeat(state, seat)) return null;
  if (state.stage === 'assassin' && isEvil(state.roles[seat - 1]!)) {
    return {channel: 'evil', to: evilSeats(state.roles).filter((s) => s !== seat)};
  }
  return {channel: 'table', to: seatsOf(state.players).filter((s) => s !== seat)};
}

/**
 * Typed approvals and rejections (04 §1: buttons first, typing works), in both languages: the English buttons'
 * own words too ("Approve" did nothing in P2's live run). Compared after NFKC, trimming a trailing "!" or ".", and
 * lower-casing.
 */
const APPROVE = new Set([
  'y',
  'yes',
  'approve',
  'approved',
  'accept',
  'agree',
  'ok',
  'okay',
  '贊成',
  '赞成',
  '同意',
  '好',
  '通過',
  '通过',
  '✅',
  '👍',
]);
const REJECT = new Set([
  'n',
  'no',
  'reject',
  'rejected',
  'decline',
  'disagree',
  'nope',
  '反對',
  '反对',
  '不同意',
  '不要',
  '否決',
  '否决',
  '❌',
  '👎',
]);

function parseText(
  state: AvalonState,
  seat: Seat,
  text: string,
): AvalonAction | Rejection | undefined {
  if (!isSeat(state, seat)) return undefined;
  const typed = text.normalize('NFKC').trim().toLowerCase();
  const seats = (): {seats: Seat[]} | Rejection | undefined => {
    const parsed = parseSeatList(typed, state.players);
    if (!parsed) return undefined;
    if (parsed.ok) return {seats: parsed.seats};
    return parsed.error === 'range'
      ? reject('seat_range', {seat: parsed.seat, players: state.players})
      : reject('seat_duplicate', {seat: parsed.seat});
  };
  switch (state.stage) {
    case 'team': {
      // The leader's typed team (05 §6) becomes the draft; the ✅ confirm still sends it.
      if (seat !== state.leader) return undefined;
      const got = seats();
      if (!got || 'rejected' in got) return got;
      return {type: 'draft', team: got.seats};
    }
    case 'vote': {
      // Online a word is table talk, never a vote (Q23, decided 2026-10-06): "ok" said to a friend cast an approval,
      // and the last one revealed the vote at once (the review before P6, F8). The buttons vote.
      if (state.mode === 'online') return undefined;
      const word = typed.replace(/[!.。！]+$/u, '');
      if (APPROVE.has(word)) return {type: 'vote', approve: true};
      if (REJECT.has(word)) return {type: 'vote', approve: false};
      return undefined;
    }
    case 'lady': {
      if (seat !== state.lady?.holder) return undefined;
      const got = seats();
      if (!got || 'rejected' in got) return got;
      if (got.seats.length !== 1) return reject('one_target');
      return {type: 'ladyPick', seat: got.seats[0]!};
    }
    case 'assassin': {
      if (seat !== assassinOf(state)) return undefined;
      const got = seats();
      if (!got || 'rejected' in got) return got;
      if (got.seats.length !== 1) return reject('one_target');
      return {type: 'target', seat: got.seats[0]!};
    }
    // Never a quest card: a typed 失敗 would stay readable in the chat (S4).
    default:
      return undefined;
  }
}

/**
 * A fake player's move (dev): a random team (the leader on it more often than not), then confirm; a vote that
 * approves two times in three; Success from good, Fail from evil more often than not; the Assassin's guess at
 * random. Nothing once the seat has done its part.
 */
function autoplay(state: AvalonState, seat: Seat, rng: Rng): AvalonAction | undefined {
  switch (state.stage) {
    case 'team': {
      if (seat !== state.leader) return undefined;
      const size = teamSize(state.players, state.round);
      if (state.draft.length === size) return {type: 'propose'};
      const others = rng.shuffle(seatsOf(state.players).filter((s) => s !== seat));
      const team = (rng.int(100) < 70 ? [seat, ...others] : others).slice(0, size);
      return {type: 'draft', team: sorted(team)};
    }
    case 'vote':
      if (state.votes[seat - 1] !== null) return undefined;
      return {type: 'vote', approve: rng.int(100) < 65};
    case 'quest': {
      if (!teamOf(state).includes(seat) || state.played.includes(seat)) return undefined;
      const fail = isEvil(state.roles[seat - 1]!) && rng.int(100) < 60;
      return {type: 'card', card: fail ? 'fail' : 'success'};
    }
    case 'lady': {
      const lady = state.lady;
      if (!lady || seat !== lady.holder) return undefined;
      if (lady.pick !== null) return {type: 'ladyExamine'};
      return {type: 'ladyPick', seat: rng.pick(ladyTargets(state, lady))};
    }
    case 'assassin': {
      if (seat !== assassinOf(state)) return undefined;
      if (state.target !== null) return {type: 'assassinate'};
      const targets = seatsOf(state.players).filter((s) => !isEvil(state.roles[s - 1]!));
      return {type: 'target', seat: rng.pick(targets)};
    }
    default:
      return undefined;
  }
}

/**
 * D10: once a quest resolves, every quest card's value is erased from the stored log, in the same commit — each
 * `QuestCardPlayed` keeps only "seat N submitted". Called by the runtime inside the transaction.
 */
function scrub(
  appended: readonly AvalonEvent[],
  history: () => ReadonlyArray<StoredEvent<AvalonEvent>>,
): Array<StoredEvent<AvalonEvent>> {
  if (!appended.some((e) => e.type === 'QuestResolved')) return [];
  return history().flatMap(({seq, event}) =>
    event.type === 'QuestCardPlayed' && event.card !== null
      ? [{seq, event: {...event, card: null}}]
      : [],
  );
}

/**
 * D10 for a game ended early (P7, R26): the quest being played will never resolve, so the cards already played are
 * erased now, in the commit that ends the game — a 🏁, an idle game or a closing table mid-quest left them readable in
 * the database. Every value left (only an unresolved quest's can be) goes; a clean log gives nothing.
 */
function scrubEnded(
  history: () => ReadonlyArray<StoredEvent<AvalonEvent>>,
): Array<StoredEvent<AvalonEvent>> {
  return history().flatMap(({seq, event}) =>
    event.type === 'QuestCardPlayed' && event.card !== null
      ? [{seq, event: {...event, card: null}}]
      : [],
  );
}

/**
 * Per-seat numbers for statistics (08 §4.2), from public facts — teams, votes, Fail counts — and the roles revealed
 * at the end. Never a quest card: the bot doesn't know them any more (D10).
 */
function stats(state: AvalonState): Array<{seat: Seat; stats: Record<string, number>}> {
  const evil = (seat: Seat) => isEvil(state.roles[seat - 1]!);
  return seatsOf(state.players).map((seat) => {
    const led = state.proposals.filter((p) => p.leader === seat);
    const voted = state.proposals.filter((p) => p.votes && p.votes[seat - 1] != null);
    const approvals = voted.filter((p) => p.votes![seat - 1] === true);
    // A vote "trusted right": approving a team without evil on it, or rejecting one with evil on it.
    const accurate = voted.filter((p) => p.votes![seat - 1] === !p.team.some(evil));
    const quests = state.quests.filter((q) => q.team.includes(seat));
    const a = state.assassination;
    const role = state.roles[seat - 1];
    const looked = (state.lady?.uses ?? []).filter((u) => u.holder === seat && u.target !== null);
    // The Assassin let the deadline pass: Merlin was hunted and survived, but nobody was named.
    const hunted = a !== null || state.reason === 'assassin_timeout';
    return {
      seat,
      stats: {
        proposals: led.length,
        proposalsApproved: led.filter((p) => p.approved === true).length,
        proposalsWithSelf: led.filter((p) => p.team.includes(seat)).length,
        votes: voted.length,
        approvals: approvals.length,
        accurateVotes: accurate.length,
        quests: quests.length,
        questsFailed: quests.filter((q) => !q.success).length,
        ...(role === 'assassin' && a ? {assassinations: 1, assassinHits: a.hit ? 1 : 0} : {}),
        ...(role === 'merlin' && hunted ? {merlinHunted: 1, merlinSurvived: a?.hit ? 0 : 1} : {}),
        // The Lady's uses, and how many found an evil player: her results are public once the game is over.
        ...(looked.length > 0
          ? {ladyChecks: looked.length, ladyFoundEvil: looked.filter((u) => evil(u.target!)).length}
          : {}),
      },
    };
  });
}

export const avalonRules: GameModule<
  AvalonState,
  AvalonAction,
  AvalonEvent,
  AvalonSettings,
  AvalonView
> = {
  id: 'avalon',
  rulesVersion: 1,
  players: {min: 5, max: 10},
  // 09: the names `/new` and `/rules` accept.
  aliases: ['阿瓦隆', '抵抗組織', '抵抗组织', 'resistance', 'the resistance'],
  settings: avalonSettings,
  initial,
  setup({players, settings, mode, rng, now, dev}: SetupInput<AvalonSettings>): AvalonEvent[] {
    const roles = composition(settings, players);
    if (!roles) throw new Error(`no Avalon setup for ${players} players with these settings`);
    const leader = settings.firstLeader === 'seat1' ? 1 : 1 + rng.int(players);
    return [
      // The owner's pinned role (dev only, 16) is swapped in after the shuffle: the deal is recorded as dealt.
      {type: 'Dealt', players, settings, roles: pinRoles(rng.shuffle(roles), dev?.pins), mode},
      {type: 'TeamBuilding', round: 1, attempt: 1, leader, at: now},
      // The Lady starts at the first leader's right (05 §1).
      ...(settings.lady
        ? [{type: 'LadyGiven', seat: rightOf(leader, players)} satisfies AvalonEvent]
        : []),
    ];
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
  // A departed seat is recorded (Q22): its result isn't counted, and a departed Assassin's call passes on.
  // A game ended early: its record shows every role, as at the end (no winner, so no outcome). Quest cards stay out of
  // every view (D10).
  reveal: (state) => ({...state, stage: 'over'}),
  leave: (state, seat) => (state.stage === 'over' ? undefined : {type: 'left', seat}),
  parseText,
  autoplay,
  // The roles a deal hands out at this count: the dev tools' 🎭 offers them (16).
  composition: (settings, players) => composition(settings, players) ?? undefined,
  // 🔮 透視 (16): who holds what, for the owner's board in dev only.
  seatRoles: (state) => state.roles.map((role, i) => ({seat: i + 1, role})),
  secret: (event) =>
    event.type === 'Dealt' ||
    event.type === 'VoteCast' ||
    event.type === 'QuestCardPlayed' ||
    event.type === 'TargetChanged',
  scrub,
  scrubEnded,
  stats,
};
