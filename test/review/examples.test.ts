/** The example factory validates, and every `roles` mapping in docs/review.md and docs/config.md is a valid machine config. */
import { readFileSync } from 'node:fs';
import { parse } from 'yaml';
import { describe, expect, it } from 'vitest';
import { parseConfig } from '../../src/registry/config.js';
import { cli, useTemp } from '../runtime/helpers.js';
import { writeRoles } from './helpers.js';
import { ANTHROPIC_ONLY } from './machines.js';

const temp = useTemp();

describe('examples', () => {
  it('examples/review-factory is valid, and needs a worker and a reviewer role on a machine with a config', async () => {
    const bare = await cli(['validate', 'examples/review-factory'], { home: temp('home') });
    expect(bare.code, bare.out + bare.err).toBe(0);
    const home = temp('home');
    writeRoles(home, ANTHROPIC_ONLY);
    expect((await cli(['validate', 'examples/review-factory'], { home })).code).toBe(0);
    writeRoles(home, { worker: ANTHROPIC_ONLY.worker! });
    const missing = await cli(['validate', 'examples/review-factory'], { home });
    expect(missing.code).toBe(1);
    expect(missing.out).toContain('roles/unmapped');
  });

  for (const doc of ['docs/review.md', 'docs/config.md']) {
    it(`every roles example in ${doc} is a valid machine config`, () => {
      const blocks = [...readFileSync(doc, 'utf8').matchAll(/```yaml\n([\s\S]*?)```/g)].map((m) => m[1] as string).filter((b) => /^roles:/m.test(b));
      expect(blocks.length).toBeGreaterThan(0);
      for (const block of blocks) {
        const roles = (parse(block) as { roles: unknown }).roles;
        expect(() => parseConfig({ roles }), block).not.toThrow();
      }
    });
  }
});
