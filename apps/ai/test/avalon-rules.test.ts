import {deriveRng, type Seat} from '@boardless/engine';
import {teamSizes, type AvalonView, type RoleId} from '@boardless/game-avalon';
import {describe, expect, it} from 'vitest';
import {beliefOf, choose, merlinOdds, seatsIn} from '../src/games/avalon/belief.js';
import {
  cardFor,
  ladyFor,
  merlinGuess,
  teamFor,
  voteFor,
  type Mind,
} from '../src/games/avalon/rules.js';

// 阿瓦隆 by rules (N8, avalon.steady): who may be evil, from what a seat knows and the table saw, and the moves made of
// it. Views written by hand; whole games are in arena-smoke.test.ts.

const FIVE: RoleId[] = ['merlin', 'percival', 'servant', 'assassin', 'morgana'];
const SEVEN: RoleId[] = [
  'merlin',
  'percival',
  'servant',
  'servant',
  'assassin',
  'morgana',
  'oberon',
];

/** A seat's view in the first quest's team stage, before anything happened. */
function viewOf(players: number, role: RoleId, over: Partial<AvalonView> = {}): AvalonView {
  const evil = ['assassin', 'morgana', 'mordred', 'oberon', 'minion'].includes(role);
  return {
    players,
    stage: 'team',
    round: 1,
    attempt: 1,
    leader: 1,
    sizes: [...teamSizes(players)],
    twoFails: players >= 7 ? 4 : null,
    inPlay: players === 5 ? FIVE : SEVEN,
    knowledge: 'full',
    fifthRejection: 'evil_wins',
    voteChanges: false,
    team: [],
    voted: [],
    played: [],
    proposals: [],
    quests: [],
    assassination: null,
    winner: null,
    reason: null,
    roles: null,
    me: 1,
    myRole: role,
    myTeam: evil ? 'evil' : 'good',
    seenEvil: null,
    merlinCandidates: null,
    evilTeam: null,
    myVote: null,
    draft: null,
    target: null,
    lady: null,
    lapses: [],
    withdrawn: false,
    withdrawals: [],
    departed: [],
    assassin: null,
    ...over,
  } as AvalonView;
}

/** A proposal voted through, everyone approving but these. */
const sent = (
  round: number,
  leader: Seat,
  team: Seat[],
  against: Seat[] = [],
  players = 5,
): AvalonView['proposals'][number] => ({
  round,
  attempt: 1,
  leader,
  team,
  votes: Array.from({length: players}, (_, i) => !against.includes(i + 1)),
  approved: true,
  auto: false,
});

const mind = (view: AvalonView, over: Partial<Mind> = {}): Mind => ({
  view,
  me: view.me!,
  read: {},
  rng: deriveRng('t', 'rules'),
  ...over,
});

/** The share of 200 draws that say yes. */
const share = (play: (m: Mind) => boolean, view: AvalonView): number =>
  Array.from({length: 200}, (_, i) => play(mind(view, {rng: deriveRng('t', `n${i}`)}))).filter(
    Boolean,
  ).length / 200;

