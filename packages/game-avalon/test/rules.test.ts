import {createRng, isRejection, type Viewer} from '@boardless/engine';
import {describe, expect, it} from 'vitest';
import {
  composition,
  evilCount,
  failsNeeded,
  goodCount,
  isEvil,
  knowledgeOf,
  teamSizes,
  TEAM_OF,
} from '../src/index.js';
import {avalonRules, type AvalonEvent, type AvalonState} from '../src/rules.js';
import {DEFAULT_SETTINGS, type AvalonSettings} from '../src/settings.js';
import {
  dealt,
  decide,
  FIVE,
  play,
  propose,
  quest,
  round,
  SEVEN,
  T0,
  TEN,
  voteAll,
} from './helpers.js';

const settings = (s: Partial<AvalonSettings> = {}): AvalonSettings => ({...DEFAULT_SETTINGS, ...s});

describe('the tables (05 §2)', () => {
  it('splits good and evil by the player count', () => {
    expect([5, 6, 7, 8, 9, 10].map((n) => [goodCount(n), evilCount(n)])).toEqual([
      [3, 2],
      [4, 2],
      [4, 3],
      [5, 3],
      [6, 3],
      [6, 4],
    ]);
  });

  it('sizes each quest, and quest 4 needs two Fails from 7 players', () => {
    expect(teamSizes(5)).toEqual([2, 3, 2, 3, 3]);
    expect(teamSizes(6)).toEqual([2, 3, 4, 3, 4]);
    expect(teamSizes(7)).toEqual([2, 3, 3, 4, 4]);
    for (const n of [8, 9, 10]) expect(teamSizes(n)).toEqual([3, 4, 4, 5, 5]);
    expect([1, 2, 3, 4, 5].map((r) => failsNeeded(6, r))).toEqual([1, 1, 1, 1, 1]);
    expect([1, 2, 3, 4, 5].map((r) => failsNeeded(7, r))).toEqual([1, 1, 1, 2, 1]);
  });

  it('deals every preset with the right counts and the community-standard roles', () => {
    for (let n = 5; n <= 10; n++) {
      const roles = composition(settings(), n)!;
      expect(roles).toHaveLength(n);
      expect(roles.filter(isEvil)).toHaveLength(evilCount(n));
      expect(roles).toContain('merlin');
      expect(roles).toContain('percival');
      expect(roles).toContain('assassin');
      expect(roles).toContain('morgana');
    }
    expect(composition(settings(), 7)).toContain('oberon');
    expect(composition(settings(), 8)).toContain('minion');
    expect(composition(settings(), 9)).toContain('mordred');
    expect(composition(settings(), 10)).toEqual(
      expect.arrayContaining(['mordred', 'oberon', 'morgana', 'assassin']),
    );
  });

  it('deals 基本版 as Merlin and the Assassin, the rest plain servants and minions', () => {
    expect(composition(settings({roles: 'basic'}), 7)).toEqual([
      'merlin',
      'servant',
      'servant',
      'servant',
      'assassin',
      'minion',
      'minion',
    ]);
  });

  it('deals a custom pick filled up with servants and minions, or nothing when it does not fit', () => {
    const custom = settings({
      roles: 'custom',
      merlin: true,
      percival: false,
      morgana: false,
      mordred: true,
      oberon: true,
    });
    expect(composition(custom, 7)).toEqual([
      'merlin',
      'servant',
      'servant',
      'servant',
      'assassin',
      'mordred',
      'oberon',
    ]);
    expect(composition(custom, 5)).toBeNull(); // three evil roles, two evil seats
    expect(composition(custom, 4)).toBeNull();
  });
});

describe('settings', () => {
  const {validate} = avalonRules.settings;

  it('explains a combination that cannot start, never fixing it silently', () => {
    expect(validate(settings({roles: 'custom', merlin: false}), 5, 'in_person')).toEqual([
      {code: 'percival_needs_merlin'},
    ]);
    expect(
      validate(settings({roles: 'custom', mordred: true, oberon: true}), 5, 'in_person'),
    ).toEqual([{code: 'too_many_evil', params: {players: 5, evil: 2, specials: 4}}]);
    expect(validate(settings({knowledge: 'script'}), 5, 'online')).toEqual([
      {code: 'script_in_person'},
    ]);
    expect(validate(settings({knowledge: 'script'}), 5, 'in_person')).toEqual([]);
    // A count outside 5–10 is the lobby's to explain, not a settings problem.
    expect(
      validate(settings({roles: 'custom', mordred: true, oberon: true}), 3, 'in_person'),
    ).toEqual([]);
  });

  it('starts with the preset, the bot telling each role what it knows, and the official fifth rejection', () => {
    expect(avalonRules.settings.defaults(7, 'in_person')).toEqual(DEFAULT_SETTINGS);
    expect(avalonRules.settings.defaults(7, 'online')).toMatchObject({knowledge: 'bot'});
    expect(DEFAULT_SETTINGS).toMatchObject({
      roles: 'preset',
      knowledge: 'bot',
      fifthRejection: 'evil_wins',
      voteChanges: 'until_last',
    });
  });

  it('falls back to defaults for values it does not know, and parses every menu value', () => {
    expect(avalonRules.settings.schema.parse({roles: 'everyone', oberon: 'yes'})).toEqual(
      DEFAULT_SETTINGS,
    );
    for (const field of avalonRules.settings.fields) {
      for (const value of field.values) {
        const parsed: Record<string, unknown> = {
          ...avalonRules.settings.schema.parse({[field.key]: value}),
        };
        expect(parsed[field.key]).toBe(value);
      }
    }
  });

  it('shows the role toggles only under 自訂', () => {
    const shown = (s: AvalonSettings) =>
      avalonRules.settings.fields.filter((f) => f.shown?.(s) ?? true).map((f) => f.key);
    expect(shown(settings())).toEqual([
      'roles',
      'knowledge',
      'fifthRejection',
      'firstLeader',
      'voteChanges',
      'lady',
      'timers',
      'withdraw',
    ]);
    expect(shown(settings({roles: 'custom'}))).toEqual([
      'roles',
      'merlin',
      'percival',
      'morgana',
      'mordred',
      'oberon',
      'knowledge',
      'fifthRejection',
      'firstLeader',
      'voteChanges',
      'lady',
      'timers',
      'withdraw',
    ]);
  });
});

describe('setup', () => {
  it('deals the composition in a random order, and picks a random first leader', () => {
    const events = avalonRules.setup({
      players: 7,
      settings: settings(),
      mode: 'in_person',
      rng: createRng('s'),
      now: T0,
    });
    const [deal, start] = events;
    expect(deal?.type).toBe('Dealt');
    if (deal?.type !== 'Dealt' || start?.type !== 'TeamBuilding') return;
    expect([...deal.roles].sort()).toEqual([...composition(settings(), 7)!].sort());
    expect(start).toMatchObject({round: 1, attempt: 1});
    expect(start.leader).toBeGreaterThanOrEqual(1);
    expect(start.leader).toBeLessThanOrEqual(7);
  });

  it('deals the owner’s pinned role to its seat (dev, 16): the same shuffle and leader, two seats swapped', () => {
    const deal = (pins?: Array<{seat: number; role: string}>) =>
      avalonRules.setup({
        players: 7,
        settings: settings(),
        mode: 'in_person',
        rng: createRng('pin'),
        now: T0,
        ...(pins ? {dev: {pins}} : {}),
      });
    const roles = (events: ReturnType<typeof deal>) =>
      events[0]?.type === 'Dealt' ? events[0].roles : [];
    const plain = roles(deal());
    for (const role of ['merlin', 'assassin', 'servant']) {
      const pinned = roles(deal([{seat: 4, role}]));
      expect(pinned[3]).toBe(role);
      expect([...pinned].sort()).toEqual([...plain].sort());
      expect(pinned.filter((r, i) => r !== plain[i]).length).toBeLessThanOrEqual(2);
      // The pin draws nothing: the first leader is the same.
      expect(deal([{seat: 4, role}])[1]).toEqual(deal()[1]);
    }
    // Mordred isn't in the 7-seat preset: the deal as shuffled. The dev tools' 🎭 lists what is.
    expect(composition(settings(), 7)).not.toContain('mordred');
    expect(roles(deal([{seat: 4, role: 'mordred'}]))).toEqual(plain);
    expect(avalonRules.composition!(settings(), 7)).toEqual(composition(settings(), 7));
    expect(avalonRules.composition!(settings(), 4)).toBeUndefined();
    // 🔮 透視 (dev, 16): who holds what, seat by seat — for the owner's board only.
    const dealt = deal().reduce(avalonRules.evolve, avalonRules.initial());
    expect(avalonRules.seatRoles!(dealt)).toEqual(plain.map((role, i) => ({seat: i + 1, role})));
  });

  it('gives seat 1 the first lead when the host asks for it', () => {
    const [, start] = avalonRules.setup({
      players: 5,
      settings: settings({firstLeader: 'seat1'}),
      mode: 'in_person',
      rng: createRng('anything'),
      now: T0,
    });
    expect(start).toEqual({type: 'TeamBuilding', round: 1, attempt: 1, leader: 1, at: T0});
  });

  it('refuses settings with no setup for this count', () => {
    expect(() =>
      avalonRules.setup({
        players: 5,
        settings: settings({roles: 'custom', mordred: true, oberon: true}),
        mode: 'in_person',
        rng: createRng('s'),
        now: T0,
      }),
    ).toThrow(/no Avalon setup/);
  });
});

