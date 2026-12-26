// @module-tag protection
/** A task goes on as it would have when its operations cannot be recorded (AC5). */
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";
import { registerFactory } from "../../src/registry/registry.js";
import {
  cli,
  fakeDrivers,
  gateIdFrom,
  personEnv,
  taskIdFrom,
  useTemp,
  writeFactory,
} from "../runtime/helpers.js";
import { traceIn } from "./helpers.js";

const temp = useTemp();

async function setup() {
  const home = temp("home");
  const dir = writeFactory(temp("factory"), {
    name: "sample",
    repositories: [],
  });
  await registerFactory(dir, { env: personEnv({ OFS_HOME: home }) });
  const file = join(home, "telemetry.db");
  const ofs = (args: string[], env: NodeJS.ProcessEnv = {}) =>
    cli(args, { home, cwd: dir, driverFactory: fakeDrivers().factory, env });
  /** Runs a task through its gate to its end; what it said on the way. */
  const task = async (env?: NodeJS.ProcessEnv) => {
    const run = await ofs(["run", "Change it"], env);
    const end = await ofs(["answer", gateIdFrom(run.out), "approve"], env);
    return { id: taskIdFrom(run.out), run, end };
  };
  return { file, home, ofs, task };
}

/** The file as a later release may make it. */
function writeOther(file: string): void {
  const db = new DatabaseSync(file);
  db.exec("PRAGMA user_version = 99");
  db.close();
}

const SAID = "what the runtime's operations take is not recorded";

describe("a store of operations that cannot be used", () => {
  it.each([
    [
      "is damaged",
      (file: string) => writeFileSync(file, "no database".repeat(500)),
    ],
    ["cannot be written", (file: string) => mkdirSync(file)],
    ["is of another version", (file: string) => writeOther(file)],
  ])(
    "does nothing to the task when it %s, and is said once",
    async (_, spoil) => {
      const t = await setup();
      spoil(t.file);
      const { id, run, end } = await t.task();
      expect([run.code, end.code]).toEqual([0, 0]);
      expect(end.out).toContain("completed");
      // Both commands run in this process, each with a recording of its own.
      expect(run.err.split(SAID)).toHaveLength(2);
      expect(end.err).toBe("");
      const trace = await traceIn(t.home, id);
      expect(trace).toMatchObject({ state: "completed", unreadable: true });
      const text = await t.ofs(["trace", id]);
      expect(text.out).toContain("cannot be read");
      expect(text.out).toContain("stage implement #1");
    },
  );

  it("is not made when recording is off, and the task's trace says what is missing", async () => {
    const t = await setup();
    const { id, run } = await t.task({ OFS_TELEMETRY: "off" });
    expect(run.err).toBe("");
    expect(existsSync(t.file)).toBe(false);
    const { out } = await t.ofs(["trace", id]);
    expect(out).toContain("what the runtime did is not recorded for this task");
  });
});
