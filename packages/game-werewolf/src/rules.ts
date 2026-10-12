import {
  aroundTable,
  nextAround,
  passTurn,
  pinRoles,
  reject,
  speakerOf,
  startTurns,
  turnDeadline,
  turnsDone,
  type Command,
  type Deadline,
  type DevStance,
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
  ROLE_DEFS,
  ROLES,
  seatsWith,
  TEAM_OF,
  winner,
  wolfSeats,
  type DeathCause,
  type EndReason,
  type NightPower,
  type RoleId,
  type Team,
} from './roles.js';
import {
  composition,
  DEFAULT_SETTINGS,
  werewolfSettings,
  type WerewolfSettings,
} from './settings.js';

export type {DeathCause} from './roles.js';

/**
 * 狼人殺 as a pure decider (06), with the bot as 主持人 so that nobody sits out. The night runs **in parallel** — the
 * guard, the wolves and the seer at once, the witch as soon as the wolves have decided — and dawn resolves it
 * deterministically (06 §4). The day: each death's last words and ability (the hunter's shot), speeches round the
 * table, the exile vote with one PK, the idiot's reveal, and a win check after every single death (06 §5, §6).
 *
 * **P5, the full game:** the sheriff election on the first day, before the night's deaths are told (上警 · the
 * campaign's speeches and 退水 · the vote · its PK · 警徽流失), the sheriff's 1.5 votes, the day's speech order they
 * choose and their last word, the badge passed or torn at their death; a werewolf's self-destruct (`/boom`, typed: no
 * wolf-only button may show); and the first advanced roles from the registry — 狼王 (shoots when exiled or killed by
 * the pack), 白狼王 (takes one player along when he self-destructs) and 騎士 (one duel a game, `/duel <seat>`).
 *
 * **What a glance at a phone may not tell (S4, the friends' game):** in person every living player gets the same night
 * prompt — the same text, the same buttons — and what their pick means is their role's, said only in the 👁 popup; the
 * dead get the same "last words / ability" step whether or not they have one, so a hunter who doesn't shoot stays
 * hidden. Picks that only a role can't change (the seer's, the witch's) are refused by a popup, never by a missing
 * button.
 */

/**
 * Where the game is. `day` is the moment between two of the day's steps — a dawn, a vote revealed, a death dealt with —
 * inside one command: the next event always moves it on, so no prompt, phase or deadline ever rests on it. P5 adds
 * the sheriff's: `enlist` (who runs, 上警), `badge` (the sheriff passing or tearing the badge) and `direction` (where
 * the day's speeches start).
 */
export type Stage =
  | 'setup'
  | 'night'
  | 'enlist'
  | 'day'
  | 'death'
  | 'badge'
  | 'direction'
  | 'speech'
  | 'vote'
  | 'over';

/** A round of speeches and its vote: the day's and its PK, the sheriff election's (P5) and its PK. */
export type Kind = 'day' | 'pk' | 'sheriff' | 'sheriffPk';

/** What a seat does tonight — fixed at nightfall. `decoy`: a "suspect" pick that does nothing (in person only). */
export type NightTask = NightPower | 'decoy';

/** Which way round the table the day's speeches go, as the sheriff chooses: clockwise counts the seats up. */
export type Direction = 'cw' | 'ccw';

/** A choice: null = none yet; 0 = nobody (空刀, 空守, no check, no potion, abstain, tear); n ≥ 1 = seat n. */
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
  /**
   * The two-part night (Q27, the two-account live check; with decoys and the house rule): how many of the night's
   * three questions each seat has confirmed — 0 its pick, 1 the second part's first question, 2 its second, 3 done —
   * and each seat's first-part pick (the role's move: the guard's, the seer's, a decoy's suspect), which dawn reads.
   * Absent in a night from before (one part).
   */
  answered: number[];
  first: Choice[];
  /** The witch's yes to the antidote in the second part: her poison question is then a 🙅 (one potion a night). */
  saving: boolean;
}

/** A death: who, how (the night's causes are secret until the end), and when. */
export interface Death {
  seat: Seat;
  cause: DeathCause;
  /** The night it happened in (night deaths), else null. */
  night: number | null;
  /** The day it happened on (the exile, a shot, a self-destruct, a duel), else null. */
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
  /** The aim before confirming (the hunter's, the wolf king's, the white wolf king's): the dying player's alone. */
  aim: Seat | null;
}

/** The round of speeches being held. */
export type Speeches = Turns & {day: number; kind: Kind};

/**
 * The vote being held: whom it may choose, who votes, the ballots so far (secret until the reveal) and who has
 * confirmed theirs (public: the board's ✅).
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

/** A vote, revealed (06 §5): every ballot, the most-voted candidates and what came of it. Public. */
export interface Reveal {
  day: number;
  kind: Kind;
  candidates: Seat[];
  voters: Seat[];
  /** Per seat: null = not a voter, or no vote in time (counted as abstaining); 0 = abstained; n = for seat n. */
  ballots: Choice[];
  /** The candidates with the most votes; empty when nobody voted for anyone. */
  top: Seat[];
  /** The one an exile vote put out (a revealed idiot included); null when nobody — and in a sheriff vote. */
  exiled: Seat | null;
  /** The one voted out showed the idiot's card and lives. */
  idiot: boolean;
  /**
   * The voters who hadn't confirmed when a deadline or ⏭️ revealed the vote: a pick they made counted, no pick was an
   * abstention. Absent in a game from before rules version 3.
   */
  late?: Seat[];
  /** The sheriff whose exile ballot counted 1.5 (P5); null without one, and in a sheriff vote. */
  sheriff: Seat | null;
}

/** A shot at a death step: the hunter's, the wolf king's, or whom the white wolf king took along (P5). Public. */
export interface Shot {
  day: number;
  seat: Seat;
  target: Seat;
  /** The shooter's role: told with the shot (the card is shown to shoot). */
  role: RoleId;
}

/** The knight's duel (P5): public — the knight shows the card to duel. */
export interface Duel {
  day: number;
  seat: Seat;
  target: Seat;
  /** The target was a werewolf (who died, and night fell); else the knight died and the day went on. */
  wolf: boolean;
}

/** The sheriff election being held (06 §5, P5). */
export interface Election {
  day: number;
  /** Per seat: null = undecided, true = 上警, false = 不上警 — changeable until ✅, secret until everyone has decided. */
  runs: Array<boolean | null>;
  /** Per seat: the choice confirmed (public: the board's ✅). */
  decided: boolean[];
  /** Everyone has decided and the runs are told: the campaign is on. */
  revealed: boolean;
  /** Who ran (上警), in seat order, once told. */
  ran: Seat[];
  /** Who withdrew (退水): out of the race, and without a vote. */
  withdrawn: Seat[];
  /** Per seat: a candidate's 退水 picked but not confirmed yet — theirs alone. */
  leaving: boolean[];
}

/** How an election ended (P5) — or that a self-destruct put it off to the next day (`deferred`). */
export type ElectionEnd =
  'vote' | 'alone' | 'nobody' | 'everyone' | 'withdrawn' | 'tie' | 'no_votes' | 'boom' | 'deferred';

/** An election as the record keeps it: public. */
export interface ElectionRecord {
  day: number;
  ran: Seat[];
  withdrawn: Seat[];
  /** The sheriff it made; null: nobody (警徽流失), or nobody yet when it was put off. */
  sheriff: Seat | null;
  why: ElectionEnd;
}

/**
 * The day's public moments, in the order they happened (P5): what the board's log, the day section, `/history` and
 * the review tell — so a self-destruct, a duel or the badge come where they belong. Each points at its record.
 */
export type Moment =
  | {type: 'election'; day: number; index: number}
  | {type: 'dawn'; day: number; night: number; deaths: Seat[]}
  | {type: 'shot'; day: number; index: number}
  | {type: 'badge'; day: number; seat: Seat; to: number}
  | {type: 'boom'; day: number; seat: Seat}
  | {type: 'duel'; day: number; index: number}
  | {type: 'vote'; day: number; index: number}
  /** A seat that left the table, taken out by the host (Q22); `badge`: it held the sheriff's badge, now lost. */
  | {type: 'left'; day: number; seat: Seat; badge: boolean};

/**
 * Seats that didn't act before a deadline (or the host's ⏭️, or that had left the table) and got the documented
 * default (06 §3, R-G4): at night a pick made stands, else no action (the wolves' picks that are in decide); in a vote
 * a pick made counts, else an abstention; a speech or a last word ended, an ability not used — a hunter's unconfirmed
 * aim stands; not running for sheriff; the badge torn unless picked; the speeches clockwise. A night's are secret:
 * who had something to do at night would say who has a role.
 */
export interface Lapse {
  stage: 'night' | 'enlist' | 'death' | 'badge' | 'direction' | 'speech' | 'vote';
  night: number;
  day: number;
  by: 'timeout' | 'host' | 'absent';
  seats: Seat[];
}

/**
 * The owner's 矛盾 on a seat (16, dev only — never dispatched in prod). **`shield`** (盾): nobody else's move can take
 * the seat out of the game — the wolves' kill, the witch's poison, an exile ballot, a shot or a take, a duel (in
 * `decide`). **`spear`** (矛): the fake players aim at it — the pack's kill, the poison, a vote, a shot or a take, a duel,
 * the badge, the seer's check — but never protect it (the guard, the antidote), so the attack lands (in `autoplay`;
 * a person's moves are their own). null: neither, since it was set. Public: the board shows 🛡️ or 🔱.
 */
export interface Stance {
  seat: Seat;
  stance: DevStance | null;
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
  /**
   * The night being played — and, until its deaths are told, the night whose dawn waits for the sheriff election
   * (06 §5: the election comes first).
   */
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
  /** The dead players whose step is still to come; the first is the current one during a death or badge step. */
  queue: Seat[];
  /**
   * What follows the steps: the day's speeches (after a dawn), the night (after an exile, a self-destruct, a duel won),
   * the held dawn's deaths (a self-destruct in the election), or the speeches again (the knight's duel lost).
   */
  afterQueue: 'speeches' | 'night' | 'dawn' | 'resume';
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
  /** The sheriff (P5): the badge holder, public; null without one. */
  sheriff: Seat | null;
  /** The sheriff election being held, or null. */
  election: Election | null;
  /** An election is still to come: before the first dawn's deaths are told, and again after a self-destruct put it off. */
  electionDue: boolean;
  /** How many werewolves self-destructed during an election: after one the next election is the last. */
  campaignBooms: number;
  elections: ElectionRecord[];
  /** The badge step: whose, and their pick (0 = tear), theirs until ✅. */
  badge: {seat: Seat; pick: Choice} | null;
  duels: Duel[];
  /** The public moments, in order (P5). */
  log: Moment[];
  /**
   * Who has ⚡ 發動技能's screen open (P5's live check): anyone living may open it while a day ability could be used,
   * whatever their role, so it says nothing; it closes with ↩️ or when the day stops talking.
   */
  armed: Seat[];
  /**
   * The seats that left the table during the game (public; Q22): alive until the host takes them out
   * (`SeatRemoved`), never credited with the result. Absent in a state saved before 2026-10-06.
   */
  departed?: Seat[];
  /** The owner's 矛盾 (16), by seat: absent in every game the dev tools didn't set one in. */
  stances?: Stance[];
  winner: Team | null;
  reason: EndReason | null;
}