describe('who knows what (05 §3)', () => {
  it('shows Merlin every evil player but Mordred, Oberon included', () => {
    expect(knowledgeOf(TEN, 1)).toEqual({evil: [7, 8, 10], merlinCandidates: null});
  });

  it('shows Percival Merlin and Morgana, or Merlin alone without Morgana', () => {
    expect(knowledgeOf(TEN, 2)).toEqual({evil: null, merlinCandidates: [1, 8]});
    expect(knowledgeOf(['merlin', 'percival', 'servant', 'assassin', 'minion'], 2)).toEqual({
      evil: null,
      merlinCandidates: [1],
    });
  });

  it('shows the evil players each other, except Oberon, who sees nobody', () => {
    expect(knowledgeOf(TEN, 7)).toEqual({evil: [8, 9], merlinCandidates: null}); // the Assassin
    expect(knowledgeOf(TEN, 9)).toEqual({evil: [7, 8], merlinCandidates: null}); // Mordred
    expect(knowledgeOf(TEN, 10)).toEqual({evil: null, merlinCandidates: null}); // Oberon
    expect(knowledgeOf(TEN, 3)).toEqual({evil: null, merlinCandidates: null}); // a servant
  });

  it('puts it in each seat’s view, and in nobody else’s', () => {
    const s = dealt(TEN);
    expect(avalonRules.view(s, {seat: 1})).toMatchObject({
      myRole: 'merlin',
      myTeam: 'good',
      seenEvil: [7, 8, 10],
      merlinCandidates: null,
      roles: null,
    });
    expect(avalonRules.view(s, {seat: 10})).toMatchObject({myRole: 'oberon', seenEvil: null});
    expect(avalonRules.view(s, 'public')).toMatchObject({
      me: null,
      myRole: null,
      seenEvil: null,
      roles: null,
    });
  });

  it('has no omniscient view before the end (S2)', () => {
    expect(() => avalonRules.view(dealt(FIVE), 'omniscient')).toThrow(/S2/);
  });

  it('shows everyone the setup, nobody who has what', () => {
    expect(avalonRules.view(dealt(FIVE), {seat: 4}).inPlay).toEqual([
      'merlin',
      'percival',
      'servant',
      'assassin',
      'morgana',
    ]);
  });
});

describe('team building', () => {
  it('lets only the leader pick, up to the quest size, by toggling or typing', () => {
    const s = dealt(FIVE, {leader: 3});
    expect(decide(s, {seat: 1}, {type: 'toggle', seat: 1})).toEqual({rejected: 'not_leader'});
    let t = play(s, {seat: 3}, {type: 'toggle', seat: 4}).state;
    t = play(t, {seat: 3}, {type: 'toggle', seat: 1}).state;
    expect(t.draft).toEqual([1, 4]);
    expect(decide(t, {seat: 3}, {type: 'toggle', seat: 5})).toEqual({
      rejected: 'team_full',
      params: {need: 2},
    });
    t = play(t, {seat: 3}, {type: 'toggle', seat: 4}).state; // untoggle
    expect(t.draft).toEqual([1]);
    expect(decide(t, {seat: 3}, {type: 'propose'})).toEqual({
      rejected: 'team_size',
      params: {need: 2, got: 1},
    });
    expect(decide(t, {seat: 3}, {type: 'draft', team: [2, 5, 1]})).toEqual({
      rejected: 'team_size',
      params: {need: 2, got: 3},
    });
    expect(decide(t, {seat: 3}, {type: 'draft', team: [2, 9]})).toEqual({
      rejected: 'seat_range',
      params: {seat: 9, players: 5},
    });
    expect(decide(t, {seat: 3}, {type: 'draft', team: [2, 2]})).toEqual({
      rejected: 'seat_duplicate',
      params: {seat: 2},
    });
    t = play(t, {seat: 3}, {type: 'draft', team: [5, 2]}).state;
    expect(t.draft).toEqual([2, 5]);
    expect(decide(t, {seat: 3}, {type: 'draft', team: [2, 5]})).toEqual([]); // the same team again
  });

  it('keeps the draft between the leader and the bot', () => {
    const t = play(dealt(FIVE, {leader: 3}), {seat: 3}, {type: 'toggle', seat: 4}).state;
    expect(avalonRules.view(t, {seat: 3}).draft).toEqual([4]);
    expect(avalonRules.view(t, {seat: 4}).draft).toBeNull();
    expect(avalonRules.phase(t)).toBe('team:1-1'); // picking moves no step
  });

  it('sends the team to the vote: everyone gets the same prompt, the leader too', () => {
    const t = propose(dealt(FIVE, {leader: 3}), [1, 4]);
    expect(t.stage).toBe('vote');
    expect(avalonRules.phase(t)).toBe('vote:1-1');
    expect(t.proposals).toEqual([
      {round: 1, attempt: 1, leader: 3, team: [1, 4], votes: null, approved: null, auto: false},
    ]);
    for (let seat = 1; seat <= 5; seat++) {
      expect(avalonRules.prompts(t, seat).map((p) => p.key)).toEqual(['vote']);
    }
  });
});

