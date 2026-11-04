import {describe, expect, it} from 'vitest';
import {isLocalHost} from '../src/index.js';

// Moved from the bot's config.test.ts with isLocalHost (0.2.0's N5); the bot's still checks that loadConfig refuses a
// hosted URL.

describe('isLocalHost (Q50)', () => {
  it('knows a local address from a hosted one', () => {
    for (const host of [
      'localhost',
      '127.0.0.1',
      '10.0.0.5',
      '172.16.0.1',
      '172.31.255.1',
      '192.168.1.10',
      '169.254.1.1',
      '100.101.102.103',
      '[::1]',
      '[fd12:3456::1]',
      'gpu-box',
      'host.docker.internal',
      'llm.lan',
      'nas.local',
      'box.home.arpa',
    ]) {
      expect(isLocalHost(host), host).toBe(true);
    }
    for (const host of [
      '8.8.8.8',
      '172.32.0.1',
      '100.128.0.1',
      'api.openai.com',
      '[2001:db8::1]',
      '',
    ]) {
      expect(isLocalHost(host), host).toBe(false);
    }
  });
});
