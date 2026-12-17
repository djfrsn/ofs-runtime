/**
 * The improve module's report and read functions (for the CLI's `--report` and `list`, and a
 * later control-room view) reach no write path: no runtime assembly, executor, human-only
 * module, proposal session or record writer; and the module has no UI or CLI imports.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const SRC = resolve(dirname(fileURLToPath(import.meta.url)), '../../src');

function reach(entries: string[]): string[] {
  const seen = new Set<string>();
  const visit = (file: string) => {
    if (seen.has(file)) return;
    seen.add(file);
    const text = readFileSync(file, 'utf8');
    const specs = [
      ...text.matchAll(/^\s*(?:import|export)(?!\s+type\b)[^'"]*?from\s+['"](\.[^'"]+)['"]/gm),
      ...text.matchAll(/^\s*import\s+['"](\.[^'"]+)['"]/gm),
      ...text.matchAll(/\bimport\(\s*['"](\.[^'"]+)['"]\s*\)/g),
    ].map((m) => m[1] as string);
    for (const spec of specs) visit(join(dirname(file), spec.replace(/\.js$/, '.ts')));
  };
  for (const entry of entries) visit(entry);
  return [...seen].map((f) => f.slice(SRC.length + 1)).sort();
}

describe('import graph of the improve module', () => {
  it('the read functions reach no write path', () => {
    const reached = reach([join(SRC, 'improve/read.ts'), join(SRC, 'improve/patterns.ts'), join(SRC, 'improve/signals.ts'), join(SRC, 'improve/loosen.ts')]);
    expect(reached).toContain('improve/records.ts');
    for (const file of ['runtime/runtime.ts', 'runtime/human.ts', 'runtime/improve.ts', 'exec/executor.ts', 'exec/gates.ts', 'exec/interventions.ts', 'improve/propose.ts', 'improve/record-write.ts']) {
      expect(reached, file).not.toContain(file);
    }
  });

  it('no file of src/improve imports the UI or the CLI', () => {
    for (const name of readdirSync(join(SRC, 'improve'))) {
      const text = readFileSync(join(SRC, 'improve', name), 'utf8');
      expect(text, name).not.toMatch(/from\s+['"]\.\.\/(ui|cli)\//);
    }
  });

  it('the walker finds the session from the CLI command (control)', () => {
    expect(reach([join(SRC, 'cli/commands/improve.ts')])).toContain('improve/propose.ts');
  });
});
