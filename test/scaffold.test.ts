import { readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

describe('vendored schemas', () => {
  it('holds the nine OFS v0.2.0 schemas', () => {
    const dir = fileURLToPath(new URL('../schemas/ofs-0.2.0', import.meta.url));
    const schemas = readdirSync(dir).filter((f) => f.endsWith('.schema.json'));
    expect(schemas).toHaveLength(9);
  });
});
