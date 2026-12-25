import type {Issue, Mode, SettingField, SettingsSpec} from '@boardless/engine';
import {z} from 'zod';
import {
  GODS,
  PRESETS,
  presetWolves,
  SPECIAL_WOLVES,
  supported,
  type GodId,
  type RoleId,
  type SpecialWolfId,
} from './roles.js';

/**
 * A table's 狼人殺 settings (06 §2, §3), edited in the host's ⚙️ menu. Like Avalon's, the roles are a **choice**: which
 * roles play is worked out from it and the player count at the start. Every rule groups disagree about is a setting
 * with a documented default (R-G1) — the defaults the owner accepted (Q6), to be revisited after the first playtest.
 */
export interface WerewolfSettings {
  /** `preset`: the standard setup for the count (06 §2); `custom` (自訂): the gods below and the wolves. */
  roles: 'preset' | 'custom';
  /** 自訂: how many werewolves — 0 = as many as the preset deals at this count — the special ones included. */
  wolves: 0 | 1 | 2 | 3 | 4;
  /** 自訂: each god in or out (one of each at most); the rest are villagers. */
  seer: boolean;
  witch: boolean;
  hunter: boolean;
  guard: boolean;
  idiot: boolean;
  /** 屠邊: the wolves win once every god or every villager is dead; 屠城: once every good player is. */
  win: 'sides' | 'all';
  /** When the witch may save herself: the first night only (the default), never, or always. */
  witchSelfSave: 'first_night' | 'never' | 'always';
  /** Whether the witch still learns the wolves' target once her antidote is gone. */
  witchSeesAfterSave: boolean;
  /** 同守同救: the wolves' target both guarded and saved dies (the default) or survives. */
  guardSaveClash: 'dies' | 'survives';
  /** Last words for night deaths: the first night only (the default), always, or never. The exiled always speak. */
  lastWords: 'first_night' | 'always' | 'never';
  /** The wolves disagree: the target with the most of their picks (a tie: no kill), or no kill unless they agree. */
  wolfSplit: 'plurality' | 'agree';
  /** An exile vote tied: one PK round (then nobody), or nobody at once. */
  exileTie: 'pk' | 'none';
  /** A revealed idiot can't be exiled again (the default), or can. */
  idiotImmune: boolean;
  /** 上帝視角: the dead see every role (in their 👁). Off in person — a neighbour could look — on online. */
  deadSeeAll: boolean;
  /** Everyone alive gets the same night prompt (06 §9), so nobody's role shows by who is busy: on in person. */
  decoys: boolean;
  /** The shortest night in seconds, plus a few at random (06 §4): no timing tells in person. 0 = none (online). */
  nightMin: number;
  /** Deadlines (Q14): on by default online; in person the host's 🔔 and ⏭️ move a slow table on. */
  timers: boolean;
  nightSeconds: number;
  speechSeconds: number;
  voteSeconds: number;
  /** A dead player's last words, and the moment to use an ability (the hunter's shot). */
  lastWordsSeconds: number;
  /**
   * 警長 (P5, 06 §5): an election on the first day, before the night's deaths are told; the sheriff's exile vote
   * counts 1.5, they choose where the day's speeches start and speak last, and pass or tear the badge when they die.
   */
  sheriff: boolean;
  /** 自爆 (P5): a werewolf may self-destruct by day (`/boom`) — dying at once, without last words; night falls. */
  boom: boolean;
  /**
   * A werewolf self-destructs during the sheriff election: the badge is lost (the default, the official rule), or the
   * election waits for the next day (a second self-destruct loses it).
   */
  campaignBoom: 'lost' | 'next_day';
  /** 自訂: the knight (a god), and the special werewolves — each in place of a plain one. */
  knight: boolean;
  wolfKing: boolean;
  whiteWolf: boolean;
  /**
   * A voter may vote for themselves in the exile vote and its PK (the default, as P4 played it), or not: the table's
   * custom decides (Q24, 2026-10-06).
   */
  selfVote: boolean;
  /**
   * 🌙 夜晚兩段 (the two-account live check, Q27): with decoys, the night has two parts for everyone — each living player's
   * pick (the witch's a suspect like a villager's), then, once the wolves have decided, two questions each: the
   * witch's antidote and poison, a guess for anyone else. So the witch is never the one with nothing to do. On by
   * default in person; a deal without it plays as before.
   */
  twoPart: boolean;
}

