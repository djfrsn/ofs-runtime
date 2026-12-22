/**
 * A command the runtime runs is stopped by an abort signal exactly as by its timeout: the shell
 * and what it started are killed, and the call returns. The executor aborts it when the task is
 * cancelled while the command runs (docs/execution.md).
 */
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { runCommand } from "../../src/exec/commands.js";
import { alive } from "../harness/helpers.js";
import { gone, hangingScript, pidWritten } from "../helpers/pid-file.js";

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
