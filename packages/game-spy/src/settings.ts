import type {Issue, Mode, SettingField, SettingsSpec} from '@boardless/engine';
import {z} from 'zod';
import {MAX_PLAYERS, MIN_PLAYERS, spiesFor, type RoleId} from './roles.js';

/**
 * The word list's categories (07 §3): the ids the bot's static list tags its pairs with (`@boardless/wordgen`'s
 * `CATEGORY_IDS` — the bot's tests check the two agree), in the menu's order. The words themselves are zh-TW only
 * (Q25); the names are in both languages.
 */
export const CATEGORIES = [
  'food',
  'drink',
  'produce',
  'snack',
  'animal',
  'home',
  'place',
  'transport',
  'job',
  'sport',
  'body',
  'school',
  'nature',
  'tech',
  'festival',
  'clothing',
] as const;
export type CategoryId = (typeof CATEGORIES)[number];

export const DIFFICULTIES = ['easy', 'medium', 'hard'] as const;
export type Difficulty = (typeof DIFFICULTIES)[number];

/** A custom theme is at most this many characters (P6b). */
export const THEME_MAX = 20;

/**
 * A table's 誰是臥底 settings (07 §3), edited in the host's ⚙️ menu. Every rule groups play differently is a setting
 * with a documented default (R9): the reveal, the end condition, the 白板's guess, a tied vote, the speaking order.
 */
export interface SpySettings {
  /** How many 臥底: 0 = by the count (07 §2: 1 at 4–6, 2 at 7–10, 3 at 11–12), or 1–3. */
  spies: 0 | 1 | 2 | 3;
  /** A 白板: one player with no word, on the spies' side. */
  blank: boolean;
  /** Who is voted out is told as 平民, 臥底 or 白板 (the common rule), or stays hidden until the end. */
  reveal: boolean;
  /**
   * When the spies' side wins: three players left with one of them in (`three`, the common rule — why four is the
   * fewest), or as many of them as civilians (`parity`).
   */
  endAt: 'three' | 'parity';
  /** The 白板, voted out, may guess the civilians' word: right, and the spies' side wins (07 §1's variant). */
  blankGuess: boolean;
  /** A tied vote: one PK — the tied describe again, the others vote again; tied again, nobody is out — or nobody. */
  exileTie: 'pk' | 'none';
  /** Who starts each round: a player at random (`random`), or the one after last round's first (`next`). */
  order: 'random' | 'next';
  /** The words' category: any, or one of {@link CATEGORIES}. */
  category: 'any' | CategoryId;
  /** How hard the pairs are: any, or one level. */
  difficulty: 'any' | Difficulty;
  /** Deadlines (Q14: a description 60 s, a vote 45 s): on by default online; in person the host's 🔔 and ⏭️. */
  timers: boolean;
  describeSeconds: number;
  voteSeconds: number;
  /** The 白板's guess. */
  guessSeconds: number;
  /**
   * A custom theme for the words (P6b, 07 §5.4: "用這次去京都的東西出題"), which the bot's local LLMs write pairs for —
   * in place of the category; null: the list's categories. The bot offers it only with its LLMs (`needs: 'llm'`).
   */
  theme: string | null;
}

export const DEFAULT_SETTINGS: SpySettings = {
  spies: 0,
  blank: false,
  reveal: true,
  endAt: 'three',
  blankGuess: false,
  exileTie: 'pk',
  order: 'random',
  category: 'any',
  difficulty: 'any',
  timers: false,
  // Q14: description 60 s, vote 45 s.
  describeSeconds: 60,
  voteSeconds: 45,
  guessSeconds: 60,
  theme: null,
};

/** A stage's deadline as stored: whole seconds from 10 s to an hour, or 0 — 不限時 (Q29). */
const seconds = (fallback: number) =>
  z.union([z.literal(0), z.number().int().min(10).max(3600)]).catch(fallback);

// `.catch` makes a value an older or newer build stored fall back to its default instead of breaking the table.
export const settingsSchema = z.object({
  spies: z
    .union([z.literal(0), z.literal(1), z.literal(2), z.literal(3)])
    .catch(DEFAULT_SETTINGS.spies),
  blank: z.boolean().catch(DEFAULT_SETTINGS.blank),
  reveal: z.boolean().catch(DEFAULT_SETTINGS.reveal),
  endAt: z.enum(['three', 'parity']).catch(DEFAULT_SETTINGS.endAt),
  blankGuess: z.boolean().catch(DEFAULT_SETTINGS.blankGuess),
  exileTie: z.enum(['pk', 'none']).catch(DEFAULT_SETTINGS.exileTie),
  order: z.enum(['random', 'next']).catch(DEFAULT_SETTINGS.order),
  category: z.enum(['any', ...CATEGORIES]).catch(DEFAULT_SETTINGS.category),
  difficulty: z.enum(['any', ...DIFFICULTIES]).catch(DEFAULT_SETTINGS.difficulty),
  timers: z.boolean().catch(DEFAULT_SETTINGS.timers),
  describeSeconds: seconds(DEFAULT_SETTINGS.describeSeconds),
  voteSeconds: seconds(DEFAULT_SETTINGS.voteSeconds),
  guessSeconds: seconds(DEFAULT_SETTINGS.guessSeconds),
  theme: z
    .string()
    .trim()
    .min(1)
    .refine((s) => [...s].length <= THEME_MAX)
    .nullable()
    .catch(DEFAULT_SETTINGS.theme),
});

