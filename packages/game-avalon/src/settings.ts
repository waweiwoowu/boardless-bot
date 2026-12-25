import type {Issue, Mode, SettingField, SettingsSpec} from '@boardless/engine';
import {z} from 'zod';
import {evilCount, goodCount, supported, type RoleId} from './roles.js';

/**
 * A table's Avalon settings (05 §4), edited in the host's ⚙️ menu. The roles are a **choice**, not a list: which
 * roles play is worked out from it and the player count when the game starts, so the settings stay right however
 * many people join.
 */
export interface AvalonSettings {
  /** `preset`: the community-standard setup for the count (05 §2); `basic` (基本版): Merlin and the Assassin only; `custom` (自訂): the toggles below. */
  roles: 'preset' | 'basic' | 'custom';
  /** 自訂 only: Merlin, always with the Assassin (the official pairing), and each optional role. */
  merlin: boolean;
  percival: boolean;
  morgana: boolean;
  mordred: boolean;
  oberon: boolean;
  /** `bot`: each role card says what the role knows (D8, the default); `script`: the host reads the eyes-closed script. */
  knowledge: 'bot' | 'script';
  /** The fifth rejected team of a round: evil wins (official, D9), or the fifth team goes without a vote. */
  fifthRejection: 'evil_wins' | 'auto_approve';
  firstLeader: 'random' | 'seat1';
  /** A vote can change until the last one is in, or is final on the tap. */
  voteChanges: 'until_last' | 'locked';
  /** The Lady of the Lake (05 §1): used after quests 2–4. Off by default; suggested from 7 players. */
  lady: boolean;
  /**
   * Deadlines on every stage (05 §4, Q14): on by default online; off in person, where the host's 🔔 and ⏭️ move a
   * slow table on. Each stage's own, in seconds, below.
   */
  timers: boolean;
  teamSeconds: number;
  voteSeconds: number;
  questSeconds: number;
  ladySeconds: number;
  assassinSeconds: number;
  /**
   * A house rule the friends asked for (2026-10-04): during the vote the leader may take the team back and pick again,
   * once per turn. Not in the official rules, so a setting; on by default for the table that asked.
   */
  withdraw: boolean;
}

export const DEFAULT_SETTINGS: AvalonSettings = {
  roles: 'preset',
  merlin: true,
  percival: true,
  morgana: true,
  mordred: false,
  oberon: false,
  knowledge: 'bot',
  fifthRejection: 'evil_wins',
  firstLeader: 'random',
  voteChanges: 'until_last',
  lady: false,
  timers: false,
  // Q14: propose 120 s, vote 90 s, quest 60 s; the Lady 90 s and the assassination 180 s (05 §4).
  teamSeconds: 120,
  voteSeconds: 90,
  questSeconds: 60,
  ladySeconds: 90,
  assassinSeconds: 180,
  withdraw: true,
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
  roles: z.enum(['preset', 'basic', 'custom']).catch(DEFAULT_SETTINGS.roles),
  merlin: z.boolean().catch(DEFAULT_SETTINGS.merlin),
  percival: z.boolean().catch(DEFAULT_SETTINGS.percival),
  morgana: z.boolean().catch(DEFAULT_SETTINGS.morgana),
  mordred: z.boolean().catch(DEFAULT_SETTINGS.mordred),
  oberon: z.boolean().catch(DEFAULT_SETTINGS.oberon),
  knowledge: z.enum(['bot', 'script']).catch(DEFAULT_SETTINGS.knowledge),
  fifthRejection: z.enum(['evil_wins', 'auto_approve']).catch(DEFAULT_SETTINGS.fifthRejection),
  firstLeader: z.enum(['random', 'seat1']).catch(DEFAULT_SETTINGS.firstLeader),
  voteChanges: z.enum(['until_last', 'locked']).catch(DEFAULT_SETTINGS.voteChanges),
  lady: z.boolean().catch(DEFAULT_SETTINGS.lady),
  timers: z.boolean().catch(DEFAULT_SETTINGS.timers),
  teamSeconds: seconds(DEFAULT_SETTINGS.teamSeconds),
  voteSeconds: seconds(DEFAULT_SETTINGS.voteSeconds),
  questSeconds: seconds(DEFAULT_SETTINGS.questSeconds),
  ladySeconds: seconds(DEFAULT_SETTINGS.ladySeconds),
  assassinSeconds: seconds(DEFAULT_SETTINGS.assassinSeconds),
  withdraw: z.boolean().catch(DEFAULT_SETTINGS.withdraw),
});

/** The standard setups (05 §2): Merlin, Percival and Morgana always; Oberon, a Minion, Mordred as the count grows. */
const PRESETS: Readonly<Record<number, readonly RoleId[]>> = {
  5: ['merlin', 'percival', 'servant', 'assassin', 'morgana'],
  6: ['merlin', 'percival', 'servant', 'servant', 'assassin', 'morgana'],
  7: ['merlin', 'percival', 'servant', 'servant', 'assassin', 'morgana', 'oberon'],
  8: ['merlin', 'percival', 'servant', 'servant', 'servant', 'assassin', 'morgana', 'minion'],
  9: [
    'merlin',
    'percival',
    'servant',
    'servant',
    'servant',
    'servant',
    'assassin',
    'morgana',
    'mordred',
  ],
  10: [
    'merlin',
    'percival',
    'servant',
    'servant',
    'servant',
    'servant',
    'assassin',
    'morgana',
    'mordred',
    'oberon',
  ],
};

