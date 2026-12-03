import {readFileSync, writeFileSync} from 'node:fs';
import {describe, expect, it} from 'vitest';
import {z} from 'zod';
import {ActResponse, jsonSchema, MESSAGES, PROTOCOL} from '../src/index.js';
import {toyRequest} from './toy.js';

const file = new URL(`../schema/v${PROTOCOL}.json`, import.meta.url);

describe('the contract as JSON Schema', () => {
  it('is the committed file (after an intended change: UPDATE_SCHEMA=1, then pnpm format)', () => {
    const schema = jsonSchema();
    if (process.env.UPDATE_SCHEMA) {
      writeFileSync(file, `${JSON.stringify(schema, null, 2)}\n`);
    }
    expect(JSON.parse(readFileSync(file, 'utf8'))).toEqual(schema);
  });

  it('has every message, and takes what the contract takes', () => {
    const {$defs} = jsonSchema() as {$defs: Record<string, Parameters<typeof z.fromJSONSchema>[0]>};
    expect(Object.keys($defs)).toEqual(Object.keys(MESSAGES));
    const read = (name: keyof typeof MESSAGES, value: unknown) =>
      z.fromJSONSchema($defs[name]!).safeParse(value).success;
    expect(read('ActRequest', {...toyRequest(), later: 1})).toBe(true);
    expect(read('ActRequest', {...toyRequest(), protocol: 2})).toBe(false);
    const answer = {protocol: PROTOCOL, moves: [{prompt: 'vote', option: '1'}], say: 'hi'};
    for (const value of [
      answer,
      {protocol: PROTOCOL},
      {...answer, moves: [{option: '1'}]},
      {...answer, moves: [{text: 'x', command: 'boom'}]},
      {...answer, say: ''},
    ]) {
      expect(read('ActResponse', value), JSON.stringify(value)).toBe(
        ActResponse.safeParse(value).success,
      );
    }
  });
});