describe('the vote (05 §1)', () => {
  it('keeps votes secret and changeable until the last one, then reveals them', () => {
    let s = propose(dealt(FIVE, {leader: 1}), [1, 2]);
    s = play(s, {seat: 1}, {type: 'vote', approve: false}).state;
    expect(avalonRules.view(s, {seat: 1}).myVote).toBe(false);
    expect(avalonRules.view(s, {seat: 2})).toMatchObject({myVote: null, voted: [1]});
    expect(decide(s, {seat: 1}, {type: 'vote', approve: false})).toEqual([]); // the same vote again
    s = play(s, {seat: 1}, {type: 'vote', approve: true}).state; // changed
    const done = voteAll(s, [true, true, false, false, true]);
    // An approved team goes straight on the quest: the reveal is the last event.
    expect(done.events.at(-1)).toEqual({
      type: 'VotesRevealed',
      round: 1,
      attempt: 1,
      votes: [true, true, false, false, true],
      approved: true,
      at: T0 + 1000,
    });
    expect(done.state.stage).toBe('quest');
    expect(done.state.proposals[0]).toMatchObject({approved: true});
  });

  it('needs more than half: a tie rejects, and the next player clockwise leads', () => {
    const six: AvalonState = dealt(
      ['merlin', 'percival', 'servant', 'servant', 'assassin', 'morgana'],
      {
        leader: 6,
      },
    );
    const s = propose(six, [1, 2]);
    const r = voteAll(s, [true, true, true, false, false, false]);
    expect(r.events).toContainEqual(
      expect.objectContaining({type: 'VotesRevealed', approved: false}),
    );
    expect(r.events.at(-1)).toEqual({
      type: 'TeamBuilding',
      round: 1,
      attempt: 2,
      leader: 1,
      at: T0 + 1000,
    });
    expect(r.state).toMatchObject({stage: 'team', round: 1, attempt: 2, leader: 1});
  });

  it('can lock a vote on the tap: no change, and the prompt keeps no buttons', () => {
    let s = propose(dealt(FIVE, {leader: 1, settings: {voteChanges: 'locked'}}), [1, 2]);
    s = play(s, {seat: 2}, {type: 'vote', approve: true}).state;
    expect(decide(s, {seat: 2}, {type: 'vote', approve: false})).toEqual({
      rejected: 'vote_locked',
    });
    // Done: the prompt stays on screen, without options, until the reveal.
    expect(avalonRules.prompts(s, 2)).toEqual([
      {key: 'vote', ns: 'v', options: [], context: {round: 1, attempt: 1}},
    ]);
    expect(avalonRules.prompts(s, 3)[0]?.options.map((o) => o.arg)).toEqual(['y', 'n']);
  });

  it('ends the game on a round’s fifth rejected team, and counts afresh each round', () => {
    let s = dealt(FIVE, {leader: 1});
    for (let attempt = 1; attempt <= 4; attempt++) {
      s = voteAll(propose(s, [1, 2]), [false, false, false, false, false]).state;
    }
    expect(s).toMatchObject({round: 1, attempt: 5, leader: 5});
    const fifth = voteAll(propose(s, [1, 2]), [true, true, false, false, false]);
    expect(fifth.events.at(-1)).toEqual({
      type: 'GameOver',
      winner: 'evil',
      reason: 'five_rejections',
    });
    // Four rejections, then a quest: round 2 starts again at proposal 1.
    let t = dealt(FIVE, {leader: 1});
    for (let attempt = 1; attempt <= 4; attempt++) {
      t = voteAll(propose(t, [1, 2]), [false, false, false, false, false]).state;
    }
    t = quest(voteAll(propose(t, [1, 3]), [true, true, true, true, true]).state).state;
    expect(t).toMatchObject({round: 2, attempt: 1, leader: 1});
  });

  it('sends a round’s fifth team on the quest without a vote under the auto-approve variant', () => {
    let s = dealt(FIVE, {leader: 1, settings: {fifthRejection: 'auto_approve'}});
    for (let attempt = 1; attempt <= 4; attempt++) {
      s = voteAll(propose(s, [1, 2]), [false, false, false, false, false]).state;
    }
    const drafted = play(s, {seat: 5}, {type: 'draft', team: [3, 5]}).state;
    const r = play(drafted, {seat: 5}, {type: 'propose'});
    expect(r.events).toEqual([
      {type: 'TeamProposed', round: 1, attempt: 5, leader: 5, team: [3, 5], at: T0 + 1000},
      {type: 'TeamAutoApproved', round: 1, attempt: 5, at: T0 + 1000},
    ]);
    expect(r.state.stage).toBe('quest');
    expect(r.state.proposals.at(-1)).toMatchObject({approved: true, auto: true, votes: null});
  });
});

describe('taking a team back (the friends’ house rule, 2026-10-04)', () => {
  const voting = () => {
    let s = propose(dealt(FIVE, {leader: 1}), [1, 2]);
    s = play(s, {seat: 3}, {type: 'vote', approve: false}).state;
    return play(s, {seat: 1}, {type: 'vote', approve: true}).state;
  };

  it('lets the leader take the team back before the last vote, once: back to picking, the votes dropped', () => {
    const s = voting();
    expect(decide(s, {seat: 2}, {type: 'withdraw'})).toMatchObject({rejected: 'not_leader'});
    const r = play(s, {seat: 1}, {type: 'withdraw'});
    expect(r.events).toEqual([
      {type: 'TeamWithdrawn', round: 1, attempt: 1, leader: 1, team: [1, 2], at: T0 + 1000},
    ]);
    const back = r.state;
    expect(back).toMatchObject({stage: 'team', round: 1, attempt: 1, leader: 1, draft: [1, 2]});
    expect(back.withdrawn).toBe(true);
    // The proposal is gone — its votes never revealed — and the record keeps that it was taken back.
    expect(back.proposals).toEqual([]);
    expect(back.votes.every((v) => v === null)).toBe(true);
    expect(back.withdrawals).toEqual([{round: 1, attempt: 1, leader: 1, team: [1, 2]}]);
    expect(avalonRules.phase(back)).toBe('team:1-1');
    // The next team keeps the number (no rejection counted) and can't be taken back.
    const again = propose(back, [1, 3]);
    expect(again.proposals.at(-1)).toMatchObject({round: 1, attempt: 1, team: [1, 3]});
    expect(decide(again, {seat: 1}, {type: 'withdraw'})).toMatchObject({
      rejected: 'withdrawn_once',
    });
    expect(avalonRules.prompts(again, 1)[0]!.options.map((o) => o.arg)).toEqual(['y', 'n']);
  });

  it('offers it to the leader only, also after a locked vote; the next leader gets their own', () => {
    let s = propose(dealt(FIVE, {leader: 1, settings: {voteChanges: 'locked'}}), [1, 2]);
    expect(avalonRules.prompts(s, 1)[0]!.options.map((o) => o.arg)).toEqual(['y', 'n', 'w']);
    expect(avalonRules.prompts(s, 2)[0]!.options.map((o) => o.arg)).toEqual(['y', 'n']);
    s = play(s, {seat: 1}, {type: 'vote', approve: true}).state;
    expect(avalonRules.prompts(s, 1)[0]!.options.map((o) => o.arg)).toEqual(['w']);
    // Taken back once, then rejected: the next leader may take theirs back.
    s = play(s, {seat: 1}, {type: 'withdraw'}).state;
    s = voteAll(propose(s, [1, 2]), Array(5).fill(false)).state;
    expect(s).toMatchObject({stage: 'team', leader: 2, attempt: 2, withdrawn: false});
    s = propose(s, [2, 3]);
    expect(avalonRules.prompts(s, 2)[0]!.options.map((o) => o.arg)).toEqual(['y', 'n', 'w']);
  });

  it('is a table setting (on by default): switched off, the leader gets no ↩️ and a take-back is refused', () => {
    expect(DEFAULT_SETTINGS.withdraw).toBe(true);
    const s = propose(dealt(FIVE, {leader: 1, settings: {withdraw: false}}), [1, 2]);
    expect(avalonRules.prompts(s, 1)[0]!.options.map((o) => o.arg)).toEqual(['y', 'n']);
    expect(decide(s, {seat: 1}, {type: 'withdraw'})).toMatchObject({rejected: 'withdraw_off'});
  });

  it('is refused once the vote is over, and replays from the log', () => {
    const s = voting();
    const done = voteAll(s, Array(5).fill(true)).state;
    expect(decide(done, {seat: 1}, {type: 'withdraw'})).toMatchObject({rejected: 'wrong_stage'});
    const r = play(s, {seat: 1}, {type: 'withdraw'});
    const replayed = r.events.reduce(avalonRules.evolve, s);
    expect(replayed).toEqual(r.state);
    // A state from before the rule (no withdrawn, no withdrawals) still offers it.
    const old: AvalonState = {...s};
    delete old.withdrawn;
    delete old.withdrawals;
    expect(avalonRules.prompts(old, 1)[0]!.options.map((o) => o.arg)).toContain('w');
    expect(avalonRules.view(old, {seat: 3}).withdrawals).toEqual([]);
  });
});

