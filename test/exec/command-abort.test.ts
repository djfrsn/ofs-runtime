/**
 * A command the runtime runs is stopped by an abort signal exactly as by its timeout: the shell
 * and what it started are killed, and the call returns. The executor aborts it when the task is
 * cancelled while the command runs, or the runtime process quits at once (docs/execution.md).
 */
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { runCommand } from "../../src/exec/commands.js";
import { Store } from "../../src/exec/store.js";
import { alive } from "../harness/helpers.js";
import { gone, hangingScript, pidWritten } from "../helpers/pid-file.js";
import { commandExecutor, commandFactory } from "./command-run.js";
import { useTempHome } from "./helpers.js";

const ctx = useTempHome();

const made: string[] = [];
afterEach(() => {
  for (const dir of made.splice(0))
    rmSync(dir, { recursive: true, force: true });
});

/** A folder with a script that writes its pid beside itself and then never ends. */
function hanging() {
  const dir = mkdtempSync(join(tmpdir(), "ofs-abort-"));
  made.push(dir);
  return { dir, ...hangingScript(dir) };
}

describe("a command and an abort signal", () => {
  it("kills the command and what it started when the signal aborts", async () => {
    const { dir, command, pidFile } = hanging();
    const controller = new AbortController();
    const run = runCommand(command, {
      cwd: dir,
      timeoutMs: 600_000,
      signal: controller.signal,
    });
    const pid = await pidWritten(pidFile);
    expect(alive(pid)).toBe(true);
    controller.abort();
    const result = await run;
    // Killed, and not by the timeout: the caller tells the two apart by its signal.
    expect(result.exitCode).not.toBe(0);
    expect(result.timedOut).toBe(false);
    expect(await gone(pid)).toBe(true);
  });

  it("stops a command at once when the signal was aborted before it started", async () => {
    const { dir, command } = hanging();
    const result = await runCommand(command, {
      cwd: dir,
      timeoutMs: 600_000,
      signal: AbortSignal.abort(),
    });
    expect(result.exitCode).not.toBe(0);
    expect(result.timedOut).toBe(false);
  });
});

// How a check, a gate's `openIf` and a `finally` step are run too.
describe.skipIf(process.platform === "win32")(
  "a command that a signal ends",
  () => {
    it("has no exit code, and one that exits with 128 plus a number has that one", async () => {
      const options = { cwd: ctx.home, timeoutMs: 600_000 };
      expect(await runCommand("echo out; kill -KILL $$", options)).toEqual({
        exitCode: null,
        timedOut: false,
        output: "out\n",
      });
      expect((await runCommand("exit 137", options)).exitCode).toBe(137);
    });
  },
);

describe("a command stage and a runtime that quits at once", () => {
  it("is logged as stopped, not as an error, and fails under the crash rule until ofs retry", async () => {
    const { command, pidFile } = hanging();
    const effective = commandFactory(ctx.home, { shell: "sh", command });
    const store = Store.open(effective);
    const executor = commandExecutor(effective, store);
    const task = executor.createTask("Measure the change.");
    const quit = new AbortController();
    const run = executor.run(task.id, {
      stop: quit.signal,
      quit: quit.signal,
    });
    await pidWritten(pidFile);
    quit.abort();
    expect(await run).toMatchObject({ status: "running", cut: "command" });
    const events = store.events(task.id);
    const types = events.map((e) => e.type);
    expect(types.slice(-2)).toEqual(["work.stopped", "runner.stopped"]);
    expect(events.at(-2)?.payload).toMatchObject({
      during: "command",
      reason: "quit",
    });
    expect(types).not.toContain("error");
    expect(types).not.toContain("command.ended");

    const next = await executor.run(task.id);
    expect(next.status).toBe("failed");
    expect(next.failureReason).toContain("`ofs retry` runs it again");
  });
});
