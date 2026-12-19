/**
 * Eval (c): the machine-wide parallel limit. With `parallelRuns: 1`, two tasks (run by two
 * runtimes, as two processes would) never run at the same time; the second says it waits.
 * Also: a factory's share, and a stale slot of a dead process is taken over.
 */
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";
import { FakeAgent, scriptTable } from "../../src/exec/fake-agent.js";
import { updateConfig } from "../../src/registry/config.js";
import { registerFactory } from "../../src/registry/registry.js";
import { startTask } from "../../src/runtime/api.js";
import { MachineState } from "../../src/runtime/machine.js";
import { openRuntime } from "../../src/runtime/runtime.js";
import {
  concurrencyProbe,
  sampleRules,
  useTemp,
  writeFactory,
} from "./helpers.js";

const temp = useTemp();

describe("eval (c): the global parallel limit", () => {
  it("with parallelRuns 1, two tasks never run at the same time", async () => {
    const home = temp("home");
    const env = { ...process.env, OFS_HOME: home };
    const one = writeFactory(temp("one"), {
      name: "one-factory",
      repositories: [],
    });
    const two = writeFactory(temp("two"), {
      name: "two-factory",
      repositories: [],
    });
    await registerFactory(one, { env });
    await registerFactory(two, { env });
    updateConfig(env, (c) => {
      c.limits.parallelRuns = 1;
    });
    const probe = concurrencyProbe(60);
    const driverFactory = () =>
      probe.wrap(new FakeAgent(scriptTable(sampleRules())));
    // Two runtimes: two processes sharing one OFS_HOME.
    const a = openRuntime({ env, driverFactory, pollMs: 10 });
    const b = openRuntime({ env, driverFactory, pollMs: 10 });
    const waits: string[] = [];
    try {
      const [ra, rb] = await Promise.all([
        startTask(a, {
          request: "first",
          factory: "one-factory",
          onWait: (m) => waits.push(`a: ${m}`),
        }),
        startTask(b, {
          request: "second",
          factory: "two-factory",
          onWait: (m) => waits.push(`b: ${m}`),
        }),
      ]);
      expect(ra.outcome?.status).toBe("waiting_gate");
      expect(rb.outcome?.status).toBe("waiting_gate");
      expect(probe.max()).toBe(1);
      expect(waits).toHaveLength(1);
      expect(waits[0]).toMatch(
        /^[ab]: waiting for a free run slot \(1 task running; limit 1 at a time\)$/,
      );
      // Slots are free again once both wait at their gates.
      expect(a.machine.slots()).toEqual([]);
    } finally {
      await a.close();
      await b.close();
    }
  });

  it("without the limit the same two tasks overlap (the probe can see overlap)", async () => {
    const home = temp("home");
    const env = { ...process.env, OFS_HOME: home };
    await registerFactory(
      writeFactory(temp("one"), { name: "one-factory", repositories: [] }),
      { env },
    );
    await registerFactory(
      writeFactory(temp("two"), { name: "two-factory", repositories: [] }),
      { env },
    );
    const probe = concurrencyProbe(60);
    const rt = openRuntime({
      env,
      driverFactory: () =>
        probe.wrap(new FakeAgent(scriptTable(sampleRules()))),
      pollMs: 10,
    });
    try {
      await Promise.all([
        startTask(rt, { request: "first", factory: "one-factory" }),
        startTask(rt, { request: "second", factory: "two-factory" }),
      ]);
      expect(probe.max()).toBe(2);
    } finally {
      await rt.close();
    }
  });

  it("honours a factory share and takes over the slot of a dead process", () => {
    const home = temp("home");
    const machine = MachineState.open({ OFS_HOME: home });
    try {
      const first = machine.tryAcquireSlot({
        factoryId: "f-1",
        taskId: "t-aaaa",
        limit: 3,
        share: 1,
      });
      expect(first).toBeDefined();
      expect(
        machine.tryAcquireSlot({
          factoryId: "f-1",
          taskId: "t-bbbb",
          limit: 3,
          share: 1,
        }),
      ).toBeUndefined();
      const other = machine.tryAcquireSlot({
        factoryId: "f-2",
        taskId: "t-cccc",
        limit: 3,
      });
      expect(other).toBeDefined();
      first?.release();
      other?.release();
    } finally {
      machine.close();
    }
    // A slot held by a process that no longer exists is stale.
    const dead = MachineState.open({ OFS_HOME: home });
    const raw = new DatabaseSync(join(home, "runtime.db"));
    try {
      // A slot owned by a pid that cannot exist (as left by a killed process), then ask for the only slot.
      raw
        .prepare(
          "INSERT INTO slots (owner, pid, factory_id, task_id, acquired_at, heartbeat_at) VALUES (?, ?, ?, ?, ?, ?)",
        )
        .run("ghost", 2147483646, "f-1", "t-dddd", Date.now(), Date.now());
      raw.close();
      const taken = dead.tryAcquireSlot({
        factoryId: "f-1",
        taskId: "t-eeee",
        limit: 1,
      });
      expect(taken).toBeDefined();
      expect(dead.slots().map((s) => s.taskId)).toEqual(["t-eeee"]);
      taken?.release();
    } finally {
      dead.close();
    }
  });

  it("takes over a slot whose heartbeat stopped", () => {
    const home = temp("home");
    let now = 1_000_000;
    const machine = MachineState.open(
      { OFS_HOME: home },
      { staleMs: 1000, heartbeatMs: 100_000, now: () => now },
    );
    try {
      const held = machine.tryAcquireSlot({
        factoryId: "f-1",
        taskId: "t-aaaa",
        limit: 1,
      });
      expect(held).toBeDefined();
      expect(
        machine.tryAcquireSlot({
          factoryId: "f-1",
          taskId: "t-bbbb",
          limit: 1,
        }),
      ).toBeUndefined();
      now += 5000;
      const next = machine.tryAcquireSlot({
        factoryId: "f-1",
        taskId: "t-bbbb",
        limit: 1,
      });
      expect(next).toBeDefined();
      held?.release();
      next?.release();
    } finally {
      machine.close();
    }
  });
});
