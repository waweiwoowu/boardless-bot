import fc from 'fast-check';
import {werewolfRules} from '../src/index.js';
import type {WerewolfSettings} from '../src/settings.js';

/** The random tables the property tests play: `properties.test.ts` on the rules, `card.test.ts` on the card. */

const settingsArb: fc.Arbitrary<WerewolfSettings> = fc.record({
  roles: fc.constantFrom<WerewolfSettings['roles']>('preset', 'custom'),
  wolves: fc.constantFrom<WerewolfSettings['wolves']>(0, 1, 2, 3, 4),
  seer: fc.boolean(),
  witch: fc.boolean(),
  hunter: fc.boolean(),
  guard: fc.boolean(),
  idiot: fc.boolean(),
  win: fc.constantFrom<WerewolfSettings['win']>('sides', 'all'),
  witchSelfSave: fc.constantFrom<WerewolfSettings['witchSelfSave']>(
    'first_night',
    'never',
    'always',
  ),
  witchSeesAfterSave: fc.boolean(),
  guardSaveClash: fc.constantFrom<WerewolfSettings['guardSaveClash']>('dies', 'survives'),
  lastWords: fc.constantFrom<WerewolfSettings['lastWords']>('first_night', 'always', 'never'),
  wolfSplit: fc.constantFrom<WerewolfSettings['wolfSplit']>('plurality', 'agree'),
  exileTie: fc.constantFrom<WerewolfSettings['exileTie']>('pk', 'none'),
  idiotImmune: fc.boolean(),
  deadSeeAll: fc.boolean(),
  decoys: fc.boolean(),
  nightMin: fc.constantFrom(0, 20, 30, 45),
  timers: fc.boolean(),
  nightSeconds: fc.constantFrom(0, 30, 60, 90, 120),
  speechSeconds: fc.constantFrom(0, 60, 90, 120, 180),
  voteSeconds: fc.constantFrom(0, 30, 45, 60, 90),
  lastWordsSeconds: fc.constantFrom(30, 60, 90),
  sheriff: fc.boolean(),
  boom: fc.boolean(),
  campaignBoom: fc.constantFrom<WerewolfSettings['campaignBoom']>('lost', 'next_day'),
  knight: fc.boolean(),
  wolfKing: fc.boolean(),
  whiteWolf: fc.boolean(),
  selfVote: fc.boolean(),
  // The two-part night (Q27): played whenever decoys are on too.
  twoPart: fc.boolean(),
});

/** A count and settings the game accepts: a custom pick that can't be dealt falls back to the preset. */
export const gameArb = fc
  .record({
    players: fc.integer({min: 6, max: 12}),
    settings: settingsArb,
    seed: fc.string({minLength: 1, maxLength: 24}),
  })
  .map((g) =>
    werewolfRules.settings.validate(g.settings, g.players, 'in_person').length > 0
      ? {...g, settings: {...g.settings, roles: 'preset' as const}}
      : g,
  );
