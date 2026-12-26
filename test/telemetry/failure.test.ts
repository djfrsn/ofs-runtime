// @module-tag protection
/** A task goes on as it would have when its operations cannot be recorded (AC5). */
import { chmodSync, existsSync, mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";
import { registerFactory } from "../../src/registry/registry.js";
import { TelemetryStore } from "../../src/telemetry/store.js";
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

  it.each([
    ["cannot be read", (file: string) => mkdirSync(file), "cannot be read"],
    [
      "can only be read",
      (file: string) => {
        new TelemetryStore(dirname(file)).close();
        chmodSync(file, 0o444);
      },
      "cannot be written",
    ],
  ])(
    "lets a runner finish its task when it %s, and samples of its memory are missing",
    async (_, spoil, why) => {
      const t = await setup();
      const made = await t.ofs(["run", "Change it", "--detach"]);
      spoil(t.file);
      const ran = await t.ofs(["start", "--drain"]);
      expect(ran.code, ran.err).toBe(0);
      expect(ran.out.split(SAID)).toHaveLength(2);
      const trace = await traceIn(t.home, taskIdFrom(made.out));
      expect(trace.spans.map(({ name }) => name)).toContain("gate");
      const { code, out } = await t.ofs(["trace", "--memory"]);
      expect(code).toBe(0);
      expect(out).toContain(`samples are missing: telemetry.db ${why}`);
    },
  );

  it("is all that is said of memory when the file cannot be read, of now and of a moment", async () => {
    const t = await setup();
    mkdirSync(t.file);
    const only =
      /^memory .+\n {2}samples are missing: telemetry\.db cannot be read\n$/;
    expect((await t.ofs(["trace", "--memory"])).out).toMatch(only);
    const at = ["trace", "--memory", "--at", "2026-12-26T12:00:00Z"];
    expect((await t.ofs(at)).out).toMatch(only);
  });

  it("is not made when recording is off, and the task's trace says what is missing", async () => {
    const t = await setup();
    const { id, run } = await t.task({ OFS_TELEMETRY: "off" });
    expect(run.err).toBe("");
    await t.ofs(["start", "--drain"], { OFS_TELEMETRY: "off" });
    expect(existsSync(t.file)).toBe(false);
    const { out } = await t.ofs(["trace", id]);
    expect(out).toContain("what the runtime did is not recorded for this task");
  });
});
