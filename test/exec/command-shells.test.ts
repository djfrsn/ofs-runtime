/**
 * Each shell a command stage may name, run for real on a machine that has it: the command
 * writes the outputs file in its shell's own syntax for a variable (`$OFS_OUTPUTS_FILE`,
 * `$env:OFS_OUTPUTS_FILE`, `%OFS_OUTPUTS_FILE%`), its exit code is the one the stage maps, and
 * the runtime stops it, with what it started, at its timeout. The Windows job has all five
 * shells (Git for Windows' `sh` and `bash`); macOS and Linux have `sh` and `bash`, and `pwsh`
 * where it is installed.
 *
 * The tests run beside each other, since each mostly waits for its shell: they share one home, and
 * each has a factory, and so a store and a workspace, of its own. On Windows they run one after
 * another: with several shells starting at once, the timeout's `taskkill` can come while a shell is
 * starting its program, and then misses it.
 */
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { RunShell } from "../../src/exec/config.js";
import type { OfsEvent } from "../../src/exec/events.js";
import { Executor } from "../../src/exec/executor.js";
import { FakeAgent, reply, scriptTable } from "../../src/exec/fake-agent.js";
import { shellFound } from "../../src/exec/shells.js";
import { Store } from "../../src/exec/store.js";
import type { Json, JsonObject } from "../../src/model/types.js";
import { drive, makeFactory } from "./helpers.js";

let home: string;
beforeAll(() => {
  home = mkdtempSync(join(tmpdir(), "ofs-shells-"));
  vi.stubEnv("OFS_HOME", home);
});
afterAll(() => {
  vi.unstubAllEnvs();
  rmSync(home, { recursive: true, force: true });
});

/** What a test runs, in the syntax of one shell. */
interface ShellCase {
  shell: RunShell;
  /** Writes `{"files": 3}` to the outputs file. */
  writeOutputs: string;
  /** Ends with exit code 3, from a native program the shell started. */
  nativeExit3: string;
  /** Ends with exit code 2, from the shell itself. */
  shellExit2: string;
  /** Runs for 30 seconds, in a program the shell started. */
  sleep: string;
  /** Joins two commands into one that runs both (a new line is the end of the command in cmd). */
  joiner: string;
}

const NODE_EXIT_3 = 'node -e "process.exit(3)"';

const CASES: ShellCase[] = [
  {
    shell: "sh",
    writeOutputs: `printf %s '{"files": 3}' > "$OFS_OUTPUTS_FILE"`,
    nativeExit3: NODE_EXIT_3,
    shellExit2: "exit 2",
    sleep: "sleep 30",
    joiner: "\n",
  },
  {
    shell: "bash",
    writeOutputs: `printf %s '{"files": 3}' > "$OFS_OUTPUTS_FILE"`,
    nativeExit3: NODE_EXIT_3,
    shellExit2: "exit 2",
    sleep: "sleep 30",
    joiner: "\n",
  },
  ...(["pwsh", "powershell"] as const).map((shell) => ({
    shell,
    // A .NET call, not Set-Content: under Windows PowerShell 5.1 on the Windows runner a
    // command with Set-Content ran past the test's 20 s, while the others took under 1 s.
    writeOutputs: `[IO.File]::WriteAllText($env:OFS_OUTPUTS_FILE, '{"files": 3}')`,
    nativeExit3: NODE_EXIT_3,
    shellExit2: "exit 2",
    sleep: 'node -e "setTimeout(() => {}, 30000)"',
    joiner: "\n",
  })),
  {
    shell: "cmd",
    writeOutputs: `echo {"files": 3}> "%OFS_OUTPUTS_FILE%"`,
    nativeExit3: NODE_EXIT_3,
    shellExit2: "exit /b 2",
    sleep: "ping -n 31 127.0.0.1 >nul",
    joiner: " & ",
  },
];

/** `report` (an agent stage) and `measure` (the command stage with `run`), then end. */
function factory(name: string, spec: JsonObject) {
  return makeFactory({
    name,
    root: join(home, "checkouts", name),
    workers: { foreman: { role: "foreman" } },
    blueprint: {
      worker: "foreman",
      start: "report",
      stages: {
        report: { worker: "foreman", prompt: "Say what.", to: "measure" },
        measure: {
          worker: "foreman",
          prompt: "The command measures.",
          outputs: "What the command wrote.",
          x: { run: spec },
          to: "end",
        },
      },
    },
  });
}

interface Ran {
  status: string;
  failureReason: string | undefined;
  outputs: Json | undefined;
  events: OfsEvent[];
}

let runs = 0;

async function run(spec: JsonObject): Promise<Ran> {
  runs += 1;
  const effective = factory(`shells-${runs}`, spec);
  const store = Store.open(effective);
  const executor = new Executor({
    factory: effective,
    store,
    driver: new FakeAgent(
      scriptTable([
        { kind: "stage", stage: "report", reply: reply.done({ what: "x" }) },
      ]),
      { sessions: store.sessions },
    ),
  });
  const task = executor.createTask("Measure.");
  const { outcome } = await drive(executor, task.id, []);
  const events = store.events(task.id);
  const accepted = events.find(
    (e) => e.type === "output.accepted" && e.stage === "measure",
  );
  store.close();
  return {
    status: outcome.status,
    failureReason: outcome.failureReason,
    outputs:
      accepted?.type === "output.accepted"
        ? accepted.payload.outputs
        : undefined,
    events,
  };
}

for (const c of CASES) {
  describe.skipIf(!shellFound(c.shell))(
    `a command stage run by ${c.shell}`,
    { concurrent: process.platform !== "win32" },
    () => {
      it("takes the outputs the command wrote in its shell's syntax", async () => {
        const result = await run({ shell: c.shell, command: c.writeOutputs });
        expect(result.failureReason).toBeUndefined();
        expect(result.outputs).toEqual({ files: 3 });
      });

      it("gets a native program's exit code, which the stage maps to success", async () => {
        const result = await run({
          shell: c.shell,
          command: `${c.writeOutputs}${c.joiner}${c.nativeExit3}`,
          exitCodes: { 3: "success" },
        });
        expect(result.failureReason).toBeUndefined();
        expect(result.outputs).toEqual({ files: 3 });
      });

      it("gets the shell's own exit code, which the stage maps to fail", async () => {
        const result = await run({
          shell: c.shell,
          command: c.shellExit2,
          exitCodes: { 0: "success", 2: "fail" },
        });
        expect(result.status).toBe("failed");
        expect(result.failureReason).toContain("exit code 2");
      });

      it("gets the exit code of a command that succeeded", async () => {
        const result = await run({
          shell: c.shell,
          command: 'node -e "process.exit(0)"',
        });
        expect(result.failureReason).toBeUndefined();
        expect(result.status).toBe("completed");
      });

      it("stops the command and the program it started at the timeout", async () => {
        const started = Date.now();
        const result = await run({
          shell: c.shell,
          command: c.sleep,
          timeoutSeconds: 1,
        });
        // The output pipes close only when every process holding them has ended: a program the
        // shell started and the runtime missed would keep the run waiting its full 30 seconds.
        expect(Date.now() - started).toBeLessThan(15_000);
        expect(result.status).toBe("failed");
        expect(result.failureReason).toContain("killed after 1s");
      }, 30_000);
    },
  );
}