describe('quests', () => {
  it('lets only the team play, the same two cards for everyone, good refused a Fail (secretly)', () => {
    const s = voteAll(propose(dealt(FIVE, {leader: 1}), [1, 2]), [
      true,
      true,
      true,
      true,
      true,
    ]).state;
    // 1 is Merlin (good), 2 the Assassin (evil): the same prompt.
    expect(avalonRules.prompts(s, 1)).toEqual(avalonRules.prompts(s, 2));
    expect(avalonRules.prompts(s, 3)).toEqual([]);
    expect(decide(s, {seat: 3}, {type: 'card', card: 'success'})).toEqual({
      rejected: 'not_on_team',
    });
    expect(decide(s, {seat: 1}, {type: 'card', card: 'fail'})).toEqual({
      rejected: 'good_must_succeed',
      secret: true,
    });
    const after = play(s, {seat: 1}, {type: 'card', card: 'success'}).state;
    expect(decide(after, {seat: 1}, {type: 'card', card: 'success'})).toEqual({
      rejected: 'card_played',
    });
    // Final on the tap: the prompt stays without options until the quest resolves — the same for every member.
    expect(avalonRules.prompts(after, 1)).toEqual([
      {key: 'quest', ns: 'q', options: [], context: {round: 1}},
    ]);
    expect(avalonRules.prompts(after, 2)[0]?.options.map((o) => o.arg)).toEqual(['s', 'f']);
    expect(avalonRules.view(after, 'public')).toMatchObject({played: [1], team: [1, 2]});
  });

  it('fails on one Fail, reports only the count, and drops the cards from the state (D10)', () => {
    const s = voteAll(propose(dealt(FIVE, {leader: 1}), [1, 2]), [
      true,
      true,
      true,
      true,
      true,
    ]).state;
    const r = quest(s, [2]);
    expect(r.events).toContainEqual({
      type: 'QuestResolved',
      round: 1,
      team: [1, 2],
      fails: 1,
      success: false,
    });
    expect(r.state.cards.every((c) => c === null)).toBe(true);
    expect(r.state.quests).toEqual([{round: 1, team: [1, 2], fails: 1, success: false}]);
    expect(r.state).toMatchObject({stage: 'team', round: 2, attempt: 1, leader: 2});
  });

  it('needs two Fails on quest 4 with seven players: one Fail is still a success', () => {
    let s = dealt(SEVEN, {leader: 1});
    s = round(s, [1, 2]);
    s = round(s, [1, 2, 3]);
    s = round(s, [5, 6, 7], [5]);
    expect(s.quests.map((q) => q.success)).toEqual([true, true, false]);
    s = voteAll(propose(s, [1, 2, 5, 6]), Array<boolean>(7).fill(true)).state;
    const one = quest(s, [5]);
    expect(one.events).toContainEqual(
      expect.objectContaining({type: 'QuestResolved', round: 4, fails: 1, success: true}),
    );
    // Three successes: the Assassin's turn.
    expect(one.state.stage).toBe('assassin');
    const two = quest(s, [5, 6]);
    expect(two.events).toContainEqual(
      expect.objectContaining({type: 'QuestResolved', round: 4, fails: 2, success: false}),
    );
  });

  it('three failed quests win for evil', () => {
    let s = dealt(FIVE, {leader: 1});
    s = round(s, [2, 5], [2]);
    s = round(s, [1, 2, 5], [5]);
    const last = quest(voteAll(propose(s, [2, 3]), [true, true, true, true, true]).state, [2]);
    expect(last.events.at(-1)).toEqual({type: 'GameOver', winner: 'evil', reason: 'three_fails'});
    expect(avalonRules.outcome(last.state)).toEqual({
      winners: [2, 5],
      reason: 'three_fails',
      results: FIVE.map((role, i) => ({
        seat: i + 1,
        won: isEvil(role),
        role,
        team: TEAM_OF[role],
      })),
    });
  });

  it('three successes with no Merlin in play win for good at once', () => {
    const roles = composition(
      settings({roles: 'custom', merlin: false, percival: false, morgana: true}),
      5,
    )!;
    let s = dealt(roles, {leader: 1, settings: {roles: 'custom', merlin: false, percival: false}});
    s = round(s, [1, 2]);
    s = round(s, [1, 2, 3]);
    const last = quest(voteAll(propose(s, [1, 2]), [true, true, true, true, true]).state);
    expect(last.events.at(-1)).toEqual({
      type: 'GameOver',
      winner: 'good',
      reason: 'three_successes',
    });
  });
});

describe('the Lady of the Lake (05 §1, §11)', () => {
  const lady = {lady: true} as const;
  /** Seven players with the Lady (seat 1 leads first, so seat 7 holds her), two quests played. */
  const afterTwo = (): AvalonState => {
    let s = dealt(SEVEN, {leader: 1, settings: lady});
    s = round(s, [1, 2]);
    return round(s, [1, 2, 3]);
  };

  it('starts with the first leader’s right-hand neighbour (seat − 1, wrapping), and only when switched on', () => {
    const setup = (leader: 'seat1' | 'random', on: boolean, seed = 'x') =>
      avalonRules.setup({
        players: 7,
        settings: settings({firstLeader: leader, lady: on}),
        mode: 'in_person',
        rng: createRng(seed),
        now: T0,
      });
    expect(setup('seat1', true).at(-1)).toEqual({type: 'LadyGiven', seat: 7});
    for (const seed of ['a', 'b', 'c', 'd']) {
      const events = setup('random', true, seed);
      const leader = (events[1] as Extract<AvalonEvent, {type: 'TeamBuilding'}>).leader;
      expect(events.at(-1)).toEqual({type: 'LadyGiven', seat: leader === 1 ? 7 : leader - 1});
    }
    expect(setup('seat1', false).some((e) => e.type === 'LadyGiven')).toBe(false);
    expect(avalonRules.view(dealt(SEVEN, {leader: 4, settings: lady}), 'public').lady).toEqual({
      holder: 3,
      holders: [3],
      uses: [],
      pick: null,
      findings: [],
    });
  });

  it('is used after quests 2, 3 and 4 only, by her holder alone', () => {
    let s = dealt(SEVEN, {leader: 1, settings: lady});
    s = round(s, [1, 2]);
    expect(s.stage).toBe('team'); // not after quest 1
    s = round(s, [1, 2, 3]);
    expect(s.stage).toBe('lady');
    expect(avalonRules.phase(s)).toBe('lady:2');
    for (let seat = 1; seat <= 6; seat++) expect(avalonRules.prompts(s, seat)).toEqual([]);
    const [p] = avalonRules.prompts(s, 7);
    expect(p).toMatchObject({key: 'lady', ns: 'ld', context: {round: 2}});
    // Everyone but herself (nobody else has held her yet), then the confirm.
    expect(p!.options.map((o) => o.arg)).toEqual(['1', '2', '3', '4', '5', '6', 'ok']);
    expect(decide(s, {seat: 1}, {type: 'ladyPick', seat: 2})).toEqual({rejected: 'not_holder'});
    expect(decide(s, {seat: 7}, {type: 'ladyPick', seat: 7})).toEqual({rejected: 'lady_self'});
    expect(decide(s, {seat: 7}, {type: 'ladyExamine'})).toEqual({rejected: 'no_pick'});
    expect(decide(s, {seat: 7}, {type: 'propose'})).toEqual({rejected: 'wrong_stage'});
  });

  it('shows the holder alone what she saw, passes to the player examined, who can’t be examined again', () => {
    let s = afterTwo();
    s = play(s, {seat: 7}, {type: 'ladyPick', seat: 5}).state;
    // The pick is the holder's own until confirmed.
    expect(avalonRules.view(s, {seat: 7}).lady?.pick).toBe(5);
    expect(avalonRules.view(s, {seat: 5}).lady?.pick).toBeNull();
    const r = play(s, {seat: 7}, {type: 'ladyExamine'});
    expect(r.events).toEqual([
      {type: 'LadyExamined', round: 2, holder: 7, target: 5},
      {type: 'TeamBuilding', round: 3, attempt: 1, leader: 3, at: T0 + 1000},
    ]);
    s = r.state;
    // What she saw is in the holder's view only — and in no event (the log never holds it).
    expect(avalonRules.view(s, {seat: 7}).lady?.findings).toEqual([
      {round: 2, holder: 7, target: 5, team: 'evil'},
    ]);
    for (const viewer of ['public', {seat: 5}, {seat: 1}] as Viewer[]) {
      expect(avalonRules.view(s, viewer).lady).toEqual({
        holder: 5,
        holders: [7, 5],
        uses: [{round: 2, holder: 7, target: 5}],
        pick: null,
        findings: [],
      });
    }
    expect(JSON.stringify(r.events)).not.toMatch(/evil|good/);
    // After quest 3 the new holder can examine neither the old one nor herself.
    s = round(s, [3, 4, 5], [5]);
    expect(s.stage).toBe('lady');
    expect(avalonRules.prompts(s, 5)[0]!.options.map((o) => o.arg)).toEqual([
      '1',
      '2',
      '3',
      '4',
      '6',
      'ok',
    ]);
    expect(decide(s, {seat: 5}, {type: 'ladyPick', seat: 7})).toEqual({
      rejected: 'lady_held',
      params: {seat: 7},
    });
  });

  it('is not used after the quest that decides the game', () => {
    let s = afterTwo();
    s = play(s, {seat: 7}, {type: 'ladyPick', seat: 1}).state;
    s = play(s, {seat: 7}, {type: 'ladyExamine'}).state;
    // Quest 3 is the third success: straight to the Assassin.
    s = round(s, [1, 2, 3]);
    expect(s.stage).toBe('assassin');
    expect(s.lady?.uses).toHaveLength(1);
  });

  it('reads the holder’s typed seat, and a fake holder picks someone eligible, then confirms', () => {
    const s = afterTwo();
    expect(avalonRules.parseText!(s, 7, '5')).toEqual({type: 'ladyPick', seat: 5});
    expect(avalonRules.parseText!(s, 7, '5 6')).toEqual({rejected: 'one_target'});
    expect(avalonRules.parseText!(s, 2, '5')).toBeUndefined();
    const rng = createRng('lady');
    const first = avalonRules.autoplay!(s, 7, rng);
    expect(first).toMatchObject({type: 'ladyPick'});
    expect([1, 2, 3, 4, 5, 6]).toContain((first as {seat: number}).seat);
    const picked = play(s, {seat: 7}, first!).state;
    expect(avalonRules.autoplay!(picked, 7, rng)).toEqual({type: 'ladyExamine'});
    expect(avalonRules.autoplay!(picked, 1, rng)).toBeUndefined();
  });

  it('reveals every result once the game is over, and counts them in the stats', () => {
    let s = afterTwo();
    s = play(s, {seat: 7}, {type: 'ladyPick', seat: 5}).state;
    s = play(s, {seat: 7}, {type: 'ladyExamine'}).state;
    s = round(s, [3, 4, 5], [5]);
    s = play(s, {seat: 5}, {type: 'ladyPick', seat: 1}).state;
    s = play(s, {seat: 5}, {type: 'ladyExamine'}).state;
    s = round(s, [4, 5, 6, 7], [5, 6]); // quest 4 fails (two Fails)
    s = play(s, {seat: 1}, {type: 'ladyPick', seat: 2}).state;
    s = play(s, {seat: 1}, {type: 'ladyExamine'}).state;
    s = round(s, [5, 6, 7, 1], [5]); // a third Fail: evil wins
    expect(s.stage).toBe('over');
    const all = [
      {round: 2, holder: 7, target: 5, team: 'evil'},
      {round: 3, holder: 5, target: 1, team: 'good'},
      {round: 4, holder: 1, target: 2, team: 'good'},
    ];
    expect(avalonRules.view(s, 'omniscient').lady?.findings).toEqual(all);
    expect(avalonRules.view(s, {seat: 3}).lady?.findings).toEqual(all);
    const stats = new Map(avalonRules.stats!(s).map((x) => [x.seat, x.stats]));
    expect(stats.get(7)).toMatchObject({ladyChecks: 1, ladyFoundEvil: 1});
    expect(stats.get(5)).toMatchObject({ladyChecks: 1, ladyFoundEvil: 0});
    expect(stats.get(3)).not.toHaveProperty('ladyChecks');
  });

  it('plays a state saved before the Lady existed (P2), as a table without her', () => {
    const {lady: _none, ...old} = round(dealt(FIVE, {leader: 1}), [1, 2]);
    const s = old as AvalonState;
    expect(avalonRules.view(s, 'public').lady).toBeNull();
    const next = round(round(s, [1, 2, 3]), [1, 2]);
    expect(next.stage).toBe('assassin');
  });
});

