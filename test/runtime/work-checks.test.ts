/**
 * A stage's check under the machine's work pool: it waits for its units before it starts, the
 * wait is an event and the task's `waiting` field, and a factory's declared weight is asked for.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { buildAgentEnv } from "../../src/harness/env.js";
import { WorkPool } from "../../src/runtime/work-pool.js";
import { readWorkPool } from "../../src/runtime/work-status.js";
import {
  cli,
  fakeDrivers,
  parseJson,
  useTemp,
  writeFactory,
} from "./helpers.js";

const temp = useTemp();

const tasksSchema = z.array(
  z.object({
    id: z.string(),
    status: z.string(),
    waiting: z.string().optional(),
  }),
);
const eventSchema = z.object({
  type: z.string(),
  stage: z.string().optional(),
  payload: z.record(z.string(), z.unknown()),
});

/** `check` replaces the sample factory's check lines (its `run` and what follows it). */
async function setup(check?: string) {
  const home = temp("home");
  const factory = writeFactory(temp("factory"), {
    name: "pooled",
    repositories: [],
  });
  if (check !== undefined) {
    const file = join(factory, "factory.yaml");
    writeFileSync(
      file,
      readFileSync(file, "utf8").replace("run: test -f change.txt", check),
    );
  }
  const opts = { home, cwd: factory, driverFactory: fakeDrivers().factory };
  const registered = await cli(["register", factory], { home });
  expect(registered.code, registered.err).toBe(0);
  return { home, opts };
}

async function tasks(home: string) {
  const listed = await cli(["tasks", "--json"], { home });
  return parseJson(tasksSchema, listed.out);
}

describe("a check under the work pool", () => {
  it("runs at once when the pool has room, and leaves a measured run", async () => {
    const { home, opts } = await setup();
    const run = await cli(["run", "Make the change."], opts);
    expect(run.code, run.out + run.err).toBe(0);
    const [task] = await tasks(home);
    const log = await cli(["log", task?.id ?? "", "--json"], { home });
    const events = log.out
      .trim()
      .split("\n")
      .map((line) => parseJson(eventSchema, line));
    expect(
      events.some(
        (e) => e.type === "check.ran" && e.payload["passed"] === true,
      ),
    ).toBe(true);
    expect(events.some((e) => e.type === "work.waited")).toBe(false);
    const history =
      readWorkPool({ OFS_HOME: home }, { history: true }).history ?? [];
    expect(history).toHaveLength(1);
    expect(history[0]).toMatchObject({
      kind: "check",
      runs: 1,
      lastExitCode: 0,
    });
    expect(history[0]?.key).toMatch(/ check change-file$/);
  });

  it("waits for its units, says so on the task, and records the wait", async () => {
    const { home, opts } = await setup();
    const pool = WorkPool.open({ OFS_HOME: home });
    const whole = await pool.enter({
      kind: "exec",
      label: "the suite",
      key: "suite",
      weight: "all",
    });
    const running = cli(["run", "Make the change."], opts);
    let waiting: string | undefined;
    while (waiting === undefined) {
      await new Promise((r) => setTimeout(r, 20));
      waiting = (await tasks(home))[0]?.waiting;
    }
    expect(waiting).toBe(
      `for 1 work unit to run check change-file (${whole.size} of ${whole.size} in use)`,
    );
    const [task] = await tasks(home);
    const shown = await cli(["show", task?.id ?? ""], { home });
    expect(shown.out).toContain(`  waiting: ${waiting}\n`);
    whole.done();
    pool.close();
    const run = await running;
    expect(run.code, run.out + run.err).toBe(0);
    const log = await cli(["log", task?.id ?? "", "--json"], { home });
    const events = log.out
      .trim()
      .split("\n")
      .map((line) => parseJson(eventSchema, line));
    const waited = events.find((e) => e.type === "work.waited");
    expect(waited).toMatchObject({
      stage: "implement",
      payload: {
        kind: "check",
        name: "check change-file",
        units: 1,
        size: whole.size,
        behind: [{ label: "the suite", units: whole.size }],
      },
    });
    const ran = events.find((e) => e.type === "check.ran");
    // The wait is not the check's time.
    expect(Number(ran?.payload["durationMs"])).toBeLessThan(
      Number(waited?.payload["waitedMs"]) + 5000,
    );
    expect(events.findIndex((e) => e.type === "work.waited")).toBeLessThan(
      events.findIndex((e) => e.type === "check.ran"),
    );
    expect((await tasks(home))[0]?.waiting).toBe(undefined);
  });

  it("gives its place up when the task is cancelled while it waits", async () => {
    const { home, opts } = await setup();
    const pool = WorkPool.open({ OFS_HOME: home });
    const whole = await pool.enter({
      kind: "exec",
      label: "the suite",
      key: "suite",
      weight: "all",
    });
    const running = cli(["run", "Make the change."], opts);
    let waiting: string | undefined;
    while (waiting === undefined) {
      await new Promise((r) => setTimeout(r, 20));
      waiting = (await tasks(home))[0]?.waiting;
    }
    const [task] = await tasks(home);
    const cancelled = await cli(["cancel", task?.id ?? "", "--reason", "no"], {
      home,
    });
    expect(cancelled.code, cancelled.err).toBe(0);
    // The run ends while the pool is still held: the wait did not have to be granted first.
    await running;
    expect((await tasks(home))[0]?.status).toBe("cancelled");
    expect(readWorkPool({ OFS_HOME: home }).waiters).toEqual([]);
    const log = await cli(["log", task?.id ?? "", "--json"], { home });
    expect(log.out).not.toContain('"check.ran"');
    whole.done();
    pool.close();
  });
});

