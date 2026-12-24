import {describe, expect, it} from 'vitest';
import type {AiPlayer} from '../src/core/player.js';
import {Catalog, PROFILES} from '../src/profiles.js';
import {profile} from './helpers.js';

// Which profiles a service offers: by its APP_ENV, and with an LLM for one that needs it (Q70).

const player: AiPlayer = {act: () => ({})};

describe('Catalog', () => {
  it('offers a profile where its environments list APP_ENV, and one that needs an LLM only with one', () => {
    const entries = [
      {profile: profile('spy.steady'), player},
      {profile: profile('spy.trial', ['dev', 'staging']), player},
      {profile: profile('spy.smart', ['dev']), player, needsLlm: true},
    ];
    const ids = (c: Catalog) => c.profiles.map((p) => p.id);
    expect(ids(new Catalog(entries, 'prod', true))).toEqual(['spy.steady']);
    expect(ids(new Catalog(entries, 'staging', true))).toEqual(['spy.steady', 'spy.trial']);
    expect(ids(new Catalog(entries, 'dev', false))).toEqual(['spy.steady', 'spy.trial']);
    expect(ids(new Catalog(entries, 'dev', true))).toEqual([
      'spy.steady',
      'spy.trial',
      'spy.smart',
    ]);
    expect(new Catalog(entries, 'prod', true).get('spy.trial')).toBeUndefined();
  });

  it('refuses at boot what the bot couldn’t offer', () => {
    const make =
      (...ids: string[]) =>
      () =>
        new Catalog(
          ids.map((id) => ({profile: profile(id), player})),
          'dev',
          false,
        );
    expect(make('spy.a', 'spy.a')).toThrow('profile spy.a is listed twice');
    // A profile its environment doesn't offer is checked too.
    expect(
      () =>
        new Catalog(
          [
            {profile: profile('spy.a', ['dev']), player},
            {profile: profile('spy.a', ['dev']), player},
          ],
          'prod',
          false,
        ),
    ).toThrow('listed twice');
    expect(make(`spy.${'a'.repeat(31)}`)).toThrow(/longer than 30/);
    expect(make('Spy.Steady')).toThrow();
    expect(
      () => new Catalog([{profile: {...profile('spy.x'), game: 'werewolf'}, player}], 'dev', false),
    ).toThrow(/must start with its game/);
  });
});

describe('the profiles this build offers', () => {
  const ids = (env: 'dev' | 'staging' | 'prod', llm: boolean) =>
    new Catalog(PROFILES, env, llm).profiles.map((p) => p.id);

  it('a baseline per game, in dev and staging, needing no LLM; none in prod', () => {
    const baselines = ['spy.baseline', 'avalon.baseline', 'werewolf.baseline'];
    expect(ids('dev', false)).toEqual(baselines);
    expect(ids('staging', false)).toEqual(baselines);
    expect(ids('prod', false)).toEqual([]);
    for (const p of new Catalog(PROFILES, 'dev', false).profiles) expect(p.method).toBe('baseline');
  });

  it('誰是臥底’s LLM player (N8) with an LLM, in prod since its numbers and live check (Q82, Q86)', () => {
    expect(ids('dev', true)).toContain('spy.steady');
    expect(ids('staging', true)).toEqual([
      'spy.baseline',
      'spy.steady',
      'avalon.baseline',
      'avalon.steady',
      'werewolf.baseline',
      'werewolf.steady',
    ]);
    expect(ids('staging', false)).not.toContain('spy.steady');
    expect(ids('prod', true)).toContain('spy.steady');
    expect(ids('prod', false)).toEqual([]);
  });

  it('狼人殺’s LLM player (N8) with an LLM, in prod since its numbers and live check (Q82, Q86)', () => {
    expect(ids('dev', true)).toContain('werewolf.steady');
    expect(ids('staging', true)).toContain('werewolf.steady');
    expect(ids('dev', false)).not.toContain('werewolf.steady');
    expect(ids('prod', false)).not.toContain('werewolf.steady');
  });

  it('阿瓦隆’s LLM player (N8) with an LLM, in prod since its numbers and live check (Q82, Q86)', () => {
    expect(ids('dev', true)).toContain('avalon.steady');
    expect(ids('staging', true)).toContain('avalon.steady');
    expect(ids('dev', false)).not.toContain('avalon.steady');
    expect(ids('prod', false)).not.toContain('avalon.steady');
  });

  it('in prod the LLM players that cleared their checks, and nothing else', () => {
    expect(ids('prod', true)).toEqual(['spy.steady', 'avalon.steady', 'werewolf.steady']);
  });
});