export type WerewolfAction =
  /** A night pick (0 = nobody): what it means is the seat's role's (kill, protect, check, potion, suspect). */
  | {type: 'night'; target: number}
  /**
   * ✅ 確定: the seat's pick is final — tonight's (the seer's check and the witch's answer happen now), its ballot, its
   * 上警 choice, a candidate's 退水, or the sheriff's badge.
   */
  | {type: 'confirm'}
  /** The dying player aims (the hunter, the wolf king; the white wolf king after his self-destruct), then confirms. */
  | {type: 'aim'; target: Seat}
  | {type: 'shoot'}
  /** The dying player's step ends: last words said, no ability used. */
  | {type: 'pass'}
  | {type: 'endSpeech'}
  /** A ballot (0 = abstain), changeable until ✅. */
  | {type: 'vote'; target: number}
  /** 上警 or not (P5), changeable until ✅. */
  | {type: 'run'; run: boolean}
  /** A candidate's 退水 (P5): picked, or picked again to keep running; final with ✅. */
  | {type: 'leave'}
  /** The sheriff's badge (P5): to a living player, or 0 to tear it; final with ✅. */
  | {type: 'badge'; target: number}
  /** Where the day's speeches start (P5): the sheriff's choice. */
  | {type: 'direction'; dir: Direction}
  /** A werewolf self-destructs (P5, typed `/boom`). */
  | {type: 'boom'}
  /** The knight duels a player (P5, typed `/duel 5`). */
  | {type: 'duel'; target: number}
  /** ⚡ 發動技能 (P5's live check): opens the day abilities' screen — `/boom`'s and `/duel`'s buttons — or closes it. */
  | {type: 'ability'; open: boolean}
  /** A seat left the table (the system, at once: `leave`). */
  | {type: 'left'; seat: Seat}
  /** The host takes a seat that left out of the game (Q22): out, as a death. */
  | {type: 'remove'; seat: Seat}
  /** The owner's 矛盾 on a seat — a shield, a spear or neither (16): the system's, from the dev tools only. */
  | {type: 'stance'; seat: Seat; stance: DevStance | null}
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
 * confirmed would have counted how many of the awaited were wolves. The day's events (P5) may name what they are —
 * a shot, a self-destruct, a duel are public the moment they happen — but a choice still secret (a 上警 pick, a 退水
 * not confirmed, the badge before ✅) is one event type whatever it is.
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
  /**
   * The night's deaths in action order — the wolves', then the poison — with their causes (secret). `dayOver`: told
   * after a self-destruct ended the sheriff election, so the night follows the steps.
   */
  | {
      type: 'DawnBroke';
      night: number;
      deaths: Array<{seat: Seat; cause: 'wolves' | 'poison'}>;
      at: number;
      dayOver: boolean;
    }
  /**
   * The sheriff election begins, the night's deaths held back until it ends (06 §5). `resume`: the one a
   * self-destruct put off, its candidates kept.
   */
  | {type: 'ElectionBegan'; day: number; at: number; resume: boolean}
  /** 上警 or not, picked (secret until everyone has decided). */
  | {type: 'RunPicked'; seat: Seat; run: boolean}
  /** The 上警 choice confirmed (public that it is, not what). */
  | {type: 'RunConfirmed'; seat: Seat}
  /** Everyone has decided: who runs. */
  | {type: 'RunsRevealed'; day: number; ran: Seat[]}
  /** A candidate's 退水 picked (`on`) or taken back — theirs until confirmed. */
  | {type: 'WithdrawPicked'; seat: Seat; on: boolean}
  /** 退水: out of the race, without a vote (public). */
  | {type: 'Withdrew'; seat: Seat; at: number}
  | {
      type: 'ElectionEnded';
      day: number;
      sheriff: Seat | null;
      why: Exclude<ElectionEnd, 'deferred'>;
    }
  /** A self-destruct put the election off to the next day (the `next_day` house rule). */
  | {type: 'ElectionDeferred'; day: number}
  /** A sheriff who died (or showed the idiot's card) hands on the badge (public). */
  | {type: 'BadgeBegan'; seat: Seat; at: number}
  /** The badge's pick (0 = tear), the sheriff's own until confirmed. */
  | {type: 'BadgePicked'; seat: Seat; target: number}
  /** The badge passed (`to`) or torn (0). `last`: the sheriff's turn ends with it (a duel's dead have no step). */
  | {type: 'BadgeMoved'; seat: Seat; to: number; last: boolean}
  /** The sheriff chooses where the day's speeches start. */
  | {type: 'DirectionAsked'; seat: Seat; day: number; at: number}
  | {type: 'StepBegan'; seat: Seat; lastWords: boolean; at: number}
  | {type: 'Aimed'; seat: Seat; target: Seat}
  | {type: 'Shot'; seat: Seat; target: Seat}
  | {type: 'StepPassed'; seat: Seat}
  /** `dir`: the sheriff's choice for the day's speeches (null otherwise). */
  | {
      type: 'SpeechesBegan';
      day: number;
      kind: Kind;
      order: Seat[];
      at: number;
      dir: Direction | null;
    }
  | {type: 'SpeechEnded'; seat: Seat; at: number}
  /** The speeches go on after a sheriff knight's lost duel and his badge. */
  | {type: 'SpeechesResumed'; at: number}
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
  /** A werewolf's self-destruct (public: the card is shown). */
  | {type: 'SelfDestructed'; seat: Seat; at: number}
  /** The knight's duel (public): the werewolf dies, or the knight. */
  | {type: 'Dueled'; seat: Seat; target: Seat; wolf: boolean; at: number}
  /** ⚡'s screen opened or closed: one event type for anyone, whatever their role (S6). */
  | {type: 'AbilityOpened'; seat: Seat}
  | {type: 'AbilityClosed'; seat: Seat}
  /** A seat left the table (public): still alive, until the host takes it out. */
  | {type: 'SeatLeft'; seat: Seat}
  /**
   * The host took a seat that left out of the game (Q22, public): dead, cause `left` — no step, no last words, no
   * ability, its role hidden until the end; the badge lost if it held it; whatever it was part of goes on without it.
   */
  | {type: 'SeatRemoved'; seat: Seat; at: number}
  /**
   * The owner's 矛盾 on a seat set (16, public: the board shows 🛡️ or 🔱). Only the dev tools dispatch it, so no game
   * outside dev has one; dealt with the roles when the owner set it before the start.
   */
  | {type: 'StanceSet'; seat: Seat; stance: DevStance | null}
  /** The shield alone, as 16's first build logged it (dev games only): read as a `StanceSet`, never written. */
  | {type: 'Shielded'; seat: Seat; on: boolean}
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

const seatsOf = (players: number): Seat[] => Array.from({length: players}, (_, i) => i + 1);
const isSeat = (state: WerewolfState, seat: number): boolean =>
  Number.isInteger(seat) && seat >= 1 && seat <= state.players;
const livingSeats = (state: WerewolfState): Seat[] =>
  seatsOf(state.players).filter((s) => state.alive[s - 1]);
const isLiving = (state: WerewolfState, seat: number): boolean =>
  isSeat(state, seat) && state.alive[seat - 1] === true;
/** The seats that left the table (a state saved before 2026-10-06 has none). */
const departedOf = (state: WerewolfState): Seat[] => state.departed ?? [];
/** The owner's 矛盾 (16): none in a game the dev tools didn't set one in. */
const stancesOf = (state: WerewolfState): Stance[] => state.stances ?? [];
/** Whether a seat's dev shield is on now: nobody else may pick it to take it out (16). */
const shieldedNow = (state: WerewolfState, seat: number): boolean =>
  stancesOf(state).some((s) => s.seat === seat && s.stance === 'shield');
/**
 * The seat a fake player aims at for the owner's dev spear (16): the living seat with a spear on — never the fake's own
 * (its moves stay its own) — or null.
 */
const spearFor = (state: WerewolfState, seat: Seat): Seat | null =>
  stancesOf(state).find(
    (s) => s.stance === 'spear' && s.seat !== seat && state.alive[s.seat - 1] === true,
  )?.seat ?? null;
const livingWolves = (state: WerewolfState): Seat[] =>
  livingSeats(state).filter((s) => isWolf(state.roles[s - 1]));
const fold = (state: WerewolfState, events: readonly WerewolfEvent[]): WerewolfState =>
  events.reduce(evolve, state);
const sortSeats = (seats: readonly Seat[]): Seat[] => [...seats].sort((a, b) => a - b);
const deathOf = (state: WerewolfState, seat: Seat): Death | undefined =>
  state.deaths.find((d) => d.seat === seat);
/** An exile vote or its PK — not the sheriff's. */
const isExile = (kind: Kind): boolean => kind === 'day' || kind === 'pk';
/**
 * Whom a voter may choose in the vote being held: any candidate — themselves too, unless the table forbids it (Q24) —
 * but, in an exile vote, never a seat with the owner's dev shield on (16).
 */
const choicesOf = (state: WerewolfState, vote: Vote, seat: Seat): Seat[] =>
  isExile(vote.kind)
    ? vote.candidates.filter(
        (c) => !(c === seat && state.settings.selfVote === false) && !shieldedNow(state, c),
      )
    : vote.candidates;
/** The night whose deaths wait for the sheriff election (06 §5): over, and not told yet. */
const heldDawn = (state: WerewolfState): boolean =>
  state.stage !== 'night' && state.tonight !== null;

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
    sheriff: null,
    election: null,
    electionDue: false,
    campaignBooms: 0,
    elections: [],
    badge: null,
    duels: [],
    log: [],
    armed: [],
    winner: null,
    reason: null,
  };
}

// --- the night ------------------------------------------------------------------------------------------------------

/** What a living seat does tonight, from its role (and the witch's potions) at nightfall: the registry's night task. */
function taskAtNightfall(state: WerewolfState, seat: Seat): NightTask | null {
  if (!state.alive[seat - 1]) return null;
  const role = state.roles[seat - 1];
  const power = role === undefined ? null : ROLE_DEFS[role].night;
  // The witch acts while she has a potion; after that her night is a decoy's.
  if (power !== null && (power !== 'witch' || state.antidote || state.poison)) return power;
  return state.settings.decoys ? 'decoy' : null;
}

const taskOf = (state: WerewolfState, seat: Seat): NightTask | null =>
  state.tonight?.tasks[seat - 1] ?? null;

/**
 * Whether tonight is played in two parts (Q27, the two-account live check): the house rule, with everyone tapping
 * (decoys). A deal from before the setting plays in one part, as it was played.
 */
const twoPart = (state: WerewolfState): boolean =>
  state.settings.twoPart === true && state.settings.decoys;

/** A seat's move of the night as its role makes it — its first-part pick in a two-part night — as dawn reads it. */
function rolePick(night: Night, seat: Seat): Choice {
  const first = night.first?.[seat - 1];
  return first !== null && first !== undefined ? first : (night.picks[seat - 1] ?? null);
}

/** Whether a seat's pick tonight is final: confirmed (✅), or — a wolf's — overtaken by the pack's decision. */
function pickFinal(state: WerewolfState, seat: Seat): boolean {
  const night = state.tonight;
  if (!night) return false;
  // Two parts: a wolf the pack's deadline overtook goes on to the second part; only a ✅ is final.
  if (twoPart(state)) return night.confirmed[seat - 1] === true;
  return (
    night.confirmed[seat - 1] === true || (night.tasks[seat - 1] === 'kill' && night.kill !== null)
  );
}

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
  if (twoPart(state)) {
    // Two parts (Q27): both questions, every night, whatever she holds — a 🙅 where a potion can't be used — so her
    // second part is as long as anyone's.
    if (night.confirmed[witch - 1]) return null;
    const asked = night.answered[witch - 1] ?? 0;
    return asked === 1 ? 'save' : asked === 2 ? 'poison' : null;
  }
  return canSave(state) && !night.saveDeclined ? 'save' : 'poison';
}

/** Whether the witch may save tonight's target: she has the antidote, someone was attacked, not herself unless allowed. */
function canSave(state: WerewolfState): boolean {
  const night = state.tonight;
  const witch = night ? night.tasks.indexOf('witch') + 1 : 0;
  return (
    night !== null &&
    witch > 0 &&
    state.antidote &&
    night.kill !== null &&
    night.kill > 0 &&
    (night.kill !== witch || selfSave(state))
  );
}

/**
 * Whether this seat's pick now would take its target out of the game (the owner's dev shield, 16): a wolf's pick for
 * the pack, or the witch's on the poison's question while she can poison. A decoy's suspect, the guard's, the seer's
 * and the antidote's picks harm nobody.
 */
function harmfulPick(state: WerewolfState, seat: Seat): boolean {
  const night = state.tonight;
  if (!night) return false;
  const task = night.tasks[seat - 1];
  if (twoPart(state)) {
    const asked = night.answered[seat - 1] ?? 0;
    if (task === 'kill') return asked === 0;
    return task === 'witch' && asked === 2 && !night.saving && state.poison;
  }
  if (task === 'kill') return night.kill === null;
  return task === 'witch' && night.kill !== null && witchAsks(state) === 'poison' && state.poison;
}

/**
 * The living seats the night still waits for: the wolves until they decide, then the witch; the others until they
 * have confirmed their pick.
 */