describe("the weight a check declares", () => {
  it("asks for the weight the factory declared and tells the check its units", async () => {
    const { home, opts } = await setup(
      "run: test -f change.txt && node -e \"process.exit(process.env.OFS_UNITS==='2'?0:1)\"\n            weight: 2",
    );
    const run = await cli(["run", "Make the change."], opts);
    expect(run.code, run.out + run.err).toBe(0);
    const status = readWorkPool({ OFS_HOME: home }, { history: true });
    expect(status.history?.[0]).toMatchObject({ lastExitCode: 0 });
  });

  it("does not put a check of weight 0 through the pool", async () => {
    const { home, opts } = await setup(
      'run: test -f change.txt && node -e "process.exit(process.env.OFS_UNITS===undefined?0:1)"\n            weight: 0',
    );
    const pool = WorkPool.open({ OFS_HOME: home });
    const whole = await pool.enter({
      kind: "exec",
      label: "the suite",
      key: "suite",
      weight: "all",
    });
    const run = await cli(["run", "Make the change."], opts);
    expect(run.code, run.out + run.err).toBe(0);
    whole.done();
    pool.close();
  });

  it("refuses a weight that is neither a whole number nor all", async () => {
    const home = temp("home");
    const factory = writeFactory(temp("factory"), {
      name: "pooled",
      repositories: [],
    });
    const file = join(factory, "factory.yaml");
    writeFileSync(
      file,
      readFileSync(file, "utf8").replace(
        "run: test -f change.txt",
        "run: test -f change.txt\n            weight: many",
      ),
    );
    const validated = await cli(["validate", factory], { home });
    expect(validated.code).not.toBe(0);
    expect(validated.out + validated.err).toContain("weight");
  });
});

describe("a machine that measures no processor time", () => {
  it("says so: the run is kept as not measured and weights stay as declared", async () => {
    const home = temp("home");
    const pool = WorkPool.open({ OFS_HOME: home });
    for (let i = 0; i < 3; i += 1)
      (
        await pool.enter({
          kind: "exec",
          label: "the suite",
          key: "exec - the suite",
          weight: 2,
        })
      ).done({ wallMs: 4000, exitCode: 0 });
    // Three runs without a processor time teach nothing: the declared weight stays.
    const next = await pool.enter({
      kind: "exec",
      label: "the suite",
      key: "exec - the suite",
      weight: 2,
    });
    expect(next.units).toBe(2);
    next.done();
    pool.close();
    const status = readWorkPool(
      { OFS_HOME: home },
      { history: true, platform: "win32" },
    );
    expect(status.cpuMeasured).toBe(false);
    expect(status.history?.[0]).not.toHaveProperty("cpuMs");
    expect(status.history?.[0]).not.toHaveProperty("width");
    expect(
      readWorkPool({ OFS_HOME: home }, { platform: "linux" }),
    ).toMatchObject({ cpuMeasured: true });
    const shown = await cli(["pool", "--history"], { home });
    expect(shown.out).toContain("processor not measured, not learned yet");
    expect(shown.out).toContain(
      process.platform === "win32"
        ? "weights: as declared (processor time is not measured on Windows)"
        : "weights: learned from what commands measure",
    );
  });
});

describe("what holds units of the pool and what does not", () => {
  it("an agent's environment never says it holds units", () => {
    const env = buildAgentEnv({ OFS_UNITS: "10", PATH: "/bin" }, { strip: [] });
    expect(env).toEqual(expect.objectContaining({ PATH: "/bin" }));
    expect(env).not.toHaveProperty("OFS_UNITS");
  });
});
