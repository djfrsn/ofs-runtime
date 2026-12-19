/**
 * The control room cannot act: its server and `ofs ui` command reach no human-only module and no
 * module that runs tasks, and the page's code writes no log text as HTML.
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const SRC = resolve(dirname(fileURLToPath(import.meta.url)), "../../src");

/**
 * Every relative module reached from `entries` at run time: static `from`, bare `import '…'` and
 * dynamic `import('…')`. `import type` / `export type` lines are skipped: TypeScript erases them,
 * so they load nothing (e.g. `cli/context.ts` names `RuntimeOptions` as a type only).
 */
function reach(entries: string[], options: { types?: boolean } = {}): string[] {
  const seen = new Set<string>();
  const visit = (file: string) => {
    if (seen.has(file)) return;
    seen.add(file);
    const text = readFileSync(file, "utf8");
    const specs = [
      ...text.matchAll(
        options.types
          ? /^\s*(?:import|export)[^'"]*?from\s+['"](\.[^'"]+)['"]/gm
          : /^\s*(?:import|export)(?!\s+type\s)[^'"]*?from\s+['"](\.[^'"]+)['"]/gm,
      ),
      ...text.matchAll(/^\s*import\s+['"](\.[^'"]+)['"]/gm),
      ...text.matchAll(/\bimport\(\s*['"](\.[^'"]+)['"]\s*\)/g),
    ].map((m) => {
      const spec = m[1];
      // Every pattern above captures the specifier, so a match without one is a broken pattern.
      if (spec === undefined) throw new Error(`no specifier in ${m[0]}`);
      return spec;
    });
    for (const spec of specs)
      visit(join(dirname(file), spec.replace(/\.js$/, ".ts")));
  };
  for (const entry of entries) visit(entry);
  return [...seen]
    .map((f) => f.slice(SRC.length + 1).replaceAll("\\", "/"))
    .toSorted();
}

function files(dir: string, ext: RegExp): string[] {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    return statSync(p).isDirectory()
      ? files(p, ext)
      : ext.test(name)
        ? [p]
        : [];
  });
}

const HUMAN_ONLY = [
  "runtime/human.ts",
  "exec/gates.ts",
  "exec/interventions.ts",
  "exec/index.ts",
  "cli/exit.ts",
  "cli/shared.ts",
];
const RUNS_TASKS = [
  "runtime/runtime.ts",
  "runtime/run.ts",
  "exec/executor.ts",
  "exec/fake-agent.ts",
  "ui/fixture/make-fixture-home.ts",
];
/** Starts a proposal session, or writes a proposal record: the Improve view reads, and nothing else. */
const WRITES_PROPOSALS = [
  "improve/propose.ts",
  "improve/prompt.ts",
  "improve/record-write.ts",
  "runtime/improve.ts",
];

describe("import graph of the control room", () => {
  it("reaches no human-only module and nothing that runs a task", () => {
    const entries = [
      ...files(join(SRC, "ui/server"), /\.ts$/),
      join(SRC, "cli/commands/ui.ts"),
    ];
    expect(entries.length).toBeGreaterThanOrEqual(8);
    const reached = reach(entries);
    // The walk follows imports for real: it reaches the read layer and the store.
    expect(reached).toContain("runtime/read.ts");
    expect(reached).toContain("exec/store.ts");
    // The Improve view's read functions are reached; nothing that proposes or records is.
    expect(reached).toContain("improve/read.ts");
    for (const file of [...HUMAN_ONLY, ...RUNS_TASKS, ...WRITES_PROPOSALS])
      expect(reached, file).not.toContain(file);
    expect(reached).not.toContain("runtime/api.ts");
    // Not even a type-only import leads to a human-only module or to a module that writes a record.
    const withTypes = reach(entries, { types: true });
    for (const file of [
      ...HUMAN_ONLY,
      "improve/record-write.ts",
      "runtime/improve.ts",
    ])
      expect(withTypes, file).not.toContain(file);
  });

  it("the only way to runtime.ts is a type-only import", () => {
    expect(readFileSync(join(SRC, "cli/context.ts"), "utf8")).toMatch(
      /^import type \{ RuntimeOptions \} from ["']\.\.\/runtime\/runtime\.js["'];$/m,
    );
    expect(readFileSync(join(SRC, "cli/context.ts"), "utf8")).not.toMatch(
      /^import (?!type )/m,
    );
  });

  it("the walker does find human.ts from the fixture script (control)", () => {
    expect(reach([join(SRC, "ui/fixture/make-fixture-home.ts")])).toContain(
      "runtime/human.ts",
    );
  });
});

describe("the page writes log text only as text", () => {
  const client = files(join(SRC, "ui/web"), /\.(ts|html|css)$/);

  it("uses no HTML sink, no inline handler, no inline style, no eval", () => {
    expect(client.length).toBeGreaterThanOrEqual(10);
    for (const file of client) {
      const text = readFileSync(file, "utf8");
      for (const sink of [
        /\binnerHTML\b/,
        /\bouterHTML\b/,
        /insertAdjacentHTML/,
        /document\.write/,
        /createContextualFragment/,
        /\beval\(/,
        /new Function\(/,
      ]) {
        expect(text, `${file}: ${sink}`).not.toMatch(sink);
      }
      if (file.endsWith(".html")) {
        expect(text, file).not.toMatch(/\sstyle=/i);
        expect(text, file).not.toMatch(/\son[a-z]+=/i);
        expect(text, file).not.toMatch(/<script(?![^>]*\bsrc=)[^>]*>/i);
        expect(text, file).not.toMatch(/https?:\/\//);
      }
    }
  });

  it("loads nothing from another origin", () => {
    for (const file of client) {
      const text = readFileSync(file, "utf8");
      expect(text, file).not.toMatch(
        /(?:src|href)\s*=\s*["']\s*(?:https?:)?\/\//i,
      );
      expect(text, file).not.toMatch(/@import|url\(\s*["']?(?:https?:)?\/\//i);
      expect(text, file).not.toMatch(/fetch\(\s*["'`]https?:/);
    }
  });
});