describe('who may be evil (belief.ts)', () => {
  it('counts every evil team its knowledge allows, each seat’s chance adding up to the evil players', () => {
    expect(choose(10, 4)).toHaveLength(210);
    expect(seatsIn(0b10110)).toEqual([2, 3, 5]);
    const servant = beliefOf(viewOf(5, 'servant'), 1);
    expect(servant.worlds).toHaveLength(6); // two of the four others
    expect(servant.evil(1)).toBe(0);
    for (const seat of [2, 3, 4, 5]) expect(servant.evil(seat)).toBeCloseTo(0.5);
    expect(servant.clean([1, 2])).toBeCloseTo(0.5);
    expect(servant.clean([2, 3])).toBeCloseTo(1 / 6);
  });

  it('knows what the role does: Merlin’s evil players, Percival’s two, a partner, the Lady’s answer', () => {
    // Merlin sees all but Mordred: whoever is left is someone else.
    const merlin = beliefOf(viewOf(7, 'merlin', {seenEvil: [3, 5]}), 1);
    expect([merlin.evil(3), merlin.evil(5)]).toEqual([1, 1]);
    expect(merlin.evil(2)).toBeCloseTo(0.25);
    // Percival: one of the two is Morgana.
    const percival = beliefOf(viewOf(5, 'percival', {merlinCandidates: [2, 4]}), 1);
    expect(percival.evil(2)).toBeCloseTo(0.5);
    expect(percival.clean([2, 4])).toBe(0);
    // Without Morgana he sees Merlin alone, who is good.
    expect(beliefOf(viewOf(5, 'percival', {merlinCandidates: [2]}), 1).evil(2)).toBe(0);
    // An evil seat knows itself and its partners.
    const evil = beliefOf(viewOf(7, 'assassin', {seenEvil: [6]}), 1);
    expect([evil.evil(1), evil.evil(6)]).toEqual([1, 1]);
    const lady = {
      holder: 3,
      holders: [1, 3],
      uses: [],
      pick: null,
      findings: [{round: 2, holder: 1, target: 3, team: 'evil' as const}],
    };
    expect(beliefOf(viewOf(5, 'servant', {lady}), 1).evil(3)).toBe(1);
  });

  it('reads the quests: a Fail means evil on the team, two Fails two of them, a Success clears a little', () => {
    const failed = viewOf(5, 'servant', {
      round: 2,
      proposals: [sent(1, 2, [2, 3])],
      quests: [{round: 1, team: [2, 3], fails: 1, success: false}],
    });
    const b = beliefOf(failed, 1);
    expect(b.clean([2, 3])).toBe(0);
    expect(b.evil(2)).toBeGreaterThan(b.evil(4));
    const both = beliefOf(
      {...failed, quests: [{round: 1, team: [2, 3], fails: 2, success: false}]},
      1,
    );
    expect([both.evil(2), both.evil(3), both.evil(4)]).toEqual([1, 1, 0]);
    const won = beliefOf(
      {...failed, quests: [{round: 1, team: [2, 3], fails: 0, success: true}]},
      1,
    );
    expect(won.evil(2)).toBeLessThan(0.5);
    expect(won.evil(4)).toBeGreaterThan(0.5);
  });

  it('weighs the votes and the talk a little, and a servant’s chair forgets what the role knows', () => {
    const view = viewOf(5, 'servant', {
      round: 2,
      proposals: [sent(1, 2, [2, 3], [4])],
      quests: [{round: 1, team: [2, 3], fails: 1, success: false}],
    });
    const b = beliefOf(view, 1);
    expect(b.evil(5)).toBeGreaterThan(b.evil(4)); // 4 turned the failed team down
    const read = beliefOf(view, 1, {read: {suspect: 4, trust: 5}});
    expect(read.evil(4)).toBeGreaterThan(b.evil(4));
    expect(read.evil(5)).toBeLessThan(b.evil(5));
    const merlin = {...view, myRole: 'merlin' as const, seenEvil: [2, 4]};
    const servant = beliefOf(merlin, 1, {as: 'servant'});
    for (const seat of [2, 3, 4, 5]) expect(servant.evil(seat)).toBeCloseTo(b.evil(seat));
  });

  it('finds the seat that voted as if it knew: Merlin, for the Assassin', () => {
    const view = viewOf(5, 'assassin', {
      evilTeam: [1, 5],
      proposals: [sent(1, 2, [2, 5], [4]), sent(2, 4, [2, 3, 4]), sent(3, 3, [3, 5], [4])],
    });
    const odds = merlinOdds(view, [1, 5]);
    expect([...odds.keys()]).toEqual([2, 3, 4]);
    expect([...odds.values()].reduce((a, p) => a + p, 0)).toBeCloseTo(1);
    expect(odds.get(4)).toBeGreaterThan(0.5);
    expect(merlinGuess(view, [1, 5], deriveRng('t', 'm'))).toBe(4);
  });
});