/** The special roles a setting asks for, by team (Merlin brings the Assassin). */
function specials(s: AvalonSettings): {good: RoleId[]; evil: RoleId[]} {
  if (s.roles === 'basic') return {good: ['merlin'], evil: ['assassin']};
  const good: RoleId[] = [];
  const evil: RoleId[] = [];
  if (s.merlin) {
    good.push('merlin');
    evil.push('assassin');
  }
  if (s.percival) good.push('percival');
  if (s.morgana) evil.push('morgana');
  if (s.mordred) evil.push('mordred');
  if (s.oberon) evil.push('oberon');
  return {good, evil};
}

/**
 * The roles in play for this many players, good first: the preset, 基本版, or the host's pick filled up with Loyal
 * Servants and Minions. Null when there is no such setup (outside 5–10, or a custom pick that doesn't fit).
 */
export function composition(settings: AvalonSettings, players: number): RoleId[] | null {
  if (!supported(players)) return null;
  if (settings.roles === 'preset') return [...PRESETS[players]!];
  const {good, evil} = specials(settings);
  const goods = goodCount(players);
  const evils = evilCount(players);
  if (good.length > goods || evil.length > evils) return null;
  return [
    ...good,
    ...Array<RoleId>(goods - good.length).fill('servant'),
    ...evil,
    ...Array<RoleId>(evils - evil.length).fill('minion'),
  ];
}

/**
 * What keeps these settings from starting (05 §3 "Validation"), explained rather than silently fixed. A count
 * outside 5–10 isn't one of them: the lobby already says how many players the game needs.
 */
function validate(settings: AvalonSettings, players: number, mode: Mode): Issue[] {
  const issues: Issue[] = [];
  // The eyes-closed ritual needs everyone around one table (04 §6): online, only the bot can tell.
  if (settings.knowledge === 'script' && mode === 'online') issues.push({code: 'script_in_person'});
  if (settings.roles !== 'custom') return issues;
  if (settings.percival && !settings.merlin) issues.push({code: 'percival_needs_merlin'});
  if (supported(players)) {
    const {good, evil} = specials(settings);
    if (evil.length > evilCount(players)) {
      issues.push({
        code: 'too_many_evil',
        params: {players, evil: evilCount(players), specials: evil.length},
      });
    }
    if (good.length > goodCount(players)) {
      issues.push({
        code: 'too_many_good',
        params: {players, good: goodCount(players), specials: good.length},
      });
    }
  }
  return issues;
}

const custom = (s: AvalonSettings): boolean => s.roles === 'custom';
const timed = (s: AvalonSettings): boolean => s.timers;

/**
 * The host's settings: a tap moves one to its next value. What stands on the ⚙️ page and what one page down is `menu`
 * and the fields' groups: 🎭 the roles (the toggles under 自訂 only), ⏱️ the timers, 📜 the rarer rules. A button carries
 * its field's index, so a new field goes at the end: a menu still on screen after a deploy keeps pointing at the same
 * fields.
 */
const fields: SettingField<AvalonSettings>[] = [
  {key: 'roles', values: ['preset', 'basic', 'custom'], group: 'roleset', lead: true, setup: true},
  {key: 'merlin', values: [true, false], shown: custom, group: 'roleset', setup: true},
  {key: 'percival', values: [true, false], shown: custom, group: 'roleset', setup: true},
  {key: 'morgana', values: [true, false], shown: custom, group: 'roleset', setup: true},
  {key: 'mordred', values: [true, false], shown: custom, group: 'roleset', setup: true},
  {key: 'oberon', values: [true, false], shown: custom, group: 'roleset', setup: true},
  {key: 'knowledge', values: ['bot', 'script'], group: 'houserules'},
  {key: 'fifthRejection', values: ['evil_wins', 'auto_approve'], group: 'houserules'},
  {key: 'firstLeader', values: ['random', 'seat1']},
  {key: 'voteChanges', values: ['until_last', 'locked']},
  {key: 'lady', values: [false, true]},
  {key: 'timers', values: [false, true], group: 'timerset', lead: true},
  // Each stage's deadline, shown while the timers are on.
  // Steppers since the two-account live check (Q29): ➖ / ➕, and 0 = 不限時 for that stage alone. Every earlier
  // value is still in its list, so a stored one keeps its place.
  {
    key: 'teamSeconds',
    values: [0, 30, 45, 60, 90, 120, 180, 240, 300, 600],
    shown: timed,
    group: 'timerset',
    stepper: true,
  },
  {
    key: 'voteSeconds',
    values: [0, 15, 30, 45, 60, 90, 120, 180],
    shown: timed,
    group: 'timerset',
    stepper: true,
  },
  {
    key: 'questSeconds',
    values: [0, 15, 30, 45, 60, 90, 120],
    shown: timed,
    group: 'timerset',
    stepper: true,
  },
  // Shown whenever the timers are: with the Lady off the row was missing where a host looks for it (the live check).
  {
    key: 'ladySeconds',
    values: [0, 30, 45, 60, 90, 120, 180, 300],
    shown: timed,
    group: 'timerset',
    stepper: true,
  },
  {
    key: 'assassinSeconds',
    values: [0, 60, 120, 180, 300, 600, 900],
    shown: timed,
    group: 'timerset',
    stepper: true,
  },
  {key: 'withdraw', values: [true, false], group: 'houserules'},
];

export const avalonSettings: SettingsSpec<AvalonSettings> = {
  schema: settingsSchema,
  // Online the stages have deadlines (04 §6); in person the host's 🔔 and ⏭️ do the job. The bot tells each role
  // what it knows either way (online it is the only way).
  defaults: (_players: number, mode: Mode): AvalonSettings => ({
    ...DEFAULT_SETTINGS,
    timers: mode === 'online',
  }),
  validate,
  fields,
  menu: ['roleset', 'lady', 'voteChanges', 'timerset', 'firstLeader', 'houserules'],
};
