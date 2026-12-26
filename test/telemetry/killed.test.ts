// @module-tag data
/** A runner killed in the middle of a step: the trace stays readable and shows what was cut (AC3). */
import { spawn } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { registerFactory } from "../../src/registry/registry.js";
import { useBuiltCli } from "../helpers/built-cli.js";
import { gone, hangingScript, pidWritten } from "../helpers/pid-file.js";
import { cli, personEnv, taskIdFrom, useTemp } from "../runtime/helpers.js";
import { traceIn } from "./helpers.js";

const { entry: main } = useBuiltCli("quick");
const temp = useTemp("file");
const SHELL = process.platform === "win32" ? "cmd" : "sh";

/** A factory whose one stage runs `command`. */
function writeCommandFactory(dir: string, command: string): string {
  mkdirSync(join(dir, "workers", "foreman"), { recursive: true });
  writeFileSync(
    join(dir, "workers", "foreman", "worker.md"),
    "---\nworkerRole: foreman\n---\nYou run the factory.\n",
  );
  writeFileSync(
    join(dir, "factory.yaml"),
    `schemaVersion: "0.2.0"
name: hanging
repositories: []
workerDefaults:
  model: test-model
blueprint:
  worker: foreman
  start:
    to: work
  stages:
    work:
      worker: foreman
      prompt: The runtime runs a command.
      outputs: Nothing.
      x-ofs:
        run: ${JSON.stringify({ shell: SHELL, command, weight: 0 })}
      to: end
`,
  );
  return dir;
}

describe("a runner that is killed", () => {
  it("leaves the operation it was in, shown as interrupted, then and after the next runner", async () => {
    const home = temp("home");
    const { command, pidFile } = hangingScript(temp("script"));
    const env = personEnv({ OFS_HOME: home, OFS_HUMAN_NON_INTERACTIVE: "1" });
    await registerFactory(writeCommandFactory(temp("factory"), command), {
      env,
    });
    const made = await cli(["run", "x", "--detach", "--factory", "hanging"], {
      home,
    });
    const id = taskIdFrom(made.out);
    const runner = spawn(process.execPath, [main(), "start"], {
      env,
      stdio: "ignore",
    });
    const closed = new Promise((done) => {
      runner.on("close", done);
    });
    const steps = async () =>
      (await traceIn(home, id)).spans.filter(
        ({ facts }) => facts?.["phase"] === "command",
      );
    const pid = await pidWritten(pidFile);
    try {
      // Its start is written a moment after it began.
      await vi.waitFor(async () => {
        const [step] = await steps();
        expect(step).toMatchObject({ name: "step.run" });
        expect(step?.durationMs).toBeUndefined();
      });
    } finally {
      runner.kill("SIGKILL");
      await closed;
      // On Windows a killed runner's command goes on to its end (docs/execution.md): this one has none.
      if (process.platform === "win32") process.kill(pid, "SIGKILL");
    }
    expect(await gone(pid)).toBe(true);
    expect(await steps()).toMatchObject([{ end: "interrupted" }]);
    const { out } = await cli(["trace", id], { home });
    expect(out).toMatch(/step\.run command: .+, interrupted\n/);
    // Another process that records closes it in the store too, and changes nothing of it.
    const [before] = await steps();
    await cli(["start", "--drain"], { home });
    expect((await steps())[0]).toEqual(before);
  });
});
