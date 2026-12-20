/**
 * The queue of heavy commands (`limits.queues`, docs/execution.md): the checks of two tasks that
 * run beside each other wait for a slot instead of choking the machine. Every test here is
 * deterministic — a command writes its order to a file, or waits for the other command's marker —
 * because this feature exists because of tests that broke under load.
 */
import { describe, expect, it } from "vitest";
import { FakeAgent, scriptTable } from "../../src/exec/fake-agent.js";
import { cancelTask } from "../../src/exec/interventions.js";
import { updateConfig } from "../../src/registry/config.js";
import { registerFactory } from "../../src/registry/registry.js";
import { listTasks, startTask } from "../../src/runtime/api.js";
import { openRuntime, type Runtime } from "../../src/runtime/runtime.js";
import { openSlotQueue } from "../../src/runtime/slot-queue.js";
import { sleep } from "../../src/runtime/sleep.js";
import {
  cli,
  present,
  sampleRules,
  useTemp,
  writeFactory,
  type FactoryFiles,
} from "./helpers.js";
import { rendezvous, until, untilEvent } from "./queue-helpers.js";

const temp = useTemp();

/** The timeout of the one check in the test that holds its slot for longer than it. */
const TIMEOUT_SECONDS = 10;

/** A runtime with the fake agent, polling often so a test does not wait on the clock. */
function runtimeOn(env: NodeJS.ProcessEnv): Runtime {
  return openRuntime({
    env,
    driverFactory: () => new FakeAgent(scriptTable(sampleRules())),
    pollMs: 10,
  });
}

/** Registers one factory whose `implement` check is `command`. */
async function factoryWith(
  env: NodeJS.ProcessEnv,
  name: string,
  command: string,
  extra: Partial<FactoryFiles> = {},
): Promise<void> {
  const dir = writeFactory(temp(name), {
    name,
    repositories: [],
    checkRun: command,
    ...extra,
  });
  await registerFactory(dir, { env });
}

describe("the queue of heavy commands", () => {
  it("with one slot, the checks of two tasks never overlap", async () => {
    const env = { ...process.env, OFS_HOME: temp("home") };
    const record = rendezvous(temp("record"));
    await factoryWith(env, "one-factory", record.solo("a"));
    await factoryWith(env, "two-factory", record.solo("b"));
    updateConfig(env, (c) => {
      c.limits.queues = { heavy: 1 };
    });
    const runtime = runtimeOn(env);
    try {
      const [a, b] = await Promise.all([
        startTask(runtime, { request: "first", factory: "one-factory" }),
        startTask(runtime, { request: "second", factory: "two-factory" }),
      ]);
      expect(a.outcome?.status).toBe("waiting_gate");
      expect(b.outcome?.status).toBe("waiting_gate");
      // Each command's own end follows its start: with one slot nothing is interleaved.
      const order = record.order();
      expect(order).toHaveLength(4);
      expect(order[1]).toBe(order[0]?.replace("start ", "end "));
      expect(order[3]).toBe(order[2]?.replace("start ", "end "));
    } finally {
      await runtime.close();
    }
  });

  it("with two slots, the same two checks run at the same time", async () => {
    const env = { ...process.env, OFS_HOME: temp("home") };
    const record = rendezvous(temp("record"));
    // Each command waits for the other's marker: it only ends when the two really overlap.
    await factoryWith(env, "one-factory", record.pair("a", "b"));
    await factoryWith(env, "two-factory", record.pair("b", "a"));
    updateConfig(env, (c) => {
      c.limits.queues = { heavy: 2 };
    });
    const runtime = runtimeOn(env);
    try {
      const [a, b] = await Promise.all([
        startTask(runtime, { request: "first", factory: "one-factory" }),
        startTask(runtime, { request: "second", factory: "two-factory" }),
      ]);
      expect(a.outcome?.status).toBe("waiting_gate");
      expect(b.outcome?.status).toBe("waiting_gate");
      expect(record.order().filter((l) => l.startsWith("timeout"))).toEqual([]);
    } finally {
      await runtime.close();
    }
  }, 120_000);

  it("a limit raised while a check waits lets it run", async () => {
    const env = { ...process.env, OFS_HOME: temp("home") };
    const record = rendezvous(temp("record"));
    await factoryWith(env, "one-factory", record.pair("a", "b"));
    await factoryWith(env, "two-factory", record.pair("b", "a"));
    updateConfig(env, (c) => {
      c.limits.queues = { heavy: 1 };
    });
    const runtime = runtimeOn(env);
    try {
      const tasks = Promise.all([
        startTask(runtime, { request: "first", factory: "one-factory" }),
        startTask(runtime, { request: "second", factory: "two-factory" }),
      ]);
      // One check holds the only slot and waits for the other; the other waits for a slot.
      await until(
        () => listTasks(runtime).some((t) => t.waitingForSlot !== undefined),
        "a task waits for a slot",
      );
      updateConfig(env, (c) => {
        c.limits.queues = { heavy: 2 };
      });
      const [a, b] = await tasks;
      expect(a.outcome?.status).toBe("waiting_gate");
      expect(b.outcome?.status).toBe("waiting_gate");
      expect(record.order().filter((l) => l.startsWith("timeout"))).toEqual([]);
    } finally {
      await runtime.close();
    }
  }, 120_000);
});

