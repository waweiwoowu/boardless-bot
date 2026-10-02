import {get} from 'node:http';

/**
 * Docker HEALTHCHECK probe (no curl in the slim image). GETs the local /health endpoint and exits 0 only on HTTP
 * 200. Compiled to dist/health-check.js and run by the Dockerfile's HEALTHCHECK.
 */
const port = Number.parseInt(process.env.HEALTH_PORT ?? '8090', 10);

const req = get({host: '127.0.0.1', port, path: '/health', timeout: 4000}, (res) => {
  res.resume();
  process.exit(res.statusCode === 200 ? 0 : 1);
});
req.on('timeout', () => {
  req.destroy();
  process.exit(1);
});
req.on('error', () => process.exit(1));
