// @module-tag protection
/**
 * The MCP server's code cannot reach the human-only modules: no module under `src/mcp` (nor the
 * `ofs mcp` command) imports `runtime/human.ts`, `exec/gates.ts`, `exec/interventions.ts` or
 * `exec/resolve-task.ts`, directly or through another module. Also: the real detached spawn
 * leaves nothing attached.
 */
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { spawnDetached } from "../../src/mcp/autostart.js";
import { pidAlive } from "../../src/runtime/machine.js";

const SRC = resolve(dirname(fileURLToPath(import.meta.url)), "../../src");
const FORBIDDEN = [
  "runtime/human.ts",
  // Answering a gate as a delegate of a person (`ofs answer --as`, 331): the CLI only.
  "runtime/delegate.ts",
  // Writing the note on an open gate (`ofs gate note`, 391): the CLI only. Reading one back
  // (`exec/gate-note.ts`) is not here: the gate records this server sends carry the note.
  "runtime/gate-note.ts",
  "exec/gate-note-write.ts",
  "exec/gates.ts",
  "exec/interventions.ts",
  // Writing a person's message to a running task (`ofs say`); reading them back is not here.
  "exec/message-send.ts",
  // Accepting a change of a factory's files for a task (decision 257).
  "exec/factory-accept.ts",
  "runtime/accept-change.ts",
  "runtime/delegate-accept.ts",
  // Cancelling, retrying and writing to a task, for a person and for a delegate given the command.
  "runtime/task-commands.ts",
  "runtime/delegate-commands.ts",
  // Opening a finished task again (`ofs reopen`); planning it (`exec/reopen-plan.ts`) only reads.
  "runtime/reopen.ts",
  "exec/reopen.ts",
  // Marking a failed task as finished by hand (`ofs resolve <task>`, 335).
  "runtime/resolve.ts",
  "exec/resolve-task.ts",
  "exec/index.ts",
  // The CLI modules that reach the human-only ones: the terminal check of a person's command,
  // and the error printer, which holds every error type of the runtime (371).
  "cli/human-terminal.ts",
  "cli/report-error.ts",
  // Starting and dismissing a factory proposal (`ofs improve`) is human-only too.
  "runtime/improve.ts",
  "runtime/approve-proposal.ts",
  "improve/record-write.ts",
  // Dismissing a group of complaints and starting its fix (`ofs complaints`).
  "runtime/complaints.ts",
  // Accepting a benchmark task, or leaving it out (`ofs bench accept`): the CLI only.
  "runtime/bench-decide.ts",
  // Installing and enabling a plugin (docs/plugins.md): the CLI only.
  "plugins/store.ts",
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
    // Every dynamic import names its module as a string, so the walk above follows it: the
    // command file imports its own implementation that way (371), and no module of the
    // server may import anything the walk cannot see.
    for (const entry of entries)
      expect(readFileSync(entry, "utf8")).not.toMatch(/\bimport\(\s*[^'"]/);
    for (const entry of entries.filter((e) => e.includes(`${sep}mcp${sep}`)))
      expect(readFileSync(entry, "utf8")).not.toMatch(/\bimport\(/);
  });

  it("the walker does find the human-only modules from the CLI (control)", () => {
    const fromAnswer = reach([join(SRC, "cli/commands/answer.ts")]);
    expect(fromAnswer).toContain("runtime/human.ts");
    expect(fromAnswer).toContain("runtime/delegate.ts");
    expect(reach([join(SRC, "cli/report-error.ts")])).toContain(
      "exec/gates.ts",
    );
    expect(reach([join(SRC, "cli/commands/say.ts")])).toContain(
      "exec/message-send.ts",
    );
    const fromGate = reach([join(SRC, "cli/commands/gate.ts")]);
    expect(fromGate).toContain("runtime/gate-note.ts");
    expect(fromGate).toContain("exec/gate-note-write.ts");
    const fromResolve = reach([join(SRC, "cli/commands/resolve.ts")]);
    expect(fromResolve).toContain("runtime/resolve.ts");
    expect(fromResolve).toContain("exec/resolve-task.ts");
  });
});

describe("spawnDetached", () => {
  it("starts a detached process with no stdio that runs on its own", async ({
    onTestFinished,
  }) => {
    const cwd = mkdtempSync(join(tmpdir(), "ofs-detached-"));
    onTestFinished(() => rmSync(cwd, { recursive: true, force: true }));
    const started = spawnDetached({
      command: process.execPath,
      args: [
        "-e",
        // Resolve the marker from the requested cwd, then release the Windows
        // directory handle before publishing completion and exiting.
        `const done = require("node:path").resolve("done");
         process.chdir("..");
         setImmediate(() => require("node:fs").writeFileSync(done, String(process.pid)));`,
      ],
      cwd,
      env: process.env,
    });
    expect(started.pid).toBeGreaterThan(0);
    const { pid } = started;
    if (pid === undefined) throw new Error("no pid");
    const deadline = Date.now() + 10_000;
    while (pidAlive(pid) && Date.now() < deadline)
      await new Promise((r) => setTimeout(r, 50));
    expect(pidAlive(pid)).toBe(false);
    expect(readFileSync(join(cwd, "done"), "utf8")).toBe(String(pid));
  });
});
