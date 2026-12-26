/**
 * Eval (e): `ofs start --drain` picks up a queued task and an answered gate, and the lock keeps
 * a second runtime process out. Also: a task left running by a dead process is picked up.
 */
import { getEventListeners } from "node:events";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { Executor } from "../../src/exec/executor.js";
import { FakeAgent, scriptTable } from "../../src/exec/fake-agent.js";
import { readConfig } from "../../src/registry/config.js";
import { registerFactory } from "../../src/registry/registry.js";
import { listTasks } from "../../src/runtime/api.js";
import { MachineState } from "../../src/runtime/machine.js";
import { openRuntime } from "../../src/runtime/runtime.js";
import { RuntimeBusyError } from "../../src/runtime/become-runner.js";
import { runStartLoop } from "../../src/runtime/start.js";
import {
  cli,
  fakeDrivers,
  gateIdFrom,
  makeRepo,
  sampleRules,
  taskIdFrom,
  useTemp,
  writeFactory,
  parseJson,
  present,
} from "./helpers.js";

const temp = useTemp();

describe("eval (e): ofs start --drain", () => {
  it("runs a queued task to its gate, then the answered gate to completion", async () => {
    const home = temp("home");
    const factory = writeFactory(temp("factory"), {
      name: "queue-factory",
      repositories: [{ owner: "acme-test", name: "queued" }],
    });
    const repo = makeRepo(
      join(temp("repo"), "queued"),
      "git@github.com:acme-test/queued.git",
    );
    const drivers = fakeDrivers();
    const opts = { home, driverFactory: drivers.factory };
    expect(
      (
        await cli(
          ["register", factory, "--checkout", `acme-test/queued=${repo}`],
          opts,
        )
      ).code,
    ).toBe(0);

    const queued = await cli(["run", "queued work", "--detach"], {
      ...opts,
      cwd: repo,
    });
    expect(queued.code).toBe(0);
    const taskId = taskIdFrom(queued.out);
    expect(drivers.calls()).toEqual([]);

    const first = await cli(["start", "--drain"], opts);
    expect(first.err).toBe("");
    expect(first.code).toBe(0);
    expect(first.out).toContain(`running queue-factory ${taskId} (queued)`);
    expect(first.out).toMatch(
      new RegExp(
        `queue-factory ${taskId} waiting_gate at gate ship \\((g-[a-z0-9]+)\\)`,
      ),
    );
    expect(first.out).toContain("runner stopped: 1 run, 0 with errors");
    const gateId = present(
      /at gate ship \((g-[a-z0-9]+)\)/.exec(first.out)?.[1],
      "the gate id",
    );

    // Nothing runnable while the gate is open: drain exits at once.
    const idle = await cli(["start", "--drain"], opts);
    expect(idle.out).toContain("runner stopped: 0 runs");

    // Answer without running; the runtime process picks the task up.
    const answered = await cli(["answer", gateId, "approve", "--no-run"], opts);
    expect(answered.code).toBe(0);
    expect(answered.out).toContain(`task ${taskId} continues on its next run`);
    const second = await cli(["start", "--drain"], opts);
    expect(second.out).toContain(
      `running queue-factory ${taskId} (waiting_gate)`,
    );
    expect(second.out).toContain(`queue-factory ${taskId} completed`);
    const show = parseJson(
      z.looseObject({ status: z.string() }),
      (await cli(["show", taskId, "--json"], opts)).out,
    );
    expect(show.status).toBe("completed");
  });

  it("picks up a task left running by a dead process", async () => {
    const home = temp("home");
    const env = { ...process.env, OFS_HOME: home };
    const dir = writeFactory(temp("factory"), {
      name: "crash-factory",
      repositories: [],
    });
    await registerFactory(dir, { env });
    const entry = readConfig(env).factories[0];
    // A runner takes the task's lease and dies after its first step (no release).
    const rt = openRuntime({
      env,
      driverFactory: fakeDrivers().factory,
      leaseTtlMs: 50,
    });
    let taskId: string;
    try {
      const prepared = await rt.prepare(
        present(entry, "the registered factory"),
      );
      const crashing = new Executor({
        factory: prepared.effective,
        store: prepared.store,
        driver: new FakeAgent(scriptTable(sampleRules()), {
          crashOnCalls: [1],
        }),
        leaseTtlMs: 50,
      });
      taskId = crashing.createTask("interrupted").id;
      await expect(crashing.run(taskId)).rejects.toThrow(/crashed/);
      expect(prepared.store.getTask(taskId)?.status).toBe("running");
    } finally {
      await rt.close();
    }
    await new Promise((r) => setTimeout(r, 80));
    const drivers = fakeDrivers();
    const daemon = openRuntime({
      env,
      driverFactory: drivers.factory,
      pollMs: 10,
    });
    try {
      const lines: string[] = [];
      const result = await runStartLoop(daemon, {
        drain: true,
        log: (l) => lines.push(l),
      });
      expect(result.runs).toBe(1);
      expect(lines).toContain(`running crash-factory ${taskId} (running)`);
      expect(listTasks(daemon).map((t) => [t.id, t.status])).toEqual([
        [taskId, "waiting_gate"],
      ]);
    } finally {
      await daemon.close();
    }
  });

  it("does not loop on a task whose run errors, and reports it", async () => {
    const home = temp("home");
    const env = { ...process.env, OFS_HOME: home };
    // The repository has no checkout: preparing the workspace fails every time.
    await registerFactory(
      writeFactory(temp("factory"), {
        name: "broken-factory",
        repositories: [{ owner: "acme-test", name: "nowhere" }],
      }),
      { env },
    );
    const queued = await cli(
      ["run", "x", "--detach", "--factory", "broken-factory"],
      { home },
    );
    const taskId = taskIdFrom(queued.out);
    const started = await cli(["start", "--drain"], {
      home,
      driverFactory: fakeDrivers().factory,
    });
    expect(started.code).toBe(1);
    expect(started.out).toContain(
      `broken-factory ${taskId} stopped with an error: repository acme-test/nowhere has no checkout on this machine. Map it with: ofs checkout acme-test/nowhere <dir>`,
    );
    expect(started.out).toContain("runner stopped: 1 run, 1 with errors");
  });
});

