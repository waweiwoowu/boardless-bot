import {createServer, type IncomingMessage, type Server, type ServerResponse} from 'node:http';
import {ActRequest, GameEnd, PATHS, type ErrorResponse} from '@boardless/ai-protocol';
import {ServiceError, type AiService} from './service.js';

/**
 * The AI service over HTTP (0.2.0's 04 §5; `@boardless/ai-protocol`'s `PATHS`): `GET /v1/profiles`, `POST /v1/act`,
 * `POST /v1/games/:id/end`, `GET /health`. Every body is checked against the contract; a refusal is a code
 * (`invalid` 400, `unknown_profile` 404, `busy` 503, `failed` 500), never what was sent. A request the bot stops
 * waiting for (its connection closed) is cancelled. Node's own server: nothing else to keep up to date.
 */

/** The most a request body may hold: a request carries the screens and the rules, tens of KB. */
export const MAX_BODY_BYTES = 2 * 1024 * 1024;

const STATUS: Record<ErrorResponse['error'], number> = {
  invalid: 400,
  unknown_profile: 404,
  busy: 503,
  failed: 500,
};

const END_PATH = /^\/v1\/games\/([^/]+)\/end$/;

export function createAiServer(service: AiService): Server {
  return createServer((req, res) => {
    void route(service, req, res).catch(() => {
      if (!res.headersSent) send(res, 500, {error: 'failed'});
      else res.destroy();
    });
  });
}

async function route(service: AiService, req: IncomingMessage, res: ServerResponse): Promise<void> {
  const path = new URL(req.url ?? '/', 'http://ai').pathname;
  const method = req.method ?? 'GET';
  if (path === PATHS.health) {
    if (method !== 'GET') return refuse(res, 405);
    return send(res, 200, service.health());
  }
  if (path === PATHS.profiles) {
    if (method !== 'GET') return refuse(res, 405);
    return send(res, 200, service.profiles());
  }
  if (path === PATHS.act) {
    if (method !== 'POST') return refuse(res, 405);
    const body = await readJson(req);
    const request = body === undefined ? undefined : ActRequest.safeParse(body);
    if (!request?.success) return refuse(res, 400);
    // The bot gave up (its connection closed before the answer): stop the work.
    const gone = new AbortController();
    res.on('close', () => {
      if (!res.writableFinished) gone.abort();
    });
    try {
      return send(res, 200, await service.act(request.data, gone.signal));
    } catch (err) {
      return fail(res, err);
    }
  }
  const end = END_PATH.exec(path);
  if (end) {
    if (method !== 'POST') return refuse(res, 405);
    const body = await readJson(req);
    const parsed = body === undefined ? undefined : GameEnd.safeParse(body);
    if (!parsed?.success || parsed.data.game.id !== decodeURIComponent(end[1]!)) {
      return refuse(res, 400);
    }
    service.end(parsed.data);
    res.writeHead(204).end();
    return;
  }
  return refuse(res, 404);
}

/** The body as JSON, or undefined when it is too long or not JSON. */
async function readJson(req: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  let size = 0;
  // Read to the end even past the limit: leaving the loop early would destroy the socket the answer goes back on.
  for await (const chunk of req) {
    size += (chunk as Buffer).length;
    if (size <= MAX_BODY_BYTES) chunks.push(chunk as Buffer);
  }
  if (size > MAX_BODY_BYTES) return undefined;
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8')) as unknown;
  } catch {
    return undefined;
  }
}

function fail(res: ServerResponse, err: unknown): void {
  const code = err instanceof ServiceError ? err.code : 'failed';
  send(res, STATUS[code], {error: code});
}

/** A path or method the service doesn't serve, or a body it can't read: `invalid`, with the HTTP status. */
function refuse(res: ServerResponse, status: number): void {
  send(res, status, {error: 'invalid'});
}

function send(res: ServerResponse, status: number, body: unknown): void {
  if (res.destroyed) return;
  const text = JSON.stringify(body);
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'content-length': Buffer.byteLength(text),
  });
  res.end(text);
}
