import type {AddressInfo} from 'node:net';
import {
  ActResponse,
  ErrorResponse,
  Health,
  PATHS,
  PROTOCOL,
  Profiles,
  type ActRequest,
} from '@boardless/ai-protocol';
import {afterEach, describe, expect, it, vi} from 'vitest';
import type {AiPlayer, Decision} from '../src/core/player.js';
import {createAiServer} from '../src/server.js';
import type {AiService} from '../src/service.js';
import {serviceWith, toyRequest} from './helpers.js';

// The service over HTTP, on a port of this machine only: what the bot's HttpAiClient calls (04 §5).

const servers: Array<{close: () => void}> = [];
afterEach(() => {
  for (const s of servers.splice(0)) s.close();
});

async function listen(service: AiService): Promise<string> {
  const server = createAiServer(service);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  servers.push({
    close: () => {
      server.closeAllConnections();
      server.close();
    },
  });
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}

const post = (url: string, body: unknown, signal?: AbortSignal) =>
  fetch(url, {
    method: 'POST',
    headers: {'content-type': 'application/json'},
    body: typeof body === 'string' ? body : JSON.stringify(body),
    ...(signal ? {signal} : {}),
  });

const vote: AiPlayer = {act: () => ({moves: [{prompt: 'vote', option: '2'}]})};

describe('the HTTP server', () => {
  it('serves /health and /v1/profiles as the contract says', async () => {
    const {service} = serviceWith(vote);
    const base = await listen(service);
    const health = await fetch(base + PATHS.health);
    expect(health.status).toBe(200);
    expect(Health.parse(await health.json())).toMatchObject({status: 'ok', version: '0.2.0'});
    const profiles = await fetch(base + PATHS.profiles);
    expect(Profiles.parse(await profiles.json()).profiles.map((p) => p.id)).toEqual([
      'toy.scripted',
    ]);
  });

  it('answers POST /v1/act with the player’s moves', async () => {
    const {service} = serviceWith(vote);
    const res = await post((await listen(service)) + PATHS.act, toyRequest());
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toMatch(/^application\/json/);
    expect(ActResponse.parse(await res.json())).toEqual({
      protocol: PROTOCOL,
      moves: [{prompt: 'vote', option: '2'}],
    });
  });

  it('refuses by code, never with what was sent', async () => {
    const failing: AiPlayer = {
      act: () => {
        throw new Error('boom');
      },
    };
    const {service} = serviceWith(failing);
    const base = await listen(service);
    const request: ActRequest = toyRequest();
    const cases: Array<[Promise<Response>, number, string]> = [
      [post(base + PATHS.act, '{not json'), 400, 'invalid'],
      [post(base + PATHS.act, {...request, seat: 0}), 400, 'invalid'],
      [post(base + PATHS.act, {...request, profile: 'toy.nobody'}), 404, 'unknown_profile'],
      [post(base + PATHS.act, request), 500, 'failed'],
      [post(base + PATHS.act, 'x'.repeat(3 * 1024 * 1024)), 400, 'invalid'],
      [fetch(base + PATHS.act), 405, 'invalid'],
      [fetch(`${base}/v1/nothing`), 404, 'invalid'],
    ];
    for (const [call, status, code] of cases) {
      const res = await call;
      expect(res.status).toBe(status);
      const body: unknown = await res.json();
      expect(ErrorResponse.parse(body)).toEqual({error: code});
      expect(body).toEqual({error: code});
    }
  });

  it('forgets a game on POST /v1/games/:id/end, and refuses an end for another id', async () => {
    const {service} = serviceWith(vote);
    const base = await listen(service);
    await post(base + PATHS.act, toyRequest({game: 'g/1'}));
    expect(service.health().games).toBe(1);
    const end = {
      protocol: PROTOCOL,
      game: {id: 'g/1', type: 'toy', rulesVersion: 1, mode: 'online', lang: 'zh'},
      outcome: null,
    };
    expect((await post(base + PATHS.end('g/2'), end)).status).toBe(400);
    const res = await post(base + PATHS.end('g/1'), end);
    expect(res.status).toBe(204);
    expect(service.health().games).toBe(0);
  });

  it('cancels the work when the bot stops waiting (its connection closes)', async () => {
    let asked = false;
    let cancelled = false;
    const hang: AiPlayer = {
      act: (_r, ctx) =>
        new Promise<Decision>((_, reject) => {
          asked = true;
          ctx.signal.addEventListener('abort', () => {
            cancelled = true;
            reject(new Error('aborted'));
          });
        }),
    };
    const {service, lines} = serviceWith(hang);
    const base = await listen(service);
    const bot = new AbortController();
    // A minute to answer in: past its `respondBy`, the service would cancel the work by itself after a second.
    const request = {...toyRequest(), respondBy: Date.now() + 60_000};
    const call = post(base + PATHS.act, request, bot.signal).catch(() => 'gone');
    // Hung up before the request has reached the player, there is nothing to cancel: a fixed wait was too short once.
    await vi.waitFor(() => expect(asked).toBe(true), {timeout: 4_000});
    bot.abort();
    expect(await call).toBe('gone');
    await vi.waitFor(() => expect(lines.join('\n')).toMatch(/cancelled after/), {timeout: 4_000});
    expect(cancelled).toBe(true);
  });
});