describe("the ofs start lock", () => {
  it("lets one runtime process hold a home; one that is silent keeps it", async () => {
    const home = temp("home");
    const env = { ...process.env, OFS_HOME: home };
    const first = openRuntime({ env });
    const second = openRuntime({ env });
    const controller = new AbortController();
    try {
      const loop = runStartLoop(first, { signal: controller.signal });
      await new Promise((r) => setTimeout(r, 20));
      expect(first.machine.runtimeProcess()?.alive).toBe(true);
      await expect(
        runStartLoop(second, { drain: true }),
      ).rejects.toBeInstanceOf(RuntimeBusyError);
      const viaCli = await cli(["start", "--drain"], { home });
      expect(viaCli.code).toBe(2);
      expect(viaCli.err).toContain(
        `another runner (pid ${process.pid}) is running`,
      );
      controller.abort();
      await loop;
      expect(first.machine.runtimeProcess()).toBeUndefined();
    } finally {
      await first.close();
      await second.close();
    }

    // A process that is there and whose heartbeat stopped is not taken for gone.
    let now = 5_000_000;
    const stale = MachineState.open(
      { OFS_HOME: home },
      { staleMs: 1000, heartbeatMs: 100_000, now: () => now },
    );
    try {
      expect(stale.acquireRuntimeLock().held).toBeDefined();
      expect(stale.acquireRuntimeLock().holder?.pid).toBe(process.pid);
      now += 5000;
      expect(stale.runtimeProcess()).toMatchObject({
        alive: false,
        silent: true,
      });
      expect(stale.acquireRuntimeLock()).toMatchObject({
        holder: { pid: process.pid, silent: true },
      });
    } finally {
      stale.close();
    }
  });
});

describe("ofs start with a live runtime process", () => {
  it("leaves an answered gate to the running process, which completes the task", async () => {
    const home = temp("home");
    const env: NodeJS.ProcessEnv = { ...process.env, OFS_HOME: home };
    delete env["OFS_AGENT_SESSION"];
    const factory = writeFactory(temp("factory"), {
      name: "live-factory",
      repositories: [],
    });
    const drivers = fakeDrivers();
    const opts = { home, driverFactory: drivers.factory };
    expect((await cli(["register", factory], opts)).code).toBe(0);
    const run = await cli(
      ["run", "live work", "--factory", "live-factory"],
      opts,
    );
    expect(run.code).toBe(0);
    const taskId = taskIdFrom(run.out);
    const gateId = gateIdFrom(run.out);

    const daemon = openRuntime({
      env,
      driverFactory: drivers.factory,
      pollMs: 10,
    });
    const controller = new AbortController();
    const lines: string[] = [];
    try {
      const loop = runStartLoop(daemon, {
        signal: controller.signal,
        log: (l) => lines.push(l),
      });
      await new Promise((r) => setTimeout(r, 30));
      const answered = await cli(["answer", gateId, "approve"], opts);
      expect(answered.code).toBe(0);
      expect(answered.out).toContain(`the runner picks task ${taskId} up`);
      expect(answered.out).not.toContain("completed");
      // The deadline only finds a task the running process never picks up: the loop leaves as
      // soon as it is completed, and a loaded machine takes longer to get there.
      const deadline = Date.now() + 45_000;
      while (
        listTasks(daemon).find((t) => t.id === taskId)?.status !==
          "completed" &&
        Date.now() < deadline
      ) {
        await new Promise((r) => setTimeout(r, 20));
      }
      expect(listTasks(daemon).find((t) => t.id === taskId)?.status).toBe(
        "completed",
      );
      controller.abort();
      await loop;
      expect(lines.join("\n")).toContain(`live-factory ${taskId} completed`);
    } finally {
      controller.abort();
      await daemon.close();
    }
  });

  it("polls without leaving abort listeners behind", async () => {
    const home = temp("home");
    const rt = openRuntime({
      env: { ...process.env, OFS_HOME: home },
      pollMs: 2,
    });
    const controller = new AbortController();
    try {
      const loop = runStartLoop(rt, { signal: controller.signal });
      // About 50 idle polls: each must remove the listener it added.
      await new Promise((r) => setTimeout(r, 150));
      expect(
        getEventListeners(controller.signal, "abort").length,
      ).toBeLessThanOrEqual(2);
      controller.abort();
      await loop;
    } finally {
      await rt.close();
    }
  });
});
