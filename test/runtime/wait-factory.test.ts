/**
 * `examples/wait-factory` end to end with the scripted agent and a fake clock: the wait runs its
 * command on the interval until it succeeds, the task holds no run slot in between, and the
 * `x-ofs.finally` step runs when the task reaches its end.
 *
 * The clock is the runtime's (every state store reads it), moved on by a short real interval, so
 * the foreground wait of `ofs run` ends after a few milliseconds and not after half a minute.
 */
import { cpSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { reply, type FakeRule } from "../../src/exec/fake-agent.js";
import { Store } from "../../src/exec/store.js";
import type { OfsEvent } from "../../src/exec/events.js";
import {
  cli,
  fakeDrivers,
  gitIn,
  makeRepo,
  taskIdFrom,
  useTemp,
  saysOf,
} from "./helpers.js";

const temp = useTemp();
const EXAMPLE = fileURLToPath(
  new URL("../../examples/wait-factory", import.meta.url),
);

/** The scripted agent: a small change, then a report. The command stage gets no rule. */
const RULES: FakeRule[] = [
  {
    kind: "stage",
    stage: "implement",
    reply: reply.done(
      { summary: "added a greeting" },
      { files: { "greet.js": "function greet() {\n  return 'hi';\n}\n" } },
    ),
  },
  { kind: "stage", stage: "report", reply: reply.done({ report: "done" }) },
];

/**
 * A clock that jumps 30 seconds (the wait's interval) every 100 real milliseconds, so a wait of
 * any length is over in the time a few polls take.
 *
 * The step is per 100 ms and not per 5 ms because the whole wait has a budget: the example gives
 * the stage `timeoutSeconds: 1800`, which is 60 steps, and at one step per 5 ms a worker that the
 * machine starves for a third of a second would see the budget spent before its second run and
 * fail the task for waiting too long. At 100 ms the three runs this test needs cost about 200 ms
 * of real time and the budget is 6 s, which a loaded machine does not eat.
 */
function movingClock() {
  let now = 1_700_000_000_000;
  const timer = setInterval(() => {
    now += 30_000;
  }, 100);
  timer.unref();
  return { now: () => now, stop: () => clearInterval(timer) };
}

async function setup() {
  const home = temp("home");
  const factory = join(temp("factory"), "wait-factory");
  cpSync(EXAMPLE, factory, { recursive: true });
  const repo = makeRepo(
    join(temp("app"), "app"),
    "git@github.com:example/demo-app.git",
  );
  writeFileSync(join(repo, "greet.js"), "function greet() {}\n");
  gitIn(repo, "add", ".");
  gitIn(repo, "commit", "-q", "-m", "greet");
  const drivers = fakeDrivers(RULES);
  const registered = await cli(
    ["register", factory, "--checkout", `example/demo-app=${repo}`],
    { home },
  );
  expect(registered.code, registered.out + registered.err).toBe(0);
  return { home, factory, drivers, repo };
}

/** Reads something from the factory's state store and closes it again. */
function store<T>(home: string, factory: string, read: (s: Store) => T): T {
  const opened = Store.open(
    { name: "wait-factory", root: factory },
    { env: { OFS_HOME: home } },
  );
  try {
    return read(opened);
  } finally {
    opened.close();
  }
}

const typesOf = (events: readonly OfsEvent[]) => events.map((e) => e.type);

describe("examples/wait-factory", () => {
  it("validates", async () => {
    const r = await cli(["validate", EXAMPLE], { home: temp("home") });
    expect(r.err).toBe("");
    expect(r.code).toBe(0);
  });

  it("waits until the command succeeds, then runs the finally step", async () => {
    const { home, factory, drivers, repo } = await setup();
    const clock = movingClock();
    let taskId = "";
    try {
      const run = await cli(["run", "Add a greeting."], {
        home,
        cwd: repo,
        driverFactory: drivers.factory,
        runtime: { now: clock.now, pollMs: 2 },
      });
      taskId = taskIdFrom(run.out);
      expect(run.out).toMatch(saysOf(taskId, "completed"));
      // The foreground wait says what it waits for, with the time, on standard error.
      expect(run.err).toContain("waits for the next run of its command stage");
      expect(run.err).toMatch(/due at \d{4}-\d{2}-\d{2}T/);
    } finally {
      clock.stop();
    }

    const events = store(home, factory, (s) => s.events(taskId));
    const ofWait = events.filter((e) => e.stage === "wait_for_build");
    // Three runs of the one visit: two that asked for another, one that succeeded.
    expect(ofWait.filter((e) => e.type === "command.started")).toHaveLength(3);
    expect(
      ofWait.filter((e) => e.type === "command.retry_scheduled"),
    ).toHaveLength(2);
    expect(ofWait.filter((e) => e.type === "visit.counted")).toHaveLength(1);
    // No agent turn and no session for the wait.
    expect(typesOf(ofWait)).not.toContain("turn.completed");
    expect(typesOf(ofWait)).not.toContain("session.started");
    // The outputs are the successful run's.
    const accepted = ofWait.find((e) => e.type === "output.accepted");
    expect(
      accepted?.type === "output.accepted" ? accepted.payload.outputs : null,
    ).toEqual({ runs: 3 });

    // The step of `x-ofs.finally` ran once, after the end, and wrote its line in the task folder.
    const steps = events.filter((e) => e.type === "finally.ended");
    expect(steps).toHaveLength(1);
    expect(
      steps[0]?.type === "finally.ended" ? steps[0].payload.result : "",
    ).toBe("success");
    expect(typesOf(events).indexOf("task.completed")).toBeLessThan(
      typesOf(events).indexOf("finally.started"),
    );
    const workspace = store(home, factory, (s) =>
      join(s.paths.workspaces, taskId),
    );
    expect(readFileSync(join(workspace, "ended.log"), "utf8")).toBe(
      `${taskId} completed \n`,
    );
    // The counter of the wait is in the task folder, not in the task's worktree.
    expect(existsSync(join(workspace, "build.runs"))).toBe(true);
    expect(existsSync(join(workspace, "demo-app", "build.runs"))).toBe(false);
    expect(gitIn(join(workspace, "demo-app"), "status", "--porcelain")).toBe(
      "",
    );
  });
});