describe('deadlines and defaults (05 §4, §11)', () => {
  const timers = {timers: true} as const;
  const timeout = (s: AvalonState) =>
    decide(s, 'system', {type: 'timeout', phase: avalonRules.phase(s)});
  const apply = (s: AvalonState, actor: 'system' | 'host', type: 'timeout' | 'skip') => {
    const r = decide(s, actor, {type, phase: avalonRules.phase(s)});
    if (isRejection(r)) throw new Error(`rejected: ${r.rejected}`);
    return {state: r.reduce(avalonRules.evolve, s), events: r};
  };

  it('has none without timers; with them, one per stage, counted from when it began', () => {
    expect(avalonRules.deadlines!(dealt(FIVE, {leader: 1}))).toEqual([]);
    const s = dealt(FIVE, {leader: 1, settings: timers});
    // The helper's deal has no start time (like a log from before P3): no deadline yet.
    expect(avalonRules.deadlines!(s)).toEqual([]);
    const team = play(s, {seat: 1}, {type: 'draft', team: [1, 2]}).state;
    const voting = play(team, {seat: 1}, {type: 'propose'}).state;
    expect(avalonRules.deadlines!(voting)).toEqual([
      {
        key: 'vote',
        at: T0 + 1000 + 90_000,
        from: T0 + 1000,
        action: {type: 'timeout', phase: 'vote:1-1'},
      },
    ]);
    const setup = avalonRules.setup({
      players: 5,
      settings: settings({...timers, firstLeader: 'seat1', teamSeconds: 60}),
      mode: 'online',
      rng: createRng('x'),
      now: T0,
    });
    const started = setup.reduce(avalonRules.evolve, avalonRules.initial());
    expect(avalonRules.deadlines!(started)).toEqual([
      {key: 'team', at: T0 + 60_000, from: T0, action: {type: 'timeout', phase: 'team:1-1'}},
    ]);
  });

  it('gives a stage at 0 (不限時) no deadline, the others theirs; reads 0 back, refuses 5 (Q29)', () => {
    const untimed = {...timers, voteSeconds: 0};
    const s = dealt(FIVE, {leader: 1, settings: untimed});
    const voting = play(
      play(s, {seat: 1}, {type: 'draft', team: [1, 2]}).state,
      {seat: 1},
      {type: 'propose'},
    );
    expect(avalonRules.deadlines!(voting.state)).toEqual([]);
    const schema = avalonRules.settings.schema;
    expect(schema.parse({...DEFAULT_SETTINGS, voteSeconds: 0}).voteSeconds).toBe(0);
    expect(schema.parse({...DEFAULT_SETTINGS, voteSeconds: 5}).voteSeconds).toBe(
      DEFAULT_SETTINGS.voteSeconds,
    );
  });

  it('counts a missing vote as not an approval', () => {
    let s = propose(dealt(FIVE, {leader: 1, settings: timers}), [1, 2]);
    for (const seat of [1, 2, 3]) s = play(s, {seat}, {type: 'vote', approve: true}).state;
    const passed = apply(s, 'system', 'timeout');
    expect(passed.events[0]).toEqual({
      type: 'DefaultsApplied',
      stage: 'vote',
      round: 1,
      attempt: 1,
      by: 'timeout',
      seats: [4, 5],
    });
    expect(passed.state.proposals[0]).toMatchObject({
      votes: [true, true, true, null, null],
      approved: true,
    });
    // Two approvals and two missing out of five: no majority.
    let t = propose(dealt(FIVE, {leader: 1, settings: timers}), [1, 2]);
    t = play(t, {seat: 1}, {type: 'vote', approve: true}).state;
    t = play(t, {seat: 2}, {type: 'vote', approve: true}).state;
    t = play(t, {seat: 3}, {type: 'vote', approve: false}).state;
    const failed = apply(t, 'system', 'timeout').state;
    expect(failed.proposals[0]).toMatchObject({approved: false});
    expect(failed).toMatchObject({stage: 'team', attempt: 2, leader: 2});
  });

  it('counts a missing quest card as a Success, and erases the played ones as usual', () => {
    let s = voteAll(propose(dealt(FIVE, {leader: 1, settings: timers}), [1, 2]), [
      true,
      true,
      true,
      true,
      true,
    ]).state;
    s = play(s, {seat: 2}, {type: 'card', card: 'fail'}).state;
    const r = apply(s, 'system', 'timeout');
    expect(r.events.slice(0, 2)).toEqual([
      {type: 'DefaultsApplied', stage: 'quest', round: 1, attempt: 1, by: 'timeout', seats: [1]},
      {type: 'QuestResolved', round: 1, team: [1, 2], fails: 1, success: false},
    ]);
    // Nothing played: no Fail at all.
    const none = voteAll(propose(dealt(FIVE, {leader: 1, settings: timers}), [1, 2]), [
      true,
      true,
      true,
      true,
      true,
    ]).state;
    expect(apply(none, 'system', 'timeout').state.quests[0]).toMatchObject({
      fails: 0,
      success: true,
    });
  });

  it('fills the leader’s team: their picks, then themselves, then the seats after them clockwise', () => {
    const s = dealt(FIVE, {leader: 4, settings: timers});
    expect(apply(s, 'system', 'timeout').events[1]).toMatchObject({
      type: 'TeamProposed',
      leader: 4,
      team: [4, 5],
    });
    const picked = play(s, {seat: 4}, {type: 'toggle', seat: 1}).state;
    expect(apply(picked, 'system', 'timeout').events[1]).toMatchObject({team: [1, 4]});
    // The round's fifth team under the auto-approve variant still goes straight on the quest.
    let t = dealt(FIVE, {leader: 1, settings: {...timers, fifthRejection: 'auto_approve'}});
    for (let i = 0; i < 4; i++) t = voteAll(propose(t, [1, 2]), Array(5).fill(false)).state;
    expect(apply(t, 'system', 'timeout').state.stage).toBe('quest');
  });

  it('confirms the Lady’s pick when time runs out, or leaves her unused (and with her holder)', () => {
    const atLady = () => {
      let s = dealt(SEVEN, {leader: 1, settings: {...timers, lady: true}});
      s = round(s, [1, 2]);
      return round(s, [1, 2, 3]);
    };
    const picked = play(atLady(), {seat: 7}, {type: 'ladyPick', seat: 4}).state;
    expect(apply(picked, 'system', 'timeout').events.slice(1)).toEqual([
      {type: 'LadyExamined', round: 2, holder: 7, target: 4},
      {type: 'TeamBuilding', round: 3, attempt: 1, leader: 3, at: T0 + 1000},
    ]);
    const unused = apply(atLady(), 'system', 'timeout');
    expect(unused.events[1]).toEqual({type: 'LadySkipped', round: 2, holder: 7});
    expect(unused.state.lady).toMatchObject({holder: 7, holders: [7]});
    expect(avalonRules.view(unused.state, {seat: 7}).lady?.findings).toEqual([]);
    expect(unused.state.stage).toBe('team');
  });

  it('names the Assassin’s pick when time runs out; with none, the assassination misses', () => {
    let s = dealt(FIVE, {leader: 1, settings: timers});
    s = round(s, [1, 3]);
    s = round(s, [1, 3, 4]);
    s = round(s, [3, 4]);
    expect(s.stage).toBe('assassin');
    const picked = play(s, {seat: 2}, {type: 'target', seat: 1}).state;
    expect(apply(picked, 'system', 'timeout').events.at(-1)).toEqual({
      type: 'GameOver',
      winner: 'evil',
      reason: 'merlin_assassinated',
    });
    const none = apply(s, 'system', 'timeout');
    expect(none.events).toEqual([
      {type: 'DefaultsApplied', stage: 'assassin', round: 3, attempt: 1, by: 'timeout', seats: [2]},
      {type: 'GameOver', winner: 'good', reason: 'assassin_timeout'},
    ]);
    const stats = new Map(avalonRules.stats!(none.state).map((x) => [x.seat, x.stats]));
    expect(stats.get(1)).toMatchObject({merlinHunted: 1, merlinSurvived: 1});
    expect(stats.get(2)).not.toHaveProperty('assassinations');
  });

  it('skips for the host, or for seats that left; refuses anyone else and a phase gone by', () => {
    const s = propose(dealt(FIVE, {leader: 1}), [1, 2]); // no timers: ⏭️ works anyway
    expect(avalonRules.skip!(s)).toEqual({type: 'skip', phase: 'vote:1-1'});
    expect(apply(s, 'host', 'skip').events[0]).toMatchObject({by: 'host', seats: [1, 2, 3, 4, 5]});
    expect(apply(s, 'system', 'skip').events[0]).toMatchObject({by: 'absent'});
    expect(decide(s, {seat: 1}, {type: 'skip', phase: 'vote:1-1'})).toEqual({
      rejected: 'not_a_seat',
    });
    expect(decide(s, 'host', {type: 'timeout', phase: 'vote:1-1'})).toEqual({
      rejected: 'not_a_seat',
    });
    expect(decide(s, 'host', {type: 'skip', phase: 'team:1-1'})).toEqual({rejected: 'stale'});
    expect(timeout(dealt(FIVE, {leader: 1}))).toContainEqual(
      expect.objectContaining({type: 'DefaultsApplied', stage: 'team', seats: [1]}),
    );
  });

  it('says whom each stage waits for', () => {
    let s = dealt(FIVE, {leader: 3});
    expect(avalonRules.awaited!(s)).toEqual([3]);
    s = propose(s, [1, 3]);
    s = play(s, {seat: 2}, {type: 'vote', approve: true}).state;
    // A seat that voted is no longer awaited, though it may still change its vote.
    expect(avalonRules.awaited!(s)).toEqual([1, 3, 4, 5]);
    s = voteAll(s, [true, true, true, true, true]).state;
    s = play(s, {seat: 3}, {type: 'card', card: 'success'}).state;
    expect(avalonRules.awaited!(s)).toEqual([1]);
    const over = round(
      round(round(dealt(FIVE, {leader: 1}), [2, 5], [2]), [1, 2, 5], [5]),
      [2, 5],
      [2],
    );
    expect(avalonRules.awaited!(over)).toEqual([]);
    expect(avalonRules.skip!(over)).toBeUndefined();
  });
});