describe("a task that waits for a slot", () => {
  it("the wait is outside the command's timeout and uses no attempt", async () => {
    const env = { ...process.env, OFS_HOME: temp("home") };
    // The command is one shell and nothing else, and its timeout is ten seconds: the slot is held
    // for longer than that, so a wait that counted against the timeout would kill the command,
    // while the command's own run has three orders of magnitude of room on any machine.
    await factoryWith(env, "one-factory", "cd .", {
      checkTimeoutSeconds: TIMEOUT_SECONDS,
    });
    updateConfig(env, (c) => {
      c.limits.queues = { heavy: 1 };
    });
    // A person's shell holds the only slot (`ofs check-slot` takes one the same way).
    const queue = openSlotQueue({ env, pollMs: 10 });
    const held = await queue.take({ queue: "heavy", label: "a person" });
    const runtime = runtimeOn(env);
    try {
      const task = startTask(runtime, {
        request: "first",
        factory: "one-factory",
      });
      const store = runtime.store(runtime.factory("one-factory"));
      await until(() => store.listTasks().length > 0, "the task exists");
      const id = present(store.listTasks()[0]?.id, "the task id");
      await untilEvent(store, id, "slot.waiting");
      // A sleep never ends early, and a loaded machine only makes the wait longer.
      await sleep(TIMEOUT_SECONDS * 1000 + 1000).done;
      held.release();
      const result = await task;
      expect(result.outcome?.status).toBe("waiting_gate");
      const checks = store.eventsOf(id, ["check.ran"]);
      // The check ran once, passed, and used the first attempt: the wait was neither a timeout
      // nor a rejection.
      expect(checks.map((c) => [c.payload.passed, c.payload.attempt])).toEqual([
        [true, 1],
      ]);
      expect(store.eventsOf(id, ["output.rejected"])).toEqual([]);
      // And the duration the log records for the check is the command's own, not the wait's.
      const taken = present(
        store.eventsOf(id, ["slot.taken"])[0],
        "the slot.taken event",
      );
      expect(taken.payload.waitedMs).toBeGreaterThan(TIMEOUT_SECONDS * 1000);
      expect(present(checks[0], "the check").payload.durationMs).toBeLessThan(
        taken.payload.waitedMs,
      );
    } finally {
      await runtime.close();
      queue.close();
    }
  }, 120_000);

  it("a task cancelled while its check waits keeps no slot", async () => {
    const env = { ...process.env, OFS_HOME: temp("home") };
    const record = rendezvous(temp("record"));
    await factoryWith(env, "one-factory", record.solo("a"));
    updateConfig(env, (c) => {
      c.limits.queues = { heavy: 1 };
    });
    const queue = openSlotQueue({ env, pollMs: 10 });
    const held = await queue.take({ queue: "heavy", label: "a person" });
    const runtime = runtimeOn(env);
    try {
      const task = startTask(runtime, {
        request: "first",
        factory: "one-factory",
      });
      const store = runtime.store(runtime.factory("one-factory"));
      await until(() => store.listTasks().length > 0, "the task exists");
      const id = present(store.listTasks()[0]?.id, "the task id");
      await untilEvent(store, id, "slot.waiting");
      cancelTask(store, id, {
        by: "a person",
        channel: "cli",
        reason: "not needed after all",
      });
      held.release();
      const result = await task;
      expect(result.outcome?.status).toBe("cancelled");
      // Whatever the end was, the slot went back: only this test's own holder is left.
      expect(queue.rows().map((r) => r.label)).toEqual([]);
    } finally {
      held.release();
      await runtime.close();
      queue.close();
    }
  }, 120_000);

  it("a failed check frees its slot", async () => {
    const env = { ...process.env, OFS_HOME: temp("home") };
    // A check that fails on every machine and both shells: the folder is not there.
    await factoryWith(env, "one-factory", "cd no-such-folder-of-this-test", {
      factoryExtra: "x-ofs:\n  defaults:\n    maxAttempts: 1\n",
    });
    updateConfig(env, (c) => {
      c.limits.queues = { heavy: 1 };
    });
    const runtime = runtimeOn(env);
    try {
      const result = await startTask(runtime, {
        request: "first",
        factory: "one-factory",
      });
      expect(result.outcome?.status).toBe("failed");
      expect(runtime.queue.rows()).toEqual([]);
    } finally {
      await runtime.close();
    }
  }, 120_000);
});

describe("what a waiting task says", () => {
  it("`ofs show`, `ofs tasks` and the log say that a task waits for a slot", async () => {
    const home = temp("home");
    const env = { ...process.env, OFS_HOME: home };
    const record = rendezvous(temp("record"));
    await factoryWith(env, "one-factory", record.solo("a"));
    updateConfig(env, (c) => {
      c.limits.queues = { heavy: 1 };
    });
    const queue = openSlotQueue({ env, pollMs: 10 });
    const held = await queue.take({ queue: "heavy", label: "a person" });
    const runtime = runtimeOn(env);
    try {
      const task = startTask(runtime, {
        request: "first",
        factory: "one-factory",
      });
      const store = runtime.store(runtime.factory("one-factory"));
      await until(() => store.listTasks().length > 0, "the task exists");
      const id = present(store.listTasks()[0]?.id, "the task id");
      await untilEvent(store, id, "slot.waiting");
      const shown = await cli(["show", id], { home });
      expect(shown.out).toContain(
        "waiting for a slot: check change-file waits for a slot of the heavy queue (0 ahead, 1 at a time): no command of this task is running",
      );
      const listed = await cli(["tasks"], { home });
      expect(listed.out).toContain(
        "waiting for a slot: check change-file waits for a slot of the heavy queue",
      );
      held.release();
      await task;
      const log = await cli(["log", id], { home });
      expect(log.out).toContain(
        "check change-file waits for a slot of the heavy queue (0 ahead, limit 1)",
      );
      expect(log.out).toMatch(
        /check change-file got a slot of the heavy queue after \d+s/,
      );
      // The wait is over: nothing says the task waits any more.
      const after = await cli(["show", id], { home });
      expect(after.out).not.toContain("waiting for a slot");
    } finally {
      await runtime.close();
      queue.close();
    }
  }, 120_000);
});