export const DEFAULT_SETTINGS: WerewolfSettings = {
  roles: 'preset',
  wolves: 0,
  seer: true,
  witch: true,
  hunter: true,
  guard: false,
  idiot: false,
  win: 'sides',
  witchSelfSave: 'first_night',
  witchSeesAfterSave: false,
  guardSaveClash: 'dies',
  lastWords: 'first_night',
  wolfSplit: 'plurality',
  exileTie: 'pk',
  idiotImmune: true,
  deadSeeAll: false,
  decoys: true,
  nightMin: 20,
  timers: false,
  // Q14: night 60 s, speech 90 s, vote 45 s, last words 60 s.
  nightSeconds: 60,
  speechSeconds: 90,
  voteSeconds: 45,
  lastWordsSeconds: 60,
  // 06 §3: the sheriff and self-destruct are on once P5 ships.
  sheriff: true,
  boom: true,
  campaignBoom: 'lost',
  knight: false,
  wolfKing: false,
  whiteWolf: false,
  selfVote: true,
  twoPart: false,
};

/**
 * A stage's deadline as stored: whole seconds from 10 s to an hour, or 0 — 不限時, no deadline for that stage (Q29). A
 * value from another build falls back.
 */
const seconds = (fallback: number) =>
  z.union([z.literal(0), z.number().int().min(10).max(3600)]).catch(fallback);

// `.catch` makes a value an older or newer build stored (or a hand-edited one) fall back to its default instead of
// breaking the table.
export const settingsSchema = z.object({
  roles: z.enum(['preset', 'custom']).catch(DEFAULT_SETTINGS.roles),
  wolves: z
    .union([z.literal(0), z.literal(1), z.literal(2), z.literal(3), z.literal(4)])
    .catch(DEFAULT_SETTINGS.wolves),
  seer: z.boolean().catch(DEFAULT_SETTINGS.seer),
  witch: z.boolean().catch(DEFAULT_SETTINGS.witch),
  hunter: z.boolean().catch(DEFAULT_SETTINGS.hunter),
  guard: z.boolean().catch(DEFAULT_SETTINGS.guard),
  idiot: z.boolean().catch(DEFAULT_SETTINGS.idiot),
  win: z.enum(['sides', 'all']).catch(DEFAULT_SETTINGS.win),
  witchSelfSave: z.enum(['first_night', 'never', 'always']).catch(DEFAULT_SETTINGS.witchSelfSave),
  witchSeesAfterSave: z.boolean().catch(DEFAULT_SETTINGS.witchSeesAfterSave),
  guardSaveClash: z.enum(['dies', 'survives']).catch(DEFAULT_SETTINGS.guardSaveClash),
  lastWords: z.enum(['first_night', 'always', 'never']).catch(DEFAULT_SETTINGS.lastWords),
  wolfSplit: z.enum(['plurality', 'agree']).catch(DEFAULT_SETTINGS.wolfSplit),
  exileTie: z.enum(['pk', 'none']).catch(DEFAULT_SETTINGS.exileTie),
  idiotImmune: z.boolean().catch(DEFAULT_SETTINGS.idiotImmune),
  deadSeeAll: z.boolean().catch(DEFAULT_SETTINGS.deadSeeAll),
  decoys: z.boolean().catch(DEFAULT_SETTINGS.decoys),
  nightMin: z.number().int().min(0).max(120).catch(DEFAULT_SETTINGS.nightMin),
  timers: z.boolean().catch(DEFAULT_SETTINGS.timers),
  nightSeconds: seconds(DEFAULT_SETTINGS.nightSeconds),
  speechSeconds: seconds(DEFAULT_SETTINGS.speechSeconds),
  voteSeconds: seconds(DEFAULT_SETTINGS.voteSeconds),
  lastWordsSeconds: seconds(DEFAULT_SETTINGS.lastWordsSeconds),
  sheriff: z.boolean().catch(DEFAULT_SETTINGS.sheriff),
  boom: z.boolean().catch(DEFAULT_SETTINGS.boom),
  campaignBoom: z.enum(['lost', 'next_day']).catch(DEFAULT_SETTINGS.campaignBoom),
  knight: z.boolean().catch(DEFAULT_SETTINGS.knight),
  wolfKing: z.boolean().catch(DEFAULT_SETTINGS.wolfKing),
  whiteWolf: z.boolean().catch(DEFAULT_SETTINGS.whiteWolf),
  selfVote: z.boolean().catch(DEFAULT_SETTINGS.selfVote),
  twoPart: z.boolean().catch(DEFAULT_SETTINGS.twoPart),
});

