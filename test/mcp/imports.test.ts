/**
 * The MCP server's code cannot reach the human-only modules: no module under `src/mcp` (nor the
 * `ofs mcp` command) imports `runtime/human.ts`, `exec/gates.ts`, `exec/interventions.ts` or
 * `exec/resolve-task.ts`, directly or through another module. Also: the real detached spawn
 * leaves nothing attached.
 */
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { spawnDetached } from "../../src/mcp/autostart.js";
import { pidAlive } from "../../src/runtime/machine.js";

const SRC = resolve(dirname(fileURLToPath(import.meta.url)), "../../src");
const FORBIDDEN = [
  "runtime/human.ts",
  // Answering a gate as a delegate of a person (`ofs answer --as`, 331): the CLI only.
  "runtime/delegate.ts",
  // Writing the note on an open gate (`ofs gate note`, D-note-1): the CLI only. Reading one back
  // (`exec/gate-note.ts`) is not here: the gate records this server sends carry the note.
  "runtime/gate-note.ts",
  "exec/gate-note-write.ts",
  "exec/gates.ts",
  "exec/interventions.ts",
  // Accepting a change of a factory's files for a task (decision 257).
  "exec/factory-accept.ts",
  // Marking a failed task as finished by hand (`ofs resolve <task>`, 335).
  "runtime/resolve.ts",
  "exec/resolve-task.ts",
  "exec/index.ts",
  "cli/exit.ts",
  "cli/shared.ts",
  // Starting and dismissing a factory proposal (`ofs improve`) is human-only too.
  "runtime/improve.ts",
  "improve/propose.ts",
  "improve/record-write.ts",
];

/** Every relative module reached from `entries`: static `from`, bare `import '…'` and dynamic `import('…')`. */
function reach(entries: string[]): string[] {
  const seen = new Set<string>();
  const visit = (file: string) => {
    if (seen.has(file)) return;
    seen.add(file);
    const text = readFileSync(file, "utf8");
    const specs = [
      ...text.matchAll(
        /^\s*(?:import|export)[^'"]*?from\s+['"](\.[^'"]+)['"]/gm,
      ),
      ...text.matchAll(/^\s*import\s+['"](\.[^'"]+)['"]/gm),
      ...text.matchAll(/\bimport\(\s*['"](\.[^'"]+)['"]\s*\)/g),
    ].flatMap((m) => (m[1] === undefined ? [] : [m[1]]));
    for (const spec of specs)
      visit(join(dirname(file), spec.replace(/\.js$/, ".ts")));
  };
  for (const entry of entries) visit(entry);
  return [...seen]
    .map((f) => f.slice(SRC.length + 1).replaceAll("\\", "/"))
    .toSorted();
}

describe("import graph of the MCP server", () => {
  it("reaches no human-only module", () => {
    const entries = readdirSync(join(SRC, "mcp"))
      .filter((f) => f.endsWith(".ts"))
      .map((f) => join(SRC, "mcp", f));
    expect(entries.length).toBeGreaterThanOrEqual(4);
    entries.push(join(SRC, "cli/commands/mcp.ts"));
    const reached = reach(entries);
    // The walk follows imports for real: it reaches the runtime API and the store.
    expect(reached).toContain("runtime/api.ts");
    expect(reached).toContain("exec/store.ts");
    for (const file of FORBIDDEN) expect(reached, file).not.toContain(file);
    // No dynamic import anywhere in the server.
    for (const entry of entries)
      expect(readFileSync(entry, "utf8")).not.toMatch(/\bimport\(/);
  });

  it("the walker does find the human-only modules from the CLI (control)", () => {
    const fromAnswer = reach([join(SRC, "cli/commands/answer.ts")]);
    expect(fromAnswer).toContain("runtime/human.ts");
    expect(fromAnswer).toContain("runtime/delegate.ts");
    expect(reach([join(SRC, "cli/shared.ts")])).toContain("exec/gates.ts");
    const fromGate = reach([join(SRC, "cli/commands/gate.ts")]);
    expect(fromGate).toContain("runtime/gate-note.ts");
    expect(fromGate).toContain("exec/gate-note-write.ts");
    const fromResolve = reach([join(SRC, "cli/commands/resolve-task.ts")]);
    expect(fromResolve).toContain("runtime/resolve.ts");
    expect(fromResolve).toContain("exec/resolve-task.ts");
  });
});

describe("spawnDetached", () => {
  it("starts a detached process with no stdio that runs on its own", async () => {
    const started = spawnDetached({
      command: process.execPath,
      args: ["-e", "setTimeout(() => {}, 200)"],
      cwd: process.cwd(),
      env: process.env,
    });
    expect(started.pid).toBeGreaterThan(0);
    const { pid } = started;
    if (pid === undefined) throw new Error("no pid");
    const deadline = Date.now() + 10_000;
    while (pidAlive(pid) && Date.now() < deadline)
      await new Promise((r) => setTimeout(r, 50));
    expect(pidAlive(pid)).toBe(false);
  });
});
