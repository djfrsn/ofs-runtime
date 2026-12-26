/**
 * `ofs stop` and `ofs restart` in process, where no process has to exit: what they say when there
 * is nothing to stop, when the process cannot be asked, and when they refuse. The real processes
 * are in stop-process.test.ts.
 */
import { writeFileSync } from "node:fs";
import { userInfo } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { describe, expect, it, vi } from "vitest";
import { reply } from "../../src/exec/fake-agent.js";
import { registerFactory } from "../../src/registry/registry.js";
import { MachineState } from "../../src/runtime/machine.js";
import { openRuntime } from "../../src/runtime/runtime.js";
import { runStartLoop } from "../../src/runtime/start.js";
import { DEAD_PID } from "../helpers/dead-pid.js";
import {
  cli,
  fakeDrivers,
  personEnv,
  present,
  sampleRules,
  taskIdFrom,
  useTemp,
  writeFactory,
} from "./helpers.js";

const temp = useTemp();

/**
 * Writes the lock of a runtime process `pid`, as a process that cannot be asked leaves it. Its
 * heartbeat is fresh unless the test says when the last one was.
 */
function lockOf(home: string, pid: number, heartbeatAt = Date.now()): void {
  MachineState.open({ OFS_HOME: home }).close();
  const db = new DatabaseSync(join(home, "runtime.db"));
  db.prepare(
    "INSERT INTO processes (name, owner, pid, started_at, heartbeat_at) VALUES ('start', 'other', ?, ?, ?)",
  ).run(pid, heartbeatAt, heartbeatAt);
  db.close();
}

describe("ofs stop with nothing to stop", () => {
  it.each([["stop"], ["stop", "--now"]])(
    "%s %s: says that no runtime process runs, and exits 0",
    async (...args) => {
      const run = await cli(args, { home: temp("home") });
      expect(run).toEqual({
        code: 0,
        out: "no runner is running on this OFS_HOME\n",
        err: "",
      });
    },
  );

  it.each([
    ["fresh", () => Date.now()],
    ["stale", () => 0],
  ])(
    "says that the process is gone when a dead one left a %s heartbeat",
    async (_, heartbeatAt) => {
      const home = temp("home");
      lockOf(home, DEAD_PID, heartbeatAt());
      const run = await cli(["stop"], { home });
      expect(run).toEqual({
        code: 0,
        out: `the runner (pid ${DEAD_PID}) is gone, and only its old heartbeat was left\n`,
        err: "",
      });
    },
  );
});

describe("a stop asked while a step runs", () => {
  it("is read before the next step starts, not at the next poll", async () => {
    const home = temp("home");
    const env = personEnv({ OFS_HOME: home });
    const factory = writeFactory(temp("factory"), {
      name: "look-factory",
      repositories: [],
    });
    await registerFactory(factory, { env });
    const queued = await cli(
      ["run", "work", "--detach", "--factory", "look-factory"],
      { home },
    );
    const drivers = fakeDrivers(
      sampleRules([
        {
          kind: "stage",
          stage: "implement",
          reply: () => {
            // Another process asks while the turn runs, and the turn then ends at once.
            const asking = MachineState.open(env);
            const asked = asking.askToStop("after-steps", {
              kind: "person",
              name: "alex",
              via: "cli",
            });
            expect(asked.kind).toBe("asked");
            asking.close();
            return reply.done(
              { summary: "wrote change.txt" },
              { files: { "change.txt": "ready\n" } },
            );
          },
        },
      ]),
    );
    // Polls once an hour: only the look before a step can see the request.
    const runtime = openRuntime({
      env,
      driverFactory: drivers.factory,
      pollMs: 3_600_000,
    });
    try {
      const lines: string[] = [];
      await runStartLoop(runtime, {
        drain: true,
        log: (line) => lines.push(line),
      });
      const entry = present(runtime.factories()[0], "the factory");
      const events = runtime.store(entry).events(taskIdFrom(queued.out));
      const committed = events.filter((e) => e.type === "step.committed");
      expect(committed.at(-1)?.payload).toMatchObject({ step: "turn" });
      expect(events.map((e) => e.type)).not.toContain("check.ran");
      expect(lines.join("\n")).toContain("ofs stop: no new step starts");
      // The runner started this run by itself, and the person who asked for the stop ended it.
      const payloadsOf = (type: string) =>
        events.filter((e) => e.type === type).map((e) => e.payload);
      expect(payloadsOf("runner.started")).toMatchObject([
        { actor: { kind: "runtime", name: "runtime", via: "runtime" } },
      ]);
      expect(payloadsOf("runner.stopped")).toMatchObject([
        { actor: { kind: "person", name: "alex", via: "cli" } },
      ]);
    } finally {
      await runtime.close();
    }
  });
});