describe('table talk (04 §8)', () => {
  it('reaches everyone else — but evil talks among itself, Oberon included, during the assassination', () => {
    let s = dealt(SEVEN, {leader: 1});
    expect(avalonRules.talk!(s, 5)).toEqual({channel: 'table', to: [1, 2, 3, 4, 6, 7]});
    s = round(round(round(s, [1, 2]), [1, 2, 3]), [1, 2, 3]);
    expect(s.stage).toBe('assassin');
    // 5 Assassin, 6 Morgana, 7 Oberon: the evil team, which has just shown itself.
    expect(avalonRules.talk!(s, 5)).toEqual({channel: 'evil', to: [6, 7]});
    expect(avalonRules.talk!(s, 7)).toEqual({channel: 'evil', to: [5, 6]});
    expect(avalonRules.talk!(s, 1)).toEqual({channel: 'table', to: [2, 3, 4, 5, 6, 7]});
    expect(avalonRules.talk!(s, 9)).toBeNull();
  });
});

describe('the assassination', () => {
  /** Five players, three successful quests: the Assassin (seat 2) to choose. */
  function assassinTime(): AvalonState {
    let s = dealt(FIVE, {leader: 1});
    s = round(s, [1, 3]);
    s = round(s, [1, 3, 4]);
    return round(s, [3, 4]);
  }

  it('opens to the Assassin alone, who sees the whole evil team, and only good seats as targets', () => {
    const s = assassinTime();
    expect(s.stage).toBe('assassin');
    expect(avalonRules.phase(s)).toBe('assassin');
    const [p] = avalonRules.prompts(s, 2);
    expect(p?.options.map((o) => o.arg)).toEqual(['1', '3', '4', 'ok']);
    for (const seat of [1, 3, 4, 5]) expect(avalonRules.prompts(s, seat)).toEqual([]);
    expect(avalonRules.view(s, {seat: 5}).evilTeam).toEqual([2, 5]); // Morgana sees the team too
    expect(avalonRules.view(s, {seat: 1}).evilTeam).toBeNull();
    expect(decide(s, {seat: 5}, {type: 'target', seat: 1})).toEqual({rejected: 'not_assassin'});
    expect(decide(s, {seat: 2}, {type: 'target', seat: 5})).toEqual({
      rejected: 'target_evil',
      secret: true,
    });
    expect(decide(s, {seat: 2}, {type: 'assassinate'})).toEqual({rejected: 'no_target'});
  });

  it('is the one stage whose awaited seat is a secret: the 🔔’s count and the log would name the Assassin', () => {
    expect(avalonRules.waitSecret!(assassinTime())).toBe(true);
    let s = dealt(FIVE, {leader: 1});
    const stages = new Map<string, boolean>();
    const see = () => stages.set(s.stage, avalonRules.waitSecret!(s));
    see();
    for (const seat of [1, 3]) s = play(s, {seat: 1}, {type: 'toggle', seat}).state;
    s = play(s, {seat: 1}, {type: 'propose'}).state;
    see();
    for (const seat of [1, 2, 3, 4, 5]) s = play(s, {seat}, {type: 'vote', approve: true}).state;
    see();
    expect([...stages]).toEqual([
      ['team', false],
      ['vote', false],
      ['quest', false],
    ]);
  });

  it('names Merlin: evil wins; anyone else: good wins', () => {
    const s = assassinTime();
    const hit = play(
      play(s, {seat: 2}, {type: 'target', seat: 1}).state,
      {seat: 2},
      {
        type: 'assassinate',
      },
    );
    expect(hit.events).toEqual([
      {type: 'AssassinationResolved', assassin: 2, target: 1, hit: true},
      {type: 'GameOver', winner: 'evil', reason: 'merlin_assassinated'},
    ]);
    const missed = play(
      play(s, {seat: 2}, {type: 'target', seat: 3}).state,
      {seat: 2},
      {
        type: 'assassinate',
      },
    );
    expect(missed.events.at(-1)).toEqual({
      type: 'GameOver',
      winner: 'good',
      reason: 'assassin_missed',
    });
    expect(avalonRules.outcome(missed.state)?.winners).toEqual([1, 3, 4]);
  });

  it('reveals every role once it is over, to everyone, and only then', () => {
    const s = assassinTime();
    const over = play(
      play(s, {seat: 2}, {type: 'target', seat: 3}).state,
      {seat: 2},
      {
        type: 'assassinate',
      },
    ).state;
    expect(avalonRules.view(s, {seat: 4}).roles).toBeNull();
    for (const viewer of [{seat: 4}, 'public', 'omniscient'] as Viewer[]) {
      expect(avalonRules.view(over, viewer).roles).toEqual(FIVE);
    }
    expect(decide(over, {seat: 2}, {type: 'assassinate'})).toEqual({rejected: 'game_over'});
    expect(avalonRules.prompts(over, 2)).toEqual([]);
  });
});