/** The gods a setting asks for, in the game's order. */
export function godsOf(settings: WerewolfSettings, players: number): GodId[] {
  if (settings.roles === 'preset') return [...(PRESETS[players]?.gods ?? [])];
  return GODS.filter((g) => settings[g]);
}

/** The special werewolves a setting deals (自訂 only), each in place of a plain one. */
export function specialsOf(settings: WerewolfSettings): SpecialWolfId[] {
  if (settings.roles === 'preset') return [];
  return SPECIAL_WOLVES.filter((w) => settings[w]);
}

/** How many werewolves a setting deals at this count, the special ones included. */
export function wolvesOf(settings: WerewolfSettings, players: number): number {
  if (settings.roles === 'preset') return PRESETS[players]?.wolves ?? presetWolves(players);
  return settings.wolves === 0 ? presetWolves(players) : settings.wolves;
}

/**
 * The roles in play for this many players, gods first, then the villagers, then the wolves (the special ones last):
 * the preset, or the host's pick filled up with villagers. Null when there is no such setup (outside 6–12, or a pick
 * that doesn't fit).
 */
export function composition(settings: WerewolfSettings, players: number): RoleId[] | null {
  if (!supported(players)) return null;
  const gods = godsOf(settings, players);
  const wolves = wolvesOf(settings, players);
  const specials = specialsOf(settings);
  if (wolves < 1 || wolves * 2 >= players || wolves + gods.length > players) return null;
  if (specials.length > wolves) return null;
  return [
    ...gods,
    ...Array<RoleId>(players - wolves - gods.length).fill('villager'),
    ...Array<RoleId>(wolves - specials.length).fill('wolf'),
    ...specials,
  ];
}

/**
 * What keeps these settings from starting (06 §2: at least one wolf, fewer wolves than half the table, one of each god
 * at most), explained rather than silently fixed. 屠邊 needs a god and a villager in play, or it would be over before
 * it began. A count outside 6–12 isn't one of them: the lobby says how many players the game needs.
 */
function validate(settings: WerewolfSettings, players: number, _mode: Mode): Issue[] {
  if (settings.roles !== 'custom' || !supported(players)) return [];
  const issues: Issue[] = [];
  const wolves = wolvesOf(settings, players);
  const gods = godsOf(settings, players).length;
  if (wolves * 2 >= players) {
    issues.push({code: 'too_many_wolves', params: {players, wolves}});
    return issues;
  }
  if (wolves + gods > players) {
    issues.push({code: 'too_many_roles', params: {players, wolves, gods}});
    return issues;
  }
  const specials = specialsOf(settings).length;
  if (specials > wolves) issues.push({code: 'too_few_wolves', params: {wolves, specials}});
  if (settings.win === 'sides') {
    if (gods === 0) issues.push({code: 'sides_needs_god'});
    if (players - wolves - gods < 1) issues.push({code: 'sides_needs_villager'});
  }
  return issues;
}

const custom = (s: WerewolfSettings): boolean => s.roles === 'custom';
const timed = (s: WerewolfSettings): boolean => s.timers;
const campaignBooms = (s: WerewolfSettings): boolean => s.sheriff && s.boom;

/**
 * The host's settings: a tap moves one to its next value. What stands on the ⚙️ page and what one page down is `menu`
 * and the fields' groups: 🎭 the roles (the picks under 自訂 only), ⏱️ the timers, 🌙 the night, 📜 the rarer rules. A
 * button carries its field's index, so a new field goes at the end: a menu still on screen after a deploy keeps pointing
 * at the same fields.
 */