describe("ofs stop with an OFS_ACTOR that cannot be a name", () => {
  it("still stops the runner, and warns on one line", async () => {
    const home = temp("home");
    const holder = MachineState.open({ OFS_HOME: home });
    try {
      const held = present(holder.acquireRuntimeLock().held, "the lock");
      const stopping = cli(["stop"], { home, env: { OFS_ACTOR: " \t" } });
      // The runner of this test: it gives up its lock once it is asked.
      await vi.waitFor(() => expect(held.stopAsked()).toBe("after-steps"));
      expect(held.stopActor()).toEqual({
        kind: "person",
        name: userInfo().username,
        via: "cli",
      });
      held.release();
      const run = await stopping;
      expect(run.code).toBe(0);
      expect(run.out).toContain(`the runner (pid ${process.pid}) stopped`);
      expect(run.err).toMatch(/^warning: OFS_ACTOR is ignored: [^\n]+\n$/);
    } finally {
      holder.close();
    }
  });
});

describe("a runtime process that cannot be asked", () => {
  it("one of an earlier version is not waited for, and ofs restart starts nothing", async () => {
    const home = temp("home");
    // Alive, and without the row a process that looks for requests writes.
    lockOf(home, process.pid);
    for (const command of ["stop", "restart"]) {
      const run = await cli([command], { home });
      expect(run.code, command).toBe(1);
      expect(run.err).toContain("runs a version that does not know ofs stop");
      expect(run.out).toBe("");
    }
    const restart = await cli(["restart"], { home });
    expect(restart.err).toContain("nothing was started");
  });

  it("one that still runs after its heartbeat stopped is not called gone, and ofs restart starts nothing", async () => {
    const home = temp("home");
    // This process ran by then, so the id is not another program's.
    lockOf(home, process.pid, Date.now() - 100);
    const timing = { staleMs: 50, heartbeatMs: 20 };
    for (const args of [["stop"], ["stop", "--now"], ["restart", "--drain"]]) {
      const run = await cli(args, { home, runtime: { timing } });
      expect(run.code, args.join(" ")).toBe(1);
      expect(run.err).toContain(
        `the runner (pid ${process.pid}) does not answer: its process is there, but it has stopped reporting, so nothing was asked of it`,
      );
      expect(run.out).toMatch(/^the runner \(pid \d+\) has not reported for a/);
    }
  });

  it("one whose process id another program got since is gone: a start needs no word for it", async () => {
    const home = temp("home");
    // Its last heartbeat is from before this process, which has its id now.
    lockOf(home, process.pid, 0);
    const stop = await cli(["stop"], { home });
    expect(stop).toEqual({
      code: 0,
      out: "no runner is running on this OFS_HOME\n",
      err: "",
    });
    lockOf(home, process.pid, 0);
    const start = await cli(["start", "--drain"], { home });
    expect(start.code, start.err).toBe(0);
    expect(start.out).toMatch(/^runner started/);
  });
});

describe("ofs restart", () => {
  it("starts when nothing ran", async () => {
    const run = await cli(["restart", "--drain"], { home: temp("home") });
    expect(run.code, run.err).toBe(0);
    expect(run.out).toMatch(
      /^no runner is running on this OFS_HOME\nrunner started: .* \(drain\)\nrunner stopped/,
    );
  });

  it("starts when a dead process left a stale heartbeat", async () => {
    const home = temp("home");
    lockOf(home, DEAD_PID, 0);
    const run = await cli(["restart", "--drain"], { home });
    expect(run.code, run.err).toBe(0);
    expect(run.out).toMatch(/ is gone, .*\nrunner started: /);
  });

  it("leaves the running process alone when the machine config is invalid", async () => {
    const home = temp("home");
    const holder = MachineState.open({ OFS_HOME: home });
    try {
      const lock = holder.acquireRuntimeLock();
      writeFileSync(join(home, "config.yaml"), "limits: [\n");
      const run = await cli(["restart"], { home });
      expect(run.code).toBe(2);
      expect(run.err).toContain("config.yaml cannot be parsed");
      expect(lock.held?.stopAsked()).toBeUndefined();
      lock.held?.release();
    } finally {
      holder.close();
    }
  });
});

describe("an agent of a running task", () => {
  it.each(["stop", "restart"])(
    "is refused ofs %s: it would wait for its own turn",
    async (command) => {
      const home = temp("home");
      const holder = MachineState.open({ OFS_HOME: home });
      try {
        const lock = holder.acquireRuntimeLock();
        const run = await cli([command], {
          home,
          env: { OFS_AGENT_SESSION: "1" },
        });
        expect(run.code).toBe(2);
        expect(run.err).toContain("cannot stop or restart the runner");
        expect(lock.held?.stopAsked()).toBeUndefined();
        lock.held?.release();
      } finally {
        holder.close();
      }
    },
  );
});