describe('the moves (rules.ts)', () => {
  it('leads with itself on the team: a good one the cleanest it can think of, an evil one what the quest needs', () => {
    const view = viewOf(5, 'servant', {
      round: 2,
      proposals: [sent(1, 2, [2, 3])],
      quests: [{round: 1, team: [2, 3], fails: 2, success: false}],
    });
    expect(teamFor(mind(view))).toEqual([1, 4, 5]);
    // After one Fail, 4 and 5 are both good only if 2 and 3 are both evil: one of each is likelier clean.
    const one = {...view, quests: [{round: 1, team: [2, 3], fails: 1, success: false}]};
    expect(teamFor(mind(one)).filter((s) => [2, 3].includes(s))).toHaveLength(1);
    // Merlin never sends an evil player it sees.
    for (let n = 0; n < 20; n++) {
      const team = teamFor(
        mind(viewOf(7, 'merlin', {seenEvil: [2, 3, 5]}), {rng: deriveRng('t', `m${n}`)}),
      );
      expect(team).toContain(1);
      expect(team.filter((s) => [2, 3, 5].includes(s))).toEqual([]);
    }
    // An evil leader alone among good ones; two of them where the quest needs two Fails.
    const evil = viewOf(7, 'morgana', {seenEvil: [6], round: 3});
    expect(teamFor(mind(evil)).filter((s) => [1, 6].includes(s))).toEqual([1]);
    expect(teamFor(mind({...evil, round: 4}))).toEqual(expect.arrayContaining([1, 6]));
  });

  it('votes for a team near the best it could think of, more easily as the proposals run out; always the fifth', () => {
    const view = viewOf(5, 'servant', {
      stage: 'vote',
      round: 2,
      leader: 4,
      proposals: [sent(1, 2, [2, 3])],
      quests: [{round: 1, team: [2, 3], fails: 2, success: false}],
    });
    expect(voteFor(mind({...view, team: [1, 4, 5]}))).toBe(true);
    expect(voteFor(mind({...view, team: [2, 3, 4]}))).toBe(false);
    expect(voteFor(mind({...view, team: [2, 3, 4], attempt: 5}))).toBe(true);
  });

  it('votes evil’s way with one of its own on the team; the fifth only then, as a clean one rejected wins', () => {
    const view = viewOf(7, 'assassin', {seenEvil: [6], stage: 'vote', leader: 3, round: 5});
    expect(share(voteFor, {...view, team: [2, 3, 4, 6]})).toBe(1);
    expect(share(voteFor, {...view, team: [2, 3, 4, 5]})).toBe(0);
    expect(voteFor(mind({...view, attempt: 5, team: [2, 3, 4, 5]}))).toBe(false);
    expect(voteFor(mind({...view, attempt: 5, team: [2, 3, 4, 6]}))).toBe(true);
  });

  it('hides Merlin: votes as a servant would at first, by what it knows once a lost quest ends the game', () => {
    const view = viewOf(5, 'merlin', {seenEvil: [2, 3], stage: 'vote', leader: 2, team: [1, 2]});
    // Nothing to go on: a servant approves a team of two it is on, evil or not.
    expect(share(voteFor, view)).toBe(1);
    const lost = [1, 2].map((round) => ({round, team: [3, 4], fails: 1, success: false}));
    expect(share(voteFor, {...view, round: 3, quests: lost})).toBe(0);
  });

  it('plays Success from good, always; from evil a Fail that counts, one of them alone', () => {
    const quest = (over: Partial<AvalonView>, role: RoleId = 'morgana') =>
      viewOf(7, role, {
        stage: 'quest',
        seenEvil: role === 'servant' ? null : [6],
        round: 2,
        ...over,
      });
    const fails = (view: AvalonView) => share((m) => cardFor(m) === 'fail', view);
    expect(fails(quest({team: [1, 2, 3]}, 'servant'))).toBe(0);
    expect(fails(quest({team: [1, 2, 3]}))).toBe(1);
    // Two of them on it: the first plays the Fail, unless the game turns on this quest.
    expect(fails(quest({team: [1, 2, 6]}))).toBe(1);
    expect(fails(quest({team: [1, 2, 6], me: 6, seenEvil: [1]}))).toBe(0);
    const won = [1, 2].map((round) => ({round, team: [2, 3], fails: 0, success: true}));
    expect(fails(quest({team: [1, 2, 6], me: 6, seenEvil: [1], round: 3, quests: won}))).toBe(1);
    // The quest that needs two Fails: never one alone, which would only show it.
    expect(fails(quest({team: [1, 2, 3, 4], round: 4}))).toBe(0);
    expect(fails(quest({team: [1, 2, 3, 6], round: 4}))).toBe(1);
    // The first quest is let through now and then.
    const first = fails(quest({team: [1, 2], round: 1}));
    expect(first).toBeGreaterThan(0.5);
    expect(first).toBeLessThan(0.8);
  });

  it('shows the Lady the seat a good holder can’t place', () => {
    const view = viewOf(5, 'servant', {
      stage: 'lady',
      round: 2,
      proposals: [sent(1, 2, [2, 3])],
      quests: [{round: 1, team: [2, 3], fails: 1, success: false}],
    });
    const pick = ladyFor(mind(view), [2, 3, 4, 5]);
    const b = beliefOf(view, 1);
    for (const seat of [2, 3, 4, 5]) {
      expect(Math.abs(b.evil(pick) - 0.5)).toBeLessThanOrEqual(Math.abs(b.evil(seat) - 0.5));
    }
  });
});