const fields: SettingField<WerewolfSettings>[] = [
  {key: 'roles', values: ['preset', 'custom'], group: 'roleset', lead: true, setup: true},
  {key: 'wolves', values: [0, 1, 2, 3, 4], shown: custom, group: 'roleset', setup: true},
  {key: 'seer', values: [true, false], shown: custom, group: 'roleset', setup: true},
  {key: 'witch', values: [true, false], shown: custom, group: 'roleset', setup: true},
  {key: 'hunter', values: [true, false], shown: custom, group: 'roleset', setup: true},
  {key: 'guard', values: [true, false], shown: custom, group: 'roleset', setup: true},
  {key: 'idiot', values: [true, false], shown: custom, group: 'roleset', setup: true},
  {key: 'win', values: ['sides', 'all'], group: 'houserules'},
  {key: 'witchSelfSave', values: ['first_night', 'never', 'always'], group: 'houserules'},
  {key: 'witchSeesAfterSave', values: [false, true], group: 'houserules'},
  {key: 'guardSaveClash', values: ['dies', 'survives'], group: 'houserules'},
  {key: 'lastWords', values: ['first_night', 'always', 'never'], group: 'houserules'},
  {key: 'wolfSplit', values: ['plurality', 'agree'], group: 'houserules'},
  {key: 'exileTie', values: ['pk', 'none'], group: 'houserules'},
  {key: 'idiotImmune', values: [true, false], group: 'houserules'},
  {key: 'deadSeeAll', values: [false, true]},
  {key: 'decoys', values: [true, false], group: 'night'},
  {key: 'nightMin', values: [0, 10, 20, 30, 45, 60, 90], stepper: true, group: 'night'},
  {key: 'timers', values: [false, true], group: 'timerset', lead: true},
  // Steppers since the two-account live check (Q29): ➖ / ➕, and 0 = 不限時 for that stage alone. Every earlier
  // value is still in its list, so a stored one keeps its place.
  {
    key: 'nightSeconds',
    values: [0, 30, 45, 60, 90, 120, 180],
    shown: timed,
    group: 'timerset',
    stepper: true,
  },
  {
    key: 'speechSeconds',
    values: [0, 30, 45, 60, 90, 120, 180, 240],
    shown: timed,
    group: 'timerset',
    stepper: true,
  },
  {
    key: 'voteSeconds',
    values: [0, 15, 30, 45, 60, 90],
    shown: timed,
    group: 'timerset',
    stepper: true,
  },
  {
    key: 'lastWordsSeconds',
    values: [0, 30, 45, 60, 90, 120],
    shown: timed,
    group: 'timerset',
    stepper: true,
  },
  // P5: the sheriff, self-destruct, and the advanced roles under 自訂.
  {key: 'sheriff', values: [true, false]},
  {key: 'boom', values: [true, false], group: 'houserules'},
  {key: 'campaignBoom', values: ['lost', 'next_day'], shown: campaignBooms, group: 'houserules'},
  {key: 'knight', values: [false, true], shown: custom, group: 'roleset', setup: true},
  {key: 'wolfKing', values: [false, true], shown: custom, group: 'roleset', setup: true},
  {key: 'whiteWolf', values: [false, true], shown: custom, group: 'roleset', setup: true},
  // The review before P6 (Q24): whether a voter may vote for themselves, the table's custom.
  {key: 'selfVote', values: [true, false], group: 'houserules'},
  // The two-account live check (Q27): the two-part night, where everyone taps alike (with decoys only).
  {key: 'twoPart', values: [true, false], shown: (s) => s.decoys, group: 'night'},
];

export const werewolfSettings: SettingsSpec<WerewolfSettings> = {
  schema: settingsSchema,
  // In person: everyone gets a night prompt, the night lasts a little, the dead see only their own role, and the host's
  // 🔔 and ⏭️ move a slow table on. Online: deadlines, no decoys (nobody can look over a shoulder), 上帝視角 (06 §3).
  defaults: (_players: number, mode: Mode): WerewolfSettings => ({
    ...DEFAULT_SETTINGS,
    timers: mode === 'online',
    decoys: mode === 'in_person',
    nightMin: mode === 'in_person' ? DEFAULT_SETTINGS.nightMin : 0,
    deadSeeAll: mode === 'online',
    twoPart: mode === 'in_person',
  }),
  validate,
  fields,
  menu: ['roleset', 'sheriff', 'deadSeeAll', 'timerset', 'night', 'houserules'],
};