/** How many 臥底 a table deals at this count. */
export function spiesOf(settings: SpySettings, players: number): number {
  return settings.spies === 0 ? spiesFor(players) : settings.spies;
}

/**
 * The roles a deal hands out at this count (07 §2): the civilians, the spies, the 白板 — or null when there is no
 * such deal (outside 4–12, or not more civilians than the spies' side: the game would be over before it began).
 */
export function composition(settings: SpySettings, players: number): RoleId[] | null {
  if (players < MIN_PLAYERS || players > MAX_PLAYERS) return null;
  const spies = spiesOf(settings, players);
  const blank = settings.blank ? 1 : 0;
  const civilians = players - spies - blank;
  if (civilians <= spies + blank) return null;
  return [
    ...Array<RoleId>(civilians).fill('civilian'),
    ...Array<RoleId>(spies).fill('spy'),
    ...(blank ? (['blank'] as const) : []),
  ];
}

/**
 * What keeps these settings from starting, explained rather than silently fixed: more civilians than the spies'
 * side; and the 白板's guess needs the reveal — the guess would tell who the 白板 was anyway. A count outside 4–12 isn't
 * one of them: the lobby says how many players the game needs.
 */
function validate(settings: SpySettings, players: number, _mode: Mode): Issue[] {
  if (players < MIN_PLAYERS || players > MAX_PLAYERS) return [];
  const issues: Issue[] = [];
  const spies = spiesOf(settings, players);
  const blank = settings.blank ? 1 : 0;
  if (players - spies - blank <= spies + blank) {
    issues.push({code: 'too_many_spies', params: {players, spies, blank}});
  }
  if (settings.blank && settings.blankGuess && !settings.reveal) {
    issues.push({code: 'guess_needs_reveal'});
  }
  return issues;
}

const timed = (s: SpySettings): boolean => s.timers;

/**
 * The host's settings: a tap moves one to its next value. What stands on the ⚙️ page and what one page down is `menu`
 * and the fields' groups. 題目 is a page of its own: the category a stepper (➖ / ➕ through the categories; its middle
 * button sets 隨機 and gives the category back), left out while a custom theme is set, which takes its place; 🎨 自訂主題
 * is typed by the host (P6b), and only offered by a bot with its local LLMs. A button carries its field's index, so a new
 * field goes at the end.
 */
const fields: SettingField<SpySettings>[] = [
  {key: 'spies', values: [0, 1, 2, 3], setup: true},
  {key: 'blank', values: [false, true], setup: true},
  {
    key: 'category',
    values: ['any', ...CATEGORIES],
    stepper: true,
    shown: (s) => s.theme === null,
    group: 'words',
    lead: true,
    setup: true,
  },
  {key: 'difficulty', values: ['any', ...DIFFICULTIES], setup: true},
  {key: 'reveal', values: [true, false], group: 'houserules'},
  {key: 'endAt', values: ['three', 'parity'], group: 'houserules'},
  {key: 'blankGuess', values: [false, true], shown: (s) => s.blank, group: 'houserules'},
  {key: 'exileTie', values: ['pk', 'none'], group: 'houserules'},
  {key: 'order', values: ['random', 'next'], group: 'houserules'},
  {key: 'timers', values: [false, true], group: 'timerset', lead: true},
  {
    key: 'describeSeconds',
    values: [0, 30, 45, 60, 90, 120],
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
    key: 'guessSeconds',
    values: [0, 30, 60, 90, 120],
    shown: (s) => s.timers && s.blank && s.blankGuess,
    group: 'timerset',
    stepper: true,
  },
  {
    key: 'theme',
    values: [],
    text: {max: THEME_MAX},
    needs: 'llm',
    group: 'words',
    lead: true,
    setup: true,
  },
];

export const spySettings: SettingsSpec<SpySettings> = {
  schema: settingsSchema,
  // In person people talk out loud and the host moves a slow table on; online every stage has a deadline.
  defaults: (_players: number, mode: Mode): SpySettings => ({
    ...DEFAULT_SETTINGS,
    timers: mode === 'online',
  }),
  validate,
  fields,
  menu: ['spies', 'blank', 'words', 'difficulty', 'timerset', 'houserules'],
};