describe('a seat that leaves (Q22; the review before P6, F9)', () => {
  const left = (s: AvalonState, seat: number) => play(s, 'system', {type: 'left', seat});
  /** Five players, three successful quests: the Assassin (seat 2) to choose. */
  const assassinTime = () =>
    round(round(round(dealt(FIVE, {leader: 1}), [1, 3]), [1, 3, 4]), [3, 4]);

  it('records a departure once, publicly, from the system only', () => {
    const s = dealt(FIVE, {leader: 1});
    const r = left(s, 4);
    expect(r.events).toEqual([{type: 'SeatLeft', seat: 4}]);
    expect(avalonRules.view(r.state, 'public').departed).toEqual([4]);
    expect(left(r.state, 4).events).toEqual([]);
    expect(decide(s, {seat: 4}, {type: 'left', seat: 4})).toEqual({rejected: 'not_a_seat'});
    expect(avalonRules.leave!(s, 4)).toEqual({type: 'left', seat: 4});
  });

  it('passes a departed Assassin’s call to the evil team’s lowest seat still at the table', () => {
    // The Assassin had picked, then left: the pick goes with them; Morgana (5) names Merlin now.
    let s = play(assassinTime(), {seat: 2}, {type: 'target', seat: 3}).state;
    s = left(s, 2).state;
    expect(avalonRules.awaited!(s)).toEqual([5]);
    expect(avalonRules.prompts(s, 2)).toEqual([]);
    expect(avalonRules.prompts(s, 5)[0]?.options.map((o) => o.arg)).toEqual(['1', '3', '4', 'ok']);
    expect(avalonRules.view(s, {seat: 5}).target).toBeNull();
    expect(avalonRules.view(s, {seat: 5}).assassin).toBe(5);
    expect(avalonRules.view(s, {seat: 1}).assassin).toBeNull(); // good doesn't learn who
    s = play(s, {seat: 5}, {type: 'target', seat: 1}).state;
    const r = play(s, {seat: 5}, {type: 'assassinate'});
    expect(r.events).toEqual([
      {type: 'AssassinationResolved', assassin: 5, target: 1, hit: true},
      {type: 'GameOver', winner: 'evil', reason: 'merlin_assassinated'},
    ]);
    // The seat that left isn't credited with the win (nor, for good seats, charged with the loss).
    const outcome = avalonRules.outcome(r.state)!;
    expect(outcome.results.find((x) => x.seat === 2)).toMatchObject({won: true, left: true});
    expect(outcome.results.find((x) => x.seat === 5)).not.toHaveProperty('left');
  });

  it('calls a stand-in when the Assassin left before the end, and ends for good when no evil seat is left', () => {
    let s = round(round(dealt(FIVE, {leader: 1}), [1, 3]), [1, 3, 4]);
    s = left(s, 2).state;
    s = round(s, [3, 4]);
    expect(s.stage).toBe('assassin');
    expect(avalonRules.awaited!(s)).toEqual([5]);
    // Morgana leaves too: nobody is left to name Merlin — the quests stand.
    expect(left(s, 5).events).toEqual([
      {type: 'SeatLeft', seat: 5},
      {type: 'GameOver', winner: 'good', reason: 'three_successes'},
    ]);
    // Both gone before the third success: no assassination at all.
    let early = round(round(dealt(FIVE, {leader: 1}), [1, 3]), [1, 3, 4]);
    early = left(left(early, 2).state, 5).state;
    early = round(early, [3, 4]);
    expect(early.winner).toBe('good');
    expect(early.reason).toBe('three_successes');
  });
});

describe('typed input (05 §6)', () => {
  const parse = (s: AvalonState, seat: number, text: string) =>
    avalonRules.parseText!(s, seat, text);

  it('reads the leader’s seat numbers in every form, and explains the ones it can’t use', () => {
    const s = dealt(SEVEN, {leader: 3});
    for (const text of ['1 2', '1,2', '1、2', '１２', '12', ' 2  1 ']) {
      expect(parse(s, 3, text)).toMatchObject({type: 'draft'});
    }
    expect(parse(s, 3, '2 1')).toEqual({type: 'draft', team: [2, 1]});
    expect(parse(s, 3, '1 9')).toEqual({rejected: 'seat_range', params: {seat: 9, players: 7}});
    expect(parse(s, 3, '1 1')).toEqual({rejected: 'seat_duplicate', params: {seat: 1}});
    expect(parse(s, 3, 'hello')).toBeUndefined();
    expect(parse(s, 4, '1 2')).toBeUndefined(); // not the leader
  });

  it('reads yes and no during a vote, and never a quest card', () => {
    const v = propose(dealt(FIVE, {leader: 1}), [1, 2]);
    expect(parse(v, 3, '贊成')).toEqual({type: 'vote', approve: true});
    expect(parse(v, 3, 'YES')).toEqual({type: 'vote', approve: true});
    expect(parse(v, 3, '反對')).toEqual({type: 'vote', approve: false});
    expect(parse(v, 3, 'n')).toEqual({type: 'vote', approve: false});
    // The English buttons' own words, as P2's live run typed them, and a trailing "!" or ".".
    for (const text of ['Approve', 'approve!', 'OK', 'accept', 'Agree.']) {
      expect(parse(v, 3, text)).toEqual({type: 'vote', approve: true});
    }
    for (const text of ['Reject', 'REJECT!', 'nope', 'decline', '反對。']) {
      expect(parse(v, 3, text)).toEqual({type: 'vote', approve: false});
    }
    expect(parse(v, 3, 'approve it')).toBeUndefined();
    expect(parse(v, 3, '1 2')).toBeUndefined();
    const q = voteAll(v, [true, true, true, true, true]).state;
    for (const text of ['成功', '失敗', 'fail', 's', 'f'])
      expect(parse(q, 1, text)).toBeUndefined();
  });

  it('reads no vote online: a word there is table talk (Q23; the review before P6, F8)', () => {
    const v = propose(dealt(FIVE, {leader: 1, mode: 'online'}), [1, 2]);
    expect(v.mode).toBe('online');
    for (const text of ['ok', '好', '贊成', 'no', 'y', '不要'])
      expect(parse(v, 3, text)).toBeUndefined();
    // The leader's typed team and the Assassin's typed seat stay: nobody says a bare seat list in passing.
    const online = dealt(SEVEN, {leader: 3, mode: 'online'});
    expect(parse(online, 3, '1 2')).toMatchObject({type: 'draft'});
    // A log from before this build has no mode: it plays as in person.
    expect(dealt(FIVE).mode).toBeUndefined();
    expect(parse(propose(dealt(FIVE, {leader: 1}), [1, 2]), 3, 'ok')).toEqual({
      type: 'vote',
      approve: true,
    });
  });

  it('deals the mode it is played in', () => {
    const events = avalonRules.setup({
      players: 5,
      settings: avalonRules.settings.defaults(5, 'online'),
      mode: 'online',
      rng: createRng('deal'),
      now: T0,
    });
    expect(events[0]).toMatchObject({type: 'Dealt', mode: 'online'});
  });
});

