import {z} from 'zod';
import {MESSAGES, PROTOCOL} from './contract.js';

/**
 * The contract as one JSON Schema document (draft 2020-12): every message under `$defs`, as a reader must take it — a
 * field it doesn't know allowed, since a field added is a minor change. `schema/v1.json` is this document, kept equal
 * by a test.
 */
export function jsonSchema(): Record<string, unknown> {
  return {
    $schema: 'https://json-schema.org/draft/2020-12/schema',
    title: `@boardless/ai-protocol v${PROTOCOL}`,
    $defs: Object.fromEntries(
      Object.entries(MESSAGES).map(([name, message]) => {
        const {$schema: _, ...schema} = z.toJSONSchema(message, {io: 'input'});
        return [name, schema];
      }),
    ),
  };
}
