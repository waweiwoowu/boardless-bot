import type {Seat, Viewer} from '@boardless/engine';
import {
  evilSeats,
  knowledgeOf,
  ROLES,
  TEAM_OF,
  teamSizes,
  twoFailQuest,
  type RoleId,
  type Team,
} from './roles.js';
import {
  assassinOf,
  isSeat,
  seatsOf,
  teamOf,
  type Assassination,
  type AvalonState,
  type EndReason,
  type LadyFinding,
  type LadyUse,
  type Lapse,
  type Proposal,
  type QuestResult,
  type Stage,
  type Withdrawal,
} from './rules.js';
import type {AvalonSettings} from './settings.js';

/**
 * What one viewer of 阿瓦隆 may know (S1): {@link AvalonView}, and {@link view}, which builds it from the
 * state for a seat, for the public, or — once the game is over — for the omniscient viewer. The screens draw from
 * it and nothing else, and an AI seat gets exactly what its person would (0.2.0's 04 §6): plain JSON, which the
 * test kit checks after every command. The helpers it shares with the rules are `rules.ts`'s.
 */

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

export function view(state: AvalonState, viewer: Viewer): AvalonView {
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