describe('fake players (autoplay)', () => {
  it('drafts then confirms as the leader, votes once, plays once, and then waits', () => {
    const rng = createRng('fake');
    let s = dealt(FIVE, {leader: 1});
    const draft = avalonRules.autoplay!(s, 1, rng);
    expect(draft).toMatchObject({type: 'draft'});
    s = play(s, {seat: 1}, draft!).state;
    expect(avalonRules.autoplay!(s, 1, rng)).toEqual({type: 'propose'});
    expect(avalonRules.autoplay!(s, 2, rng)).toBeUndefined();
    s = play(s, {seat: 1}, {type: 'propose'}).state;
    s = play(s, {seat: 3}, avalonRules.autoplay!(s, 3, rng)!).state;
    expect(avalonRules.autoplay!(s, 3, rng)).toBeUndefined();
  });

  it('never plays a Fail for a good seat', () => {
    const s = voteAll(propose(dealt(FIVE, {leader: 1}), [1, 4]), [
      true,
      true,
      true,
      true,
      true,
    ]).state;
    for (let i = 0; i < 50; i++) {
      expect(avalonRules.autoplay!(s, 1, createRng(`r${i}`))).toEqual({
        type: 'card',
        card: 'success',
      });
    }
  });
});

describe('the log', () => {
  it('marks the deal, the votes, the cards and the Assassin’s pick secret', () => {
    const secret = avalonRules.secret!;
    expect(secret({type: 'Dealt', players: 5, settings: DEFAULT_SETTINGS, roles: FIVE})).toBe(true);
    expect(secret({type: 'VoteCast', seat: 1, approve: true})).toBe(true);
    expect(secret({type: 'QuestCardPlayed', seat: 1, card: null})).toBe(true);
    expect(secret({type: 'TargetChanged', seat: 1})).toBe(true);
    expect(secret({type: 'TeamProposed', round: 1, attempt: 1, leader: 1, team: [1, 2]})).toBe(
      false,
    );
  });

  it('erases every card value when a quest resolves, and only then (D10)', () => {
    const scrub = avalonRules.scrub!;
    const log = [
      {seq: 1, event: {type: 'QuestCardPlayed', seat: 1, card: 'success'} as const},
      {seq: 2, event: {type: 'QuestCardPlayed', seat: 2, card: 'fail'} as const},
      {seq: 3, event: {type: 'QuestCardPlayed', seat: 3, card: null} as const},
    ];
    expect(scrub([log[0]!.event], () => log)).toEqual([]);
    expect(
      scrub([{type: 'QuestResolved', round: 1, team: [1, 2], fails: 1, success: false}], () => log),
    ).toEqual([
      {seq: 1, event: {type: 'QuestCardPlayed', seat: 1, card: null}},
      {seq: 2, event: {type: 'QuestCardPlayed', seat: 2, card: null}},
    ]);
  });

  it('erases what an unresolved quest left when the game ends early, and nothing from a clean log (R26)', () => {
    const scrubEnded = avalonRules.scrubEnded!;
    const log = [
      {seq: 1, event: {type: 'QuestCardPlayed', seat: 1, card: null} as const},
      {seq: 2, event: {type: 'QuestCardPlayed', seat: 4, card: 'fail'} as const},
    ];
    expect(scrubEnded(() => log)).toEqual([
      {seq: 2, event: {type: 'QuestCardPlayed', seat: 4, card: null}},
    ]);
    expect(scrubEnded(() => [log[0]!])).toEqual([]);
  });

  it('replays an erased log to the same state', () => {
    const start = dealt(FIVE, {leader: 1});
    let s = start;
    const events: AvalonEvent[] = [];
    const go = (r: {state: AvalonState; events: readonly AvalonEvent[]}) => {
      s = r.state;
      events.push(...r.events);
    };
    go(play(s, {seat: 1}, {type: 'draft', team: [1, 2]}));
    go(play(s, {seat: 1}, {type: 'propose'}));
    go(voteAll(s, [true, true, true, true, true]));
    go(quest(s, [2]));
    const erased = events.map((e): AvalonEvent =>
      e.type === 'QuestCardPlayed' ? {...e, card: null} : e,
    );
    expect(erased.reduce(avalonRules.evolve, start)).toEqual(s);
  });
});

describe('stats (08 §4.2)', () => {
  it('counts leading, voting and quests from public facts and the revealed roles', () => {
    let s = dealt(FIVE, {leader: 1});
    s = voteAll(propose(s, [1, 2]), [true, false, false, false, true]).state; // 1 leads, rejected
    s = round(s, [2, 3], [2]); // 2 leads, approved, failed
    const stats = new Map(avalonRules.stats!(s).map((x) => [x.seat, x.stats]));
    expect(stats.get(1)).toMatchObject({
      proposals: 1,
      proposalsApproved: 0,
      proposalsWithSelf: 1,
      votes: 2,
      approvals: 2,
      quests: 0,
    });
    // Seat 3 (Percival): rejected 1+2 (evil 2 on it) — right; approved 2+3 (evil 2 on it) — wrong.
    expect(stats.get(3)).toMatchObject({
      votes: 2,
      approvals: 1,
      accurateVotes: 1,
      quests: 1,
      questsFailed: 1,
    });
    expect(stats.get(2)).toMatchObject({proposals: 1, proposalsApproved: 1, proposalsWithSelf: 1});
  });
});

describe('phases and prompts', () => {
  it('names a phase so the step moves exactly when every prompt should be renewed', () => {
    let s = dealt(FIVE, {leader: 1});
    expect(avalonRules.phase(avalonRules.initial())).toBe('setup');
    expect(avalonRules.phase(s)).toBe('team:1-1');
    s = propose(s, [1, 2]);
    expect(avalonRules.phase(s)).toBe('vote:1-1');
    s = play(s, {seat: 1}, {type: 'vote', approve: true}).state;
    expect(avalonRules.phase(s)).toBe('vote:1-1');
    s = voteAll(s, [true, true, true, true, true]).state;
    expect(avalonRules.phase(s)).toBe('quest:1');
  });

  it('refuses anything from outside the game, and before or after it', () => {
    const s = dealt(FIVE, {leader: 1});
    expect(decide(s, 'host', {type: 'propose'})).toEqual({rejected: 'not_a_seat'});
    expect(decide(s, 'system', {type: 'propose'})).toEqual({rejected: 'not_a_seat'});
    expect(decide(s, {seat: 6}, {type: 'propose'})).toEqual({rejected: 'not_a_seat'});
    expect(decide(avalonRules.initial(), {seat: 1}, {type: 'propose'})).toEqual({
      rejected: 'not_started',
    });
    expect(decide(s, {seat: 1}, {type: 'vote', approve: true})).toEqual({rejected: 'wrong_stage'});
    expect(isRejection(decide(s, {seat: 1}, {type: 'card', card: 'success'}))).toBe(true);
  });
});