function pendingAtNight(state: WerewolfState): Seat[] {
  const night = state.tonight;
  if (!night || state.stage !== 'night') return [];
  // Two parts: everyone with a question open (a seat through the first part waits for the pack, unawaited).
  if (twoPart(state)) {
    return seatsOf(state.players).filter(
      (seat) => night.tasks[seat - 1] !== null && !night.confirmed[seat - 1],
    );
  }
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

/**
 * The pack has decided (the last wolf's ✅, a deadline, a wolf taken out): the kill is set — and in a two-part night
 * the second part opens at once for everyone through the first (Q27): the same moment for every phone, already
 * public on the board ("🐺 狼人：已經決定了").
 */
function packDecides(state: WerewolfState, kill: number, at: number): WerewolfState {
  const night: Night = {...state.tonight!, kill, killAt: at};
  return {...state, tonight: twoPart(state) ? openPartTwo(state, night) : night};
}

/** The second part's first question for every seat through the first — and for a wolf the pack's deadline overtook. */
function openPartTwo(state: WerewolfState, night: Night): Night {
  let n = night;
  for (const seat of seatsOf(state.players)) {
    const i = seat - 1;
    if (n.tasks[i] === null || n.tasks[i] === undefined) continue;
    const through = n.answered[i] === 1 && n.confirmed[i] === true;
    const overtaken = n.tasks[i] === 'kill' && (n.answered[i] ?? 0) === 0;
    if (!through && !overtaken) continue;
    n = {
      ...n,
      answered: n.answered.with(i, 1),
      first: overtaken ? n.first.with(i, n.picks[i] ?? null) : n.first,
      picks: n.picks.with(i, null),
      confirmed: n.confirmed.with(i, false),
    };
  }
  return n;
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
  if (twoPart(state)) return confirmTwoPart(state, seat, target, at);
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
  return decided ? packDecides(confirmed, wolfKill(confirmed), at) : confirmed;
}

/**
 * A ✅ in a two-part night (Q27): the first part's pick is the role's move (the seer's check, the guard's, the pack's —
 * the last wolf's decides — and the witch's suspect), kept in `first`; once the pack has decided, the second part's
 * two questions follow, the pick starting again for each: the witch's antidote, then her poison (a 🙅 where a potion
 * can't be used); a guess for anyone else, which does nothing.
 */
function confirmTwoPart(
  state: WerewolfState,
  seat: Seat,
  target: number,
  at: number,
): WerewolfState {
  const night = state.tonight!;
  const i = seat - 1;
  const task = night.tasks[i];
  const asked = night.answered[i] ?? 0;
  if (asked === 0) {
    const check = task === 'check' && target > 0 ? [{night: night.n, seer: seat, target}] : [];
    const partOne: Night = {
      ...night,
      picks: night.picks.with(i, target),
      first: night.first.with(i, target),
      confirmed: night.confirmed.with(i, true),
      answered: night.answered.with(i, 1),
    };
    const s: WerewolfState = {...state, checks: [...state.checks, ...check], tonight: partOne};
    if (partOne.kill !== null) return {...s, tonight: openPartTwo(s, partOne)};
    const decided = task === 'kill' && livingWolves(s).every((w) => partOne.confirmed[w - 1]);
    return decided ? packDecides(s, wolfKill(s), at) : s;
  }
  const last = asked >= 2;
  const next: Night = {
    ...night,
    picks: night.picks.with(i, last ? target : null),
    confirmed: night.confirmed.with(i, last),
    answered: night.answered.with(i, asked + 1),
  };
  if (task !== 'witch') return {...state, tonight: next};
  if (!last) {
    const save = canSave(state) && target > 0 && target === night.kill;
    return {...state, antidote: state.antidote && !save, tonight: {...next, saving: save}};
  }
  const poison = !night.saving && state.poison ? target : 0;
  return {
    ...state,
    poison: state.poison && poison === 0,
    tonight: {...next, witch: {save: night.saving, poison}},
  };
}

/**
 * The night's defaults (a deadline, ⏭️, seats that left), folded from `DefaultsApplied`: whoever it names keeps the
 * pick they made, confirmed, else makes none — the witch's night ends there, whichever question she was on. The
 * wolves are left to the `WolvesDecided` that follows.
 */
function nightDefaults(state: WerewolfState, seats: readonly Seat[], at: number): WerewolfState {
  let s = state;
  if (twoPart(s)) {
    // Two parts: the pick made stands for the question the seat is on, and its later questions go unanswered — the
    // witch then uses nothing more. A seat through the first part waits for the pack, like the wolves still to pick.
    for (const seat of seats) {
      for (let q = 0; q < 3; q++) {
        const night = s.tonight!;
        const i = seat - 1;
        if (night.tasks[i] === null || night.tasks[i] === undefined || night.confirmed[i]) break;
        if (night.tasks[i] === 'kill' && night.kill === null) break;
        s = confirmTwoPart(s, seat, night.picks[i] ?? 0, at);
      }
    }
    return settleNight(s, at);
  }
  for (const seat of seats) {
    const task = s.tonight!.tasks[seat - 1];
    if (task === null || task === undefined || task === 'kill') continue;
    if (task === 'witch' && witchAsks(s) === null) continue;
    s = confirmPick(s, seat, s.tonight!.picks[seat - 1] ?? 0, at, true);
  }
  return settleNight(s, at);
}

// --- dawn and the day's steps ---------------------------------------------------------------------------------------

/**
 * What a dead player may do at their step (06 §1, P5), once: shoot — the hunter after any death but the poison, the
 * wolf king only when exiled or killed by the pack — or take one player along, the white wolf king after his own
 * self-destruct.
 */
function ability(state: WerewolfState, seat: Seat): 'shoot' | 'take' | null {
  const role = state.roles[seat - 1];
  const death = deathOf(state, seat);
  if (role === undefined || !death || state.shots.some((s) => s.seat === seat)) return null;
  const def = ROLE_DEFS[role];
  if (def.shoots.includes(death.cause)) return 'shoot';
  return def.boom === 'take' && death.cause === 'boom' ? 'take' : null;
}

/** Whether a role has an ability at its death at all — the poisoned hunter has one, just not this time. */
const hasAbility = (role: RoleId | undefined): boolean =>
  role !== undefined && (ROLE_DEFS[role].shoots.length > 0 || ROLE_DEFS[role].boom === 'take');

/**
 * Whether a death comes with last words (06 §3): the night's by the house rule; an exile and a shot always; a
 * self-destruct, the white wolf king's take and a duel never (P5: the card is shown and the day moves on).
 */
function hasLastWords(state: WerewolfState, seat: Seat): boolean {
  const death = deathOf(state, seat);
  if (!death) return true;
  if (death.night === null) return death.cause === 'exile' || death.cause === 'shot';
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
 * Dawn (06 §4): the wolves' target dies unless guarded or saved — both at once (同守同救) kills by default — and the
 * poisoned dies whatever the guard did; the poison and the wolves on one seat are one death, by poison (the hunter
 * can't shoot). A win check after each death in action order: the wolves' kill first, then the poison. A seat that
 * died since the night ended (a self-destruct, the white wolf king's take, during the election) dies once.
 */
function dawn(state: WerewolfState, now: number, rng: Rng, dayOver = false): WerewolfEvent[] {
  const deaths = nightDeaths(state);
  const events: WerewolfEvent[] = [
    {type: 'DawnBroke', night: state.tonight!.n, deaths, at: now, dayOver},
  ];
  const alive = [...state.alive];
  for (const d of deaths) {
    alive[d.seat - 1] = false;
    const won = winner(state.roles, alive, state.settings.win);
    if (won) return [...events, {type: 'GameOver', ...won}];
  }
  return [...events, ...proceed(fold(state, events), now, rng)];
}

/**
 * Whether the night's deaths, told now, would decide the game — then there is no sheriff election to hold first (the
 * review before P6, F16: it was played, and the game ended at the dawn after it).
 */
function nightDecides(state: WerewolfState): boolean {
  const alive = [...state.alive];
  return nightDeaths(state).some((d) => {
    alive[d.seat - 1] = false;
    return winner(state.roles, alive, state.settings.win) !== null;
  });
}

/**
 * The night's deaths in action order — the wolves', then the poison — with their causes. A seat with the owner's dev
 * shield on at dawn (16) dies of neither: a kill or a poison decided on it before the shield came on does nothing.
 */
function nightDeaths(state: WerewolfState): Array<{seat: Seat; cause: 'wolves' | 'poison'}> {
  const night = state.tonight!;
  const guard = seatsWith(state.roles, 'guard').find((s) => night.tasks[s - 1] === 'guard');
  const guarded = guard === undefined ? null : rolePick(night, guard);
  const kill = night.kill ?? 0;
  const save = night.witch?.save ?? false;
  const poison = night.witch?.poison ?? 0;
  // Who the night can still kill: the living, but not a seat the dev shield covers now.
  const mortal = (seat: Seat) => state.alive[seat - 1] === true && !shieldedNow(state, seat);
  const deaths: Array<{seat: Seat; cause: 'wolves' | 'poison'}> = [];
  if (kill > 0 && mortal(kill)) {
    const protectedBy = guarded === kill;
    const dies =
      protectedBy && save ? state.settings.guardSaveClash === 'dies' : !protectedBy && !save;
    if (poison === kill) deaths.push({seat: kill, cause: 'poison'});
    else if (dies) deaths.push({seat: kill, cause: 'wolves'});
  }
  if (poison > 0 && poison !== kill && mortal(poison)) deaths.push({seat: poison, cause: 'poison'});
  return deaths;
}

/**
 * What comes next once a death is dealt with: the next dead player — a sheriff hands on the badge first (06 §5), then
 * the step — else the day's speeches (after a dawn: the sheriff's choice of where they start), the night (after an
 * exile, a self-destruct, a duel won), the held dawn (a self-destruct in the election), or the speeches again (a lost
 * duel).
 */
function proceed(state: WerewolfState, now: number, rng: Rng): WerewolfEvent[] {
  const next = state.queue[0];
  if (next !== undefined) {
    if (state.sheriff === next) return [{type: 'BadgeBegan', seat: next, at: now}];
    return [{type: 'StepBegan', seat: next, lastWords: hasLastWords(state, next), at: now}];
  }
  switch (state.afterQueue) {
    case 'speeches':
      return beginDay(state, now, rng);
    case 'night':
      return [nightFalls(state, now, rng)];
    case 'dawn':
      return dawn(state, now, rng, true);
    case 'resume': {
      const events: WerewolfEvent[] = [{type: 'SpeechesResumed', at: now}];
      const after = fold(state, events);
      return turnsDone(after.speeches!) ? [...events, ...beginVote(after, now, rng)] : events;
    }
  }
}

/** The day's speeches begin — where the sheriff chooses (P5), or after the lowest-numbered dawn death. */
function beginDay(state: WerewolfState, now: number, rng: Rng): WerewolfEvent[] {
  const sheriff = state.sheriff;
  if (sheriff !== null && state.alive[sheriff - 1]) {
    return [{type: 'DirectionAsked', seat: sheriff, day: state.day, at: now}];
  }
  return [beginSpeeches(state, now, rng)];
}

/**
 * The day's speeches without a sheriff (06 §5): round the table clockwise, starting after the lowest-numbered seat that
 * died in the night — on a 平安夜, from a living seat at random.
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
    dir: null,
  };
}

/**
 * The day's speaking order the sheriff chooses (06 §5, P5): from beside the lowest-numbered seat that died in the
 * night (死左 / 死右) — on a 平安夜 from beside the sheriff (警左 / 警右) — one way round the table, the sheriff last
 * (歸票).
 */
function dayOrder(state: WerewolfState, dir: Direction): Seat[] {
  const sheriff = state.sheriff!;
  const living = (s: Seat) => state.alive[s - 1] === true;
  const way = dir === 'cw' ? 'clockwise' : 'counterclockwise';
  const anchor = state.dawnDeaths.length > 0 ? Math.min(...state.dawnDeaths) : sheriff;
  const start =
    aroundTable(state.players, anchor, living, way).find((s) => s !== anchor) ?? sheriff;
  const order = aroundTable(state.players, start, living, way);
  return [...order.filter((s) => s !== sheriff), sheriff];
}

/**
 * The vote after a round of speeches (06 §5): every living player but a revealed idiot votes, for any living player
 * but a revealed idiot the table protects; in a PK only the tied are candidates, and they don't vote. The sheriff's
 * (P5): the candidates still running, and only those who never ran vote (警下) — a PK's voters the same.
 */
function beginVote(state: WerewolfState, now: number, rng: Rng): WerewolfEvent[] {
  const round = state.speeches!;
  const living = livingSeats(state);
  let candidates: Seat[];
  let voters: Seat[];
  switch (round.kind) {
    case 'day':
      candidates = living.filter((s) => !(s === state.idiot && state.settings.idiotImmune));
      voters = living.filter((s) => s !== state.idiot);
      break;
    case 'pk':
      candidates = sortSeats(round.order).filter((s) => state.alive[s - 1]);
      voters = living.filter((s) => s !== state.idiot && !candidates.includes(s));
      break;
    case 'sheriff':
      candidates = candidatesOf(state);
      voters = electorsOf(state);
      break;
    case 'sheriffPk':
      candidates = sortSeats(round.order).filter((s) => state.alive[s - 1]);
      voters = electorsOf(state);
      break;
  }
  const began: WerewolfEvent = {
    type: 'VoteBegan',
    day: state.day,
    kind: round.kind,
    candidates,
    voters,
    at: now,
  };
  const after = fold(state, [began]);
  // A PK with nobody left to vote: nobody is exiled (or elected).
  return voters.length === 0 ? [began, ...reveal(after, now, rng)] : [began];
}

/**
 * The reveal (06 §5). An exile vote: the candidate with the most votes is exiled — the sheriff's ballot counts 1.5
 * (P5) — a tie goes to one PK (the house rule), and a tie there, or nobody voted for, exiles nobody; an idiot exiled
 * shows the card and survives (a sheriff idiot hands on the badge: he votes no more); anyone else dies — a win check —
 * and gets their last words. A sheriff vote: the most voted is sheriff, a tie goes to one PK, and a tie there, or
 * nobody voted for, loses the badge (警徽流失).
 */
function reveal(state: WerewolfState, now: number, rng: Rng): WerewolfEvent[] {
  const vote = state.vote!;
  const exile = isExile(vote.kind);
  // In half votes, so the sheriff's 1.5 stays whole.
  const weight = (seat: Seat) => (exile && seat === state.sheriff ? 3 : 2);
  const counts = vote.candidates.map((c) =>
    vote.ballots.reduce<number>((n, b, i) => (b === c ? n + weight(i + 1) : n), 0),
  );
  const best = Math.max(0, ...counts);
  const top = best > 0 ? vote.candidates.filter((_, i) => counts[i] === best) : [];
  const exiled = exile && top.length === 1 ? top[0]! : null;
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
  if (!exile) {
    const after = fold(state, events);
    if (top.length === 1) return [...events, ...endElection(after, top[0]!, 'vote', now, rng)];
    if (top.length > 1 && vote.kind === 'sheriff') {
      return [
        ...events,
        {
          type: 'SpeechesBegan',
          day: vote.day,
          kind: 'sheriffPk',
          order: sortSeats(top),
          at: now,
          dir: null,
        },
      ];
    }
    return [...events, ...endElection(after, null, top.length > 1 ? 'tie' : 'no_votes', now, rng)];
  }
  if (exiled !== null) {
    if (state.roles[exiled - 1] === 'idiot' && state.idiot !== exiled) {
      const shown: WerewolfEvent[] = [...events, {type: 'IdiotRevealed', seat: exiled}];
      // A revealed idiot keeps no badge (P5): he hands it on, then the night falls.
      return state.sheriff === exiled
        ? [...shown, {type: 'BadgeBegan', seat: exiled, at: now}]
        : [...shown, nightFalls(state, now, rng)];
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
      {
        type: 'SpeechesBegan',
        day: vote.day,
        kind: 'pk',
        order: sortSeats(top),
        at: now,
        dir: null,
      },
    ];
  }
  return [...events, nightFalls(state, now, rng)];
}

/** A shot at a death step: the target dies — a win check — then their own step, if any. */
function shoot(
  state: WerewolfState,
  seat: Seat,
  target: Seat,
  now: number,
  rng: Rng,
): WerewolfEvent[] {
  const events: WerewolfEvent[] = [{type: 'Shot', seat, target}];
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

// --- the sheriff (P5) -----------------------------------------------------------------------------------------------

/** The election's candidates now: who ran and hasn't withdrawn — alive (a self-destruct may have taken one). */
function candidatesOf(state: WerewolfState): Seat[] {
  const e = state.election;
  if (!e) return [];
  return e.ran.filter((s) => !e.withdrawn.includes(s) && state.alive[s - 1]);
}

/** Who elects the sheriff: the living who never ran (警下) — a candidate who withdrew has no vote. */
function electorsOf(state: WerewolfState): Seat[] {
  const e = state.election;
  return e ? livingSeats(state).filter((s) => !e.ran.includes(s)) : [];
}

/**
 * The sheriff election begins at the end of the first night, before its deaths are told (06 §5) — everyone the night
 * killed still takes part, as at a real table, where nobody knows yet. The one a self-destruct put off resumes with
 * its candidates (the `next_day` rule) — unless it was put off before anyone had said whether they run.
 */
function beginElection(state: WerewolfState, now: number, rng: Rng): WerewolfEvent[] {
  const last = state.elections.at(-1);
  const resume = last?.why === 'deferred' && last.ran.length > 0;
  const events: WerewolfEvent[] = [{type: 'ElectionBegan', day: state.tonight!.n, at: now, resume}];
  return resume ? [...events, ...campaign(fold(state, events), now, rng)] : events;
}

/**
 * Who runs is told: the campaign — the candidates' speeches, from one of them at random, one way round at random
 * (the narrator's 單順雙逆) — or the result at once: nobody ran or everyone withdrew (警徽流失), one candidate (elected),
 * nobody left to vote (警徽流失).
 */
function campaign(state: WerewolfState, now: number, rng: Rng): WerewolfEvent[] {
  const e = state.election!;
  const candidates = candidatesOf(state);
  if (e.ran.length === 0) return endElection(state, null, 'nobody', now, rng);
  if (candidates.length === 0) return endElection(state, null, 'withdrawn', now, rng);
  if (candidates.length === 1) return endElection(state, candidates[0]!, 'alone', now, rng);
  if (electorsOf(state).length === 0) return endElection(state, null, 'everyone', now, rng);
  const way = rng.int(2) === 0 ? 'clockwise' : 'counterclockwise';
  const order = aroundTable(
    state.players,
    rng.pick(candidates),
    (s) => candidates.includes(s),
    way,
  );
  return [{type: 'SpeechesBegan', day: state.day, kind: 'sheriff', order, at: now, dir: null}];
}

/** Everyone has decided whether to run: who runs is told, and the campaign begins. */
function revealRuns(state: WerewolfState, now: number, rng: Rng): WerewolfEvent[] {
  const e = state.election!;
  const ran = livingSeats(state).filter((s) => e.runs[s - 1] === true);
  const events: WerewolfEvent[] = [{type: 'RunsRevealed', day: state.day, ran}];
  return [...events, ...campaign(fold(state, events), now, rng)];
}

/**
 * The election ends — a sheriff, or the badge lost — and the night's deaths are told (06 §5): the dead sheriff of a
 * first night hands the badge on at their step.
 */
function endElection(
  state: WerewolfState,
  sheriff: Seat | null,
  why: Exclude<ElectionEnd, 'deferred'>,
  now: number,
  rng: Rng,
): WerewolfEvent[] {
  const events: WerewolfEvent[] = [{type: 'ElectionEnded', day: state.day, sheriff, why}];
  return [...events, ...dawn(fold(state, events), now, rng)];
}

/** After a candidate's 退水: one left is elected, none loses the badge; else the speeches go on, or the vote. */
function afterWithdraw(state: WerewolfState, now: number, rng: Rng): WerewolfEvent[] {
  const candidates = candidatesOf(state);
  if (candidates.length === 0) return endElection(state, null, 'withdrawn', now, rng);
  if (candidates.length === 1) return endElection(state, candidates[0]!, 'alone', now, rng);
  return turnsDone(state.speeches!) ? beginVote(state, now, rng) : [];
}

/** Who may get the badge: the living, but not the one handing it on, nor a revealed idiot (he votes no more). */
function badgeTargets(state: WerewolfState): Seat[] {
  return livingSeats(state).filter((s) => s !== state.badge?.seat && s !== state.idiot);
}

/** The badge passed or torn (0); a duel's dead have no step to follow (`last`). */
function badgeMoved(state: WerewolfState, seat: Seat, to: number): WerewolfEvent {
  return {type: 'BadgeMoved', seat, to, last: deathOf(state, seat)?.cause === 'duel'};
}

/** The day's speeches in the order the sheriff chose. */
function speechesFrom(state: WerewolfState, dir: Direction, now: number): WerewolfEvent {
  return {
    type: 'SpeechesBegan',
    day: state.day,
    kind: 'day',
    order: dayOrder(state, dir),
    at: now,
    dir,
  };
}

// --- self-destruct and the duel (P5) --------------------------------------------------------------------------------

/**
 * When a werewolf may self-destruct (06 §5): by day while people talk — the sheriff election (deciding, the
 * campaign, its votes) and the day's speeches with their PK; not at night, nor at a dead player's step, nor in the
 * exile vote.
 */
function boomWindow(state: WerewolfState): boolean {
  if (state.stage === 'enlist' || state.stage === 'speech') return true;
  return state.stage === 'vote' && state.vote !== null && !isExile(state.vote.kind);
}

/**
 * `/boom` (06 §5, P5): the werewolf dies at once, without last words, and the day ends — the night falls after the
 * dead's steps (theirs is the white wolf king's moment to take someone along). In the sheriff election the badge is
 * lost — or, under the `next_day` house rule, the election waits for the next day (a second self-destruct loses it) —
 * and the night's deaths are still told first. Every refusal but the table's rule is secret: it would say who is a
 * werewolf.
 */
function boom(state: WerewolfState, me: Seat, now: number, rng: Rng): WerewolfEvent[] | Rejection {
  if (!state.settings.boom) return reject('boom_off');
  const role = state.roles[me - 1];
  if (role === undefined || ROLE_DEFS[role].boom === null || !state.alive[me - 1]) {
    return reject('boom_refused', undefined, true);
  }
  if (!boomWindow(state)) return reject('boom_refused', undefined, true);
  const events: WerewolfEvent[] = [{type: 'SelfDestructed', seat: me, at: now}];
  const after = fold(state, events);
  const won = winner(after.roles, after.alive, after.settings.win);
  if (won) return [...events, {type: 'GameOver', ...won}];
  if (state.election) {
    const putOff = state.settings.campaignBoom === 'next_day' && state.campaignBooms === 0;
    events.push(
      putOff
        ? {type: 'ElectionDeferred', day: state.day}
        : {type: 'ElectionEnded', day: state.day, sheriff: null, why: 'boom'},
    );
  }
  return [...events, ...proceed(fold(state, events), now, rng)];
}

/** Whether the knight may duel now: by day, during the speeches (and a PK's) — never in the sheriff election. */
const duelWindow = (state: WerewolfState): boolean =>
  state.stage === 'speech' && state.speeches !== null && isExile(state.speeches.kind);

/**
 * `/duel <seat>` (P5): the knight, once a game, during the day's speeches. A werewolf dueled dies — no last words,
 * no ability — and night falls; anyone else, and the knight dies (以死謝罪) and the speeches go on. A sheriff who dies
 * hands the badge on first. Every refusal is secret: it would say who the knight is.
 */
function duel(
  state: WerewolfState,
  me: Seat,
  target: number,
  now: number,
  rng: Rng,
): WerewolfEvent[] | Rejection {
  const role = state.roles[me - 1];
  const used = state.duels.some((d) => d.seat === me);
  if (role === undefined || !ROLE_DEFS[role].duel || !state.alive[me - 1] || used) {
    return reject('duel_refused', undefined, true);
  }
  if (!duelWindow(state)) return reject('duel_refused', undefined, true);
  if (target === me || !isLiving(state, target)) {
    return reject('duel_target', {seat: target}, true);
  }
  // The dev shield (16): whatever the target is — a refusal only for a werewolf would say what it is.
  if (shieldedNow(state, target)) return reject('shielded', {seat: target}, true);
  const wolf = isWolf(state.roles[target - 1]);
  const events: WerewolfEvent[] = [{type: 'Dueled', seat: me, target, wolf, at: now}];
  const after = fold(state, events);
  const won = winner(after.roles, after.alive, after.settings.win);
  if (won) return [...events, {type: 'GameOver', ...won}];
  const dead = wolf ? target : me;
  if (state.sheriff === dead) return [...events, ...proceed(after, now, rng)];
  if (wolf) return [...events, nightFalls(after, now, rng)];
  return turnsDone(after.speeches!) ? [...events, ...beginVote(after, now, rng)] : events;
}

/** A round of speeches without one seat (a knight who lost his duel): the turn passes if it was theirs. */
function withoutSpeaker(turns: Speeches, seat: Seat, now: number): Speeches {
  const i = turns.order.indexOf(seat);
  if (i < 0) return turns;
  const order = turns.order.filter((s) => s !== seat);
  if (i < turns.at) return {...turns, order, at: turns.at - 1};
  if (i === turns.at) return {...turns, order, since: now};
  return {...turns, order};
}

// --- ⚡ 發動技能 (P5's live check) ------------------------------------------------------------------------------------

/** The day abilities a button may offer now, from public facts only: the table's rules, the moment, a duel used. */
export interface DayAbilities {
  boom: boolean;
  duel: boolean;
}

/**
 * What ⚡ may offer now: the self-destruct while the day talks (with the house rule on), the duel during the day's
 * speeches while the table has a knight who hasn't duelled (a duel is public). Who may use them is never asked.
 */
export function dayAbilities(state: WerewolfState): DayAbilities {
  return {
    boom: state.settings.boom && boomWindow(state),
    duel:
      duelWindow(state) && state.roles.some((r) => ROLE_DEFS[r].duel) && state.duels.length === 0,
  };
}

/** Who has ⚡'s screen open (a state saved before it has none). */
const armedOf = (state: WerewolfState): Seat[] => state.armed ?? [];

/**
 * ⚡ 發動技能 opens the screen with the self-destruct's and the duel's buttons, ↩️ closes it — for any living player
 * while a day ability could be used, so neither says anything (S4, S6): the role is asked only when 💥 or ⚔️ is
 * pressed, as for `/boom` and `/duel`.
 */
function abilityScreen(state: WerewolfState, me: Seat, open: boolean): WerewolfEvent[] | Rejection {
  if (!state.alive[me - 1]) return reject('not_alive', {seat: me});
  const now = dayAbilities(state);
  if (!now.boom && !now.duel) return reject('stale');
  const armed = armedOf(state).includes(me);
  if (open === armed) return [];
  return [open ? {type: 'AbilityOpened', seat: me} : {type: 'AbilityClosed', seat: me}];
}

/**
 * What ⚡'s screen says to this seat once opened (the owner's live check, 2026-10-06: the knight saw only 💥 in the
 * election): its own role's day abilities — `boom` (`take` for the white wolf king) or `duel` when usable now, else why
 * not (`boom_off`, `duel_later` in the election, `duel_used`) — or `none`. The ⚡ button and the event that opens the
 * screen are the same for everyone; only what the opener reads differs, on their own phone, after their own tap.
 */
function ownAbilities(state: WerewolfState, seat: Seat): string[] {
  const role = state.roles[seat - 1];
  if (role === undefined) return ['none'];
  const def = ROLE_DEFS[role];
  const now = dayAbilities(state);
  const notes: string[] = [];
  if (def.boom !== null) {
    notes.push(
      !state.settings.boom
        ? 'boom_off'
        : !now.boom
          ? 'boom_later'
          : def.boom === 'take'
            ? 'take'
            : 'boom',
    );
  }
  if (def.duel) {
    notes.push(
      state.duels.some((d) => d.seat === seat)
        ? 'duel_used'
        : duelWindow(state)
          ? 'duel'
          : 'duel_later',
    );
  }
  return notes.length > 0 ? notes : ['none'];
}

/** ⚡ on a prompt: an option nobody waits for. */
const ARM: PromptOption<WerewolfAction> = {
  arg: 'ab',
  action: {type: 'ability', open: true},
  aside: true,
};

/**
 * ⚡ on every living player's latest message while a day ability could be used (the owner's live check: typing
 * `/boom` or `/duel 5` in time was awkward): on the prompt the seat has (上警, a speech, the campaign's 退水, a sheriff
 * vote), else on a prompt of its own that says who speaks. Once opened, the screen — 💥, a ⚔️ per other living
 * player, ↩️ — is that prompt of its own. Every option is aside: nobody waits for it.
 */
function withAbility(
  state: WerewolfState,
  seat: Seat,
  base: Prompt<WerewolfAction>[],
): Prompt<WerewolfAction>[] {
  const now = dayAbilities(state);
  if ((!now.boom && !now.duel) || !state.alive[seat - 1]) return base;
  // What the moment allows (public), for the prompt's words: `boom`, `duel` or both.
  const context = {
    day: state.day,
    abilities: [now.boom ? 'boom' : '', now.duel ? 'duel' : ''].filter(Boolean).join(','),
  };
  if (armedOf(state).includes(seat)) {
    const mine = ownAbilities(state, seat);
    const options: Array<PromptOption<WerewolfAction>> = [
      ...(mine.includes('duel')
        ? livingSeats(state)
            .filter((s) => s !== seat && !shieldedNow(state, s))
            .map((s) => ({arg: `d${s}`, action: {type: 'duel', target: s} as const, aside: true}))
        : []),
      ...(mine.includes('boom') || mine.includes('take')
        ? [{arg: 'b', action: {type: 'boom'} as const, aside: true}]
        : []),
      {arg: 'c', action: {type: 'ability', open: false}, aside: true},
    ];
    return [
      ...base,
      {key: 'ability', ns: 'ab', options, context: {...context, mine: mine.join(',')}},
    ];
  }
  const last = base[base.length - 1];
  if (last) return [...base.slice(0, -1), {...last, options: [...last.options, ARM]}];
  return [{key: 'ability', ns: 'ab', options: [ARM], context}];
}

// --- a seat that left (Q22) -----------------------------------------------------------------------------------------

/**
 * The host takes a seat that left the table out of the game (Q22, decided 2026-10-06; 14 F9: a departed seat stayed a
 * living "ghost" — it counted for 屠邊, could be voted for, and kept a sheriff's badge). It dies at once, cause `left`:
 * no step, no last words, no ability, its role hidden until the end, the badge lost if it held it; a win check
 * follows. Whatever the seat was part of goes on without it: its night move, its speech, its ballot, a candidacy.
 */
function removeSeat(
  state: WerewolfState,
  seat: number,
  now: number,
  rng: Rng,
): WerewolfEvent[] | Rejection {
  if (!departedOf(state).includes(seat)) return reject('not_departed', {seat});
  if (!isLiving(state, seat)) return reject('not_alive', {seat});
  const events: WerewolfEvent[] = [{type: 'SeatRemoved', seat, at: now}];
  const after = fold(state, events);
  const won = winner(after.roles, after.alive, after.settings.win);
  if (won) return [...events, {type: 'GameOver', ...won}];
  return [...events, ...withoutSeat(state, after, seat, now, rng)];
}

/**
 * What a stage does once a seat is gone from it (the fold already took it out of the night, the speeches, the vote,
 * the badge's pick): the last 上警 choice tells who runs, the last speech opens the vote, the last ballot reveals it,
 * one candidate left is elected; a sheriff gone at their choice of the day's order starts the speeches without them;
 * an idiot sheriff gone at his badge step loses the badge, and the night falls.
 */
function withoutSeat(
  before: WerewolfState,
  after: WerewolfState,
  seat: Seat,
  now: number,
  rng: Rng,
): WerewolfEvent[] {
  switch (before.stage) {
    case 'enlist':
      return livingSeats(after).every((s) => after.election!.decided[s - 1])
        ? revealRuns(after, now, rng)
        : [];
    case 'speech': {
      if (before.speeches?.kind === 'sheriff') {
        return candidatesOf(before).includes(seat) ? afterWithdraw(after, now, rng) : [];
      }
      return after.speeches && turnsDone(after.speeches) ? beginVote(after, now, rng) : [];
    }
    case 'vote': {
      const vote = after.vote!;
      return vote.voters.every((s) => vote.confirmed[s - 1]) ? reveal(after, now, rng) : [];
    }
    case 'badge':
      return before.badge?.seat === seat ? proceed(after, now, rng) : [];
    case 'direction':
      return before.sheriff === seat ? [beginSpeeches(after, now, rng)] : [];
    default:
      return [];
  }
}

/** A seat taken out (`SeatRemoved`), folded: dead, and out of whatever is being played. */
function seatRemoved(state: WerewolfState, seat: Seat, at: number): WerewolfState {
  const day = state.stage === 'night' ? state.night : state.day;
  const badge = state.sheriff === seat;
  let next: WerewolfState = {
    ...state,
    alive: state.alive.with(seat - 1, false),
    deaths: [...state.deaths, {seat, cause: 'left', night: null, day}],
    log: [...state.log, {type: 'left', day, seat, badge}],
    sheriff: badge ? null : state.sheriff,
    armed: armedOf(state).filter((s) => s !== seat),
  };
  // The night: no move from it any more; when the wolves were waiting only for it, the pack decides now.
  const night = next.stage === 'night' ? next.tonight : null;
  if (night) {
    const tonight: Night = {...night, tasks: night.tasks.with(seat - 1, null)};
    next = {...next, tonight};
    const wolves = livingWolves(next);
    if (
      tonight.kill === null &&
      wolves.length > 0 &&
      wolves.every((w) => tonight.confirmed[w - 1])
    ) {
      next = packDecides(next, wolfKill(next), at);
    }
    next = settleNight(next, at);
  }
  // The speeches go on without it (its turn, if it was, passes).
  if (next.speeches) {
    const speaking = speakerOf(next.speeches) === seat;
    next = {
      ...next,
      speeches: withoutSpeaker(next.speeches, seat, at),
      since: speaking ? at : next.since,
    };
  }
  // A vote: no longer a voter nor a candidate; a ballot for it is to be cast again.
  if (next.vote) {
    const v = next.vote;
    const void_ = (i: number) => i === seat - 1 || v.ballots[i] === seat;
    next = {
      ...next,
      vote: {
        ...v,
        voters: v.voters.filter((s) => s !== seat),
        candidates: v.candidates.filter((s) => s !== seat),
        ballots: v.ballots.map((b, i) => (void_(i) ? null : b)),
        confirmed: v.confirmed.map((c, i) => (void_(i) ? false : c)),
      },
    };
  }
  // The badge: an idiot sheriff who left at his badge step loses it; a pick of the seat is undone.
  if (next.badge?.seat === seat) next = {...next, badge: null, stage: 'day'};
  else if (next.badge?.pick === seat) next = {...next, badge: {...next.badge, pick: null}};
  // A dying player's aim at it is undone.
  if (next.step?.aim === seat) next = {...next, step: {...next.step, aim: null}};
  return next;
}

// --- the owner's 矛盾 (16) -----------------------------------------------------------------------------------------

/** The 矛盾 on a seat set (`StanceSet`), folded: a shield coming on takes the seat out of what aims at it. */
function stanceSet(state: WerewolfState, seat: Seat, stance: DevStance | null): WerewolfState {
  const was = stancesOf(state).find((s) => s.seat === seat)?.stance ?? null;
  const stances = [...stancesOf(state).filter((s) => s.seat !== seat), {seat, stance}].sort(
    (a, b) => a.seat - b.seat,
  );
  return stance === 'shield' && was !== 'shield'
    ? shieldOn({...state, stances}, seat)
    : {...state, stances};
}

/**
 * Turning the dev shield on takes the seat out of whatever already aims at it, the way a seat taken out leaves a vote
 * (`seatRemoved`): a wolf's pick — confirmed too, while the pack hasn't decided, or the last wolf could be left with a
 * tie only the shielded seat could break — and the witch's poison not yet confirmed are to be made again, an exile
 * ballot for it is to be cast again, a dying player's aim at it is undone. A kill or a poison already decided on it
 * does nothing at dawn (`nightDeaths`). The seat's own picks stay its own.
 */
function shieldOn(state: WerewolfState, seat: Seat): WerewolfState {
  let next = state;
  const night = state.stage === 'night' ? state.tonight : null;
  if (night) {
    let n = night;
    for (const s of seatsOf(state.players)) {
      const i = s - 1;
      if (s === seat) continue;
      if (n.tasks[i] === 'kill' && n.kill === null) {
        if (twoPart(state) && n.answered[i] === 1) {
          // Through the first part, waiting for the pack: back to it.
          if (n.first[i] === seat) {
            n = {
              ...n,
              first: n.first.with(i, null),
              picks: n.picks.with(i, null),
              confirmed: n.confirmed.with(i, false),
              answered: n.answered.with(i, 0),
            };
          }
        } else if (n.picks[i] === seat) {
          n = {...n, picks: n.picks.with(i, null), confirmed: n.confirmed.with(i, false)};
        }
      } else if (
        n.tasks[i] === 'witch' &&
        !n.confirmed[i] &&
        n.picks[i] === seat &&
        harmfulPick({...state, tonight: n}, s)
      ) {
        n = {...n, picks: n.picks.with(i, null)};
      }
    }
    next = {...next, tonight: n};
  }
  const v = next.vote;
  if (v && isExile(v.kind)) {
    const void_ = (i: number) => v.ballots[i] === seat;
    next = {
      ...next,
      vote: {
        ...v,
        ballots: v.ballots.map((b, i) => (void_(i) ? null : b)),
        confirmed: v.confirmed.map((c, i) => (void_(i) ? false : c)),
      },
    };
  }
  if (next.step?.aim === seat) next = {...next, step: {...next.step, aim: null}};
  return next;
}

// --- who is awaited, the defaults, the phase ------------------------------------------------------------------------

/** Who the game is waiting for now (06 §12). At night it is never shown: it would say who has a role. */
function awaited(state: WerewolfState): Seat[] {
  switch (state.stage) {
    case 'night':
      return pendingAtNight(state);
    case 'enlist':
      return state.election
        ? livingSeats(state).filter((s) => !state.election!.decided[s - 1])
        : [];
    case 'death':
      return state.step ? [state.step.seat] : [];
    case 'badge':
      return state.badge ? [state.badge.seat] : [];
    case 'direction':
      return state.sheriff !== null ? [state.sheriff] : [];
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
 * unused unless the hunter had aimed (the aim stands, like Avalon's Assassin's pick). P5: not deciding is not running,
 * the badge goes where the sheriff picked or is torn, and the day's speeches go clockwise.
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
    case 'enlist': {
      const events = [lapse('enlist')];
      return [...events, ...revealRuns(fold(state, events), now, rng)];
    }
    case 'death': {
      const step = state.step!;
      const after = fold(state, [lapse('death')]);
      return [
        lapse('death'),
        ...(step.aim !== null && ability(state, step.seat) !== null
          ? shoot(after, step.seat, step.aim, now, rng)
          : pass(after, step.seat, now, rng)),
      ];
    }
    case 'badge': {
      const badge = state.badge!;
      const events = [lapse('badge'), badgeMoved(state, badge.seat, badge.pick ?? 0)];
      return [...events, ...proceed(fold(state, events), now, rng)];
    }
    case 'direction':
      return [lapse('direction'), speechesFrom(state, 'cw', now)];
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

/**
 * The phase (the step moves when it changes): the night; the election's deciding; each dead player's step and a
 * sheriff's badge; the sheriff's choice of the day's order; each speech; each vote.
 */
function phaseOf(state: WerewolfState): string {
  switch (state.stage) {
    case 'night':
      return `night:${state.night}`;
    case 'enlist':
      return `enlist:${state.day}`;
    case 'death':
      return `death:${state.step?.seat ?? 0}`;
    case 'badge':
      return `badge:${state.badge?.seat ?? 0}`;
    case 'direction':
      return `direction:${state.day}`;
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

// --- the moves ------------------------------------------------------------------------------------------------------

/** A seat's ✅ tonight: its pick made final — `save` when it is the witch's yes to the antidote. */
function confirmMove(state: WerewolfState, seat: Seat, now: number): WerewolfEvent {
  const night = state.tonight!;
  const target = night.picks[seat - 1] ?? 0;
  const save =
    night.tasks[seat - 1] === 'witch' &&
    witchAsks(state) === 'save' &&
    canSave(state) &&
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
  // The same refusal for every role: everyone confirms (in person, every prompt keeps its buttons all night) — and a
  // wolf whose pack a deadline decided reads as confirmed, like its prompt says.
  if (pickFinal(state, me)) return reject('confirmed');
  if (target !== 0 && !isLiving(state, target)) return reject('not_alive', {seat: target});
  // The owner's dev shield (16): a pick that would take the shielded seat out — the pack's, the poison's — is refused,
  // secretly (only a wolf or the witch gets it). A seat's pick of itself stays the rules' business.
  if (target !== me && shieldedNow(state, target) && harmfulPick(state, me)) {
    return reject('shielded', {seat: target}, true);
  }
  const move: WerewolfEvent[] = [
    {type: 'NightMove', seat: me, target, confirm: false, save: false, at: now},
  ];
  const same = night.picks[me - 1] === target;
  if (twoPart(state) && (night.answered[me - 1] ?? 0) > 0) {
    // The second part (Q27): the witch's antidote, then her poison; anyone else's pick is a guess that does nothing.
    // A step whose potion she can't use tonight is a guess for her too (Q33: in person a witch tapped seats there for
    // a minute and a half, each a silent refusal) — the confirmation uses no potion it can't. Her refusals are
    // secret, like every one that would say a role.
    if (task !== 'witch' || target === 0) return same ? [] : move;
    if (night.answered[me - 1] === 1) {
      if (!canSave(state)) return same ? [] : move;
      if (target !== night.kill) return reject('witch_save_only', {seat: night.kill ?? 0}, true);
      return same ? [] : move;
    }
    if (night.saving || !state.poison) return same ? [] : move;
    if (target === me) return reject('witch_poison_self', undefined, true);
    return same ? [] : move;
  }
  switch (task) {
    case 'kill':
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
      // Two parts: her first pick is a suspect, like a villager's — nobody waits with nothing to do.
      if (twoPart(state)) return same ? [] : move;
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
  // ✅ is on every open night prompt (Q20: no grey button), so its refusals read the same for every role: confirmed
  // already (a wolf whose pack has decided too), or nothing picked yet (the witch before the wolves, too).
  if (pickFinal(state, me)) return reject('confirmed');
  const mine = night.picks[me - 1] ?? null;
  if (mine === null) return reject('no_pick');
  // A pick made before the dev shield came on (16) isn't confirmed onto the shielded seat: pick again.
  if (mine > 0 && mine !== me && shieldedNow(state, mine) && harmfulPick(state, me)) {
    return reject('shielded', {seat: mine}, true);
  }
  if (task === 'kill' && !(twoPart(state) && (night.answered[me - 1] ?? 0) > 0)) {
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

/** Why a seat may not vote in the vote being held: a revealed idiot, a candidate, the dead. */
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

/** 上警 or not (P5): changeable until ✅, like a ballot. */
function runPick(state: WerewolfState, me: Seat, run: boolean): WerewolfEvent[] | Rejection {
  const e = state.election;
  if (state.stage !== 'enlist' || !e) return reject('wrong_stage');
  if (!state.alive[me - 1]) return reject('dead');
  if (e.decided[me - 1]) return reject('run_confirmed');
  return e.runs[me - 1] === run ? [] : [{type: 'RunPicked', seat: me, run}];
}

/** ✅ on the 上警 choice: final; the last one tells who runs. */
function runConfirm(
  state: WerewolfState,
  me: Seat,
  now: number,
  rng: Rng,
): WerewolfEvent[] | Rejection {
  const e = state.election;
  if (state.stage !== 'enlist' || !e) return reject('wrong_stage');
  if (!state.alive[me - 1]) return reject('dead');
  if (e.decided[me - 1]) return reject('run_confirmed');
  if (e.runs[me - 1] === null) return reject('no_pick');
  const events: WerewolfEvent[] = [{type: 'RunConfirmed', seat: me}];
  const after = fold(state, events);
  const all = livingSeats(after).every((s) => after.election!.decided[s - 1]);
  return all ? [...events, ...revealRuns(after, now, rng)] : events;
}

/** A candidate's 退水 (P5), during the campaign's speeches: picked, or taken back; then ✅. */
function leave(state: WerewolfState, me: Seat): WerewolfEvent[] | Rejection {
  const e = state.election;
  if (state.stage !== 'speech' || state.speeches?.kind !== 'sheriff' || !e) {
    return reject('wrong_stage');
  }
  if (!candidatesOf(state).includes(me)) return reject('not_candidate');
  return [{type: 'WithdrawPicked', seat: me, on: !e.leaving[me - 1]}];
}

/** ✅ on a 退水: out of the race (and without a vote); one candidate left is elected, none loses the badge. */
function withdrawConfirm(
  state: WerewolfState,
  me: Seat,
  now: number,
  rng: Rng,
): WerewolfEvent[] | Rejection {
  const e = state.election;
  if (state.speeches?.kind !== 'sheriff' || !e) return reject('wrong_stage');
  if (!candidatesOf(state).includes(me)) return reject('not_candidate');
  if (!e.leaving[me - 1]) return reject('no_pick');
  const events: WerewolfEvent[] = [{type: 'Withdrew', seat: me, at: now}];
  return [...events, ...afterWithdraw(fold(state, events), now, rng)];
}

/** The badge's pick (P5): a living player but the giver and a revealed idiot, or 0 to tear it; then ✅. */
function badgePick(state: WerewolfState, me: Seat, target: number): WerewolfEvent[] | Rejection {
  const badge = state.badge;
  if (state.stage !== 'badge' || !badge || badge.seat !== me) return reject('not_your_turn');
  if (target !== 0 && !badgeTargets(state).includes(target)) {
    return reject('badge_target', {seat: target});
  }
  return badge.pick === target ? [] : [{type: 'BadgePicked', seat: me, target}];
}

function badgeConfirm(
  state: WerewolfState,
  me: Seat,
  now: number,
  rng: Rng,
): WerewolfEvent[] | Rejection {
  const badge = state.badge;
  if (state.stage !== 'badge' || !badge || badge.seat !== me) return reject('not_your_turn');
  if (badge.pick === null) return reject('no_pick');
  const events = [badgeMoved(state, me, badge.pick)];
  return [...events, ...proceed(fold(state, events), now, rng)];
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
      // The first night's deaths wait for the sheriff election (06 §5) — unless they decide the game (F16).
      return state.electionDue && !nightDecides(state)
        ? beginElection(state, now, rng)
        : dawn(state, now, rng);
    }
    const by = action.type === 'timeout' ? 'timeout' : actor === 'host' ? 'host' : 'absent';
    return defaults(state, by, now, rng);
  }
  if (action.type === 'left') {
    // The table says a seat left (04 §9): recorded once, publicly; the seat plays on as an empty chair (its moves
    // get their defaults) until the host takes it out.
    if (actor !== 'system') return reject('not_a_seat');
    if (!isSeat(state, action.seat) || departedOf(state).includes(action.seat)) return [];
    return [{type: 'SeatLeft', seat: action.seat}];
  }
  if (action.type === 'remove') {
    if (actor !== 'host') return reject('not_a_seat');
    return removeSeat(state, action.seat, now, rng);
  }
  if (action.type === 'stance') {
    // The owner's 矛盾 (16): the dev tools' own move, as the system — no prompt offers it to a seat or the host.
    if (actor !== 'system' || !isSeat(state, action.seat)) return reject('not_a_seat');
    if (action.stance !== null && action.stance !== 'shield' && action.stance !== 'spear') {
      return reject('not_a_seat');
    }
    const entry = stancesOf(state).find((s) => s.seat === action.seat);
    return entry !== undefined && entry.stance === action.stance
      ? []
      : [{type: 'StanceSet', seat: action.seat, stance: action.stance}];
  }
  if (typeof actor !== 'object' || !isSeat(state, actor.seat)) return reject('not_a_seat');
  const me = actor.seat;
  switch (action.type) {
    case 'night':
      return nightPick(state, me, action.target, now);
    case 'confirm':
      switch (state.stage) {
        case 'vote':
          return voteConfirm(state, me, now, rng);
        case 'enlist':
          return runConfirm(state, me, now, rng);
        case 'badge':
          return badgeConfirm(state, me, now, rng);
        case 'speech':
          return withdrawConfirm(state, me, now, rng);
        default:
          return nightConfirm(state, me, now);
      }
    case 'aim':
    case 'shoot': {
      if (state.stage !== 'death' || state.step?.seat !== me) return reject('not_your_turn');
      if (action.type === 'aim') {
        // Anyone's aim is taken, whatever their role (the review before P6, F10): the log names the seat and the
        // event type, so an `Aimed` only a hunter could make named one who aimed and then passed. 💥 asks.
        if (!isLiving(state, action.target)) return reject('not_alive', {seat: action.target});
        // The dev shield (16): refused for every dying player alike, so it says nothing of a role.
        if (shieldedNow(state, action.target)) return reject('shielded', {seat: action.target});
        if (state.step.aim === action.target) return [];
        return [{type: 'Aimed', seat: me, target: action.target}];
      }
      if (ability(state, me) === null) {
        // Any of these would say what the player is: never logged (S6).
        const role = state.roles[me - 1];
        const why = !hasAbility(role)
          ? 'no_ability'
          : deathOf(state, me)?.cause === 'poison'
            ? 'poisoned'
            : 'ability_lost';
        return reject(why, undefined, true);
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
      if (action.target !== 0 && isExile(vote.kind) && shieldedNow(state, action.target)) {
        return reject('shielded', {seat: action.target});
      }
      if (action.target !== 0 && !choicesOf(state, vote, me).includes(action.target)) {
        return reject('vote_self');
      }
      if (vote.ballots[me - 1] === action.target) return [];
      return [{type: 'VoteCast', seat: me, target: action.target}];
    }
    case 'run':
      return runPick(state, me, action.run);
    case 'leave':
      return leave(state, me);
    case 'badge':
      return badgePick(state, me, action.target);
    case 'direction':
      if (state.stage !== 'direction' || state.sheriff !== me) return reject('not_your_turn');
      return [speechesFrom(state, action.dir, now)];
    case 'boom':
      return boom(state, me, now, rng);
    case 'duel':
      return duel(state, me, action.target, now, rng);
    case 'ability':
      return abilityScreen(state, me, action.open);
    default:
      return reject('unknown_action');
  }
}

// --- evolve ---------------------------------------------------------------------------------------------------------

/** The night just ended, as the review will tell it. */
function nightRecord(state: WerewolfState, deaths: readonly Seat[]): NightRecord {
  const night = state.tonight!;
  const guard = seatsWith(state.roles, 'guard').find((s) => night.tasks[s - 1] === 'guard');
  const seer = seatsWith(state.roles, 'seer').find((s) => night.tasks[s - 1] === 'check');
  const check = seer === undefined ? 0 : (rolePick(night, seer) ?? 0);
  return {
    n: night.n,
    guard: guard === undefined ? null : rolePick(night, guard),
    kill: night.kill ?? 0,
    save: night.witch?.save ?? false,
    poison: night.witch?.poison ?? 0,
    check: seer !== undefined && check > 0 ? {seer, target: check} : null,
    deaths: sortSeats(deaths),
  };
}

/** A day death (an exile, a shot, a self-destruct, a duel): who, how, and the day. */
const dayDeath = (state: WerewolfState, seat: Seat, cause: DeathCause): Death => ({
  seat,
  cause,
  night: null,
  day: state.day,
});

/** The election's record as it ends (or is put off). */
function electionRecord(
  state: WerewolfState,
  sheriff: Seat | null,
  why: ElectionEnd,
): ElectionRecord {
  const e = state.election;
  return {
    day: state.day,
    ran: e?.revealed ? e.ran : [],
    withdrawn: e?.withdrawn ?? [],
    sheriff,
    why,
  };
}

/** An event folded in; ⚡'s open screens close when the day stops talking (the exile vote, a step, the night). */
function evolve(state: WerewolfState, event: WerewolfEvent): WerewolfState {
  const next = evolveEvent(state, event);
  return armedOf(next).length > 0 && !boomWindow(next) && !duelWindow(next)
    ? {...next, armed: []}
    : next;
}

function evolveEvent(state: WerewolfState, event: WerewolfEvent): WerewolfState {
  switch (event.type) {
    case 'AbilityOpened':
      return {...state, armed: sortSeats([...armedOf(state), event.seat])};
    case 'AbilityClosed':
      return {...state, armed: armedOf(state).filter((s) => s !== event.seat)};
    case 'SeatLeft':
      return {...state, departed: [...departedOf(state), event.seat]};
    case 'SeatRemoved':
      return seatRemoved(state, event.seat, event.at);
    case 'StanceSet':
      return stanceSet(state, event.seat, event.stance);
    case 'Shielded':
      return stanceSet(state, event.seat, event.on ? 'shield' : null);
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
        electionDue: event.settings.sheriff,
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
        badge: null,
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
          answered: Array<number>(state.players).fill(0),
          first: Array<Choice>(state.players).fill(null),
          saving: false,
        },
      };
    case 'NightMove':
      return settleNight(nightMove(state, event), event.at);
    case 'WolvesDecided':
      return settleNight(packDecides(state, event.target, event.at), event.at);
    case 'DawnBroke': {
      const night = state.tonight!;
      const dead = event.deaths.map((d) => d.seat);
      const guard = seatsWith(state.roles, 'guard').find((s) => night.tasks[s - 1] === 'guard');
      const guarded = guard === undefined ? null : rolePick(night, guard);
      const suspects = seatsOf(state.players).flatMap((seat) => {
        const target = rolePick(night, seat);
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
        afterQueue: event.dayOver ? 'night' : 'speeches',
        tonight: null,
        log: [
          ...state.log,
          {type: 'dawn', day: event.night, night: event.night, deaths: sortSeats(dead)},
        ],
      };
    }
    case 'ElectionBegan': {
      const last = state.elections.at(-1);
      const carried = event.resume && last ? last : null;
      return {
        ...state,
        stage: 'enlist',
        day: event.day,
        since: event.at,
        step: null,
        speeches: null,
        vote: null,
        election: {
          day: event.day,
          runs: seatsOf(state.players).map((s) => (carried ? carried.ran.includes(s) : null)),
          decided: Array<boolean>(state.players).fill(carried !== null),
          revealed: carried !== null,
          ran: carried?.ran ?? [],
          withdrawn: carried?.withdrawn ?? [],
          leaving: Array<boolean>(state.players).fill(false),
        },
      };
    }
    case 'RunPicked':
      return state.election
        ? {
            ...state,
            election: {
              ...state.election,
              runs: state.election.runs.with(event.seat - 1, event.run),
            },
          }
        : state;
    case 'RunConfirmed':
      return state.election
        ? {
            ...state,
            election: {
              ...state.election,
              decided: state.election.decided.with(event.seat - 1, true),
            },
          }
        : state;
    case 'RunsRevealed':
      return state.election
        ? {...state, election: {...state.election, revealed: true, ran: event.ran}}
        : state;
    case 'WithdrawPicked':
      return state.election
        ? {
            ...state,
            election: {
              ...state.election,
              leaving: state.election.leaving.with(event.seat - 1, event.on),
            },
          }
        : state;
    case 'Withdrew': {
      const e = state.election;
      if (!e) return state;
      return {
        ...state,
        election: {
          ...e,
          withdrawn: [...e.withdrawn, event.seat],
          leaving: e.leaving.with(event.seat - 1, false),
        },
        // A candidate who withdrew speaks no more: their turn, if it was, passes.
        speeches: state.speeches ? withoutSpeaker(state.speeches, event.seat, event.at) : null,
        since: state.speeches && speakerOf(state.speeches) === event.seat ? event.at : state.since,
      };
    }
    case 'ElectionEnded':
      return {
        ...state,
        stage: 'day',
        speeches: null,
        vote: null,
        sheriff: event.sheriff,
        election: null,
        electionDue: false,
        elections: [...state.elections, electionRecord(state, event.sheriff, event.why)],
        log: [...state.log, {type: 'election', day: event.day, index: state.elections.length}],
      };
    case 'ElectionDeferred':
      return {
        ...state,
        stage: 'day',
        speeches: null,
        vote: null,
        election: null,
        electionDue: true,
        elections: [...state.elections, electionRecord(state, null, 'deferred')],
        log: [...state.log, {type: 'election', day: event.day, index: state.elections.length}],
      };
    case 'BadgeBegan':
      // The speeches are kept: a sheriff knight's lost duel goes back to them.
      return {
        ...state,
        stage: 'badge',
        since: event.at,
        step: null,
        badge: {seat: event.seat, pick: null},
      };
    case 'BadgePicked':
      return state.badge ? {...state, badge: {...state.badge, pick: event.target}} : state;
    case 'BadgeMoved':
      return {
        ...state,
        stage: 'day',
        sheriff: event.to > 0 ? event.to : null,
        badge: null,
        queue: event.last && state.queue[0] === event.seat ? state.queue.slice(1) : state.queue,
        log: [...state.log, {type: 'badge', day: state.day, seat: event.seat, to: event.to}],
      };
    case 'DirectionAsked':
      return {...state, stage: 'direction', since: event.at, step: null};
    case 'StepBegan':
      return {
        ...state,
        stage: 'death',
        since: event.at,
        speeches: null,
        vote: null,
        step: {seat: event.seat, lastWords: event.lastWords, aim: null},
      };
    case 'Aimed':
      return state.step ? {...state, step: {...state.step, aim: event.target}} : state;
    case 'Shot': {
      const role = state.roles[event.seat - 1]!;
      // The white wolf king's self-destruct takes one along; any other shot is a shot.
      const take = ROLE_DEFS[role].boom === 'take' && deathOf(state, event.seat)?.cause === 'boom';
      return {
        ...state,
        alive: state.alive.with(event.target - 1, false),
        deaths: [...state.deaths, dayDeath(state, event.target, take ? 'take' : 'shot')],
        shots: [...state.shots, {day: state.day, seat: event.seat, target: event.target, role}],
        log: [...state.log, {type: 'shot', day: state.day, index: state.shots.length}],
        // The shooter's step is over; the one they shot is next.
        queue: [event.target, ...state.queue.slice(1)],
        stage: 'day',
        step: null,
      };
    }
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
    case 'SpeechesResumed':
      return state.speeches
        ? {
            ...state,
            stage: 'speech',
            since: event.at,
            speeches: {...state.speeches, since: event.at},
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
      const exile = isExile(event.kind);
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
            sheriff: exile ? state.sheriff : null,
          },
        ],
        // A sheriff vote is told with the election it belongs to.
        log: exile
          ? [...state.log, {type: 'vote', day: event.day, index: state.reveals.length}]
          : state.log,
      };
    }
    case 'IdiotRevealed': {
      const last = state.reveals.at(-1);
      return {
        ...state,
        idiot: event.seat,
        reveals: last ? state.reveals.with(-1, {...last, idiot: true}) : state.reveals,
        afterQueue: 'night',
      };
    }
    case 'Exiled':
      return {
        ...state,
        alive: state.alive.with(event.seat - 1, false),
        deaths: [...state.deaths, dayDeath(state, event.seat, 'exile')],
        queue: [event.seat],
        afterQueue: 'night',
      };
    case 'SelfDestructed':
      return {
        ...state,
        stage: 'day',
        alive: state.alive.with(event.seat - 1, false),
        deaths: [...state.deaths, dayDeath(state, event.seat, 'boom')],
        log: [...state.log, {type: 'boom', day: state.day, seat: event.seat}],
        campaignBooms: state.campaignBooms + (state.election ? 1 : 0),
        speeches: null,
        vote: null,
        queue: [event.seat],
        // The day ends: the night — or, in the election, the night's deaths told first.
        afterQueue: heldDawn(state) ? 'dawn' : 'night',
      };
    case 'Dueled': {
      const dead = event.wolf ? event.target : event.seat;
      const badge = state.sheriff === dead;
      const base: WerewolfState = {
        ...state,
        alive: state.alive.with(dead - 1, false),
        deaths: [...state.deaths, dayDeath(state, dead, 'duel')],
        duels: [
          ...state.duels,
          {day: state.day, seat: event.seat, target: event.target, wolf: event.wolf},
        ],
        log: [...state.log, {type: 'duel', day: state.day, index: state.duels.length}],
        queue: badge ? [dead] : [],
      };
      if (event.wolf) {
        return {...base, stage: 'day', speeches: null, vote: null, afterQueue: 'night'};
      }
      // The knight is out; the speeches go on without him (after his badge, if he held it).
      const speeches = state.speeches ? withoutSpeaker(state.speeches, dead, event.at) : null;
      return {
        ...base,
        stage: badge ? 'day' : 'speech',
        speeches,
        since: state.speeches && speakerOf(state.speeches) === dead ? event.at : state.since,
        afterQueue: badge ? 'resume' : state.afterQueue,
      };
    }
    case 'DefaultsApplied': {
      const {stage, night, day, by, seats} = event;
      let after = state;
      if (stage === 'night' && state.stage === 'night') {
        after = nightDefaults(state, seats, event.at);
      } else if (stage === 'enlist' && state.election) {
        // Not deciding is not running; a choice made stands.
        const e = state.election;
        after = {
          ...state,
          election: {
            ...e,
            runs: e.runs.map((r, i) => (seats.includes(i + 1) ? (r ?? false) : r)),
            decided: e.decided.map((d, i) => d || seats.includes(i + 1)),
          },
        };
      }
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
        election: null,
        badge: null,
      };
    default:
      // An event a newer build added (a rollback with a game in flight): recovery ends the game instead of folding
      // it to undefined (the review before P6, F3).
      throw new Error(`Werewolf can't fold an unknown event: ${(event as {type: string}).type}`);
  }
}

// --- views ----------------------------------------------------------------------------------------------------------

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

// --- prompts --------------------------------------------------------------------------------------------------------

/** ✅ 確定: on every prompt that asks for a pick, before one is made too — no grey button (Q20); `decide` says why not. */
const confirmOption: PromptOption<WerewolfAction> = {arg: 'ok', action: {type: 'confirm'}};

/**
 * The same choices for every task, so every night prompt looks alike (S4): each living seat, 🙅 nobody, and ✅ —
 * always there (Q20): before a pick, and once the pick is final, a press gets the same refusal for every role.
 */
function nightOptions(state: WerewolfState): Array<PromptOption<WerewolfAction>> {
  return [
    ...livingSeats(state).map((s) => ({
      arg: String(s),
      action: {type: 'night', target: s} as const,
    })),
    {arg: '0', action: {type: 'night', target: 0}},
    confirmOption,
  ];
}

function prompts(state: WerewolfState, seat: Seat): Prompt<WerewolfAction>[] {
  if (!isSeat(state, seat)) return [];
  return withAbility(state, seat, stagePrompts(state, seat));
}

/** The stage's own prompts for a seat, before ⚡. */
function stagePrompts(state: WerewolfState, seat: Seat): Prompt<WerewolfAction>[] {
  switch (state.stage) {
    case 'night': {
      const night = state.tonight!;
      const task = taskOf(state, seat);
      if (task === null) return [];
      const prompt = (open: boolean): Prompt<WerewolfAction>[] => [
        {
          key: 'night',
          ns: 'nt',
          options: open ? nightOptions(state) : [],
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
    case 'enlist': {
      // 上警 or not, then ✅ — the same prompt for every living player; a choice made is final.
      const e = state.election;
      if (!e || !state.alive[seat - 1]) return [];
      const options: Array<PromptOption<WerewolfAction>> = e.decided[seat - 1]
        ? []
        : [
            {arg: 'y', action: {type: 'run', run: true}},
            {arg: 'n', action: {type: 'run', run: false}},
            confirmOption,
          ];
      return [{key: 'enlist', ns: 'en', options, context: {day: e.day}}];
    }
    case 'death': {
      const step = state.step;
      if (!step || step.seat !== seat) return [];
      // The same for every dead player: a seat to aim at, or ⏭️ — and once aimed, 💥, whose press only an ability's
      // holder gets accepted (F10: the aim itself is anyone's). A seat the dev shield covers (16) stays a button, as the
      // screen draws every living seat: `decide` refuses it in words, alike for everyone.
      const options: Array<PromptOption<WerewolfAction>> = [
        ...livingSeats(state).map((s) => ({
          arg: String(s),
          action: {type: 'aim', target: s} as const,
        })),
        {arg: 'x', action: {type: 'pass'}},
      ];
      if (step.aim !== null) options.push({arg: 'ok', action: {type: 'shoot'}});
      return [{key: 'death', ns: 'dt', options, context: {seat}}];
    }
    case 'badge': {
      const badge = state.badge;
      if (!badge || badge.seat !== seat) return [];
      const options: Array<PromptOption<WerewolfAction>> = [
        ...badgeTargets(state).map((s) => ({
          arg: String(s),
          action: {type: 'badge', target: s} as const,
        })),
        {arg: '0', action: {type: 'badge', target: 0}},
        confirmOption,
      ];
      return [{key: 'badge', ns: 'bd', options, context: {seat}}];
    }
    case 'direction':
      if (state.sheriff !== seat) return [];
      return [
        {
          key: 'direction',
          ns: 'dr',
          options: [
            {arg: 'cw', action: {type: 'direction', dir: 'cw'}},
            {arg: 'ccw', action: {type: 'direction', dir: 'ccw'}},
          ],
          context: {day: state.day},
        },
      ];
    case 'speech': {
      const round = state.speeches;
      if (!round) return [];
      const speaking = speakerOf(round) === seat;
      if (round.kind === 'sheriff') {
        // The campaign: every candidate may withdraw (退水) at any speech; the speaker also ends theirs.
        if (!candidatesOf(state).includes(seat)) return [];
        const leaving = state.election!.leaving[seat - 1] === true;
        const options: Array<PromptOption<WerewolfAction>> = [
          ...(speaking ? [{arg: 'x', action: {type: 'endSpeech'} as const}] : []),
          {arg: 'w', action: {type: 'leave'}},
          ...(leaving ? [confirmOption] : []),
        ];
        return [
          speaking
            ? {key: 'speech', ns: 'sp', options, context: {day: state.day}}
            : {key: 'campaign', ns: 'cp', options, context: {day: state.day}},
        ];
      }
      if (!speaking) return [];
      return [
        {
          key: 'speech',
          ns: 'sp',
          options: [{arg: 'x', action: {type: 'endSpeech'}}],
          context: {day: state.day},
        },
      ];
    }
    case 'vote': {
      // A candidate or 🙅, then ✅; a confirmed ballot is the seat's part done (no buttons).
      const vote = state.vote;
      if (!vote || !vote.voters.includes(seat)) return [];
      const options: Array<PromptOption<WerewolfAction>> = vote.confirmed[seat - 1]
        ? []
        : [
            ...choicesOf(state, vote, seat).map((c) => ({
              arg: String(c),
              action: {type: 'vote', target: c} as const,
            })),
            {arg: '0', action: {type: 'vote', target: 0}},
            confirmOption,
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
      // A seat that left isn't credited with the result, nor charged with it (Q22).
      ...(departedOf(state).includes(seat) ? {left: true} : {}),
    };
  });
  return {winners: results.filter((r) => r.won).map((r) => r.seat), reason: state.reason, results};
}

/**
 * The stage's deadline (03 §7), with the timers on. The night's is one for everyone — the same "⏰" on every night
 * prompt — and grows when the wolves decide late, so the witch still has half a night. A finished night's dawn is
 * the system's own deadline (the shortest night), timers or not. P5: the election's deciding and its votes take a
 * vote's time, the badge a last word's, the sheriff's choice of the order a vote's.
 */
function deadlines(state: WerewolfState): Deadline<WerewolfAction>[] {
  const s = state.settings;
  const phase = phaseOf(state);
  const timeout: WerewolfAction = {type: 'timeout', phase};
  // 0 = 不限時 for that stage (Q29): no deadline, no reminder, no countdown — the host's ⏭️ still works.
  const timed = (key: string, seconds: number, remind: boolean): Deadline<WerewolfAction>[] =>
    s.timers && seconds > 0
      ? [
          {
            key,
            at: state.since + seconds * 1000,
            ...(remind ? {from: state.since} : {}),
            action: timeout,
          },
        ]
      : [];
  switch (state.stage) {
    case 'night': {
      const night = state.tonight;
      if (!night) return [];
      if (night.dawnAt !== null)
        return [{key: 'dawn', at: night.dawnAt, action: {type: 'dawn', phase}}];
      if (!s.timers || s.nightSeconds === 0) return [];
      const end = night.since + s.nightSeconds * 1000;
      const witchWindow = Math.max(15, Math.round(s.nightSeconds / 2)) * 1000;
      const secondOpen =
        night.killAt !== null &&
        (twoPart(state)
          ? pendingAtNight(state).length > 0
          : night.witch === null && night.tasks.includes('witch'));
      const at = secondOpen ? Math.max(end, night.killAt! + witchWindow) : end;
      return [{key: 'night', at, from: night.since, action: timeout}];
    }
    case 'enlist':
      return timed('enlist', s.voteSeconds, true);
    case 'death':
      return timed('death', s.lastWordsSeconds, false);
    case 'badge':
      return timed('badge', s.lastWordsSeconds, false);
    case 'direction':
      return timed('direction', s.voteSeconds, false);
    case 'speech': {
      const d =
        s.timers && s.speechSeconds > 0 && state.speeches
          ? turnDeadline(state.speeches, 'speech', s.speechSeconds, timeout)
          : undefined;
      return d ? [d] : [];
    }
    case 'vote':
      return timed('vote', s.voteSeconds, true);
    default:
      return [];
  }
}

/** The host's ⏭️: the stage's defaults, now, for whoever it is waiting for. */
function skip(state: WerewolfState): WerewolfAction | undefined {
  return awaited(state).length > 0 ? {type: 'skip', phase: phaseOf(state)} : undefined;
}

/**
 * How long the night runs before the host's ⏭️ may cut it short, beyond its shortest length (Q21, decided
 * 2026-10-06): a role's turn — the witch's, once the wolves decide; the seer's check — isn't skipped the moment it
 * opens. A 🔔 at least 20 s earlier lets ⏭️ through sooner (the bot's side).
 */
export const NIGHT_SKIP_GRACE_MS = 30_000;

/** When the host's ⏭️ may apply the night's defaults: the shortest night plus {@link NIGHT_SKIP_GRACE_MS}. */
function skipAfter(state: WerewolfState): number | undefined {
  const night = state.tonight;
  if (state.stage !== 'night' || !night) return undefined;
  return night.since + state.settings.nightMin * 1000 + NIGHT_SKIP_GRACE_MS;
}

/**
 * Table talk at an online table (06 §8): at night the wolves talk among themselves and nobody else talks; by day only
 * the speaker is heard (their speech — a candidate's in the election too), and a dead player's last words reach
 * everyone; the dead otherwise talk only to the dead. During a vote, the election's deciding, the badge and the
 * sheriff's choice, nobody talks.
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

// --- fake players (dev) ---------------------------------------------------------------------------------------------

/**
 * A fake wolf's pick (dev): the pick a packmate confirmed (the most confirmed, the latest of a tie), else the latest
 * pick a packmate made — so a person playing a wolf leads the fakes, who follow whoever moved last — else a random
 * prey (空刀 now and then). Never a seat the owner's dev shield covers (16): a pick of it counts as none. The owner's
 * spear (16) comes before every pick but a confirmed one — whatever the seat is, a wolf too — so a pack only fakes
 * lead kills it, and a confirmation never leaves the pack split.
 */
function fakeWolfPick(state: WerewolfState, seat: Seat, rng: Rng): number {
  const night = state.tonight!;
  const latest = (seats: Seat[]): number | undefined => {
    const by = [...seats].sort((a, b) => night.order[b - 1]! - night.order[a - 1]!);
    return by.length > 0 ? (night.picks[by[0]! - 1] ?? undefined) : undefined;
  };
  const usable = (pick: Choice | undefined): pick is number =>
    pick !== null && pick !== undefined && !shieldedNow(state, pick);
  const mates = livingWolves(state).filter((w) => w !== seat && usable(night.picks[w - 1]));
  const sure = mates.filter((w) => night.confirmed[w - 1]);
  if (sure.length > 0) {
    const top = leaders(sure.map((w) => night.picks[w - 1]!));
    return top.length === 1
      ? top[0]!
      : latest(sure.filter((w) => top.includes(night.picks[w - 1]!)))!;
  }
  const lure = spearFor(state, seat);
  if (lure !== null) return lure;
  const led = latest(mates);
  if (led !== undefined) return led;
  // Nobody else has picked: keep the pick made, or make one.
  const mine = night.picks[seat - 1];
  if (usable(mine)) return mine;
  const prey = livingSeats(state).filter(
    (s) => !isWolf(state.roles[s - 1]) && !shieldedNow(state, s),
  );
  return prey.length === 0 || rng.int(100) < 8 ? 0 : rng.pick(prey);
}

/**
 * A fake player's night pick (dev), before confirming it. The owner's spear (16) draws what the fake does to it — the
 * seer's check, the poison (unless the pack's kill is on it already: the cause would change) — but never a
 * protection, the guard's or the antidote, which would undo the attack it is for.
 */
function fakeNightPick(state: WerewolfState, seat: Seat, task: NightTask, rng: Rng): number {
  const others = livingSeats(state).filter((s) => s !== seat);
  const lure = spearFor(state, seat);
  switch (task) {
    case 'kill':
      return fakeWolfPick(state, seat, rng);
    case 'guard': {
      const allowed = livingSeats(state).filter((s) => s !== state.guardLast && s !== lure);
      return allowed.length === 0 || rng.int(100) < 10 ? 0 : rng.pick(allowed);
    }
    case 'check': {
      const unchecked = others.filter((s) => !state.checks.some((c) => c.target === s));
      if (lure !== null && unchecked.includes(lure)) return lure;
      return unchecked.length > 0 ? rng.pick(unchecked) : 0;
    }
    case 'witch': {
      // The antidote's question: a save more often than not; then the poison's, now and then (never the target seen).
      const kill = state.tonight!.kill ?? 0;
      if (witchAsks(state) === 'save') {
        if (kill !== 0 && kill === lure) return 0;
        return canSave(state) && rng.int(100) < 60 ? kill : 0;
      }
      if (state.tonight!.saving) return 0;
      const victims = others.filter(
        (s) => !(witchSees(state) && s === kill) && !shieldedNow(state, s),
      );
      if (!state.poison || victims.length === 0 || rng.int(100) >= 25) return 0;
      return lure !== null && lure !== kill ? lure : rng.pick(victims);
    }
    case 'decoy':
      return others.length > 0 ? rng.pick(others) : 0;
  }
}

/** A fake speaker's turn (dev): the knight duels now and then, a werewolf seldom self-destructs, else the speech ends. */
function fakeSpeech(state: WerewolfState, seat: Seat, rng: Rng): WerewolfAction {
  const role = state.roles[seat - 1]!;
  const def = ROLE_DEFS[role];
  if (duelWindow(state) && def.duel && !state.duels.some((d) => d.seat === seat)) {
    const others = livingSeats(state).filter((s) => s !== seat && !shieldedNow(state, s));
    const lure = spearFor(state, seat);
    if (others.length > 0 && rng.int(100) < 25) {
      return {type: 'duel', target: lure ?? rng.pick(others)};
    }
  }
  if (state.settings.boom && def.boom !== null && isExile(state.speeches!.kind)) {
    if (rng.int(100) < 3) return {type: 'boom'};
  }
  return {type: 'endSpeech'};
}

/**
 * A fake player's move (dev): at night a pick, then ✅ — the wolves follow the pack (`fakeWolfPick`) and confirm once
 * every packmate has picked; the guard, the seer and the decoys pick at random; the witch saves more often than she
 * poisons. A dying hunter (or wolf king, or a white wolf king after his self-destruct) shoots; speeches end at once
 * (the knight duels now and then, a wolf seldom self-destructs); votes go at random (an abstention now and then), then
 * ✅. The election: a third run, a candidate withdraws now and then; a sheriff passes the badge more often than not.
 * Nothing once the seat has done its part. The owner's spear (16) changes whom a fake aims at, never how often it acts:
 * the pack's kill, a check, the poison, a shot or a take, a duel, a ballot and the badge go to that seat whenever they
 * can (`spearFor`); the guard and the antidote never cover it.
 */
function autoplay(state: WerewolfState, seat: Seat, rng: Rng): WerewolfAction | undefined {
  switch (state.stage) {
    case 'night': {
      const night = state.tonight;
      const task = taskOf(state, seat);
      if (!night || task === null || night.confirmed[seat - 1]) return undefined;
      if (twoPart(state) && (night.answered[seat - 1] ?? 0) > 0) {
        // The second part (Q27): the witch's two questions; a guess for anyone else.
        const pick = night.picks[seat - 1] ?? null;
        if (pick !== null) return {type: 'confirm'};
        const others = livingSeats(state).filter((s) => s !== seat);
        const target =
          task === 'witch'
            ? fakeNightPick(state, seat, 'witch', rng)
            : others.length > 0 && rng.int(100) < 85
              ? rng.pick(others)
              : 0;
        return {type: 'night', target};
      }
      if (task === 'kill' && night.kill !== null) return undefined;
      if (task === 'witch' && !twoPart(state) && (night.kill === null || night.witch !== null)) {
        return undefined;
      }
      const pick = night.picks[seat - 1] ?? null;
      if (task === 'kill') {
        const want = fakeWolfPick(state, seat, rng);
        if (pick !== want) return {type: 'night', target: want};
        const waiting = livingWolves(state).some((w) => w !== seat && night.picks[w - 1] === null);
        return waiting ? undefined : {type: 'confirm'};
      }
      // Two parts: the witch's first pick is a suspect, like a decoy's.
      const as = task === 'witch' && twoPart(state) ? 'decoy' : task;
      return pick === null
        ? {type: 'night', target: fakeNightPick(state, seat, as, rng)}
        : {type: 'confirm'};
    }
    case 'enlist': {
      const e = state.election;
      if (!e || !state.alive[seat - 1] || e.decided[seat - 1]) return undefined;
      return e.runs[seat - 1] === null ? {type: 'run', run: rng.int(100) < 35} : {type: 'confirm'};
    }
    case 'death': {
      const step = state.step;
      if (!step || step.seat !== seat) return undefined;
      if (ability(state, seat) !== null) {
        if (step.aim !== null) return {type: 'shoot'};
        const targets = livingSeats(state).filter((s) => !shieldedNow(state, s));
        const lure = spearFor(state, seat);
        if (lure !== null && targets.includes(lure)) return {type: 'aim', target: lure};
        return targets.length > 0 ? {type: 'aim', target: rng.pick(targets)} : {type: 'pass'};
      }
      return {type: 'pass'};
    }
    case 'badge': {
      const badge = state.badge;
      if (!badge || badge.seat !== seat) return undefined;
      if (badge.pick !== null) return {type: 'confirm'};
      const to = badgeTargets(state);
      if (to.length === 0 || rng.int(100) < 30) return {type: 'badge', target: 0};
      const lure = spearFor(state, seat);
      return {type: 'badge', target: lure !== null && to.includes(lure) ? lure : rng.pick(to)};
    }
    case 'direction':
      return state.sheriff === seat
        ? {type: 'direction', dir: rng.int(2) === 0 ? 'cw' : 'ccw'}
        : undefined;
    case 'speech': {
      const round = state.speeches;
      if (!round) return undefined;
      if (round.kind === 'sheriff') {
        if (!candidatesOf(state).includes(seat)) return undefined;
        if (state.election!.leaving[seat - 1]) return {type: 'confirm'};
        if (speakerOf(round) !== seat) return undefined;
        // A werewolf candidate now and then self-destructs to swallow the badge (自爆吞警徽).
        const role = state.roles[seat - 1]!;
        if (state.settings.boom && ROLE_DEFS[role].boom !== null && rng.int(100) < 5) {
          return {type: 'boom'};
        }
        return rng.int(100) < 8 ? {type: 'leave'} : {type: 'endSpeech'};
      }
      return speakerOf(round) === seat ? fakeSpeech(state, seat, rng) : undefined;
    }
    case 'vote': {
      const vote = state.vote;
      if (!vote || !vote.voters.includes(seat) || vote.confirmed[seat - 1]) return undefined;
      if (vote.ballots[seat - 1] !== null) return {type: 'confirm'};
      const others = choicesOf(state, vote, seat).filter((c) => c !== seat);
      if (others.length === 0 || rng.int(100) < 10) return {type: 'vote', target: 0};
      const lure = spearFor(state, seat);
      return {
        type: 'vote',
        target: lure !== null && others.includes(lure) ? lure : rng.pick(others),
      };
    }
    default:
      return undefined;
  }
}

// --- statistics -----------------------------------------------------------------------------------------------------

/**
 * Per-seat numbers for statistics (08 §4.3), from the final state: the first night's deaths and the days survived,
 * the seer's checks, the witch's saves and poisons, the hunter's and the wolf king's shots, the guard's protection,
 * the exile votes, being exiled, the decoys' "suspect" picks that were wolves — and P5's: the sheriff's badge (held,
 * and won with), elections won, self-destructs, the white wolf king's takes, the knight's duels.
 */
function stats(state: WerewolfState): Array<{seat: Seat; stats: Record<string, number>}> {
  const wolf = (seat: Seat) => isWolf(state.roles[seat - 1]);
  const holders = new Set<Seat>([
    ...state.elections.flatMap((e) => (e.sheriff !== null ? [e.sheriff] : [])),
    ...state.log.flatMap((m) => (m.type === 'badge' && m.to > 0 ? [m.to] : [])),
  ]);
  return seatsOf(state.players).map((seat) => {
    const role = state.roles[seat - 1]!;
    const death = deathOf(state, seat);
    const ballots = state.reveals.flatMap((r) => {
      const b = r.ballots[seat - 1];
      return isExile(r.kind) && b !== null && b !== undefined && b > 0 ? [b] : [];
    });
    const out: Record<string, number> = {
      votes: ballots.length,
      votesOnWolves: ballots.filter(wolf).length,
      exiled: death?.cause === 'exile' ? 1 : 0,
      diedNight1: death?.night === 1 ? 1 : 0,
      // The days whose dawn the player saw: killed on night N, N − 1; out by day D, D; alive at the end, the last day.
      // `daysGames` counts the games that recorded it: a game from before P5 has none, and can't be replayed for it.
      daysSurvived: !death ? state.day : death.night !== null ? death.night - 1 : (death.day ?? 0),
      daysGames: 1,
    };
    if (holders.has(seat)) {
      out.sheriff = 1;
      out.sheriffWins = state.winner === TEAM_OF[role] ? 1 : 0;
    }
    const elected = state.elections.filter((e) => e.sheriff === seat).length;
    if (elected > 0) out.elected = elected;
    if (death?.cause === 'boom') out.booms = 1;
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
    const shots = state.shots.filter((s) => s.seat === seat);
    if (role === 'hunter') {
      out.shots = shots.length;
      out.shotsWolf = shots.filter((s) => wolf(s.target)).length;
    }
    if (role === 'wolfKing') {
      out.shots = shots.length;
      out.shotsGood = shots.filter((s) => !wolf(s.target)).length;
    }
    if (role === 'whiteWolf') {
      out.takes = shots.length;
      out.takesGood = shots.filter((s) => !wolf(s.target)).length;
    }
    if (role === 'knight') {
      const duels = state.duels.filter((d) => d.seat === seat);
      out.duels = duels.length;
      out.duelsWolf = duels.filter((d) => d.wolf).length;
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

// --- typed commands (P5) --------------------------------------------------------------------------------------------

/**
 * `/boom` and `/duel <seat>` (06 §5, §9): typed because a werewolf-only or knight-only button would show on a
 * glanced-at phone. `/duel` reads a seat number (`5`, `５`, `5 號`).
 */
function command(
  _state: WerewolfState,
  _seat: Seat,
  name: string,
  args: string,
): WerewolfAction | Rejection | undefined {
  switch (name) {
    case 'boom':
      return {type: 'boom'};
    case 'duel': {
      const text = args
        .normalize('NFKC')
        .replace(/\s*(號|号|#)\s*/g, '')
        .trim();
      const target = /^\d{1,2}$/.test(text) ? Number(text) : NaN;
      return Number.isInteger(target) && target > 0
        ? {type: 'duel', target}
        : reject('duel_usage', undefined, true);
    }
    default:
      return undefined;
  }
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
  // 4: P5 — the sheriff, self-destruct, the advanced roles; shots renamed (Aimed, Shot: the wolf king shoots too).
  rulesVersion: 4,
  players: {min: 6, max: 12},
  // 09: the names `/new` and `/rules` accept.
  aliases: ['狼人殺', '狼人杀', '狼人', 'wolf', 'werewolves'],
  settings: werewolfSettings,
  initial,
  setup({players, settings, rng, now, dev}: SetupInput<WerewolfSettings>): WerewolfEvent[] {
    const roles = composition(settings, players);
    if (!roles) throw new Error(`no Werewolf setup for ${players} players with these settings`);
    // The owner's dev tools (16): a pinned role swapped in after the shuffle, and a 矛盾 set from the start.
    const dealt: WerewolfEvent = {
      type: 'Dealt',
      players,
      settings,
      roles: pinRoles(rng.shuffle(roles), dev?.pins),
    };
    const stances: WerewolfEvent[] = (dev?.stances ?? [])
      .filter(
        ({seat, stance}) =>
          Number.isInteger(seat) &&
          seat >= 1 &&
          seat <= players &&
          (stance === 'shield' || stance === 'spear'),
      )
      .map(({seat, stance}) => ({type: 'StanceSet', seat, stance}));
    return [dealt, ...stances, nightFalls(evolve(initial(), dealt), now, rng)];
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
  // Who still has a night move to make would say who has a role (F2): the host's 🔔 and ⏭️ stay all night.
  waitSecret: (state) => state.stage === 'night',
  skipAfter,
  // A seat that leaves is recorded (Q22), and the host may then take it out as a death (🚪 on the host's board).
  // A game ended early: its record shows every role and every finished night, as at the end (no winner: no outcome).
  reveal: (state) => ({
    ...state,
    stage: 'over',
    step: null,
    speeches: null,
    vote: null,
    tonight: null,
    election: null,
    badge: null,
  }),
  leave: (state, seat) => (state.stage === 'over' ? undefined : {type: 'left', seat}),
  remove: (state, seat) =>
    state.stage !== 'over' &&
    state.stage !== 'setup' &&
    departedOf(state).includes(seat) &&
    isLiving(state, seat)
      ? {type: 'remove', seat}
      : undefined,
  talk,
  // No parseText: every move is a button (the owner's live check, 2026-10-05) — typed text is table talk online. The
  // two moves no button may show are typed commands (P5).
  commands: ['boom', 'duel'],
  command,
  autoplay,
  // The roles a deal hands out at this count: the dev tools' 🎭 offers them (16).
  composition: (settings, players) => composition(settings, players) ?? undefined,
  // The owner's 矛盾 (16): dispatched by the dev tools only, as the system.
  stance: (state, seat, stance) =>
    state.stage === 'over' || state.stage === 'setup' ? undefined : {type: 'stance', seat, stance},
  stances: (state) => stancesOf(state),
  // 🔮 透視 (16): who holds what, for the owner's board in dev only.
  seatRoles: (state) =>
    state.roles.map((role, i) => ({seat: i + 1, role, out: state.alive[i] !== true})),
  secret: (event) =>
    event.type === 'Dealt' ||
    event.type === 'NightMove' ||
    event.type === 'WolvesDecided' ||
    event.type === 'DawnBroke' ||
    event.type === 'Aimed' ||
    event.type === 'VoteCast' ||
    event.type === 'RunPicked' ||
    event.type === 'WithdrawPicked' ||
    event.type === 'BadgePicked' ||
    (event.type === 'DefaultsApplied' && event.stage === 'night'),
  stats,
};
